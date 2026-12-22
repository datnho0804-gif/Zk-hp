'use strict';

const { app, BrowserWindow, Menu, shell } = require('electron');
const path = require('path');
const http = require('http');
const fs = require('fs');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

let localServer = null;
let mainWindow = null;

// Cổng cố định để origin (http://127.0.0.1:<cổng>) giữ nguyên giữa các lần mở app,
// nhờ đó localStorage (tùy chọn giao diện) không bị mất. Nếu cổng bận thì lùi về cổng ngẫu nhiên.
const PREFERRED_PORT = 47833;

function startStaticDistServer(distDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const cleanUrl = (req.url || '/').split('?')[0];
      let filePath = path.join(distDir, cleanUrl === '/' ? 'index.html' : cleanUrl);
      if (!filePath.startsWith(distDir)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(distDir, 'index.html');
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    const listen = (port) => {
      server.once('error', (err) => {
        if (port !== 0 && err && err.code === 'EADDRINUSE') {
          listen(0);
        } else {
          reject(err);
        }
      });
      server.listen(port, '127.0.0.1', () => {
        server.removeAllListeners('error');
        const addr = server.address();
        resolve({ server, port: addr.port });
      });
    };
    listen(PREFERRED_PORT);
  });
}

async function createMainWindow() {
  const win = (mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    title: 'HPLabel 3.3 — Hợp Phát X600 Desktop',
    backgroundColor: '#11161f',
    icon: path.join(__dirname, process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    autoHideMenuBar: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  }));

  const template = [
    {
      label: 'Tệp',
      submenu: [
        { label: 'Tải lại giao diện', role: 'reload' },
        { type: 'separator' },
        { label: 'Thoát HPLabel 3.3', role: 'quit' },
      ],
    },
    {
      label: 'Hiển thị',
      submenu: [
        { label: 'Phóng to giao diện', role: 'zoomIn' },
        { label: 'Thu nhỏ giao diện', role: 'zoomOut' },
        { label: 'Kích thước mặc định', role: 'resetZoom' },
        { type: 'separator' },
        { label: 'Toàn màn hình', role: 'togglefullscreen' },
        { label: 'Công cụ nhà phát triển', role: 'toggleDevTools' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));

  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  const devUrl = process.env.HPLABEL_URL || process.env.VIETLABEL_URL;
  if (devUrl) {
    await win.loadURL(devUrl);
    return;
  }

  const distDir = path.resolve(__dirname, '..', 'dist');
  const started = await startStaticDistServer(distDir);
  localServer = started.server;
  await win.loadURL(`http://127.0.0.1:${started.port}`);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
  app.whenReady().then(createMainWindow);
}

app.on('window-all-closed', () => {
  if (localServer) {
    localServer.close();
    localServer = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
