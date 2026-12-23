// Thư mục ảnh trên ổ đĩa cho bản .exe, làm theo bản HPLabel gốc (D:\Tools\HPLabel):
// thư mục ảnh nguồn + thư mục lưu nhãn riêng (tùy chọn) + quét đa cấp image/ + label/.
// Đọc/ghi qua cầu nối Electron (electron/diskFs.cjs), nên dùng được đường dẫn thật như D:\DuLieu_X600.
import type { BackgroundRoiModel, ExportFormat, ImageFrame } from '../vision/types';
import { formatAnnotationOutput } from '../vision/exportFormats';
import { parseAnnotationByFilename, parseBackgroundRoiIni } from '../vision/importAnnotations';
import { decodeImageFile } from './pcFileSystem';

export interface DiskWorkspace {
  imageDir: string;
  /** Thư mục lưu nhãn riêng; null = cạnh ảnh, hoặc ../label khi quét đa cấp và ảnh nằm trong image/. */
  labelDir: string | null;
  multilevel: boolean;
  /** Thư mục thực sẽ ghi nhãn (ảnh đầu tiên), chỉ để hiển thị. */
  labelTarget?: string;
}

interface DiskOpenItem {
  path: string;
  name: string;
  annotationPath: string | null;
  annotationName: string | null;
  annotationContent: string | null;
}

interface DiskOpenResponse {
  imageDir: string;
  labelDir: string | null;
  multilevel: boolean;
  labelTarget: string;
  classes: string[];
  iniText: string | null;
  items: DiskOpenItem[];
}

export interface DesktopDiskBridge {
  isElectron: boolean;
  platform: string;
  version: string;
  selectDirectory?: (opts: { title?: string; defaultPath?: string }) => Promise<string | null>;
  openDir?: (opts: DiskWorkspace) => Promise<DiskOpenResponse>;
  readImage?: (filePath: string) => Promise<Uint8Array>;
  saveLabel?: (opts: {
    imagePath: string;
    labelDir: string | null;
    multilevel: boolean;
    extension: string;
    content: string;
    classes: string[];
    format: ExportFormat;
  }) => Promise<string>;
  backupLabels?: (files: string[]) => Promise<{ backupDir: string | null; count: number }>;
  showInFolder?: (targetPath: string) => Promise<boolean>;
  openPath?: (targetPath: string) => Promise<string>;
  setDirtyCount?: (count: number) => void;
  setAutoSave?: (on: boolean) => void;
  onSaveBeforeClose?: (handler: () => Promise<boolean>) => () => void;
}

declare global {
  interface Window {
    hplabelDesktop?: DesktopDiskBridge;
  }
}

/** Cầu nối đọc/ghi ổ đĩa của bản .exe; null khi chạy trên trình duyệt. */
export function getDiskBridge(): Required<Pick<DesktopDiskBridge, 'openDir' | 'readImage' | 'saveLabel'>> &
  DesktopDiskBridge | null {
  if (typeof window === 'undefined') return null;
  const b = window.hplabelDesktop;
  if (!b?.openDir || !b.readImage || !b.saveLabel) return null;
  return b as Required<Pick<DesktopDiskBridge, 'openDir' | 'readImage' | 'saveLabel'>> & DesktopDiskBridge;
}

// ---------- Thư mục gần đây ----------
const RECENT_KEY = 'hplabel_recent_disk_dirs';

export function readRecentDiskDirs(): DiskWorkspace[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(raw)
      ? raw.filter((r) => r && typeof r.imageDir === 'string').slice(0, 8)
      : [];
  } catch {
    return [];
  }
}

export function rememberDiskDir(ws: DiskWorkspace): DiskWorkspace[] {
  const entry: DiskWorkspace = { imageDir: ws.imageDir, labelDir: ws.labelDir, multilevel: ws.multilevel };
  const list = [entry, ...readRecentDiskDirs().filter((r) => r.imageDir.toLowerCase() !== ws.imageDir.toLowerCase())].slice(
    0,
    8,
  );
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    // bỏ qua
  }
  return list;
}

export interface DiskOpenResult {
  workspace: DiskWorkspace;
  frames: ImageFrame[];
  classes: string[];
  bgModel: BackgroundRoiModel | null;
  detectedFormat: ExportFormat | null;
  importedAnnotationCount: number;
  skippedCount: number;
}

function pathName(p: string): string {
  return p.split(/[\\/]/).filter(Boolean).pop() ?? p;
}

/** Mở thư mục ảnh trên ổ đĩa, đọc ảnh và nhãn có sẵn. */
export async function openDiskWorkspace(
  ws: DiskWorkspace,
  existingClasses: string[],
  onProgress?: (done: number, total: number) => void,
): Promise<DiskOpenResult> {
  const bridge = getDiskBridge();
  if (!bridge) throw new Error('Chỉ bản .exe mới mở được thư mục trực tiếp trên ổ đĩa.');
  const res = await bridge.openDir(ws);
  const classes = [...existingClasses];
  for (const c of res.classes) if (!classes.includes(c)) classes.push(c);

  let bgModel: BackgroundRoiModel | null = null;
  if (res.iniText) {
    try {
      bgModel = parseBackgroundRoiIni(res.iniText);
    } catch {
      bgModel = null;
    }
  }

  const frames: ImageFrame[] = [];
  let importedAnnotationCount = 0;
  let skippedCount = 0;
  let detectedFormat: ExportFormat | null = null;
  for (let i = 0; i < res.items.length; i++) {
    const item = res.items[i];
    onProgress?.(i, res.items.length);
    try {
      const bytes = await bridge.readImage(item.path);
      const blob = Object.assign(new Blob([bytes as BlobPart]), { name: item.name });
      const { width, height, rgba } = await decodeImageFile(blob);
      let boxes: ImageFrame['boxes'] = [];
      let verified = false;
      if (item.annotationContent !== null && item.annotationName) {
        const parsed = parseAnnotationByFilename(item.annotationName, item.annotationContent, width, height, classes, item.name);
        boxes = parsed.boxes;
        verified = Boolean(parsed.verified);
        if (!detectedFormat && parsed.boxes.length > 0) detectedFormat = parsed.detectedFormat;
        if (parsed.boxes.length > 0) importedAnnotationCount++;
        for (const c of parsed.discoveredClasses) if (!classes.includes(c)) classes.push(c);
      }
      frames.push({
        id: `disk-${i}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        name: item.name,
        width,
        height,
        isSynthetic: false,
        rgba,
        boxes,
        verified,
        dirty: false,
        hasLabelFile: Boolean(item.annotationPath),
        diskPath: item.path,
        annotationPath: item.annotationPath,
      });
    } catch {
      skippedCount++;
    }
  }
  onProgress?.(res.items.length, res.items.length);

  return {
    workspace: { imageDir: res.imageDir, labelDir: res.labelDir, multilevel: res.multilevel, labelTarget: res.labelTarget },
    frames,
    classes,
    bgModel,
    detectedFormat,
    importedAnnotationCount,
    skippedCount,
  };
}

/** Ghi nhãn một ảnh ra ổ đĩa theo quy tắc bản gốc; trả về đường dẫn tệp đã ghi. */
export async function saveFrameToDisk(
  frame: ImageFrame,
  ws: DiskWorkspace,
  format: ExportFormat,
  classes: string[],
  labelDirOverride?: string,
): Promise<string> {
  const bridge = getDiskBridge();
  if (!bridge || !frame.diskPath) throw new Error('Ảnh này chưa liên kết với tệp trên ổ đĩa.');
  const allClasses = Array.from(new Set([...classes, ...frame.boxes.map((b) => b.label)]));
  const { content, extension } = formatAnnotationOutput(frame, format, allClasses);
  return bridge.saveLabel({
    imagePath: frame.diskPath,
    labelDir: labelDirOverride ?? ws.labelDir,
    multilevel: ws.multilevel,
    extension,
    content,
    classes: allClasses,
    format,
  });
}

/** Sao lưu tệp nhãn đang có trước thao tác hàng loạt, vào thư mục dữ liệu của app (label-backups). */
export async function backupDiskLabels(frames: ImageFrame[]): Promise<string | null> {
  const bridge = getDiskBridge();
  if (!bridge?.backupLabels) return null;
  const files = frames.map((f) => f.annotationPath).filter((p): p is string => Boolean(p));
  const res = await bridge.backupLabels(files);
  return res.backupDir;
}

/** Mô tả ngắn nơi lưu nhãn. */
export function describeDiskLabelTarget(ws: DiskWorkspace): string {
  if (ws.labelTarget) return ws.labelTarget;
  if (ws.labelDir) return ws.labelDir;
  if (ws.multilevel && /^image$/i.test(pathName(ws.imageDir))) return `${ws.imageDir.replace(/[\\/][^\\/]+$/, '')}\\label`;
  return ws.multilevel ? `${ws.imageDir} (thư mục label cạnh image, hoặc cạnh ảnh)` : `${ws.imageDir} (cạnh ảnh)`;
}

export { pathName as diskPathName };
