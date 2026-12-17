import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BrowserWindow, Menu, MessageChannelMain, Tray, app, globalShortcut, nativeImage, session, shell, utilityProcess, type UtilityProcess } from 'electron';
import appIcon from '../../build/icon.png?asset';

/**
 * Main process: window, tray, shortcuts, CSP, and the core utility process.
 * The renderer is sandboxed with no Node access; it receives one MessagePort.
 */

const isDev = !app.isPackaged && !!process.env.ELECTRON_RENDERER_URL;
const forceSim = process.argv.includes('--sim') || process.env.NULL_SIM === '1';

let win: BrowserWindow | null = null;
let core: UtilityProcess | null = null;
let tray: Tray | null = null;

if (!app.requestSingleInstanceLock()) app.quit();

function startCore(): UtilityProcess {
  const args = ['--data-dir', join(app.getPath('userData'), 'core'), '--version', app.getVersion()];
  if (forceSim) args.push('--sim');
  const child = utilityProcess.fork(join(import.meta.dirname, 'core-host.js'), args, { serviceName: 'Null Core', stdio: 'inherit' });
  child.on('exit', (code) => {
    console.error(`[null] core exited with ${code}`);
    core = null;
    // Restart once after a crash; the renderer resyncs from the snapshot.
    if (!quitting) setTimeout(() => {
      core = startCore();
      if (win) connect(win);
    }, 1000);
  });
  return child;
}

function connect(w: BrowserWindow): void {
  if (!core) return;
  const { port1, port2 } = new MessageChannelMain();
  core.postMessage({ kind: 'connect' }, [port1]);
  w.webContents.postMessage('null:port', null, [port2]);
}

function createWindow(): BrowserWindow {
  const w = new BrowserWindow({
    width: 1600,
    height: 980,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#050506',
    title: 'Null',
    ...(process.platform === 'linux' ? { icon: appIcon } : {}),
    show: false,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
    // Same height as the renderer's 48px top bar, so the native buttons line up with it.
    titleBarOverlay: process.platform === 'darwin' ? false : { color: '#050506', symbolColor: '#8A8782', height: 48 },
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
    },
  });
  w.once('ready-to-show', () => w.show());
  w.webContents.on('did-finish-load', () => connect(w));
  // Never navigate away or open new windows inside the app; external links go to the browser.
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  w.webContents.on('will-navigate', (e, url) => {
    if (!isDev || !url.startsWith(process.env.ELECTRON_RENDERER_URL ?? '')) e.preventDefault();
  });
  if (isDev && process.env.ELECTRON_RENDERER_URL) void w.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void w.loadFile(join(import.meta.dirname, '../renderer/index.html'));
  return w;
}

function installCsp(): void {
  const devSrc = isDev ? ` ${process.env.ELECTRON_RENDERER_URL ?? ''} ws://localhost:* 'unsafe-eval'` : '';
  const csp = [
    "default-src 'self'",
    `script-src 'self'${devSrc}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self'${isDev ? ' ws://localhost:* http://localhost:*' : ''}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
  session.defaultSession.webRequest.onHeadersReceived((d, cb) => cb({ responseHeaders: { ...d.responseHeaders, 'Content-Security-Policy': [csp] } }));
  // Deny every permission request (camera, mic, geolocation, notifications via web API...).
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
}

function createTray(): void {
  const img = nativeImage.createFromDataURL(
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAPUlEQVR4nGNgGAWjgP7g////DIQwI0MBy0YQxkAqxk0g0UjGoGmA0kCSgVQx0BQyMDCQhqGqgFgYsABqAADg8Rd2Tq4n7AAAAABJRU5ErkJggg==',
  );
  tray = new Tray(img);
  tray.setToolTip('Null');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Show Null', click: () => win?.show() },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() },
    ]),
  );
}

let quitting = false;
app.on('before-quit', () => {
  quitting = true;
  core?.postMessage({ kind: 'stop' });
});

app.whenReady().then(() => {
  installCsp();
  core = startCore();
  win = createWindow();
  try {
    createTray();
  } catch {
    /* tray unsupported (e.g. some Linux desktops) */
  }
  // Verification hook: NULL_CAPTURE=/path.png writes a screenshot after NULL_CAPTURE_MS and quits.
  const capture = process.env.NULL_CAPTURE;
  if (capture && win) {
    const w = win;
    setTimeout(() => {
      void w.webContents.capturePage().then((img) => {
        writeFileSync(capture, img.toPNG());
        app.quit();
      });
    }, Number(process.env.NULL_CAPTURE_MS ?? 20000));
  }
  globalShortcut.register('CommandOrControl+Shift+N', () => {
    if (!win) return;
    if (win.isVisible() && win.isFocused()) win.hide();
    else {
      win.show();
      win.focus();
    }
  });
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) win = createWindow();
  });
});

app.on('second-instance', () => {
  win?.show();
  win?.focus();
});

app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
