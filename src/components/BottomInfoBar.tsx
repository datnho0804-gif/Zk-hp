import React from 'react';
import {
  Check,
  Copy,
  Crosshair,
  Eye,
  EyeOff,
  GraduationCap,
  Minus,
  Plus,
  RotateCw,
  Search,
  Trash2,
} from 'lucide-react';
import type { AnnotationBox, ExportFormat, ImageFrame } from '../vision/types';
import { getModernLabelColor } from '../vision/boxOperations';

export interface BottomInfoBarProps {
  visible: boolean;
  frame: ImageFrame | null;
  frames: ImageFrame[];
  activeFrameId: string;
  selectedBox: AnnotationBox | null;
  classes: string[];
  defaultLabel: string;
  useDefaultLabel: boolean;
  maxXyPoints: number;
  exportFormat: ExportFormat;
  fileFilter: string;
  collapsedCols: { props: boolean; boxes: boolean; files: boolean };
  onToggleCol: (col: 'props' | 'boxes' | 'files') => void;
  onChangeDefaultLabel: (label: string) => void;
  onToggleUseDefaultLabel: (v: boolean) => void;
  onChangeMaxXyPoints: (n: number) => void;
  onToggleVerified: (v: boolean) => void;
  onChangeExportFormat: (fmt: ExportFormat) => void;
  onChangeSelectedBoxLabel: (label: string) => void;
  onToggleSelectedBoxDifficult: (v: boolean) => void;
  onRotateSelectedBox: (deltaDeg: number) => void;
  onClearSelectedBoxXy: () => void;
  onToggleBoxVisibility: (id: string) => void;
  onDuplicateBox: (id: string) => void;
  onSelectBox: (id: string) => void;
  onDeleteBox: (id: string) => void;
  onTeachBoxAsGood: (box: AnnotationBox) => void;
  onChangeFileFilter: (q: string) => void;
  onSelectFrame: (id: string) => void;
}

export const BottomInfoBar: React.FC<BottomInfoBarProps> = ({
  visible,
  frame,
  frames,
  activeFrameId,
  selectedBox,
  classes,
  defaultLabel,
  useDefaultLabel,
  maxXyPoints,
  exportFormat,
  fileFilter,
  collapsedCols,
  onToggleCol,
  onChangeDefaultLabel,
  onToggleUseDefaultLabel,
  onChangeMaxXyPoints,
  onToggleVerified,
  onChangeExportFormat,
  onChangeSelectedBoxLabel,
  onToggleSelectedBoxDifficult,
  onRotateSelectedBox,
  onClearSelectedBoxXy,
  onToggleBoxVisibility,
  onDuplicateBox,
  onSelectBox,
  onDeleteBox,
  onTeachBoxAsGood,
  onChangeFileFilter,
  onSelectFrame,
}) => {
  if (!visible) return null;

  const filteredFrames = frames.filter((f) =>
    f.name.toLowerCase().includes(fileFilter.trim().toLowerCase()),
  );

  const propsSummary = [
    useDefaultLabel ? defaultLabel : null,
    frame?.verified ? 'Đã xác minh' : null,
    selectedBox
      ? `${Math.round(selectedBox.rect.x)},${Math.round(selectedBox.rect.y)}`
      : exportFormat,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <section
      aria-label="Thanh thông tin phía dưới"
      data-testid="bottom-info-bar"
      className="max-h-[220px] sm:max-h-none sm:h-[176px] shrink-0 bg-white dark:bg-slate-900 border-t border-[#e5e9f0] dark:border-slate-800 flex flex-col sm:flex-row divide-y sm:divide-y-0 sm:divide-x divide-[#e5e9f0] dark:divide-slate-800 overflow-y-auto sm:overflow-hidden"
    >
      {/* Column 1: Thuộc tính nhãn */}
      <div
        className={`flex flex-col min-w-0 transition-all ${
          collapsedCols.props ? 'sm:w-[220px] shrink-0' : 'flex-1'
        }`}
      >
        <div className="h-8 px-3 flex items-center justify-between gap-2 bg-[#f5f7fa] dark:bg-slate-800/70 border-b border-[#e5e9f0] dark:border-slate-800 shrink-0">
          <button
            type="button"
            onClick={() => onToggleCol('props')}
            aria-expanded={!collapsedCols.props}
            className="flex items-center gap-2 min-w-0 text-left flex-1"
          >
            <span className="text-xs font-semibold text-[#0f172a] dark:text-slate-100 whitespace-nowrap">
              Thuộc tính nhãn
            </span>
            {collapsedCols.props && (
              <span className="text-[11px] text-[#556378] dark:text-slate-400 truncate font-mono tabular-nums">
                {propsSummary}
              </span>
            )}
          </button>
          <button
            type="button"
            aria-label={collapsedCols.props ? 'Mở rộng Thuộc tính nhãn' : 'Thu gọn Thuộc tính nhãn'}
            onClick={() => onToggleCol('props')}
            className="w-5 h-5 flex items-center justify-center rounded text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700"
          >
            {collapsedCols.props ? (
              <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
            ) : (
              <Minus className="w-3.5 h-3.5" strokeWidth={1.75} />
            )}
          </button>
        </div>

        {!collapsedCols.props && (
          <div className="flex-1 overflow-y-auto p-2.5 space-y-2 text-xs">
            <div className="flex items-center gap-2 flex-wrap">
              <label className="flex items-center gap-1.5 text-[#0f172a] dark:text-slate-200 cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={useDefaultLabel}
                  onChange={(e) => onToggleUseDefaultLabel(e.target.checked)}
                  className="rounded border-slate-300 accent-[#0056b3]"
                />
                Nhãn mặc định
              </label>
              <select
                aria-label="Chọn nhãn mặc định"
                value={defaultLabel}
                onChange={(e) => onChangeDefaultLabel(e.target.value)}
                className="h-7 px-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs text-[#0f172a] dark:text-slate-100"
              >
                {classes.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              <label className="flex items-center gap-1.5 text-[#0f172a] dark:text-slate-200 cursor-pointer whitespace-nowrap ml-auto">
                <input
                  type="checkbox"
                  checked={Boolean(frame?.verified)}
                  onChange={(e) => onToggleVerified(e.target.checked)}
                  className="rounded border-slate-300 accent-[#059669]"
                />
                Đã xác minh
              </label>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800 flex-wrap">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-[#556378] dark:text-slate-400">Điểm XY tối đa</span>
                <select
                  aria-label="Số điểm đặc trưng XY tối đa"
                  value={maxXyPoints}
                  onChange={(e) => onChangeMaxXyPoints(Number(e.target.value))}
                  className="h-6 px-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-[11px]"
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-[#556378] dark:text-slate-400">Định dạng</span>
                <select
                  aria-label="Định dạng xuất nhãn"
                  value={exportFormat}
                  onChange={(e) => onChangeExportFormat(e.target.value as ExportFormat)}
                  className="h-6 px-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-[11px] text-[#0f172a] dark:text-slate-100"
                >
                  <option value="PascalVOC">PascalVOC (.xml)</option>
                  <option value="YOLO">YOLO (.txt)</option>
                  <option value="YOLO-OBB">YOLO-OBB (.txt)</option>
                  <option value="CreateML">CreateML (.json)</option>
                </select>
              </div>
            </div>

            {selectedBox ? (
              <div className="pt-1 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    <select
                      aria-label="Đổi nhãn khung đang chọn"
                      value={selectedBox.label}
                      onChange={(e) => onChangeSelectedBoxLabel(e.target.value)}
                      className="h-6 px-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-[11px]"
                    >
                      {Array.from(new Set([...classes, selectedBox.label])).map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    <label className="flex items-center gap-1 text-[11px] text-[#556378] dark:text-slate-300 cursor-pointer whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={Boolean(selectedBox.difficult)}
                        onChange={(e) => onToggleSelectedBoxDifficult(e.target.checked)}
                        className="rounded border-slate-300 accent-[#d97706]"
                      />
                      Mẫu khó
                    </label>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      title="Xoay khung +15° (phím Z/X/C/B)"
                      onClick={() => onRotateSelectedBox(15)}
                      className="h-6 px-1.5 rounded border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1"
                    >
                      <RotateCw className="w-3 h-3" strokeWidth={1.75} />
                      +15°
                    </button>
                    {(selectedBox.featurePoints?.length ?? 0) > 0 && (
                      <button
                        type="button"
                        title="Xóa toàn bộ điểm XY của khung"
                        onClick={onClearSelectedBoxXy}
                        className="h-6 px-1.5 rounded border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1"
                      >
                        <Crosshair className="w-3 h-3" strokeWidth={1.75} />
                        Xóa XY
                      </button>
                    )}
                    <span className="font-mono text-[11px] tabular-nums text-[#556378] dark:text-slate-400">
                      {Math.round(selectedBox.rect.w)}×{Math.round(selectedBox.rect.h)}
                      {selectedBox.angleDeg !== undefined ? ` · ${selectedBox.angleDeg}°` : ''}
                    </span>
                  </div>
                </div>
                {selectedBox.reasons && selectedBox.reasons.length > 0 && (
                  <p
                    className="text-[11px] text-[#d97706] dark:text-amber-400 truncate"
                    title={selectedBox.reasons.join(' · ')}
                  >
                    Lý do: {selectedBox.reasons.join(' · ')}
                  </p>
                )}
              </div>
            ) : (
              <p className="text-[11px] text-[#556378] dark:text-slate-400 pt-1">
                Chọn 1 khung để di chuyển, kéo 4 góc (neo góc đối diện OBB), xoay hoặc chấm điểm XY.
              </p>
            )}
          </div>
        )}
      </div>

      {/* Column 2: Khung trên ảnh */}
      <div
        className={`flex flex-col min-w-0 transition-all ${
          collapsedCols.boxes ? 'sm:w-[175px] shrink-0' : 'flex-1'
        }`}
      >
        <div className="h-8 px-3 flex items-center justify-between gap-2 bg-[#f5f7fa] dark:bg-slate-800/70 border-b border-[#e5e9f0] dark:border-slate-800 shrink-0">
          <button
            type="button"
            onClick={() => onToggleCol('boxes')}
            aria-expanded={!collapsedCols.boxes}
            className="flex items-center gap-1.5 text-xs font-semibold text-[#0f172a] dark:text-slate-100 whitespace-nowrap"
          >
            <span>Khung trên ảnh</span>
            <span
              data-testid="box-list-count"
              className="font-mono text-[11px] font-medium tabular-nums text-[#556378] dark:text-slate-400"
            >
              ({frame?.boxes.length ?? 0})
            </span>
          </button>
          <button
            type="button"
            aria-label={collapsedCols.boxes ? 'Mở rộng Khung trên ảnh' : 'Thu gọn Khung trên ảnh'}
            onClick={() => onToggleCol('boxes')}
            className="w-5 h-5 flex items-center justify-center rounded text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700"
          >
            {collapsedCols.boxes ? (
              <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
            ) : (
              <Minus className="w-3.5 h-3.5" strokeWidth={1.75} />
            )}
          </button>
        </div>

        {!collapsedCols.boxes && (
          <div className="flex-1 overflow-x-auto overflow-y-hidden p-2">
            {!frame || frame.boxes.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-[#556378] dark:text-slate-400">
                Chưa có khung nhãn nào trên ảnh này.
              </div>
            ) : (
              <div className="grid grid-rows-3 grid-flow-col auto-cols-[248px] gap-1.5 h-full">
                {frame.boxes.map((box, idx) => {
                  const isSel = selectedBox?.id === box.id;
                  const isHidden = box.visible === false;
                  const swatch = getModernLabelColor(box.label);
                  return (
                    <div
                      key={box.id}
                      className={`flex items-center justify-between gap-1 px-2 py-1 rounded-md border text-xs transition-colors ${
                        isSel
                          ? 'border-[#0072CE] bg-[#0072CE]/10 text-[#0056b3] dark:text-sky-300'
                          : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-950/50 text-[#0f172a] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                      } ${isHidden ? 'opacity-50' : ''}`}
                    >
                      <button
                        type="button"
                        title={isHidden ? 'Hiện khung' : 'Ẩn khung'}
                        aria-label={`${isHidden ? 'Hiện' : 'Ẩn'} khung ${idx + 1}`}
                        onClick={() => onToggleBoxVisibility(box.id)}
                        className="w-5 h-5 flex items-center justify-center rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 shrink-0"
                      >
                        {isHidden ? (
                          <EyeOff className="w-3.5 h-3.5" strokeWidth={1.75} />
                        ) : (
                          <Eye className="w-3.5 h-3.5" strokeWidth={1.75} />
                        )}
                      </button>
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: swatch }}
                      />
                      <button
                        type="button"
                        onClick={() => onSelectBox(box.id)}
                        className="flex-1 min-w-0 text-left truncate font-mono text-[11px] tabular-nums"
                      >
                        {idx + 1}. {box.label}
                        {box.score !== undefined ? ` · ${box.score.toFixed(1)}σ` : ''}
                        {(box.featurePoints?.length ?? 0) > 0
                          ? ` · XY:${box.featurePoints?.length}`
                          : ''}
                      </button>
                      <button
                        type="button"
                        title="Học làm mẫu tốt (báo nhầm → thêm vào mẫu tốt & xóa khung)"
                        aria-label={`Học khung ${idx + 1} làm mẫu tốt`}
                        onClick={() => onTeachBoxAsGood(box)}
                        className="w-5 h-5 flex items-center justify-center rounded text-[#059669] hover:bg-emerald-50 dark:hover:bg-emerald-950/50 shrink-0"
                      >
                        <GraduationCap className="w-3.5 h-3.5" strokeWidth={1.75} />
                      </button>
                      <button
                        type="button"
                        title="Nhân bản khung (Ctrl+D)"
                        aria-label={`Nhân bản khung ${idx + 1}`}
                        onClick={() => onDuplicateBox(box.id)}
                        className="w-5 h-5 flex items-center justify-center rounded text-slate-400 hover:text-[#0072CE] hover:bg-sky-50 dark:hover:bg-sky-950/40 shrink-0"
                      >
                        <Copy className="w-3 h-3" strokeWidth={1.75} />
                      </button>
                      <button
                        type="button"
                        title="Xóa khung"
                        aria-label={`Xóa khung ${idx + 1}`}
                        onClick={() => onDeleteBox(box.id)}
                        className="w-5 h-5 flex items-center justify-center rounded text-slate-400 hover:text-[#dc2626] hover:bg-red-50 dark:hover:bg-red-950/40 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Column 3: Tệp ảnh */}
      <div
        className={`flex flex-col min-w-0 transition-all ${
          collapsedCols.files ? 'sm:w-[165px] shrink-0' : 'flex-1'
        }`}
      >
        <div className="h-8 px-3 flex items-center justify-between gap-2 bg-[#f5f7fa] dark:bg-slate-800/70 border-b border-[#e5e9f0] dark:border-slate-800 shrink-0">
          <button
            type="button"
            onClick={() => onToggleCol('files')}
            aria-expanded={!collapsedCols.files}
            className="flex items-center gap-1.5 text-xs font-semibold text-[#0f172a] dark:text-slate-100 whitespace-nowrap"
          >
            <span>Tệp ảnh</span>
            <span className="font-mono text-[11px] font-medium tabular-nums text-[#556378] dark:text-slate-400">
              ({filteredFrames.length}/{frames.length})
            </span>
          </button>

          {!collapsedCols.files && (
            <div className="relative flex-1 max-w-[155px]">
              <Search className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                aria-label="Lọc tên tệp ảnh"
                value={fileFilter}
                onChange={(e) => onChangeFileFilter(e.target.value)}
                placeholder="Lọc tên..."
                className="w-full h-5 pl-6 pr-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px] text-[#0f172a] dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-[#0072CE]"
              />
            </div>
          )}

          <button
            type="button"
            aria-label={collapsedCols.files ? 'Mở rộng Tệp ảnh' : 'Thu gọn Tệp ảnh'}
            onClick={() => onToggleCol('files')}
            className="w-5 h-5 flex items-center justify-center rounded text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700 shrink-0"
          >
            {collapsedCols.files ? (
              <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
            ) : (
              <Minus className="w-3.5 h-3.5" strokeWidth={1.75} />
            )}
          </button>
        </div>

        {!collapsedCols.files && (
          <div className="flex-1 overflow-x-auto overflow-y-hidden p-2">
            {filteredFrames.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-[#556378] dark:text-slate-400">
                Không có ảnh khớp bộ lọc &ldquo;{fileFilter}&rdquo;.
              </div>
            ) : (
              <div className="grid grid-rows-3 grid-flow-col auto-cols-[215px] gap-1.5 h-full">
                {filteredFrames.map((f) => {
                  const isActive = f.id === activeFrameId;
                  const labeled = f.boxes.length > 0;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => onSelectFrame(f.id)}
                      className={`flex items-center justify-between gap-2 px-2.5 py-1 rounded-md border text-left text-xs transition-colors ${
                        isActive
                          ? 'border-[#0072CE] bg-[#0072CE]/10 text-[#0056b3] dark:text-sky-300 font-medium'
                          : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-950/50 text-[#0f172a] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 min-w-0 truncate font-mono text-[11px]">
                        {labeled ? (
                          <Check
                            className="w-3.5 h-3.5 text-[#059669] shrink-0"
                            strokeWidth={2.25}
                          />
                        ) : (
                          <span className="w-3.5 h-3.5 shrink-0 inline-block" />
                        )}
                        <span className="truncate">{f.name}</span>
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-[#556378] dark:text-slate-400 shrink-0">
                        {f.boxes.length}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
