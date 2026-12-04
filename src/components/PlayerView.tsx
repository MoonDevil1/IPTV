import { useState, useEffect, useRef, useMemo } from 'react';
import { ArrowLeft, List, Settings, Maximize, X, Search, Star, Play, Pause, SkipBack, SkipForward, Server, Volume2, Loader2, AlertCircle, Check, SlidersHorizontal } from 'lucide-react';
import shaka from 'shaka-player/dist/shaka-player.ui.js';
import 'shaka-player/dist/controls.css';
import { Channel, ChannelSource } from '../utils/m3uParser';
import { fetchEPG, EPGData } from '../utils/epg';
import { resolveStream, ResolvedStream } from '../utils/liveTgProvider';
import { buildShakaDrmConfig } from '../utils/streamDrm';

function base64UrlToHex(value: string): string {
  try {
    const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(normalized + '='.repeat((4 - normalized.length % 4) % 4));
    if (binary.length !== 16) return '';
    return Array.from(binary, character => character.charCodeAt(0).toString(16).padStart(2, '0')).join('');
  } catch {
    return '';
  }
}

/** Parse M3U ClearKey values into Shaka's documented hexadecimal clearKeys map. */
function parsePlaylistClearKeys(value: string): Record<string, string> {
  const result: Record<string, string> = {};
  const add = (kid: string, key: string) => {
    if (/^[0-9a-f]{32}$/i.test(kid) && /^[0-9a-f]{32}$/i.test(key)) {
      result[kid.toLowerCase()] = key.toLowerCase();
    }
  };

  try {
    const parsed = JSON.parse(value);
    const jwks = Array.isArray(parsed?.keys) ? parsed.keys : null;
    if (jwks) {
      for (const item of jwks) {
        if (item?.kty === 'oct' && typeof item.kid === 'string' && typeof item.k === 'string') {
          add(base64UrlToHex(item.kid), base64UrlToHex(item.k));
        }
      }
    } else if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const [kid, key] of Object.entries(parsed)) {
        if (typeof key === 'string') add(kid, key);
      }
    }
  } catch {
    for (const pair of value.split(',')) {
      const separator = pair.indexOf(':');
      if (separator > 0) add(pair.slice(0, separator).trim(), pair.slice(separator + 1).trim());
    }
  }

  return result;
}

async function diagnoseDrmKeySystems() {
  const capability = {
    initDataTypes: ['cenc'],
    videoCapabilities: [{ contentType: 'video/mp4; codecs="avc1.42E01E"' }],
    audioCapabilities: [{ contentType: 'audio/mp4; codecs="mp4a.40.2"' }],
  };
  const systems = ['com.widevine.alpha', 'com.microsoft.playready', 'org.w3.clearkey'];
  return Object.fromEntries(await Promise.all(systems.map(async keySystem => {
    try {
      await navigator.requestMediaKeySystemAccess(keySystem, [capability]);
      return [keySystem, 'available'];
    } catch (error) {
      return [keySystem, error instanceof Error ? error.name : 'unavailable'];
    }
  })));
}

async function describeShakaError(detail: any) {
  if (detail?.code !== 6001) {
    return detail?.message || 'The stream could not be played.';
  }
  const diagnostics: Record<string, string> = await diagnoseDrmKeySystems().catch(() => ({} as Record<string, string>));
  console.error('DRM key-system diagnostics (6001):', diagnostics, 'Shaka data:', detail?.data);
  const keySystem = Array.isArray(detail?.data)
    ? detail.data.find((value: unknown) => typeof value === 'string' && value.includes('.'))
    : undefined;
  const status = keySystem ? diagnostics[keySystem] || 'not available' : '';
  return keySystem
    ? `DRM key system unavailable: ${keySystem} (${status}). This Electron build may not include a compatible licensed CDM. (Shaka 6001)`
    : `DRM key-system configuration unavailable (Shaka 6001). Widevine, PlayReady and ClearKey checks: ${JSON.stringify(diagnostics)}. A compatible DRM module and stream license may be required.`;
}

interface PlayerViewProps {
  channel: Channel;
  channels: Channel[];
  onBack: () => void;
  onChannelChange: (channel: Channel) => void;
  onOpenSettings: () => void;
}

export default function PlayerView({ channel, channels, onBack, onChannelChange, onOpenSettings }: PlayerViewProps) {
  const [epgData, setEpgData] = useState<EPGData | null>(null);
  const [isPlaylistOpen, setIsPlaylistOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [availableSources, setAvailableSources] = useState<ResolvedStream[]>([]);
  const [activeSourceId, setActiveSourceId] = useState('');
  const [activeServer, setActiveServer] = useState('');
  const [drawerTab, setDrawerTab] = useState<'channels' | 'sources'>('channels');
  const [sourceErrors, setSourceErrors] = useState<Record<string, string>>({});
  const [isPlaying, setIsPlaying] = useState(true);
  const [audioLabel, setAudioLabel] = useState('Auto');
  const [qualityLabel, setQualityLabel] = useState('Auto');
  const [subtitleLabel, setSubtitleLabel] = useState('Off');
  const [playbackError, setPlaybackError] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [needsPlay, setNeedsPlay] = useState(false);
  const [volumePercent, setVolumePercent] = useState(100);
  const headersRef = useRef<Record<string, string>>(channel.headers || {});
  const channelHeadersKey = JSON.stringify(channel.headers || {});
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [favorites, setFavorites] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('iptv_favorites') || '[]'); } catch { return []; }
  });
  const videoRef = useRef<HTMLVideoElement>(null);
  const playerRef = useRef<shaka.Player | null>(null);
  const requestRef = useRef(0);
  const nativePlaybackRef = useRef(false);
  const fallbackInProgressRef = useRef(false);

  useEffect(() => {
    headersRef.current = channel.headers || {};
  }, [channel.id, channelHeadersKey]);

  const categories = useMemo(() => ['All', ...Array.from(new Set(channels.map(ch => ch.category || 'Uncategorized'))).sort()], [channels]);
  const visibleChannels = useMemo(() => channels.filter(ch =>
    (category === 'All' || (ch.category || 'Uncategorized') === category) &&
    (!favoriteOnly || favorites.includes(ch.id)) &&
    (!search || ch.name.toLowerCase().includes(search.toLowerCase()))
  ), [channels, category, favoriteOnly, favorites, search]);

  useEffect(() => { localStorage.setItem('iptv_favorites', JSON.stringify(favorites)); }, [favorites]);

  useEffect(() => {
    if (!channel.tvgId) { setEpgData(null); return; }
    let active = true;
    const load = () => fetchEPG(channel.tvgId).then(data => { if (active) setEpgData(data); }).catch(() => {});
    load();
    const interval = window.setInterval(load, 300000);
    return () => { active = false; window.clearInterval(interval); };
  }, [channel.tvgId]);

  useEffect(() => {
    let disposed = false;
    const setup = async () => {
      if (!videoRef.current || !shaka.Player.isBrowserSupported()) {
        setPlaybackError('This device does not support the required video playback engine.');
        setIsLoading(false);
        return;
      }
      shaka.polyfill.installAll();
      const player = new shaka.Player(videoRef.current);
      playerRef.current = player;
      player.getNetworkingEngine()?.registerRequestFilter((_type: any, request: any) => {
        Object.assign(request.headers, headersRef.current);
      });
      player.addEventListener('error', async (event: any) => {
        const detail = event.detail;
        if (fallbackInProgressRef.current) return;
        console.error('Shaka playback error:', detail);
        const message = await describeShakaError(detail);
        setPlaybackError(detail?.code ? `Playback error ${detail.code}: ${message}` : message);
        setIsLoading(false);
      });
      player.addEventListener('buffering', (event: any) => setIsLoading(Boolean(event.buffering)));
      const video = videoRef.current;
      if (video.parentElement) {
        const ui = new shaka.ui.Overlay(player, video.parentElement, video);
        ui.configure({ addSeekBar: false, controlPanelElements: ['play_pause', 'mute', 'volume', 'fullscreen'] });
      }
    };
    setup().catch(error => {
      console.error('Player initialization failed:', error);
      setPlaybackError(error instanceof Error ? error.message : 'Player initialization failed.');
      setIsLoading(false);
    });
    return () => {
      disposed = true;
      requestRef.current++;
      const player = playerRef.current;
      playerRef.current = null;
      if (player) player.destroy();
    };
  }, []);

  useEffect(() => {
    const player = playerRef.current;
    if (player && channel.url) loadStream(player);
  }, [channel.id, channel.url, channelHeadersKey]);

  const loadStream = async (player: shaka.Player, preferredSourceId?: string) => {
    const request = ++requestRef.current;
    setPlaybackError('');
    setIsLoading(true);
    setNeedsPlay(false);
    setSourceErrors({});
    fallbackInProgressRef.current = true;
    nativePlaybackRef.current = false;

    try {
      setAudioLabel('Auto');
      setQualityLabel('Auto');
      setSubtitleLabel('Off');

      // Resolve fresh signed links just before playback; never persist expired URLs.
      const resolved = await resolveStream(
        channel.url,
        channel.name,
        channel.tvgId,
        channel.apiChannelId,
      ).catch(() => null);
      if (request !== requestRef.current) return;

      const playlistSources: ResolvedStream[] = (channel.sources || []).map((source: ChannelSource, index) => ({
        id: `playlist-${source.id}`,
        url: source.url,
        type: source.manifestType === 'mpd' ? 'mpd'
          : source.manifestType === 'hls' ? 'hls'
          : source.manifestType === 'mp4' ? 'mp4'
          : /\\.mpd(?:$|[?#])/i.test(source.url) ? 'mpd'
          : /\\.m3u8(?:$|[?#])/i.test(source.url) ? 'hls' : 'mp4',
        headers: source.headers || {},
        server: source.server || `Playlist source ${index + 1}`,
        quality: source.quality,
        tags: source.tags,
        licenseKey: source.licenseKey,
      }));

      const apiSources = resolved?.alternatives?.length
        ? resolved.alternatives
        : resolved ? [resolved] : [];
      let candidates = [...apiSources, ...playlistSources];
      if (!candidates.some(item => item.url === channel.url)) {
        candidates.push({
          id: 'playlist-primary',
          url: channel.url,
          type: channel.manifestType === 'mpd' ? 'mpd'
            : channel.manifestType === 'hls' ? 'hls'
            : /\\.m3u8(?:$|[?#])/i.test(channel.url) ? 'hls'
            : /\\.mpd(?:$|[?#])/i.test(channel.url) ? 'mpd'
            : /\\.(?:mp4|m4v)(?:$|[?#])/i.test(channel.url) ? 'mp4' : 'mp4',
          headers: channel.headers || {},
          server: 'Playlist primary',
          licenseKey: channel.licenseKey,
        });
      }

      // Keep every unique source and show it in the in-player server selector.
      candidates = candidates.filter((item, index, list) =>
        Boolean(item.url) && list.findIndex(other => other.url === item.url) === index
      );
      setAvailableSources(candidates);
      if (!candidates.length) throw new Error('No playable source was returned by the channel API or playlist.');

      if (preferredSourceId) {
        const selected = candidates.find(item => item.id === preferredSourceId);
        if (selected) candidates = [selected, ...candidates.filter(item => item.id !== preferredSourceId)];
      }

      const failures: Record<string, string> = {};
      let lastError: unknown = null;
      const video = videoRef.current;

      for (let index = 0; index < candidates.length; index++) {
        const source = candidates[index];
        if (request !== requestRef.current) return;
        const label = source.server || `Server ${index + 1}`;
        const headers = { ...(source.headers || {}) };
        headersRef.current = headers;

        try {
          const drmConfig = await buildShakaDrmConfig(source.drm);
          if (request !== requestRef.current) return;

          const playlistKey = source.licenseKey || channel.licenseKey;
          if (playlistKey) {
            const keys = parsePlaylistClearKeys(playlistKey);
            if (Object.keys(keys).length) {
              drmConfig.clearKeys = { ...keys, ...(drmConfig.clearKeys || {}) };
            }
          }

          await player.unload().catch(() => {});
          if (request !== requestRef.current) return;

          if (video) {
            video.onerror = null;
            video.pause();
            video.removeAttribute('src');
            video.load();
          }

          // Use Chromium's native path for plain MP4 streams; wait for metadata
          // so failed or inaccessible files can fall through to the next server.
          if (video && source.type === 'mp4' && Object.keys(headers).length === 0 && !source.drm && !playlistKey) {
            nativePlaybackRef.current = true;
            setQualityLabel('N/A');
            await new Promise<void>((resolve, reject) => {
              let settled = false;
              const cleanup = () => {
                window.clearTimeout(timer);
                video.removeEventListener('loadedmetadata', onReady);
                video.removeEventListener('error', onError);
              };
              const finish = (error?: Error) => {
                if (settled) return;
                settled = true;
                cleanup();
                error ? reject(error) : resolve();
              };
              const onReady = () => finish();
              const onError = () => finish(new Error(video.error
                ? `MP4 media error ${video.error.code}`
                : 'The MP4 stream could not be loaded.'));
              const timer = window.setTimeout(() => finish(new Error('MP4 source timed out while loading.')), 12000);
              video.addEventListener('loadedmetadata', onReady, { once: true });
              video.addEventListener('error', onError, { once: true });
              video.src = source.url;
              video.load();
              video.play().catch(() => { /* The explicit Play button handles autoplay restrictions. */ });
              if (video.readyState >= 1) finish();
            });
            if (request !== requestRef.current) return;
            try { await video.play(); } catch { setNeedsPlay(true); }
          } else {
            player.configure({
              drm: drmConfig,
              abr: { enabled: true },
              streaming: { bufferingGoal: 20, rebufferingGoal: 2, bufferBehind: 30 },
            });
            const mimeType = source.type === 'mpd' ? 'application/dash+xml'
              : source.type === 'hls' ? 'application/x-mpegurl' : undefined;
            nativePlaybackRef.current = false;
            await player.load(source.url, undefined, mimeType);
            if (request !== requestRef.current) return;
            if (video) {
              video.muted = false;
              try { await video.play(); } catch { setNeedsPlay(true); }
            }
          }

          if (request !== requestRef.current) return;
          fallbackInProgressRef.current = false;
          setActiveSourceId(source.id);
          setActiveServer(label);
          setPlaybackError('');
          setIsLoading(false);
          setIsPlaying(Boolean(video && !video.paused));
          setSourceErrors(failures);
          return;
        } catch (error) {
          if (request !== requestRef.current) return;
          const description = error instanceof Error ? error.message : 'Source failed';
          failures[source.id] = description;
          lastError = error;
          console.warn(`Source ${label} failed; trying next available source.`, error);
          await player.unload().catch(() => {});
        }
      }

      fallbackInProgressRef.current = false;
      setSourceErrors(failures);
      const lastMessage = await describeShakaError(lastError);
      const tried = candidates.length;
      const errorSummary = Object.entries(failures)
        .map(([id, reason]) => {
          const label = candidates.find(item => item.id === id)?.server || 'Source';
          return `${label}: ${reason}`;
        })
        .join(' · ');
      setPlaybackError(tried > 1
        ? `All ${tried} available sources failed. ${errorSummary || lastMessage}`
        : lastMessage || 'The stream could not be played.');
      setIsLoading(false);
    } catch (error: any) {
      if (request !== requestRef.current) return;
      fallbackInProgressRef.current = false;
      console.error('Error loading stream:', error);
      const message = await describeShakaError(error);
      const code = error?.code ? ` (Shaka code ${error.code})` : '';
      setPlaybackError(message + code);
      setIsLoading(false);
    }
  };

  const cycleAudio = () => {
    const player = playerRef.current;
    if (!player) return;
    const tracks = player.getAudioLanguagesAndRoles?.() || [];
    const languages = Array.from(new Set(tracks.map((track: any) => track.language).filter(Boolean)));
    if (!languages.length) return;
    const next = languages[(languages.indexOf(audioLabel) + 1) % languages.length];
    player.selectAudioLanguage(next);
    setAudioLabel(next);
  };

  const cycleQuality = () => {
    const player = playerRef.current;
    if (!player) return;
    if (nativePlaybackRef.current) {
      setQualityLabel('N/A');
      return;
    }

    const tracks = (player.getVariantTracks?.() || []).filter((track: any) =>
      Number.isFinite(track.height) &&
      track.height > 0 &&
      track.allowedByApplication !== false &&
      track.allowedByKeySystem !== false
    );
    const heights = Array.from(new Set(tracks.map((track: any) => track.height)))
      .sort((a: number, b: number) => b - a);

    if (!heights.length) {
      setQualityLabel('N/A');
      return;
    }

    const currentHeight = qualityLabel === 'Auto' || qualityLabel === 'N/A'
      ? null
      : Number.parseInt(qualityLabel, 10);
    const currentIndex = currentHeight === null ? -1 : heights.indexOf(currentHeight);

    // Returning to Auto re-enables Shaka's adaptive bitrate selection.
    if (currentIndex === heights.length - 1) {
      player.configure({ abr: { enabled: true } });
      setQualityLabel('Auto');
      return;
    }

    const nextHeight = heights[currentIndex + 1];
    const candidates = tracks.filter((track: any) => track.height === nextHeight);
    const selectedTrack = candidates.find((track: any) => track.active) ||
      candidates.reduce((best: any, track: any) =>
        !best || (track.bandwidth || 0) > (best.bandwidth || 0) ? track : best, null);

    if (!selectedTrack) {
      setQualityLabel('N/A');
      return;
    }

    try {
      player.configure({ abr: { enabled: false } });
      player.selectVariantTrack(selectedTrack, true);
      setQualityLabel(nextHeight + 'p');
    } catch (error) {
      console.error('Quality selection failed:', error);
    }
  };

  const toggleSubtitles = () => {
    const player = playerRef.current;
    if (!player) return;
    const tracks = player.getTextTracks?.() || [];
    if (subtitleLabel !== 'Off') {
      player.setTextTrackVisibility(false);
      setSubtitleLabel('Off');
    } else if (tracks.length) {
      player.selectTextTrack(tracks[0]);
      player.setTextTrackVisibility(true);
      setSubtitleLabel(tracks[0].language || tracks[0].label || 'On');
    }
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
    else document.exitFullscreen().catch(() => {});
  };
  const formatTime = (timestamp: number) => new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const changeChannelBy = (direction: number) => {
    if (!channels.length) return;
    const currentIndex = channels.findIndex(item => item.id === channel.id);
    const nextIndex = (currentIndex + direction + channels.length) % channels.length;
    const nextChannel = channels[nextIndex];
    if (nextChannel) onChannelChange(nextChannel);
  };

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.isContentEditable || target?.matches('input, textarea, select, button, a, [role="button"]')) return;

      if (event.key === 'Escape') {
        setIsPlaylistOpen(false);
        setIsSettingsOpen(false);
        return;
      }
      if (event.code === 'Space') {
        event.preventDefault();
        const video = videoRef.current;
        if (video) {
          if (video.paused) video.play().catch(() => setNeedsPlay(true));
          else video.pause();
        }
      } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault();
        const video = videoRef.current;
        if (!video) return;
        video.volume = Math.max(0, Math.min(1, video.volume + (event.key === 'ArrowUp' ? 0.05 : -0.05)));
        setVolumePercent(Math.round(video.volume * 100));
      } else if (event.key.toLowerCase() === 'm') {
        const video = videoRef.current;
        if (video) video.muted = !video.muted;
      } else if (event.key.toLowerCase() === 'f') {
        toggleFullscreen();
      } else if (event.key === 'PageUp') {
        event.preventDefault();
        changeChannelBy(-1);
      } else if (event.key === 'PageDown') {
        event.preventDefault();
        changeChannelBy(1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [channels, channel.id, onChannelChange]);

  return (
    <div className="h-full w-full flex flex-col bg-black relative">
      <div className="absolute top-0 left-0 right-0 h-16 bg-zinc-950/80 backdrop-blur-md border-b border-white/5 z-30 flex items-center justify-between px-6">
        <button onClick={onBack} className="btn-icon flex items-center gap-2 px-3 py-2 rounded-md text-zinc-400 hover:text-white"><ArrowLeft size={18} /><span className="text-sm font-medium">Back</span></button>
        <div className="flex items-center gap-3 absolute left-1/2 -translate-x-1/2 min-w-0 max-w-[45%]">
          {channel.logo && <img src={channel.logo} alt="" className="w-8 h-8 rounded bg-zinc-900 object-contain p-1 border border-zinc-800" onError={e => { e.currentTarget.style.display = 'none'; }} />}
          <span className="text-sm font-semibold text-zinc-100 tracking-tight truncate hidden sm:block">{channel.name}</span>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setIsPlaylistOpen(!isPlaylistOpen)} className="btn-icon p-2 rounded-md text-zinc-400 hover:text-white" title="Channels, categories and favourites"><List size={18} /></button>
          <div className="relative">
            <button onClick={() => setIsSettingsOpen(!isSettingsOpen)} className="btn-icon p-2 rounded-md text-zinc-400 hover:text-white" title="Settings"><Settings size={18} /></button>
            {isSettingsOpen && <div className="absolute right-0 top-full mt-2 w-56 bg-zinc-900 border border-zinc-800 rounded-lg shadow-2xl py-1 z-50">
              <div className="px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 border-b border-zinc-800 mb-1">Playback</div>
              <button onClick={cycleAudio} className="w-full text-left px-3 py-2 text-sm text-zinc-300 hover:bg-zinc-800 flex justify-between">Audio <span className="text-xs text-zinc-500">{audioLabel}</span></button>
              <button onClick={cycleQuality} className="w-full text-left px-3 py-2 text-sm text-zinc-300 hover:bg-zinc-800 flex justify-between">Quality <span className="text-xs text-zinc-500">{qualityLabel}</span></button>
              <button onClick={toggleSubtitles} className="w-full text-left px-3 py-2 text-sm text-zinc-300 hover:bg-zinc-800 flex justify-between">Subtitles <span className="text-xs text-zinc-500">{subtitleLabel}</span></button>
              <div className="border-t border-zinc-800 my-1" />
              <button onClick={toggleFullscreen} className="w-full text-left px-3 py-2 text-sm text-zinc-300 hover:bg-zinc-800 flex items-center gap-2"><Maximize size={14} /> Fullscreen</button>
            </div>}
          </div>
          <button onClick={toggleFullscreen} className="btn-icon p-2 rounded-md text-zinc-400 hover:text-white" title="Fullscreen"><Maximize size={18} /></button>
        </div>
      </div>

      <div className="flex-1 video-area flex items-center justify-center relative min-h-0" onWheel={event => { event.preventDefault(); const video = videoRef.current; if (!video) return; const next = Math.max(0, Math.min(1, video.volume + (event.deltaY < 0 ? 0.05 : -0.05))); video.volume = next; setVolumePercent(Math.round(next * 100)); }}>
        <video ref={videoRef} className="w-full h-full object-contain" playsInline autoPlay onVolumeChange={event => setVolumePercent(Math.round(event.currentTarget.volume * 100))} />
        <div className="absolute bottom-5 right-5 z-10 rounded-md border border-zinc-700 bg-zinc-950/80 px-3 py-1.5 text-xs text-zinc-200 pointer-events-none">Mouse wheel: Volume {volumePercent}%</div>
        {(isLoading || playbackError || needsPlay) && <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/70 p-6 text-center">
          <div className="max-w-lg">
            {isLoading ? <><Loader2 className="mx-auto mb-3 animate-spin text-zinc-300" size={30} /><p className="text-sm text-zinc-200">Connecting to {channel.name}…</p></> :
              needsPlay ? <button onClick={() => { videoRef.current?.play().then(() => setNeedsPlay(false)).catch(() => setPlaybackError('Playback was blocked by the system.')); }} className="inline-flex items-center gap-2 rounded-md bg-white px-4 py-2 text-sm font-semibold text-black"><Play size={16} /> Play stream</button> :
              <><AlertCircle className="mx-auto mb-3 text-red-400" size={30} /><p className="text-sm font-semibold text-white">Unable to play this channel</p><p className="mt-2 break-words text-xs text-zinc-400">{playbackError}</p><button onClick={() => playerRef.current && loadStream(playerRef.current)} className="mt-4 rounded-md border border-zinc-700 px-4 py-2 text-xs text-zinc-200 hover:bg-zinc-800">Retry</button></>}
          </div>
        </div>}
        {epgData?.current && !playbackError && !isLoading && <div className="absolute bottom-6 left-6 right-6 z-10 pointer-events-none"><div className="bg-zinc-950/90 backdrop-blur-md border border-zinc-800 rounded-lg p-4 shadow-2xl pointer-events-auto max-w-2xl mx-auto">
          <div className="flex items-center gap-4 mb-3"><span className="px-2 py-0.5 rounded bg-red-500/10 border border-red-500/20 text-red-400 text-[10px] font-semibold uppercase">Live</span><span className="text-xs font-mono text-zinc-500">{formatTime(epgData.current.start)} - {formatTime(epgData.current.stop)}</span></div>
          <div className="h-1 progress-track rounded-full overflow-hidden mb-3"><div className="h-full progress-fill rounded-full" style={{ width: `${epgData.progress}%` }} /></div>
          <div className="text-sm font-medium text-zinc-100">{epgData.current.title}</div>
          {epgData.next && <div className="text-xs text-zinc-500 mt-1">Up next: {epgData.next.title} at {formatTime(epgData.next.start)}</div>}
        </div></div>}
      </div>

      <div className={`slide-panel ${isPlaylistOpen ? 'open' : 'closed'} absolute top-0 right-0 bottom-0 w-80 max-w-[90vw] bg-zinc-950/95 backdrop-blur-xl border-l border-zinc-800 z-40 flex flex-col shadow-2xl`}>
        <div className="h-16 border-b border-zinc-800 flex items-center justify-between px-4 flex-shrink-0"><span className="text-xs font-semibold uppercase tracking-wider text-zinc-300">Browse channels</span><button onClick={() => setIsPlaylistOpen(false)} className="btn-icon p-1.5 rounded text-zinc-400 hover:text-white"><X size={18} /></button></div>
        <div className="p-3 border-b border-zinc-800 space-y-3">
          <div className="relative"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search channels" className="w-full rounded-md border border-zinc-800 bg-zinc-900 py-2 pl-9 pr-3 text-sm text-white outline-none focus:border-zinc-600" /></div>
          <div className="flex gap-2"><button onClick={() => setFavoriteOnly(false)} className={`rounded px-3 py-1.5 text-xs ${!favoriteOnly ? 'bg-zinc-700 text-white' : 'bg-zinc-900 text-zinc-400'}`}>All channels</button><button onClick={() => setFavoriteOnly(true)} className={`inline-flex items-center gap-1 rounded px-3 py-1.5 text-xs ${favoriteOnly ? 'bg-zinc-700 text-white' : 'bg-zinc-900 text-zinc-400'}`}><Star size={12} /> Favourites</button></div>
          <select value={category} onChange={e => setCategory(e.target.value)} className="w-full rounded-md border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-200 outline-none"><option value="All">All categories</option>{categories.slice(1).map(item => <option key={item} value={item}>{item}</option>)}</select>
        </div>
        <div className="flex-1 overflow-y-auto p-2">
          {visibleChannels.map(ch => <div key={ch.id} className={`channel-row flex items-center gap-3 px-3 py-2.5 rounded ${channel.id === ch.id ? 'active' : 'border-l-2 border-transparent'}`}>
            <button onClick={() => { onChannelChange(ch); setIsPlaylistOpen(false); }} className="flex min-w-0 flex-1 items-center gap-3 text-left">
              {ch.logo ? <img src={ch.logo} alt="" className="w-8 h-8 rounded bg-zinc-900 object-contain p-1 border border-zinc-800 flex-shrink-0" onError={e => { e.currentTarget.style.visibility = 'hidden'; }} /> : <div className="w-8 h-8 rounded bg-zinc-900 border border-zinc-800 flex-shrink-0" />}
              <span className="min-w-0 flex-1"><span className={`block truncate text-sm font-medium ${channel.id === ch.id ? 'text-white' : 'text-zinc-300'}`}>{ch.name}</span><span className="block truncate text-xs text-zinc-500">{ch.category}</span></span>
            </button>
            <button onClick={() => setFavorites(current => current.includes(ch.id) ? current.filter(id => id !== ch.id) : [...current, ch.id])} className={favorites.includes(ch.id) ? 'text-yellow-400' : 'text-zinc-600 hover:text-yellow-400'} title="Toggle favourite"><Star size={15} fill={favorites.includes(ch.id) ? 'currentColor' : 'none'} /></button>
          </div>)}
          {!visibleChannels.length && <p className="px-3 py-8 text-center text-xs text-zinc-500">No channels found.</p>}
        </div>
      </div>
    </div>
  );
}
