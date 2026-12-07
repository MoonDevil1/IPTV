const RESTRICTED_STREAM_HEADERS = new Map([
  ['cookie', 'Cookie'],
  ['user-agent', 'User-Agent'],
  ['referer', 'Referer'],
]);

function buildStreamHeaderRule(rawUrl, rawHeaders) {
  const target = new URL(rawUrl);
  if (!['http:', 'https:'].includes(target.protocol)) {
    throw new Error('Stream header rules require an HTTP(S) URL.');
  }
  if (!rawHeaders || typeof rawHeaders !== 'object' || Array.isArray(rawHeaders)) {
    throw new Error('Stream headers must be an object.');
  }

  const headers = {};
  for (const [name, value] of Object.entries(rawHeaders)) {
    const canonicalName = RESTRICTED_STREAM_HEADERS.get(name.toLowerCase());
    if (!canonicalName || value === '') continue;
    if (typeof value !== 'string' || value.length > 8192 || /[\r\n\0]/.test(value)) {
      throw new Error('A stream header contains an invalid value.');
    }
    headers[canonicalName] = value;
  }

  const slash = target.pathname.lastIndexOf('/');
  return {
    origin: target.origin,
    pathPrefix: target.pathname.slice(0, slash + 1) || '/',
    headers,
  };
}

function headersForStreamRequest(rawUrl, rule) {
  if (!rule || !Object.keys(rule.headers).length) return null;
  try {
    const target = new URL(rawUrl);
    return target.origin === rule.origin && target.pathname.startsWith(rule.pathPrefix)
      ? rule.headers
      : null;
  } catch {
    return null;
  }
}

module.exports = { buildStreamHeaderRule, headersForStreamRequest };
