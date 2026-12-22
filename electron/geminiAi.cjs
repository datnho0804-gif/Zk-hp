'use strict';

// Gọi Gemini Vision qua REST (không cần thư viện ngoài) cho hai chức năng "AI đám mây":
// hỏi AI về một khung (/api/ai/ask) và AI duyệt lại các khung (/api/ai/review).
// Dùng chung cho bản .exe (electron/main.cjs) và máy chủ web (server.ts) để hai bản trả lời giống nhau.

const DEFAULT_MODEL = 'gemini-4-hydrogen';
const API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const DEFAULT_CLASSES = ['Tot', 'phế'];

class AiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function stripDataUrlPrefix(dataUrl) {
  const match = String(dataUrl).match(/^data:([^;]+);base64,(.+)$/);
  if (match) return { mimeType: match[1], data: match[2] };
  return { mimeType: 'image/png', data: String(dataUrl) };
}

function describeHttpError(status, detail) {
  if (status === 400 && /API key/i.test(detail)) return 'Khóa Gemini API không hợp lệ. Hãy kiểm tra lại khóa đã nhập.';
  if (/ACCESS_TOKEN_TYPE_UNSUPPORTED/.test(detail)) {
    return 'Google từ chối khóa "AQ." này (ACCESS_TOKEN_TYPE_UNSUPPORTED). Hãy kiểm tra đã chép đủ cả khóa. Nếu vẫn lỗi, tạo khóa mới trong Google AI Studio, hoặc tạo khóa dạng "AIza" trong Google Cloud Console (APIs & Services > Credentials).';
  }
  if (status === 401 || status === 403) return 'Khóa Gemini API không có quyền dùng mô hình này hoặc đã bị khóa.';
  if (status === 404) return 'Không tìm thấy mô hình Gemini. Có thể tên mô hình đã đổi.';
  if (status === 429) return 'Đã vượt hạn mức gọi Gemini. Hãy đợi một lúc rồi thử lại.';
  return `Gemini trả lỗi ${status}${detail ? `: ${detail}` : ''}`;
}

async function callGemini({ apiKey, model, parts, systemInstruction, generationConfig, fetchImpl }) {
  if (!apiKey) {
    throw new AiError(
      400,
      'Chưa có khóa Gemini API. Hãy nhập khóa ở mục "Khóa Gemini API" trong cửa sổ Hỏi AI.',
    );
  }
  const doFetch = fetchImpl || globalThis.fetch;
  const url = `${API_BASE}/${encodeURIComponent(model || DEFAULT_MODEL)}:generateContent`;
  let res;
  try {
    res = await doFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        systemInstruction: { parts: [{ text: systemInstruction }] },
        ...(generationConfig ? { generationConfig } : {}),
      }),
    });
  } catch (err) {
    throw new AiError(502, 'Không kết nối được tới Gemini. Hãy kiểm tra mạng Internet của máy.');
  }
  const raw = await res.text();
  let data = {};
  try {
    data = raw ? JSON.parse(raw) : {};
  } catch {
    data = {};
  }
  if (!res.ok) {
    const err = (data && data.error) || {};
    const reasons = JSON.stringify(err.details || []);
    const detail = `${err.message || ''} ${/ACCESS_TOKEN_TYPE_UNSUPPORTED/.test(reasons) ? 'ACCESS_TOKEN_TYPE_UNSUPPORTED' : ''}`.trim();
    throw new AiError(res.status >= 500 ? 502 : 400, describeHttpError(res.status, detail));
  }
  const candidate = data.candidates && data.candidates[0];
  const text = ((candidate && candidate.content && candidate.content.parts) || [])
    .map((p) => (typeof p.text === 'string' ? p.text : ''))
    .join('');
  if (!text) {
    const reason = (candidate && candidate.finishReason) || (data.promptFeedback && data.promptFeedback.blockReason);
    throw new AiError(502, `Gemini không trả lời${reason ? ` (${reason})` : ''}.`);
  }
  return text;
}

async function askCloudAi(body, options) {
  const { targetImageBase64, referenceImagesBase64 = [], question, history = [], contextInfo } = body || {};
  if (!targetImageBase64 || typeof targetImageBase64 !== 'string') {
    throw new AiError(400, 'Thiếu ảnh mục tiêu để phân tích.');
  }
  const refs = Array.isArray(referenceImagesBase64) ? referenceImagesBase64.slice(0, 2) : [];
  const parts = [];
  parts.push({
    text: [
      'Ngữ cảnh phân tích ảnh X-ray soi hạt máy Hợp Phát X600 (HPLabel 3.3).',
      contextInfo ? `Thông tin bổ sung: ${String(contextInfo)}` : '',
      'Ảnh đầu tiên là ảnh mục tiêu cần đánh giá (khung đã cắt phóng to hoặc toàn bộ khung băng tải).',
      refs.length > 0
        ? `Tiếp theo là ${refs.length} ảnh mẫu hạt Tốt cùng tấm để đối chiếu hình dạng và mật độ X-ray.`
        : '',
    ]
      .filter(Boolean)
      .join('\n'),
  });
  parts.push({ inlineData: stripDataUrlPrefix(targetImageBase64) });
  for (const refImg of refs) {
    if (typeof refImg === 'string' && refImg.length > 0) parts.push({ inlineData: stripDataUrlPrefix(refImg) });
  }
  if (Array.isArray(history) && history.length > 0) {
    const transcript = history
      .slice(-6)
      .map((m) => `${m && m.role === 'user' ? 'Kỹ thuật viên' : 'AI'}: ${String((m && m.text) || '')}`)
      .join('\n');
    parts.push({ text: `Lịch sử trao đổi trước đó:\n${transcript}` });
  }
  parts.push({
    text: `Câu hỏi hiện tại: ${String(
      question ||
        'Hãy phân tích hạt/vùng ảnh mục tiêu so với mẫu tốt đối chiếu, cho biết nhãn phù hợp và nêu rõ lý do kỹ thuật ngắn gọn bằng tiếng Việt.',
    )}`,
  });
  const answer = await callGemini({
    ...options,
    parts,
    systemInstruction:
      'Bạn là chuyên gia kiểm định ảnh X-ray soi hạt điều/nông sản cho máy Hợp Phát X600 trong phần mềm HPLabel 3.3. Trả lời 100% tiếng Việt ngắn gọn, rõ ràng, chuyên nghiệp, không dùng emoji. Luôn nhận xét dựa trên đặc điểm quan sát được (đốm đen, hạt vỡ/khuyết, viên đá/tạp chất mật độ cao, đổi màu, hoặc hạt đạt chuẩn).',
  });
  return { answer };
}

async function reviewCloudAi(body, options) {
  const { items = [], referenceImagesBase64 = [], classes = DEFAULT_CLASSES } = body || {};
  if (!Array.isArray(items) || items.length === 0) {
    throw new AiError(400, 'Không có khung nhãn nào trên ảnh để AI duyệt lại.');
  }
  const classList = Array.isArray(classes) && classes.length > 0 ? classes.map(String) : DEFAULT_CLASSES;
  const batch = items.slice(0, 12);
  const parts = [];
  parts.push({
    text: [
      `Hãy duyệt lại ${batch.length} khung gán nhãn trên ảnh X-ray Hợp Phát X600.`,
      `Danh sách nhãn hợp lệ: ${classList.join(', ')}.`,
      'Các ảnh mẫu Tốt đối chiếu (nếu có) xuất hiện đầu tiên, sau đó là từng ảnh cắt ứng với mỗi boxId theo thứ tự.',
      'Trả về mảng JSON đúng số lượng boxId, gồm suggestedLabel, confidence (0-100), và reason ngắn gọn bằng tiếng Việt (không dùng emoji).',
    ].join('\n'),
  });
  const refs = Array.isArray(referenceImagesBase64) ? referenceImagesBase64.slice(0, 2) : [];
  refs.forEach((ref, i) => {
    if (typeof ref === 'string') {
      parts.push({ text: `Ảnh mẫu Tốt đối chiếu #${i + 1}:` });
      parts.push({ inlineData: stripDataUrlPrefix(ref) });
    }
  });
  for (const item of batch) {
    parts.push({ text: `Khung boxId="${String(item && item.boxId)}", nhãn hiện tại="${String(item && item.currentLabel)}":` });
    if (item && typeof item.cropBase64 === 'string') parts.push({ inlineData: stripDataUrlPrefix(item.cropBase64) });
  }
  const text = await callGemini({
    ...options,
    parts,
    systemInstruction:
      'Bạn là hệ thống kiểm tra chéo nhãn X-ray HPLabel 3.3 cho máy Hợp Phát X600. Đánh giá từng khung độc lập so với mẫu tốt, đề xuất nhãn chính xác từ danh sách nhãn hợp lệ và nêu lý do ngắn gọn bằng tiếng Việt.',
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            boxId: { type: 'STRING' },
            suggestedLabel: { type: 'STRING' },
            confidence: { type: 'NUMBER' },
            reason: { type: 'STRING' },
          },
          required: ['boxId', 'suggestedLabel', 'confidence', 'reason'],
        },
      },
    },
  });
  let reviews;
  try {
    reviews = JSON.parse(text.trim());
  } catch {
    throw new AiError(502, 'Gemini trả kết quả duyệt không đúng định dạng JSON.');
  }
  return { reviews: Array.isArray(reviews) ? reviews : [] };
}

module.exports = { DEFAULT_MODEL, AiError, askCloudAi, reviewCloudAi, stripDataUrlPrefix };
