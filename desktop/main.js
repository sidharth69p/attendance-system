const { app, BrowserWindow, Menu } = require('electron');
const path = require('path');
let url = 'http://localhost:3000';
try { url = require('./config.json').serverUrl || url; } catch (e) { /* use default */ }

function createWindow() {
  const win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 900, minHeight: 600,
    title: 'Student Attendance & Leave Management System',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  Menu.setApplicationMenu(null);
  win.loadURL(url);
  win.webContents.on('did-fail-load', (e, code, desc, failedUrl, isMain) => {
    if (!isMain || failedUrl.startsWith('data:')) return;
    win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(`<body style="font-family:Segoe UI;padding:48px"><h2>Cannot reach the server</h2><p>${url}</p><p>Start the server, or fix <b>serverUrl</b> in config.json, then press Ctrl+R to retry.</p></body>`));
  });
  win.webContents.on('before-input-event', (e, i) => { if (i.control && i.key.toLowerCase() === 'r') win.loadURL(url); });
}
app.whenReady().then(() => { createWindow(); app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); }); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
