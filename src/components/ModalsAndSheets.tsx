import React, { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  FlaskConical,
  Keyboard,
  Layers,
  Play,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AnomalyModelStats,
  BackgroundRoiModel,
  ExportFormat,
  GoodSample,
  ImageFrame,
} from '../vision/types';
import { formatAnnotationOutput } from '../vision/exportFormats';
import { learnBackgroundModel, serializeBackgroundRoiIni } from '../vision/backgroundModel';
import { segmentImage } from '../vision/segmentation';
import { runAnomalyDetection } from '../vision/anomalyDetector';
import { generateSyntheticX600Frame } from '../vision/x600Generator';

/* ---------- 1. Xem mẫu tốt đã học ---------- */
export const GoodSamplesSheet: React.FC<{
  open: boolean;
  samples: GoodSample[];
  stats: AnomalyModelStats | null;
  onRemoveSample: (id: string) => void;
  onClearAll: () => void;
  onClose: () => void;
}> = ({ open, samples, stats, onRemoveSample, onClearAll, onClose }) => {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Xem mẫu tốt đã học"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl bg-white dark:bg-slate-900 rounded-t-[24px] sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl max-h-[82vh] flex flex-col overflow-hidden"
      >
        <div className="sm:hidden flex justify-center pt-2.5 pb-1">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#e5e9f0] dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#059669]" strokeWidth={1.75} />
            <h3 className="text-sm font-semibold text-[#0f172a] dark:text-slate-100">
              Mẫu Tốt đã học ({samples.length} mẫu)
            </h3>
          </div>
          <button
            type="button"
            aria-label="Đóng cửa sổ mẫu tốt"
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-3 bg-[#f5f7fa] dark:bg-slate-800/60 border-b border-[#e5e9f0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-[#556378] dark:text-slate-300 tabular-nums">
          <span>
            Lưu cục bộ: <code className="font-mono">mau-tot-v31</code> · Ngưỡng LOO tự động:{' '}
            <strong className="text-[#0f172a] dark:text-white">
              {stats ? `${stats.autoThreshold.toFixed(2)}σ` : 'cần ≥ 2 mẫu'}
            </strong>
          </span>
          {samples.length > 0 && (
            <button
              type="button"
              onClick={onClearAll}
              className="text-[#dc2626] hover:underline font-medium"
            >
              Xóa tất cả
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {samples.length === 0 ? (
            <p className="text-xs text-[#556378] dark:text-slate-400 text-center py-8">
              Chưa học mẫu tốt nào. Mở Phát hiện mẫu khác thường (Ctrl+K) → Chọn mẫu Tốt trên ảnh (tối thiểu 10 mẫu).
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {samples.map((s) => (
                <div
                  key={s.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 p-2 bg-[#f5f7fa] dark:bg-slate-950/60 space-y-1.5"
                >
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="font-semibold text-[#059669]">#{s.index}</span>
                    <button
                      type="button"
                      aria-label={`Xóa mẫu tốt #${s.index}`}
                      onClick={() => onRemoveSample(s.id)}
                      className="text-slate-400 hover:text-[#dc2626]"
                    >
                      <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                    </button>
                  </div>
                  {s.thumbnailDataUrl && (
                    <img
                      src={s.thumbnailDataUrl}
                      alt={`Mẫu tốt ${s.index}`}
                      className="w-full h-14 object-contain rounded bg-slate-900"
                    />
                  )}
                  <div className="text-[10px] font-mono tabular-nums text-[#556378] dark:text-slate-400">
                    DT: {Math.round(s.features.area)}px · Tỉ lệ: {s.features.aspectRatio.toFixed(2)}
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

/* ---------- 2. Xuất nhãn & simulation.ini ---------- */
export const ExportSheet: React.FC<{
  open: boolean;
  frame: ImageFrame | null;
  exportFormat: ExportFormat;
  classes: string[];
  bgModel: BackgroundRoiModel | null;
  onChangeFormat: (fmt: ExportFormat) => void;
  onMarkSaved: () => void;
  onClose: () => void;
}> = ({ open, frame, exportFormat, classes, bgModel, onChangeFormat, onMarkSaved, onClose }) => {
  const [tab, setTab] = useState<'labels' | 'ini'>('labels');
  const [copied, setCopied] = useState(false);

  if (!open || !frame) return null;

  const formatted = formatAnnotationOutput(frame, exportFormat, classes);
  const iniText = bgModel
    ? serializeBackgroundRoiIni(bgModel)
    : '[BackgroundRoi]\nEnabled=0\n; Chưa vẽ Khung Nền trên ảnh.';

  const activeContent = tab === 'labels' ? formatted.content : iniText;
  const activeFilename =
    tab === 'labels'
      ? `${frame.name.replace(/\.[^.]+$/, '')}${formatted.extension}`
      : 'simulation.ini';

  const handleCopy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(activeContent);
      } else {
        throw new Error('clipboard unavailable');
      }
    } catch {
      const ta = document.createElement('textarea');
      ta.value = activeContent;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    const blob = new Blob([activeContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFilename;
    a.click();
    URL.revokeObjectURL(url);
    if (tab === 'labels') onMarkSaved();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Lưu và xuất nhãn"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl bg-white dark:bg-slate-900 rounded-t-[24px] sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl max-h-[84vh] flex flex-col overflow-hidden"
      >
        <div className="sm:hidden flex justify-center pt-2.5 pb-1">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#e5e9f0] dark:border-slate-800">
          <h3 className="text-sm font-semibold text-[#0f172a] dark:text-slate-100">
            Xuất tệp nhãn & Cấu hình Khung Nền
          </h3>
          <button
            type="button"
            aria-label="Đóng hộp thoại xuất nhãn"
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-3 border-b border-[#e5e9f0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#f5f7fa] dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setTab('labels')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium ${
                tab === 'labels'
                  ? 'bg-white dark:bg-slate-700 text-[#0f172a] dark:text-white shadow-xs'
                  : 'text-[#556378] dark:text-slate-400'
              }`}
            >
              Nhãn ({frame.boxes.length} khung)
            </button>
            <button
              type="button"
              onClick={() => setTab('ini')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium ${
                tab === 'ini'
                  ? 'bg-white dark:bg-slate-700 text-[#0f172a] dark:text-white shadow-xs'
                  : 'text-[#556378] dark:text-slate-400'
              }`}
            >
              simulation.ini
            </button>
          </div>

          {tab === 'labels' && (
            <div className="flex items-center gap-1">
              {(['PascalVOC', 'YOLO', 'YOLO-OBB', 'CreateML'] as ExportFormat[]).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => onChangeFormat(fmt)}
                  className={`px-2.5 py-1 rounded text-xs font-mono transition-colors ${
                    exportFormat === fmt
                      ? 'bg-[#0072CE] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                  }`}
                >
                  {fmt}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-5 bg-[#f5f7fa] dark:bg-slate-950">
          <pre className="text-xs font-mono text-[#0f172a] dark:text-slate-200 whitespace-pre-wrap break-all leading-relaxed">
            {activeContent || '(Chưa có khung nhãn nào trên ảnh hiện tại)'}
          </pre>
        </div>

        <div className="px-5 py-3.5 border-t border-[#e5e9f0] dark:border-slate-800 flex items-center justify-between gap-2">
          <span className="text-xs font-mono text-[#556378] dark:text-slate-400 truncate">
            {activeFilename}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopy}
              className="min-h-[40px] px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-[#0f172a] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5"
            >
              <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
              {copied ? 'Đã sao chép' : 'Sao chép'}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="min-h-[40px] px-4 rounded-lg bg-[#0056b3] hover:bg-[#004494] text-white text-xs font-semibold flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
              Tải tệp xuống
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ---------- 3. Bảng phím tắt & thao tác chuột ---------- */
export const ShortcutsSheet: React.FC<{ open: boolean; onClose: () => void }> = ({
  open,
  onClose,
}) => {
  if (!open) return null;
  const rows: [string, string][] = [
    ['Ctrl + S / Ctrl + Shift + S', 'Lưu nhãn ảnh đang xem / Lưu mọi ảnh đã có nhãn'],
    ['Ctrl + R', 'Đổi thư mục lưu nhãn (bản .exe, sau khi mở thư mục đĩa)'],
    ['F5', 'Tải lại giao diện (bản .exe)'],
    ['Ctrl + K', 'Mở / đóng khung thiết lập Phát hiện mẫu khác thường'],
    ['Ctrl + J', 'Hỏi AI đám mây về khung đang chọn hoặc cả ảnh'],
    ['Ctrl + Shift + J', 'AI duyệt lại toàn bộ các khung trên ảnh'],
    ['V / W / E / Q / P', 'Chọn khung / Vẽ chữ nhật / Vẽ OBB / Nhấp tạo khung / Chấm điểm XY'],
    ['R / Shift + R', 'Đánh dấu tự động mọi hạt trên ảnh này / trên toàn bộ ảnh (chưa có Khung Nền thì tự học nền từ 24 ảnh)'],
    ['S', 'Tách khung ôm nhiều hạt thành từng khung riêng trên ảnh này'],
    ['G', 'Xóa nhanh: nhấp vào khung hoặc kéo vùng để xóa (Esc để thoát)'],
    ['Shift + G / Shift + Delete', 'Xóa khung trống trên ảnh này / Xóa mọi khung trên ảnh này'],
    ['Ctrl + Z / Ctrl + Y', 'Hoàn tác / Làm lại mọi thao tác sửa khung (kể cả thao tác hàng loạt)'],
    ['Z / X / C / B', 'Xoay khung đang chọn (+1° / +10° / −1° / −10°)'],
    ['Ctrl + D / Ctrl + H', 'Nhân bản khung đang chọn / Ẩn hoặc hiện toàn bộ khung'],
    ['Lăn chuột', 'Phóng to / thu nhỏ giữ nguyên điểm dưới con trỏ (2%–3200%)'],
    ['Kéo chuột phải hoặc giữa', 'Kéo ảnh ở mọi chế độ (kể cả đang vẽ khung)'],
    ['Shift + lăn / Ctrl + lăn', 'Kéo ảnh ngang / Kéo ảnh dọc'],
    ['Nhấp đúp vùng trống / chuột phải', 'Thu phóng vừa khung cửa sổ (Ctrl+0)'],
    ['+ / − / Ctrl+1', 'Phóng to / Thu nhỏ giữ tâm / Tỉ lệ gốc 1:1'],
    ['F9', 'Ẩn / hiện toàn bộ thanh thông tin 3 cột phía dưới'],
    ['A / D hoặc ← / →', 'Chuyển ảnh trước / kế tiếp (theo danh sách đang lọc)'],
    ['Delete / Backspace', 'Xóa khung nhãn đang chọn'],
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Phím tắt và thao tác chuột"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-xl bg-white dark:bg-slate-900 rounded-t-[24px] sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl max-h-[82vh] flex flex-col overflow-hidden"
      >
        <div className="sm:hidden flex justify-center pt-2.5 pb-1">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#e5e9f0] dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-[#0056b3]" strokeWidth={1.75} />
            <h3 className="text-sm font-semibold text-[#0f172a] dark:text-slate-100">
              Phím tắt & Thao tác chuột — HPLabel 3.3
            </h3>
          </div>
          <button
            type="button"
            aria-label="Đóng bảng phím tắt"
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto divide-y divide-[#e5e9f0] dark:divide-slate-800 px-5">
          {rows.map(([key, desc]) => (
            <div key={key} className="py-2.5 flex items-center justify-between gap-4 text-xs">
              <span className="font-mono font-semibold text-[#0f172a] dark:text-slate-100 shrink-0">
                {key}
              </span>
              <span className="text-[#556378] dark:text-slate-400 text-right">{desc}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

/* ---------- 4. Kiểm thử nhanh chuẩn X600 (Live QA Benchmark) ---------- */
interface BenchmarkRow {
  metric: string;
  legacy: string;
  v33: string;
  passed: boolean;
}

export const BenchmarkQaSheet: React.FC<{ open: boolean; onClose: () => void }> = ({
  open,
  onClose,
}) => {
  const [rows, setRows] = useState<BenchmarkRow[] | null>(null);
  const [elapsedMs, setElapsedMs] = useState<number>(0);

  if (!open) return null;

  const runLiveBenchmark = () => {
    const t0 = performance.now();
    const f1 = generateSyntheticX600Frame('frame1');
    const f2 = generateSyntheticX600Frame('frame2');
    const goodBatch = generateSyntheticX600Frame('goodBatch');

    const bgModel = learnBackgroundModel(
      f1.rgba,
      f1.width,
      f1.height,
      { x: 24, y: 40, w: 160, h: 280 },
      14,
      f1.id,
    );

    const segOld = segmentImage(f1.rgba, f1.width, f1.height, null, { ignoreEdge: true });
    const segF1 = segmentImage(f1.rgba, f1.width, f1.height, bgModel, { ignoreEdge: true });
    const segF2 = segmentImage(f2.rgba, f2.width, f2.height, bgModel, { ignoreEdge: true });
    const segGood = segmentImage(goodBatch.rgba, goodBatch.width, goodBatch.height, bgModel, {
      ignoreEdge: true,
    });

    const goodSamples: GoodSample[] = segGood.candidates.slice(0, 20).map((c, idx) => ({
      id: `bench-g-${idx}`,
      index: idx + 1,
      imageId: goodBatch.id,
      rect: c.rect,
      centroid: c.centroid,
      features: c.features,
    }));

    const det1 = runAnomalyDetection({
      imageId: f1.id,
      rgba: f1.rgba,
      width: f1.width,
      height: f1.height,
      bgModel,
      goodSamples,
      existingBoxes: [],
      defectLabel: '1_tap_chat',
      useObb: true,
      ignoreEdge: true,
      thresholdMode: 'auto',
      manualSigma: 4.5,
    });
    const det2 = runAnomalyDetection({
      imageId: f2.id,
      rgba: f2.rgba,
      width: f2.width,
      height: f2.height,
      bgModel,
      goodSamples,
      existingBoxes: [],
      defectLabel: '1_tap_chat',
      useObb: true,
      ignoreEdge: true,
      thresholdMode: 'auto',
      manualSigma: 4.5,
    });

    const countStats = (frame: typeof f1, boxes: typeof det1.newBoxes) => {
      const defects = frame.groundTruth.filter((g) =>
        ['black_spot', 'broken', 'stone', 'discolored'].includes(g.kind),
      );
      const goods = frame.groundTruth.filter((g) => g.kind === 'good' || g.kind === 'touching');
      const caught = defects.filter((d) =>
        boxes.some((b) => Math.hypot(b.rect.x + b.rect.w / 2 - d.cx, b.rect.y + b.rect.h / 2 - d.cy) < 30),
      ).length;
      const fp = goods.filter((g) =>
        boxes.some((b) => Math.hypot(b.rect.x + b.rect.w / 2 - g.cx, b.rect.y + b.rect.h / 2 - g.cy) < 22),
      ).length;
      return { caught, totalDefects: defects.length, fp, totalGoods: goods.length };
    };

    const s1 = countStats(f1, det1.newBoxes);
    const s2 = countStats(f2, det2.newBoxes);

    setElapsedMs(Math.round(performance.now() - t0));
    setRows([
      {
        metric: 'Nền băng tải bị coi là tiền cảnh (ảnh 1 / ảnh 2)',
        legacy: `${segOld.beltForegroundPercent.toFixed(2)}%`,
        v33: `${segF1.beltForegroundPercent.toFixed(2)}% / ${segF2.beltForegroundPercent.toFixed(2)}%`,
        passed: segF1.beltForegroundPercent < 0.1 && segF2.beltForegroundPercent < 0.1,
      },
      {
        metric: 'Tách đúng vật (gồm tách 2 hạt dính nhau)',
        legacy: `${segOld.candidates.length}/29`,
        v33: `${segF1.candidates.length}/29 · ${segF2.candidates.length}/29`,
        passed: segF1.candidates.length === 29 && segF2.candidates.length === 29,
      },
      {
        metric: 'Bắt vật lỗi (2 đốm đen, 2 vỡ, 1 đá, 1 đổi màu)',
        legacy: '—',
        v33: `${s1.caught}/${s1.totalDefects} · ${s2.caught}/${s2.totalDefects}`,
        passed: s1.caught === s1.totalDefects && s2.caught === s2.totalDefects,
      },
      {
        metric: 'Hạt tốt bị báo nhầm (20 mẫu Tốt, ảnh 1 / ảnh 2)',
        legacy: '—',
        v33: `${s1.fp}/${s1.totalGoods} · ${s2.fp}/${s2.totalGoods}`,
        passed: s1.fp === 0 && s2.fp === 0,
      },
      {
        metric: 'Bỏ qua dải viền máy & hạt chạm viền phải',
        legacy: 'Có',
        v33: `Đã bỏ ${det1.rejectedEdgeCount} vùng mép`,
        passed: det1.rejectedEdgeCount >= 1,
      },
    ]);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Kiểm thử chuẩn X600"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl bg-white dark:bg-slate-900 rounded-t-[24px] sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl max-h-[84vh] flex flex-col overflow-hidden"
      >
        <div className="sm:hidden flex justify-center pt-2.5 pb-1">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#e5e9f0] dark:border-slate-800">
          <div className="flex items-center gap-2">
            <FlaskConical className="w-4 h-4 text-[#0056b3]" strokeWidth={1.75} />
            <h3 className="text-sm font-semibold text-[#0f172a] dark:text-slate-100">
              Kiểm thử tự động thuật toán HPLabel 3.3 trên ảnh X600
            </h3>
          </div>
          <button
            type="button"
            aria-label="Đóng bảng kiểm thử"
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[#556378] dark:text-slate-400 max-w-md leading-relaxed">
              Chạy trực tiếp bộ lõi 6 kênh Khung Nền + tách hạt dính nhau + hiệu chuẩn LOO với 20 mẫu Tốt trên ảnh X600_ca1_001 và ảnh chưa thấy X600_ca1_002.
            </p>
            <button
              type="button"
              onClick={runLiveBenchmark}
              className="min-h-[42px] px-4 rounded-lg bg-[#0056b3] hover:bg-[#004494] text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
            >
              <Play className="w-3.5 h-3.5" strokeWidth={1.75} />
              Chạy kiểm thử trực tiếp
            </button>
          </div>

          {rows && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-[#059669] font-medium tabular-nums">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" strokeWidth={2} />
                  Hoàn tất kiểm thử 3 khung hình 2048×416
                </span>
                <span className="font-mono">{elapsedMs} ms</span>
              </div>

              <div className="border border-[#e5e9f0] dark:border-slate-800 rounded-xl overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#f5f7fa] dark:bg-slate-800/80 text-[#556378] dark:text-slate-300">
                    <tr>
                      <th className="px-3 py-2.5 font-medium">Chỉ tiêu kiểm thử</th>
                      <th className="px-3 py-2.5 font-medium text-right">Viền 3 px cũ</th>
                      <th className="px-3 py-2.5 font-medium text-right">Khung Nền 3.3</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e5e9f0] dark:divide-slate-800">
                    {rows.map((r) => (
                      <tr key={r.metric}>
                        <td className="px-3 py-2.5 text-[#0f172a] dark:text-slate-200">{r.metric}</td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#556378] dark:text-slate-400">
                          {r.legacy}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono font-semibold tabular-nums ${
                            r.passed ? 'text-[#059669] dark:text-emerald-400' : 'text-[#dc2626]'
                          }`}
                        >
                          {r.v33}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
