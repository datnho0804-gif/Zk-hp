import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Crosshair,
  Eraser,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  FlaskConical,
  FolderOpen,
  FolderSync,
  Grid,
  Keyboard,
  Laptop,
  Layers,
  ListChecks,
  MessageSquare,
  Moon,
  MousePointer2,
  Redo2,
  RotateCw,
  Save,
  SaveAll,
  History,
  ScanSearch,
  Scissors,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Split,
  Square,
  Sun,
  SunMedium,
  Tag,
  Trash2,
  Undo2,
  Wand2,
} from 'lucide-react';
import {
  DEFAULT_SIMULATION_PARAMS,
  MANUFACTURER_LIMITS,
  type AiReviewItem,
  type AnnotationBox,
  type BackgroundRoiModel,
  type DetectionResult,
  type ExportFormat,
  type GoodSample,
  type ImageFrame,
  type Rect,
  type RgbnMode,
  type RoiLimits,
  type SegmentedObject,
  type SimulationParams,
  type ToolMode,
} from './vision/types';
import { generateSyntheticX600Frame } from './vision/x600Generator';
import { autoLearnBackgroundModel, learnBackgroundModel } from './vision/backgroundModel';
import {
  autoMarkFrame,
  findBoxesHitByRegion,
  findEmptyBoxIds,
  pickGoodSampleCandidates,
  splitMultiSeedBoxes,
} from './vision/autoMark';
import {
  buildMaskPreviewRgba,
  computeIoU,
  pickObjectInRegion,
  segmentImage,
} from './vision/segmentation';
import { GradePickerModal } from './components/GradePickerModal';
import { calibrateGoodSampleModel, runAnomalyDetection } from './vision/anomalyDetector';
import { addFeaturePoint, moveBoxClamped, rotateBox } from './vision/boxOperations';
import { CanvasViewport } from './components/CanvasViewport';
import { AnomalySetupPanel } from './components/AnomalySetupPanel';
import { AutoMarkMenu, type AutoMarkKind } from './components/AutoMarkMenu';
import { CloudAiDrawer } from './components/CloudAiDrawer';
import { BottomInfoBar } from './components/BottomInfoBar';
import {
  BenchmarkQaSheet,
  ExportSheet,
  GoodSamplesSheet,
  ShortcutsSheet,
} from './components/ModalsAndSheets';
import { SimulationModal } from './components/SimulationModal';
import {
  BatchEditModal,
  BndBoxGridModal,
  CropMaterialsModal,
  StatisticsModal,
} from './components/ToolsModals';
import { AuditReportModal } from './components/AuditReportModal';
import { OfflineIndicator, PcDesktopModal } from './components/PcDesktopModal';
import { DiskFolderModal } from './components/DiskFolderModal';
import {
  backupDiskLabels,
  describeDiskLabelTarget,
  getDiskBridge,
  openDiskWorkspace,
  readRecentDiskDirs,
  rememberDiskDir,
  saveFrameToDisk,
  type DiskWorkspace,
} from './utils/diskWorkspace';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { usePWAInstall } from './hooks/usePWAInstall';
import { DEFAULT_SHARPEN_PERCENT } from './vision/displayEnhance';
import {
  isDirectoryPickerSupported,
  isRunningInsideIframe,
  loadFilesFromFolderInput,
  backupAnnotationsToPcDirectory,
  openLocalPcDirectory,
  saveAnnotationToPcDirectory,
  saveSimulationIniToPcDirectory,
  createPcSaveBackupSession,
  describeLabelTarget,
  getLabelDirectory,
  type PcDirectoryHandleLike,
  type PcFolderLayout,
  type PcSaveBackupSession,
  type PcFolderLoadResult,
} from './utils/pcFileSystem';

// Hai lớp nhãn như bản Windows: hạt tốt và hạt phế.
const DEFAULT_CLASSES = ['Tot', 'phế'];
const GOOD_LABEL = 'Tot';
const REJECT_LABEL = 'phế';
const UNDO_LIMIT = 100;

type BoxSnapshot = Map<string, { boxes: AnnotationBox[]; dirty: boolean }>;
interface UndoEntry {
  label: string;
  snapshot: BoxSnapshot;
}

function snapshotBoxes(frames: ImageFrame[]): BoxSnapshot {
  const snap: BoxSnapshot = new Map();
  for (const f of frames) snap.set(f.id, { boxes: f.boxes, dirty: f.dirty });
  return snap;
}
// Giữ khóa cũ để không mất cài đặt giao diện đã lưu từ bản VietLabel.
const UI_PREFS_KEY = 'vietlabel_33_ui_prefs';
const EXPORT_FORMATS: ExportFormat[] = ['PascalVOC', 'YOLO', 'YOLO-OBB', 'CreateML'];
const RGBN_MODES: RgbnMode[] = ['RGB', 'NRG', 'NGB', 'NRB'];

function cropRegionToDataUrl(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  rect: Rect,
  upscale = 2,
): string {
  const pad = 8;
  const x0 = Math.max(0, Math.floor(rect.x - pad));
  const y0 = Math.max(0, Math.floor(rect.y - pad));
  const x1 = Math.min(width, Math.ceil(rect.x + rect.w + pad));
  const y1 = Math.min(height, Math.ceil(rect.y + rect.h + pad));
  const cw = Math.max(1, x1 - x0);
  const ch = Math.max(1, y1 - y0);

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = cw;
  srcCanvas.height = ch;
  const sCtx = srcCanvas.getContext('2d');
  if (!sCtx) return '';

  const cropRgba = new Uint8ClampedArray(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    const srcStart = ((y0 + y) * width + x0) * 4;
    cropRgba.set(rgba.subarray(srcStart, srcStart + cw * 4), y * cw * 4);
  }
  sCtx.putImageData(new ImageData(cropRgba, cw, ch), 0, 0);

  if (upscale <= 1) return srcCanvas.toDataURL('image/png');

  const outCanvas = document.createElement('canvas');
  outCanvas.width = Math.min(480, Math.round(cw * upscale));
  outCanvas.height = Math.min(480, Math.round(ch * upscale));
  const oCtx = outCanvas.getContext('2d');
  if (!oCtx) return srcCanvas.toDataURL('image/png');
  oCtx.imageSmoothingEnabled = true;
  oCtx.drawImage(srcCanvas, 0, 0, outCanvas.width, outCanvas.height);
  return outCanvas.toDataURL('image/png');
}

function frameToDownscaledDataUrl(rgba: Uint8ClampedArray, width: number, height: number): string {
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = width;
  srcCanvas.height = height;
  const sCtx = srcCanvas.getContext('2d');
  if (!sCtx) return '';
  sCtx.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);

  const maxW = 1024;
  const scale = width > maxW ? maxW / width : 1;
  const out = document.createElement('canvas');
  out.width = Math.round(width * scale);
  out.height = Math.round(height * scale);
  const oCtx = out.getContext('2d');
  if (!oCtx) return srcCanvas.toDataURL('image/png');
  oCtx.drawImage(srcCanvas, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}

function loadInitialFrames(): ImageFrame[] {
  const presets: ('frame1' | 'frame2' | 'goodBatch')[] = ['frame1', 'frame2', 'goodBatch'];
  return presets.map((p) => {
    const syn = generateSyntheticX600Frame(p);
    return {
      id: syn.id,
      name: syn.name,
      width: syn.width,
      height: syn.height,
      isSynthetic: true,
      description: syn.description,
      groundTruth: syn.groundTruth,
      rgba: syn.rgba,
      boxes: [],
      verified: false,
      dirty: false,
    };
  });
}

/** Ảnh dùng để học nền băng tải. Có ảnh thật thì bỏ ảnh mẫu dựng sẵn, vì nền của chúng khác hẳn. */
function beltSourceFrames(frames: ImageFrame[]) {
  const usable = frames.filter((f) => f.rgba) as (ImageFrame & { rgba: Uint8ClampedArray })[];
  const real = usable.filter((f) => !f.isSynthetic);
  return real.length > 0 ? real : usable;
}

function readUiPrefs() {
  try {
    const raw = localStorage.getItem(UI_PREFS_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** Lấy riêng 7 giới hạn kích thước; giá trị thiếu hoặc hỏng thì theo nhà sản xuất. */
function readRoiLimits(source: Partial<RoiLimits> | null | undefined): RoiLimits {
  const out = { ...MANUFACTURER_LIMITS };
  for (const key of ['minArea', 'maxArea', 'minWidth', 'minHeight', 'maxWidth', 'maxHeight'] as const) {
    const v = source?.[key];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) out[key] = v;
  }
  if (typeof source?.keepLong === 'boolean') out.keepLong = source.keepLong;
  return out;
}

export default function App() {
  const savedPrefs = useMemo(() => readUiPrefs(), []);

  const [darkMode, setDarkMode] = useState<boolean>(() => Boolean(savedPrefs?.darkMode));
  const [frames, setFrames] = useState<ImageFrame[]>(() => loadInitialFrames());
  const [activeFrameId, setActiveFrameId] = useState<string>('x600-frame-1');
  const [classes, setClasses] = useState<string[]>(DEFAULT_CLASSES);

  const [toolMode, setToolMode] = useState<ToolMode>('select');
  const [selectedBoxId, setSelectedBoxId] = useState<string | null>(null);
  const [defaultLabel, setDefaultLabel] = useState<string>(REJECT_LABEL);
  // Đánh dấu tự động: gán hạt tìm được là hạt tốt hay hạt phế (nhớ giữa các lần mở app).
  const [autoMarkKind, setAutoMarkKind] = useState<AutoMarkKind>(() =>
    savedPrefs?.autoMarkKind === 'reject' ? 'reject' : 'good',
  );
  const [autoMarkRejectChoice, setAutoMarkRejectChoice] = useState<string>(() =>
    typeof savedPrefs?.autoMarkRejectLabel === 'string' ? savedPrefs.autoMarkRejectLabel : '',
  );
  const [autoMarkMenuOpen, setAutoMarkMenuOpen] = useState(false);
  const [useDefaultLabel, setUseDefaultLabel] = useState<boolean>(true);
  const [maxXyPoints, setMaxXyPoints] = useState<number>(3);
  const [exportFormat, setExportFormat] = useState<ExportFormat>('PascalVOC');

  // Display Controls (Brightness / Gamma / RGBN / Labels / Visibility / Squares)
  const [brightness, setBrightness] = useState<number>(100);
  const [gamma, setGamma] = useState<number>(1.0);
  const [rgbnMode, setRgbnMode] = useState<RgbnMode>('RGB');
  // Chỉ ảnh hưởng hiển thị; ảnh gốc đưa vào nhận diện giữ nguyên.
  const [sharpenPercent, setSharpenPercent] = useState<number>(() =>
    typeof savedPrefs?.sharpenPercent === 'number' ? savedPrefs.sharpenPercent : DEFAULT_SHARPEN_PERCENT,
  );
  const [pixelZoom, setPixelZoom] = useState<boolean>(() => Boolean(savedPrefs?.pixelZoom));
  const [displayLabels, setDisplayLabels] = useState<boolean>(true);
  const [hideAllBoxes, setHideAllBoxes] = useState<boolean>(false);
  const [drawSquares, setDrawSquares] = useState<boolean>(false);
  const [displayPopoverOpen, setDisplayPopoverOpen] = useState<boolean>(false);

  // 3.3 Anomaly Setup State
  const [anomalyOpen, setAnomalyOpen] = useState<boolean>(false);
  const [bgModel, setBgModel] = useState<BackgroundRoiModel | null>(null);
  const [bgMargin, setBgMargin] = useState<number>(14);
  const [showMaskPreview, setShowMaskPreview] = useState<boolean>(false);
  const [goodSamples, setGoodSamples] = useState<GoodSample[]>([]);
  const [defectLabel, setDefectLabel] = useState<string>(REJECT_LABEL);
  const [useObb, setUseObb] = useState<boolean>(true);
  const [ignoreEdge, setIgnoreEdge] = useState<boolean>(true);
  const [thresholdMode, setThresholdMode] = useState<'auto' | 'manual'>('auto');
  const [manualSigma, setManualSigma] = useState<number>(4.5);
  const [lastDetection, setLastDetection] = useState<DetectionResult | null>(null);
  const [batchProgress, setBatchProgress] = useState<{
    running: boolean;
    current: number;
    total: number;
    fileName: string;
  } | null>(null);
  const batchCancelRef = useRef(false);

  // Simulation & SVM state
  const [simParams, setSimParams] = useState<SimulationParams>(() => ({
    ...DEFAULT_SIMULATION_PARAMS,
    ...readRoiLimits(savedPrefs?.roiLimits),
  }));
  const roiLimits = useMemo(() => readRoiLimits(simParams), [simParams]);
  const [simModalOpen, setSimModalOpen] = useState<boolean>(false);

  // Tools modals & Batch Undo snapshot
  const [gridModalOpen, setGridModalOpen] = useState<boolean>(false);
  const [statsModalOpen, setStatsModalOpen] = useState<boolean>(false);
  const [batchEditOpen, setBatchEditOpen] = useState<boolean>(false);
  const [cropModalOpen, setCropModalOpen] = useState<boolean>(false);
  const [auditModalOpen, setAuditModalOpen] = useState<boolean>(false);
  const [batchUndoSnapshot, setBatchUndoSnapshot] = useState<ImageFrame[] | null>(null);

  // 3.3 Cloud AI State
  const [aiDrawerOpen, setAiDrawerOpen] = useState<boolean>(false);
  const [aiMode, setAiMode] = useState<'ask' | 'review'>('ask');
  const [hasConfirmedExternalSend, setHasConfirmedExternalSend] = useState<boolean>(false);

  // 3.2 Layout & Bottom Info Bar State
  const [bottomBarVisible, setBottomBarVisible] = useState<boolean>(() =>
    savedPrefs?.bottomBarVisible !== undefined ? Boolean(savedPrefs.bottomBarVisible) : true,
  );
  const [collapsedCols, setCollapsedCols] = useState<{
    props: boolean;
    boxes: boolean;
    files: boolean;
  }>(() => savedPrefs?.collapsedCols ?? { props: false, boxes: false, files: false });
  const [showZoomOverlay, setShowZoomOverlay] = useState<boolean>(true);
  const [fileFilter, setFileFilter] = useState<string>('');

  // Status bar & utility sheets
  const [statusMessage, setStatusMessage] = useState<string>(
    'HPLabel 3.3 sẵn sàng · Toàn bộ công cụ Mẫu lạ, Mô phỏng/SVM, Xem lưới, Thống kê & Rà soát C# 3.3 đã hoạt động',
  );
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number } | null>(null);
  const [zoomPercent, setZoomPercent] = useState<number>(100);
  const [zoomTrigger, setZoomTrigger] = useState<
    { type: 'in' | 'out' | 'fit' | 'actual'; seq: number } | undefined
  >(undefined);

  const [gradePickerOpen, setGradePickerOpen] = useState(false);
  const [goodSamplesModalOpen, setGoodSamplesModalOpen] = useState(false);
  const [exportSheetOpen, setExportSheetOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [benchmarkOpen, setBenchmarkOpen] = useState(false);
  const [pcModalOpen, setPcModalOpen] = useState(false);

  // PC Desktop PWA & Local Folder state
  const isOnline = useOnlineStatus();
  const pwa = usePWAInstall();
  const [pcDirHandle, setPcDirHandle] = useState<PcDirectoryHandleLike | null>(null);
  const [connectedFolderName, setConnectedFolderName] = useState<string | null>(null);
  const [pcLayout, setPcLayout] = useState<PcFolderLayout>({ imageSubdir: null, labelSubdir: null });
  // Tự lưu: ảnh đã có nhãn được ghi ra ổ đĩa ngay sau khi sửa (nhớ giữa các lần mở app).
  const [autoSaveLabeled, setAutoSaveLabeled] = useState<boolean>(() => Boolean(savedPrefs?.autoSaveLabeled));
  const autoSaveBusyRef = useRef(false);
  const pcSaveBackupRef = useRef<PcSaveBackupSession | null>(null);
  // Bản .exe: thư mục ảnh trên ổ đĩa (đường dẫn thật), giống bản HPLabel gốc.
  const [diskWs, setDiskWs] = useState<DiskWorkspace | null>(null);
  const [diskModalOpen, setDiskModalOpen] = useState(false);
  const [diskProgress, setDiskProgress] = useState<{ done: number; total: number } | null>(null);
  const [recentDiskDirs, setRecentDiskDirs] = useState<DiskWorkspace[]>(() => readRecentDiskDirs());

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  useEffect(() => {
    try {
      localStorage.setItem(
        UI_PREFS_KEY,
        JSON.stringify({
          darkMode,
          bottomBarVisible,
          collapsedCols,
          sharpenPercent,
          pixelZoom,
          autoMarkKind,
          autoMarkRejectLabel: autoMarkRejectChoice,
          autoSaveLabeled,
          roiLimits,
        }),
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [
    darkMode,
    bottomBarVisible,
    collapsedCols,
    sharpenPercent,
    pixelZoom,
    autoMarkKind,
    autoMarkRejectChoice,
    autoSaveLabeled,
    roiLimits,
  ]);

  const filteredFrames = useMemo(
    () =>
      frames.filter((f) => f.name.toLowerCase().includes(fileFilter.trim().toLowerCase())),
    [frames, fileFilter],
  );

  const activeFrameIndex = frames.findIndex((f) => f.id === activeFrameId);
  const activeFrame = frames[activeFrameIndex] ?? frames[0] ?? null;

  const selectedBox = useMemo(
    () => activeFrame?.boxes.find((b) => b.id === selectedBoxId) ?? null,
    [activeFrame, selectedBoxId],
  );

  const modelStats = useMemo(() => calibrateGoodSampleModel(goodSamples), [goodSamples]);

  const goodSamplesOnFrame = useMemo(() => {
    if (!anomalyOpen || !activeFrame) return [];
    return goodSamples.filter((s) => s.imageId === activeFrame.id);
  }, [anomalyOpen, activeFrame, goodSamples]);

  const activeSegmentation = useMemo(() => {
    if (!activeFrame || !activeFrame.rgba) return null;
    if (!showMaskPreview && toolMode !== 'pickGoodSample' && toolMode !== 'quickClick') {
      return null;
    }
    return segmentImage(activeFrame.rgba, activeFrame.width, activeFrame.height, bgModel, {
      ignoreEdge,
      limits: roiLimits,
    });
  }, [activeFrame, bgModel, ignoreEdge, showMaskPreview, toolMode, roiLimits]);

  const maskPreviewRgba = useMemo(() => {
    if (!showMaskPreview || !activeSegmentation || !activeFrame) return null;
    return buildMaskPreviewRgba(activeSegmentation, activeFrame.width, activeFrame.height);
  }, [showMaskPreview, activeSegmentation, activeFrame]);

  // Hoàn tác / làm lại (Ctrl+Z / Ctrl+Y) cho mọi thay đổi khung nhãn.
  const framesRef = useRef(frames);
  framesRef.current = frames;
  const undoStackRef = useRef<UndoEntry[]>([]);
  const redoStackRef = useRef<UndoEntry[]>([]);
  const [historyInfo, setHistoryInfo] = useState<{ undo: string | null; redo: string | null }>({
    undo: null,
    redo: null,
  });

  const refreshHistoryInfo = useCallback(() => {
    const u = undoStackRef.current;
    const r = redoStackRef.current;
    setHistoryInfo({
      undo: u.length ? u[u.length - 1].label : null,
      redo: r.length ? r[r.length - 1].label : null,
    });
  }, []);

  /** Ghi lại trạng thái khung hiện tại trước một thao tác sửa nhãn. */
  const pushUndo = useCallback(
    (label: string) => {
      undoStackRef.current.push({ label, snapshot: snapshotBoxes(framesRef.current) });
      if (undoStackRef.current.length > UNDO_LIMIT) undoStackRef.current.shift();
      redoStackRef.current = [];
      refreshHistoryInfo();
    },
    [refreshHistoryInfo],
  );

  const clearHistory = useCallback(() => {
    undoStackRef.current = [];
    redoStackRef.current = [];
    refreshHistoryInfo();
  }, [refreshHistoryInfo]);

  const restoreSnapshot = useCallback((snap: BoxSnapshot) => {
    const next = framesRef.current.map((f) => {
      const s = snap.get(f.id);
      if (!s || s.boxes === f.boxes) return f;
      return { ...f, boxes: s.boxes, dirty: true };
    });
    framesRef.current = next;
    setFrames(next);
    setSelectedBoxId(null);
  }, []);

  const handleUndo = useCallback(() => {
    const entry = undoStackRef.current.pop();
    if (!entry) {
      setStatusMessage('Không còn thao tác nào để hoàn tác.');
      return;
    }
    redoStackRef.current.push({ label: entry.label, snapshot: snapshotBoxes(framesRef.current) });
    restoreSnapshot(entry.snapshot);
    refreshHistoryInfo();
    setStatusMessage(`Đã hoàn tác: ${entry.label} (Ctrl+Y để làm lại).`);
  }, [restoreSnapshot, refreshHistoryInfo]);

  const handleRedo = useCallback(() => {
    const entry = redoStackRef.current.pop();
    if (!entry) {
      setStatusMessage('Không còn thao tác nào để làm lại.');
      return;
    }
    undoStackRef.current.push({ label: entry.label, snapshot: snapshotBoxes(framesRef.current) });
    restoreSnapshot(entry.snapshot);
    refreshHistoryInfo();
    setStatusMessage(`Đã làm lại: ${entry.label}.`);
  }, [restoreSnapshot, refreshHistoryInfo]);

  /**
   * Cập nhật một ảnh. Mặc định ghi lại để hoàn tác được; truyền undoLabel = null
   * khi không đổi khung (ví dụ chỉ đánh dấu đã lưu) hoặc đã ghi từ trước (kéo khung, chạy lô).
   */
  const updateFrame = useCallback(
    (
      frameId: string,
      updater: (prev: ImageFrame) => ImageFrame,
      undoLabel: string | null = 'Sửa khung',
    ) => {
      if (undoLabel) pushUndo(undoLabel);
      setFrames((prev) => {
        const next = prev.map((f) => (f.id === frameId ? updater(f) : f));
        framesRef.current = next;
        return next;
      });
    },
    [pushUndo],
  );

  // FIXES C# P1-3: Prev/Next strictly navigates within filteredFrames!
  const goPrevFrame = useCallback(() => {
    const list = filteredFrames.length > 0 ? filteredFrames : frames;
    if (list.length <= 1) return;
    const idx = list.findIndex((f) => f.id === activeFrameId);
    const prevIdx = idx <= 0 ? list.length - 1 : idx - 1;
    setActiveFrameId(list[prevIdx].id);
    setSelectedBoxId(null);
  }, [filteredFrames, frames, activeFrameId]);

  const goNextFrame = useCallback(() => {
    const list = filteredFrames.length > 0 ? filteredFrames : frames;
    if (list.length <= 1) return;
    const idx = list.findIndex((f) => f.id === activeFrameId);
    const nextIdx = idx < 0 || idx >= list.length - 1 ? 0 : idx + 1;
    setActiveFrameId(list[nextIdx].id);
    setSelectedBoxId(null);
  }, [filteredFrames, frames, activeFrameId]);

  const handleUploadImages = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    const loaded: ImageFrame[] = [];
    let failedCount = 0;
    for (const file of Array.from(fileList)) {
      const url = URL.createObjectURL(file);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error(`Không thể đọc tệp ảnh: ${file.name}`));
          el.src = url;
        });
        const c = document.createElement('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        const ctx = c.getContext('2d');
        if (!ctx) continue;
        ctx.drawImage(img, 0, 0);
        const imgData = ctx.getImageData(0, 0, c.width, c.height);
        loaded.push({
          id: `upload-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: file.name,
          width: c.width,
          height: c.height,
          isSynthetic: false,
          rgba: imgData.data,
          boxes: [],
          verified: false,
          dirty: false,
        });
      } catch {
        failedCount++;
      } finally {
        URL.revokeObjectURL(url);
      }
    }

    if (loaded.length > 0) {
      setFrames((prev) => [...loaded, ...prev]);
      clearHistory();
      setActiveFrameId(loaded[0].id);
      setSelectedBoxId(null);
      setStatusMessage(
        failedCount > 0
          ? `Đã nạp ${loaded.length} ảnh mới (${loaded[0].name}) · bỏ qua ${failedCount} tệp không đọc được.`
          : `Đã nạp ${loaded.length} ảnh mới từ máy (${loaded[0].name}).`,
      );
    } else if (failedCount > 0) {
      setStatusMessage(`Không thể đọc ${failedCount} tệp đã chọn. Vui lòng chọn ảnh PNG, JPG hoặc BMP hợp lệ.`);
    }
    e.target.value = '';
  };

  const applyLoadedPcFolder = useCallback((result: PcFolderLoadResult) => {
    setConnectedFolderName(result.folderName);
    setPcDirHandle(result.dirHandle);
    setPcLayout(result.layout);
    if (result.discoveredClasses.length > 0) {
      setClasses(result.discoveredClasses);
    }
    if (result.detectedFormat) {
      setExportFormat(result.detectedFormat);
    }
    if (result.bgModel) {
      setBgModel(result.bgModel);
      setBgMargin(result.bgModel.margin);
    }
    if (result.frames.length > 0) {
      setFrames(result.frames);
      clearHistory();
      setActiveFrameId(result.frames[0].id);
      setSelectedBoxId(null);
      const extras: string[] = [];
      if (result.importedAnnotationCount > 0) {
        extras.push(`đọc sẵn ${result.importedAnnotationCount} tệp nhãn`);
      }
      if (result.bgModel) {
        extras.push('nạp Khung Nền từ simulation.ini');
      }
      if (result.dirHandle) {
        extras.push(`nhãn lưu vào ${describeLabelTarget(result.folderName, result.layout)}`);
      } else {
        extras.push('chỉ đọc (trình duyệt này không cho ghi lại thư mục)');
      }
      const labeledCount = result.frames.filter((f) => f.boxes.length > 0).length;
      setStatusMessage(
        `Đã mở thư mục "${result.folderName}"${
          result.layout.imageSubdir ? ` (ảnh trong ${result.layout.imageSubdir})` : ''
        }: ${result.frames.length} ảnh, ${labeledCount} ảnh đã có nhãn${extras.length ? ` · ${extras.join(' · ')}` : ''}.`,
      );
      setPcModalOpen(false);
    } else {
      setStatusMessage(
        `Thư mục "${result.folderName}" không chứa tệp ảnh PNG, JPG, BMP hoặc WEBP hợp lệ.`,
      );
    }
  }, [clearHistory]);

  const handleOpenPcDirectFolder = useCallback(async () => {
    if (getDiskBridge()) {
      setDiskModalOpen(true);
      return;
    }
    if (!isDirectoryPickerSupported() || isRunningInsideIframe()) {
      folderInputRef.current?.click();
      return;
    }
    try {
      const result = await openLocalPcDirectory(classes);
      applyLoadedPcFolder(result);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      folderInputRef.current?.click();
    }
  }, [classes, applyLoadedPcFolder]);

  const handleOpenDiskWorkspace = useCallback(
    async (ws: DiskWorkspace) => {
      const dirty = framesRef.current.filter((f) => f.dirty && (f.diskPath || pcDirHandle)).length;
      if (dirty > 0 && !window.confirm(`Còn ${dirty} ảnh chưa lưu nhãn. Vẫn mở thư mục khác?`)) return;
      const onProgress = (done: number, total: number) => setDiskProgress({ done, total });
      let res = await openDiskWorkspace(ws, classes, onProgress);
      // Chọn thư mục cha (chứa IMAGE\\) mà quên bật quét đa cấp: tự quét đa cấp như cấu trúc image\\ + label\\.
      if (res.frames.length === 0 && !ws.multilevel) {
        res = await openDiskWorkspace({ ...ws, multilevel: true }, classes, onProgress);
      }
      setDiskProgress(null);
      if (res.frames.length === 0) {
        throw new Error(
          `Không tìm thấy ảnh PNG, JPG, BMP, WEBP, TIFF trong ${ws.imageDir}` +
            (ws.multilevel ? '.' : '. Nếu ảnh nằm trong thư mục con (image\\), hãy bật "Quét thư mục đa cấp".'),
        );
      }
      setDiskWs(res.workspace);
      setRecentDiskDirs(rememberDiskDir(res.workspace));
      setPcDirHandle(null);
      setConnectedFolderName(res.workspace.imageDir);
      setClasses(res.classes);
      if (res.detectedFormat) setExportFormat(res.detectedFormat);
      if (res.bgModel) {
        setBgModel(res.bgModel);
        setBgMargin(res.bgModel.margin);
      }
      setFrames(res.frames);
      framesRef.current = res.frames;
      clearHistory();
      setActiveFrameId(res.frames[0].id);
      setSelectedBoxId(null);
      const labeled = res.frames.filter((f) => f.boxes.length > 0).length;
      setStatusMessage(
        `Đã mở ${res.workspace.imageDir}: ${res.frames.length} ảnh, ${labeled} ảnh đã có nhãn` +
          (res.skippedCount > 0 ? `, bỏ qua ${res.skippedCount} tệp lỗi` : '') +
          ` · nhãn lưu vào ${describeDiskLabelTarget(res.workspace)}.`,
      );
      setDiskModalOpen(false);
      setPcModalOpen(false);
    },
    [classes, clearHistory, pcDirHandle],
  );

  /** Ctrl+R: đổi thư mục lưu nhãn (như bản gốc). Không còn ảnh chưa lưu thì nạp lại nhãn từ thư mục mới. */
  const handleChangeLabelDir = useCallback(async () => {
    const bridge = getDiskBridge();
    if (!bridge?.selectDirectory || !diskWs) {
      setStatusMessage('Đổi thư mục lưu nhãn chỉ có ở bản .exe, sau khi mở thư mục bằng nút "Thư mục".');
      return;
    }
    const picked = await bridge.selectDirectory({
      title: 'Chọn thư mục lưu nhãn',
      defaultPath: diskWs.labelDir ?? diskWs.imageDir,
    });
    if (!picked) return;
    const next: DiskWorkspace = { ...diskWs, labelDir: picked, labelTarget: picked };
    const dirty = framesRef.current.filter((f) => f.dirty).length;
    if (dirty === 0) {
      try {
        await handleOpenDiskWorkspace(next);
        return;
      } catch (err) {
        setStatusMessage(err instanceof Error ? err.message : 'Không nạp được thư mục nhãn mới.');
        return;
      }
    }
    setDiskWs(next);
    setRecentDiskDirs(rememberDiskDir(next));
    setStatusMessage(`Nhãn sẽ lưu vào ${picked}. Còn ${dirty} ảnh chưa lưu: bấm Lưu hết để ghi vào thư mục mới.`);
  }, [diskWs, handleOpenDiskWorkspace]);

  const handleFolderInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    try {
      const result = await loadFilesFromFolderInput(fileList, classes);
      applyLoadedPcFolder(result);
    } catch {
      setStatusMessage('Không thể đọc thư mục ảnh đã chọn.');
    } finally {
      e.target.value = '';
    }
  };

  const canDirectSave = Boolean(diskWs || pcDirHandle);
  const labelTargetText = diskWs
    ? describeDiskLabelTarget(diskWs)
    : pcDirHandle
      ? describeLabelTarget(pcDirHandle.name, pcLayout)
      : '';

  /** Ghi nhãn một ảnh ra ổ đĩa: đường dẫn thật (bản .exe) hoặc thư mục đã nối (trình duyệt). */
  const writeFrameLabel = useCallback(
    async (frame: ImageFrame): Promise<string> => {
      if (diskWs && frame.diskPath) return saveFrameToDisk(frame, diskWs, exportFormat, classes);
      if (pcDirHandle) {
        const labelDir = await getLabelDirectory(pcDirHandle, pcLayout);
        if (pcSaveBackupRef.current?.root !== pcDirHandle) {
          pcSaveBackupRef.current = createPcSaveBackupSession(pcDirHandle);
        }
        return saveAnnotationToPcDirectory(labelDir, frame, exportFormat, classes, pcSaveBackupRef.current);
      }
      throw new Error('Chưa mở thư mục ảnh trên ổ đĩa.');
    },
    [diskWs, pcDirHandle, pcLayout, exportFormat, classes],
  );

  /** Bỏ dấu "chưa lưu" cho các ảnh vừa ghi, nếu khung không đổi trong lúc đang ghi. */
  const markFramesSaved = useCallback((saved: Map<string, { boxes: ImageFrame['boxes']; path: string }>) => {
    if (saved.size === 0) return;
    setFrames((prev) => {
      const next = prev.map((f) => {
        const s = saved.get(f.id);
        if (!s) return f;
        return {
          ...f,
          hasLabelFile: true,
          annotationPath: f.diskPath ? s.path : f.annotationPath,
          dirty: f.boxes === s.boxes ? false : f.dirty,
        };
      });
      framesRef.current = next;
      return next;
    });
  }, []);

  const handleSaveActiveFrame = useCallback(async () => {
    if (!activeFrame) return;
    if (!canDirectSave) {
      setExportSheetOpen(true);
      return;
    }
    try {
      const savedName = await writeFrameLabel(activeFrame);
      markFramesSaved(new Map([[activeFrame.id, { boxes: activeFrame.boxes, path: savedName }]]));
      setStatusMessage(diskWs ? `Đã lưu nhãn: ${savedName}` : `Đã lưu ${savedName} vào ${labelTargetText}.`);
    } catch {
      setStatusMessage('Không thể ghi trực tiếp vào thư mục PC. Đã mở bảng Xuất nhãn dự phòng.');
      setExportSheetOpen(true);
    }
  }, [activeFrame, canDirectSave, writeFrameLabel, markFramesSaved, diskWs, labelTargetText]);

  /**
   * Ghi ra ổ đĩa mọi ảnh đã có nhãn mà chưa lưu. Ảnh chưa có nhãn bị bỏ qua; ảnh vốn có tệp nhãn
   * mà nay đã xóa hết khung thì vẫn ghi để tệp trên ổ đĩa không còn khung cũ.
   */
  const saveLabeledFrames = useCallback(
    async (opts: { onlyDirty: boolean; quiet: boolean }): Promise<number> => {
      if (!canDirectSave || autoSaveBusyRef.current) return 0;
      const todo = framesRef.current.filter(
        (f) =>
          !f.isSynthetic &&
          (f.boxes.length > 0 || f.hasLabelFile) &&
          (!opts.onlyDirty || f.dirty),
      );
      if (todo.length === 0) {
        if (!opts.quiet) setStatusMessage('Không có ảnh đã có nhãn nào cần lưu.');
        return 0;
      }
      autoSaveBusyRef.current = true;
      let saved = 0;
      let failed = 0;
      const savedById = new Map<string, { boxes: ImageFrame['boxes']; path: string }>();
      try {
        for (const f of todo) {
          try {
            const path = await writeFrameLabel(f);
            savedById.set(f.id, { boxes: f.boxes, path });
            saved++;
          } catch {
            failed++;
          }
        }
      } finally {
        autoSaveBusyRef.current = false;
      }
      markFramesSaved(savedById);
      const where = labelTargetText;
      if (failed > 0) {
        setStatusMessage(`Tự lưu: ghi được ${saved} ảnh, lỗi ${failed} ảnh khi ghi vào ${where}.`);
      } else if (!opts.quiet || saved > 1) {
        setStatusMessage(`Đã lưu nhãn ${saved} ảnh vào ${where}.`);
      }
      return saved;
    },
    [canDirectSave, writeFrameLabel, markFramesSaved, labelTargetText],
  );

  const handleSaveAllLabeled = useCallback(() => {
    if (!canDirectSave) {
      setStatusMessage('Mở thư mục ảnh bằng nút "Thư mục" (bản .exe hoặc Chrome/Edge) để lưu thẳng ra ổ đĩa.');
      return;
    }
    void saveLabeledFrames({ onlyDirty: false, quiet: false });
  }, [canDirectSave, saveLabeledFrames]);

  const handleToggleAutoSave = useCallback(() => {
    setAutoSaveLabeled((on) => {
      const next = !on;
      if (next && !canDirectSave) {
        setStatusMessage('Đã bật Tự lưu. Mở thư mục ảnh bằng nút "Thư mục" để bắt đầu ghi nhãn ra ổ đĩa.');
      } else {
        setStatusMessage(
          next
            ? 'Đã bật Tự lưu: ảnh đã có nhãn được ghi ra ổ đĩa ngay sau mỗi lần sửa.'
            : 'Đã tắt Tự lưu. Bấm Ctrl+S để lưu ảnh đang xem, Ctrl+Shift+S để lưu mọi ảnh đã có nhãn.',
        );
      }
      return next;
    });
  }, [canDirectSave]);

  // Tự lưu: chờ người dùng ngừng sửa 0,8 giây rồi ghi các ảnh đã có nhãn còn chưa lưu.
  useEffect(() => {
    if (!autoSaveLabeled || !canDirectSave) return;
    if (!frames.some((f) => f.dirty && (f.boxes.length > 0 || f.hasLabelFile))) return;
    const t = window.setTimeout(() => {
      void saveLabeledFrames({ onlyDirty: true, quiet: true });
    }, 800);
    return () => window.clearTimeout(t);
  }, [frames, autoSaveLabeled, canDirectSave, saveLabeledFrames]);

  // Tự lưu khi chuyển sang ảnh khác (như bản gốc), không chờ hết 0,8 giây.
  const prevActiveIdRef = useRef(activeFrameId);
  useEffect(() => {
    if (prevActiveIdRef.current === activeFrameId) return;
    prevActiveIdRef.current = activeFrameId;
    if (autoSaveLabeled && canDirectSave) void saveLabeledFrames({ onlyDirty: true, quiet: true });
  }, [activeFrameId, autoSaveLabeled, canDirectSave, saveLabeledFrames]);

  // Bản .exe: báo số ảnh chưa lưu để hỏi khi thoát ("Lưu và thoát / Thoát không lưu / Hủy"), như bản gốc.
  // Tự lưu đang bật thì thoát là tự ghi, không hỏi. Chỉ tính ảnh cần ghi (đã có nhãn hoặc đã có tệp nhãn).
  const needsSave = (f: ImageFrame) => f.dirty && !f.isSynthetic && (f.boxes.length > 0 || Boolean(f.hasLabelFile));
  const unsavedDiskCount = canDirectSave ? frames.filter(needsSave).length : 0;
  useEffect(() => {
    window.hplabelDesktop?.setDirtyCount?.(unsavedDiskCount);
  }, [unsavedDiskCount]);
  useEffect(() => {
    window.hplabelDesktop?.setAutoSave?.(autoSaveLabeled && canDirectSave);
  }, [autoSaveLabeled, canDirectSave]);
  // Trình duyệt không chờ ghi được khi đóng tab: còn ảnh chưa lưu thì hỏi trước khi rời trang.
  useEffect(() => {
    if (window.hplabelDesktop?.setDirtyCount || unsavedDiskCount === 0) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsavedDiskCount]);
  useEffect(
    () =>
      window.hplabelDesktop?.onSaveBeforeClose?.(async () => {
        const pending = framesRef.current.filter(
          (f) => f.dirty && !f.isSynthetic && (f.boxes.length > 0 || Boolean(f.hasLabelFile)),
        );
        for (const f of pending) {
          try {
            await writeFrameLabel(f);
          } catch {
            setStatusMessage(`Không lưu được nhãn ảnh ${f.name}. Chưa thoát để bạn kiểm tra.`);
            return false;
          }
        }
        return true;
      }),
    [writeFrameLabel],
  );

  const handleSaveSimulationIniToPc = useCallback(async () => {
    if (!pcDirHandle || !bgModel) return;
    try {
      await saveSimulationIniToPcDirectory(pcDirHandle, bgModel);
      setStatusMessage(`Đã ghi simulation.ini (Khung Nền 6 kênh) vào "${pcDirHandle.name}".`);
    } catch {
      setStatusMessage('Không thể ghi tệp simulation.ini vào thư mục PC.');
    }
  }, [pcDirHandle, bgModel]);

  // Step 1: Finish drawing Khung Nền (stores raw 0.5-99.5% bounds; changing margin never re-samples wrong frame!)
  const handleFinishBgRoi = useCallback(
    (rect: Rect) => {
      if (!activeFrame || !activeFrame.rgba) return;
      if (rect.w < 8 || rect.h < 8) {
        setStatusMessage('Khung Nền cần tối thiểu 8×8 px. Kéo khung lớn hơn trên băng tải trống.');
        return;
      }
      try {
        const model = learnBackgroundModel(
          activeFrame.rgba,
          activeFrame.width,
          activeFrame.height,
          rect,
          bgMargin,
          activeFrame.id,
        );
        setBgModel(model);
        setToolMode('select');
        setStatusMessage(
          `Đã học Khung Nền 6 kênh (${model.roi.w}×${model.roi.h} px, biên ±${model.margin}). Chỉnh biên an toàn không bị học nhầm khi chuyển ảnh.`,
        );
      } catch (err) {
        setStatusMessage(err instanceof Error ? err.message : 'Lỗi học Khung Nền.');
      }
    },
    [activeFrame, bgMargin],
  );

  const handleChangeBgMargin = useCallback((nextMargin: number) => {
    setBgMargin(nextMargin);
    setBgModel((prev) => (prev ? { ...prev, margin: nextMargin } : null));
  }, []);

  /** Trả về Khung Nền hiện có; nếu chưa có thì tự học từ tối đa 24 ảnh đang mở. */
  const ensureBgModel = useCallback((): BackgroundRoiModel | null => {
    if (bgModel) return bgModel;
    const sources = beltSourceFrames(framesRef.current);
    if (sources.length === 0) return null;
    try {
      const model = autoLearnBackgroundModel(sources, { margin: bgMargin, maxFrames: 24 });
      setBgModel(model);
      return model;
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Không học được nền băng tải tự động.');
      return null;
    }
  }, [bgModel, bgMargin]);

  // Step 2: Pick Good Sample
  const handlePickGoodSample = useCallback(
    (region: Rect) => {
      if (!activeFrame || !activeFrame.rgba) return;
      const seg =
        activeSegmentation ??
        segmentImage(activeFrame.rgba, activeFrame.width, activeFrame.height, bgModel, {
          ignoreEdge,
          limits: roiLimits,
        });
      const picked = pickObjectInRegion(seg, activeFrame.rgba, activeFrame.width, activeFrame.height, region);
      if (!picked) {
        setStatusMessage('Không tìm thấy hạt tiền cảnh tại vùng vừa chọn.');
        return;
      }
      const duplicate = goodSamples.some(
        (s) => s.imageId === activeFrame.id && computeIoU(s.rect, picked.rect) > 0.5,
      );
      if (duplicate) {
        setStatusMessage('Mẫu Tốt này đã được học trước đó (trùng IoU > 0,5).');
        return;
      }
      const thumb = cropRegionToDataUrl(
        activeFrame.rgba,
        activeFrame.width,
        activeFrame.height,
        picked.rect,
        1.5,
      );
      setGoodSamples((prev) => [
        ...prev,
        {
          id: `gs-${Date.now()}-${prev.length + 1}`,
          index: prev.length + 1,
          imageId: activeFrame.id,
          rect: picked.rect,
          centroid: picked.centroid,
          features: picked.features,
          thumbnailDataUrl: thumb,
        },
      ]);
      setStatusMessage(
        `Đã học mẫu Tốt #${goodSamples.length + 1} (chỉ dùng để học, không xuất nhãn).`,
      );
    },
    [activeFrame, activeSegmentation, bgModel, ignoreEdge, goodSamples, roiLimits],
  );

  const closeGradePicker = useCallback(() => setGradePickerOpen(false), []);

  /** Thêm các hạt Tốt (đã lọc trùng IoU > 0,5) vào danh sách mẫu; trả về số mẫu thêm được. */
  const appendGoodCandidates = (
    list: GoodSample[],
    frame: ImageFrame & { rgba: Uint8ClampedArray },
    cands: SegmentedObject[],
    limit = Infinity,
  ): number => {
    let added = 0;
    for (const cand of cands) {
      if (added >= limit) break;
      if (list.some((s) => s.imageId === frame.id && computeIoU(s.rect, cand.rect) > 0.5)) continue;
      list.push({
        id: `gs-${frame.id}-${cand.id}-${Date.now()}-${list.length}`,
        index: list.length + 1,
        imageId: frame.id,
        rect: cand.rect,
        centroid: cand.centroid,
        features: cand.features,
        thumbnailDataUrl: cropRegionToDataUrl(frame.rgba, frame.width, frame.height, cand.rect, 1.5),
      });
      added++;
    }
    return added;
  };

  // Học mọi hạt Tốt trên ảnh hiện tại (lọc trùng IoU > 0,5; bỏ hạt nằm trong khung lỗi đã gán)
  const handleLearnAllGoodOnCurrent = useCallback(() => {
    if (!activeFrame || !activeFrame.rgba) return;
    const model = ensureBgModel();
    if (!model) {
      setStatusMessage('Chưa học được nền băng tải. Hãy bấm "Tự học" ở Bước 1 hoặc vẽ Khung Nền.');
      return;
    }
    const cands = pickGoodSampleCandidates(activeFrame as ImageFrame & { rgba: Uint8ClampedArray }, model, activeFrame.boxes, GOOD_LABEL, { ignoreEdge, limits: roiLimits });
    const nextList = [...goodSamples];
    const added = appendGoodCandidates(nextList, activeFrame as ImageFrame & { rgba: Uint8ClampedArray }, cands);
    setGoodSamples(nextList);
    setStatusMessage(
      added > 0
        ? `Đã học thêm ${added} mẫu Tốt từ ${activeFrame.name} (tổng ${nextList.length} mẫu, đã bỏ hạt trong khung lỗi).`
        : `Không có hạt Tốt mới trên ${activeFrame.name} (đã có trong bộ mẫu hoặc nằm trong khung lỗi).`,
    );
  }, [activeFrame, ensureBgModel, ignoreEdge, goodSamples, roiLimits]);

  // Học mẫu Tốt từ nhiều ảnh đã gán nhãn: người dùng chỉ đóng khung tạp chất, nên hạt ngoài khung là hạt Tốt.
  const handleAutoLearnGood = useCallback(async () => {
    const model = ensureBgModel();
    if (!model) {
      setStatusMessage('Chưa có ảnh nào để học. Hãy mở thư mục ảnh trước.');
      return;
    }
    const loaded = framesRef.current.filter((f) => f.rgba) as (ImageFrame & { rgba: Uint8ClampedArray })[];
    const labeled = loaded.filter((f) => f.boxes.some((b) => b.label !== GOOD_LABEL));
    const pool = labeled.length > 0 ? labeled : loaded;
    const MAX_IMAGES = 12;
    const MAX_SAMPLES = 80;
    const step = Math.max(1, pool.length / MAX_IMAGES);
    const chosen: typeof pool = [];
    for (let i = 0; i < pool.length && chosen.length < MAX_IMAGES; i += step) chosen.push(pool[Math.floor(i)]);
    const perImage = Math.max(3, Math.ceil(MAX_SAMPLES / Math.max(1, chosen.length)));
    const nextList = [...goodSamples];
    let added = 0;
    for (let i = 0; i < chosen.length; i++) {
      const f = chosen[i];
      setBatchProgress({ running: true, current: i + 1, total: chosen.length, fileName: f.name });
      await new Promise((r) => setTimeout(r, 30));
      const cands = pickGoodSampleCandidates(f, model, f.boxes, GOOD_LABEL, { ignoreEdge, limits: roiLimits });
      added += appendGoodCandidates(nextList, f, cands, Math.min(perImage, MAX_SAMPLES - added));
      if (added >= MAX_SAMPLES) break;
    }
    setBatchProgress(null);
    setGoodSamples(nextList);
    const note =
      labeled.length > 0
        ? `từ ${chosen.length} ảnh đã gán nhãn`
        : `từ ${chosen.length} ảnh (chưa ảnh nào có khung lỗi, nên coi mọi hạt là Tốt; hãy soát lại)`;
    setStatusMessage(
      added > 0
        ? `Đã học ${added} mẫu Tốt ${note}, tổng ${nextList.length} mẫu. Giờ có thể bấm "Phát hiện".`
        : 'Không tìm thấy hạt Tốt mới để học.',
    );
  }, [ensureBgModel, goodSamples, ignoreEdge, roiLimits]);

  // Step 3: Anomaly Detection
  const handleDetectCurrent = useCallback(() => {
    if (!activeFrame || !activeFrame.rgba) return;
    if (goodSamples.length < 10) {
      setStatusMessage('Cần ít nhất 10 mẫu Tốt. Hãy bấm "Học mẫu Tốt từ các ảnh đã gán nhãn" ở Bước 2.');
      return;
    }
    const bgModel = ensureBgModel();
    if (!bgModel) return;
    const trimmedLabel = defectLabel.trim() || REJECT_LABEL;
    if (!classes.includes(trimmedLabel)) {
      setClasses((prev) => [...prev, trimmedLabel]);
    }
    try {
      const result = runAnomalyDetection({
        imageId: activeFrame.id,
        rgba: activeFrame.rgba,
        width: activeFrame.width,
        height: activeFrame.height,
        bgModel,
        goodSamples,
        existingBoxes: activeFrame.boxes,
        defectLabel: trimmedLabel,
        useObb,
        ignoreEdge,
        thresholdMode,
        manualSigma,
      });
      setLastDetection(result);
      if (result.newBoxes.length > 0) {
        updateFrame(activeFrame.id, (prev) => ({
          ...prev,
          boxes: [...prev.boxes, ...result.newBoxes],
          dirty: true,
        }));
        setSelectedBoxId(result.newBoxes[0].id);
      }
      setStatusMessage(
        `Phát hiện ${result.newBoxes.length} mẫu lỗi (${trimmedLabel}) trên ${activeFrame.name} · Ngưỡng ${result.thresholdUsed.toFixed(2)}σ · Bỏ ${result.rejectedEdgeCount} vật chạm mép.`,
      );
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Lỗi phát hiện mẫu khác thường.');
    }
  }, [
    ensureBgModel,
    activeFrame,
    bgModel,
    defectLabel,
    classes,
    goodSamples,
    useObb,
    ignoreEdge,
    thresholdMode,
    manualSigma,
    updateFrame,
  ]);

  const handleDetectBatch = useCallback(async () => {
    if (goodSamples.length < 10) {
      setStatusMessage('Cần ít nhất 10 mẫu Tốt. Hãy bấm "Học mẫu Tốt từ các ảnh đã gán nhãn" ở Bước 2.');
      return;
    }
    const bgModel = ensureBgModel();
    if (!bgModel) return;
    batchCancelRef.current = false;
    const trimmedLabel = defectLabel.trim() || REJECT_LABEL;
    if (!classes.includes(trimmedLabel)) {
      setClasses((prev) => [...prev, trimmedLabel]);
    }
    let totalNew = 0;
    pushUndo('Phát hiện mẫu lạ toàn bộ ảnh');
    for (let i = 0; i < frames.length; i++) {
      if (batchCancelRef.current) break;
      const f = frames[i];
      setBatchProgress({ running: true, current: i + 1, total: frames.length, fileName: f.name });
      await new Promise((r) => setTimeout(r, 80));
      if (batchCancelRef.current) break;
      if (!f.rgba) continue;
      const res = runAnomalyDetection({
        imageId: f.id,
        rgba: f.rgba,
        width: f.width,
        height: f.height,
        bgModel,
        goodSamples,
        existingBoxes: f.boxes,
        defectLabel: trimmedLabel,
        useObb,
        ignoreEdge,
        thresholdMode,
        manualSigma,
      });
      totalNew += res.newBoxes.length;
      if (res.newBoxes.length > 0) {
        updateFrame(
          f.id,
          (prev) => ({
            ...prev,
            boxes: [...prev.boxes, ...res.newBoxes],
            dirty: true,
          }),
          null,
        );
      }
      if (f.id === activeFrameId) setLastDetection(res);
    }
    setBatchProgress(null);
    setStatusMessage(
      batchCancelRef.current
        ? `Đã dừng phát hiện hàng loạt (thêm ${totalNew} khung lỗi).`
        : `Hoàn tất quét ${frames.length} ảnh: phát hiện tổng cộng ${totalNew} khung lỗi (${trimmedLabel}).`,
    );
  }, [
    ensureBgModel,
    bgModel,
    goodSamples,
    defectLabel,
    classes,
    frames,
    useObb,
    ignoreEdge,
    thresholdMode,
    manualSigma,
    updateFrame,
    pushUndo,
    activeFrameId,
  ]);

  // Box operations
  const handleUpdateBox = useCallback(
    (updated: AnnotationBox, undoLabel: string | null = 'Sửa khung') => {
      if (!activeFrame) return;
      updateFrame(
        activeFrame.id,
        (prev) => ({
          ...prev,
          boxes: prev.boxes.map((b) => (b.id === updated.id ? updated : b)),
          dirty: true,
        }),
        undoLabel,
      );
    },
    [activeFrame, updateFrame],
  );

  const handleCreateRectBox = useCallback(
    (rect: Rect, asObb: boolean) => {
      if (!activeFrame) return;
      const label = useDefaultLabel ? defaultLabel : classes[0] || GOOD_LABEL;
      const box: AnnotationBox = {
        id: `box-${Date.now().toString(36)}`,
        label,
        rect,
        obb: asObb
          ? [
              [rect.x, rect.y],
              [rect.x + rect.w, rect.y],
              [rect.x + rect.w, rect.y + rect.h],
              [rect.x, rect.y + rect.h],
            ]
          : undefined,
        angleDeg: asObb ? 0 : undefined,
        source: 'manual',
        visible: true,
      };
      updateFrame(activeFrame.id, (prev) => ({
        ...prev,
        boxes: [...prev.boxes, box],
        dirty: true,
      }));
      setSelectedBoxId(box.id);
      setStatusMessage(`Đã tạo khung ${label} (${rect.w}×${rect.h} px).`);
    },
    [activeFrame, useDefaultLabel, defaultLabel, classes, updateFrame],
  );

  const handleQuickClick = useCallback(
    (x: number, y: number) => {
      if (!activeFrame || !activeFrame.rgba) return;
      const seg =
        activeSegmentation ??
        segmentImage(activeFrame.rgba, activeFrame.width, activeFrame.height, bgModel, {
          ignoreEdge,
          limits: roiLimits,
        });
      const hit = pickObjectInRegion(seg, activeFrame.rgba, activeFrame.width, activeFrame.height, {
        x,
        y,
        w: 2,
        h: 2,
      });
      if (!hit) {
        setStatusMessage('Không tách được vật thể tại điểm nhấp (Q).');
        return;
      }
      const label = useDefaultLabel ? defaultLabel : classes[0] || GOOD_LABEL;
      const box: AnnotationBox = {
        id: `quick-${Date.now().toString(36)}`,
        label,
        rect: hit.rect,
        obb: useObb ? hit.obb : undefined,
        angleDeg: useObb ? Number(hit.angleDeg.toFixed(1)) : undefined,
        source: 'quick',
        visible: true,
      };
      updateFrame(activeFrame.id, (prev) => ({
        ...prev,
        boxes: [...prev.boxes, box],
        dirty: true,
      }));
      setSelectedBoxId(box.id);
      setStatusMessage(
        `Nhấp tạo khung (Q) thành công cho vật tại (${Math.round(hit.centroid.x)}, ${Math.round(hit.centroid.y)}).`,
      );
    },
    [activeFrame, activeSegmentation, bgModel, ignoreEdge, useDefaultLabel, defaultLabel, useObb, updateFrame, roiLimits],
  );

  const handleAddFeaturePoint = useCallback(
    (boxId: string, x: number, y: number) => {
      if (!activeFrame) return;
      const target = activeFrame.boxes.find((b) => b.id === boxId);
      if (!target) return;
      const res = addFeaturePoint(target, x, y, maxXyPoints);
      if (!res.ok) {
        setStatusMessage(res.reason);
        return;
      }
      handleUpdateBox(res.box);
      setStatusMessage(
        `Đã chấm điểm XY #${res.box.featurePoints?.length ?? 1} (${Math.round(x)}, ${Math.round(y)}) trong khung ${target.label}.`,
      );
    },
    [activeFrame, maxXyPoints, handleUpdateBox],
  );

  const handleDuplicateBox = useCallback(
    (boxId: string) => {
      if (!activeFrame) return;
      const orig = activeFrame.boxes.find((b) => b.id === boxId);
      if (!orig) return;
      const shifted = moveBoxClamped(orig, 16, 16, activeFrame.width, activeFrame.height);
      const copy: AnnotationBox = {
        ...shifted,
        id: `dup-${Date.now().toString(36)}`,
        source: 'manual',
      };
      updateFrame(activeFrame.id, (prev) => ({
        ...prev,
        boxes: [...prev.boxes, copy],
        dirty: true,
      }));
      setSelectedBoxId(copy.id);
      setStatusMessage(`Đã nhân bản khung ${orig.label}.`);
    },
    [activeFrame, updateFrame],
  );

  const handleRotateSelectedBox = useCallback(
    (deltaDeg: number) => {
      if (!selectedBox) return;
      const nextAngle = (selectedBox.angleDeg ?? 0) + deltaDeg;
      const rotated = rotateBox(selectedBox, nextAngle);
      handleUpdateBox(rotated);
      setStatusMessage(`Đã xoay khung ${selectedBox.label} tới góc ${rotated.angleDeg}°.`);
    },
    [selectedBox, handleUpdateBox],
  );

  const handleTeachBoxAsGood = useCallback(
    (box: AnnotationBox) => {
      if (!activeFrame || !activeFrame.rgba) return;
      const seg = segmentImage(activeFrame.rgba, activeFrame.width, activeFrame.height, bgModel, {
        ignoreEdge: false,
        limits: roiLimits,
      });
      const obj = pickObjectInRegion(
        seg,
        activeFrame.rgba,
        activeFrame.width,
        activeFrame.height,
        box.rect,
      );
      if (obj) {
        const thumb = cropRegionToDataUrl(
          activeFrame.rgba,
          activeFrame.width,
          activeFrame.height,
          obj.rect,
          1.5,
        );
        setGoodSamples((prev) => [
          ...prev,
          {
            id: `gs-teach-${Date.now()}`,
            index: prev.length + 1,
            imageId: activeFrame.id,
            rect: obj.rect,
            centroid: obj.centroid,
            features: obj.features,
            thumbnailDataUrl: thumb,
          },
        ]);
      }
      updateFrame(activeFrame.id, (prev) => ({
        ...prev,
        boxes: prev.boxes.filter((b) => b.id !== box.id),
        dirty: true,
      }));
      if (selectedBoxId === box.id) setSelectedBoxId(null);
      setStatusMessage('Đã học mẫu báo nhầm làm Mẫu Tốt và xóa khung khỏi ảnh.');
    },
    [activeFrame, bgModel, updateFrame, selectedBoxId, roiLimits],
  );

  // Batch edit with Undo
  const handleExecuteBatchEdit = useCallback(
    (opts: {
      scope: 'all' | 'current';
      action: 'rename' | 'delete';
      sourceLabel: string;
      targetLabel: string;
    }) => {
      const src = opts.sourceLabel.trim();
      const dst = opts.targetLabel.trim();
      if (!src) return 'Vui lòng nhập tên nhãn nguồn.';
      if (opts.action === 'rename' && !dst) return 'Vui lòng nhập tên nhãn mới.';

      setBatchUndoSnapshot(frames.map((f) => ({ ...f, boxes: f.boxes.map((b) => ({ ...b })) })));
      pushUndo(opts.action === 'delete' ? `Xóa hàng loạt nhãn "${src}"` : `Đổi hàng loạt nhãn "${src}"`);
      let affected = 0;

      setFrames((prev) =>
        prev.map((f) => {
          if (opts.scope === 'current' && f.id !== activeFrameId) return f;
          if (opts.action === 'delete') {
            const nextBoxes = f.boxes.filter((b) => {
              if (b.label === src) {
                affected++;
                return false;
              }
              return true;
            });
            return nextBoxes.length !== f.boxes.length
              ? { ...f, boxes: nextBoxes, dirty: true }
              : f;
          }
          let changed = false;
          const nextBoxes = f.boxes.map((b) => {
            if (b.label === src) {
              affected++;
              changed = true;
              return { ...b, label: dst };
            }
            return b;
          });
          return changed ? { ...f, boxes: nextBoxes, dirty: true } : f;
        }),
      );

      if (opts.action === 'rename' && dst && !classes.includes(dst)) {
        setClasses((prev) => [...prev, dst]);
      }

      const summary =
        opts.action === 'delete'
          ? `Đã xóa ${affected} khung mang nhãn "${src}".`
          : `Đã đổi ${affected} khung từ "${src}" sang "${dst}".`;
      setStatusMessage(summary);
      return summary;
    },
    [frames, activeFrameId, classes, pushUndo],
  );

  // ---------- Đánh dấu tự động, tách khung, xóa nhanh (tương đương bản Windows) ----------

  const describeAutoBg = (model: BackgroundRoiModel) => {
    const rails = model.ignoreXRanges ?? [];
    const railText =
      rails.length > 0
        ? `bỏ qua ${rails.length} thành băng tải (${rails.map(([a, b]) => `x ${a}–${b}`).join(', ')})`
        : 'không thấy thành băng tải';
    return `Đã học nền băng tải tự động từ ${model.autoLearnedFrames ?? 0} ảnh, ${railText}.`;
  };

  const handleAutoLearnBg = useCallback(() => {
    const sources = beltSourceFrames(framesRef.current);
    if (sources.length === 0) {
      setStatusMessage('Chưa có ảnh nào để học nền băng tải.');
      return;
    }
    try {
      const model = autoLearnBackgroundModel(sources, { margin: bgMargin, maxFrames: 24 });
      setBgModel(model);
      setToolMode('select');
      setStatusMessage(describeAutoBg(model));
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Không học được nền băng tải tự động.');
    }
  }, [bgMargin]);

  // Nhãn cho đánh dấu tự động. Hạt tốt luôn là "Tot". Hạt phế ưu tiên lớp người dùng chọn,
  // rồi đến lớp lỗi đầu tiên của thư mục (ví dụ "tap_chat"), cuối cùng là "phế".
  const autoMarkRejectOptions = useMemo(() => {
    const opts = classes.filter((c) => c !== GOOD_LABEL);
    return opts.length > 0 ? opts : [REJECT_LABEL];
  }, [classes]);
  // Chưa chọn thì lấy lớp lỗi dùng nhiều nhất trong nhãn đã có của thư mục (ví dụ "tap_chat").
  const mostUsedRejectLabel = useMemo(() => {
    const counts = new Map<string, number>();
    for (const f of frames) {
      for (const b of f.boxes) {
        if (b.label !== GOOD_LABEL) counts.set(b.label, (counts.get(b.label) ?? 0) + 1);
      }
    }
    let best = '';
    let bestCount = 0;
    for (const [label, n] of counts) {
      if (n > bestCount) {
        best = label;
        bestCount = n;
      }
    }
    return best;
  }, [frames]);
  const autoMarkRejectLabel = autoMarkRejectOptions.includes(autoMarkRejectChoice)
    ? autoMarkRejectChoice
    : autoMarkRejectOptions.includes(mostUsedRejectLabel)
      ? mostUsedRejectLabel
      : autoMarkRejectOptions[0];
  const autoMarkLabel = autoMarkKind === 'good' ? GOOD_LABEL : autoMarkRejectLabel;
  const ensureGoodClass = useCallback(() => {
    setClasses((prev) => (prev.includes(autoMarkLabel) ? prev : [...prev, autoMarkLabel]));
  }, [autoMarkLabel]);

  const handleAutoMarkCurrent = useCallback(() => {
    if (!activeFrame || !activeFrame.rgba) return;
    const hadModel = Boolean(bgModel);
    const model = ensureBgModel();
    ensureGoodClass();
    const res = autoMarkFrame(
      { rgba: activeFrame.rgba, width: activeFrame.width, height: activeFrame.height },
      model,
      activeFrame.boxes,
      autoMarkLabel,
      useObb,
      { ignoreEdge, limits: roiLimits, onlyForeign: autoMarkKind === 'reject' },
    );
    if (res.newBoxes.length > 0) {
      updateFrame(
        activeFrame.id,
        (prev) => ({ ...prev, boxes: [...prev.boxes, ...res.newBoxes], dirty: true }),
        `Đánh dấu tự động ${activeFrame.name}`,
      );
    }
    const prefix = !hadModel && model ? `${describeAutoBg(model)} ` : '';
    setStatusMessage(
      `${prefix}Đánh dấu tự động (R): thêm ${res.newBoxes.length} khung "${autoMarkLabel}" trên ${activeFrame.name}` +
        (autoMarkKind === 'reject' ? ` · bỏ qua ${res.skippedCashew} hạt điều` : '') +
        ` · ${res.topBottomMarked} hạt chạm mép trên/dưới · bỏ ${res.skippedExisting} hạt đã có khung, ${res.rejectedEdge} vật chạm mép bên.`,
    );
  }, [activeFrame, bgModel, ensureBgModel, ensureGoodClass, autoMarkKind, autoMarkLabel, useObb, ignoreEdge, updateFrame, roiLimits]);

  const handleAutoMarkAll = useCallback(async () => {
    const list = framesRef.current.filter((f) => f.rgba);
    if (list.length === 0) return;
    const hadModel = Boolean(bgModel);
    const model = ensureBgModel();
    ensureGoodClass();
    pushUndo('Đánh dấu tự động toàn bộ ảnh');
    batchCancelRef.current = false;
    let total = 0;
    let touched = 0;
    let skippedCashew = 0;
    for (let i = 0; i < list.length; i++) {
      if (batchCancelRef.current) break;
      const f = list[i];
      setBatchProgress({ running: true, current: i + 1, total: list.length, fileName: f.name });
      setStatusMessage(`Đánh dấu tự động ${i + 1}/${list.length}: ${f.name}...`);
      await new Promise((r) => setTimeout(r, 0));
      const current = framesRef.current.find((x) => x.id === f.id) ?? f;
      const res = autoMarkFrame(
        { rgba: f.rgba as Uint8ClampedArray, width: f.width, height: f.height },
        model,
        current.boxes,
        autoMarkLabel,
        useObb,
        { ignoreEdge, limits: roiLimits, onlyForeign: autoMarkKind === 'reject' },
      );
      skippedCashew += res.skippedCashew;
      if (res.newBoxes.length > 0) {
        total += res.newBoxes.length;
        touched++;
        updateFrame(
          f.id,
          (prev) => ({ ...prev, boxes: [...prev.boxes, ...res.newBoxes], dirty: true }),
          null,
        );
      }
    }
    setBatchProgress(null);
    const prefix = !hadModel && model ? `${describeAutoBg(model)} ` : '';
    setStatusMessage(
      `${prefix}Đánh dấu tự động toàn bộ (Shift+R): thêm ${total} khung "${autoMarkLabel}" trên ${touched}/${list.length} ảnh` +
        (autoMarkKind === 'reject' ? `, bỏ qua ${skippedCashew} hạt điều` : '') +
        '. Ctrl+Z để hoàn tác.',
    );
  }, [bgModel, ensureBgModel, ensureGoodClass, pushUndo, autoMarkKind, autoMarkLabel, useObb, ignoreEdge, updateFrame, roiLimits]);

  const handleSplitCurrent = useCallback(() => {
    if (!activeFrame || !activeFrame.rgba) return;
    if (activeFrame.boxes.length === 0) {
      setStatusMessage('Ảnh hiện tại chưa có khung nào để tách.');
      return;
    }
    const model = ensureBgModel();
    const res = splitMultiSeedBoxes(
      { rgba: activeFrame.rgba, width: activeFrame.width, height: activeFrame.height },
      model,
      activeFrame.boxes,
      { limits: roiLimits },
    );
    if (res.splitBoxes > 0) {
      updateFrame(
        activeFrame.id,
        (prev) => ({ ...prev, boxes: res.boxes, dirty: true }),
        `Tách khung ${activeFrame.name}`,
      );
      setSelectedBoxId(null);
    }
    setStatusMessage(
      res.splitBoxes > 0
        ? `Tách khung (S): ${res.splitBoxes} khung ôm nhiều hạt → ${res.createdBoxes} khung riêng. Ctrl+Z để hoàn tác.`
        : 'Không có khung nào ôm từ 2 hạt trở lên trên ảnh này.',
    );
  }, [activeFrame, ensureBgModel, updateFrame, roiLimits]);

  /** Sao lưu nhãn ra thư mục PC (nếu đã nối thư mục) trước thao tác hàng loạt. */
  const backupBeforeBatch = useCallback(async (): Promise<string> => {
    setBatchUndoSnapshot(
      framesRef.current.map((f) => ({ ...f, boxes: f.boxes.map((b) => ({ ...b })) })),
    );
    if (diskWs) {
      try {
        const dir = await backupDiskLabels(framesRef.current);
        return dir ? `đã sao lưu nhãn cũ vào ${dir}` : 'chưa có tệp nhãn nào trên ổ đĩa để sao lưu';
      } catch {
        return 'không sao lưu được nhãn cũ, nhãn cũ vẫn giữ trong bộ nhớ (Ctrl+Z)';
      }
    }
    if (!pcDirHandle) return 'nhãn cũ giữ trong bộ nhớ (Ctrl+Z hoặc Xử lý lô → Hoàn tác)';
    try {
      const path = await backupAnnotationsToPcDirectory(
        pcDirHandle,
        framesRef.current,
        exportFormat,
        classes,
      );
      return `đã sao lưu nhãn cũ vào ${path}`;
    } catch {
      return 'không ghi được bản sao lưu ra ổ đĩa, nhãn cũ vẫn giữ trong bộ nhớ (Ctrl+Z)';
    }
  }, [diskWs, pcDirHandle, exportFormat, classes]);

  const handleSplitAll = useCallback(async () => {
    const list = framesRef.current.filter((f) => f.rgba && f.boxes.length > 0);
    if (list.length === 0) {
      setStatusMessage('Chưa có ảnh nào có khung để tách.');
      return;
    }
    const ok = window.confirm(
      `Tách mọi khung ôm từ 2 hạt trở lên thành từng khung riêng trên ${list.length} ảnh?\n` +
        (diskWs
          ? 'Nhãn cũ sẽ được sao lưu vào thư mục label-backups của HPLabel trước khi tách.'
          : pcDirHandle
          ? 'Nhãn cũ sẽ được sao lưu vào thư mục _sao_luu_nhan trước khi tách.'
          : 'Nhãn cũ được giữ trong bộ nhớ, bấm Ctrl+Z để hoàn tác.'),
    );
    if (!ok) return;
    const backupNote = await backupBeforeBatch();
    const model = ensureBgModel();
    pushUndo('Tách khung toàn bộ ảnh');
    let split = 0;
    let created = 0;
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      setStatusMessage(`Đang tách khung ${i + 1}/${list.length}: ${f.name}...`);
      await new Promise((r) => setTimeout(r, 0));
      const current = framesRef.current.find((x) => x.id === f.id) ?? f;
      const res = splitMultiSeedBoxes(
        { rgba: f.rgba as Uint8ClampedArray, width: f.width, height: f.height },
        model,
        current.boxes,
        { limits: roiLimits },
      );
      if (res.splitBoxes > 0) {
        split += res.splitBoxes;
        created += res.createdBoxes;
        updateFrame(f.id, (prev) => ({ ...prev, boxes: res.boxes, dirty: true }), null);
      }
    }
    setSelectedBoxId(null);
    setStatusMessage(
      `Tách khung toàn bộ ảnh: ${split} khung ôm nhiều hạt → ${created} khung riêng · ${backupNote}.`,
    );
  }, [diskWs, pcDirHandle, backupBeforeBatch, ensureBgModel, pushUndo, updateFrame, roiLimits]);

  const deleteBoxesOnActive = useCallback(
    (ids: string[], label: string) => {
      if (!activeFrame || ids.length === 0) return 0;
      const set = new Set(ids);
      updateFrame(
        activeFrame.id,
        (prev) => ({ ...prev, boxes: prev.boxes.filter((b) => !set.has(b.id)), dirty: true }),
        label,
      );
      if (selectedBoxId && set.has(selectedBoxId)) setSelectedBoxId(null);
      return ids.length;
    },
    [activeFrame, selectedBoxId, updateFrame],
  );

  const handleEraseRegion = useCallback(
    (region: Rect) => {
      if (!activeFrame) return;
      const ids = findBoxesHitByRegion(activeFrame.boxes, region);
      const n = deleteBoxesOnActive(ids, 'Xóa nhanh (G)');
      setStatusMessage(
        n > 0 ? `Xóa nhanh (G): đã xóa ${n} khung. Ctrl+Z để hoàn tác.` : 'Xóa nhanh (G): không trúng khung nào.',
      );
    },
    [activeFrame, deleteBoxesOnActive],
  );

  const handleDeleteEmptyCurrent = useCallback(() => {
    if (!activeFrame || !activeFrame.rgba) return;
    const model = ensureBgModel();
    const ids = findEmptyBoxIds(
      { rgba: activeFrame.rgba, width: activeFrame.width, height: activeFrame.height },
      model,
      activeFrame.boxes,
    );
    const n = deleteBoxesOnActive(ids, 'Xóa khung trống');
    setStatusMessage(
      n > 0
        ? `Xóa khung trống (Shift+G): đã xóa ${n} khung không chứa hạt trên ${activeFrame.name}.`
        : 'Không có khung trống trên ảnh này.',
    );
  }, [activeFrame, ensureBgModel, deleteBoxesOnActive]);

  const handleDeleteAllCurrent = useCallback(() => {
    if (!activeFrame || activeFrame.boxes.length === 0) return;
    const n = deleteBoxesOnActive(
      activeFrame.boxes.map((b) => b.id),
      'Xóa mọi khung trong ảnh',
    );
    setStatusMessage(`Đã xóa toàn bộ ${n} khung trên ${activeFrame.name} (Shift+Delete). Ctrl+Z để hoàn tác.`);
  }, [activeFrame, deleteBoxesOnActive]);

  const handleCleanFolder = useCallback(async () => {
    const list = framesRef.current.filter((f) => f.rgba && f.boxes.length > 0);
    if (list.length === 0) {
      setStatusMessage('Chưa có khung nào để dọn.');
      return;
    }
    const ok = window.confirm(
      `Dọn cả thư mục: xóa mọi khung trống (không chứa hạt) trên ${list.length} ảnh?\n` +
        (diskWs
          ? 'Nhãn cũ sẽ được sao lưu vào thư mục label-backups của HPLabel trước khi dọn.'
          : pcDirHandle
          ? 'Nhãn cũ sẽ được sao lưu vào thư mục _sao_luu_nhan trước khi dọn.'
          : 'Bấm Ctrl+Z để hoàn tác nếu cần.'),
    );
    if (!ok) return;
    const backupNote = await backupBeforeBatch();
    const model = ensureBgModel();
    pushUndo('Dọn khung trống cả thư mục');
    let removed = 0;
    let touched = 0;
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      setStatusMessage(`Đang dọn ${i + 1}/${list.length}: ${f.name}...`);
      await new Promise((r) => setTimeout(r, 0));
      const current = framesRef.current.find((x) => x.id === f.id) ?? f;
      const ids = new Set(
        findEmptyBoxIds(
          { rgba: f.rgba as Uint8ClampedArray, width: f.width, height: f.height },
          model,
          current.boxes,
        ),
      );
      if (ids.size > 0) {
        removed += ids.size;
        touched++;
        updateFrame(
          f.id,
          (prev) => ({ ...prev, boxes: prev.boxes.filter((b) => !ids.has(b.id)), dirty: true }),
          null,
        );
      }
    }
    setSelectedBoxId(null);
    setStatusMessage(`Dọn cả thư mục: xóa ${removed} khung trống trên ${touched} ảnh · ${backupNote}.`);
  }, [diskWs, pcDirHandle, backupBeforeBatch, ensureBgModel, pushUndo, updateFrame]);

  // Cloud AI previews & endpoints
  const aiTargetPreview = useMemo(() => {
    if (!aiDrawerOpen || !activeFrame || !activeFrame.rgba) return null;
    if (selectedBox) {
      return cropRegionToDataUrl(
        activeFrame.rgba,
        activeFrame.width,
        activeFrame.height,
        selectedBox.rect,
        3,
      );
    }
    return frameToDownscaledDataUrl(activeFrame.rgba, activeFrame.width, activeFrame.height);
  }, [aiDrawerOpen, activeFrame, selectedBox]);

  const aiReferencePreviews = useMemo(() => {
    if (!aiDrawerOpen || !activeFrame || !activeFrame.rgba) return [];
    const sameFrameGoods = goodSamples.filter(
      (s) => s.imageId === activeFrame.id && s.thumbnailDataUrl,
    );
    const chosen = (sameFrameGoods.length > 0 ? sameFrameGoods : goodSamples)
      .filter((s) => s.thumbnailDataUrl)
      .slice(0, 2);
    return chosen.map((s) => s.thumbnailDataUrl as string);
  }, [aiDrawerOpen, activeFrame, goodSamples]);

  const handleAskCloudAi = useCallback(
    async (question: string, history: { role: 'user' | 'ai'; text: string }[]) => {
      if (!aiTargetPreview || !activeFrame) throw new Error('Không có ảnh đang mở để gửi AI.');
      const res = await fetch('/api/ai/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetImageBase64: aiTargetPreview,
          referenceImagesBase64: aiReferencePreviews,
          question,
          history,
          contextInfo: selectedBox
            ? `Ảnh ${activeFrame.name}, khung đang chọn nhãn "${selectedBox.label}", kích thước ${Math.round(selectedBox.rect.w)}×${Math.round(selectedBox.rect.h)} px.`
            : `Toàn bộ ảnh ${activeFrame.name} (${activeFrame.width}×${activeFrame.height} px), ${activeFrame.boxes.length} khung nhãn.`,
        }),
      });
      const rawText = await res.text();
      let data: { answer?: string; error?: string } = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        throw new Error('Máy chủ AI trả về định dạng không hợp lệ.');
      }
      if (!res.ok) throw new Error(data.error || 'Lỗi phản hồi từ máy chủ AI.');
      return String(data.answer ?? '');
    },
    [aiTargetPreview, aiReferencePreviews, activeFrame, selectedBox],
  );

  const handleRunReviewAll = useCallback(async (): Promise<AiReviewItem[]> => {
    if (!activeFrame || !activeFrame.rgba || activeFrame.boxes.length === 0) {
      throw new Error('Ảnh hiện tại chưa có khung nhãn nào để AI duyệt lại.');
    }
    const items = activeFrame.boxes.slice(0, 12).map((b) => ({
      boxId: b.id,
      currentLabel: b.label,
      cropBase64: cropRegionToDataUrl(
        activeFrame.rgba as Uint8ClampedArray,
        activeFrame.width,
        activeFrame.height,
        b.rect,
        2.5,
      ),
    }));
    const res = await fetch('/api/ai/review', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items, referenceImagesBase64: aiReferencePreviews, classes }),
    });
    const rawText = await res.text();
    let data: { reviews?: unknown; error?: string } = {};
    try {
      data = rawText ? JSON.parse(rawText) : {};
    } catch {
      throw new Error('Máy chủ AI trả về định dạng không hợp lệ.');
    }
    if (!res.ok) throw new Error(data.error || 'Lỗi khi AI duyệt khung.');
    const rawReviews: Array<{
      boxId: string;
      suggestedLabel: string;
      confidence: number;
      reason: string;
    }> = Array.isArray(data.reviews) ? data.reviews : [];
    return rawReviews.map((r) => {
      const orig = activeFrame.boxes.find((b) => b.id === r.boxId);
      const currentLabel = orig?.label ?? '';
      return {
        boxId: r.boxId,
        currentLabel,
        suggestedLabel: r.suggestedLabel,
        confidence: r.confidence,
        reason: r.reason,
        selected: currentLabel !== r.suggestedLabel,
      };
    });
  }, [activeFrame, aiReferencePreviews, classes]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const isInput =
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement;

      if (e.key === 'F9') {
        e.preventDefault();
        setBottomBarVisible((v) => !v);
        return;
      }
      if (e.ctrlKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setAiDrawerOpen(false);
        setAnomalyOpen((prev) => {
          if (prev) setToolMode('select');
          return !prev;
        });
        return;
      }
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setAnomalyOpen(false);
        setAiMode('review');
        setAiDrawerOpen(true);
        return;
      }
      if (e.ctrlKey && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setAnomalyOpen(false);
        setAiMode('ask');
        setAiDrawerOpen(true);
        return;
      }
      if (e.ctrlKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (e.shiftKey) handleSaveAllLabeled();
        else void handleSaveActiveFrame();
        return;
      }
      if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === 'r' && diskWs) {
        e.preventDefault();
        void handleChangeLabelDir();
        return;
      }
      if (!isInput && e.ctrlKey && !e.altKey) {
        const ck = e.key.toLowerCase();
        if (ck === 'z' && !e.shiftKey) {
          e.preventDefault();
          handleUndo();
          return;
        }
        if (ck === 'y' || (ck === 'z' && e.shiftKey)) {
          e.preventDefault();
          handleRedo();
          return;
        }
      }
      if (e.ctrlKey && e.key.toLowerCase() === 'd' && selectedBoxId) {
        e.preventDefault();
        handleDuplicateBox(selectedBoxId);
        return;
      }
      if (e.ctrlKey && e.key.toLowerCase() === 'h') {
        e.preventDefault();
        setHideAllBoxes((v) => !v);
        return;
      }
      if (e.ctrlKey && e.key === '0') {
        e.preventDefault();
        setZoomTrigger({ type: 'fit', seq: Date.now() });
        return;
      }
      if (e.ctrlKey && e.key === '1') {
        e.preventDefault();
        setZoomTrigger({ type: 'actual', seq: Date.now() });
        return;
      }

      if (isInput) return;

      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const k = e.key.toLowerCase();
      if (e.shiftKey) {
        if (k === 'r') {
          e.preventDefault();
          void handleAutoMarkAll();
          return;
        }
        if (k === 'g') {
          e.preventDefault();
          handleDeleteEmptyCurrent();
          return;
        }
        if (e.key === 'Delete') {
          e.preventDefault();
          handleDeleteAllCurrent();
          return;
        }
      }
      if (e.key === '+' || e.key === '=') setZoomTrigger({ type: 'in', seq: Date.now() });
      else if (e.key === '-') setZoomTrigger({ type: 'out', seq: Date.now() });
      else if (k === 'v') setToolMode('select');
      else if (k === 'w') setToolMode('drawRect');
      else if (k === 'e') setToolMode('drawObb');
      else if (k === 'r') handleAutoMarkCurrent();
      else if (k === 's') handleSplitCurrent();
      else if (k === 'g') setToolMode((m) => (m === 'erase' ? 'select' : 'erase'));
      else if (e.key === 'Escape') setToolMode('select');
      else if (k === 'q') setToolMode('quickClick');
      else if (k === 'p') setToolMode('markXY');
      else if (k === 'z' && selectedBox) handleRotateSelectedBox(1);
      else if (k === 'x' && selectedBox) handleRotateSelectedBox(10);
      else if (k === 'c' && selectedBox) handleRotateSelectedBox(-1);
      else if (k === 'b' && selectedBox) handleRotateSelectedBox(-10);
      else if (e.key === 'ArrowLeft' || k === 'a') goPrevFrame();
      else if (e.key === 'ArrowRight' || k === 'd') goNextFrame();
      else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedBoxId && activeFrame) {
        updateFrame(
          activeFrame.id,
          (prev) => ({
            ...prev,
            boxes: prev.boxes.filter((b) => b.id !== selectedBoxId),
            dirty: true,
          }),
          'Xóa khung',
        );
        setSelectedBoxId(null);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    goPrevFrame,
    goNextFrame,
    selectedBoxId,
    selectedBox,
    activeFrame,
    updateFrame,
    handleDuplicateBox,
    handleRotateSelectedBox,
    handleSaveActiveFrame,
    handleSaveAllLabeled,
    handleChangeLabelDir,
    diskWs,
    handleUndo,
    handleRedo,
    handleAutoMarkCurrent,
    handleAutoMarkAll,
    handleSplitCurrent,
    handleDeleteEmptyCurrent,
    handleDeleteAllCurrent,
  ]);

  const railBtnClass = (active: boolean) =>
    `w-full min-h-[40px] px-1.5 py-1.5 rounded-lg flex flex-col items-center justify-center gap-0.5 text-[10.5px] font-medium transition-colors active:scale-[0.98] ${
      active
        ? 'bg-[#0072CE] text-white shadow-xs'
        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
    }`;

  const cycleExportFormat = () => {
    const idx = EXPORT_FORMATS.indexOf(exportFormat);
    const next = EXPORT_FORMATS[(idx + 1) % EXPORT_FORMATS.length];
    setExportFormat(next);
    setStatusMessage(`Đã chuyển định dạng lưu nhãn sang ${next}.`);
  };

  const cycleRgbn = () => {
    const idx = RGBN_MODES.indexOf(rgbnMode);
    const next = RGBN_MODES[(idx + 1) % RGBN_MODES.length];
    setRgbnMode(next);
    setStatusMessage(`Chế độ hiển thị kênh ảnh: ${next}.`);
  };

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[#f5f7fa] dark:bg-[#0b1120] text-[#0f172a] dark:text-slate-100">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={handleUploadImages}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        webkitdirectory=""
        className="hidden"
        onChange={handleFolderInputChange}
      />

      {/* Top Bar — Clean 3-Zone Industrial Header */}
      <header className="h-12 shrink-0 px-2.5 sm:px-4 bg-white dark:bg-slate-900 border-b border-[#e5e9f0] dark:border-slate-800 flex items-center justify-between gap-2 sm:gap-4">
        <div className="flex items-center gap-2 whitespace-nowrap shrink-0">
          <span className="w-2.5 h-2.5 rounded-xs bg-[#0056b3] inline-block" />
          <span className="text-sm font-bold tracking-tight text-[#0f172a] dark:text-white">
            HPLabel 3.3
          </span>
        </div>

        <nav className="hidden md:flex items-center gap-5 text-xs font-medium text-[#556378] dark:text-slate-300">
          <button
            type="button"
            onClick={() => {
              setAiDrawerOpen(false);
              setAnomalyOpen((v) => !v);
            }}
            className={`hover:text-[#0f172a] dark:hover:text-white transition-colors whitespace-nowrap shrink-0 ${
              anomalyOpen ? 'text-[#0056b3] dark:text-sky-400 font-semibold' : ''
            }`}
          >
            Mẫu lạ (Ctrl+K)
          </button>
          <button
            type="button"
            onClick={() => setSimModalOpen(true)}
            className="hover:text-[#0f172a] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Mô phỏng & SVM
          </button>
          <button
            type="button"
            onClick={() => setStatsModalOpen(true)}
            className="hover:text-[#0f172a] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Thống kê
          </button>
          <button
            type="button"
            onClick={() => {
              setAnomalyOpen(false);
              setAiDrawerOpen(true);
            }}
            className="hover:text-[#0f172a] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            AI đám mây
          </button>
          <button
            type="button"
            onClick={() => setAuditModalOpen(true)}
            className="flex items-center gap-1.5 text-[#0056b3] dark:text-sky-400 hover:underline transition-colors whitespace-nowrap shrink-0 font-semibold"
          >
            <ShieldAlert className="w-3.5 h-3.5" strokeWidth={1.75} />
            Rà soát lỗi 3.3
          </button>
        </nav>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setAuditModalOpen(true)}
            title="Rà soát lỗi HPLabel 3.3"
            aria-label="Mở báo cáo rà soát HPLabel 3.3"
            className="md:hidden w-8 h-8 sm:w-auto sm:px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-[#0056b3] dark:text-sky-400 flex items-center justify-center gap-1"
          >
            <ShieldAlert className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span className="hidden sm:inline">Rà soát</span>
          </button>
          <button
            type="button"
            onClick={() => setPcModalOpen(true)}
            data-testid="open-pc-modal-btn"
            aria-label="Cài đặt và chạy HPLabel 3.3 trên PC"
            className={`w-8 h-8 sm:w-auto sm:px-2.5 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 active:scale-[0.98] ${
              pwa.isInstalled
                ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-[#059669] dark:text-emerald-400'
                : 'border-slate-200 dark:border-slate-700 text-[#0f172a] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Laptop className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span className="hidden sm:inline">
              {pwa.isInstalled ? 'App PC' : pwa.isInstallable ? 'Cài trên PC' : 'Chạy trên PC'}
            </span>
          </button>
          <button
            type="button"
            aria-label={darkMode ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
            onClick={() => setDarkMode((d) => !d)}
            className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {darkMode ? <Sun className="w-4 h-4" strokeWidth={1.75} /> : <Moon className="w-4 h-4" strokeWidth={1.75} />}
          </button>
          <button
            type="button"
            onClick={() => void handleSaveActiveFrame()}
            className="h-8 px-2.5 sm:px-3.5 rounded-lg bg-[#0056b3] hover:bg-[#004494] text-white text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 active:scale-[0.98]"
          >
            {canDirectSave ? (
              <>
                <Save className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>Lưu PC</span>
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span className="sm:hidden">Xuất</span>
                <span className="hidden sm:inline">Xuất nhãn</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Vertical Tool Rail — 4 Groups */}
        <aside
          aria-label="Thanh công cụ chính"
          className="w-[74px] sm:w-[88px] shrink-0 bg-white dark:bg-slate-900 border-r border-[#e5e9f0] dark:border-slate-800 overflow-y-auto py-2 px-1.5 flex flex-col gap-2.5"
        >
          {/* Group 1: Tệp */}
          <div className="space-y-1">
            <div className="px-1 text-[10px] font-semibold text-[#556378] dark:text-slate-400">
              Tệp
            </div>
            <button
              type="button"
              onClick={() => void handleOpenPcDirectFolder()}
              title="Mở cả thư mục ảnh & nhãn trên PC"
              className={railBtnClass(Boolean(connectedFolderName))}
            >
              <FolderSync className="w-4 h-4" strokeWidth={1.75} />
              <span>Thư mục</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={railBtnClass(false)}
            >
              <FolderOpen className="w-4 h-4" strokeWidth={1.75} />
              <span>Mở ảnh</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSaveActiveFrame()}
              title="Lưu nhãn (Ctrl+S)"
              className={railBtnClass(false)}
            >
              {canDirectSave ? (
                <Save className="w-4 h-4" strokeWidth={1.75} />
              ) : (
                <Download className="w-4 h-4" strokeWidth={1.75} />
              )}
              <span>Lưu nhãn</span>
            </button>
            <button
              type="button"
              onClick={handleToggleAutoSave}
              aria-pressed={autoSaveLabeled}
              title={
                autoSaveLabeled
                  ? 'Tự lưu đang bật: ảnh đã có nhãn được ghi ra ổ đĩa ngay sau khi sửa. Bấm để tắt.'
                  : 'Bật tự lưu: ảnh đã có nhãn được ghi ra ổ đĩa ngay sau khi sửa (ảnh chưa có nhãn bỏ qua)'
              }
              className={railBtnClass(autoSaveLabeled)}
            >
              <History className="w-4 h-4" strokeWidth={1.75} />
              <span>{autoSaveLabeled ? 'Tự lưu: Bật' : 'Tự lưu: Tắt'}</span>
            </button>
            <button
              type="button"
              onClick={handleSaveAllLabeled}
              title="Lưu ngay mọi ảnh đã có nhãn ra ổ đĩa (Ctrl+Shift+S)"
              className={railBtnClass(false)}
            >
              <SaveAll className="w-4 h-4" strokeWidth={1.75} />
              <span>Lưu hết</span>
            </button>
            <button
              type="button"
              onClick={cycleExportFormat}
              title="Bấm để chuyển nhanh định dạng lưu nhãn"
              className={railBtnClass(false)}
            >
              <FileCode2 className="w-4 h-4" strokeWidth={1.75} />
              <span className="font-mono text-[9.5px] truncate max-w-full">{exportFormat}</span>
            </button>
          </div>

          <div className="h-px bg-[#e5e9f0] dark:bg-slate-800" />

          {/* Group 2: Vẽ & Sửa */}
          <div className="space-y-1">
            <div className="px-1 text-[10px] font-semibold text-[#556378] dark:text-slate-400">
              Vẽ khung
            </div>
            <button
              type="button"
              onClick={() => setToolMode('select')}
              className={railBtnClass(toolMode === 'select')}
            >
              <MousePointer2 className="w-4 h-4" strokeWidth={1.75} />
              <span>Chọn (V)</span>
            </button>
            <button
              type="button"
              onClick={() => setToolMode('drawRect')}
              className={railBtnClass(toolMode === 'drawRect')}
            >
              <Square className="w-4 h-4" strokeWidth={1.75} />
              <span>Khung (W)</span>
            </button>
            <button
              type="button"
              onClick={() => setToolMode('drawObb')}
              className={railBtnClass(toolMode === 'drawObb')}
            >
              <RotateCw className="w-4 h-4" strokeWidth={1.75} />
              <span>OBB (E)</span>
            </button>
            <button
              type="button"
              onClick={() => setToolMode('quickClick')}
              className={railBtnClass(toolMode === 'quickClick')}
            >
              <Wand2 className="w-4 h-4" strokeWidth={1.75} />
              <span>Nhấp (Q)</span>
            </button>
            <button
              type="button"
              onClick={() => setToolMode('markXY')}
              className={railBtnClass(toolMode === 'markXY')}
            >
              <Crosshair className="w-4 h-4" strokeWidth={1.75} />
              <span>Điểm XY</span>
            </button>
            <button
              type="button"
              onClick={() => setToolMode((m) => (m === 'erase' ? 'select' : 'erase'))}
              title="Xóa nhanh: nhấp vào khung hoặc kéo vùng để xóa (G)"
              className={railBtnClass(toolMode === 'erase')}
            >
              <Eraser className="w-4 h-4" strokeWidth={1.75} />
              <span>Xóa (G)</span>
            </button>
            <div className="grid grid-cols-2 gap-1 pt-0.5">
              <button
                type="button"
                disabled={!selectedBoxId}
                title="Nhân bản khung đang chọn (Ctrl+D)"
                aria-label="Nhân bản khung"
                onClick={() => selectedBoxId && handleDuplicateBox(selectedBoxId)}
                className="h-8 rounded-md border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35"
              >
                <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                disabled={!selectedBoxId}
                title="Xóa khung đang chọn (Del)"
                aria-label="Xóa khung đang chọn"
                onClick={() => {
                  if (!selectedBoxId || !activeFrame) return;
                  updateFrame(
                    activeFrame.id,
                    (prev) => ({
                      ...prev,
                      boxes: prev.boxes.filter((b) => b.id !== selectedBoxId),
                      dirty: true,
                    }),
                    'Xóa khung',
                  );
                  setSelectedBoxId(null);
                }}
                className="h-8 rounded-md border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-[#dc2626] hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-35"
              >
                <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
              </button>
            </div>
          </div>

          <div className="h-px bg-[#e5e9f0] dark:bg-slate-800" />

          {/* Group 3: Tự động / AI */}
          <div className="space-y-1">
            <div className="px-1 text-[10px] font-semibold text-[#556378] dark:text-slate-400">
              Tự động
            </div>
            <button
              type="button"
              onClick={() => setAutoMarkMenuOpen((v) => !v)}
              aria-expanded={autoMarkMenuOpen}
              data-automark-toggle
              title={`Đánh dấu tự động: chọn hạt tốt/hạt phế và ảnh này/tất cả ảnh. Đang gán nhãn "${autoMarkLabel}". Phím R: ảnh này, Shift+R: tất cả ảnh.`}
              className={railBtnClass(autoMarkMenuOpen)}
            >
              <ListChecks className="w-4 h-4" strokeWidth={1.75} />
              <span>Đánh dấu</span>
            </button>
            <button
              type="button"
              onClick={handleSplitCurrent}
              title="Tách khung ôm nhiều hạt thành từng khung riêng trên ảnh này (S)"
              className={railBtnClass(false)}
            >
              <Split className="w-4 h-4" strokeWidth={1.75} />
              <span>Tách (S)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAiDrawerOpen(false);
                setAnomalyOpen((v) => {
                  if (v) setToolMode('select');
                  return !v;
                });
              }}
              className={railBtnClass(anomalyOpen)}
            >
              <ScanSearch className="w-4 h-4" strokeWidth={1.75} />
              <span>Mẫu lạ</span>
            </button>
            <button
              type="button"
              onClick={() => setSimModalOpen(true)}
              className={railBtnClass(simModalOpen)}
            >
              <SlidersHorizontal className="w-4 h-4" strokeWidth={1.75} />
              <span>Mô phỏng</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAnomalyOpen(false);
                setAiMode('ask');
                setAiDrawerOpen(true);
              }}
              className={railBtnClass(aiDrawerOpen && aiMode === 'ask')}
            >
              <MessageSquare className="w-4 h-4" strokeWidth={1.75} />
              <span>Hỏi AI</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAnomalyOpen(false);
                setAiMode('review');
                setAiDrawerOpen(true);
              }}
              className={railBtnClass(aiDrawerOpen && aiMode === 'review')}
            >
              <Sparkles className="w-4 h-4" strokeWidth={1.75} />
              <span>Duyệt AI</span>
            </button>
          </div>

          <div className="h-px bg-[#e5e9f0] dark:bg-slate-800" />

          {/* Group 3b: Sửa nhanh & hoàn tác */}
          <div className="space-y-1">
            <div className="px-1 text-[10px] font-semibold text-[#556378] dark:text-slate-400">
              Sửa nhanh
            </div>
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                disabled={!historyInfo.undo}
                onClick={handleUndo}
                title={historyInfo.undo ? `Hoàn tác: ${historyInfo.undo} (Ctrl+Z)` : 'Hoàn tác (Ctrl+Z)'}
                aria-label="Hoàn tác"
                className="h-8 rounded-md border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35"
              >
                <Undo2 className="w-3.5 h-3.5" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                disabled={!historyInfo.redo}
                onClick={handleRedo}
                title={historyInfo.redo ? `Làm lại: ${historyInfo.redo} (Ctrl+Y)` : 'Làm lại (Ctrl+Y)'}
                aria-label="Làm lại"
                className="h-8 rounded-md border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35"
              >
                <Redo2 className="w-3.5 h-3.5" strokeWidth={1.75} />
              </button>
            </div>
            <button
              type="button"
              onClick={handleDeleteEmptyCurrent}
              title="Xóa các khung không chứa hạt trên ảnh này (Shift+G)"
              className={railBtnClass(false)}
            >
              <Square className="w-4 h-4" strokeWidth={1.75} />
              <span>Khung trống</span>
            </button>
            <button
              type="button"
              onClick={handleDeleteAllCurrent}
              title="Xóa mọi khung trên ảnh này (Shift+Delete)"
              className={railBtnClass(false)}
            >
              <Trash2 className="w-4 h-4" strokeWidth={1.75} />
              <span>Xóa hết ảnh</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSplitAll()}
              title="Tách khung ôm nhiều hạt: toàn bộ ảnh (hỏi trước, sao lưu nhãn cũ)"
              className={railBtnClass(false)}
            >
              <Split className="w-4 h-4" strokeWidth={1.75} />
              <span>Tách hết</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCleanFolder()}
              title="Dọn cả thư mục: xóa mọi khung trống trên toàn bộ ảnh (hỏi trước, sao lưu nhãn cũ)"
              className={railBtnClass(false)}
            >
              <Eraser className="w-4 h-4" strokeWidth={1.75} />
              <span>Dọn thư mục</span>
            </button>
          </div>

          <div className="h-px bg-[#e5e9f0] dark:bg-slate-800" />

          {/* Group 4: Công cụ */}
          <div className="space-y-1">
            <div className="px-1 text-[10px] font-semibold text-[#556378] dark:text-slate-400">
              Công cụ
            </div>
            <button
              type="button"
              onClick={() => setShowMaskPreview((v) => !v)}
              className={railBtnClass(showMaskPreview)}
            >
              <Eye className="w-4 h-4" strokeWidth={1.75} />
              <span>Mặt nạ</span>
            </button>
            <button
              type="button"
              onClick={() => setGridModalOpen(true)}
              className={railBtnClass(gridModalOpen)}
            >
              <Grid className="w-4 h-4" strokeWidth={1.75} />
              <span>Xem lưới</span>
            </button>
            <button
              type="button"
              onClick={() => setStatsModalOpen(true)}
              className={railBtnClass(statsModalOpen)}
            >
              <BarChart3 className="w-4 h-4" strokeWidth={1.75} />
              <span>Thống kê</span>
            </button>
            <button
              type="button"
              onClick={() => setBatchEditOpen(true)}
              className={railBtnClass(batchEditOpen)}
            >
              <Layers className="w-4 h-4" strokeWidth={1.75} />
              <span>Xử lý lô</span>
            </button>
            <button
              type="button"
              onClick={() => setCropModalOpen(true)}
              className={railBtnClass(cropModalOpen)}
            >
              <Scissors className="w-4 h-4" strokeWidth={1.75} />
              <span>Cắt mẫu</span>
            </button>
            <button
              type="button"
              onClick={() => setBenchmarkOpen(true)}
              className={railBtnClass(benchmarkOpen)}
            >
              <FlaskConical className="w-4 h-4" strokeWidth={1.75} />
              <span>Kiểm thử</span>
            </button>
            <button
              type="button"
              onClick={() => setShortcutsOpen(true)}
              className={railBtnClass(shortcutsOpen)}
            >
              <Keyboard className="w-4 h-4" strokeWidth={1.75} />
              <span>Phím tắt</span>
            </button>
          </div>
        </aside>

        <AutoMarkMenu
          open={autoMarkMenuOpen}
          kind={autoMarkKind}
          goodLabel={GOOD_LABEL}
          rejectLabel={autoMarkRejectLabel}
          rejectOptions={autoMarkRejectOptions}
          imageCount={frames.filter((f) => f.rgba).length}
          busy={Boolean(batchProgress?.running)}
          onChangeKind={setAutoMarkKind}
          onChangeRejectLabel={setAutoMarkRejectChoice}
          onMarkCurrent={() => {
            setAutoMarkMenuOpen(false);
            handleAutoMarkCurrent();
          }}
          onMarkAll={() => {
            setAutoMarkMenuOpen(false);
            void handleAutoMarkAll();
          }}
          onClose={() => setAutoMarkMenuOpen(false)}
        />

        {/* Center Column: Image Header Bar + Canvas + Bottom Info Bar */}
        <main className="flex-1 flex flex-col min-w-0 overflow-hidden">
          {/* Darkroom Image Header Bar */}
          <div className="h-10 shrink-0 px-3 bg-white dark:bg-slate-900 border-b border-[#e5e9f0] dark:border-slate-800 flex items-center justify-between gap-2 relative z-10">
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  aria-label="Ảnh trước"
                  onClick={goPrevFrame}
                  className="w-7 h-7 rounded-md flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ChevronLeft className="w-4 h-4" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  aria-label="Ảnh tiếp theo"
                  onClick={goNextFrame}
                  className="w-7 h-7 rounded-md flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ChevronRight className="w-4 h-4" strokeWidth={1.75} />
                </button>
              </div>

              {activeFrame && (
                <div className="flex items-center gap-1.5 min-w-0 text-xs">
                  <span
                    data-testid="active-frame-name"
                    className="font-mono font-semibold text-[#0f172a] dark:text-slate-100 truncate"
                  >
                    {activeFrame.name}
                  </span>
                  {activeFrame.dirty && (
                    <>
                      <span
                        className="sm:hidden w-2 h-2 rounded-full bg-[#d97706] shrink-0"
                        title="Chưa lưu"
                      />
                      <span className="hidden sm:inline text-[#d97706] dark:text-amber-400 font-medium whitespace-nowrap">
                        chưa lưu
                      </span>
                    </>
                  )}
                  <span className="hidden lg:inline text-[#556378] dark:text-slate-400 font-mono tabular-nums whitespace-nowrap">
                    · {activeFrame.width} × {activeFrame.height} px · {activeFrameIndex + 1}/
                    {frames.length}
                  </span>
                </div>
              )}
            </div>

            {/* Right Image Display Quick Controls */}
            <div className="flex items-center gap-1 shrink-0">
              {/* Brightness / Gamma / Draw Squares popover */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setDisplayPopoverOpen((v) => !v)}
                  title="Chỉnh Độ sáng, Gamma, Độ sắc nét & Vẽ hình vuông"
                  className={`h-7 px-2 rounded-md text-xs flex items-center gap-1 transition-colors ${
                    brightness !== 100 || gamma !== 1 || drawSquares || displayPopoverOpen || pixelZoom
                      ? 'bg-[#0072CE]/12 text-[#0056b3] dark:text-sky-300 font-medium'
                      : 'text-[#556378] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <SunMedium className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span className="hidden sm:inline">Hiển thị</span>
                </button>

                {displayPopoverOpen && (
                  <div className="absolute right-0 top-9 w-64 p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-[#e5e9f0] dark:border-slate-700 shadow-xl space-y-3 text-xs z-30">
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-[#556378] dark:text-slate-400">Độ sáng</span>
                        <span className="font-mono tabular-nums">{brightness}%</span>
                      </div>
                      <input
                        type="range"
                        min={30}
                        max={200}
                        value={brightness}
                        onChange={(e) => setBrightness(Number(e.target.value))}
                        className="w-full accent-[#0056b3]"
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-[#556378] dark:text-slate-400">Gamma</span>
                        <span className="font-mono tabular-nums">{gamma.toFixed(2)}</span>
                      </div>
                      <input
                        type="range"
                        min={0.3}
                        max={2.5}
                        step={0.05}
                        value={gamma}
                        onChange={(e) => setGamma(Number(e.target.value))}
                        className="w-full accent-[#0056b3]"
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-[#556378] dark:text-slate-400">Độ sắc nét</span>
                        <span className="font-mono tabular-nums">
                          {sharpenPercent === 0 ? 'Tắt' : `${sharpenPercent}%`}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={200}
                        step={10}
                        value={sharpenPercent}
                        onChange={(e) => setSharpenPercent(Number(e.target.value))}
                        aria-label="Độ sắc nét"
                        className="w-full accent-[#0056b3]"
                      />
                    </div>
                    <div className="space-y-1">
                      <span className="text-[#556378] dark:text-slate-400">Khi phóng to</span>
                      <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                        {[
                          { v: false, label: 'Mịn nét', title: 'Nội suy chất lượng cao, không vỡ hạt' },
                          { v: true, label: 'Điểm ảnh', title: 'Giữ ô vuông từng điểm ảnh gốc' },
                        ].map((opt) => (
                          <button
                            key={opt.label}
                            type="button"
                            title={opt.title}
                            aria-pressed={pixelZoom === opt.v}
                            onClick={() => setPixelZoom(opt.v)}
                            className={`h-6 rounded-md transition-colors ${
                              pixelZoom === opt.v
                                ? 'bg-white dark:bg-slate-900 text-[#0056b3] dark:text-sky-300 font-medium shadow-xs'
                                : 'text-[#556378] dark:text-slate-400'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <label className="flex items-center gap-2 cursor-pointer pt-1 border-t border-slate-100 dark:border-slate-800">
                      <input
                        type="checkbox"
                        checked={drawSquares}
                        onChange={(e) => setDrawSquares(e.target.checked)}
                        className="rounded accent-[#0056b3]"
                      />
                      <span>Khóa tỉ lệ vẽ hình vuông</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={showZoomOverlay}
                        onChange={(e) => setShowZoomOverlay(e.target.checked)}
                        className="rounded accent-[#0056b3]"
                      />
                      <span>Hiện thanh thu phóng & bản đồ nhỏ</span>
                    </label>
                    <div className="flex justify-between pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setBrightness(100);
                          setGamma(1.0);
                          setRgbnMode('RGB');
                          setSharpenPercent(DEFAULT_SHARPEN_PERCENT);
                          setPixelZoom(false);
                        }}
                        className="text-[#0056b3] dark:text-sky-400 hover:underline"
                      >
                        Đặt lại gốc
                      </button>
                      <button
                        type="button"
                        onClick={() => setDisplayPopoverOpen(false)}
                        className="text-[#556378] hover:text-[#0f172a] dark:hover:text-white"
                      >
                        Đóng
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={cycleRgbn}
                title="Đổi chế độ kênh RGB / NRG / NGB / NRB"
                className={`h-7 px-2 rounded-md font-mono text-[11px] font-medium transition-colors ${
                  rgbnMode !== 'RGB'
                    ? 'bg-[#0072CE] text-white'
                    : 'text-[#556378] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {rgbnMode}
              </button>

              <button
                type="button"
                onClick={() => setDisplayLabels((v) => !v)}
                title={displayLabels ? 'Ẩn tên nhãn trên ảnh' : 'Hiện tên nhãn trên ảnh'}
                className={`h-7 px-2 rounded-md text-xs flex items-center gap-1 transition-colors ${
                  displayLabels
                    ? 'text-[#0f172a] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                    : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Tag className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span className="hidden md:inline">Nhãn</span>
              </button>

              <button
                type="button"
                onClick={() => setHideAllBoxes((v) => !v)}
                title="Ẩn / hiện toàn bộ khung nhãn (Ctrl+H)"
                aria-label={hideAllBoxes ? 'Hiện toàn bộ khung' : 'Ẩn toàn bộ khung'}
                className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors ${
                  hideAllBoxes
                    ? 'bg-amber-100 dark:bg-amber-950/60 text-[#d97706]'
                    : 'text-[#556378] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {hideAllBoxes ? (
                  <EyeOff className="w-3.5 h-3.5" strokeWidth={1.75} />
                ) : (
                  <Eye className="w-3.5 h-3.5" strokeWidth={1.75} />
                )}
              </button>

              <button
                type="button"
                aria-label={bottomBarVisible ? 'Ẩn thanh dưới (F9)' : 'Hiện thanh dưới (F9)'}
                onClick={() => setBottomBarVisible((v) => !v)}
                className="h-7 px-2 rounded-md flex items-center gap-1 text-xs text-[#556378] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {bottomBarVisible ? (
                  <ChevronDown className="w-4 h-4" strokeWidth={1.75} />
                ) : (
                  <ChevronUp className="w-4 h-4" strokeWidth={1.75} />
                )}
              </button>
            </div>
          </div>

          {/* Canvas + Non-Blocking Floating Side Panels */}
          <div className="flex-1 flex min-h-0 overflow-hidden relative">
            <CanvasViewport
              frame={activeFrame}
              toolMode={toolMode}
              selectedBoxId={selectedBoxId}
              bgModel={bgModel}
              goodSamplesOnFrame={goodSamplesOnFrame}
              showMaskPreview={showMaskPreview}
              maskPreviewRgba={maskPreviewRgba}
              showZoomOverlay={showZoomOverlay}
              displayLabels={displayLabels}
              hideAllBoxes={hideAllBoxes}
              drawSquares={drawSquares}
              brightness={brightness}
              gamma={gamma}
              rgbnMode={rgbnMode}
              sharpenPercent={sharpenPercent}
              pixelZoom={pixelZoom}
              zoomTrigger={zoomTrigger}
              onSelectBox={setSelectedBoxId}
              onUpdateBox={(b) => handleUpdateBox(b, null)}
              onBeginBoxEdit={() => pushUndo('Kéo / sửa khung')}
              onEraseRegion={handleEraseRegion}
              onCreateRectBox={handleCreateRectBox}
              onQuickClick={handleQuickClick}
              onAddFeaturePoint={handleAddFeaturePoint}
              onFinishBgRoi={handleFinishBgRoi}
              onPickGoodSample={handlePickGoodSample}
              onCursorMove={setCursorPos}
              onZoomChange={setZoomPercent}
            />

            <AnomalySetupPanel
              open={anomalyOpen}
              toolMode={toolMode}
              bgModel={bgModel}
              bgMargin={bgMargin}
              showMaskPreview={showMaskPreview}
              goodSamples={goodSamples}
              modelStats={modelStats}
              defectLabel={defectLabel}
              classes={classes}
              useObb={useObb}
              ignoreEdge={ignoreEdge}
              thresholdMode={thresholdMode}
              manualSigma={manualSigma}
              lastResult={lastDetection}
              batchProgress={batchProgress}
              onClose={() => {
                setAnomalyOpen(false);
                setToolMode('select');
              }}
              onStartDrawBgRoi={() =>
                setToolMode((m) => (m === 'drawBgRoi' ? 'select' : 'drawBgRoi'))
              }
              onAutoLearnBg={handleAutoLearnBg}
              onClearBgRoi={() => {
                setBgModel(null);
                setStatusMessage('Đã bỏ Khung Nền — quay về chế độ tách nền viền 3 px.');
              }}
              onChangeBgMargin={handleChangeBgMargin}
              onToggleMaskPreview={() => setShowMaskPreview((v) => !v)}
              onStartPickGoodSample={() =>
                setToolMode((m) => (m === 'pickGoodSample' ? 'select' : 'pickGoodSample'))
              }
              onLearnAllGoodOnCurrent={handleLearnAllGoodOnCurrent}
              onAutoLearnGood={handleAutoLearnGood}
              onOpenGradePicker={() => setGradePickerOpen(true)}
              onOpenGoodSamplesModal={() => setGoodSamplesModalOpen(true)}
              onClearGoodSamples={() => {
                setGoodSamples([]);
                setStatusMessage('Đã xóa toàn bộ bộ mẫu Tốt đã học.');
              }}
              onChangeDefectLabel={setDefectLabel}
              onToggleUseObb={setUseObb}
              onToggleIgnoreEdge={setIgnoreEdge}
              onChangeThresholdMode={setThresholdMode}
              onChangeManualSigma={setManualSigma}
              onDetectCurrent={handleDetectCurrent}
              onDetectBatch={handleDetectBatch}
              onStopBatch={() => {
                batchCancelRef.current = true;
              }}
            />

            <CloudAiDrawer
              open={aiDrawerOpen}
              mode={aiMode}
              frame={activeFrame}
              selectedBox={selectedBox}
              targetPreviewUrl={aiTargetPreview}
              referencePreviewUrls={aiReferencePreviews}
              classes={classes}
              hasConfirmedExternalSend={hasConfirmedExternalSend}
              onConfirmExternalSend={() => setHasConfirmedExternalSend(true)}
              onChangeMode={setAiMode}
              onClose={() => setAiDrawerOpen(false)}
              onAskCloudAi={handleAskCloudAi}
              onRunReviewAll={handleRunReviewAll}
              onApplyAiLabels={(updates) => {
                if (!activeFrame) return;
                const map = new Map(updates.map((u) => [u.boxId, u.newLabel]));
                updateFrame(activeFrame.id, (prev) => ({
                  ...prev,
                  boxes: prev.boxes.map((b) =>
                    map.has(b.id) ? { ...b, label: map.get(b.id) as string } : b,
                  ),
                  dirty: true,
                }));
                setStatusMessage(`Đã áp dụng nhãn AI đề xuất cho ${updates.length} khung.`);
              }}
              onDeleteReviewedBoxes={(boxIds) => {
                if (!activeFrame) return;
                const setIds = new Set(boxIds);
                updateFrame(activeFrame.id, (prev) => ({
                  ...prev,
                  boxes: prev.boxes.filter((b) => !setIds.has(b.id)),
                  dirty: true,
                }));
                if (selectedBoxId && setIds.has(selectedBoxId)) setSelectedBoxId(null);
                setStatusMessage(`Đã xóa ${boxIds.length} khung theo danh sách duyệt AI.`);
              }}
            />
          </div>

          {/* Collapsible 3-Column Bottom Info Bar */}
          <BottomInfoBar
            visible={bottomBarVisible}
            frame={activeFrame}
            frames={frames}
            activeFrameId={activeFrame?.id ?? ''}
            selectedBox={selectedBox}
            classes={classes}
            defaultLabel={defaultLabel}
            useDefaultLabel={useDefaultLabel}
            maxXyPoints={maxXyPoints}
            exportFormat={exportFormat}
            fileFilter={fileFilter}
            collapsedCols={collapsedCols}
            onToggleCol={(col) =>
              setCollapsedCols((prev) => ({ ...prev, [col]: !prev[col] }))
            }
            onChangeDefaultLabel={setDefaultLabel}
            onToggleUseDefaultLabel={setUseDefaultLabel}
            onChangeMaxXyPoints={setMaxXyPoints}
            onToggleVerified={(v) => {
              if (!activeFrame) return;
              updateFrame(activeFrame.id, (prev) => ({ ...prev, verified: v, dirty: true }));
            }}
            onChangeExportFormat={setExportFormat}
            onChangeSelectedBoxLabel={(label) => {
              if (!activeFrame || !selectedBox) return;
              handleUpdateBox({ ...selectedBox, label });
            }}
            onToggleSelectedBoxDifficult={(v) => {
              if (!selectedBox) return;
              handleUpdateBox({ ...selectedBox, difficult: v });
            }}
            onRotateSelectedBox={handleRotateSelectedBox}
            onClearSelectedBoxXy={() => {
              if (!selectedBox) return;
              handleUpdateBox({ ...selectedBox, featurePoints: [] });
              setStatusMessage('Đã xóa các điểm đặc trưng XY của khung đang chọn.');
            }}
            onToggleBoxVisibility={(id) => {
              if (!activeFrame) return;
              updateFrame(activeFrame.id, (prev) => ({
                ...prev,
                boxes: prev.boxes.map((b) =>
                  b.id === id ? { ...b, visible: b.visible === false ? true : false } : b,
                ),
              }));
            }}
            onDuplicateBox={handleDuplicateBox}
            onSelectBox={setSelectedBoxId}
            onDeleteBox={(id) => {
              if (!activeFrame) return;
              updateFrame(activeFrame.id, (prev) => ({
                ...prev,
                boxes: prev.boxes.filter((b) => b.id !== id),
                dirty: true,
              }));
              if (selectedBoxId === id) setSelectedBoxId(null);
            }}
            onTeachBoxAsGood={handleTeachBoxAsGood}
            onChangeFileFilter={setFileFilter}
            onSelectFrame={(id) => {
              setActiveFrameId(id);
              setSelectedBoxId(null);
            }}
          />
        </main>
      </div>

      {/* Bottom Status Bar */}
      <footer className="h-7 shrink-0 px-3 bg-white dark:bg-slate-900 border-t border-[#e5e9f0] dark:border-slate-800 flex items-center justify-between gap-4 text-[11px] text-[#556378] dark:text-slate-400">
        <span data-testid="status-message" className="truncate">
          {statusMessage}
        </span>
        <div className="flex items-center gap-3 font-mono tabular-nums shrink-0">
          <span className="hidden sm:inline">Khung: {activeFrame?.boxes.length ?? 0}</span>
          <span className="hidden md:inline">
            {cursorPos ? `X ${cursorPos.x}, Y ${cursorPos.y}` : 'X —, Y —'}
          </span>
          <span>{zoomPercent}%</span>
          <span className="hidden sm:inline text-[#0056b3] dark:text-sky-400 font-medium">
            {exportFormat}
          </span>
        </div>
      </footer>

      {/* Modals & Bottom Sheets */}
      <GoodSamplesSheet
        open={goodSamplesModalOpen}
        samples={goodSamples}
        stats={modelStats}
        onRemoveSample={(id) =>
          setGoodSamples((prev) =>
            prev.filter((s) => s.id !== id).map((s, idx) => ({ ...s, index: idx + 1 })),
          )
        }
        onClearAll={() => setGoodSamples([])}
        onClose={() => setGoodSamplesModalOpen(false)}
      />

      <GradePickerModal
        open={gradePickerOpen}
        activeFrame={activeFrame}
        getFrames={() => framesRef.current}
        ensureBgModel={ensureBgModel}
        goodLabel={GOOD_LABEL}
        ignoreEdge={ignoreEdge}
        goodSamples={goodSamples}
        selectedBox={selectedBox}
        makeThumb={(f, c) => cropRegionToDataUrl(f.rgba, f.width, f.height, c.rect, 1.5)}
        onAdd={(picks) => {
          const nextList = [...goodSamples];
          let added = 0;
          for (const { frame, cand } of picks) added += appendGoodCandidates(nextList, frame, [cand]);
          setGoodSamples(nextList);
          setStatusMessage(`Đã thêm ${added} mẫu Tốt theo loại hạt đã chọn (tổng ${nextList.length} mẫu${added < picks.length ? `, bỏ ${picks.length - added} hạt đã có` : ''}).`);
        }}
        onClose={closeGradePicker}
      />

      <ExportSheet
        open={exportSheetOpen}
        frame={activeFrame}
        exportFormat={exportFormat}
        classes={classes}
        bgModel={bgModel}
        onChangeFormat={setExportFormat}
        onMarkSaved={() => {
          if (!activeFrame) return;
          updateFrame(activeFrame.id, (prev) => ({ ...prev, dirty: false }), null);
          setStatusMessage(`Đã xuất và đánh dấu lưu nhãn ${activeFrame.name} (${exportFormat}).`);
        }}
        onClose={() => setExportSheetOpen(false)}
      />

      <SimulationModal
        open={simModalOpen}
        frame={activeFrame}
        bgModel={bgModel}
        params={simParams}
        classes={classes}
        defectLabel={defectLabel}
        onChangeParams={setSimParams}
        onApplyBoxes={(newBoxes, sourceLabel) => {
          if (!activeFrame || newBoxes.length === 0) return;
          const unique = newBoxes.filter(
            (nb) => !activeFrame.boxes.some((ex) => computeIoU(ex.rect, nb.rect) > 0.5),
          );
          if (unique.length > 0) {
            updateFrame(activeFrame.id, (prev) => ({
              ...prev,
              boxes: [...prev.boxes, ...unique],
              dirty: true,
            }));
            setSelectedBoxId(unique[0].id);
          }
          setStatusMessage(
            `${sourceLabel}: đã thêm ${unique.length} khung lỗi vào ${activeFrame.name} (lọc trùng IoU > 0,5).`,
          );
        }}
        onClose={() => setSimModalOpen(false)}
      />

      <BndBoxGridModal
        open={gridModalOpen}
        frames={frames}
        classes={classes}
        onJumpToBox={(frameId, boxId) => {
          setActiveFrameId(frameId);
          setSelectedBoxId(boxId);
          setStatusMessage('Đã chuyển tới khung được chọn từ Xem lưới khung bao.');
        }}
        onClose={() => setGridModalOpen(false)}
      />

      <StatisticsModal
        open={statsModalOpen}
        frames={frames}
        onClose={() => setStatsModalOpen(false)}
      />

      <BatchEditModal
        open={batchEditOpen}
        classes={classes}
        canUndo={batchUndoSnapshot !== null}
        onExecuteBatch={handleExecuteBatchEdit}
        onUndoBatch={() => {
          if (!batchUndoSnapshot) return;
          pushUndo('Hoàn tác xử lý lô');
          setFrames(batchUndoSnapshot);
          setBatchUndoSnapshot(null);
          setStatusMessage('Đã hoàn tác thao tác xử lý nhãn hàng loạt.');
        }}
        onClose={() => setBatchEditOpen(false)}
      />

      <CropMaterialsModal
        open={cropModalOpen}
        frames={frames}
        onClose={() => setCropModalOpen(false)}
      />

      <AuditReportModal
        open={auditModalOpen}
        onClose={() => setAuditModalOpen(false)}
      />

      <ShortcutsSheet open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      <BenchmarkQaSheet open={benchmarkOpen} onClose={() => setBenchmarkOpen(false)} />

      <DiskFolderModal
        open={diskModalOpen}
        current={diskWs}
        recentDirs={recentDiskDirs}
        progress={diskProgress}
        onOpen={handleOpenDiskWorkspace}
        onClose={() => {
          setDiskModalOpen(false);
          setDiskProgress(null);
        }}
      />
      <PcDesktopModal
        open={pcModalOpen}
        isOnline={isOnline}
        isInstallable={pwa.isInstallable}
        isInstalled={pwa.isInstalled}
        isElectron={pwa.isElectron}
        isIOS={pwa.isIOS}
        isInIframe={pwa.isInIframe}
        connectedFolderName={connectedFolderName}
        hasDirectSave={canDirectSave}
        bgModel={bgModel}
        onPromptInstall={pwa.promptInstall}
        onOpenDirectFolder={() => void handleOpenPcDirectFolder()}
        onOpenFallbackFolder={() => folderInputRef.current?.click()}
        onSaveSimulationIni={() => void handleSaveSimulationIniToPc()}
        onClose={() => setPcModalOpen(false)}
      />

      <OfflineIndicator isOnline={isOnline} />
    </div>
  );
}
