export interface ChannelSource {
  id: string;
  url: string;
  server: string;
  quality: string;
  tags: string[];
  licenseKey: string | null;
  manifestType: string;
  headers: Record<string, string>;
  apiChannelId?: string;
}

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
  sources: ChannelSource[];
}

export interface Playlist {
  id: string;
  name: string;
  url: string;
  lastUpdated: number;
}

function attribute(line: string, name: string): string {
  const match = line.match(new RegExp("(?:^|\\s)" + name + "\\s*=\\s*(?:\\\"([^\\\"]*)\\\"|'([^']*)'|([^\\s,]*))", "i"));
  return (match?.[1] ?? match?.[2] ?? match?.[3] ?? '').trim();
}

function normalize(value: string): string {
  return value.normalize('NFKD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function hash(value: string): string {
  let result = 2166136261;
  for (let i = 0; i < value.length; i++) {
    result ^= value.charCodeAt(i);
    result = Math.imul(result, 16777619);
  }
  return (result >>> 0).toString(16);
}

function channelId(tvgId: string, name: string, category: string): string {
  return hash([normalize(name), normalize(category)].join('|'));
}

function sourceId(url: string, headers: Record<string, string>): string {
  return hash(url + '|' + JSON.stringify(headers));
}

function parseTags(value: string): string[] {
  return value.split(/[|,;]/).map(tag => tag.trim()).filter(Boolean);
}

function getApiChannelId(url: string, tvgId: string): string | undefined {
  try {
    const parsed = new URL(url);
    const id = parsed.searchParams.get('id') || parsed.searchParams.get('channelId') ||
      parsed.searchParams.get('cid') ||
      parsed.pathname.match(/\\/(?:channels|watch|embed|stream)\\/([a-z0-9-]+)\\/?$/i)?.[1];
    return id || tvgId || undefined;
  } catch {
    return tvgId || undefined;
  }
}

/**
 * Parses M3U entries without dropping any stream. Repeated channel entries
 * (same normalized name and category) become alternative sources on one
 * channel card, preserving per-source headers and ClearKey metadata.
 */
export function parseM3U(content: string): Channel[] {
  const lines = content.replace(/^\\uFEFF/, '').split(/\\r?\\n/);
  const channels = new Map<string, Channel>();
  let current: {
    tvgId: string;
    name: string;
    logo: string;
    category: string;
    server: string;
    quality: string;
    tags: string[];
    manifestType: string;
    licenseKey: string | null;
    headers: Record<string, string>;
  } | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('#EXTINF:')) {
      const comma = line.indexOf(',');
      const displayName = comma >= 0 ? line.slice(comma + 1).trim() : '';
      current = {
        tvgId: attribute(line, 'tvg-id'),
        name: attribute(line, 'tvg-name') || displayName || 'Unknown channel',
        logo: attribute(line, 'tvg-logo').replace(/&amp;/gi, '&'),
        category: attribute(line, 'group-title') || 'Uncategorized',
        server: attribute(line, 'server') || attribute(line, 'server-name') || attribute(line, 'source-name') || '',
        quality: attribute(line, 'quality'),
        tags: parseTags(attribute(line, 'tags') || attribute(line, 'tag')),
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
    if (line.startsWith('#EXTGRP:')) {
      current.category = line.slice('#EXTGRP:'.length).trim() || current.category;
      continue;
    }
    if (line.startsWith('#EXTHTTP:')) {
      try {
        const values = JSON.parse(line.slice('#EXTHTTP:'.length));
        for (const [key, value] of Object.entries(values)) {
          if (typeof value === 'string') current.headers[key.toLowerCase() === 'cookie' ? 'Cookie' : key] = value;
        }
      } catch { /* Keep the stream even when an optional header line is malformed. */ }
      continue;
    }
    if (line.startsWith('#EXTVLCOPT:')) {
      const option = line.slice('#EXTVLCOPT:'.length);
      const separator = option.indexOf('=');
      if (separator > 0) {
        const key = option.slice(0, separator).trim().toLowerCase();
        const value = option.slice(separator + 1).trim();
        if (key === 'http-user-agent') current.headers['User-Agent'] = value;
        else if (key === 'http-referrer' || key === 'http-referer') current.headers['Referer'] = value;
        else if (key.startsWith('http-')) {
          const header = key.slice(5).replace(/(^|-)([a-z])/g, (_match, _dash, char) => char.toUpperCase());
          current.headers[header] = value;
        }
      }
      continue;
    }
    if (line.startsWith('#')) continue;

    const url = line;
    const inferredType = /\\.m3u8(?:$|[?#])/i.test(url) ? 'hls'
      : /\\.mpd(?:$|[?#])/i.test(url) ? 'mpd'
      : /\\.(?:mp4|m4v)(?:$|[?#])/i.test(url) ? 'mp4' : current.manifestType;
    const apiChannelId = getApiChannelId(url, current.tvgId);
    const source: ChannelSource = {
      id: sourceId(url, current.headers),
      url,
      server: current.server,
      quality: current.quality,
      tags: [...current.tags],
      licenseKey: current.licenseKey,
      manifestType: current.manifestType || inferredType,
      headers: { ...current.headers },
      apiChannelId,
    };
    const identity = channelId(current.tvgId, current.name, current.category);
    const existing = channels.get(identity);

    if (existing) {
      if (!existing.sources.some(item => item.id === source.id)) existing.sources.push(source);
      if (!existing.logo && current.logo) existing.logo = current.logo;
      if (!existing.tvgId && current.tvgId) existing.tvgId = current.tvgId;
      if (!existing.apiChannelId && source.apiChannelId) existing.apiChannelId = source.apiChannelId;
    } else {
      channels.set(identity, {
        id: identity,
        name: current.name,
        logo: current.logo,
        category: current.category,
        url: source.url,
        tvgId: current.tvgId,
        licenseKey: source.licenseKey,
        manifestType: source.manifestType,
        headers: { ...source.headers },
        apiChannelId: source.apiChannelId,
        sources: [source],
      });
    }

    current = null;
  }

  return Array.from(channels.values());
}
