import { useState, useEffect } from 'react';
import { ArrowLeft, RefreshCw, Star } from 'lucide-react';
import { Channel, Playlist, parseM3U } from '../utils/m3uParser';

interface PlaylistViewProps {
  playlist: Playlist;
  refreshKey: number;
  onChannelsLoaded: (channels: Channel[]) => void;
  onBack: () => void;
  onPlayChannel: (channel: Channel) => void;
  onRefresh: () => void;
}

export default function PlaylistView({ playlist, refreshKey, onChannelsLoaded, onBack, onPlayChannel, onRefresh }: PlaylistViewProps) {
  const [channels, setChannels] = useState<Channel[]>([]);
  const [favorites, setFavorites] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('iptv_favorites') || '[]'); }
    catch { return []; }
  });
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const loadPlaylist = async () => {
      setLoading(true);
      setError('');
      try {
        const response = await fetch(playlist.url, { cache: 'no-store' });
        if (!response.ok) throw new Error(`Playlist request failed (${response.status})`);
        const parsed = parseM3U(await response.text());
        if (!parsed.length) throw new Error('No channels were found in this M3U playlist.');
        if (!cancelled) {
          setChannels(parsed);
          onChannelsLoaded(parsed);
        }
      } catch (reason) {
        if (!cancelled) {
          setError(reason instanceof Error ? reason.message : 'Failed to load playlist.');
          setChannels([]);
          onChannelsLoaded([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    loadPlaylist();
    return () => { cancelled = true; };
  }, [playlist.url, refreshKey, onChannelsLoaded]);

  useEffect(() => {
    localStorage.setItem('iptv_favorites', JSON.stringify(favorites));
  }, [favorites]);

  const toggleFavorite = (channelId: string, event: React.MouseEvent) => {
    event.stopPropagation();
    setFavorites(current => current.includes(channelId)
      ? current.filter(id => id !== channelId)
      : [...current, channelId]);
  };

  const categories = ['all', 'favorites', ...Array.from(new Set(channels.map(channel => channel.category)))];
  const filteredChannels = channels.filter(channel => {
    if (filter === 'all') return true;
    if (filter === 'favorites') return favorites.includes(channel.id);
    return channel.category === filter;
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
            <p className="text-xs text-zinc-500">{loading ? 'Loading channels...' : `${filteredChannels.length} channels`}</p>
          </div>
        </div>
        <button onClick={onRefresh} className="btn-icon p-2 rounded text-zinc-400 flex items-center gap-2 text-xs font-medium">
          <RefreshCw size={14} /> Refresh
        </button>
      </header>

      <div className="h-12 bg-zinc-950 border-b border-zinc-900 flex items-center px-4 gap-2 overflow-x-auto flex-shrink-0">
        {categories.map(category => (
          <button
            key={category}
            onClick={() => setFilter(category)}
            className={`px-3 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap ${
              filter === category ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900'
            }`}
          >
            {category.charAt(0).toUpperCase() + category.slice(1)}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {loading ? (
          <div className="text-center text-zinc-500 py-8">Loading channels...</div>
        ) : error ? (
          <div className="text-center text-zinc-500 py-8">{error}</div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3">
            {filteredChannels.map(channel => (
              <div
                key={channel.id}
                onClick={() => onPlayChannel(channel)}
                className="channel-row group flex flex-col p-3 rounded-lg border border-zinc-900 hover:border-zinc-700 cursor-pointer bg-zinc-950/50"
              >
                <div className="flex items-start justify-between mb-3">
                  <div className="w-12 h-12 rounded bg-zinc-900 flex items-center justify-center border border-zinc-800 overflow-hidden">
                    <img src={channel.logo} alt="" className="w-full h-full object-contain p-1" onError={event => { event.currentTarget.style.visibility = 'hidden'; }} />
                  </div>
                  <button onClick={event => toggleFavorite(channel.id, event)} className="text-zinc-600 hover:text-yellow-500 transition-colors">
                    <Star size={16} fill={favorites.includes(channel.id) ? 'currentColor' : 'none'} className={favorites.includes(channel.id) ? 'text-yellow-500' : ''} />
                  </button>
                </div>
                <div className="text-sm font-medium text-zinc-200 truncate">{channel.name}</div>
                <div className="text-xs text-zinc-500 truncate">{channel.category}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
