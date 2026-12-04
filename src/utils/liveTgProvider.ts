export interface StreamDrm {
  type: 'widevine' | 'playready' | 'clearkey' | 'fairplay' | string;
  licenseServer?: string;
  headers?: Record<string, string>;
  clearKeys?: Record<string, string>;
  keyId?: string;
  key?: string;
  multiDrm?: boolean;
  contentId?: string;
  certificateUrl?: string;
  base64Certificate?: boolean;
}

export interface ResolvedStream {
  id: string;
  url: string;
  type: 'mpd' | 'hls' | 'mp4';
  headers: Record<string, string>;
  drm?: StreamDrm;
  server: string;
  quality?: string;
  tags?: string[];
  licenseKey?: string | null;
  alternatives?: ResolvedStream[];
}

interface ApiSource {
  key?: string;
  id?: string | number;
  label?: string;
  name?: string;
  server?: string;
  quality?: string;
  tags?: string[] | string;
  type?: string;
  playable?: string;
  url?: string;
  link?: string;
  headers?: Record<string, string>;
  drm?: StreamDrm;
}

interface ChannelDetails {
  id?: string | number;
  name?: string;
  sources?: unknown;
  servers?: ApiSource[];
  drm?: StreamDrm | null;
  headers?: Record<string, string>;
}

const CHANNEL_API_URL = 'https://livetgtv.lovable.app/api/public/channels';
const CHANNEL_V2_API_URL = 'https://livetgtv.lovable.app/api/public/v2/channels';

function normalizeName(value: string): string {
  return value.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]/g, '');
}

function getChannelIds(playlistUrl: string, tvgId: string, channelName: string, sourceIds?: string | string[]): string[] {
  const ids = Array.isArray(sourceIds) ? sourceIds : sourceIds ? [sourceIds] : [];
  let urlId = '';
  try {
    const parsed = new URL(playlistUrl);
    urlId = parsed.searchParams.get('id') || parsed.searchParams.get('channelId') || parsed.searchParams.get('cid') || '';
    if (!urlId) urlId = parsed.pathname.match(/\\/(?:channels|watch|embed|stream)\\/([a-z0-9-]+)\\/?$/i)?.[1] || '';
  } catch { /* Relative or malformed URL. */ }

  return Array.from(new Set([...ids, urlId, tvgId, channelName.toLowerCase().replace(/[^a-z0-9]+/g, '')]
    .map(value => value.trim()).filter(Boolean)));
}

function inferType(url: string, declared?: string): ResolvedStream['type'] {
  const type = (declared || '').toLowerCase();
  if (type === 'mpd' || type.includes('dash')) return 'mpd';
  if (type === 'hls' || type.includes('mpegurl') || type.includes('m3u8')) return 'hls';
  if (type === 'mp4') return 'mp4';
  if (/\\.mpd(?:$|[?#])/i.test(url)) return 'mpd';
  if (/\\.m3u8(?:$|[?#])/i.test(url)) return 'hls';
  return 'mp4';
}

function isHeaders(value: unknown): value is Record<string, string> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) &&
    Object.values(value).every(item => typeof item === 'string'));
}

function parseTags(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string' && Boolean(item.trim()));
  return typeof value === 'string' ? value.split(/[|,;]/).map(item => item.trim()).filter(Boolean) : [];
}

function isChannelMatch(details: ChannelDetails, expectedName: string): boolean {
  if (!details.name) return true;
  const actual = normalizeName(details.name);
  const expected = normalizeName(expectedName);
  return actual === expected || actual.includes(expected) || expected.includes(actual);
}

function mapV1Sources(details: ChannelDetails): ResolvedStream[] {
  const sources = Array.isArray(details.sources) ? details.sources : [];
  return sources.flatMap((value, index) => {
    const item = typeof value === 'string' ? { url: value } : value as ApiSource;
    const url = typeof item?.url === 'string' ? item.url
      : typeof item?.playable === 'string' ? item.playable
      : typeof item?.link === 'string' ? item.link : '';
    if (!/^https?:\\/\\//i.test(url)) return [];
    return [{
      id: `v1:${String(item.key || item.id || index + 1)}`,
      url,
      type: inferType(url, item.type),
      headers: isHeaders(item.headers) ? item.headers : (isHeaders(details.headers) ? details.headers : {}),
      drm: item.drm || details.drm || undefined,
      server: item.server || item.label || item.name || `Server ${index + 1}`,
      quality: item.quality,
      tags: parseTags(item.tags),
    }];
  });
}

function mapV2Sources(details: ChannelDetails): ResolvedStream[] {
  const servers = Array.isArray(details.servers) ? details.servers : [];
  return servers.flatMap((item, index) => {
    const url = item?.playable || item?.url || item?.link || '';
    if (typeof url !== 'string' || !/^https?:\\/\\//i.test(url)) return [];
    return [{
      id: `v2:${String(item.key || item.id || index + 1)}`,
      url,
      type: inferType(url, item.type || 'hls'),
      headers: isHeaders(item.headers) ? item.headers : (isHeaders(details.headers) ? details.headers : {}),
      drm: item.drm || details.drm || undefined,
      server: item.label || item.server || item.name || `Server ${index + 1}`,
      quality: item.quality,
      tags: parseTags(item.tags),
    }];
  });
}

async function fetchJson(url: string): Promise<ChannelDetails | null> {
  try {
    const response = await fetch(url, {
      cache: 'no-store',
      headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
    });
    if (!response.ok) return null;
    return await response.json() as ChannelDetails;
  } catch {
    return null;
  }
}

/** Resolve every matching V1 DASH source and V2 verified HLS relay server. */
export async function resolveStream(
  playlistUrl: string,
  channelName: string,
  tvgId: string,
  sourceIds?: string | string[],
): Promise<ResolvedStream | null> {
  const normalizedName = normalizeName(channelName);
  let ids = getChannelIds(playlistUrl, tvgId, channelName, sourceIds);
  if (!ids.length) return null;

  try {
    // When the source only has a label/name, search both catalogues to find
    // the numeric ID. Keep all candidates because V1 and V2 ID spaces overlap.
    if (!ids.some(id => /^\\d+$/.test(id))) {
      const searchCatalogue = async (base: string) => {
        try {
          const response = await fetch(`${base}?q=${encodeURIComponent(channelName)}`, {
            cache: 'no-store',
            headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
          });
          if (!response.ok) return '';
          const catalogue = await response.json() as { channels?: Array<{ id?: string | number; name?: string }> };
          const exact = catalogue.channels?.find(item => normalizeName(item.name || '') === normalizedName);
          const partial = exact || catalogue.channels?.find(item => normalizeName(item.name || '').includes(normalizedName));
          return partial?.id === undefined ? '' : String(partial.id);
        } catch { return ''; }
      };
      const [v1Id, v2Id] = await Promise.all([
        searchCatalogue(CHANNEL_API_URL),
        searchCatalogue(CHANNEL_V2_API_URL),
      ]);
      ids = Array.from(new Set([v1Id, v2Id, ...ids].filter(Boolean)));
    }

    const results = await Promise.all(ids.map(async id => {
      const [v1, v2] = await Promise.all([
        fetchJson(`${CHANNEL_API_URL}/${encodeURIComponent(id)}`),
        fetchJson(`${CHANNEL_V2_API_URL}/${encodeURIComponent(id)}`),
      ]);
      const sources: ResolvedStream[] = [];
      // The numeric V1 and V2 IDs can refer to different channels. Verify the
      // returned name before using the signed stream so a numeric collision
      // never silently plays another channel.
      if (v1 && isChannelMatch(v1, normalizedName)) sources.push(...mapV1Sources(v1));
      if (v2 && isChannelMatch(v2, normalizedName)) sources.push(...mapV2Sources(v2));
      return sources;
    }));

    const candidates = results.flat();
    const unique = candidates.filter((source, index, all) =>
      all.findIndex(item => item.url === source.url) === index
    );
    if (!unique.length) return null;
    return { ...unique[0], alternatives: unique };
  } catch (error) {
    console.error(`Failed to resolve stream for ${channelName}:`, error);
    return null;
  }
}

/** Shaka expects ClearKey KIDs and keys as 32-character hexadecimal strings. */
export function buildClearKeyConfig(drm: StreamDrm): Record<string, string> {
  const values = { ...(drm.clearKeys || {}) };
  if (drm.keyId && drm.key) values[drm.keyId] = drm.key;

  const output: Record<string, string> = {};
  for (const [kid, key] of Object.entries(values)) {
    if (/^[0-9a-f]{32}$/i.test(kid) && /^[0-9a-f]{32}$/i.test(key)) {
      output[kid.toLowerCase()] = key.toLowerCase();
    }
  }
  return output;
}
