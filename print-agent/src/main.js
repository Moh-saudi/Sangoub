'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage, shell, dialog } = require('electron');
const {
  DASHBOARD_URL, BLANK_URL, normalizeSettings, pickPrinter, isSangoubUrl, pageHeightMicrons,
} = require('./core');

/*
 * Sangoub Printer: opens the merchant dashboard and prints its tickets
 * straight to the printers chosen for the kitchen and the cashier, without a
 * print dialog. It keeps running next to the clock when its window is closed,
 * so tickets keep printing.
 */

const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
let settings = null;
let dashboard = null;
let settingsWindow = null;
let tray = null;
let quitting = false;
let printQueue = Promise.resolve();

function loadSettings() {
  try {
    settings = normalizeSettings(JSON.parse(fs.readFileSync(settingsFile(), 'utf8')));
  } catch {
    settings = normalizeSettings(null);
  }
  return settings;
}

function saveSettings(next) {
  settings = normalizeSettings({ ...settings, ...next });
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
  applyLoginItem();
  return settings;
}

function applyLoginItem() {
  if (process.platform !== 'win32') return;
  app.setLoginItemSettings({ openAtLogin: settings.openAtLogin, args: ['--hidden'] });
}

async function listPrinters() {
  const window = dashboard && !dashboard.isDestroyed() ? dashboard : BrowserWindow.getAllWindows()[0];
  if (!window) return [];
  const printers = await window.webContents.getPrintersAsync();
  return printers.map((printer) => ({ name: printer.name, displayName: printer.displayName || printer.name, isDefault: Boolean(printer.isDefault) }));
}

/** Prints one ticket page silently; tickets print one after another. */
function printTicket(html, role) {
  const job = printQueue.then(() => printNow(html, role));
  printQueue = job.catch(() => {});
  return job;
}

async function printNow(html, role) {
  if (typeof html !== 'string' || html.length > 2_000_000) return { ok: false, error: 'التذكرة غير صالحة.' };
  const target = pickPrinter(settings, role === 'kitchen' ? 'kitchen' : 'customer', await listPrinters());
  if (target.error) return { ok: false, error: target.error };

  // A hidden page on the Sangoub site, so the ticket's styles and fonts load
  // exactly as in the dashboard.
  const sheet = new BrowserWindow({
    show: false,
    width: 302,
    height: 1200,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: 'persist:sangoub' },
  });
  try {
    await sheet.loadURL(BLANK_URL);
    const heightPx = await sheet.webContents.executeJavaScript(`(async () => {
      document.open();
      document.write(${JSON.stringify(html)});
      document.close();
      const links = Array.from(document.querySelectorAll('link[rel="stylesheet"]'));
      await Promise.race([
        Promise.all(links.map((link) => link.sheet ? null : new Promise((done) => {
          link.addEventListener('load', done, { once: true });
          link.addEventListener('error', done, { once: true });
        }))),
        new Promise((done) => setTimeout(done, 4000)),
      ]);
      await document.fonts.ready;
      return Math.ceil(document.body.getBoundingClientRect().height);
    })()`);
    await new Promise((resolve, reject) => {
      sheet.webContents.print({
        silent: true,
        printBackground: true,
        deviceName: target.name,
        margins: { marginType: 'none' },
        pageSize: { width: 80000, height: pageHeightMicrons(heightPx) },
      }, (success, reason) => (success ? resolve() : reject(new Error(reason || 'failed'))));
    });
    return { ok: true, printer: target.name };
  } catch (error) {
    return { ok: false, error: `تعذرت الطباعة على "${target.name}": ${error.message}` };
  } finally {
    if (!sheet.isDestroyed()) sheet.destroy();
  }
}

function testTicket(role) {
  const now = new Date().toLocaleString('ar-EG');
  const title = role === 'kitchen' ? 'تجربة طابعة المطبخ' : 'تجربة طابعة الكاشير';
  return `<!DOCTYPE html><html dir="rtl"><head><meta charset="utf-8"><style>
    @page { margin: 0; } body { width: 80mm; margin: 0; padding: 2mm 5mm 6mm; box-sizing: border-box;
    font-family: Tahoma, Arial, sans-serif; color: #000; text-align: center; }
    h1 { font-size: 20px; margin: 4px 0; } p { font-size: 14px; margin: 4px 0; } hr { border: 0; border-top: 2px dashed #000; }
  </style></head><body><h1>سنجوب</h1><p>${title}</p><hr><p>لو الورقة دي طلعت مظبوطة، الطابعة جاهزة.</p><p>${now}</p></body></html>`;
}

function trustedSender(event) {
  return isSangoubUrl(event.senderFrame?.url || '');
}

ipcMain.handle('agent:settings', (event) => {
  if (!trustedSender(event)) throw new Error('not allowed');
  const { kitchenPrinter, customerPrinter, autoKitchen, autoCustomer } = settings;
  return { kitchenPrinter, customerPrinter, autoKitchen, autoCustomer };
});

ipcMain.handle('agent:print', (event, job) => {
  if (!trustedSender(event)) return { ok: false, error: 'not allowed' };
  return printTicket(job?.html, job?.role);
});

// The settings window is a local page of the program.
function fromSettingsWindow(event) {
  return settingsWindow && !settingsWindow.isDestroyed() && event.sender === settingsWindow.webContents;
}

ipcMain.handle('settings:load', async (event) => {
  if (!fromSettingsWindow(event)) throw new Error('not allowed');
  return { settings, printers: await listPrinters(), version: app.getVersion() };
});

ipcMain.handle('settings:save', (event, next) => {
  if (!fromSettingsWindow(event)) throw new Error('not allowed');
  return saveSettings(next);
});

ipcMain.handle('settings:test', async (event, role, choice) => {
  if (!fromSettingsWindow(event)) throw new Error('not allowed');
  const previous = settings;
  settings = normalizeSettings({ ...settings, ...choice });
  try {
    return await printTicket(testTicket(role), role);
  } finally {
    settings = previous;
  }
});

function openSettings() {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.show();
    settingsWindow.focus();
    return;
  }
  settingsWindow = new BrowserWindow({
    width: 520,
    height: 640,
    title: 'إعدادات طابع سنجوب',
    autoHideMenuBar: true,
    resizable: false,
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'settings-preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  settingsWindow.loadFile(path.join(__dirname, 'settings.html'));
  settingsWindow.on('closed', () => { settingsWindow = null; });
}

function showDashboard() {
  if (!dashboard || dashboard.isDestroyed()) createDashboard(true);
  else {
    dashboard.show();
    dashboard.focus();
  }
}

function createDashboard(visible) {
  dashboard = new BrowserWindow({
    width: 1280,
    height: 860,
    show: visible,
    title: 'طابع سنجوب',
    autoHideMenuBar: true,
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      partition: 'persist:sangoub',
      backgroundThrottling: false,
      additionalArguments: [`--sangoub-printer-version=${app.getVersion()}`],
    },
  });
  // Pages outside Sangoub open in the normal browser.
  dashboard.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  dashboard.webContents.on('will-navigate', (event, url) => {
    if (!isSangoubUrl(url) && !/^https:\/\/(accounts\.google\.com|tvnsqatkaqyubeznhnmu\.supabase\.co)\//.test(url)) {
      event.preventDefault();
      if (/^https?:/i.test(url)) void shell.openExternal(url);
    }
  });
  dashboard.webContents.on('did-fail-load', (_event, code, _description, url) => {
    if (code === -3 || !isSangoubUrl(url)) return;
    setTimeout(() => { if (dashboard && !dashboard.isDestroyed()) dashboard.loadURL(DASHBOARD_URL); }, 10_000);
  });
  dashboard.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    dashboard.hide();
    tray?.displayBalloon?.({ title: 'طابع سنجوب', content: 'البرنامج شغال جنب الساعة وهيفضل يطبع الطلبات.' });
  });
  dashboard.loadURL(DASHBOARD_URL);
}

function createTray() {
  const icon = nativeImage.createFromPath(path.join(__dirname, 'tray.png'));
  tray = new Tray(icon);
  tray.setToolTip('طابع سنجوب');
  const menu = () => Menu.buildFromTemplate([
    { label: 'فتح لوحة المتجر', click: showDashboard },
    { label: 'إعدادات الطابعات', click: openSettings },
    { type: 'separator' },
    {
      label: 'يفتح مع تشغيل الكمبيوتر',
      type: 'checkbox',
      checked: settings.openAtLogin,
      click: (item) => saveSettings({ openAtLogin: item.checked }),
    },
    { type: 'separator' },
    {
      label: 'خروج',
      click: async () => {
        const { response } = await dialog.showMessageBox({
          type: 'question',
          buttons: ['خروج', 'إلغاء'],
          defaultId: 1,
          message: 'لو قفلت البرنامج، الطلبات مش هتتطبع لوحدها. تقفله؟',
        });
        if (response === 0) {
          quitting = true;
          app.quit();
        }
      },
    },
  ]);
  tray.setContextMenu(menu());
  tray.on('click', showDashboard);
  tray.on('right-click', () => tray.setContextMenu(menu()));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showDashboard);
  app.whenReady().then(() => {
    loadSettings();
    applyLoginItem();
    createTray();
    createDashboard(!process.argv.includes('--hidden'));
    if (!settings.kitchenPrinter && !settings.customerPrinter) openSettings();
  });
  app.on('before-quit', () => { quitting = true; });
  app.on('window-all-closed', () => {
    // Keep running next to the clock.
  });
}
