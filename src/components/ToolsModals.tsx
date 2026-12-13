import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Download,
  Grid,
  Layers,
  RotateCcw,
  Scissors,
  Trash2,
  X,
} from 'lucide-react';
import type { AnnotationBox, ImageFrame, Rect } from '../vision/types';
import { computeDatasetStatistics, getModernLabelColor } from '../vision/boxOperations';

function cropBoxDataUrl(
  rgba: Uint8ClampedArray | undefined,
  w: number,
  h: number,
  rect: Rect,
  margin = 10,
): string {
  if (!rgba) return '';
  const x0 = Math.max(0, Math.floor(rect.x - margin));
  const y0 = Math.max(0, Math.floor(rect.y - margin));
  const x1 = Math.min(w, Math.ceil(rect.x + rect.w + margin));
  const y1 = Math.min(h, Math.ceil(rect.y + rect.h + margin));
  const cw = Math.max(1, x1 - x0);
  const ch = Math.max(1, y1 - y0);
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  const buf = new Uint8ClampedArray(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    const start = ((y0 + y) * w + x0) * 4;
    buf.set(rgba.subarray(start, start + cw * 4), y * cw * 4);
  }
  ctx.putImageData(new ImageData(buf, cw, ch), 0, 0);
  return c.toDataURL('image/png');
}

/* ---------- 1. Xem lưới khung bao (BndBox Grid View) ---------- */
export const BndBoxGridModal: React.FC<{
  open: boolean;
  frames: ImageFrame[];
  classes: string[];
  onJumpToBox: (frameId: string, boxId: string | null) => void;
  onClose: () => void;
}> = ({ open, frames, classes, onJumpToBox, onClose }) => {
  const [filterMode, setFilterMode] = useState<string>('ALL');
  const [margin, setMargin] = useState<number>(12);
  const [cols, setCols] = useState<number>(4);
  const [page, setPage] = useState<number>(0);

  const items = useMemo(() => {
    if (!open) return [];
    const list: {
      key: string;
      frameId: string;
      frameName: string;
      box: AnnotationBox | null;
      thumb: string;
    }[] = [];

    if (filterMode === 'UNLABELED') {
      for (const f of frames) {
        if (f.boxes.length === 0) {
          list.push({
            key: `u-${f.id}`,
            frameId: f.id,
            frameName: f.name,
            box: null,
            thumb: cropBoxDataUrl(f.rgba, f.width, f.height, {
              x: 0,
              y: 0,
              w: Math.min(f.width, 420),
              h: f.height,
            }, 0),
          });
        }
      }
      return list;
    }

    for (const f of frames) {
      for (const b of f.boxes) {
        if (filterMode !== 'ALL' && b.label !== filterMode) continue;
        list.push({
          key: `${f.id}-${b.id}`,
          frameId: f.id,
          frameName: f.name,
          box: b,
          thumb: cropBoxDataUrl(f.rgba, f.width, f.height, b.rect, margin),
        });
      }
    }
    return list;
  }, [open, frames, filterMode, margin]);

  if (!open) return null;

  const pageSize = cols * 3;
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const pageItems = items.slice(safePage * pageSize, (safePage + 1) * pageSize);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Xem lưới khung bao"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-4xl bg-white dark:bg-slate-900 rounded-t-[24px] sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl max-h-[86vh] flex flex-col overflow-hidden"
      >
        <div className="sm:hidden flex justify-center pt-2.5 pb-1">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#e5e9f0] dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Grid className="w-4 h-4 text-[#0056b3]" strokeWidth={1.75} />
            <h3 className="text-sm font-semibold text-[#0f172a] dark:text-slate-100">
              Xem lưới khung bao ({items.length} mục)
            </h3>
          </div>
          <button
            type="button"
            aria-label="Đóng xem lưới khung bao"
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-2.5 border-b border-[#e5e9f0] dark:border-slate-800 bg-[#f5f7fa] dark:bg-slate-800/40 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 flex-wrap">
            <select
              aria-label="Lọc lớp xem lưới"
              value={filterMode}
              onChange={(e) => {
                setFilterMode(e.target.value);
                setPage(0);
              }}
              className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              <option value="ALL">Tất cả khung nhãn</option>
              <option value="UNLABELED">Ảnh chưa đánh dấu</option>
              {classes.map((c) => (
                <option key={c} value={c}>
                  Lớp: {c}
                </option>
              ))}
            </select>

            <label className="flex items-center gap-1.5 text-[#556378] dark:text-slate-400">
              Lề cắt:
              <input
                type="number"
                min={0}
                max={40}
                value={margin}
                onChange={(e) => setMargin(Math.max(0, Number(e.target.value) || 0))}
                className="w-14 h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
              />
            </label>

            <label className="flex items-center gap-1.5 text-[#556378] dark:text-slate-400">
              Số cột:
              <select
                value={cols}
                onChange={(e) => setCols(Number(e.target.value))}
                className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              >
                {[3, 4, 5, 6].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <span className="text-[11px] text-[#556378] dark:text-slate-400">
            Nhấp 1 thẻ để nhảy tới ảnh và chọn khung tương ứng
          </span>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {pageItems.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#556378] dark:text-slate-400">
              Không có khung nào phù hợp bộ lọc hiện tại. Hãy vẽ khung hoặc chạy Phát hiện mẫu lạ trước.
            </div>
          ) : (
            <div
              className="grid gap-3"
              style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
            >
              {pageItems.map((it) => {
                const color = it.box ? getModernLabelColor(it.box.label) : '#64748b';
                return (
                  <button
                    key={it.key}
                    type="button"
                    onClick={() => {
                      onJumpToBox(it.frameId, it.box?.id ?? null);
                      onClose();
                    }}
                    className="group rounded-xl border border-[#e5e9f0] dark:border-slate-700 bg-[#f5f7fa] dark:bg-slate-950/60 overflow-hidden text-left hover:border-[#0072CE] transition-colors"
                  >
                    <div className="h-24 bg-[#11161f] flex items-center justify-center p-2">
                      {it.thumb && (
                        <img
                          src={it.thumb}
                          alt={it.box?.label ?? it.frameName}
                          className="max-h-full max-w-full object-contain rounded"
                        />
                      )}
                    </div>
                    <div className="p-2 space-y-0.5">
                      <div className="flex items-center gap-1.5 text-xs font-mono font-semibold text-[#0f172a] dark:text-slate-100 truncate">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: color }}
                        />
                        <span className="truncate">{it.box ? it.box.label : 'Chưa gắn nhãn'}</span>
                      </div>
                      <div className="text-[10px] font-mono text-[#556378] dark:text-slate-400 truncate">
                        {it.frameName}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-[#e5e9f0] dark:border-slate-800 flex items-center justify-between text-xs">
          <span className="font-mono tabular-nums text-[#556378] dark:text-slate-400">
            Trang {safePage + 1} / {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center gap-1 disabled:opacity-40"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Trước
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages - 1}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center gap-1 disabled:opacity-40"
            >
              Sau
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ---------- 2. Thống kê nhãn 3 Tab + Xuất CSV ---------- */
export const StatisticsModal: React.FC<{
  open: boolean;
  frames: ImageFrame[];
  onClose: () => void;
}> = ({ open, frames, onClose }) => {
  const [tab, setTab] = useState<'table' | 'bar' | 'donut'>('table');
  const stats = useMemo(() => computeDatasetStatistics(frames), [frames]);

  if (!open) return null;

  const handleExportCsv = () => {
    const header = 'Lop_Nhan,So_Luong,Ti_Le_Phan_Tram\n';
    const body = stats.rows
      .map((r) => `"${r.label}",${r.count},${r.percent.toFixed(2)}`)
      .join('\n');
    const blob = new Blob(['\uFEFF' + header + body], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'thong_ke_nhan_vietlabel.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  // Build SVG Donut arcs
  const donutRadius = 70;
  const donutCirc = 2 * Math.PI * donutRadius;
  let accOffset = 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Thống kê phân bố nhãn"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl bg-white dark:bg-slate-900 rounded-t-[24px] sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl max-h-[84vh] flex flex-col overflow-hidden"
      >
        <div className="sm:hidden flex justify-center pt-2.5 pb-1">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#e5e9f0] dark:border-slate-800">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[#0056b3]" strokeWidth={1.75} />
            <h3 className="text-sm font-semibold text-[#0f172a] dark:text-slate-100">
              Thống kê phân bố nhãn dữ liệu
            </h3>
          </div>
          <button
            type="button"
            aria-label="Đóng thống kê"
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-3 divide-x divide-[#e5e9f0] dark:divide-slate-800 border-b border-[#e5e9f0] dark:border-slate-800 bg-[#f5f7fa] dark:bg-slate-800/40">
          <div className="p-3.5">
            <div className="text-[11px] text-[#556378] dark:text-slate-400">Tổng số ảnh</div>
            <div className="text-lg font-mono font-bold tabular-nums text-[#0f172a] dark:text-white">
              {stats.totalImages}
            </div>
          </div>
          <div className="p-3.5">
            <div className="text-[11px] text-[#556378] dark:text-slate-400">Ảnh đã gắn nhãn</div>
            <div className="text-lg font-mono font-bold tabular-nums text-[#059669]">
              {stats.labeledImages} / {stats.totalImages}
            </div>
          </div>
          <div className="p-3.5">
            <div className="text-[11px] text-[#556378] dark:text-slate-400">Tổng số khung</div>
            <div className="text-lg font-mono font-bold tabular-nums text-[#0056b3] dark:text-sky-400">
              {stats.totalBoxes}
            </div>
          </div>
        </div>

        <div className="px-5 py-2.5 border-b border-[#e5e9f0] dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#f5f7fa] dark:bg-slate-800">
            {(
              [
                ['table', 'Bảng số liệu'],
                ['bar', 'Biểu đồ cột'],
                ['donut', 'Biểu đồ tròn'],
              ] as const
            ).map(([k, txt]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`px-3 py-1 rounded-md text-xs font-medium ${
                  tab === k
                    ? 'bg-white dark:bg-slate-700 text-[#0f172a] dark:text-white shadow-xs'
                    : 'text-[#556378] dark:text-slate-400'
                }`}
              >
                {txt}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={stats.rows.length === 0}
            onClick={handleExportCsv}
            className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
            Xuất CSV
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {stats.rows.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#556378] dark:text-slate-400">
              Chưa có khung nhãn nào trong bộ ảnh để thống kê.
            </div>
          ) : tab === 'table' ? (
            <div className="border border-[#e5e9f0] dark:border-slate-800 rounded-xl overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#f5f7fa] dark:bg-slate-800/70 text-[#556378] dark:text-slate-300">
                  <tr>
                    <th className="px-3.5 py-2.5 font-medium">Lớp nhãn</th>
                    <th className="px-3.5 py-2.5 font-medium text-right">Số lượng</th>
                    <th className="px-3.5 py-2.5 font-medium text-right">Tỉ lệ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5e9f0] dark:divide-slate-800">
                  {stats.rows.map((r) => (
                    <tr key={r.label}>
                      <td className="px-3.5 py-2.5 font-mono font-medium flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: r.color }}
                        />
                        {r.label}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">{r.count}</td>
                      <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-[#556378] dark:text-slate-400">
                        {r.percent.toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : tab === 'bar' ? (
            <div className="space-y-3">
              {stats.rows.map((r) => (
                <div key={r.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="font-semibold text-[#0f172a] dark:text-slate-100">{r.label}</span>
                    <span className="tabular-nums text-[#556378] dark:text-slate-400">
                      {r.count} ({r.percent.toFixed(1)}%)
                    </span>
                  </div>
                  <div className="h-3 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.max(3, r.percent)}%`,
                        backgroundColor: r.color,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row items-center justify-center gap-8 py-4">
              <svg width="190" height="190" viewBox="0 0 190 190" className="-rotate-90 shrink-0">
                <circle
                  cx="95"
                  cy="95"
                  r={donutRadius}
                  fill="none"
                  stroke="currentColor"
                  className="text-slate-100 dark:text-slate-800"
                  strokeWidth="22"
                />
                {stats.rows.map((r) => {
                  const dashLen = (r.percent / 100) * donutCirc;
                  const seg = (
                    <circle
                      key={r.label}
                      cx="95"
                      cy="95"
                      r={donutRadius}
                      fill="none"
                      stroke={r.color}
                      strokeWidth="22"
                      strokeDasharray={`${dashLen} ${donutCirc - dashLen}`}
                      strokeDashoffset={-accOffset}
                    />
                  );
                  accOffset += dashLen;
                  return seg;
                })}
              </svg>
              <div className="space-y-2 text-xs min-w-[180px]">
                {stats.rows.map((r) => (
                  <div key={r.label} className="flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2 font-mono">
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: r.color }}
                      />
                      {r.label}
                    </span>
                    <span className="font-mono tabular-nums text-[#556378] dark:text-slate-400">
                      {r.count} · {r.percent.toFixed(1)}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* ---------- 3. Xử lý nhãn hàng loạt (Đổi tên / Xóa + Hoàn tác) ---------- */
export const BatchEditModal: React.FC<{
  open: boolean;
  classes: string[];
  canUndo: boolean;
  onExecuteBatch: (opts: {
    scope: 'all' | 'current';
    action: 'rename' | 'delete';
    sourceLabel: string;
    targetLabel: string;
  }) => string;
  onUndoBatch: () => void;
  onClose: () => void;
}> = ({ open, classes, canUndo, onExecuteBatch, onUndoBatch, onClose }) => {
  const [scope, setScope] = useState<'all' | 'current'>('all');
  const [action, setAction] = useState<'rename' | 'delete'>('rename');
  const [sourceLabel, setSourceLabel] = useState(classes[0] ?? '1_tap_chat');
  const [targetLabel, setTargetLabel] = useState('Loi');
  const [resultMsg, setResultMsg] = useState<string | null>(null);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Xử lý nhãn hàng loạt"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg bg-white dark:bg-slate-900 rounded-t-[24px] sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
      >
        <div className="sm:hidden flex justify-center pt-2.5 pb-1">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#e5e9f0] dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#0056b3]" strokeWidth={1.75} />
            <h3 className="text-sm font-semibold text-[#0f172a] dark:text-slate-100">
              Xử lý nhãn hàng loạt (Hỗ trợ Hoàn tác)
            </h3>
          </div>
          <button
            type="button"
            aria-label="Đóng xử lý hàng loạt"
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div className="space-y-1.5">
            <label className="font-medium text-[#556378] dark:text-slate-400">Phạm vi áp dụng</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setScope('all')}
                className={`h-9 rounded-lg border font-medium ${
                  scope === 'all'
                    ? 'border-[#0072CE] bg-[#0072CE]/10 text-[#0056b3] dark:text-sky-300'
                    : 'border-slate-200 dark:border-slate-700'
                }`}
              >
                Toàn bộ thư mục ảnh
              </button>
              <button
                type="button"
                onClick={() => setScope('current')}
                className={`h-9 rounded-lg border font-medium ${
                  scope === 'current'
                    ? 'border-[#0072CE] bg-[#0072CE]/10 text-[#0056b3] dark:text-sky-300'
                    : 'border-slate-200 dark:border-slate-700'
                }`}
              >
                Chỉ ảnh hiện tại
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="font-medium text-[#556378] dark:text-slate-400">Thao tác</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setAction('rename')}
                className={`h-9 rounded-lg border font-medium ${
                  action === 'rename'
                    ? 'border-[#0072CE] bg-[#0072CE]/10 text-[#0056b3] dark:text-sky-300'
                    : 'border-slate-200 dark:border-slate-700'
                }`}
              >
                Đổi tên nhãn
              </button>
              <button
                type="button"
                onClick={() => setAction('delete')}
                className={`h-9 rounded-lg border font-medium ${
                  action === 'delete'
                    ? 'border-[#dc2626] bg-red-50 dark:bg-red-950/40 text-[#dc2626]'
                    : 'border-slate-200 dark:border-slate-700'
                }`}
              >
                Xóa tất cả khung lớp này
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-[#556378] dark:text-slate-400">Nhãn nguồn</span>
              <input
                list="batch-classes-list"
                value={sourceLabel}
                onChange={(e) => setSourceLabel(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
            </label>
            {action === 'rename' && (
              <label className="space-y-1">
                <span className="text-[#556378] dark:text-slate-400">Đổi thành nhãn mới</span>
                <input
                  list="batch-classes-list"
                  value={targetLabel}
                  onChange={(e) => setTargetLabel(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </label>
            )}
            <datalist id="batch-classes-list">
              {classes.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>

          {resultMsg && (
            <div className="p-3 rounded-lg bg-[#f5f7fa] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[#059669] dark:text-emerald-400 font-medium">
              {resultMsg}
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-2">
            {canUndo ? (
              <button
                type="button"
                onClick={() => {
                  onUndoBatch();
                  setResultMsg('Đã hoàn tác thao tác hàng loạt gần nhất.');
                }}
                className="min-h-[40px] px-3.5 rounded-lg border border-amber-300 dark:border-amber-700 text-[#d97706] dark:text-amber-400 font-medium flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
                Hoàn tác
              </button>
            ) : (
              <span />
            )}

            <button
              type="button"
              onClick={() => {
                const msg = onExecuteBatch({ scope, action, sourceLabel, targetLabel });
                setResultMsg(msg);
              }}
              className={`min-h-[42px] px-4 rounded-lg text-white font-semibold flex items-center gap-1.5 ${
                action === 'delete'
                  ? 'bg-[#dc2626] hover:bg-red-700'
                  : 'bg-[#0056b3] hover:bg-[#004494]'
              }`}
            >
              {action === 'delete' && <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />}
              Thực thi hàng loạt
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ---------- 4. Cắt & Lưu vật liệu đơn (Crop & Save Materials) ---------- */
export const CropMaterialsModal: React.FC<{
  open: boolean;
  frames: ImageFrame[];
  onClose: () => void;
}> = ({ open, frames, onClose }) => {
  const [padding, setPadding] = useState(6);

  const crops = useMemo(() => {
    if (!open) return [];
    const out: { id: string; label: string; filename: string; dataUrl: string }[] = [];
    for (const f of frames) {
      f.boxes.forEach((b, idx) => {
        const dataUrl = cropBoxDataUrl(f.rgba, f.width, f.height, b.rect, padding);
        if (dataUrl) {
          out.push({
            id: `${f.id}-${b.id}`,
            label: b.label,
            filename: `${b.label}_${f.name.replace(/\.[^.]+$/, '')}_${idx + 1}.png`,
            dataUrl,
          });
        }
      });
    }
    return out;
  }, [open, frames, padding]);

  if (!open) return null;

  const downloadCrop = (item: { filename: string; dataUrl: string }) => {
    const a = document.createElement('a');
    a.href = item.dataUrl;
    a.download = item.filename;
    a.click();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Cắt và lưu vật liệu đơn"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-3xl bg-white dark:bg-slate-900 rounded-t-[24px] sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl max-h-[84vh] flex flex-col overflow-hidden"
      >
        <div className="sm:hidden flex justify-center pt-2.5 pb-1">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#e5e9f0] dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Scissors className="w-4 h-4 text-[#0056b3]" strokeWidth={1.75} />
            <h3 className="text-sm font-semibold text-[#0f172a] dark:text-slate-100">
              Cắt & Lưu vật liệu đơn theo lớp ({crops.length} ảnh cắt)
            </h3>
          </div>
          <button
            type="button"
            aria-label="Đóng cắt vật liệu"
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-2.5 border-b border-[#e5e9f0] dark:border-slate-800 bg-[#f5f7fa] dark:bg-slate-800/40 flex items-center justify-between text-xs">
          <label className="flex items-center gap-2">
            <span className="text-[#556378] dark:text-slate-400">Lề mở rộng khi cắt (px):</span>
            <input
              type="number"
              min={0}
              max={30}
              value={padding}
              onChange={(e) => setPadding(Math.max(0, Number(e.target.value) || 0))}
              className="w-16 h-7 px-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
            />
          </label>
          <span className="text-[#556378] dark:text-slate-400">
            Nhấp từng mẫu để tải PNG rời theo tên lớp
          </span>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {crops.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#556378] dark:text-slate-400">
              Chưa có khung nhãn nào để cắt ảnh vật liệu đơn.
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {crops.map((c) => (
                <div
                  key={c.id}
                  className="rounded-xl border border-[#e5e9f0] dark:border-slate-700 bg-[#f5f7fa] dark:bg-slate-950/60 overflow-hidden flex flex-col"
                >
                  <div className="h-20 bg-[#11161f] flex items-center justify-center p-2">
                    <img
                      src={c.dataUrl}
                      alt={c.filename}
                      className="max-h-full max-w-full object-contain rounded"
                    />
                  </div>
                  <div className="p-2 flex items-center justify-between gap-1">
                    <span className="text-[11px] font-mono truncate">{c.label}</span>
                    <button
                      type="button"
                      onClick={() => downloadCrop(c)}
                      aria-label={`Tải ${c.filename}`}
                      className="w-7 h-7 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-[#0056b3] dark:text-sky-400 hover:bg-slate-50"
                    >
                      <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
