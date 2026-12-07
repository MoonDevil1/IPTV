const test = require('node:test');
const assert = require('node:assert/strict');
const { buildStreamHeaderRule, headersForStreamRequest } = require('../electron/streamHeaders');

test('restricted playlist headers apply only to the matching manifest folder', () => {
  const rule = buildStreamHeaderRule(
    'https://cdn.example/bpk-tv/AndPicturesHD_BTS/WDVLive/index.mpd',
    {
      Cookie: '__hdnea__=signed-value',
      'User-Agent': 'PlaylistPlayer/1.0',
      Referer: 'https://provider.example/watch',
      Authorization: 'Bearer renderer-header',
    },
  );

  assert.deepEqual(headersForStreamRequest(
    'https://cdn.example/bpk-tv/AndPicturesHD_BTS/WDVLive/segment-1.m4s',
    rule,
  ), {
    Cookie: '__hdnea__=signed-value',
    'User-Agent': 'PlaylistPlayer/1.0',
    Referer: 'https://provider.example/watch',
  });
  assert.equal(headersForStreamRequest(
    'https://cdn.example/bpk-tv/AndPictures_BTS/WDVLive/index.mpd',
    rule,
  ), null);
  assert.equal(headersForStreamRequest(
    'https://other.example/bpk-tv/AndPicturesHD_BTS/WDVLive/segment-1.m4s',
    rule,
  ), null);
  assert.equal(headersForStreamRequest(
    'https://cdn.example/bpk-tv/AndPicturesHD_BTSX_BTS/WDVLive/segment-1.m4s',
    rule,
  ), null);
});

test('stream header rules reject unsafe URLs and header values', () => {
  assert.throws(() => buildStreamHeaderRule('file:///tmp/index.mpd', {}), /HTTP\(S\)/);
  assert.throws(() => buildStreamHeaderRule('https://cdn.example/live/index.mpd', {
    Cookie: 'session=one\r\nHost: attacker.example',
  }), /invalid value/);
  assert.equal(headersForStreamRequest('not a URL', {
    origin: 'https://cdn.example',
    pathPrefix: '/live/',
    headers: { Cookie: 'session=one' },
  }), null);
});
