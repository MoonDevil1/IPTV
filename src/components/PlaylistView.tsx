import { useState, useEffect } from 'react';
import { ArrowLeft, RefreshCw, Star } from 'lucide-react';
import { Channel, Playlist, parseM3U } from '../utils/m3uParser';

interface PlaylistViewProps {
  playlist: Playlist;
  onBack: () => void;
  onPlayChannel: (channel: Channel) => void;
  onRefresh: () => void;
}

export default function PlaylistView({ playlist, onBack, onPlayChannel, onRefresh }: PlaylistViewProps) {
  const [channels, setChannels] = useState<Channel[]>([]);
  const [favorites, setFavorites] = useState<string[]>(() => {
    return JSON.parse(localStorage.getItem('iptv_favorites') || '[]');
  });
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadPlaylist();
  }, [playlist.url]);

  useEffect(() => {
    localStorage.setItem('iptv_favorites', JSON.stringify(favorites));
  }, [favorites]);

  const loadPlaylist = async () => {
    setLoading(true);
    try {
      const response = await fetch(playlist.url);
      const text = await response.text();
      const parsed = parseM3U(text);
      setChannels(parsed);
    } catch (error) {
      console.error('Failed to load playlist:', error);
    }
    setLoading(false);
  };

  const toggleFavorite = (channelId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (favorites.includes(channelId)) {
      setFavorites(favorites.filter(id => id !== channelId));
    } else {
      setFavorites([...favorites, channelId]);
    }
  };

  const categories = ['all', 'favorites', ...Array.from(new Set(channels.map(c => c.category)))];
  
  const filteredChannels = channels.filter(ch => {
    if (filter === 'all') return true;
    if (filter === 'favorites') return favorites.includes(ch.id);
    return ch.category === filter;
  });

  return (
    <div className="h-full w-full flex flex-col">
      <header className="h-14 bg-zinc-950 border-b border-zinc-900 flex items-center justify-between px-4 flex-shrink-0">
        <div className="flex items-center gap-3">
          <button onClick={onBack} className="btn-icon p-2 rounded text-zinc-400">
            <ArrowLeft size={18} />
          </button>
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">{playlist.name}</h2>
            <p className="text-xs text-zinc-500">{filteredChannels.length} channels</p>
          </div>
        </div>
        <button onClick={onRefresh} className="btn-icon p-2 rounded text-zinc-400 flex items-center gap-2 text-xs font-medium">
          <RefreshCw size={14} /> Refresh
        </button>
      </header>

      <div className="h-12 bg-zinc-950 border-b border-zinc-900 flex items-center px-4 gap-2 overflow-x-auto flex-shrink-0">
        {categories.map(cat => (
          <button
            key={cat}
            onClick={() => setFilter(cat)}
            className={`px-3 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap ${
              filter === cat
                ? 'bg-zinc-800 text-white'
                : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900'
            }`}
          >
            {cat.charAt(0).toUpperCase() + cat.slice(1)}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {loading ? (
          <div className="text-center text-zinc-500 py-8">Loading channels...</div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3">
            {filteredChannels.map(ch => (
              <div
                key={ch.id}
                onClick={() => onPlayChannel(ch)}
                className="channel-row group flex flex-col p-3 rounded-lg border border-zinc-900 hover:border-zinc-700 cursor-pointer bg-zinc-950/50"
              >
                <div className="flex items-start justify-between mb-3">
                  <div className="w-12 h-12 rounded bg-zinc-900 flex items-center justify-center border border-zinc-800 overflow-hidden">
                    <img
                      src={ch.logo}
                      alt=""
                      className="w-full h-full object-contain p-1"
                      onError={e => (e.currentTarget.src = 'https://via.placeholder.com/48?text=TV')}
                    />
                  </div>
                  <button
                    onClick={(e) => toggleFavorite(ch.id, e)}
                    className="text-zinc-600 hover:text-yellow-500 transition-colors"
                  >
                    <Star
                      size={16}
                      fill={favorites.includes(ch.id) ? 'currentColor' : 'none'}
                      className={favorites.includes(ch.id) ? 'text-yellow-500' : ''}
                    />
                  </button>
                </div>
                <div className="text-sm font-medium text-zinc-200 truncate">{ch.name}</div>
                <div className="text-xs text-zinc-500 truncate">{ch.category}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
