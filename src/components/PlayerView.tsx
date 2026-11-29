import { useState, useEffect, useRef } from 'react';
import { ArrowLeft, List, Settings, Maximize, X } from 'lucide-react';
import shaka from 'shaka-player/dist/shaka-player.ui.js';
import 'shaka-player/dist/controls.css';
import { Channel } from '../utils/m3uParser';
import { fetchEPG, EPGData } from '../utils/epg';

interface PlayerViewProps {
  channel: Channel;
  channels: Channel[];
  onBack: () => void;
  onChannelChange: (channel: Channel) => void;
}

export default function PlayerView({ channel, channels, onBack, onChannelChange }: PlayerViewProps) {
  const [epgData, setEpgData] = useState<EPGData | null>(null);
  const [isPlaylistOpen, setIsPlaylistOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [audioLabel, setAudioLabel] = useState('Auto');
  const [qualityLabel, setQualityLabel] = useState('Auto');
  const [subtitleLabel, setSubtitleLabel] = useState('Off');
  const videoRef = useRef<HTMLVideoElement>(null);
  const playerRef = useRef<shaka.Player | null>(null);

  useEffect(() => {
    if (channel.tvgId) {
      fetchEPG(channel.tvgId).then(setEpgData);
      const interval = setInterval(() => fetchEPG(channel.tvgId).then(setEpgData), 300000);
      return () => clearInterval(interval);
    }
  }, [channel.tvgId]);

  useEffect(() => {
    initPlayer();
    return () => {
      if (playerRef.current) {
        playerRef.current.destroy();
      }
    };
  }, []);

  useEffect(() => {
    if (playerRef.current && channel.url) {
      playStream();
    }
  }, [channel]);

  const initPlayer = async () => {
    if (!videoRef.current) return;

    shaka.polyfill.installAll();
    
    if (shaka.Player.isBrowserSupported()) {
      const player = new shaka.Player(videoRef.current);
      playerRef.current = player;
      
      // Initialize UI
      const ui = new shaka.ui.Overlay(player, videoRef.current.parentElement!, videoRef.current);
      ui.configure({
        addSeekBar: false,
        controlPanelElements: ['play_pause', 'mute', 'volume', 'fullscreen'],
      });

      playStream();
    }
  };

  const playStream = async () => {
    if (!playerRef.current) return;

    const player = playerRef.current;

    // Kodi ClearKey values are key-id:key pairs. Accept JSON maps as well.
    const clearKeys: Record<string, string> = {};
    if (channel.licenseKey) {
      try {
        const parsed = JSON.parse(channel.licenseKey);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          Object.assign(clearKeys, parsed);
        }
      } catch {
        channel.licenseKey.split(',').forEach(pair => {
          const separator = pair.indexOf(':');
          if (separator > 0) {
            const keyId = pair.slice(0, separator).trim();
            const key = pair.slice(separator + 1).trim();
            if (keyId && key) clearKeys[keyId] = key;
          }
        });
      }
    }

    try {
      player.configure({ drm: { clearKeys }, abr: { enabled: true } });
      await player.load(channel.url);
      setAudioLabel('Auto');
      setQualityLabel('Auto');
      setSubtitleLabel('Off');
    } catch (error) {
      console.error('Error loading stream:', error);
    }
  };

  const cycleAudio = () => {
    const player = playerRef.current;
    if (!player) return;
    const tracks = player.getAudioLanguagesAndRoles?.() || [];
    const languages = Array.from(new Set(tracks.map((track: any) => track.language).filter(Boolean)));
    if (!languages.length) return;
    const currentIndex = languages.indexOf(audioLabel);
    const next = languages[(currentIndex + 1) % languages.length];
    player.selectAudioLanguage(next);
    setAudioLabel(next);
  };

  const cycleQuality = () => {
    const player = playerRef.current;
    if (!player) return;
    const tracks = player.getVariantTracks?.() || [];
    const heights = Array.from(new Set(tracks.map((track: any) => track.height).filter(Boolean))).sort((a: any, b: any) => b - a);
    if (!heights.length) return;
    const currentHeight = Number.parseInt(qualityLabel, 10);
    const currentIndex = heights.indexOf(currentHeight);
    const nextHeight = heights[(currentIndex + 1) % heights.length];
    const track = tracks.find((item: any) => item.height === nextHeight);
    if (track) {
      player.configure({ abr: { enabled: false } });
      player.selectVariantTrack(track, true);
      setQualityLabel(nextHeight + 'p');
    }
  };

  const toggleSubtitles = () => {
    const player = playerRef.current;
    if (!player) return;
    const tracks = player.getTextTracks?.() || [];
    if (!tracks.length) return;
    if (subtitleLabel !== 'Off') {
      player.setTextTrackVisibility(false);
      setSubtitleLabel('Off');
      return;
    }
    const track = tracks[0];
    player.selectTextTrack(track);
    player.setTextTrackVisibility(true);
    setSubtitleLabel(track.language || track.label || 'On');
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen();
    } else {
      document.exitFullscreen();
    }
  };

  const formatTime = (timestamp: number) => {
    return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  return (
    <div className="h-full w-full flex flex-col bg-black relative">
      {/* Top Bar */}
      <div className="absolute top-0 left-0 right-0 h-16 bg-zinc-950/80 backdrop-blur-md border-b border-white/5 z-30 flex items-center justify-between px-6">
        <button onClick={onBack} className="btn-icon flex items-center gap-2 px-3 py-2 rounded-md text-zinc-400 hover:text-white">
          <ArrowLeft size={18} />
          <span className="text-sm font-medium">Back</span>
        </button>

        <div className="flex items-center gap-3 absolute left-1/2 -translate-x-1/2">
          <img
            src={channel.logo}
            alt=""
            className="w-8 h-8 rounded bg-zinc-900 object-contain p-1 border border-zinc-800"
            onError={e => (e.currentTarget.src = 'https://via.placeholder.com/32?text=TV')}
          />
          <span className="text-sm font-semibold text-zinc-100 tracking-tight hidden sm:block">
            {channel.name}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setIsPlaylistOpen(!isPlaylistOpen)}
            className="btn-icon p-2 rounded-md text-zinc-400 hover:text-white"
            title="Show Playlist"
          >
            <List size={18} />
          </button>

          <div className="relative">
            <button
              onClick={() => setIsSettingsOpen(!isSettingsOpen)}
              className="btn-icon p-2 rounded-md text-zinc-400 hover:text-white"
              title="Settings"
            >
              <Settings size={18} />
            </button>

            {isSettingsOpen && (
              <div className="absolute right-0 top-full mt-2 w-56 bg-zinc-900 border border-zinc-800 rounded-lg shadow-2xl py-1 z-50">
                <div className="px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 border-b border-zinc-800 mb-1">
                  Playback
                </div>
                <button onClick={cycleAudio} className="w-full text-left px-3 py-2 text-sm text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center justify-between group">
                  Audio <span className="text-xs text-zinc-500 group-hover:text-zinc-300">{audioLabel}</span>
                </button>
                <button onClick={cycleQuality} className="w-full text-left px-3 py-2 text-sm text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center justify-between group">
                  Quality <span className="text-xs text-zinc-500 group-hover:text-zinc-300">{qualityLabel}</span>
                </button>
                <button onClick={toggleSubtitles} className="w-full text-left px-3 py-2 text-sm text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center justify-between group">
                  Subtitles <span className="text-xs text-zinc-500 group-hover:text-zinc-300">{subtitleLabel}</span>
                </button>
                <div className="border-t border-zinc-800 my-1"></div>
                <button
                  onClick={toggleFullscreen}
                  className="w-full text-left px-3 py-2 text-sm text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center gap-2"
                >
                  <Maximize size={14} /> Fullscreen
                </button>
              </div>
            )}
          </div>

          <button
            onClick={toggleFullscreen}
            className="btn-icon p-2 rounded-md text-zinc-400 hover:text-white"
            title="Fullscreen"
          >
            <Maximize size={18} />
          </button>
        </div>
      </div>

      {/* Video Area */}
      <div className="flex-1 video-area flex items-center justify-center relative">
        <video ref={videoRef} className="w-full h-full" />

        {/* EPG Overlay */}
        {epgData?.current && (
          <div className="absolute bottom-6 left-6 right-6 z-20 pointer-events-none">
            <div className="bg-zinc-950/90 backdrop-blur-md border border-zinc-800 rounded-lg p-4 shadow-2xl pointer-events-auto max-w-2xl mx-auto">
              <div className="flex items-center gap-4 mb-3">
                <span className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-red-500/10 border border-red-500/20 text-red-400 text-[10px] font-semibold uppercase tracking-wider">
                  <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse"></span>
                  Live
                </span>
                <span className="text-xs font-mono text-zinc-500 tabular-nums">
                  {formatTime(epgData.current.start)} - {formatTime(epgData.current.stop)}
                </span>
              </div>
              <div className="h-1 progress-track rounded-full overflow-hidden mb-3">
                <div
                  className="h-full progress-fill rounded-full"
                  style={{ width: `${epgData.progress}%` }}
                ></div>
              </div>
              <div className="text-sm font-medium text-zinc-100">{epgData.current.title}</div>
              {epgData.next && (
                <div className="text-xs text-zinc-500 mt-1">
                  Up next: {epgData.next.title} at {formatTime(epgData.next.start)}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Slide-over Playlist Panel */}
      <div
        className={`slide-panel ${isPlaylistOpen ? 'open' : 'closed'} absolute top-0 right-0 bottom-0 w-80 bg-zinc-950/95 backdrop-blur-xl border-l border-zinc-800 z-40 flex flex-col shadow-2xl`}
      >
        <div className="h-16 border-b border-zinc-800 flex items-center justify-between px-4 flex-shrink-0">
          <span className="text-xs font-semibold uppercase tracking-wider text-zinc-500">Channels</span>
          <button
            onClick={() => setIsPlaylistOpen(false)}
            className="btn-icon p-1.5 rounded text-zinc-400 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-2">
          {channels.map(ch => (
            <div
              key={ch.id}
              onClick={() => {
                onChannelChange(ch);
                setIsPlaylistOpen(false);
              }}
              className={`channel-row flex items-center gap-3 px-3 py-2.5 rounded cursor-pointer ${
                channel.id === ch.id ? 'active' : 'border-l-2 border-transparent'
              }`}
            >
              <img
                src={ch.logo}
                alt=""
                className="w-8 h-8 rounded bg-zinc-900 object-contain p-1 border border-zinc-800 flex-shrink-0"
                onError={e => (e.currentTarget.src = 'https://via.placeholder.com/32?text=TV')}
              />
              <div className="flex-1 min-w-0">
                <div className={`text-sm font-medium ${channel.id === ch.id ? 'text-white' : 'text-zinc-300'} truncate`}>
                  {ch.name}
                </div>
                <div className="text-xs text-zinc-500 truncate">{ch.category}</div>
              </div>
              {channel.id === ch.id && <div className="w-1.5 h-1.5 rounded-full bg-white flex-shrink-0"></div>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
