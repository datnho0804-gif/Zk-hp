'use strict';

const { app, BrowserWindow, Menu, shell, safeStorage, ipcMain, dialog } = require('electron');
const path = require('path');
const http = require('http');
const fs = require('fs');
const { AiError, askCloudAi, reviewCloudAi } = require('./geminiAi.cjs');
const diskFs = require('./diskFs.cjs');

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

// ---------- AI đám mây (Gemini) cho bản .exe ----------
// Bản .exe không chạy server.ts, nên các API /api/ai/* được phục vụ ngay tại đây.
// Khóa Gemini lấy từ biến môi trường GEMINI_API_KEY, hoặc khóa người dùng nhập trong app
// (lưu trong thư mục dữ liệu của app, mã hóa bằng Windows DPAPI khi có thể; không nằm trong repo).

const GEMINI_KEY_REGEX = /^(AIza|AQ\.)[A-Za-z0-9._-]{30,}$/;

function apiKeyFilePath() {
  return path.join(app.getPath('userData'), 'gemini-api-key.bin');
}

function readStoredApiKey() {
  try {
    const buf = fs.readFileSync(apiKeyFilePath());
    if (buf.length === 0) return '';
    if (buf[0] === 0x01 && safeStorage.isEncryptionAvailable()) {
      return safeStorage.decryptString(buf.subarray(1)).trim();
    }
    if (buf[0] === 0x00) return buf.subarray(1).toString('utf8').trim();
    return '';
  } catch {
    return '';
  }
}

function writeStoredApiKey(key) {
  const file = apiKeyFilePath();
  if (!key) {
    try {
      fs.unlinkSync(file);
    } catch {
      /* chưa có khóa thì thôi */
    }
    return;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const payload = safeStorage.isEncryptionAvailable()
    ? Buffer.concat([Buffer.from([0x01]), safeStorage.encryptString(key)])
    : Buffer.concat([Buffer.from([0x00]), Buffer.from(key, 'utf8')]);
  fs.writeFileSync(file, payload, { mode: 0o600 });
}

function currentApiKey() {
  const fromEnv = (process.env.GEMINI_API_KEY || '').trim();
  if (fromEnv) return { key: fromEnv, source: 'env' };
  const stored = readStoredApiKey();
  return stored ? { key: stored, source: 'saved' } : { key: '', source: 'none' };
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function readJsonBody(req, limitBytes) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limitBytes) {
        reject(new AiError(413, 'Dữ liệu gửi AI quá lớn.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch {
        reject(new AiError(400, 'Dữ liệu gửi lên không phải JSON hợp lệ.'));
      }
    });
    req.on('error', reject);
  });
}

async function handleApiRequest(req, res, cleanUrl) {
  if (req.method === 'GET' && cleanUrl === '/api/health') {
    sendJson(res, 200, { ok: true, app: 'HPLabel 3.3', desktop: true });
    return;
  }
  if (req.method === 'GET' && cleanUrl === '/api/ai/status') {
    const { source } = currentApiKey();
    sendJson(res, 200, { configured: source !== 'none', source, canSaveKey: true });
    return;
  }
  if (req.method !== 'POST') {
    sendJson(res, 404, { error: 'Không có API này.' });
    return;
  }
  // Chỉ nhận JSON: trình duyệt bắt preflight CORS cho kiểu này, nên trang web lạ không gọi lén được.
  if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
    sendJson(res, 415, { error: 'Chỉ nhận dữ liệu JSON.' });
    return;
  }
  try {
    const body = await readJsonBody(req, 15 * 1024 * 1024);
    if (cleanUrl === '/api/ai/key') {
      // Bỏ khoảng trắng và dấu nháy dính theo khi dán.
      const key = typeof body.key === 'string' ? body.key.trim().replace(/^["']+|["']+$/g, '') : '';
      // Khóa Gemini có hai dạng: cũ "AIza..." và mới "AQ.Ab..." (có dấu chấm).
      if (key && !GEMINI_KEY_REGEX.test(key)) {
        throw new AiError(400, 'Khóa Gemini API không đúng dạng. Khóa phải bắt đầu bằng "AIza" hoặc "AQ.".');
      }
      writeStoredApiKey(key);
      const { source } = currentApiKey();
      sendJson(res, 200, { configured: source !== 'none', source, canSaveKey: true });
      return;
    }
    const options = { apiKey: currentApiKey().key, model: process.env.GEMINI_MODEL };
    if (cleanUrl === '/api/ai/ask') {
      sendJson(res, 200, await askCloudAi(body, options));
      return;
    }
    if (cleanUrl === '/api/ai/review') {
      sendJson(res, 200, await reviewCloudAi(body, options));
      return;
    }
    sendJson(res, 404, { error: 'Không có API này.' });
  } catch (err) {
    const status = err instanceof AiError ? err.status : 500;
    sendJson(res, status, { error: err instanceof Error ? err.message : 'Lỗi không xác định khi gọi AI đám mây.' });
  }
}

function startStaticDistServer(distDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const cleanUrl = (req.url || '/').split('?')[0];
      if (cleanUrl.startsWith('/api/')) {
        handleApiRequest(req, res, cleanUrl);
        return;
      }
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

// ---------- Thư mục ảnh trên ổ đĩa (giống bản HPLabel gốc) ----------
let dirtyCount = 0;
// Tự lưu đang bật: thoát thì tự ghi nhãn, không hỏi.
let autoSaveOn = false;
let autoSaveCloseFailed = false;
let closeApproved = false;

function registerDiskIpc() {
  ipcMain.handle('hplabel:select-directory', async (_evt, opts = {}) => {
    const result = await dialog.showOpenDialog(mainWindow || undefined, {
      title: opts.title || 'Chọn thư mục',
      defaultPath: opts.defaultPath || undefined,
      properties: ['openDirectory', 'createDirectory'],
    });
    return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0];
  });
  ipcMain.handle('hplabel:open-dir', (_evt, opts) => diskFs.openDir(opts));
  ipcMain.handle('hplabel:read-image', (_evt, filePath) => diskFs.readImageFile(filePath));
  ipcMain.handle('hplabel:save-label', (_evt, opts) =>
    diskFs.saveLabel(opts, path.join(app.getPath('userData'), 'label-backups')),
  );
  ipcMain.handle('hplabel:backup-labels', (_evt, files) =>
    diskFs.backupLabels(files, path.join(app.getPath('userData'), 'label-backups')),
  );
  ipcMain.handle('hplabel:show-in-folder', (_evt, targetPath) => {
    if (targetPath) shell.showItemInFolder(String(targetPath));
    return true;
  });
  ipcMain.handle('hplabel:open-path', (_evt, targetPath) => (targetPath ? shell.openPath(String(targetPath)) : ''));
  ipcMain.on('hplabel:dirty-count', (_evt, count) => {
    dirtyCount = Number(count) || 0;
  });
  ipcMain.on('hplabel:auto-save', (_evt, on) => {
    autoSaveOn = Boolean(on);
  });
  ipcMain.on('hplabel:close-ready', (_evt, saved) => {
    // Lưu lỗi thì giữ cửa sổ mở; giao diện đã báo lỗi.
    if (!saved) autoSaveCloseFailed = true; // lần đóng sau sẽ hỏi như thường
    if (!saved || !mainWindow) return;
    closeApproved = true;
    mainWindow.close();
  });
}

/** Còn ảnh chưa lưu nhãn thì hỏi trước khi thoát, như bản gốc. */
function guardUnsavedLabels(win) {
  win.on('close', (evt) => {
    if (closeApproved || dirtyCount === 0) return;
    evt.preventDefault();
    if (autoSaveOn && !autoSaveCloseFailed) {
      win.webContents.send('hplabel:save-before-close');
      return;
    }
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning',
      title: 'HPLabel',
      message: `Có ${dirtyCount} ảnh chưa lưu nhãn.`,
      detail: 'Bạn muốn lưu nhãn trước khi thoát không?',
      buttons: ['Lưu và thoát', 'Thoát không lưu', 'Hủy'],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    });
    if (choice === 0) {
      win.webContents.send('hplabel:save-before-close');
    } else if (choice === 1) {
      closeApproved = true;
      win.close();
    }
  });
  win.on('closed', () => {
    mainWindow = null;
    dirtyCount = 0;
    closeApproved = false;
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
        // Ctrl+R dành cho "Đổi thư mục lưu nhãn" như bản gốc, nên tải lại giao diện dùng F5.
        { label: 'Tải lại giao diện', role: 'reload', accelerator: 'F5' },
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
  guardUnsavedLabels(win);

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
  app.whenReady().then(() => {
    registerDiskIpc();
    return createMainWindow();
  });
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
