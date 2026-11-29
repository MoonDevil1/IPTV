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
  url: string;
  type: 'mpd' | 'hls' | 'mp4';
  headers: Record<string, string>;
  drm?: StreamDrm;
}

interface ChannelDetails {
  sources?: unknown;
  drm?: StreamDrm | null;
  headers?: Record<string, string>;
}

const CHANNEL_API_URL = 'https://livetgtv.lovable.app/api/public/channels';

function getChannelId(playlistUrl: string, tvgId: string, channelName: string, apiChannelId?: string): string {
  let urlId = '';
  try {
    const parsedUrl = new URL(playlistUrl);
    urlId = parsedUrl.searchParams.get('id') || parsedUrl.searchParams.get('channelId') || parsedUrl.searchParams.get('cid') || '';
    if (!urlId) urlId = parsedUrl.pathname.match(/\/(?:channels|watch|embed|stream)\/([a-z0-9-]+)\/?$/i)?.[1] || '';
  } catch { /* Relative or malformed URL. */ }
  if (apiChannelId && /^(?:\d+|ls-[a-z0-9-]+)$/i.test(apiChannelId)) return apiChannelId;
  if (/^(?:\d+|ls-[a-z0-9-]+)$/i.test(urlId)) return urlId;
  if (/^\d+$/.test(tvgId)) return tvgId;
  return urlId || apiChannelId || tvgId || channelName.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function inferType(url: string): ResolvedStream['type'] {
  if (/\.mpd(?:$|[?#])/i.test(url)) return 'mpd';
  if (/\.m3u8(?:$|[?#])/i.test(url)) return 'hls';
  return 'mp4';
}

/** Fetches a fresh signed source immediately before playback; LiveTGTV tokens expire. */
export async function resolveStream(
  playlistUrl: string,
  channelName: string,
  tvgId: string,
  apiChannelId?: string,
): Promise<ResolvedStream | null> {
  let apiId = getChannelId(playlistUrl, tvgId, channelName, apiChannelId);
  if (!apiId) return null;

  try {
    // If the playlist uses a non-numeric proxy slug, map the channel name to
    // LiveTGTV's documented numeric catalogue ID before requesting its source.
    if (!/^\d+$/.test(apiId)) {
      const catalogueResponse = await fetch(`${CHANNEL_API_URL}?q=${encodeURIComponent(channelName)}`, {
        cache: 'no-store',
        headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
      });
      if (catalogueResponse.ok) {
        const catalogue = await catalogueResponse.json() as { channels?: Array<{ id?: string | number; name?: string }> };
        const normalize = (value: string) => value.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]/g, '');
        const match = catalogue.channels?.find(item => normalize(item.name || '') === normalize(channelName));
        if (match?.id !== undefined) apiId = String(match.id);
      }
    }

    const response = await fetch(`${CHANNEL_API_URL}/${encodeURIComponent(apiId)}`, {
      cache: 'no-store',
      headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
    });
    if (!response.ok) {
      console.warn(`LiveTGTV resolver returned HTTP ${response.status} for channel ID ${apiId}`);
      return null;
    }

    const details = await response.json() as ChannelDetails;
    const sources = Array.isArray(details.sources)
      ? details.sources.filter((source): source is string =>
          typeof source === 'string' && /^https:\/\//i.test(source))
      : [];
    if (!sources.length) return null;

    return {
      url: sources[0],
      type: inferType(sources[0]),
      headers: details.headers && typeof details.headers === 'object' ? details.headers : {},
      drm: details.drm || undefined,
    };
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
