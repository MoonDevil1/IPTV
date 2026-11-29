import { useState, useEffect } from 'react';
import HomeView from './components/HomeView';
import PlaylistView from './components/PlaylistView';
import PlayerView from './components/PlayerView';
import { Playlist, Channel } from './utils/m3uParser';

type View = 'home' | 'playlist' | 'player';

export default function App() {
  const [view, setView] = useState<View>('home');
  const [playlists, setPlaylists] = useState<Playlist[]>(() => {
    const saved = localStorage.getItem('iptv_playlists');
    return saved ? JSON.parse(saved) : [
      { id: '1', name: 'Default Jio TV', url: 'https://livetgtv.lovable.app/api/public/playlist.m3u', lastUpdated: Date.now() }
    ];
  });
  const [currentPlaylist, setCurrentPlaylist] = useState<Playlist | null>(null);
  const [currentChannel, setCurrentChannel] = useState<Channel | null>(null);
  const [allChannels, setAllChannels] = useState<Channel[]>([]);

  useEffect(() => {
    localStorage.setItem('iptv_playlists', JSON.stringify(playlists));
  }, [playlists]);

  const openPlaylist = (id: string) => {
    const pl = playlists.find(p => p.id === id);
    if (pl) {
      setCurrentPlaylist(pl);
      setView('playlist');
    }
  };

  const playChannel = (channel: Channel) => {
    setCurrentChannel(channel);
    setView('player');
  };

  const handleChannelChange = (channel: Channel) => {
    setCurrentChannel(channel);
  };

  const goBack = () => {
    if (view === 'player') {
      setView('playlist');
    } else if (view === 'playlist') {
      setView('home');
      setCurrentPlaylist(null);
    }
  };

  return (
    <div className="h-screen w-screen overflow-hidden bg-zinc-950">
      {view === 'home' && (
        <HomeView
          playlists={playlists}
          setPlaylists={setPlaylists}
          onOpenPlaylist={openPlaylist}
        />
      )}
      {view === 'playlist' && currentPlaylist && (
        <PlaylistView
          playlist={currentPlaylist}
          onBack={goBack}
          onPlayChannel={playChannel}
          onRefresh={() => {
            setPlaylists(playlists.map(p =>
              p.id === currentPlaylist.id ? { ...p, lastUpdated: Date.now() } : p
            ));
          }}
        />
      )}
      {view === 'player' && currentChannel && (
        <PlayerView
          channel={currentChannel}
          channels={allChannels}
          onBack={goBack}
          onChannelChange={handleChannelChange}
        />
      )}
    </div>
  );
}