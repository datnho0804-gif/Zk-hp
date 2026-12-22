import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

// Logic gọi Gemini dùng chung với bản .exe (electron/geminiAi.cjs) để hai bản trả lời giống nhau.
const require = createRequire(import.meta.url);
const { AiError, askCloudAi, reviewCloudAi } = require('./electron/geminiAi.cjs') as {
  AiError: new (status: number, message: string) => Error & { status: number };
  askCloudAi: (body: unknown, options: { apiKey: string; model?: string }) => Promise<{ answer: string }>;
  reviewCloudAi: (body: unknown, options: { apiKey: string; model?: string }) => Promise<{ reviews: unknown[] }>;
};

function aiOptions() {
  return { apiKey: (process.env.GEMINI_API_KEY || '').trim(), model: process.env.GEMINI_MODEL };
}

function sendAiError(res: express.Response, err: unknown, fallback: string) {
  const status = err instanceof AiError ? err.status : 500;
  res.status(status).json({ error: err instanceof Error ? err.message : fallback });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, app: 'HPLabel 3.3' });
  });

  // Bản web lấy khóa từ biến môi trường GEMINI_API_KEY; không lưu khóa người dùng nhập.
  app.get('/api/ai/status', (_req, res) => {
    res.json({ configured: aiOptions().apiKey !== '', source: aiOptions().apiKey ? 'env' : 'none', canSaveKey: false });
  });

  // Hỏi AI về khung đang chọn hoặc cả ảnh (kèm tối đa 2 mẫu tốt đối chiếu)
  app.post('/api/ai/ask', async (req, res) => {
    try {
      res.json(await askCloudAi(req.body ?? {}, aiOptions()));
    } catch (err) {
      sendAiError(res, err, 'Lỗi không xác định khi gọi AI đám mây.');
    }
  });

  // AI duyệt lại các khung trên ảnh (Ctrl+Shift+J)
  app.post('/api/ai/review', async (req, res) => {
    try {
      res.json(await reviewCloudAi(req.body ?? {}, aiOptions()));
    } catch (err) {
      sendAiError(res, err, 'Lỗi không xác định khi AI duyệt khung.');
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`HPLabel 3.3 server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
