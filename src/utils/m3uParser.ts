export interface Channel {
  id: string;
  name: string;
  logo: string;
  category: string;
  url: string;
  tvgId: string;
  licenseKey: string | null;
  manifestType: string;
  headers: Record<string, string>;
  apiChannelId?: string;
}

export interface Playlist {
  id: string;
  name: string;
  url: string;
  lastUpdated: number;
}

function attribute(line: string, name: string): string {
  const match = line.match(new RegExp("(?:^|\\s)" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s,]*))", "i"));
  return (match?.[1] ?? match?.[2] ?? match?.[3] ?? '').trim();
}

function stableId(tvgId: string, name: string, url: string): string {
  const source = (tvgId || name) + '|' + url;
  let hash = 2166136261;
  for (let i = 0; i < source.length; i++) {
    hash ^= source.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

export function parseM3U(content: string): Channel[] {
  const lines = content.replace(/^\\uFEFF/, '').split(/\\r?\\n/);
  const channels: Channel[] = [];
  let current: Partial<Channel> | null = null;

  const finishChannel = (url = '') => {
    if (!current) return;
    const tvgId = current.tvgId || '';
    const name = current.name || 'Unknown channel';
    // Some LiveTGTV entries intentionally omit the URL and must be resolved by tvg-id.
    if (url || tvgId || current.apiChannelId) {
      channels.push({
        id: stableId(tvgId, name, url),
        name,
        logo: current.logo || '',
        category: current.category || 'Uncategorized',
        url,
        tvgId,
        licenseKey: current.licenseKey || null,
        manifestType: current.manifestType || '',
        headers: { ...(current.headers || {}) },
        apiChannelId: current.apiChannelId || tvgId || undefined,
      });
    }
    current = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF:')) {
      finishChannel();
      const comma = line.indexOf(',');
      const displayName = comma >= 0 ? line.slice(comma + 1).trim() : '';
      current = {
        tvgId: attribute(line, 'tvg-id'),
        name: attribute(line, 'tvg-name') || displayName || 'Unknown channel',
        logo: attribute(line, 'tvg-logo'),
        category: attribute(line, 'group-title') || 'Uncategorized',
        manifestType: '',
        licenseKey: null,
        headers: {},
      };
      continue;
    }
    if (!current) continue;
    if (line.startsWith('#KODIPROP:inputstream.adaptive.license_key=')) {
      current.licenseKey = line.slice(line.indexOf('=') + 1).trim();
      continue;
    }
    if (line.startsWith('#KODIPROP:inputstream.adaptive.manifest_type=')) {
      current.manifestType = line.slice(line.indexOf('=') + 1).trim().toLowerCase();
      continue;
    }
    if (line.startsWith('#EXTHTTP:')) {
      try {
        const values = JSON.parse(line.slice('#EXTHTTP:'.length));
        for (const [key, value] of Object.entries(values)) {
          if (typeof value === 'string') current.headers![key.toLowerCase() === 'cookie' ? 'Cookie' : key] = value;
        }
      } catch { /* Keep the channel if optional header JSON is malformed. */ }
      continue;
    }
    if (line.startsWith('#EXTVLCOPT:')) {
      const option = line.slice('#EXTVLCOPT:'.length);
      const separator = option.indexOf('=');
      if (separator > 0) {
        const key = option.slice(0, separator).trim().toLowerCase();
        const value = option.slice(separator + 1).trim();
        if (key === 'http-user-agent') current.headers!['User-Agent'] = value;
        else if (key === 'http-referrer' || key === 'http-referer') current.headers!['Referer'] = value;
        else if (key.startsWith('http-')) current.headers![key.slice(5).replace(/(^|-)([a-z])/g, (_m, _dash, char) => char.toUpperCase())] = value;
      }
      continue;
    }
    if (line.startsWith('#')) continue;

    const url = line;
    const inferredType = /\\.m3u8(?:$|[?#])/i.test(url) ? 'hls'
      : /\\.mpd(?:$|[?#])/i.test(url) ? 'mpd'
      : /\\.m4v?(?:$|[?#])/i.test(url) ? 'mp4' : '';
    try {
      const parsedUrl = new URL(url);
      current.apiChannelId = parsedUrl.searchParams.get('id') || parsedUrl.searchParams.get('channelId')
        || parsedUrl.searchParams.get('cid') || current.tvgId || undefined;
      if (!current.apiChannelId) {
        current.apiChannelId = parsedUrl.pathname.match(/\\/(?:channels|watch|embed|stream)\\/([a-z0-9-]+)\\/?$/i)?.[1];
      }
    } catch {
      current.apiChannelId = current.tvgId || undefined;
    }
    current.manifestType = current.manifestType || inferredType;
    finishChannel(url);
  }
  finishChannel();
  return channels;
}
