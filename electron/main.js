const { app, BrowserWindow, session, dialog } = require('electron');
const path = require('path');
const { autoUpdater } = require('electron-updater');

autoUpdater.autoDownload = true;
autoUpdater.autoInstallOnAppQuit = true;
autoUpdater.allowPrerelease = true;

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
    backgroundColor: '#09090b',
    titleBarStyle: 'hiddenInset',
    icon: path.join(__dirname, '../build/icon.ico'),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: false,
    },
  });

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

app.whenReady().then(() => {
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
