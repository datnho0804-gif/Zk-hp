import React, { useEffect, useRef, useState } from 'react';
import {
  Brush,
  Check,
  Eraser,
  Pipette,
  Play,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { MANUFACTURER_LIMITS } from '../vision/types';
import type {
  AnnotationBox,
  BackgroundRoiModel,
  ImageFrame,
  RoiLimits,
  SimulationParams,
} from '../vision/types';
import {
  previewBackgroundAndMorphology,
  runColorShapeSimulation,
  runSvmSimulation,
} from '../vision/simulationEngine';
import { rgbToHsv } from '../vision/svmClassifier';

export interface SimulationModalProps {
  open: boolean;
  frame: ImageFrame | null;
  bgModel: BackgroundRoiModel | null;
  params: SimulationParams;
  classes: string[];
  defectLabel: string;
  onChangeParams: (next: SimulationParams) => void;
  onApplyBoxes: (boxes: AnnotationBox[], sourceLabel: string) => void;
  onClose: () => void;
}

type SimTab = 'bgMorph' | 'colorShape' | 'svm';

const ROI_FIELDS: { key: Exclude<keyof RoiLimits, 'keepLong'>; label: string }[] = [
  { key: 'minArea', label: 'DT tối thiểu (px²)' },
  { key: 'maxArea', label: 'DT tối đa (px²)' },
  { key: 'minWidth', label: 'Rộng tối thiểu ở mép trái/phải (px)' },
  { key: 'minHeight', label: 'Cao tối thiểu ở mép trên/dưới (px)' },
  { key: 'maxWidth', label: 'Rộng tối đa (px)' },
  { key: 'maxHeight', label: 'Cao tối đa (px)' },
];

export const SimulationModal: React.FC<SimulationModalProps> = ({
  open,
  frame,
  bgModel,
  params,
  classes,
  defectLabel,
  onChangeParams,
  onApplyBoxes,
  onClose,
}) => {
  const [tab, setTab] = useState<SimTab>('colorShape');
  const [targetLabel, setTargetLabel] = useState(defectLabel || 'phế');
  const [eyedropperActive, setEyedropperActive] = useState(false);

  // SVM Brush state
  const [svmBrush, setSvmBrush] = useState<'good' | 'bad' | 'erase'>('good');
  const [goodPoints, setGoodPoints] = useState<{ x: number; y: number }[]>([]);
  const [badPoints, setBadPoints] = useState<{ x: number; y: number }[]>([]);
  const [svmSensitivity, setSvmSensitivity] = useState(0);
  const [svmMinSpot, setSvmMinSpot] = useState(25);
  const paintingRef = useRef(false);

  // Preview output
  const [previewOverlay, setPreviewOverlay] = useState<Uint8ClampedArray | null>(null);
  const [detectedBoxes, setDetectedBoxes] = useState<AnnotationBox[]>([]);
  const [summaryText, setSummaryText] = useState<string>(
    'Chọn tham số bên trái và bấm Chạy mô phỏng để xem vùng phát hiện trên ảnh.',
  );
  const [errorText, setErrorText] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    setTargetLabel(defectLabel || 'phế');
  }, [defectLabel]);

  // Reset preview when switching frame
  useEffect(() => {
    setPreviewOverlay(null);
    setDetectedBoxes([]);
    setGoodPoints([]);
    setBadPoints([]);
    setErrorText(null);
  }, [frame?.id]);

  // Render preview canvas
  useEffect(() => {
    if (!open || !frame || !frame.rgba || !canvasRef.current) return;
    const canvas = canvasRef.current;
    canvas.width = frame.width;
    canvas.height = frame.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.putImageData(
      new ImageData(new Uint8ClampedArray(frame.rgba), frame.width, frame.height),
      0,
      0,
    );

    if (previewOverlay) {
      const ov = document.createElement('canvas');
      ov.width = frame.width;
      ov.height = frame.height;
      const oCtx = ov.getContext('2d');
      if (oCtx) {
        oCtx.putImageData(
          new ImageData(new Uint8ClampedArray(previewOverlay), frame.width, frame.height),
          0,
          0,
        );
        ctx.drawImage(ov, 0, 0);
      }
    }

    // Draw detected boxes preview
    for (const b of detectedBoxes) {
      ctx.save();
      ctx.strokeStyle = '#EF4444';
      ctx.lineWidth = 3;
      ctx.strokeRect(b.rect.x, b.rect.y, b.rect.w, b.rect.h);
      ctx.restore();
    }

    // Draw SVM brush points
    if (tab === 'svm') {
      for (const p of goodPoints) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(16, 185, 129, 0.85)';
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      for (const p of badPoints) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(239, 68, 68, 0.9)';
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
  }, [open, frame, previewOverlay, detectedBoxes, tab, goodPoints, badPoints]);

  if (!open || !frame) return null;

  const clientToImg = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(
      0,
      Math.min(frame.width - 1, Math.round(((e.clientX - rect.left) / rect.width) * frame.width)),
    );
    const y = Math.max(
      0,
      Math.min(frame.height - 1, Math.round(((e.clientY - rect.top) / rect.height) * frame.height)),
    );
    return { x, y };
  };

  const paintSvmAt = (pt: { x: number; y: number }) => {
    if (svmBrush === 'erase') {
      setGoodPoints((prev) => prev.filter((p) => Math.hypot(p.x - pt.x, p.y - pt.y) > 22));
      setBadPoints((prev) => prev.filter((p) => Math.hypot(p.x - pt.x, p.y - pt.y) > 22));
      return;
    }
    const setter = svmBrush === 'good' ? setGoodPoints : setBadPoints;
    setter((prev) => {
      if (prev.some((p) => Math.hypot(p.x - pt.x, p.y - pt.y) < 12)) return prev;
      return [...prev, pt];
    });
  };

  const handleCanvasPointerDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const pt = clientToImg(e);

    if (tab === 'colorShape' && eyedropperActive && frame.rgba) {
      const idx = (pt.y * frame.width + pt.x) * 4;
      const [h, s, v] = rgbToHsv(frame.rgba[idx], frame.rgba[idx + 1], frame.rgba[idx + 2]);
      onChangeParams({
        ...params,
        hsvEnabled: true,
        hsvHLow: (h - 22 + 360) % 360,
        hsvHHigh: (h + 22) % 360,
        hsvSLow: Math.max(0, s - 55),
        hsvSHigh: Math.min(255, s + 55),
        hsvVLow: Math.max(0, v - 55),
        hsvVHigh: Math.min(255, v + 55),
      });
      setEyedropperActive(false);
      setSummaryText(
        `Đã chấm mẫu HSV tại (${pt.x}, ${pt.y}) → H=${h}°, S=${s}, V=${v}. Đã tự mở dải HSV ±22°/±55.`,
      );
      return;
    }

    if (tab === 'svm') {
      paintingRef.current = true;
      paintSvmAt(pt);
    }
  };

  const handleCanvasPointerMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (tab === 'svm' && paintingRef.current) {
      paintSvmAt(clientToImg(e));
    }
  };

  const handleRunBgMorphPreview = () => {
    if (!frame.rgba) return;
    setErrorText(null);
    const out = previewBackgroundAndMorphology(frame.rgba, frame.width, frame.height, bgModel, params);
    setPreviewOverlay(out.overlayRgba);
    setDetectedBoxes([]);
    setSummaryText(
      `Tách nền ${params.useBgRoi && bgModel ? 'Khung Nền 6 kênh' : 'Viền 3 px'} · Hình thái: ${params.morphMode} (r=${params.morphRadius}) · Tiền cảnh: ${out.foregroundPercent}%.`,
    );
  };

  const handleRunColorShape = () => {
    if (!frame.rgba) return;
    setErrorText(null);
    const out = runColorShapeSimulation(
      frame.rgba,
      frame.width,
      frame.height,
      bgModel,
      params,
      targetLabel.trim() || 'phế',
    );
    setPreviewOverlay(out.overlayRgba);
    setDetectedBoxes(out.badBoxes);
    setSummaryText(
      `Mô phỏng Màu & Hình dạng: quét ${out.totalObjects} vật thể · phát hiện ${out.badBoxes.length} khung lỗi (${out.badPixelCount} px lỗi).`,
    );
  };

  const handleRunSvm = () => {
    if (!frame.rgba) return;
    setErrorText(null);
    try {
      const out = runSvmSimulation(
        frame.rgba,
        frame.width,
        frame.height,
        params.useBgRoi ? bgModel : null,
        goodPoints,
        badPoints,
        svmSensitivity,
        svmMinSpot,
        targetLabel.trim() || 'phế',
      );
      setPreviewOverlay(out.overlayRgba);
      setDetectedBoxes(out.badBoxes);
      setSummaryText(
        `AI SVM (${goodPoints.length} điểm Tốt, ${badPoints.length} điểm Lỗi): phát hiện ${out.badBoxes.length} khung lỗi trên ${out.totalObjects} hạt.`,
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Lỗi chạy AI SVM.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Mô phỏng thuật toán và AI SVM"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-5xl bg-white dark:bg-slate-900 rounded-t-[24px] sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl max-h-[90vh] flex flex-col overflow-hidden"
      >
        <div className="sm:hidden flex justify-center pt-2.5 pb-1">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#e5e9f0] dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="w-4 h-4 text-[#0056b3]" strokeWidth={1.75} />
            <div>
              <h3 className="text-sm font-semibold text-[#0f172a] dark:text-slate-100">
                Mô phỏng phân loại & AI SVM — {frame.name}
              </h3>
              <p className="text-[11px] text-[#556378] dark:text-slate-400">
                Đã sửa lỗi mất Khung Nền 6 kênh từ bản C# 3.3 · xem trước tức thì
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Đóng hộp thoại mô phỏng"
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 py-2.5 border-b border-[#e5e9f0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-[#f5f7fa] dark:bg-slate-800/40">
          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800">
            {(
              [
                ['bgMorph', 'Tách nền & Hình thái & ROI'],
                ['colorShape', 'Màu & Hình dạng'],
                ['svm', 'AI SVM Tô mẫu'],
              ] as [SimTab, string][]
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setTab(k);
                  setEyedropperActive(false);
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  tab === k
                    ? 'bg-white dark:bg-slate-700 text-[#0f172a] dark:text-white shadow-xs'
                    : 'text-[#556378] dark:text-slate-400 hover:text-[#0f172a]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="text-[#556378] dark:text-slate-400">Nhãn gán lỗi:</span>
            <input
              list="sim-classes-datalist"
              value={targetLabel}
              onChange={(e) => setTargetLabel(e.target.value)}
              className="h-7 w-32 px-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs"
            />
            <datalist id="sim-classes-datalist">
              {classes.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
          {/* Controls Column */}
          <div className="w-full lg:w-[330px] shrink-0 border-b lg:border-b-0 lg:border-r border-[#e5e9f0] dark:border-slate-800 overflow-y-auto p-4 space-y-4 text-xs">
            {tab === 'bgMorph' && (
              <>
                <div className="space-y-2">
                  <div className="font-semibold text-[#0f172a] dark:text-slate-100">
                    Chế độ tách nền
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={params.useBgRoi}
                      onChange={(e) =>
                        onChangeParams({ ...params, useBgRoi: e.target.checked })
                      }
                      className="rounded accent-[#0056b3]"
                    />
                    <span>
                      Dùng Khung Nền 6 kênh{' '}
                      <span className="text-[#556378] dark:text-slate-400">
                        ({bgModel ? 'đã học' : 'chưa vẽ'})
                      </span>
                    </span>
                  </label>
                </div>

                <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <div className="font-semibold text-[#0f172a] dark:text-slate-100">
                    Lọc hình thái học (Morphology)
                  </div>
                  <div className="grid grid-cols-5 gap-1">
                    {(
                      [
                        ['none', 'Tắt'],
                        ['open', 'Mở'],
                        ['close', 'Đóng'],
                        ['dilate', 'Giãn'],
                        ['erode', 'Co'],
                      ] as [SimulationParams['morphMode'], string][]
                    ).map(([m, txt]) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => onChangeParams({ ...params, morphMode: m })}
                        className={`h-8 rounded-md border text-[11px] font-medium transition-colors ${
                          params.morphMode === m
                            ? 'border-[#0072CE] bg-[#0072CE] text-white'
                            : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {txt}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[#556378] dark:text-slate-400">Bán kính nhân</span>
                    <span className="font-mono tabular-nums">{params.morphRadius} px</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={4}
                    value={params.morphRadius}
                    onChange={(e) =>
                      onChangeParams({ ...params, morphRadius: Number(e.target.value) })
                    }
                    className="w-full accent-[#0056b3]"
                  />
                </div>

                <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-semibold text-[#0f172a] dark:text-slate-100">
                      Giới hạn kích thước vật thể (ROI)
                    </div>
                    <button
                      type="button"
                      onClick={() => onChangeParams({ ...params, ...MANUFACTURER_LIMITS })}
                      className="shrink-0 min-h-[30px] px-2 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-[#0056b3] dark:text-sky-400 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Thông số nhà sản xuất
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {ROI_FIELDS.map(({ key, label }) => (
                      <label key={key} className="flex flex-col justify-between gap-1">
                        <span className="text-[11px] text-[#556378] dark:text-slate-400">{label}</span>
                        <input
                          type="number"
                          min={0}
                          value={params[key]}
                          onChange={(e) =>
                            onChangeParams({ ...params, [key]: Number(e.target.value) || 0 })
                          }
                          onBlur={() => {
                            if (key.startsWith('max') && params[key] <= 0) {
                              onChangeParams({ ...params, [key]: MANUFACTURER_LIMITS[key] });
                            }
                          }}
                          className="w-full h-8 px-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                        />
                      </label>
                    ))}
                  </div>
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={params.keepLong}
                      onChange={(e) => onChangeParams({ ...params, keepLong: e.target.checked })}
                      className="mt-0.5 rounded accent-[#0056b3]"
                    />
                    <span>
                      Vật dài chỉ một khung
                      <span className="block text-[11px] text-[#556378] dark:text-slate-400">
                        Bỏ chọn thì vật vượt Rộng/Cao tối đa bị cắt thành nhiều khung.
                      </span>
                    </span>
                  </label>
                  <p className="text-[11px] text-[#556378] dark:text-slate-400">
                    Các giới hạn này cũng dùng cho Đánh dấu tự động và Tách.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleRunBgMorphPreview}
                  className="w-full min-h-[42px] rounded-lg bg-[#0056b3] hover:bg-[#004494] text-white font-semibold flex items-center justify-center gap-2 transition-colors"
                >
                  <Play className="w-4 h-4" strokeWidth={1.75} />
                  Xem trước mặt nạ tách nền
                </button>
              </>
            )}

            {tab === 'colorShape' && (
              <>
                {/* Gray Rule */}
                <div className="space-y-2">
                  <label className="flex items-center justify-between font-semibold cursor-pointer">
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={params.grayEnabled}
                        onChange={(e) =>
                          onChangeParams({ ...params, grayEnabled: e.target.checked })
                        }
                        className="rounded accent-[#0056b3]"
                      />
                      1. Thang xám (Đốm tối / sáng)
                    </span>
                    <span className="font-mono tabular-nums text-[#556378]">
                      ≤ {params.grayThreshold}
                    </span>
                  </label>
                  {params.grayEnabled && (
                    <div className="space-y-2 pl-5">
                      <div className="flex items-center gap-3">
                        <label className="flex items-center gap-1 cursor-pointer">
                          <input
                            type="radio"
                            checked={params.graySelectDark}
                            onChange={() => onChangeParams({ ...params, graySelectDark: true })}
                            className="accent-[#0056b3]"
                          />
                          Chọn vùng tối
                        </label>
                        <label className="flex items-center gap-1 cursor-pointer">
                          <input
                            type="radio"
                            checked={!params.graySelectDark}
                            onChange={() => onChangeParams({ ...params, graySelectDark: false })}
                            className="accent-[#0056b3]"
                          />
                          Chọn vùng sáng
                        </label>
                      </div>
                      <input
                        type="range"
                        min={15}
                        max={240}
                        value={params.grayThreshold}
                        onChange={(e) =>
                          onChangeParams({ ...params, grayThreshold: Number(e.target.value) })
                        }
                        className="w-full accent-[#0056b3]"
                      />
                      <div className="flex items-center justify-between">
                        <span className="text-[#556378]">Đốm tối thiểu</span>
                        <input
                          type="number"
                          value={params.grayMinSpot}
                          onChange={(e) =>
                            onChangeParams({
                              ...params,
                              grayMinSpot: Math.max(1, Number(e.target.value) || 1),
                            })
                          }
                          className="w-20 h-7 px-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* HSV + Eyedropper */}
                <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={params.hsvEnabled}
                        onChange={(e) =>
                          onChangeParams({ ...params, hsvEnabled: e.target.checked })
                        }
                        className="rounded accent-[#0056b3]"
                      />
                      2. Dải màu HSV
                    </label>
                    <button
                      type="button"
                      onClick={() => setEyedropperActive((v) => !v)}
                      className={`h-7 px-2 rounded-md border text-[11px] font-medium flex items-center gap-1 transition-colors ${
                        eyedropperActive
                          ? 'border-[#0072CE] bg-[#0072CE] text-white'
                          : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <Pipette className="w-3 h-3" strokeWidth={1.75} />
                      {eyedropperActive ? 'Đang chấm...' : 'Chấm màu'}
                    </button>
                  </div>
                  {params.hsvEnabled && (
                    <div className="pl-5 grid grid-cols-2 gap-1.5 text-[11px] font-mono tabular-nums">
                      <span>H: {params.hsvHLow}°–{params.hsvHHigh}°</span>
                      <span>S: {params.hsvSLow}–{params.hsvSHigh}</span>
                      <span>V: {params.hsvVLow}–{params.hsvVHigh}</span>
                      <span>Min: {params.hsvMinSpot} px</span>
                    </div>
                  )}
                </div>

                {/* Shape rules */}
                <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <label className="flex items-center gap-2 font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={params.areaRuleEnabled}
                      onChange={(e) =>
                        onChangeParams({ ...params, areaRuleEnabled: e.target.checked })
                      }
                      className="rounded accent-[#0056b3]"
                    />
                    3. Lọc theo Diện tích (hạt vỡ nhỏ / lớn)
                  </label>
                  {params.areaRuleEnabled && (
                    <div className="pl-5 flex items-center gap-2">
                      <select
                        value={params.areaSelectBig ? 'big' : 'small'}
                        onChange={(e) =>
                          onChangeParams({ ...params, areaSelectBig: e.target.value === 'big' })
                        }
                        className="h-7 px-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="small">Nhỏ hơn ≤</option>
                        <option value="big">Lớn hơn ≥</option>
                      </select>
                      <input
                        type="number"
                        value={params.areaThreshold}
                        onChange={(e) =>
                          onChangeParams({
                            ...params,
                            areaThreshold: Number(e.target.value) || 500,
                          })
                        }
                        className="w-24 h-7 px-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                      />
                      <span className="text-[#556378]">px²</span>
                    </div>
                  )}

                  <label className="flex items-center gap-2 font-semibold cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={params.aspectRuleEnabled}
                      onChange={(e) =>
                        onChangeParams({ ...params, aspectRuleEnabled: e.target.checked })
                      }
                      className="rounded accent-[#0056b3]"
                    />
                    4. Lọc theo Tỉ lệ dài / rộng
                  </label>
                </div>

                <button
                  type="button"
                  data-testid="sim-run-color-btn"
                  onClick={handleRunColorShape}
                  className="w-full min-h-[42px] rounded-lg bg-[#0056b3] hover:bg-[#004494] text-white font-semibold flex items-center justify-center gap-2 transition-colors"
                >
                  <Play className="w-4 h-4" strokeWidth={1.75} />
                  Chạy mô phỏng Màu & Hình dạng
                </button>
              </>
            )}

            {tab === 'svm' && (
              <>
                <p className="text-[11px] text-[#556378] dark:text-slate-400 leading-relaxed">
                  Chấm hoặc tô trực tiếp trên ảnh bên phải: bút Xanh lên hạt Tốt, bút Đỏ lên vùng lỗi (đốm đen, đá, đổi màu), sau đó bấm Huấn luyện & Mô phỏng SVM.
                </p>

                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSvmBrush('good')}
                    className={`min-h-[38px] rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 ${
                      svmBrush === 'good'
                        ? 'border-[#059669] bg-[#059669] text-white'
                        : 'border-slate-200 dark:border-slate-700 text-[#059669]'
                    }`}
                  >
                    <Brush className="w-3.5 h-3.5" strokeWidth={1.75} />
                    Tốt ({goodPoints.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSvmBrush('bad')}
                    className={`min-h-[38px] rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 ${
                      svmBrush === 'bad'
                        ? 'border-[#dc2626] bg-[#dc2626] text-white'
                        : 'border-slate-200 dark:border-slate-700 text-[#dc2626]'
                    }`}
                  >
                    <Brush className="w-3.5 h-3.5" strokeWidth={1.75} />
                    Lỗi ({badPoints.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSvmBrush('erase')}
                    className={`min-h-[38px] rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 ${
                      svmBrush === 'erase'
                        ? 'border-slate-700 bg-slate-700 text-white'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Eraser className="w-3.5 h-3.5" strokeWidth={1.75} />
                    Tẩy
                  </button>
                </div>

                <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <span className="text-[#556378] dark:text-slate-400">Độ nhạy phân loại</span>
                    <span className="font-mono tabular-nums">{svmSensitivity.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={-0.8}
                    max={0.8}
                    step={0.05}
                    value={svmSensitivity}
                    onChange={(e) => setSvmSensitivity(Number(e.target.value))}
                    className="w-full accent-[#0056b3]"
                  />

                  <div className="flex items-center justify-between">
                    <span className="text-[#556378] dark:text-slate-400">Số điểm lỗi tối thiểu</span>
                    <input
                      type="number"
                      value={svmMinSpot}
                      onChange={(e) => setSvmMinSpot(Math.max(4, Number(e.target.value) || 20))}
                      className="w-20 h-7 px-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleRunSvm}
                    className="flex-1 min-h-[42px] rounded-lg bg-[#0056b3] hover:bg-[#004494] text-white font-semibold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Sparkles className="w-4 h-4" strokeWidth={1.75} />
                    Huấn luyện & Chạy SVM
                  </button>
                  <button
                    type="button"
                    title="Xóa toàn bộ nét tô"
                    onClick={() => {
                      setGoodPoints([]);
                      setBadPoints([]);
                      setPreviewOverlay(null);
                      setDetectedBoxes([]);
                    }}
                    className="w-10 h-[42px] rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-500 hover:text-[#dc2626]"
                  >
                    <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                  </button>
                </div>
              </>
            )}

            {errorText && (
              <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-[#dc2626] dark:text-red-300 text-[11px]">
                {errorText}
              </div>
            )}
          </div>

          {/* Interactive Live Canvas Column */}
          <div className="flex-1 flex flex-col bg-[#11161f] min-h-[260px] overflow-hidden">
            <div className="flex-1 flex items-center justify-center p-4 overflow-auto">
              <canvas
                ref={canvasRef}
                onMouseDown={handleCanvasPointerDown}
                onMouseMove={handleCanvasPointerMove}
                onMouseUp={() => {
                  paintingRef.current = false;
                }}
                onMouseLeave={() => {
                  paintingRef.current = false;
                }}
                className={`max-w-full max-h-[460px] h-auto rounded-lg border border-white/15 shadow-lg ${
                  tab === 'svm' || eyedropperActive ? 'cursor-crosshair' : 'cursor-default'
                }`}
              />
            </div>

            <div className="px-4 py-3 bg-white dark:bg-slate-900 border-t border-[#e5e9f0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <span
                data-testid="sim-summary-text"
                className="text-xs text-[#556378] dark:text-slate-300"
              >
                {summaryText}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[38px] px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Đóng
                </button>
                <button
                  type="button"
                  disabled={detectedBoxes.length === 0}
                  onClick={() => {
                    onApplyBoxes(detectedBoxes, tab === 'svm' ? 'AI SVM' : 'Mô phỏng màu/hình');
                    onClose();
                  }}
                  className="min-h-[38px] px-4 rounded-lg bg-[#059669] hover:bg-[#047857] text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-45 transition-colors"
                >
                  <Check className="w-3.5 h-3.5" strokeWidth={2} />
                  Áp dụng {detectedBoxes.length} khung lỗi vào ảnh
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
