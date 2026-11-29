export interface Channel {
  id: string;
  name: string;
  logo: string;
  category: string;
  url: string;
  tvgId: string;
  licenseKey: string | null;
  manifestType: string;
}

export interface Playlist {
  id: string;
  name: string;
  url: string;
  lastUpdated: number;
}

function attribute(line: string, name: string): string {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = line.match(new RegExp('(?:^|\\s)' + escaped + '=["\\']([^"\\']*)["\\']', 'i'));
  return match?.[1]?.trim() || '';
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

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('#EXTINF:')) {
      const comma = line.indexOf(',');
      const displayName = comma >= 0 ? line.slice(comma + 1).trim() : '';
      current = {
        tvgId: attribute(line, 'tvg-id'),
        name: attribute(line, 'tvg-name') || displayName || 'Unknown channel',
        logo: attribute(line, 'tvg-logo'),
        category: attribute(line, 'group-title') || 'Uncategorized',
        manifestType: '',
        licenseKey: null,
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
    if (line.startsWith('#')) continue;

    const url = line;
    const inferredType = /\\.m3u8(?:$|[?#])/i.test(url) ? 'hls'
      : /\\.mpd(?:$|[?#])/i.test(url) ? 'mpd' : '';
    const channel: Channel = {
      id: stableId(current.tvgId || '', current.name || 'Unknown channel', url),
      name: current.name || 'Unknown channel',
      logo: current.logo || '',
      category: current.category || 'Uncategorized',
      url,
      tvgId: current.tvgId || '',
      licenseKey: current.licenseKey || null,
      manifestType: current.manifestType || inferredType,
    };
    channels.push(channel);
    current = null;
  }

  return channels;
}
