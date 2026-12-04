import type { StreamDrm } from './liveTgProvider';

export interface ShakaDrmConfig {
  clearKeys?: Record<string, string>;
  servers?: Record<string, string>;
  advanced?: Record<string, {
    headers?: Record<string, string>;
    serverCertificateUri?: string;
    serverCertificate?: Uint8Array;
  }>;
  initDataTransform?: (data: Uint8Array, type: string, info: { serverCertificate: Uint8Array | null } | null) => Uint8Array;
}

const HEX_KEY = /^[0-9a-f]{32}$/i;
const DRM_SCHEMES: Record<string, string> = {
  widevine: 'com.widevine.alpha',
  playready: 'com.microsoft.playready',
  clearkey: 'org.w3.clearkey',
  fairplay: 'com.apple.fps',
};

function httpUrl(value: string, label: string): URL {
  let url: URL;
  try { url = new URL(value); } catch { throw new Error(`Invalid DRM ${label} URL.`); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error(`DRM ${label} must be a valid HTTP(S) URL.`);
  }
  return url;
}

/** Keeps Vega's provider DRM contract in TypeScript and maps it to Shaka. */
export async function buildShakaDrmConfig(drm?: StreamDrm): Promise<ShakaDrmConfig> {
  if (!drm) return {};
  const type = drm.type.toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(DRM_SCHEMES, type)) {
    throw new Error(`Unsupported DRM type: ${drm.type}`);
  }
  const keySystem = DRM_SCHEMES[type];
  const license = drm.licenseServer ? httpUrl(drm.licenseServer, 'license server') : undefined;
  const clearKeys = drm.clearKeys;
  if (clearKeys !== undefined || (drm.keyId && drm.key)) {
    const keys = { ...(clearKeys || {}) };
    if (drm.keyId && drm.key) keys[drm.keyId] = drm.key;
    const entries = Object.entries(keys);
    if (type !== 'clearkey' || license || !entries.length ||
      entries.some(([kid, key]) => !HEX_KEY.test(kid) || !HEX_KEY.test(key))) {
      throw new Error('Invalid inline ClearKey configuration.');
    }
    return { clearKeys: Object.fromEntries(entries.map(([kid, key]) => [kid.toLowerCase(), key.toLowerCase()])) };
  }
  if (!license) throw new Error('DRM requires a license server or inline ClearKey keys.');

  const headers = drm.headers && typeof drm.headers === 'object' ? drm.headers : {};
  const advanced: NonNullable<ShakaDrmConfig['advanced']> = {
    [keySystem]: {
      ...(Object.keys(headers).length ? { headers: { ...headers } } : {}),
      ...(drm.certificateUrl ? { serverCertificateUri: httpUrl(drm.certificateUrl, 'certificate').href } : {}),
    },
  };
  const config: ShakaDrmConfig = { servers: { [keySystem]: license.href }, advanced };
  if (type === 'fairplay' && drm.contentId) {
    const { default: shaka } = await import('shaka-player');
    config.initDataTransform = (data, initDataType, info) => initDataType === 'skd'
      ? shaka.drm.FairPlay.initDataTransform(data, drm.contentId!, info?.serverCertificate ?? null)
      : data;
  }
  return config;
}

/** Vega-compatible base64 certificate response handling for Shaka. */
export function decodeDrmCertificate(data: ArrayBuffer | Uint8Array): Uint8Array {
  const encoded = new TextDecoder().decode(data);
  const binary = atob(encoded.replace(/^data:.*?;base64,/, '').replace(/\\s/g, ''));
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}
