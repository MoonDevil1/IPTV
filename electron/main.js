const { app, BrowserWindow, session, dialog, ipcMain } = require('electron');
const path = require('path');
const fs = require('node:fs/promises');
const { autoUpdater } = require('electron-updater');
const { buildStreamHeaderRule, headersForStreamRequest } = require('./streamHeaders');

autoUpdater.autoDownload = true;
autoUpdater.autoInstallOnAppQuit = true;
autoUpdater.allowPrerelease = true;

const DNS_DEFAULTS = Object.freeze({
  mode: 'system',
  provider: 'cloudflare',
  customTemplate: '',
});

const DNS_ENDPOINTS = Object.freeze({
  cloudflare: 'https://cloudflare-dns.com/dns-query',
  google: 'https://dns.google/dns-query',
  quad9: 'https://dns.quad9.net/dns-query',
});

let dnsSettings = { ...DNS_DEFAULTS };
let activeStreamHeaderRule = null;

function normalizeDnsSettings(value) {
  if (!value || typeof value !== 'object') throw new Error('Invalid DNS settings.');
  const mode = ['system', 'automatic', 'secure'].includes(value.mode) ? value.mode : null;
  const provider = ['cloudflare', 'google', 'quad9', 'custom'].includes(value.provider) ? value.provider : null;
  const customTemplate = typeof value.customTemplate === 'string' ? value.customTemplate.trim() : '';
  if (!mode || !provider) throw new Error('Choose a valid DNS mode and provider.');

  if (provider === 'custom' && mode !== 'system') {
    let endpoint;
    try { endpoint = new URL(customTemplate); } catch { throw new Error('Enter a valid HTTPS DoH endpoint.'); }
    if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.hash) {
      throw new Error('Custom DNS must be an HTTPS endpoint without credentials or a fragment.');
    }
  }
  return { mode, provider, customTemplate };
}

function applyDnsSettings(value) {
  const settings = normalizeDnsSettings(value);
  const endpoint = settings.provider === 'custom'
    ? settings.customTemplate
    : DNS_ENDPOINTS[settings.provider];
  app.configureHostResolver({
    secureDnsMode: settings.mode === 'system' ? 'off' : settings.mode,
    secureDnsServers: settings.mode === 'system' ? [] : [endpoint],
  });
}

async function loadDnsSettings() {
  try {
    const file = path.join(app.getPath('userData'), 'dns-settings.json');
    const stored = JSON.parse(await fs.readFile(file, 'utf8'));
    return normalizeDnsSettings({ ...DNS_DEFAULTS, ...stored });
  } catch {
    return { ...DNS_DEFAULTS };
  }
}

async function saveDnsSettings(value) {
  const normalized = normalizeDnsSettings(value);
  applyDnsSettings(normalized);
  const file = path.join(app.getPath('userData'), 'dns-settings.json');
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(normalized, null, 2), 'utf8');
  dnsSettings = normalized;
  return { ...dnsSettings };
}

function registerDnsHandlers() {
  ipcMain.handle('dns:get-settings', () => ({ ...dnsSettings }));

  ipcMain.handle('dns:set-settings', async (_event, value) => ({
    settings: await saveDnsSettings(value),
  }));

  ipcMain.handle('dns:test', async (_event, rawHost) => {
    const host = typeof rawHost === 'string' ? rawHost.trim().replace(/\\.$/, '') : '';
    const validHost = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$/i;
    if (!validHost.test(host)) return { ok: false, host, error: 'Enter a hostname such as example.com.' };

    try {
      const result = await session.defaultSession.resolveHost(host, {
        source: 'any',
        cacheUsage: 'disallowed',
        secureDnsPolicy: dnsSettings.mode === 'system' ? 'disable' : 'allow',
      });
      const addresses = Array.isArray(result?.endpoints)
        ? result.endpoints.map(endpoint => endpoint?.address).filter(Boolean)
        : [];
      return { ok: addresses.length > 0, host, addresses, error: addresses.length ? undefined : 'The resolver returned no IP addresses.' };
    } catch (error) {
      return { ok: false, host, error: error instanceof Error ? error.message : 'DNS lookup failed.' };
    }
  });
}


function registerStreamHeaderHandlers() {
  ipcMain.handle('stream:set-headers', (_event, url, headers) => {
    activeStreamHeaderRule = buildStreamHeaderRule(url, headers);
    return { ok: true };
  });

  ipcMain.handle('stream:clear-headers', () => {
    activeStreamHeaderRule = null;
    return { ok: true };
  });
}

autoUpdater.on('update-downloaded', async (info) => {
  const result = await dialog.showMessageBox({
    type: 'info',
    title: 'Update ready',
    message: `Premium IPTV ${info.version} is ready to install.`,
    detail: 'The update has been downloaded. Restart now to install it, or choose Later and it will install when you exit the app.',
    buttons: ['Restart now', 'Later'],
    defaultId: 0,
    cancelId: 1,
  });
  if (result.response === 0) autoUpdater.quitAndInstall();
});

autoUpdater.on('error', (error) => {
  console.error('Automatic update check failed:', error);
});

function createWindow() {
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 980,
    minHeight: 640,
    backgroundColor: '#0b0d0e',
    titleBarStyle: 'hiddenInset',
    icon: path.join(__dirname, '../build/icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: false,
    },
  });

  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['http://*/*', 'https://*/*'] },
    (details, callback) => {
      if ((details.webContentsId && details.webContentsId !== win.webContents.id) || details.method === 'OPTIONS') {
        callback({});
        return;
      }

      const streamHeaders = headersForStreamRequest(details.url, activeStreamHeaderRule);
      if (!streamHeaders) {
        callback({});
        return;
      }

      const requestHeaders = { ...details.requestHeaders };
      for (const [name, value] of Object.entries(streamHeaders)) {
        for (const existing of Object.keys(requestHeaders)) {
          if (existing.toLowerCase() === name.toLowerCase()) delete requestHeaders[existing];
        }
        requestHeaders[name] = value;
      }
      callback({ requestHeaders });
    },
  );

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Access-Control-Allow-Origin': ['*'],
      },
    });
  });

  const isDev = process.env.VITE_DEV_SERVER_URL;
  if (isDev) {
    win.loadURL(process.env.VITE_DEV_SERVER_URL);
    win.webContents.openDevTools();
  } else {
    win.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

app.whenReady().then(async () => {
  dnsSettings = await loadDnsSettings();
  try {
    applyDnsSettings(dnsSettings);
  } catch (error) {
    console.error('Could not apply saved DNS settings; using system DNS:', error);
    dnsSettings = { ...DNS_DEFAULTS };
    applyDnsSettings(dnsSettings);
  }
  registerDnsHandlers();
  registerStreamHeaderHandlers();
  createWindow();

  if (app.isPackaged) {
    const checkForUpdates = () => autoUpdater.checkForUpdates().catch(error => {
      console.error('Automatic update check failed:', error);
    });
    setTimeout(checkForUpdates, 10000);
    setInterval(checkForUpdates, 6 * 60 * 60 * 1000);
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
