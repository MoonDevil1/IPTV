import { useMemo, useState, useEffect } from 'react';
import { ArrowLeft, Grid2X2, List, Loader2, RefreshCw, Search, SlidersHorizontal, Star, Tv2 } from 'lucide-react';
import { Channel, Playlist, parseM3U } from '../utils/m3uParser';

interface PlaylistViewProps {
  playlist: Playlist;
  refreshKey: number;
  onChannelsLoaded: (channels: Channel[]) => void;
  onBack: () => void;
  onPlayChannel: (channel: Channel) => void;
  onRefresh: () => void;
}

type ChannelLayout = 'grid' | 'list';
type ChannelFilter = 'all' | 'favorites' | string;

function ChannelLogo({ channel }: { channel: Channel }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="channel-logo">
      <span className="channel-initial">{channel.name.trim().charAt(0).toUpperCase() || '?'}</span>
      {channel.logo && !failed && <img src={channel.logo} alt="" loading="lazy" onError={() => setFailed(true)} />}
    </div>
  );
}

export default function PlaylistView({ playlist, refreshKey, onChannelsLoaded, onBack, onPlayChannel, onRefresh }: PlaylistViewProps) {
  const [channels, setChannels] = useState<Channel[]>([]);
  const [favorites, setFavorites] = useState<string[]>(() => {
    try {
      const value = JSON.parse(localStorage.getItem('iptv_favorites') || '[]');
      return Array.isArray(value) ? value : [];
    } catch { return []; }
  });
  const [filter, setFilter] = useState<ChannelFilter>('all');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'name' | 'category'>('name');
  const [layout, setLayout] = useState<ChannelLayout>('grid');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const loadPlaylist = async () => {
      setLoading(true);
      setError('');
      try {
        const response = await fetch(playlist.url, { cache: 'no-store' });
        if (!response.ok) throw new Error(`Playlist request failed (HTTP ${response.status}).`);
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

  const categories = useMemo(
    () => Array.from(new Set(channels.map(channel => channel.category || 'Uncategorized'))).sort((a, b) => a.localeCompare(b)),
    [channels]
  );

  const filteredChannels = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();
    return channels.filter(channel => {
      const category = channel.category || 'Uncategorized';
      const matchesFilter = filter === 'all'
        || (filter === 'favorites' && favorites.includes(channel.id))
        || (filter.startsWith('category:') && category === filter.slice(9));
      const matchesSearch = !normalizedSearch
        || channel.name.toLowerCase().includes(normalizedSearch)
        || category.toLowerCase().includes(normalizedSearch);
      return matchesFilter && matchesSearch;
    }).sort((a, b) => sortBy === 'category'
      ? (a.category || '').localeCompare(b.category || '') || a.name.localeCompare(b.name)
      : a.name.localeCompare(b.name));
  }, [channels, favorites, filter, search, sortBy]);

  const toggleFavorite = (channelId: string) => {
    setFavorites(current => current.includes(channelId)
      ? current.filter(id => id !== channelId)
      : [...current, channelId]);
  };

  return (
    <div className="app-shell flex h-full w-full flex-col overflow-hidden">
      <header className="app-topbar z-20 flex min-h-16 items-center justify-between gap-4 border-b border-zinc-800/80 px-4 sm:px-7">
        <div className="flex min-w-0 items-center gap-3">
          <button onClick={onBack} className="btn-icon rounded-lg p-2 text-zinc-400" aria-label="Back to library"><ArrowLeft size={18} /></button>
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-zinc-500">Playlist library</p>
            <h1 className="truncate text-sm font-semibold text-zinc-100">{playlist.name}</h1>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="hidden text-xs tabular-nums text-zinc-500 sm:block">{loading ? 'Loading…' : `${channels.length.toLocaleString()} channels`}</span>
          <button onClick={onRefresh} className="btn-icon inline-flex items-center gap-2 rounded-md px-3 py-2 text-xs font-medium text-zinc-300" title="Reload playlist"><RefreshCw size={14} /> <span className="hidden sm:inline">Refresh</span></button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col">
        <section className="border-b border-zinc-800/80 px-4 py-5 sm:px-7">
          <div className="mx-auto max-w-7xl">
            <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
              <div>
                <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-orange-300"><Tv2 size={13} /> Channel guide</div>
                <h2 className="mt-2 text-2xl font-semibold tracking-tight text-zinc-100">Find something to watch.</h2>
                <p className="mt-1 text-xs text-zinc-500">{loading ? 'Loading channel information…' : `${filteredChannels.length.toLocaleString()} of ${channels.length.toLocaleString()} channels shown`}</p>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <label className="relative block sm:w-72"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search channels or categories" className="field-control w-full pl-9" /></label>
                <label className="relative block sm:w-36"><SlidersHorizontal size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" /><select value={sortBy} onChange={event => setSortBy(event.target.value as 'name' | 'category')} className="field-control w-full appearance-none pl-9"><option value="name">Name A–Z</option><option value="category">Category</option></select></label>
                <div className="flex items-center rounded-md border border-zinc-800 bg-zinc-950 p-1">
                  <button onClick={() => setLayout('grid')} className={`rounded p-1.5 ${layout === 'grid' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-500 hover:text-zinc-200'}`} aria-label="Grid view" title="Grid view"><Grid2X2 size={15} /></button>
                  <button onClick={() => setLayout('list')} className={`rounded p-1.5 ${layout === 'list' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-500 hover:text-zinc-200'}`} aria-label="List view" title="List view"><List size={15} /></button>
                </div>
              </div>
            </div>

            <div className="mt-5 flex gap-2 overflow-x-auto pb-1">
              <button onClick={() => setFilter('all')} className={`filter-chip ${filter === 'all' ? 'filter-chip-active' : ''}`}>All channels <span>{channels.length.toLocaleString()}</span></button>
              <button onClick={() => setFilter('favorites')} className={`filter-chip ${filter === 'favorites' ? 'filter-chip-active' : ''}`}><Star size={12} /> Favourites <span>{favorites.length.toLocaleString()}</span></button>
              {categories.map(category => {
                const count = channels.filter(channel => (channel.category || 'Uncategorized') === category).length;
                const key = `category:${category}`;
                return <button key={key} onClick={() => setFilter(key)} className={`filter-chip ${filter === key ? 'filter-chip-active' : ''}`}>{category} <span>{count.toLocaleString()}</span></button>;
              })}
            </div>
          </div>
        </section>

        <main className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-7 sm:py-6">
          <div className="mx-auto max-w-7xl">
            {loading ? <div className="flex min-h-52 flex-col items-center justify-center text-center"><Loader2 size={24} className="animate-spin text-orange-300" /><p className="mt-4 text-sm font-medium text-zinc-300">Loading your channels</p><p className="mt-1 text-xs text-zinc-500">Reading playlist information…</p></div>
              : error ? <div className="empty-library mx-auto max-w-lg"><div className="empty-icon"><RefreshCw size={20} /></div><h3 className="mt-4 text-sm font-semibold text-zinc-200">Playlist could not be loaded</h3><p className="mt-2 break-words text-xs leading-5 text-zinc-500">{error}</p><button onClick={onRefresh} className="mt-4 inline-flex items-center gap-2 rounded-md bg-zinc-100 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-white"><RefreshCw size={13} /> Try again</button></div>
              : filteredChannels.length ? <div className={layout === 'grid' ? 'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6' : 'divide-y divide-zinc-800/80 overflow-hidden rounded-lg border border-zinc-800/80 bg-zinc-950/40'}>
                {filteredChannels.map(channel => <article key={channel.id} className={layout === 'grid' ? 'channel-card group' : 'channel-list-row group'}>
                  <button onClick={() => onPlayChannel(channel)} className={layout === 'grid' ? 'flex w-full flex-col p-3 text-left sm:p-4' : 'flex min-w-0 flex-1 items-center gap-3 p-3 text-left sm:px-4'}>
                    <ChannelLogo channel={channel} />
                    <span className={layout === 'grid' ? 'mt-3 min-w-0' : 'min-w-0 flex-1'}>
                      <span className="block truncate text-xs font-semibold text-zinc-200 group-hover:text-white sm:text-sm">{channel.name}</span>
                      <span className="mt-1 block truncate text-[10px] text-zinc-500">{channel.category || 'Uncategorized'}</span>
                    </span>
                    {layout === 'list' && <span className="mr-2 hidden text-[10px] text-zinc-600 sm:block">{channel.manifestType?.toUpperCase() || 'LIVE'}</span>}
                  </button>
                  <button onClick={() => toggleFavorite(channel.id)} className={`favorite-button ${favorites.includes(channel.id) ? 'favorite-button-active' : ''}`} aria-label={favorites.includes(channel.id) ? `Remove ${channel.name} from favourites` : `Add ${channel.name} to favourites`} title="Toggle favourite"><Star size={15} fill={favorites.includes(channel.id) ? 'currentColor' : 'none'} /></button>
                </article>)}
              </div> : <div className="empty-library"><div className="empty-icon"><Search size={20} /></div><h3 className="mt-4 text-sm font-semibold text-zinc-200">{search ? 'No matching channels' : filter === 'favorites' ? 'No favourites yet' : 'No channels in this category'}</h3><p className="mt-2 text-xs text-zinc-500">{search ? 'Try a different channel name or category.' : 'Choose another category or mark channels as favourites.'}</p><button onClick={() => { setSearch(''); setFilter('all'); }} className="mt-4 text-xs font-medium text-orange-300 hover:text-orange-200">Clear filters</button></div>}
          </div>
        </main>
      </div>
    </div>
  );
}
