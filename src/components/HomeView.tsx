import { useMemo, useState } from 'react';
import { Activity, ArrowRight, Clock3, Globe2, ListVideo, Plus, Radio, RefreshCw, Search, Settings2, Trash2 } from 'lucide-react';
import { Playlist } from '../utils/m3uParser';

interface HomeViewProps {
  playlists: Playlist[];
  setPlaylists: (playlists: Playlist[]) => void;
  onOpenPlaylist: (id: string) => void;
  onRefreshPlaylist: (id: string) => void;
  onOpenSettings: () => void;
}

function formatUpdated(timestamp: number) {
  if (!timestamp) return 'Not refreshed yet';
  return new Date(timestamp).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

export default function HomeView({ playlists, setPlaylists, onOpenPlaylist, onRefreshPlaylist, onOpenSettings }: HomeViewProps) {
  const [newName, setNewName] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [formError, setFormError] = useState('');

  const favoritesCount = useMemo(() => {
    try {
      const value = JSON.parse(localStorage.getItem('iptv_favorites') || '[]');
      return Array.isArray(value) ? value.length : 0;
    } catch { return 0; }
  }, [playlists]);

  const filteredPlaylists = useMemo(() => playlists.filter(playlist =>
    playlist.name.toLowerCase().includes(search.toLowerCase()) ||
    playlist.url.toLowerCase().includes(search.toLowerCase())
  ), [playlists, search]);

  const addPlaylist = (event: React.FormEvent) => {
    event.preventDefault();
    const name = newName.trim();
    const url = newUrl.trim();
    if (!name || !url) {
      setFormError('Enter a name and playlist URL.');
      return;
    }
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error();
    } catch {
      setFormError('Use a valid HTTP or HTTPS playlist URL.');
      return;
    }
    if (playlists.some(item => item.url === url)) {
      setFormError('This playlist is already in your library.');
      return;
    }

    setPlaylists([...playlists, { id: crypto.randomUUID(), name, url, lastUpdated: 0 }]);
    setNewName('');
    setNewUrl('');
    setFormError('');
    setShowForm(false);
  };

  const removePlaylist = (id: string) => {
    setPlaylists(playlists.filter(playlist => playlist.id !== id));
  };

  return (
    <div className="app-shell flex h-full w-full overflow-hidden">
      <aside className="app-sidebar hidden w-60 shrink-0 flex-col border-r border-zinc-800/80 px-4 py-5 md:flex">
        <div className="flex items-center gap-3 px-2">
          <div className="brand-mark"><Radio size={19} strokeWidth={2.2} /></div>
          <div className="min-w-0">
            <p className="text-sm font-semibold tracking-tight text-zinc-100">Premium IPTV</p>
            <p className="mt-0.5 text-[10px] text-zinc-500">Windows media library</p>
          </div>
        </div>

        <div className="mt-10 px-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-600">Workspace</div>
        <nav className="mt-3 space-y-1">
          <div className="sidebar-link sidebar-link-active"><ListVideo size={16} /><span>My library</span><span className="ml-auto text-[11px] tabular-nums text-zinc-500">{playlists.length}</span></div>
          <button onClick={onOpenSettings} className="sidebar-link w-full text-left"><Settings2 size={16} /><span>Settings</span></button>
        </nav>

        <div className="mt-auto rounded-lg border border-zinc-800 bg-zinc-950/70 p-3">
          <div className="flex items-center gap-2 text-xs font-medium text-zinc-300"><Activity size={14} className="text-emerald-400" /> Local library</div>
          <p className="mt-2 text-[11px] leading-5 text-zinc-500">Playlist details and favourites are stored on this device.</p>
        </div>
        <p className="px-2 pt-4 text-[10px] text-zinc-600">PREMIUM IPTV · WINDOWS</p>
      </aside>

      <main className="min-w-0 flex-1 overflow-y-auto">
        <header className="app-topbar sticky top-0 z-20 flex h-16 items-center justify-between border-b border-zinc-800/80 px-5 sm:px-8">
          <div className="flex items-center gap-2 md:hidden">
            <div className="brand-mark brand-mark-small"><Radio size={16} /></div>
            <span className="text-sm font-semibold text-zinc-100">Premium IPTV</span>
          </div>
          <div className="hidden md:block">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">Workspace / Library</p>
            <p className="mt-0.5 text-xs text-zinc-300">Your playlists</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden items-center gap-2 rounded-full border border-zinc-800 bg-zinc-900/60 px-3 py-1.5 text-[11px] text-zinc-400 sm:flex"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Saved locally</span>
            <button onClick={onOpenSettings} className="btn-icon rounded-lg p-2 text-zinc-400 md:hidden" aria-label="Open settings"><Settings2 size={17} /></button>
          </div>
        </header>

        <div className="mx-auto max-w-6xl px-5 pb-12 pt-7 sm:px-8 sm:pt-9">
          <section className="library-hero relative overflow-hidden rounded-xl border border-zinc-800/90 p-6 sm:p-8">
            <div className="relative z-10 max-w-2xl">
              <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-orange-300"><span className="live-dot" /> Personal channel library</div>
              <h1 className="mt-4 max-w-xl text-3xl font-semibold leading-tight tracking-tight text-zinc-50 sm:text-[38px]">Your channels, all in one place.</h1>
              <p className="mt-3 max-w-lg text-sm leading-6 text-zinc-400">Keep your M3U sources organised, find a channel quickly and jump straight into playback.</p>
              <button onClick={() => { setShowForm(value => !value); setFormError(''); }} className="mt-6 inline-flex items-center gap-2 rounded-md bg-orange-300 px-4 py-2.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-orange-200">
                <Plus size={15} /> Add playlist
              </button>
            </div>
            <div className="broadcast-art pointer-events-none absolute -right-4 -top-8 hidden h-64 w-64 items-center justify-center lg:flex">
              <div className="broadcast-ring broadcast-ring-outer" />
              <div className="broadcast-ring broadcast-ring-middle" />
              <div className="broadcast-ring broadcast-ring-inner" />
              <div className="broadcast-core"><Radio size={32} strokeWidth={1.4} /></div>
              <span className="broadcast-label">ON AIR</span>
            </div>
          </section>

          <section className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-3">
            <div className="metric-card">
              <div className="flex items-center justify-between"><span className="metric-label">Playlist sources</span><ListVideo size={15} className="text-zinc-500" /></div>
              <p className="metric-value">{playlists.length.toLocaleString()}</p>
              <p className="metric-caption">Saved in your library</p>
            </div>
            <div className="metric-card">
              <div className="flex items-center justify-between"><span className="metric-label">Favourites</span><Activity size={15} className="text-zinc-500" /></div>
              <p className="metric-value">{favoritesCount.toLocaleString()}</p>
              <p className="metric-caption">Channels marked to keep</p>
            </div>
            <div className="metric-card col-span-2 lg:col-span-1">
              <div className="flex items-center justify-between"><span className="metric-label">Storage</span><Globe2 size={15} className="text-zinc-500" /></div>
              <p className="metric-value text-xl">On this device</p>
              <p className="metric-caption">No account required</p>
            </div>
          </section>

          {showForm && <form onSubmit={addPlaylist} className="mt-8 rounded-xl border border-zinc-700/80 bg-zinc-900/60 p-5 sm:p-6">
            <div className="flex items-start justify-between gap-4">
              <div><h2 className="text-sm font-semibold text-zinc-100">Add a playlist source</h2><p className="mt-1 text-xs text-zinc-500">Paste an M3U or M3U8 playlist URL.</p></div>
              <button type="button" onClick={() => setShowForm(false)} className="btn-icon rounded-md p-1.5 text-zinc-500" aria-label="Close add playlist form">×</button>
            </div>
            <div className="mt-5 grid gap-3 md:grid-cols-[0.75fr_1.5fr_auto]">
              <input type="text" value={newName} onChange={event => setNewName(event.target.value)} placeholder="Playlist name" aria-label="Playlist name" className="field-control" />
              <input type="url" value={newUrl} onChange={event => setNewUrl(event.target.value)} placeholder="https://example.com/playlist.m3u" aria-label="Playlist URL" className="field-control font-mono text-xs" />
              <button type="submit" className="rounded-md bg-zinc-100 px-5 py-2.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-white"><Plus size={14} className="mr-1 inline" /> Save source</button>
            </div>
            {formError && <p role="alert" className="mt-3 text-xs text-red-300">{formError}</p>}
          </form>}

          <section className="mt-9">
            <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
              <div><p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">Your sources</p><h2 className="mt-1 text-lg font-semibold tracking-tight text-zinc-100">Playlists <span className="ml-1 text-sm font-normal text-zinc-500">{playlists.length}</span></h2></div>
              <label className="relative block sm:w-64"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Find a playlist..." className="field-control w-full pl-9" /></label>
            </div>

            {filteredPlaylists.length > 0 ? <div className="grid gap-3 xl:grid-cols-2">
              {filteredPlaylists.map(playlist => (
                <article key={playlist.id} className="playlist-card group">
                  <button onClick={() => onOpenPlaylist(playlist.id)} className="flex min-w-0 flex-1 items-start gap-4 p-4 text-left sm:p-5">
                    <div className="playlist-mark"><ListVideo size={20} /></div>
                    <div className="min-w-0 flex-1">
                      <h3 className="truncate text-sm font-semibold text-zinc-100 transition-colors group-hover:text-white">{playlist.name}</h3>
                      <p className="mt-1 truncate font-mono text-[10px] text-zinc-500">{playlist.url}</p>
                      <div className="mt-3 flex items-center gap-2 text-[10px] text-zinc-500"><Clock3 size={12} /> {formatUpdated(playlist.lastUpdated)}</div>
                    </div>
                    <ArrowRight size={15} className="mt-1 text-zinc-600 transition-transform group-hover:translate-x-0.5 group-hover:text-orange-300" />
                  </button>
                  <div className="flex items-center justify-end gap-1 border-t border-zinc-800/80 px-3 py-2">
                    <button onClick={() => onRefreshPlaylist(playlist.id)} className="btn-icon inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[10px] text-zinc-400" title="Reload this playlist"><RefreshCw size={12} /> Refresh</button>
                    <button onClick={() => removePlaylist(playlist.id)} className="btn-icon inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[10px] text-zinc-500 hover:text-red-300" title="Remove playlist"><Trash2 size={12} /> Remove</button>
                  </div>
                </article>
              ))}
            </div> : <div className="empty-library">
              {playlists.length === 0 ? <><div className="empty-icon"><Radio size={22} /></div><h3 className="mt-4 text-sm font-semibold text-zinc-200">Your library is ready</h3><p className="mt-2 text-xs leading-5 text-zinc-500">Add an M3U playlist to bring your channels into one place.</p><button onClick={() => setShowForm(true)} className="mt-4 text-xs font-semibold text-orange-300 hover:text-orange-200">Add your first playlist <ArrowRight size={13} className="ml-1 inline" /></button></> : <><Search size={20} className="mx-auto text-zinc-600" /><p className="mt-3 text-xs text-zinc-500">No playlists match “{search}”.</p></>}
            </div>}
          </section>
        </div>
      </main>
    </div>
  );
}
