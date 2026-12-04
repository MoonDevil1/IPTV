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
  type: 'mpd' | 'hls' | 'mp4' | 'auto';
  headers: Record<string, string>;
  drm?: StreamDrm;
  server: string;
  quality?: string;
  tags?: string[];
  licenseKey?: string | null;
  embedUrl?: string;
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
  embed?: string;
  watch?: string;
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

function isNumeric(value: string): boolean {
  return value.length > 0 && Array.from(value).every(character => character >= '0' && character <= '9');
}

function normalizeProviderString(value: string): string {
  return value.replace(/\\_/g, '_');
}

function normalizeHeaders(value: unknown): Record<string, string> {
  if (!isHeaders(value)) return {};
  return Object.fromEntries(Object.entries(value).map(([key, header]) => [
    key,
    normalizeProviderString(header),
  ]));
}

function normalizeDrm(value?: StreamDrm | null): StreamDrm | undefined {
  if (!value) return undefined;
  return {
    ...value,
    licenseServer: value.licenseServer ? normalizeProviderString(value.licenseServer) : undefined,
    certificateUrl: value.certificateUrl ? normalizeProviderString(value.certificateUrl) : undefined,
    headers: normalizeHeaders(value.headers),
  };
}

function isHttpUrl(value: string): boolean {
  return value.startsWith('https://') || value.startsWith('http://');
}

function getChannelIds(playlistUrl: string, tvgId: string, channelName: string, sourceIds?: string | string[]): string[] {
  const ids = Array.isArray(sourceIds) ? sourceIds : sourceIds ? [sourceIds] : [];
  let urlId = '';
  try {
    const parsed = new URL(playlistUrl);
    urlId = parsed.searchParams.get('id') || parsed.searchParams.get('channelId') || parsed.searchParams.get('cid') || '';
    if (!urlId) {
      const segments = parsed.pathname.split('/').filter(Boolean);
      const last = segments[segments.length - 1] || '';
      const previous = segments[segments.length - 2] || '';
      if (['channels', 'watch', 'embed', 'stream'].includes(previous.toLowerCase())) urlId = last;
    }
  } catch { /* Relative or malformed URL. */ }

  const nameId = channelName.toLowerCase().replace(/[^a-z0-9]+/g, '');
  return Array.from(new Set([...ids, urlId, tvgId, nameId].map(value => value.trim()).filter(Boolean)));
}

function inferType(url: string, declared?: string): ResolvedStream['type'] {
  const type = (declared || '').toLowerCase();
  if (type === 'mpd' || type.includes('dash')) return 'mpd';
  if (type === 'hls' || type.includes('mpegurl') || type.includes('m3u8')) return 'hls';
  if (type === 'mp4') return 'mp4';
  const path = url.split('?')[0].split('#')[0].toLowerCase();
  if (path.endsWith('.mpd')) return 'mpd';
  if (path.endsWith('.m3u8')) return 'hls';
  return 'auto';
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

function mapV1Sources(details: ChannelDetails, channelId: string): ResolvedStream[] {
  const sources = Array.isArray(details.sources) ? details.sources : [];
  return sources.flatMap((value, index) => {
    const item = typeof value === 'string' ? { url: value } : value as ApiSource;
    const rawUrl = typeof item?.url === 'string' ? item.url
      : typeof item?.playable === 'string' ? item.playable
      : typeof item?.link === 'string' ? item.link : '';
    const url = normalizeProviderString(rawUrl);
    if (!isHttpUrl(url)) return [];
    return [{
      id: 'v1:' + channelId + ':' + String(item.key || item.id || index + 1),
      url,
      type: inferType(url, item.type),
      headers: normalizeHeaders(isHeaders(item.headers) ? item.headers : details.headers),
      drm: normalizeDrm(item.drm || details.drm),
      embedUrl: details.embed ? normalizeProviderString(details.embed) : undefined,
      server: item.server || item.label || item.name || 'Server ' + (index + 1),
      quality: item.quality,
      tags: parseTags(item.tags),
    }];
  });
}

function mapV2Sources(details: ChannelDetails, channelId: string): ResolvedStream[] {
  const servers = Array.isArray(details.servers) ? details.servers : [];
  return servers.flatMap((item, index) => {
    const rawUrl = item?.playable || item?.url || item?.link || '';
    const url = typeof rawUrl === 'string' ? normalizeProviderString(rawUrl) : '';
    if (!isHttpUrl(url)) return [];
    return [{
      id: 'v2:' + channelId + ':' + String(item.key || item.id || index + 1),
      url,
      type: inferType(url, item.type || 'hls'),
      headers: normalizeHeaders(isHeaders(item.headers) ? item.headers : details.headers),
      drm: normalizeDrm(item.drm || details.drm),
      server: item.label || item.server || item.name || 'Server ' + (index + 1),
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
    // Always query each catalogue by name: V1 and V2 have independent
    // numeric IDs, so a numeric tvg-id must not suppress V2 discovery.
    const searchCatalogue = async (base: string) => {
      try {
        const response = await fetch(base + '?q=' + encodeURIComponent(channelName), {
          cache: 'no-store',
          headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
        });
        if (!response.ok) return null;
        const catalogue = await response.json() as {
          channels?: Array<{ id?: string | number; name?: string; embed?: string; watch?: string }>;
        };
        const exact = catalogue.channels?.find(item => normalizeName(item.name || '') === normalizedName);
        const match = exact || catalogue.channels?.find(item => normalizeName(item.name || '').includes(normalizedName));
        return match?.id === undefined ? null : {
          id: String(match.id),
          embedUrl: match.embed ? normalizeProviderString(match.embed) : '',
        };
      } catch { return null; }
    };
    const [v1Match, v2Match] = await Promise.all([
      searchCatalogue(CHANNEL_API_URL),
      searchCatalogue(CHANNEL_V2_API_URL),
    ]);
    ids = Array.from(new Set([v1Match?.id, v2Match?.id, ...ids].filter((value): value is string => Boolean(value))));

    const results = await Promise.all(ids.map(async id => {
      const [v1, v2] = await Promise.all([
        fetchJson(CHANNEL_API_URL + '/' + encodeURIComponent(id)),
        fetchJson(CHANNEL_V2_API_URL + '/' + encodeURIComponent(id)),
      ]);
      const sources: ResolvedStream[] = [];
      let embedUrl = '';
      // V1 and V2 numeric IDs may overlap. Verify channel names before accepting
      // each response so an ID collision cannot silently play a different channel.
      if (v1 && isChannelMatch(v1, channelName)) {
        if (v1.embed) embedUrl = normalizeProviderString(v1.embed);
        sources.push(...mapV1Sources(v1, id));
      }
      if (v2 && isChannelMatch(v2, channelName)) {
        if (v2.embed) embedUrl = normalizeProviderString(v2.embed);
        sources.push(...mapV2Sources(v2, id));
      }
      return { sources, embedUrl };
    }));

    const candidates = results.flatMap(result => result.sources);
    const embedUrl = results.find(result => Boolean(result.embedUrl))?.embedUrl || v1Match?.embedUrl || v2Match?.embedUrl || '';
    const fingerprint = (source: ResolvedStream) => JSON.stringify([
      source.url,
      source.headers || {},
      source.drm || null,
      source.licenseKey || null,
    ]);
    const unique = candidates.filter((source, index, all) =>
      all.findIndex(item => fingerprint(item) === fingerprint(source)) === index
    );
    if (!unique.length) {
      return embedUrl ? {
        id: 'embed:' + ids[0],
        url: '',
        type: 'hls',
        headers: {},
        server: 'TG TV embedded player',
        embedUrl,
      } : null;
    }
    return { ...unique[0], embedUrl: embedUrl || unique[0].embedUrl, alternatives: unique };
  } catch (error) {
    console.error('Failed to resolve stream for ' + channelName + ':', error);
    return null;
  }
}

/** Shaka expects ClearKey KIDs and keys as 32-character hexadecimal strings. */
export function buildClearKeyConfig(drm: StreamDrm): Record<string, string> {
  const values = { ...(drm.clearKeys || {}) };
  if (drm.keyId && drm.key) values[drm.keyId] = drm.key;

  const output: Record<string, string> = {};
  for (const [kid, key] of Object.entries(values)) {
    if (kid.length === 32 && key.length === 32 &&
      Array.from(kid + key).every(character => '0123456789abcdefABCDEF'.includes(character))) {
      output[kid.toLowerCase()] = key.toLowerCase();
    }
  }
  return output;
}
