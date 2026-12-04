import { useEffect, useState } from 'react';
import TextSizeControl from './components/TextSizeControl';
import HomeView from './components/HomeView';
import PlaylistView from './components/PlaylistView';
import PlayerView from './components/PlayerView';
import SettingsView from './components/SettingsView';
import { Playlist, Channel, parseM3U } from './utils/m3uParser';

type View = 'home' | 'playlist' | 'player' | 'settings';

export default function App() {
  const [view, setView] = useState<View>('home');
  const [settingsReturnView, setSettingsReturnView] = useState<View>('home');
  const [playlists, setPlaylists] = useState<Playlist[]>(() => {
    try {
      const saved = localStorage.getItem('iptv_playlists');
      return saved ? JSON.parse(saved) : [
        { id: '1', name: 'LiveTGTV', url: 'https://livetgtv.lovable.app/api/public/playlist.m3u', lastUpdated: 0 }
      ];
    } catch {
      return [{ id: '1', name: 'LiveTGTV', url: 'https://livetgtv.lovable.app/api/public/playlist.m3u', lastUpdated: 0 }];
    }
  });
  const [currentPlaylist, setCurrentPlaylist] = useState<Playlist | null>(null);
  const [currentChannel, setCurrentChannel] = useState<Channel | null>(null);
  const [allChannels, setAllChannels] = useState<Channel[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [fontSize, setFontSize] = useState(() => {
    const saved = Number(localStorage.getItem('iptv_font_size'));
    return Number.isFinite(saved) && saved >= 14 && saved <= 24 ? saved : 18;
  });

  useEffect(() => {
    document.documentElement.style.fontSize = String(fontSize) + 'px';
    localStorage.setItem('iptv_font_size', String(fontSize));
  }, [fontSize]);

  useEffect(() => {
    localStorage.setItem('iptv_playlists', JSON.stringify(playlists));
  }, [playlists]);

  // LiveTGTV uses short-lived CDN authorization cookies. Refresh the source while a
  // channel is playing and replace only its metadata, never remove unavailable entries.
  useEffect(() => {
    if (view !== 'player' || !currentPlaylist) return;
    let cancelled = false;
    const refreshLiveMetadata = async () => {
      try {
        const response = await fetch(currentPlaylist.url, { cache: 'no-store' });
        if (!response.ok) return;
        const updated = parseM3U(await response.text());
        if (cancelled || !updated.length) return;
        setAllChannels(updated);
        setCurrentChannel(previous => previous ? (updated.find(item => item.id === previous.id) || previous) : previous);
      } catch (error) {
        console.warn('Playlist authorization refresh failed; keeping current channel data.', error);
      }
    };
    const timer = window.setInterval(refreshLiveMetadata, 4 * 60 * 1000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [view, currentPlaylist?.url]);

  const openPlaylist = (id: string) => {
    const playlist = playlists.find(item => item.id === id);
    if (playlist) {
      setCurrentPlaylist(playlist);
      setView('playlist');
    }
  };

  const refreshPlaylist = (id: string) => {
    const playlist = playlists.find(item => item.id === id);
    if (!playlist) return;
    setCurrentPlaylist(playlist);
    setRefreshKey(value => value + 1);
    setView('playlist');
  };

  const openSettings = () => {
    setSettingsReturnView(view === 'settings' ? 'home' : view);
    setView('settings');
  };

  const backFromSettings = () => setView(settingsReturnView);

  const playChannel = (channel: Channel) => {
    setCurrentChannel(channel);
    setView('player');
  };

  const goBack = () => {
    if (view === 'player') setView('playlist');
    else if (view === 'playlist') {
      setView('home');
      setCurrentPlaylist(null);
      setAllChannels([]);
    }
  };

  return (
    <div className="h-screen w-screen overflow-hidden bg-zinc-950">
      {view === 'home' && (
        <HomeView
          playlists={playlists}
          setPlaylists={setPlaylists}
          onOpenPlaylist={openPlaylist}
          onRefreshPlaylist={refreshPlaylist}
          onOpenSettings={openSettings}
        />
      )}
      {view === 'playlist' && currentPlaylist && (
        <PlaylistView
          playlist={currentPlaylist}
          refreshKey={refreshKey}
          onChannelsLoaded={setAllChannels}
          onBack={goBack}
          onPlayChannel={playChannel}
          onRefresh={() => {
            setRefreshKey(value => value + 1);
            setPlaylists(items => items.map(item =>
              item.id === currentPlaylist.id ? { ...item, lastUpdated: Date.now() } : item
            ));
          }}
        />
      )}
      {view === 'settings' && <SettingsView onBack={backFromSettings} />}
      <TextSizeControl size={fontSize} onChange={setFontSize} />
      {view === 'player' && currentChannel && (
        <PlayerView
          channel={currentChannel}
          channels={allChannels}
          onBack={goBack}
          onChannelChange={setCurrentChannel}
        />
      )}
    </div>
  );
}
