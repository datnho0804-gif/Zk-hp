import React from 'react';
import {
  CheckCircle2,
  Circle,
  Crosshair,
  Eye,
  FolderSearch,
  Layers,
  Play,
  SlidersHorizontal,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AnomalyModelStats,
  BackgroundRoiModel,
  DetectionResult,
  GoodSample,
  ToolMode,
} from '../vision/types';

export interface AnomalySetupPanelProps {
  open: boolean;
  toolMode: ToolMode;
  bgModel: BackgroundRoiModel | null;
  bgMargin: number;
  showMaskPreview: boolean;
  goodSamples: GoodSample[];
  modelStats: AnomalyModelStats | null;
  defectLabel: string;
  classes: string[];
  useObb: boolean;
  ignoreEdge: boolean;
  thresholdMode: 'auto' | 'manual';
  manualSigma: number;
  lastResult: DetectionResult | null;
  batchProgress: { running: boolean; current: number; total: number; fileName: string } | null;
  onClose: () => void;
  onStartDrawBgRoi: () => void;
  onAutoLearnBg: () => void;
  onClearBgRoi: () => void;
  onChangeBgMargin: (margin: number) => void;
  onToggleMaskPreview: () => void;
  onStartPickGoodSample: () => void;
  onLearnAllGoodOnCurrent: () => void;
  onAutoLearnGood: () => void;
  onOpenGradePicker: () => void;
  onOpenGoodSamplesModal: () => void;
  onClearGoodSamples: () => void;
  onChangeDefectLabel: (label: string) => void;
  onToggleUseObb: (v: boolean) => void;
  onToggleIgnoreEdge: (v: boolean) => void;
  onChangeThresholdMode: (mode: 'auto' | 'manual') => void;
  onChangeManualSigma: (sigma: number) => void;
  onDetectCurrent: () => void;
  onDetectBatch: () => void;
  onStopBatch: () => void;
}

export const AnomalySetupPanel: React.FC<AnomalySetupPanelProps> = ({
  open,
  toolMode,
  bgModel,
  bgMargin,
  showMaskPreview,
  goodSamples,
  modelStats,
  defectLabel,
  classes,
  useObb,
  ignoreEdge,
  thresholdMode,
  manualSigma,
  lastResult,
  batchProgress,
  onClose,
  onStartDrawBgRoi,
  onAutoLearnBg,
  onClearBgRoi,
  onChangeBgMargin,
  onToggleMaskPreview,
  onStartPickGoodSample,
  onLearnAllGoodOnCurrent,
  onAutoLearnGood,
  onOpenGradePicker,
  onOpenGoodSamplesModal,
  onClearGoodSamples,
  onChangeDefectLabel,
  onToggleUseObb,
  onToggleIgnoreEdge,
  onChangeThresholdMode,
  onChangeManualSigma,
  onDetectCurrent,
  onDetectBatch,
  onStopBatch,
}) => {
  if (!open) return null;

  const step1Done = Boolean(bgModel && bgModel.roi.w >= 8 && bgModel.roi.h >= 8);
  const step2Done = goodSamples.length >= 10;
  // Khung Nền không bắt buộc vẽ tay: khi chạy mà chưa có, app tự học nền từ các ảnh đang mở.
  const canRun = step2Done && !batchProgress?.running;

  return (
    <aside
      aria-label="Khung thiết lập Phát hiện mẫu khác thường"
      className="absolute inset-x-0 bottom-0 max-h-[72%] rounded-t-[20px] sm:static sm:inset-auto sm:max-h-full sm:rounded-none w-full sm:w-[348px] shrink-0 bg-white dark:bg-slate-900 border-t sm:border-t-0 sm:border-l border-[#e5e9f0] dark:border-slate-800 flex flex-col overflow-hidden shadow-xl sm:shadow-lg z-20"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-[#e5e9f0] dark:border-slate-800">
        <div>
          <h2 className="text-sm font-semibold text-[#0f172a] dark:text-slate-100">
            Phát hiện mẫu khác thường
          </h2>
          <p className="text-xs text-[#556378] dark:text-slate-400">
            Cửa sổ nổi · không khóa ảnh chính
          </p>
        </div>
        <button
          type="button"
          aria-label="Đóng khung thiết lập mẫu lạ"
          onClick={onClose}
          className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          <X className="w-4 h-4" strokeWidth={1.75} />
        </button>
      </div>

      {/* Scrollable Steps */}
      <div className="flex-1 overflow-y-auto divide-y divide-[#e5e9f0] dark:divide-slate-800">
        {/* STEP 1 · KHUNG NỀN */}
        <section className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {step1Done ? (
                <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0" strokeWidth={2} />
              ) : (
                <Circle className="w-4 h-4 text-slate-400 shrink-0" strokeWidth={1.75} />
              )}
              <h3 className="text-xs font-semibold text-[#0f172a] dark:text-slate-100">
                Bước 1 · Khung Nền (6 kênh X600)
              </h3>
            </div>
            <span
              className={`text-xs font-medium tabular-nums ${
                step1Done
                  ? 'text-[#059669] dark:text-emerald-400'
                  : 'text-[#d97706] dark:text-amber-400'
              }`}
            >
              {step1Done && bgModel
                ? bgModel.ignoreXRanges
                  ? `Tự học (${bgModel.autoLearnedFrames ?? 0} ảnh)`
                  : `Đạt (${bgModel.roi.w}×${bgModel.roi.h})`
                : 'Chưa vẽ'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onStartDrawBgRoi}
              className={`flex-1 min-h-[40px] px-3 py-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors active:scale-[0.98] ${
                toolMode === 'drawBgRoi'
                  ? 'bg-[#0072CE] text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <Square className="w-3.5 h-3.5" strokeWidth={1.75} />
              {toolMode === 'drawBgRoi' ? 'Đang vẽ Khung Nền...' : 'Vẽ khung Nền trên ảnh'}
            </button>
            <button
              type="button"
              onClick={onAutoLearnBg}
              title="Học nền băng tải từ tối đa 24 ảnh đang mở, tự bỏ qua thành băng tải"
              className="min-h-[40px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium transition-colors whitespace-nowrap"
            >
              Tự học
            </button>
            {bgModel && (
              <button
                type="button"
                onClick={onClearBgRoi}
                title="Bỏ khung Nền (về tách nền viền 3 px cũ)"
                aria-label="Bỏ khung Nền"
                className="min-h-[40px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs transition-colors"
              >
                Bỏ
              </button>
            )}
          </div>

          {/* Safety Margin Slider & Mask Preview */}
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between text-xs">
              <label
                htmlFor="bg-margin-slider"
                className="text-[#556378] dark:text-slate-400 flex items-center gap-1.5"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" strokeWidth={1.75} />
                Biên an toàn
              </label>
              <span className="font-mono font-medium tabular-nums text-[#0f172a] dark:text-slate-200">
                ±{bgMargin}
              </span>
            </div>
            <input
              id="bg-margin-slider"
              type="range"
              min={4}
              max={50}
              value={bgMargin}
              onChange={(e) => onChangeBgMargin(Number(e.target.value))}
              className="w-full accent-[#0056b3] h-1.5 bg-slate-200 dark:bg-slate-700 rounded-lg cursor-pointer"
            />
          </div>

          {bgModel && (
            <div className="grid grid-cols-3 gap-1.5 text-[11px] font-mono tabular-nums text-[#556378] dark:text-slate-400 bg-[#f5f7fa] dark:bg-slate-800/70 p-2 rounded-lg">
              <span>R: {bgModel.channels.r.min}..{bgModel.channels.r.max}</span>
              <span>G: {bgModel.channels.g.min}..{bgModel.channels.g.max}</span>
              <span>B: {bgModel.channels.b.min}..{bgModel.channels.b.max}</span>
              <span>B−R: {bgModel.channels.br.min}..{bgModel.channels.br.max}</span>
              <span>B−G: {bgModel.channels.bg.min}..{bgModel.channels.bg.max}</span>
              <span>G−R: {bgModel.channels.gr.min}..{bgModel.channels.gr.max}</span>
            </div>
          )}

          <button
            type="button"
            onClick={onToggleMaskPreview}
            className={`w-full min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium border flex items-center justify-center gap-1.5 transition-colors ${
              showMaskPreview
                ? 'border-[#0072CE] bg-[#0072CE]/10 text-[#0056b3] dark:text-sky-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <Eye className="w-3.5 h-3.5" strokeWidth={1.75} />
            {showMaskPreview ? 'Đang bật: Xem trước mặt nạ tách nền' : 'Xem trước mặt nạ tách nền'}
          </button>
        </section>

        {/* STEP 2 · MẪU TỐT */}
        <section className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {step2Done ? (
                <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0" strokeWidth={2} />
              ) : (
                <Circle className="w-4 h-4 text-slate-400 shrink-0" strokeWidth={1.75} />
              )}
              <h3 className="text-xs font-semibold text-[#0f172a] dark:text-slate-100">
                Bước 2 · Mẫu Tốt (chỉ để học)
              </h3>
            </div>
            <span
              data-testid="good-sample-count"
              className={`text-xs font-medium tabular-nums ${
                step2Done
                  ? 'text-[#059669] dark:text-emerald-400'
                  : 'text-[#d97706] dark:text-amber-400'
              }`}
            >
              {goodSamples.length} / 10 mẫu {goodSamples.length >= 20 ? '(tối ưu)' : ''}
            </span>
          </div>

          <p className="text-[11px] leading-relaxed text-[#556378] dark:text-slate-400">
            Khuyến nghị 10–20 mẫu đa dạng (dài/ngắn, nghiêng/thẳng). Viền xanh nét đứt #1…#N là lớp phủ tạm, không ghi ra XML/YOLO.
          </p>

          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={onAutoLearnGood}
              disabled={Boolean(batchProgress?.running)}
              className="w-full min-h-[40px] px-3 py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors active:scale-[0.98] bg-[#0056b3] hover:bg-[#004494] text-white disabled:opacity-45"
            >
              <Layers className="w-3.5 h-3.5" strokeWidth={1.75} />
              Học mẫu Tốt từ các ảnh đã gán nhãn
            </button>
            <p className="text-[11px] leading-relaxed text-[#556378] dark:text-slate-400">
              Hạt nào không nằm trong khung lỗi đã gán được coi là hạt Tốt. Nên dùng các ảnh đã soát nhãn đủ.
            </p>
            <button
              type="button"
              onClick={onOpenGradePicker}
              disabled={Boolean(batchProgress?.running)}
              className="w-full min-h-[40px] px-3 py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors active:scale-[0.98] border border-[#0056b3] text-[#0056b3] dark:text-sky-400 dark:border-sky-400 hover:bg-blue-50 dark:hover:bg-slate-800 disabled:opacity-45"
            >
              <FolderSearch className="w-3.5 h-3.5" strokeWidth={1.75} />
              Chọn mẫu tốt theo loại hạt (có ảnh mẫu)
            </button>
            <button
              type="button"
              onClick={onStartPickGoodSample}
              className={`w-full min-h-[40px] px-3 py-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors active:scale-[0.98] ${
                toolMode === 'pickGoodSample'
                  ? 'bg-[#059669] text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <Crosshair className="w-3.5 h-3.5" strokeWidth={1.75} />
              {toolMode === 'pickGoodSample'
                ? 'Đang chọn mẫu Tốt trên ảnh...'
                : 'Chọn mẫu Tốt trên ảnh'}
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onLearnAllGoodOnCurrent}
                className="min-h-[36px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                Học cả ảnh hiện tại
              </button>
              <button
                type="button"
                onClick={onOpenGoodSamplesModal}
                className="min-h-[36px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center gap-1 transition-colors"
              >
                <Layers className="w-3.5 h-3.5" strokeWidth={1.75} />
                Xem mẫu ({goodSamples.length})
              </button>
            </div>

            {goodSamples.length > 0 && (
              <button
                type="button"
                onClick={onClearGoodSamples}
                className="self-start text-[11px] text-[#dc2626] hover:underline flex items-center gap-1"
              >
                <Trash2 className="w-3 h-3" strokeWidth={1.75} />
                Xóa bộ mẫu tốt đã học
              </button>
            )}
          </div>
        </section>

        {/* STEP 3 · CHẠY */}
        <section className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-[#0f172a] dark:text-slate-100">
              Bước 3 · Chạy phát hiện lỗi
            </h3>
            <span className="text-[11px] text-[#556378] dark:text-slate-400">
              Mẫu tốt không đóng khung
            </span>
          </div>

          <div className="space-y-2.5">
            <div>
              <label
                htmlFor="defect-label-input"
                className="block text-[11px] font-medium text-[#556378] dark:text-slate-400 mb-1"
              >
                Nhãn mẫu lỗi (gõ mới được)
              </label>
              <input
                id="defect-label-input"
                list="hplabel-classes-datalist"
                value={defectLabel}
                onChange={(e) => onChangeDefectLabel(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono text-[#0f172a] dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0072CE]/30"
                placeholder="phế"
              />
              <datalist id="hplabel-classes-datalist">
                {classes.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>

            <div className="flex flex-col gap-2 text-xs text-[#0f172a] dark:text-slate-200">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useObb}
                  onChange={(e) => onToggleUseObb(e.target.checked)}
                  className="rounded border-slate-300 accent-[#0056b3]"
                />
                Đóng khung xoay OBB (YOLO-OBB)
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={ignoreEdge}
                  onChange={(e) => onToggleIgnoreEdge(e.target.checked)}
                  className="rounded border-slate-300 accent-[#0056b3]"
                />
                Bỏ qua vật chạm mép trái/phải khi dùng Khung Nền vẽ tay (mép trên/dưới và nền tự học luôn đánh dấu)
              </label>
            </div>

            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#556378] dark:text-slate-400">Ngưỡng bất thường</span>
                <div className="flex items-center gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => onChangeThresholdMode('auto')}
                    className={`px-2 py-0.5 text-[11px] rounded font-medium transition-colors ${
                      thresholdMode === 'auto'
                        ? 'bg-white dark:bg-slate-700 text-[#0f172a] dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Tự động (LOO)
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeThresholdMode('manual')}
                    className={`px-2 py-0.5 text-[11px] rounded font-medium transition-colors ${
                      thresholdMode === 'manual'
                        ? 'bg-white dark:bg-slate-700 text-[#0f172a] dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Tự đặt σ
                  </button>
                </div>
              </div>

              {thresholdMode === 'auto' ? (
                <p className="text-[11px] font-mono tabular-nums text-[#556378] dark:text-slate-400">
                  Ngưỡng LOO hiệu chuẩn:{' '}
                  <strong className="text-[#0f172a] dark:text-slate-200">
                    {modelStats ? `${modelStats.autoThreshold.toFixed(2)}σ` : 'cần ≥ 2 mẫu'}
                  </strong>
                </p>
              ) : (
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    min={2.5}
                    max={9.0}
                    step={0.1}
                    value={manualSigma}
                    onChange={(e) => onChangeManualSigma(Number(e.target.value))}
                    className="flex-1 accent-[#0056b3] h-1.5"
                  />
                  <span className="text-xs font-mono tabular-nums w-11 text-right">
                    {manualSigma.toFixed(1)}σ
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Primary Run CTA & Batch Button */}
          <div className="space-y-2 pt-1">
            <button
              type="button"
              disabled={!canRun}
              onClick={onDetectCurrent}
              className="w-full min-h-[44px] px-4 py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-colors active:scale-[0.98] bg-[#0056b3] hover:bg-[#004494] text-white disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Play className="w-4 h-4" strokeWidth={1.75} />
              Phát hiện ảnh hiện tại
            </button>

            <button
              type="button"
              disabled={!canRun}
              onClick={onDetectBatch}
              className="w-full min-h-[40px] px-4 py-2 rounded-lg text-xs font-medium flex items-center justify-center gap-2 border border-slate-200 dark:border-slate-700 text-[#0f172a] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
            >
              <FolderSearch className="w-4 h-4" strokeWidth={1.75} />
              Phát hiện cả thư mục...
            </button>

            {!canRun && !batchProgress?.running && (
              <p className="text-[11px] text-[#d97706] dark:text-amber-400">
                Cần ít nhất 10 mẫu Tốt ở Bước 2 để mở khóa. Khung Nền chưa có thì app tự học khi chạy.
              </p>
            )}
          </div>

          {/* Batch Progress Bar */}
          {batchProgress?.running && (
            <div className="p-3 rounded-lg bg-[#f5f7fa] dark:bg-slate-800 space-y-2 border border-slate-200 dark:border-slate-700">
              <div className="flex items-center justify-between text-xs">
                <span className="truncate font-medium">{batchProgress.fileName}</span>
                <span className="font-mono tabular-nums">
                  {batchProgress.current}/{batchProgress.total}
                </span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                <div
                  className="h-full bg-[#0072CE] transition-all"
                  style={{
                    width: `${Math.round((batchProgress.current / Math.max(1, batchProgress.total)) * 100)}%`,
                  }}
                />
              </div>
              <button
                type="button"
                onClick={onStopBatch}
                className="text-xs font-medium text-[#dc2626] hover:underline"
              >
                Dừng chạy hàng loạt
              </button>
            </div>
          )}

          {/* Last Detection Summary */}
          {lastResult && (
            <div
              data-testid="last-detection-summary"
              className="p-3 rounded-lg bg-[#f5f7fa] dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 space-y-1.5 text-xs"
            >
              <div className="flex items-center justify-between font-medium text-[#0f172a] dark:text-slate-100">
                <span>Kết quả vừa chạy</span>
                <span className="font-mono tabular-nums text-[#059669] dark:text-emerald-400">
                  +{lastResult.newBoxes.length} khung lỗi
                </span>
              </div>
              <div className="text-[11px] text-[#556378] dark:text-slate-400 tabular-nums space-y-0.5">
                <div>
                  Tách {lastResult.totalCandidates} vật · Ngưỡng {lastResult.thresholdUsed.toFixed(2)}σ · Nền nhiễu {lastResult.foregroundBeltPercent}%
                </div>
                <div>
                  Bỏ qua chạm mép: {lastResult.rejectedEdgeCount} · Trùng mẫu tốt: {lastResult.skippedGoodOverlap}
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </aside>
  );
};
