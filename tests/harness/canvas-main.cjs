// (for canvas.tsx) one plain window with the page in GT_CANVAS_PAGE; nothing of the app's own shell
const { app, BrowserWindow } = require('electron');
app.setPath('userData', process.env.GT_CANVAS_DATA);
app.whenReady().then(() => { const w = new BrowserWindow({ width: 1280, height: 860, webPreferences: { backgroundThrottling: false } }); w.loadFile(process.env.GT_CANVAS_PAGE); });
app.on('window-all-closed', () => app.quit());
