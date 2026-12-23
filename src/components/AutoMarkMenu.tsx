import React, { useEffect, useRef } from 'react';
import { Images, Image as ImageIcon, X } from 'lucide-react';

export type AutoMarkKind = 'good' | 'reject';

export interface AutoMarkMenuProps {
  open: boolean;
  kind: AutoMarkKind;
  goodLabel: string;
  rejectLabel: string;
  rejectOptions: string[];
  imageCount: number;
  busy: boolean;
  onChangeKind: (kind: AutoMarkKind) => void;
  onChangeRejectLabel: (label: string) => void;
  onMarkCurrent: () => void;
  onMarkAll: () => void;
  onClose: () => void;
}

/** Bảng chọn đánh dấu tự động: nhãn gán cho khung mới (hạt tốt / hạt phế) và phạm vi (ảnh này / tất cả ảnh). */
export const AutoMarkMenu: React.FC<AutoMarkMenuProps> = ({
  open,
  kind,
  goodLabel,
  rejectLabel,
  rejectOptions,
  imageCount,
  busy,
  onChangeKind,
  onChangeRejectLabel,
  onMarkCurrent,
  onMarkAll,
  onClose,
}) => {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      // Nút mở bảng tự bật/tắt; không đóng ở đây để khỏi mở lại ngay.
      if (target.closest?.('[data-automark-toggle]')) return;
      if (ref.current && !ref.current.contains(target)) onClose();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const segBtn = (active: boolean) =>
    `min-h-[34px] rounded-md text-xs font-medium transition-colors ${
      active
        ? 'bg-white dark:bg-slate-700 text-[#0f172a] dark:text-white shadow-xs'
        : 'text-[#556378] dark:text-slate-400 hover:text-[#0f172a] dark:hover:text-slate-200'
    }`;

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="Đánh dấu tự động"
      className="fixed left-[82px] sm:left-[96px] top-28 z-40 w-[264px] rounded-xl border border-[#e5e9f0] dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl p-3 space-y-3"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold text-[#0f172a] dark:text-slate-100">Đánh dấu tự động</h2>
        <button
          type="button"
          aria-label="Đóng"
          onClick={onClose}
          className="w-7 h-7 flex items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="w-3.5 h-3.5" strokeWidth={1.75} />
        </button>
      </div>

      <div className="space-y-1.5">
        <div className="text-[11px] font-medium text-[#556378] dark:text-slate-400">Đánh dấu</div>
        <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#f5f7fa] dark:bg-slate-800">
          <button type="button" aria-pressed={kind === 'good'} onClick={() => onChangeKind('good')} className={segBtn(kind === 'good')}>
            Hạt tốt
          </button>
          <button type="button" aria-pressed={kind === 'reject'} onClick={() => onChangeKind('reject')} className={segBtn(kind === 'reject')}>
            Hạt phế
          </button>
        </div>
        {kind === 'good' ? (
          <p className="text-[11px] text-[#556378] dark:text-slate-400">
            Khung mới mang nhãn <strong className="text-[#0f172a] dark:text-slate-200">{goodLabel}</strong>.
          </p>
        ) : (
          <label className="flex items-center gap-2 text-[11px] text-[#556378] dark:text-slate-400">
            <span className="shrink-0">Nhãn phế</span>
            <select
              value={rejectLabel}
              onChange={(e) => onChangeRejectLabel(e.target.value)}
              className="flex-1 min-w-0 min-h-[30px] px-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-[#0f172a] dark:text-slate-100"
            >
              {rejectOptions.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
        )}
        <p className="text-[11px] leading-relaxed text-[#556378] dark:text-slate-400">
          {kind === 'good'
            ? 'Mọi hạt chưa có khung đều được gán nhãn này. Hạt đã có khung giữ nguyên.'
            : 'Mọi vật không phải hạt điều đều được gán nhãn này. Hạt điều các dạng được bỏ qua. Vật đã có khung giữ nguyên.'}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={onMarkCurrent}
          className="min-h-[40px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-[#0f172a] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center gap-1.5 disabled:opacity-45"
        >
          <ImageIcon className="w-3.5 h-3.5" strokeWidth={1.75} />
          Ảnh này (R)
        </button>
        <button
          type="button"
          disabled={busy || imageCount === 0}
          onClick={onMarkAll}
          className="min-h-[40px] px-2 rounded-lg bg-[#0056b3] hover:bg-[#004494] text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-45"
        >
          <Images className="w-3.5 h-3.5" strokeWidth={1.75} />
          Tất cả {imageCount} ảnh
        </button>
      </div>
      <p className="text-[10.5px] text-[#556378] dark:text-slate-400">Shift+R: tất cả ảnh. Ctrl+Z để hoàn tác.</p>
    </div>
  );
};
