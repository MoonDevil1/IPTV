import type { StreamDrm } from './liveTgProvider';

export interface ShakaDrmConfig {
  clearKeys?: Record<string, string>;
  servers?: Record<string, string>;
  advanced?: Record<string, {
    headers?: Record<string, string>;
    serverCertificate?: Uint8Array;
  }>;
}

const HEX_KEY = /^[0-9a-f]{32}$/i;
const DRM_SCHEMES: Record<string, string> = {
  widevine: 'com.widevine.alpha',
  playready: 'com.microsoft.playready',
  clearkey: 'org.w3.clearkey',
  fairplay: 'com.apple.fps',
};

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value.replace(/^data:.*?;base64,/, '').replace(/\s/g, ''));
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

function clearKeyHex(value: string): string {
  if (HEX_KEY.test(value)) return value.toLowerCase();
  try {
    const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='));
    return Array.from(binary, character => character.charCodeAt(0).toString(16).padStart(2, '0')).join('');
  } catch {
    return '';
  }
}

/** Parses Kodi ClearKey values in object-map, EME key-array, or KID:KEY form. */
export function parseClearKeyLicense(value: string): Record<string, string> {
  const input = value.trim();
  if (!input) return {};
  const parsedKeys: Record<string, string> = {};
  try {
    const parsed = JSON.parse(input);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const [kid, key] of Object.entries(parsed)) {
        if (typeof key === 'string') parsedKeys[kid] = key;
      }
      if (Array.isArray((parsed as any).keys)) {
        for (const item of (parsed as any).keys) {
          if (typeof item?.kid === 'string' && typeof item?.k === 'string') parsedKeys[item.kid] = item.k;
        }
      }
    }
  } catch {
    for (const pair of input.split(',')) {
      const separator = pair.indexOf(':');
      if (separator > 0) parsedKeys[pair.slice(0, separator).trim()] = pair.slice(separator + 1).trim();
    }
  }
  const output: Record<string, string> = {};
  for (const [kid, key] of Object.entries(parsedKeys)) {
    const hexKid = clearKeyHex(kid);
    const hexKey = clearKeyHex(key);
    if (HEX_KEY.test(hexKid) && HEX_KEY.test(hexKey)) output[hexKid] = hexKey;
  }
  return output;
}

/** Maps the provider/Vega DRM contract into Shaka Player's browser DRM config. */
export async function buildShakaDrmConfig(drm?: StreamDrm): Promise<ShakaDrmConfig> {
  if (!drm) return {};
  const type = drm.type.toLowerCase();
  const scheme = DRM_SCHEMES[type];
  if (!scheme) throw new Error(`Unsupported DRM type: ${drm.type}`);

  const config: ShakaDrmConfig = {};
  const headers = drm.headers && typeof drm.headers === 'object' ? drm.headers : {};

  if (drm.clearKeys !== undefined || (drm.keyId && drm.key)) {
    if (type !== 'clearkey' || drm.licenseServer) {
      throw new Error('Inline ClearKey keys require clearkey DRM without a license server.');
    }
    const keys = { ...(drm.clearKeys || {}) };
    if (drm.keyId && drm.key) keys[drm.keyId] = drm.key;
    const entries = Object.entries(keys);
    if (!entries.length || entries.some(([kid, key]) => !HEX_KEY.test(kid) || !HEX_KEY.test(key))) {
      throw new Error('ClearKey requires 32-character hexadecimal key IDs and keys.');
    }
    config.clearKeys = Object.fromEntries(entries.map(([kid, key]) => [kid.toLowerCase(), key.toLowerCase()]));
    return config;
  }

  if (!drm.licenseServer || !/^https?:\/\//i.test(drm.licenseServer)) {
    throw new Error('DRM requires an HTTP(S) license server or valid inline ClearKey keys.');
  }

  config.servers = { [scheme]: drm.licenseServer };
  const advanced: NonNullable<ShakaDrmConfig['advanced']> = {};
  if (Object.keys(headers).length) advanced[scheme] = { headers: { ...headers } };

  if (drm.certificateUrl) {
    const response = await fetch(drm.certificateUrl, { headers: { ...headers } });
    if (!response.ok) throw new Error(`DRM certificate request failed (HTTP ${response.status}).`);
    const certificate = drm.base64Certificate
      ? decodeBase64(await response.text())
      : new Uint8Array(await response.arrayBuffer());
    if (!certificate.length) throw new Error('DRM certificate response was empty.');
    advanced[scheme] = { ...(advanced[scheme] || {}), serverCertificate: certificate };
  }

  if (Object.keys(advanced).length) config.advanced = advanced;
  // multiDrm/contentId are provider metadata. Shaka selects key systems from
  // the manifest and obtains content IDs from DRM init data; they are not
  // equivalent to react-native-video's Drm fields.
  return config;
}
