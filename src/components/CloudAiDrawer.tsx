import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  KeyRound,
  Loader2,
  MessageSquare,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { AiReviewItem, AnnotationBox, ImageFrame } from '../vision/types';

export interface CloudAiDrawerProps {
  open: boolean;
  mode: 'ask' | 'review';
  frame: ImageFrame | null;
  selectedBox: AnnotationBox | null;
  targetPreviewUrl: string | null;
  referencePreviewUrls: string[];
  classes: string[];
  hasConfirmedExternalSend: boolean;
  onConfirmExternalSend: () => void;
  onChangeMode: (mode: 'ask' | 'review') => void;
  onClose: () => void;
  onAskCloudAi: (question: string, history: { role: 'user' | 'ai'; text: string }[]) => Promise<string>;
  onRunReviewAll: () => Promise<AiReviewItem[]>;
  onApplyAiLabels: (updates: { boxId: string; newLabel: string }[]) => void;
  onDeleteReviewedBoxes: (boxIds: string[]) => void;
}

interface AiKeyStatus {
  configured: boolean;
  source: 'env' | 'saved' | 'none';
  canSaveKey: boolean;
}

/** Ô nhập khóa Gemini API: bản .exe lưu khóa trên máy; bản web chỉ báo trạng thái. */
const AiKeyBox: React.FC<{ open: boolean }> = ({ open }) => {
  const [status, setStatus] = useState<AiKeyStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [keyInput, setKeyInput] = useState('');
  const [saving, setSaving] = useState(false);

  const loadStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/ai/status');
      const data = (await res.json()) as AiKeyStatus;
      setStatus(data);
      setStatusError(null);
    } catch {
      setStatus(null);
      setStatusError('Không kết nối được máy chủ AI của ứng dụng. Hãy mở lại HPLabel.');
    }
  }, []);

  useEffect(() => {
    if (open) loadStatus();
  }, [open, loadStatus]);

  const saveKey = async (key: string) => {
    setSaving(true);
    setStatusError(null);
    try {
      const res = await fetch('/api/ai/key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không lưu được khóa.');
      setStatus(data as AiKeyStatus);
      setKeyInput('');
      setEditing(false);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Không lưu được khóa.');
    } finally {
      setSaving(false);
    }
  };

  if (statusError && !status) {
    return (
      <div className="px-4 py-2 border-b border-[#e5e9f0] dark:border-slate-800 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
        <span>{statusError}</span>
      </div>
    );
  }
  if (!status) return null;
  if (status.configured && !editing) {
    return (
      <div className="px-4 py-2 border-b border-[#e5e9f0] dark:border-slate-800 flex items-center justify-between gap-2 text-xs text-[#556378] dark:text-slate-400">
        <span className="flex items-center gap-1.5">
          <KeyRound className="w-3.5 h-3.5 text-emerald-600" strokeWidth={1.75} />
          {status.source === 'env' ? 'Đã có khóa Gemini API (biến môi trường).' : 'Đã lưu khóa Gemini API trên máy này.'}
        </span>
        {status.canSaveKey && status.source === 'saved' && (
          <button type="button" onClick={() => setEditing(true)} className="text-[#0056b3] dark:text-sky-400 font-medium hover:underline">
            Đổi khóa
          </button>
        )}
      </div>
    );
  }
  if (!status.canSaveKey) {
    return (
      <div className="px-4 py-2 border-b border-[#e5e9f0] dark:border-slate-800 text-xs text-amber-700 dark:text-amber-300 flex items-start gap-2">
        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
        <span>Máy chủ chưa có khóa Gemini API. Người quản trị cần đặt biến GEMINI_API_KEY rồi khởi động lại máy chủ.</span>
      </div>
    );
  }
  return (
    <form
      className="px-4 py-3 border-b border-[#e5e9f0] dark:border-slate-800 space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (keyInput.trim()) saveKey(keyInput.trim());
      }}
    >
      <label htmlFor="gemini-api-key" className="flex items-center gap-1.5 text-xs font-semibold text-[#0f172a] dark:text-slate-100">
        <KeyRound className="w-3.5 h-3.5" strokeWidth={1.75} />
        Khóa Gemini API
      </label>
      <p className="text-[11px] text-[#556378] dark:text-slate-400 leading-relaxed">
        Lấy khóa miễn phí tại aistudio.google.com (mục Get API key). Khóa chỉ lưu trên máy này, đã mã hóa.
      </p>
      <div className="flex items-center gap-2">
        <input
          id="gemini-api-key"
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={keyInput}
          onChange={(e) => setKeyInput(e.target.value)}
          placeholder="Dán khóa (AIza... hoặc AQ.Ab...)"
          className="flex-1 min-w-0 min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-[#0f172a] dark:text-slate-100"
        />
        <button
          type="submit"
          disabled={saving || !keyInput.trim()}
          className="min-h-[36px] px-3 rounded-lg bg-[#0056b3] hover:bg-[#004494] text-white text-xs font-semibold disabled:opacity-45"
        >
          {saving ? 'Đang lưu...' : 'Lưu khóa'}
        </button>
      </div>
      {editing && (
        <div className="flex items-center gap-3 text-[11px]">
          <button type="button" onClick={() => setEditing(false)} className="text-[#556378] dark:text-slate-400 hover:underline">
            Hủy
          </button>
          <button type="button" onClick={() => saveKey('')} className="text-red-600 hover:underline">
            Xóa khóa đã lưu
          </button>
        </div>
      )}
      {statusError && <p className="text-[11px] text-red-600 dark:text-red-400">{statusError}</p>}
    </form>
  );
};

export const CloudAiDrawer: React.FC<CloudAiDrawerProps> = ({
  open,
  mode,
  frame,
  selectedBox,
  targetPreviewUrl,
  referencePreviewUrls,
  hasConfirmedExternalSend,
  onConfirmExternalSend,
  onChangeMode,
  onClose,
  onAskCloudAi,
  onRunReviewAll,
  onApplyAiLabels,
  onDeleteReviewedBoxes,
}) => {
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState<{ role: 'user' | 'ai'; text: string }[]>([]);
  const [askLoading, setAskLoading] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);

  const [reviewItems, setReviewItems] = useState<AiReviewItem[]>([]);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  if (!open) return null;

  const handleSendQuestion = async (customPrompt?: string) => {
    const q = (customPrompt ?? question).trim();
    if (!q || askLoading) return;
    setAskError(null);
    const nextHistory = [...messages, { role: 'user' as const, text: q }];
    setMessages(nextHistory);
    setQuestion('');
    setAskLoading(true);
    try {
      const answer = await onAskCloudAi(q, messages);
      setMessages([...nextHistory, { role: 'ai', text: answer }]);
    } catch (err) {
      setAskError(err instanceof Error ? err.message : 'Lỗi gọi AI đám mây.');
    } finally {
      setAskLoading(false);
    }
  };

  const handleRunReview = async () => {
    setReviewError(null);
    setReviewLoading(true);
    try {
      const results = await onRunReviewAll();
      setReviewItems(results);
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Lỗi khi AI duyệt lại các khung.');
    } finally {
      setReviewLoading(false);
    }
  };

  const toggleItem = (boxId: string) => {
    setReviewItems((prev) =>
      prev.map((it) => (it.boxId === boxId ? { ...it, selected: !it.selected } : it)),
    );
  };

  const selectedReviewItems = reviewItems.filter((it) => it.selected);

  return (
    <aside
      aria-label="Hỏi AI đám mây"
      className="absolute inset-x-0 bottom-0 max-h-[72%] rounded-t-[20px] sm:static sm:inset-auto sm:max-h-full sm:rounded-none w-full sm:w-[390px] shrink-0 bg-white dark:bg-slate-900 border-t sm:border-t-0 sm:border-l border-[#e5e9f0] dark:border-slate-800 flex flex-col overflow-hidden shadow-xl sm:shadow-lg z-20"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-[#e5e9f0] dark:border-slate-800">
        <div>
          <h2 className="text-sm font-semibold text-[#0f172a] dark:text-slate-100">
            Hỏi AI đám mây (Gemini Vision)
          </h2>
          <p className="text-xs text-[#556378] dark:text-slate-400">
            Đối chiếu khung chọn cùng tối đa 2 mẫu tốt
          </p>
        </div>
        <button
          type="button"
          aria-label="Đóng cửa sổ Hỏi AI"
          onClick={onClose}
          className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          <X className="w-4 h-4" strokeWidth={1.75} />
        </button>
      </div>

      {/* Mode Switch Tabs */}
      <div className="px-4 py-2.5 border-b border-[#e5e9f0] dark:border-slate-800">
        <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#f5f7fa] dark:bg-slate-800">
          <button
            type="button"
            onClick={() => onChangeMode('ask')}
            className={`min-h-[34px] rounded-md text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
              mode === 'ask'
                ? 'bg-white dark:bg-slate-700 text-[#0f172a] dark:text-white shadow-xs'
                : 'text-[#556378] dark:text-slate-400'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" strokeWidth={1.75} />
            Hỏi AI (Ctrl+J)
          </button>
          <button
            type="button"
            onClick={() => onChangeMode('review')}
            className={`min-h-[34px] rounded-md text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
              mode === 'review'
                ? 'bg-white dark:bg-slate-700 text-[#0f172a] dark:text-white shadow-xs'
                : 'text-[#556378] dark:text-slate-400'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" strokeWidth={1.75} />
            Duyệt khung (Ctrl+Shift+J)
          </button>
        </div>
      </div>

      <AiKeyBox open={open} />

      {/* First-Time External Send Confirmation (README 3.3 requirement) */}
      {!hasConfirmedExternalSend ? (
        <div className="p-4 flex-1 flex flex-col justify-center">
          <div className="p-4 rounded-xl bg-[#f5f7fa] dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 space-y-3">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="w-5 h-5 text-[#d97706] shrink-0 mt-0.5" strokeWidth={1.75} />
              <div className="space-y-1">
                <h3 className="text-xs font-semibold text-[#0f172a] dark:text-slate-100">
                  Xác nhận gửi ảnh lên máy chủ AI đám mây
                </h3>
                <p className="text-xs text-[#556378] dark:text-slate-400 leading-relaxed">
                  Tính năng này gửi ảnh cắt hạt X-ray lên máy chủ Gemini API qua tuyến bảo mật máy chủ. Với ảnh sản xuất nhạy cảm nội bộ, nên dùng Ollama cục bộ trên bản Windows.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onConfirmExternalSend}
              className="w-full min-h-[44px] rounded-lg bg-[#0056b3] hover:bg-[#004494] text-white text-xs font-semibold transition-colors active:scale-[0.98]"
            >
              Đồng ý gửi ảnh để AI phân tích
            </button>
          </div>
        </div>
      ) : mode === 'ask' ? (
        <div className="flex-1 flex flex-col overflow-hidden">
          {/* Target + Reference Thumbnails */}
          <div className="px-4 py-3 border-b border-[#e5e9f0] dark:border-slate-800 bg-[#f5f7fa] dark:bg-slate-800/50 space-y-2">
            <div className="flex items-center justify-between text-[11px] text-[#556378] dark:text-slate-400">
              <span>
                Mục tiêu:{' '}
                <strong className="text-[#0f172a] dark:text-slate-200">
                  {selectedBox ? `Khung ${selectedBox.label}` : 'Toàn bộ ảnh hiện tại'}
                </strong>
              </span>
              <span className="tabular-nums">Đối chiếu: {referencePreviewUrls.length}/2 mẫu tốt</span>
            </div>
            <div className="flex items-center gap-2">
              {targetPreviewUrl && (
                <div className="relative rounded-md overflow-hidden border border-[#0072CE] bg-slate-900">
                  <img
                    src={targetPreviewUrl}
                    alt="Ảnh mục tiêu gửi AI"
                    className="h-14 w-auto max-w-[140px] object-contain"
                  />
                </div>
              )}
              {referencePreviewUrls.map((url, idx) => (
                <div
                  key={idx}
                  className="relative rounded-md overflow-hidden border border-emerald-500/70 bg-slate-900"
                >
                  <img
                    src={url}
                    alt={`Mẫu tốt đối chiếu ${idx + 1}`}
                    className="h-14 w-auto max-w-[84px] object-contain"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Conversation */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {messages.length === 0 && (
              <div className="space-y-2">
                <p className="text-xs text-[#556378] dark:text-slate-400">
                  Chọn câu hỏi nhanh hoặc nhập câu hỏi kỹ thuật cho ảnh đang xem:
                </p>
                <div className="flex flex-col gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      handleSendQuestion(
                        'Đánh giá hạt trong ảnh mục tiêu so với mẫu tốt đối chiếu: đây là hạt đạt hay lỗi loại nào (đốm đen, vỡ, đá, đổi màu)?',
                      )
                    }
                    className="text-left px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-[#0f172a] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    Phân loại hạt mục tiêu so với mẫu tốt đối chiếu
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleSendQuestion(
                        'Kiểm tra xem khung này có phải báo nhầm từ hạt tốt hay tạp chất thực sự? Đề xuất nhãn chuẩn.',
                      )
                    }
                    className="text-left px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-[#0f172a] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    Kiểm tra nghi vấn báo nhầm (False Positive)
                  </button>
                </div>
              </div>
            )}

            {messages.map((m, idx) => (
              <div
                key={idx}
                className={`p-3 rounded-lg text-xs leading-relaxed whitespace-pre-wrap ${
                  m.role === 'user'
                    ? 'bg-[#0056b3] text-white ml-6'
                    : 'bg-[#f5f7fa] dark:bg-slate-800 text-[#0f172a] dark:text-slate-100 mr-4 border border-slate-200/80 dark:border-slate-700'
                }`}
              >
                {m.text}
              </div>
            ))}

            {askLoading && (
              <div className="flex items-center gap-2 text-xs text-[#556378] dark:text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin text-[#0072CE]" />
                Đang gửi ảnh và chờ AI phân tích...
              </div>
            )}

            {askError && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{askError}</span>
              </div>
            )}
          </div>

          {/* Input */}
          <form
            className="p-3 border-t border-[#e5e9f0] dark:border-slate-800 flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              handleSendQuestion();
            }}
          >
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Hỏi AI về hạt hoặc khung này..."
              className="flex-1 h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-[#0f172a] dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0072CE]/30"
            />
            <button
              type="submit"
              disabled={!question.trim() || askLoading}
              aria-label="Gửi câu hỏi cho AI"
              className="w-10 h-10 rounded-lg bg-[#0056b3] hover:bg-[#004494] text-white flex items-center justify-center disabled:opacity-45 transition-colors"
            >
              <Send className="w-4 h-4" strokeWidth={1.75} />
            </button>
          </form>
        </div>
      ) : (
        /* REVIEW ALL BOXES MODE (Ctrl+Shift+J) */
        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="p-4 border-b border-[#e5e9f0] dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#556378] dark:text-slate-400">
                Tổng khung trên ảnh hiện tại:{' '}
                <strong className="text-[#0f172a] dark:text-slate-100 tabular-nums">
                  {frame?.boxes.length ?? 0}
                </strong>
              </span>
            </div>
            <button
              type="button"
              disabled={!frame || frame.boxes.length === 0 || reviewLoading}
              onClick={handleRunReview}
              className="w-full min-h-[42px] rounded-lg bg-[#0056b3] hover:bg-[#004494] text-white text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-45 transition-colors"
            >
              {reviewLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Đang duyệt từng khung bằng AI...
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" strokeWidth={1.75} />
                  Bắt đầu AI duyệt lại các khung
                </>
              )}
            </button>
            <p className="text-[11px] text-[#556378] dark:text-slate-400">
              Dòng AI đề xuất khác nhãn hiện tại được tích sẵn. Không có gì tự thay đổi cho tới khi bạn bấm xác nhận.
            </p>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[#e5e9f0] dark:divide-slate-800">
            {reviewError && (
              <div className="m-4 p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{reviewError}</span>
              </div>
            )}

            {reviewItems.length === 0 && !reviewLoading && !reviewError && (
              <div className="p-6 text-center text-xs text-[#556378] dark:text-slate-400">
                Bấm nút phía trên để AI xem từng khung và đối chiếu nhãn hiện tại.
              </div>
            )}

            {reviewItems.map((item) => {
              const differs = item.currentLabel !== item.suggestedLabel;
              return (
                <label
                  key={item.boxId}
                  className="flex items-start gap-3 p-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={item.selected}
                    onChange={() => toggleItem(item.boxId)}
                    className="mt-1 rounded border-slate-300 accent-[#0056b3]"
                  />
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-medium text-[#0f172a] dark:text-slate-100">
                        {item.currentLabel} →{' '}
                        <span className={differs ? 'text-[#d97706] font-semibold' : 'text-[#059669]'}>
                          {item.suggestedLabel}
                        </span>
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-[#556378] dark:text-slate-400">
                        {Math.round(item.confidence)}%
                      </span>
                    </div>
                    <p className="text-[11px] text-[#556378] dark:text-slate-400 leading-relaxed">
                      {item.reason}
                    </p>
                  </div>
                </label>
              );
            })}
          </div>

          {reviewItems.length > 0 && (
            <div className="p-3 border-t border-[#e5e9f0] dark:border-slate-800 grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={selectedReviewItems.length === 0}
                onClick={() => {
                  onApplyAiLabels(
                    selectedReviewItems.map((it) => ({
                      boxId: it.boxId,
                      newLabel: it.suggestedLabel,
                    })),
                  );
                  setReviewItems((prev) =>
                    prev.map((it) =>
                      it.selected
                        ? { ...it, currentLabel: it.suggestedLabel, selected: false }
                        : it,
                    ),
                  );
                }}
                className="min-h-[40px] px-3 rounded-lg bg-[#059669] hover:bg-[#047857] text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-45 transition-colors"
              >
                <Check className="w-3.5 h-3.5" strokeWidth={2} />
                Đổi sang nhãn AI ({selectedReviewItems.length})
              </button>
              <button
                type="button"
                disabled={selectedReviewItems.length === 0}
                onClick={() => {
                  const ids = selectedReviewItems.map((it) => it.boxId);
                  onDeleteReviewedBoxes(ids);
                  setReviewItems((prev) => prev.filter((it) => !ids.includes(it.boxId)));
                }}
                className="min-h-[40px] px-3 rounded-lg border border-red-200 dark:border-red-900 text-[#dc2626] hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-medium flex items-center justify-center gap-1.5 disabled:opacity-45 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                Xóa khung
              </button>
            </div>
          )}
        </div>
      )}
    </aside>
  );
};
