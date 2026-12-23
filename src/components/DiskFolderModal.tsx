import React, { useEffect, useState } from 'react';
import { FolderOpen, HardDrive, Loader2, X } from 'lucide-react';
import { diskPathName, getDiskBridge, type DiskWorkspace } from '../utils/diskWorkspace';

/**
 * Hộp "Mở thư mục ảnh trên ổ đĩa" của bản .exe, giống bản HPLabel gốc:
 * thư mục ảnh nguồn, thư mục lưu nhãn riêng (tùy chọn), quét đa cấp image/ + label/, thư mục gần đây.
 */
export const DiskFolderModal: React.FC<{
  open: boolean;
  current: DiskWorkspace | null;
  recentDirs: DiskWorkspace[];
  progress: { done: number; total: number } | null;
  onOpen: (ws: DiskWorkspace) => Promise<void>;
  onClose: () => void;
}> = ({ open, current, recentDirs, progress, onOpen, onClose }) => {
  const [imageDir, setImageDir] = useState('');
  const [labelDir, setLabelDir] = useState('');
  const [multilevel, setMultilevel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const start = current ?? recentDirs[0] ?? null;
    setImageDir(start?.imageDir ?? '');
    setLabelDir(start?.labelDir ?? '');
    setMultilevel(start?.multilevel ?? false);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;
  const bridge = getDiskBridge();

  const pick = async (title: string, initial: string, apply: (p: string) => void) => {
    const p = await bridge?.selectDirectory?.({ title, defaultPath: initial || imageDir || undefined });
    if (p) apply(p);
  };

  const submit = async (ws: DiskWorkspace) => {
    if (!ws.imageDir.trim()) {
      setError('Hãy nhập hoặc chọn thư mục ảnh trên ổ đĩa.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await onOpen({ imageDir: ws.imageDir.trim(), labelDir: ws.labelDir?.trim() || null, multilevel: ws.multilevel });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không mở được thư mục trên ổ đĩa.');
    } finally {
      setBusy(false);
    }
  };

  const inputCls =
    'flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs';
  const pickBtnCls =
    'px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 shrink-0';

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-3">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="disk-folder-title"
        className="w-full max-w-2xl max-h-[92vh] bg-white dark:bg-slate-900 rounded-xl shadow-2xl border border-[#e5e9f0] dark:border-slate-700 flex flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-3 border-b border-[#e5e9f0] dark:border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#0072CE] text-white flex items-center justify-center shrink-0">
              <HardDrive className="w-4 h-4" strokeWidth={1.75} />
            </div>
            <div className="min-w-0">
              <h2 id="disk-folder-title" className="text-sm font-bold text-[#0f172a] dark:text-slate-100 truncate">
                Mở thư mục ảnh trên ổ đĩa
              </h2>
              <p className="text-[11px] text-[#64748b] dark:text-slate-400 truncate">
                Đọc và ghi thẳng ổ C:, D:… · hỗ trợ image\ + label\ · thư mục nhãn riêng (Ctrl+R)
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Đóng"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          <div className="space-y-1.5">
            <label htmlFor="disk-image-dir" className="block font-semibold text-slate-700 dark:text-slate-200">
              Thư mục ảnh nguồn
            </label>
            <div className="flex gap-2">
              <input
                id="disk-image-dir"
                type="text"
                value={imageDir}
                onChange={(e) => setImageDir(e.target.value)}
                placeholder="VD: D:\DuLieu_X600\IMAGE"
                className={inputCls}
              />
              <button
                type="button"
                className={pickBtnCls}
                onClick={() =>
                  void pick('Chọn thư mục ảnh nguồn', imageDir, (p) => {
                    setImageDir(p);
                    // Chọn thẳng thư mục IMAGE thì nhãn nằm ở LABEL bên cạnh: bật quét đa cấp như bản gốc.
                    if (/^image$/i.test(diskPathName(p))) setMultilevel(true);
                  })
                }
              >
                <FolderOpen className="w-3.5 h-3.5" /> Chọn…
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="disk-label-dir" className="block font-semibold text-slate-700 dark:text-slate-200">
              Thư mục lưu nhãn riêng (tùy chọn)
            </label>
            <div className="flex gap-2">
              <input
                id="disk-label-dir"
                type="text"
                value={labelDir}
                onChange={(e) => setLabelDir(e.target.value)}
                placeholder="Bỏ trống: lưu cạnh ảnh, hoặc vào label\ khi quét đa cấp"
                className={inputCls}
              />
              <button
                type="button"
                className={pickBtnCls}
                onClick={() => void pick('Chọn thư mục lưu nhãn', labelDir, setLabelDir)}
              >
                <FolderOpen className="w-3.5 h-3.5" /> Chọn…
              </button>
            </div>
          </div>

          <label className="flex items-start gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={multilevel}
              onChange={(e) => setMultilevel(e.target.checked)}
              className="mt-0.5 accent-[#0072CE]"
            />
            <span>
              Quét thư mục đa cấp (<span className="font-mono">image\</span> +{' '}
              <span className="font-mono">label\</span> lồng nhau, bỏ qua{' '}
              <span className="font-mono">label\</span>, <span className="font-mono">image_cut\</span>,{' '}
              <span className="font-mono">Simulation\</span>). Ảnh trong <span className="font-mono">IMAGE\</span> thì
              nhãn lưu vào <span className="font-mono">LABEL\</span> bên cạnh.
            </span>
          </label>

          {error && (
            <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {recentDirs.length > 0 && (
            <div className="space-y-1.5">
              <div className="font-semibold text-slate-700 dark:text-slate-200">Thư mục gần đây</div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800 max-h-40 overflow-y-auto">
                {recentDirs.map((r) => (
                  <button
                    key={r.imageDir}
                    type="button"
                    disabled={busy}
                    onClick={() => void submit(r)}
                    className="w-full px-3 py-1.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                  >
                    <div className="font-mono truncate" title={r.imageDir}>
                      {r.imageDir}
                      {r.multilevel ? ' · đa cấp' : ''}
                    </div>
                    {r.labelDir && (
                      <div className="font-mono text-[11px] text-slate-500 truncate" title={r.labelDir}>
                        Nhãn: {r.labelDir}
                      </div>
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-[#e5e9f0] dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 flex items-center justify-end gap-2">
          {busy && progress && (
            <span className="mr-auto text-[11px] text-slate-500 font-mono">
              Đang đọc ảnh {progress.done}/{progress.total}
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-600"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void submit({ imageDir, labelDir: labelDir || null, multilevel })}
            className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#0072CE] hover:bg-[#005ea8] text-white disabled:opacity-50 flex items-center gap-1.5"
          >
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Mở thư mục đĩa
          </button>
        </div>
      </div>
    </div>
  );
};
