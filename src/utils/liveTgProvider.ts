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
  sources?: unknown;
  servers?: ApiSource[];
  drm?: StreamDrm | null;
  headers?: Record<string, string>;
}

const CHANNEL_API_URL = 'https://livetgtv.lovable.app/api/public/channels';
const CHANNEL_V2_API_URL = 'https://livetgtv.lovable.app/api/public/v2/channels';

function getChannelId(playlistUrl: string, tvgId: string, channelName: string, apiChannelId?: string): string {
  let urlId = '';
  try {
    const parsed = new URL(playlistUrl);
    urlId = parsed.searchParams.get('id') || parsed.searchParams.get('channelId') || parsed.searchParams.get('cid') || '';
    if (!urlId) urlId = parsed.pathname.match(/\\/(?:channels|watch|embed|stream)\\/([a-z0-9-]+)\\/?$/i)?.[1] || '';
  } catch { /* Relative or malformed URL. */ }
  if (apiChannelId && /^(?:\\d+|ls-[a-z0-9-]+)$/i.test(apiChannelId)) return apiChannelId;
  if (/^(?:\\d+|ls-[a-z0-9-]+)$/i.test(urlId)) return urlId;
  if (/^\\d+$/.test(tvgId)) return tvgId;
  return urlId || apiChannelId || tvgId || channelName.toLowerCase().replace(/[^a-z0-9]+/g, '');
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

function normalizeName(value: string): string {
  return value.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]/g, '');
}

function mapV1Sources(details: ChannelDetails): ResolvedStream[] {
  const sources = Array.isArray(details.sources) ? details.sources : [];
  return sources.flatMap((value, index) => {
    const item = typeof value === 'string' ? { url: value } : value as ApiSource;
    const url = typeof item?.url === 'string' ? item.url : '';
    if (!/^https?:\\/\\//i.test(url)) return [];
    return [{
      id: String(item.key || item.id || item.label || `v1-${index + 1}`),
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
      id: String(item.key || item.id || `v2-${index + 1}`),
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

/** Fetch fresh, short-lived stream URLs and retain every usable server the API returns. */
export async function resolveStream(
  playlistUrl: string,
  channelName: string,
  tvgId: string,
  apiChannelId?: string,
): Promise<ResolvedStream | null> {
  let apiId = getChannelId(playlistUrl, tvgId, channelName, apiChannelId);
  if (!apiId) return null;

  const normalizedName = normalizeName(channelName);
  const catalogueLookup = async (url: string) => {
    const response = await fetch(`${url}?q=${encodeURIComponent(channelName)}`, {
      cache: 'no-store',
      headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
    });
    if (!response.ok) return '';
    const catalogue = await response.json() as { channels?: Array<{ id?: string | number; name?: string }> };
    const exact = catalogue.channels?.find(item => normalizeName(item.name || '') === normalizedName);
    const partial = exact || catalogue.channels?.find(item => normalizeName(item.name || '').includes(normalizedName));
    return partial?.id === undefined ? '' : String(partial.id);
  };

  try {
    // Resolve non-numeric aliases against both public catalogues before playback.
    if (!/^\\d+$/.test(apiId)) {
      const [v1Id, v2Id] = await Promise.all([
        catalogueLookup(CHANNEL_API_URL).catch(() => ''),
        catalogueLookup(CHANNEL_V2_API_URL).catch(() => ''),
      ]);
      apiId = v1Id || v2Id || apiId;
    }

    let candidates: ResolvedStream[] = [];
    const v1Response = await fetch(`${CHANNEL_API_URL}/${encodeURIComponent(apiId)}`, {
      cache: 'no-store',
      headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
    });
    if (v1Response.ok) {
      const details = await v1Response.json() as ChannelDetails;
      candidates = mapV1Sources(details);
    }

    // V2 exposes independently verified HLS relay servers. Try it when V1 has
    // no playable sources (for example, V2-only channels or unavailable V1 DRM).
    if (!candidates.length) {
      const v2Response = await fetch(`${CHANNEL_V2_API_URL}/${encodeURIComponent(apiId)}`, {
        cache: 'no-store',
        headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
      });
      if (v2Response.ok) {
        const details = await v2Response.json() as ChannelDetails;
        candidates = mapV2Sources(details);
      }
    }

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
