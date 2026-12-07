import { useState, useEffect, useRef, useMemo } from 'react';
import { ArrowLeft, List, Settings, Maximize, X, Search, Star, Play, Pause, SkipBack, SkipForward, Server, Volume2, Loader2, AlertCircle, Check, RefreshCw } from 'lucide-react';
import shaka from 'shaka-player/dist/shaka-player.ui.js';
import { Channel, ChannelSource } from '../utils/m3uParser';
import { fetchEPG, EPGData } from '../utils/epg';
import { resolveStream, ResolvedStream } from '../utils/liveTgProvider';
import { buildShakaDrmConfig } from '../utils/streamDrm';

const ELECTRON_MANAGED_HEADERS = new Set(['cookie', 'user-agent', 'referer']);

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
  if (detail?.code === 1001 && Array.isArray(detail.data)) {
    const status = Number(detail.data[1]);
    if (Number.isInteger(status) && status >= 400 && status <= 599) {
      let host = '';
      try { host = new URL(String(detail.data[0])).hostname; } catch { /* Keep the message generic. */ }
      const reason = status === 403
        ? 'The server rejected this request; its signed access token or required headers may be invalid or expired.'
        : status === 404
        ? 'The requested stream resource was not found.'
        : 'The stream server rejected the request.';
      return `HTTP ${status}${host ? ` from ${host}` : ''}. ${reason}`;
    }
  }
  if (detail?.code === 1002) {
    return 'The browser could not complete a stream request. This is usually a CORS or network-level failure.';
  }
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
  const [embedUrl, setEmbedUrl] = useState('');
  const [iframeUrl, setIframeUrl] = useState('');
  const [controlsVisible, setControlsVisible] = useState(true);
  const [activityTick, setActivityTick] = useState(0);
  const [channelListScrollTop, setChannelListScrollTop] = useState(0);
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
  const channelSourcesKey = JSON.stringify(channel.sources || []);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [favorites, setFavorites] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('iptv_favorites') || '[]'); } catch { return []; }
  });
  const channelListRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const playerRef = useRef<shaka.Player | null>(null);
  const requestRef = useRef(0);
  const nativePlaybackRef = useRef(false);
  const fallbackInProgressRef = useRef(false);
  const sourceQueueRef = useRef<ResolvedStream[]>([]);
  const activeSourceIndexRef = useRef(-1);
  const loadStreamRef = useRef<((player: shaka.Player, preferredSourceId?: string) => Promise<void>) | null>(null);

  useEffect(() => {
    headersRef.current = channel.headers || {};
  }, [channel.id, channelHeadersKey]);

  const categories = useMemo(() => ['All', ...Array.from(new Set(channels.map(ch => ch.category || 'Uncategorized'))).sort()], [channels]);
  const visibleChannels = useMemo(() => channels.filter(ch =>
    (category === 'All' || (ch.category || 'Uncategorized') === category) &&
    (!favoriteOnly || favorites.includes(ch.id)) &&
    (!search || ch.name.toLowerCase().includes(search.toLowerCase()))
  ), [channels, category, favoriteOnly, favorites, search]);

  const channelRowHeight = 60;
  const channelListStart = Math.max(0, Math.floor(channelListScrollTop / channelRowHeight) - 8);
  const channelListEnd = Math.min(visibleChannels.length, channelListStart + 28);
  const windowedChannels = visibleChannels.slice(channelListStart, channelListEnd);

  useEffect(() => { localStorage.setItem('iptv_favorites', JSON.stringify(favorites)); }, [favorites]);

  useEffect(() => {
    setChannelListScrollTop(0);
    if (channelListRef.current) channelListRef.current.scrollTop = 0;
  }, [search, category, favoriteOnly]);

  useEffect(() => {
    if (!isPlaylistOpen || drawerTab !== 'channels' || !channelListRef.current) return;
    const index = visibleChannels.findIndex(item => item.id === channel.id);
    if (index >= 0) {
      const top = Math.max(0, (index - 4) * channelRowHeight);
      channelListRef.current.scrollTop = top;
      setChannelListScrollTop(top);
    }
  }, [isPlaylistOpen, drawerTab, channel.id, visibleChannels]);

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
    let videoErrorHandler: (() => void) | null = null;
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
        for (const [name, value] of Object.entries(headersRef.current)) {
          if (!ELECTRON_MANAGED_HEADERS.has(name.toLowerCase())) request.headers[name] = value;
        }
      });
      player.addEventListener('error', async (event: any) => {
        const detail = event.detail;
        if (fallbackInProgressRef.current) return;

        const nextIndex = activeSourceIndexRef.current + 1;
        const nextSource = sourceQueueRef.current[nextIndex];
        if (nextSource && loadStreamRef.current) {
          console.warn('Active stream failed; switching to the next source:', nextSource.server);
          fallbackInProgressRef.current = true;
          setPlaybackError(`Stream interrupted. Trying ${nextSource.server || 'the next source'}…`);
          await loadStreamRef.current(player, nextSource.id);
          return;
        }

        void window.premiumIptv?.clearStreamHeaders().catch(() => {});
        console.error('Shaka playback error:', detail);
        const message = await describeShakaError(detail);
        setPlaybackError(detail?.code ? `Playback error ${detail.code}: ${message}` : message);
        setIsLoading(false);
      });
      player.addEventListener('buffering', (event: any) => setIsLoading(Boolean(event.buffering)));
      const video = videoRef.current;
      if (video) {
        videoErrorHandler = () => {
          if (fallbackInProgressRef.current) return;
          const nextIndex = activeSourceIndexRef.current + 1;
          const nextSource = sourceQueueRef.current[nextIndex];
          if (nextSource && loadStreamRef.current) {
            fallbackInProgressRef.current = true;
            setPlaybackError(`Stream interrupted. Trying ${nextSource.server || 'the next source'}…`);
            void loadStreamRef.current(player, nextSource.id);
          } else if (nativePlaybackRef.current) {
            void window.premiumIptv?.clearStreamHeaders().catch(() => {});
            setPlaybackError('This stream stopped or became unavailable.');
            setIsLoading(false);
          }
        };
        video.addEventListener('error', videoErrorHandler);
      }
      // The app renders its own Vega-style player controls over the video.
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
      void window.premiumIptv?.clearStreamHeaders().catch(() => {});
      if (videoErrorHandler && videoRef.current) videoRef.current.removeEventListener('error', videoErrorHandler);
      if (player) player.destroy();
    };
  }, []);

  useEffect(() => {
    const player = playerRef.current;
    if (player && channel.url) loadStream(player);
  }, [channel.id, channel.url, channelHeadersKey, channelSourcesKey]);

  const loadStream = async (player: shaka.Player, preferredSourceId?: string) => {
    const request = ++requestRef.current;
    await window.premiumIptv?.clearStreamHeaders().catch(() => {});
    setPlaybackError('');
    setIsLoading(true);
    setNeedsPlay(false);
    setSourceErrors({});
    setAvailableSources([]);
    setActiveSourceId('');
    setActiveServer('');
    setEmbedUrl('');
    setIframeUrl('');
    fallbackInProgressRef.current = true;
    nativePlaybackRef.current = false;

    try {
      setAudioLabel('Auto');
      setQualityLabel('Auto');
      setSubtitleLabel('Off');

      // Resolve fresh signed links just before playback; never persist expired URLs.
      const sourceIds = Array.from(new Set([
        channel.apiChannelId,
        ...(channel.sources || []).map(source => source.apiChannelId),
      ].filter((value): value is string => Boolean(value))));
      const resolved = await resolveStream(
        channel.url,
        channel.name,
        channel.tvgId,
        sourceIds,
      ).catch(() => null);
      if (request !== requestRef.current) return;
      const providerEmbedUrl = resolved?.embedUrl || '';
      setEmbedUrl(providerEmbedUrl);

      const playlistSources: ResolvedStream[] = (channel.sources || []).map((source: ChannelSource, index) => ({
        id: `playlist-${source.id}`,
        url: source.url,
        type: source.manifestType === 'mpd' ? 'mpd'
          : source.manifestType === 'hls' ? 'hls'
          : source.manifestType === 'mp4' ? 'mp4'
          : /\.mpd(?:$|[?#])/i.test(source.url) ? 'mpd'
          : /\.m3u8(?:$|[?#])/i.test(source.url) ? 'hls'
          : /\.(?:mp4|m4v)(?:$|[?#])/i.test(source.url) ? 'mp4' : 'auto',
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
            : /\.m3u8(?:$|[?#])/i.test(channel.url) ? 'hls'
            : /\.mpd(?:$|[?#])/i.test(channel.url) ? 'mpd'
            : /\.(?:mp4|m4v)(?:$|[?#])/i.test(channel.url) ? 'mp4' : 'auto',
          headers: channel.headers || {},
          server: 'Playlist primary',
          licenseKey: channel.licenseKey,
        });
      }

      // Keep every unique source and show it in the in-player server selector.
      const sourceFingerprint = (item: ResolvedStream) => JSON.stringify([
        item.url,
        item.headers || {},
        item.drm || null,
        item.licenseKey || null,
      ]);
      candidates = candidates.filter((item, index, list) =>
        Boolean(item.url) && list.findIndex(other => sourceFingerprint(other) === sourceFingerprint(item)) === index
      );
      setAvailableSources(candidates);
      if (!candidates.length) {
        if (providerEmbedUrl) {
          await player.unload().catch(() => {});
          const previousVideo = videoRef.current;
          if (previousVideo) {
            previousVideo.pause();
            previousVideo.removeAttribute('src');
            previousVideo.load();
          }
          fallbackInProgressRef.current = false;
          setIframeUrl(providerEmbedUrl);
          setActiveSourceId('embed');
          setActiveServer('TG TV embedded player');
          setPlaybackError('');
          setIsLoading(false);
          setIsPlaying(false);
          return;
        }
        throw new Error('No playable source or official embed player was returned for this channel.');
      }

      if (preferredSourceId) {
        const selected = candidates.find(item => item.id === preferredSourceId);
        if (selected) candidates = [selected, ...candidates.filter(item => item.id !== preferredSourceId)];
      }
      sourceQueueRef.current = candidates;
      activeSourceIndexRef.current = -1;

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
          await window.premiumIptv?.setStreamHeaders(source.url, headers).catch(error => {
            console.warn('Could not apply restricted stream headers:', error);
          });
          if (request !== requestRef.current) return;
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
          activeSourceIndexRef.current = index;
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

      activeSourceIndexRef.current = sourceQueueRef.current.length - 1;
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
      await window.premiumIptv?.clearStreamHeaders().catch(() => {});
      if (providerEmbedUrl) {
        setIframeUrl(providerEmbedUrl);
        setActiveSourceId('embed');
        setActiveServer('TG TV embedded player');
        setPlaybackError('');
        setIsLoading(false);
        setIsPlaying(false);
        return;
      }
      setPlaybackError(tried > 1
        ? `All ${tried} available sources failed. ${errorSummary || lastMessage}`
        : lastMessage || 'The stream could not be played.');
      setIsLoading(false);
    } catch (error: any) {
      if (request !== requestRef.current) return;
      await window.premiumIptv?.clearStreamHeaders().catch(() => {});
      fallbackInProgressRef.current = false;
      console.error('Error loading stream:', error);
      const message = await describeShakaError(error);
      const code = error?.code ? ` (Shaka code ${error.code})` : '';
      setPlaybackError(message + code);
      setIsLoading(false);
    }
  };

  loadStreamRef.current = loadStream;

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

  const showPlayerControls = () => {
    setControlsVisible(true);
    setActivityTick(value => value + 1);
  };

  useEffect(() => {
    if (!controlsVisible || isPlaylistOpen || isSettingsOpen || isLoading || playbackError || needsPlay) return;
    const timer = window.setTimeout(() => setControlsVisible(false), 3600);
    return () => window.clearTimeout(timer);
  }, [activityTick, controlsVisible, isPlaylistOpen, isSettingsOpen, isLoading, playbackError, needsPlay, channel.id]);

  const togglePlayback = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) video.play().catch(() => setNeedsPlay(true));
    else video.pause();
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
    <div
      id="player-stage"
      className={`vega-player h-full w-full relative overflow-hidden bg-black text-white ${controlsVisible || isPlaylistOpen || isSettingsOpen ? 'vega-controls-visible' : 'vega-controls-hidden'}`}
      onMouseMove={showPlayerControls}
      onTouchStart={showPlayerControls}
    >
      <div className="vega-player-top">
        <button onClick={onBack} className="vega-icon-button" aria-label="Back to channels" title="Back"><ArrowLeft size={19} /></button>
        <div className="vega-now-playing">
          <div className="vega-channel-logo">
            {channel.logo ? <img src={channel.logo} alt="" onError={event => { event.currentTarget.style.display = 'none'; }} /> : <span>{channel.name.slice(0, 1).toUpperCase()}</span>}
          </div>
          <div className="vega-channel-heading">
            <div className="vega-channel-title">{channel.name}</div>
            <div className="vega-channel-meta"><span className="vega-live-dot" /> LIVE <span className="vega-meta-separator">·</span> {channel.category || 'Live TV'}{activeServer ? <><span className="vega-meta-separator">·</span> {activeServer}</> : null}</div>
          </div>
        </div>
        <div className="vega-top-actions">
          <button onClick={() => { setDrawerTab('sources'); setIsPlaylistOpen(true); }} className="vega-pill-button" title="Choose a stream source"><Server size={15} /><span>Sources</span>{availableSources.length > 0 && <small>{availableSources.length}</small>}</button>
          <div className="relative">
            <button onClick={() => setIsSettingsOpen(!isSettingsOpen)} className="vega-icon-button" aria-label="Player settings" title="Player settings"><Settings size={18} /></button>
            {isSettingsOpen && <div className="vega-menu">
              <div className="vega-menu-label">Playback</div>
              <button onClick={cycleAudio}>Audio <span>{audioLabel}</span></button>
              <button onClick={cycleQuality}>Quality <span>{qualityLabel}</span></button>
              <button onClick={toggleSubtitles}>Subtitles <span>{subtitleLabel}</span></button>
              <div className="vega-menu-divider" />
              <button onClick={() => { setIsSettingsOpen(false); onOpenSettings(); }}>Network & DNS <span>Settings</span></button>
              <button onClick={toggleFullscreen}><Maximize size={14} /> Fullscreen</button>
            </div>}
          </div>
          <button onClick={toggleFullscreen} className="vega-icon-button" aria-label="Fullscreen" title="Fullscreen"><Maximize size={18} /></button>
        </div>
      </div>

      <div className="vega-video-stage" onClick={event => {
        if (event.target === event.currentTarget || event.target === videoRef.current) showPlayerControls();
      }} onDoubleClick={toggleFullscreen} onWheel={event => {
        event.preventDefault();
        const video = videoRef.current;
        if (!video) return;
        const next = Math.max(0, Math.min(1, video.volume + (event.deltaY < 0 ? 0.05 : -0.05)));
        video.volume = next;
        setVolumePercent(Math.round(next * 100));
      }}>
        <video
          ref={videoRef}
          className="vega-video"
          playsInline
          autoPlay
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onVolumeChange={event => setVolumePercent(Math.round(event.currentTarget.volume * 100))}
        />
        {iframeUrl && <iframe
          key={iframeUrl}
          src={iframeUrl}
          title={`${channel.name} — TG TV player`}
          className="vega-embed-frame"
          allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />}

        {(isLoading || playbackError || needsPlay) && <div className="vega-playback-state">
          <div className="vega-state-content">
            {isLoading ? <><Loader2 className="vega-loading-icon" size={28} /><p>Connecting to {channel.name}</p><span>{availableSources.length > 1 ? `Checking ${availableSources.length} available sources` : 'Preparing live stream'}</span></> :
              needsPlay ? <><button onClick={() => videoRef.current?.play().then(() => setNeedsPlay(false)).catch(() => setPlaybackError('Playback was blocked by the system.'))} className="vega-primary-button"><Play size={16} /> Play stream</button><span>Playback needs a click to start</span></> :
              <><AlertCircle size={28} className="vega-error-icon" /><h2>Unable to play this channel</h2><p>{playbackError}</p><div className="vega-error-actions"><button onClick={() => playerRef.current && loadStream(playerRef.current)} className="vega-primary-button"><RefreshCw size={14} /> Retry all sources</button><button onClick={() => { setDrawerTab('sources'); setIsPlaylistOpen(true); }} className="vega-secondary-button"><Server size={14} /> Choose source</button></div></>}
          </div>
        </div>}

        {epgData?.current && !iframeUrl && !playbackError && !isLoading && <div className="vega-programme">
          <div className="vega-programme-top"><span className="vega-programme-live">Live</span><span>{formatTime(epgData.current.start)} – {formatTime(epgData.current.stop)}</span></div>
          <div className="vega-programme-title">{epgData.current.title}</div>
          <div className="vega-programme-track"><span style={{ width: `${epgData.progress}%` }} /></div>
          {epgData.next && <div className="vega-programme-next">Up next <strong>{epgData.next.title}</strong> · {formatTime(epgData.next.start)}</div>}
        </div>}
      </div>

      <div className="vega-player-dock">
        <div className="vega-dock-channel">
          <span className="vega-dock-category">{channel.category || 'Live television'}</span>
          <strong>{channel.name}</strong>
          <span className="vega-dock-source">{activeServer || (availableSources.length ? `${availableSources.length} sources available` : 'Live stream')}</span>
        </div>
        <div className="vega-dock-center">
          <button onClick={() => changeChannelBy(-1)} className="vega-icon-button" title="Previous channel"><SkipBack size={18} /></button>
          {iframeUrl
            ? <span className="vega-embed-status">TG TV player</span>
            : <button onClick={togglePlayback} className="vega-play-button" title={isPlaying ? 'Pause' : 'Play'}>{isPlaying ? <Pause size={19} fill="currentColor" /> : <Play size={19} fill="currentColor" />}</button>}
          <button onClick={() => changeChannelBy(1)} className="vega-icon-button" title="Next channel"><SkipForward size={18} /></button>
        </div>
        <div className="vega-dock-actions">
          {!iframeUrl && <label className="vega-volume-control" title="Volume">
            <Volume2 size={16} />
            <input type="range" min="0" max="100" step="1" value={volumePercent} onChange={event => {
              const value = Number(event.target.value);
              if (videoRef.current) videoRef.current.volume = value / 100;
              setVolumePercent(value);
            }} aria-label="Volume" />
            <span>{volumePercent}%</span>
          </label>}
          <button onClick={() => { setDrawerTab('channels'); setIsPlaylistOpen(true); }} className="vega-pill-button" title="Browse channels"><List size={15} /><span>Channels</span></button>
          <button onClick={() => { setDrawerTab('sources'); setIsPlaylistOpen(true); }} className="vega-pill-button" title="Select playback source"><Server size={15} /><span>Sources</span></button>
        </div>
      </div>

      <div className={`vega-side-panel ${isPlaylistOpen ? 'visible' : ''}`} aria-hidden={!isPlaylistOpen}>
        <div className="vega-panel-header">
          <div><span className="vega-panel-eyebrow">Channel library</span><h2>{drawerTab === 'channels' ? 'Channels' : 'Playback sources'}</h2></div>
          <button onClick={() => setIsPlaylistOpen(false)} className="vega-icon-button" aria-label="Close panel"><X size={18} /></button>
        </div>
        <div className="vega-panel-tabs">
          <button onClick={() => setDrawerTab('channels')} className={drawerTab === 'channels' ? 'active' : ''}>Channels <span>{channels.length}</span></button>
          <button onClick={() => setDrawerTab('sources')} className={drawerTab === 'sources' ? 'active' : ''}>Sources <span>{availableSources.length}</span></button>
        </div>

        {drawerTab === 'channels' ? <>
          <div className="vega-panel-filters">
            <div className="vega-search"><Search size={14} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search channels" /></div>
            <select value={category} onChange={event => setCategory(event.target.value)} aria-label="Channel category">
              {categories.map(item => <option key={item} value={item}>{item === 'All' ? 'All categories' : item}</option>)}
            </select>
            <button onClick={() => setFavoriteOnly(!favoriteOnly)} className={`vega-favorites-filter ${favoriteOnly ? 'active' : ''}`}><Star size={13} fill={favoriteOnly ? 'currentColor' : 'none'} /> Favourites</button>
          </div>
          <div
            ref={channelListRef}
            className="vega-panel-list"
            onScroll={event => {
              const next = Math.floor(event.currentTarget.scrollTop / channelRowHeight) * channelRowHeight;
              setChannelListScrollTop(previous => previous === next ? previous : next);
            }}
          >
            {channelListStart > 0 && <div aria-hidden="true" style={{ height: channelListStart * channelRowHeight }} />}
            {windowedChannels.map((item, index) => {
              const channelIndex = channelListStart + index;
              return <div key={item.id} className={`vega-channel-row ${item.id === channel.id ? 'selected' : ''}`}>
                <button onClick={() => { onChannelChange(item); setIsPlaylistOpen(false); }} className="vega-channel-select">
                  <span className="vega-channel-index">{String(channelIndex + 1).padStart(2, '0')}</span>
                  <span className="vega-row-logo">{item.logo ? <img src={item.logo} alt="" loading="lazy" onError={event => { event.currentTarget.style.display = 'none'; }} /> : item.name.slice(0, 1).toUpperCase()}</span>
                  <span className="vega-row-copy"><strong>{item.name}</strong><small>{item.category || 'Uncategorized'}{item.sources?.length > 1 ? ` · ${item.sources.length} sources` : ''}</small></span>
                </button>
                <button onClick={() => setFavorites(current => current.includes(item.id) ? current.filter(id => id !== item.id) : [...current, item.id])} className={`vega-row-favorite ${favorites.includes(item.id) ? 'active' : ''}`} title="Toggle favourite"><Star size={14} fill={favorites.includes(item.id) ? 'currentColor' : 'none'} /></button>
              </div>;
            })}
            {channelListEnd < visibleChannels.length && <div aria-hidden="true" style={{ height: (visibleChannels.length - channelListEnd) * channelRowHeight }} />}
            {!visibleChannels.length && <div className="vega-empty-state">No channels found.</div>}
          </div>
        </> : <>
          <div className="vega-panel-note">Signed playlist URLs refresh immediately when playback opens and every four minutes while playing. Alternate sources remain available as fallbacks.</div>
          <div className="vega-panel-list vega-source-list">
            {availableSources.map((source, index) => {
              const selected = activeSourceId === source.id;
              const failed = Boolean(sourceErrors[source.id]);
              return <button key={source.id} onClick={() => { setIsPlaylistOpen(false); loadStream(playerRef.current!, source.id); }} className={`vega-source-row ${selected ? 'selected' : ''}`}>
                <span className="vega-source-icon"><Server size={16} /></span>
                <span className="vega-row-copy"><strong>{source.server || `Source ${index + 1}`}</strong><small>{[source.quality, ...(source.tags || [])].filter(Boolean).join(' · ') || source.type.toUpperCase()}</small><em title={failed ? sourceErrors[source.id] : undefined}>{selected ? 'Currently playing' : failed ? sourceErrors[source.id] : 'Not tested yet'}</em></span>
                {selected ? <Check size={16} /> : failed ? <AlertCircle size={15} className="vega-source-error" /> : <Server size={14} className="vega-source-arrow" />}
              </button>;
            })}
            {embedUrl && <button onClick={() => { void window.premiumIptv?.clearStreamHeaders().catch(() => {}); setIframeUrl(embedUrl); setActiveSourceId('embed'); setActiveServer('TG TV embedded player'); setPlaybackError(''); setIsPlaylistOpen(false); }} className={`vega-source-row ${activeSourceId === 'embed' ? 'selected' : ''}`}>
              <span className="vega-source-icon"><Server size={16} /></span>
              <span className="vega-row-copy"><strong>Official TG TV player</strong><small>Website embed fallback</small><em>{activeSourceId === 'embed' ? 'Currently selected' : 'Use the embedded player'}</em></span>
              {activeSourceId === 'embed' ? <Check size={16} /> : <Server size={14} />}
            </button>}
            {!availableSources.length && !embedUrl && <div className="vega-empty-state">Source list is loading. Retry the channel to refresh its available sources.</div>}
          </div>
        </>}
      </div>
      {isPlaylistOpen && <button aria-label="Close channel panel" className="vega-panel-backdrop" onClick={() => setIsPlaylistOpen(false)} />}
    </div>
  );
}
