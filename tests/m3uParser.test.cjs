const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/utils/m3uParser.ts'), 'utf8');
const javascript = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
  },
}).outputText;
const loadedModule = { exports: {} };
vm.runInNewContext(javascript, {
  module: loadedModule,
  exports: loadedModule.exports,
  URL,
});

const { parseM3U } = loadedModule.exports;

test('LiveTGTV escaped M3U fields keep MPD, ClearKey, cookie and signed URL data', () => {
  const playlist = [
    '#EXTM3U',
    '#EXTINF:-1 tvg-id="1132" tvg-name="Star Plus HD" tvg-logo="https://logos.example/Star\\_Plus\\_HD.png" group-title="Entertainment", Star Plus HD',
    '#KODIPROP:inputstream.adaptive.manifest\\_type=mpd',
    '#KODIPROP:inputstream.adaptive.license\\_type=clearkey',
    '#KODIPROP:inputstream.adaptive.license\\_key=c6255706bca250079aeaf1fc4474d1b9:eab6217aac6f1feec103120e6218eb43',
    '#EXTVLCOPT:http-user-agent=PlayTV/7.1.5 (Linux;Android 8.1.0) ExoPlayerLib/2.11.7',
    '#EXTHTTP:{"cookie":"\\_\\_hdnea\\_\\_=st=1796344210~exp=1796430610~acl=/\\*~hmac=abc"}',
    'https://cdn.example/bpk-tv/Star\\_Plus\\_HD_MOB/WDVLive/index.mpd',
    '#EXTINF:-1 tvg-id="1132" tvg-name="Star Plus HD" tvg-logo="https://logos.example/Star\\_Plus\\_HD.png" group-title="Entertainment", Star Plus HD',
    '#KODIPROP:inputstream.adaptive.manifest\\_type=mpd',
    '#KODIPROP:inputstream.adaptive.license\\_type=clearkey',
    '#KODIPROP:inputstream.adaptive.license\\_key=11111111111111111111111111111111:22222222222222222222222222222222',
    '#EXTVLCOPT:http-user-agent=PlayTV/7.1.5 (Linux;Android 8.1.0) ExoPlayerLib/2.11.7',
    '#EXTHTTP:{"cookie":"\\_\\_hdnea\\_\\_=second"}',
    'https://cdn.example/bpk-tv/Star\\_Plus\\_HD_BTS/WDVLive/index.mpd',
  ].join('\n');

  const channels = parseM3U(playlist);
  assert.equal(channels.length, 1);
  assert.equal(channels[0].name, 'Star Plus HD');
  assert.equal(channels[0].logo, 'https://logos.example/Star_Plus_HD.png');
  assert.equal(channels[0].sources.length, 2);
  assert.equal(channels[0].manifestType, 'mpd');
  assert.equal(channels[0].sources[0].manifestType, 'mpd');
  assert.match(channels[0].sources[0].licenseKey || '', /^c6255706/);
  assert.match(channels[0].sources[0].url, /Star_Plus_HD_MOB/);
  assert.equal(channels[0].sources[0].headers['User-Agent'], 'PlayTV/7.1.5 (Linux;Android 8.1.0) ExoPlayerLib/2.11.7');
  assert.match(channels[0].sources[0].headers.Cookie, /^__hdnea__=st=/);
  assert.equal(channels[0].sources[1].licenseKey, '11111111111111111111111111111111:22222222222222222222222222222222');
  assert.notEqual(channels[0].sources[0].id, channels[0].sources[1].id);
});

test('declared DASH type and HD source credentials survive when manifest URL has no extension', () => {
  const playlist = [
    '#EXTM3U',
    '#EXTINF:-1 tvg-name="&Pictures HD" group-title="Movies" type="dash",&Pictures HD',
    '#KODIPROP:inputstream.adaptive.license_type=clearkey',
    '#KODIPROP:inputstream.adaptive.license_key=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa:11111111111111111111111111111111,bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb:22222222222222222222222222222222,cccccccccccccccccccccccccccccccc:33333333333333333333333333333333',
    '#EXTVLCOPT:http-user-agent=PlayTV/7.1.5',
    '#EXTHTTP:{"cookie":"hd-session=valid"}',
    'https://cdn.example/live/manifest?token=sample',
  ].join('\n');

  const [channel] = parseM3U(playlist);
  assert.ok(channel);
  assert.equal(channel.name, '&Pictures HD');
  assert.equal(channel.manifestType, 'mpd');
  assert.equal(channel.sources[0].manifestType, 'mpd');
  assert.equal(channel.sources[0].headers['User-Agent'], 'PlayTV/7.1.5');
  assert.equal(channel.sources[0].headers.Cookie, 'hd-session=valid');
  assert.equal(channel.sources[0].licenseKey?.split(',').length, 3);
  assert.equal(channel.url, 'https://cdn.example/live/manifest?token=sample');
});
