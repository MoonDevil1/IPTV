import { useState, useEffect } from 'react';
import { Plus, Trash2, RefreshCw, List } from 'lucide-react';
import { Playlist } from '../utils/m3uParser';

interface HomeViewProps {
  playlists: Playlist[];
  setPlaylists: (playlists: Playlist[]) => void;
  onOpenPlaylist: (id: string) => void;
}

export default function HomeView({ playlists, setPlaylists, onOpenPlaylist }: HomeViewProps) {
  const [newName, setNewName] = useState('');
  const [newUrl, setNewUrl] = useState('');

  useEffect(() => {
    localStorage.setItem('iptv_playlists', JSON.stringify(playlists));
  }, [playlists]);

  const addPlaylist = () => {
    if (!newName.trim() || !newUrl.trim()) return;
    setPlaylists([...playlists, {
      id: Date.now().toString(),
      name: newName.trim(),
      url: newUrl.trim(),
      lastUpdated: Date.now()
    }]);
    setNewName('');
    setNewUrl('');
  };

  const deletePlaylist = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setPlaylists(playlists.filter(p => p.id !== id));
  };

  const refreshPlaylist = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setPlaylists(playlists.map(p => 
      p.id === id ? { ...p, lastUpdated: Date.now() } : p
    ));
  };

  return (
    <div className="h-full w-full flex items-center justify-center p-6">
      <div className="w-full max-w-3xl bg-zinc-900 border border-zinc-800 rounded-lg shadow-2xl overflow-hidden">
        <div className="p-6 border-b border-zinc-800">
          <div className="flex items-center gap-3"><img src="/logo.svg" alt="Premium IPTV logo" className="h-9 w-9 rounded-md bg-white object-contain" /><h1 className="text-lg font-semibold tracking-tight text-zinc-100">Playlists</h1></div>
          <p className="text-sm text-zinc-500 mt-1">Manage your M3U sources. Data is saved locally.</p>
        </div>
        
        <div className="p-6 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <input
              type="text"
              placeholder="Playlist name"
              value={newName}
              onChange={e => setNewName(e.target.value)}
              className="md:col-span-3 px-3 py-2 bg-zinc-950 border border-zinc-800 rounded text-sm text-zinc-200 placeholder-zinc-600 outline-none focus:border-zinc-600 transition-colors"
            />
            <input
              type="text"
              placeholder="M3U URL (e.g., https://...)"
              value={newUrl}
              onChange={e => setNewUrl(e.target.value)}
              className="md:col-span-7 px-3 py-2 bg-zinc-950 border border-zinc-800 rounded text-sm text-zinc-200 placeholder-zinc-600 outline-none focus:border-zinc-600 transition-colors"
            />
            <button
              onClick={addPlaylist}
              className="md:col-span-2 px-4 py-2 bg-zinc-100 text-zinc-950 text-sm font-medium rounded hover:bg-white transition-colors flex items-center justify-center gap-2"
            >
              <Plus size={16} /> Add
            </button>
          </div>

          <div className="space-y-2">
            {playlists.map(pl => (
              <div key={pl.id} className="group flex items-center justify-between p-4 bg-zinc-950 border border-zinc-800 rounded hover:border-zinc-700 transition-colors">
                <div
                  className="flex items-center gap-4 cursor-pointer flex-1"
                  onClick={() => onOpenPlaylist(pl.id)}
                >
                  <div className="w-10 h-10 rounded bg-zinc-900 flex items-center justify-center text-zinc-400 border border-zinc-800">
                    <List size={18} />
                  </div>
                  <div>
                    <div className="text-sm font-medium text-zinc-200">{pl.name}</div>
                    <div className="text-xs text-zinc-500 truncate max-w-md font-mono">{pl.url}</div>
                  </div>
                </div>
                <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                  <button
                    onClick={(e) => refreshPlaylist(pl.id, e)}
                    className="btn-icon p-2 rounded text-zinc-400 hover:text-white"
                    title="Refresh"
                  >
                    <RefreshCw size={16} />
                  </button>
                  <button
                    onClick={(e) => deletePlaylist(pl.id, e)}
                    className="btn-icon p-2 rounded text-zinc-400 hover:text-red-400"
                    title="Remove"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            ))}
            {playlists.length === 0 && (
              <div className="text-center text-zinc-500 py-8 text-sm">No playlists added yet.</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
