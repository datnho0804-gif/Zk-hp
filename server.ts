import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'Chưa cấu hình GEMINI_API_KEY trên máy chủ. Vui lòng thiết lập khóa API trong mục Settings > Secrets.',
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function stripDataUrlPrefix(dataUrl: string): { mimeType: string; data: string } {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (match) {
    return { mimeType: match[1], data: match[2] };
  }
  return { mimeType: 'image/png', data: dataUrl };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, app: 'VietLabel 3.3' });
  });

  // Hỏi AI về khung đang chọn hoặc cả ảnh (kèm tối đa 2 mẫu tốt đối chiếu)
  app.post('/api/ai/ask', async (req, res) => {
    try {
      const { targetImageBase64, referenceImagesBase64 = [], question, history = [], contextInfo } =
        req.body ?? {};

      if (!targetImageBase64 || typeof targetImageBase64 !== 'string') {
        res.status(400).json({ error: 'Thiếu ảnh mục tiêu để phân tích.' });
        return;
      }

      const ai = getGeminiClient();
      const parts: Array<
        | { text: string }
        | { inlineData: { mimeType: string; data: string } }
      > = [];

      parts.push({
        text: [
          'Ngữ cảnh phân tích ảnh X-ray soi hạt máy Hợp Phát X600 (VietLabel 3.3).',
          contextInfo ? `Thông tin bổ sung: ${String(contextInfo)}` : '',
          'Ảnh đầu tiên là ảnh mục tiêu cần đánh giá (khung đã cắt phóng to hoặc toàn bộ khung băng tải).',
          referenceImagesBase64.length > 0
            ? `Tiếp theo là ${referenceImagesBase64.length} ảnh mẫu hạt Tốt cùng tấm để đối chiếu hình dạng và mật độ X-ray.`
            : '',
        ]
          .filter(Boolean)
          .join('\n'),
      });

      const targetParsed = stripDataUrlPrefix(targetImageBase64);
      parts.push({ inlineData: targetParsed });

      const refs = Array.isArray(referenceImagesBase64) ? referenceImagesBase64.slice(0, 2) : [];
      for (const refImg of refs) {
        if (typeof refImg === 'string' && refImg.length > 0) {
          parts.push({ inlineData: stripDataUrlPrefix(refImg) });
        }
      }

      if (Array.isArray(history) && history.length > 0) {
        const transcript = history
          .slice(-6)
          .map((m: { role?: string; text?: string }) =>
            `${m.role === 'user' ? 'Kỹ thuật viên' : 'AI'}: ${String(m.text ?? '')}`,
          )
          .join('\n');
        parts.push({ text: `Lịch sử trao đổi trước đó:\n${transcript}` });
      }

      parts.push({
        text: `Câu hỏi hiện tại: ${String(
          question ||
            'Hãy phân tích hạt/vùng ảnh mục tiêu so với mẫu tốt đối chiếu, cho biết nhãn phù hợp (Tot, Loi, TapChat, 1_tap_chat) và nêu rõ lý do kỹ thuật ngắn gọn bằng tiếng Việt.',
        )}`,
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          systemInstruction:
            'Bạn là chuyên gia kiểm định ảnh X-ray soi hạt điều/nông sản cho máy Hợp Phát X600 trong phần mềm VietLabel 3.3. Trả lời 100% tiếng Việt ngắn gọn, rõ ràng, chuyên nghiệp, không dùng emoji. Luôn nhận xét dựa trên đặc điểm quan sát được (đốm đen, hạt vỡ/khuyết, viên đá/tạp chất mật độ cao, đổi màu, hoặc hạt đạt chuẩn).',
        },
      });

      res.json({ answer: response.text ?? 'Không nhận được phản hồi từ mô hình AI.' });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Lỗi không xác định khi gọi AI đám mây.';
      res.status(500).json({ error: message });
    }
  });

  // AI duyệt lại các khung trên ảnh (Ctrl+Shift+J)
  app.post('/api/ai/review', async (req, res) => {
    try {
      const { items = [], referenceImagesBase64 = [], classes = ['Tot', 'Loi', 'TapChat', '1_tap_chat'] } =
        req.body ?? {};

      if (!Array.isArray(items) || items.length === 0) {
        res.status(400).json({ error: 'Không có khung nhãn nào trên ảnh để AI duyệt lại.' });
        return;
      }

      const ai = getGeminiClient();
      const batch = items.slice(0, 12);
      const parts: Array<
        | { text: string }
        | { inlineData: { mimeType: string; data: string } }
      > = [];

      parts.push({
        text: [
          `Hãy duyệt lại ${batch.length} khung gán nhãn trên ảnh X-ray Hợp Phát X600.`,
          `Danh sách nhãn hợp lệ: ${classes.join(', ')}.`,
          'Các ảnh mẫu Tốt đối chiếu (nếu có) xuất hiện đầu tiên, sau đó là từng ảnh cắt ứng với mỗi boxId theo thứ tự.',
          'Trả về mảng JSON đúng số lượng boxId, gồm suggestedLabel, confidence (0-100), và reason ngắn gọn bằng tiếng Việt (không dùng emoji).',
        ].join('\n'),
      });

      const refs = Array.isArray(referenceImagesBase64) ? referenceImagesBase64.slice(0, 2) : [];
      for (let i = 0; i < refs.length; i++) {
        if (typeof refs[i] === 'string') {
          parts.push({ text: `Ảnh mẫu Tốt đối chiếu #${i + 1}:` });
          parts.push({ inlineData: stripDataUrlPrefix(refs[i]) });
        }
      }

      for (const item of batch) {
        parts.push({
          text: `Khung boxId="${String(item.boxId)}", nhãn hiện tại="${String(item.currentLabel)}":`,
        });
        if (typeof item.cropBase64 === 'string') {
          parts.push({ inlineData: stripDataUrlPrefix(item.cropBase64) });
        }
      }

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          systemInstruction:
            'Bạn là hệ thống kiểm tra chéo nhãn X-ray VietLabel 3.3 cho máy Hợp Phát X600. Đánh giá từng khung độc lập so với mẫu tốt, đề xuất nhãn chính xác từ danh sách nhãn hợp lệ và nêu lý do ngắn gọn bằng tiếng Việt.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                boxId: { type: Type.STRING },
                suggestedLabel: { type: Type.STRING },
                confidence: { type: Type.NUMBER },
                reason: { type: Type.STRING },
              },
              required: ['boxId', 'suggestedLabel', 'confidence', 'reason'],
            },
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '[]').trim());
      res.json({ reviews: parsed });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Lỗi không xác định khi AI duyệt khung.';
      res.status(500).json({ error: message });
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
    console.log(`VietLabel 3.3 server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
