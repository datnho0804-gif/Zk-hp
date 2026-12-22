import type { BackgroundRoiModel, ExportFormat, ImageFrame } from '../vision/types';
import { formatAnnotationOutput } from '../vision/exportFormats';
import {
  parseAnnotationByFilename,
  parseBackgroundRoiIni,
  serializeBackgroundRoiIni,
} from '../vision/importAnnotations';

const IMAGE_EXT_RE = /\.(png|jpe?g|bmp|webp)$/i;
const ANN_EXT_RE = /\.(xml|txt|json)$/i;

export interface PcDirectoryHandleLike {
  name: string;
  entries(): AsyncIterableIterator<[string, FileSystemHandle]>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileSystemFileHandle>;
  getDirectoryHandle?(name: string, options?: { create?: boolean }): Promise<PcDirectoryHandleLike>;
}

export interface PcFolderLoadResult {
  folderName: string;
  dirHandle: PcDirectoryHandleLike | null;
  frames: ImageFrame[];
  bgModel: BackgroundRoiModel | null;
  discoveredClasses: string[];
  importedAnnotationCount: number;
  detectedFormat: ExportFormat | null;
  skippedCount: number;
}

export function isDirectoryPickerSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return 'showDirectoryPicker' in window;
}

export function isRunningInsideIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function getBaseStem(fileName: string): string {
  const noExt = fileName.replace(/\.[^.]+$/, '');
  return noExt.replace(/_obb$/i, '').toLowerCase();
}

async function decodeImageFile(file: File): Promise<{
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Không thể giải mã tệp ảnh ${file.name}`));
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Trình duyệt không hỗ trợ Canvas 2D.');
    ctx.drawImage(img, 0, 0);
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return { width: canvas.width, height: canvas.height, rgba: imgData.data };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function buildFramesFromFileMap(
  imageFiles: File[],
  textFiles: Map<string, File>,
  existingClasses: string[],
  folderName: string,
  dirHandle: PcDirectoryHandleLike | null,
): Promise<PcFolderLoadResult> {
  // Check classes.txt & simulation.ini first
  const mergedClasses = [...existingClasses];
  const classesFile = textFiles.get('classes.txt');
  if (classesFile) {
    try {
      const clsText = await classesFile.text();
      for (const line of clsText.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed && !mergedClasses.includes(trimmed)) {
          mergedClasses.push(trimmed);
        }
      }
    } catch {
      // Ignore unreadable classes.txt
    }
  }

  let bgModel: BackgroundRoiModel | null = null;
  const simIniFile = textFiles.get('simulation.ini');
  if (simIniFile) {
    try {
      const iniText = await simIniFile.text();
      bgModel = parseBackgroundRoiIni(iniText);
    } catch {
      // Ignore unreadable simulation.ini
    }
  }

  // Index annotation files by base stem (prefer _obb.txt -> .xml -> .txt -> .json)
  const annByStem = new Map<string, File[]>();
  for (const [lowerName, file] of textFiles.entries()) {
    if (lowerName === 'classes.txt' || lowerName === 'simulation.ini') continue;
    if (!ANN_EXT_RE.test(lowerName)) continue;
    const stem = getBaseStem(file.name);
    const list = annByStem.get(stem) ?? [];
    list.push(file);
    annByStem.set(stem, list);
  }

  // Sort image files naturally
  imageFiles.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

  const frames: ImageFrame[] = [];
  let importedAnnotationCount = 0;
  let skippedCount = 0;
  let detectedFormat: ExportFormat | null = null;

  for (const imgFile of imageFiles) {
    try {
      const { width, height, rgba } = await decodeImageFile(imgFile);
      const stem = getBaseStem(imgFile.name);
      const candidates = annByStem.get(stem) ?? [];

      // Pick best matching annotation file (.xml > _obb.txt > .txt > .json)
      candidates.sort((a, b) => {
        const score = (n: string) => {
          const l = n.toLowerCase();
          if (l.endsWith('.xml')) return 0;
          if (l.endsWith('_obb.txt')) return 1;
          if (l.endsWith('.txt')) return 2;
          return 3;
        };
        return score(a.name) - score(b.name);
      });

      let boxes: ImageFrame['boxes'] = [];
      let verified = false;

      if (candidates.length > 0) {
        const annFile = candidates[0];
        const annText = await annFile.text();
        const parsed = parseAnnotationByFilename(
          annFile.name,
          annText,
          width,
          height,
          mergedClasses,
          imgFile.name,
        );
        boxes = parsed.boxes;
        verified = Boolean(parsed.verified);
        if (!detectedFormat && parsed.boxes.length > 0) {
          detectedFormat = parsed.detectedFormat;
        }
        if (parsed.boxes.length > 0) importedAnnotationCount++;
        for (const cls of parsed.discoveredClasses) {
          if (!mergedClasses.includes(cls)) mergedClasses.push(cls);
        }
      }

      frames.push({
        id: `pc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: imgFile.name,
        width,
        height,
        isSynthetic: false,
        rgba,
        boxes,
        verified,
        dirty: false,
      });
    } catch {
      skippedCount++;
    }
  }

  return {
    folderName,
    dirHandle,
    frames,
    bgModel,
    discoveredClasses: mergedClasses,
    importedAnnotationCount,
    detectedFormat,
    skippedCount,
  };
}

/**
 * Opens a real local PC folder via the File System Access API (`showDirectoryPicker`),
 * reading images + matching XML/YOLO/YOLO-OBB/CreateML labels + `classes.txt` + `simulation.ini`.
 */
export async function openLocalPcDirectory(existingClasses: string[]): Promise<PcFolderLoadResult> {
  const picker = (
    window as unknown as {
      showDirectoryPicker?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<PcDirectoryHandleLike>;
    }
  ).showDirectoryPicker;

  if (!picker) {
    throw new Error('Trình duyệt hiện tại chưa hỗ trợ mở trực tiếp ổ đĩa (File System Access API).');
  }

  const dirHandle = await picker({ mode: 'readwrite' });
  const imageFiles: File[] = [];
  const textFiles = new Map<string, File>();

  for await (const [entryName, handle] of dirHandle.entries()) {
    if (handle.kind !== 'file') continue;
    const file = await (handle as FileSystemFileHandle).getFile();
    const lower = entryName.toLowerCase();
    if (IMAGE_EXT_RE.test(lower)) {
      imageFiles.push(file);
    } else if (ANN_EXT_RE.test(lower) || lower === 'simulation.ini') {
      textFiles.set(lower, file);
    }
  }

  return buildFramesFromFileMap(imageFiles, textFiles, existingClasses, dirHandle.name, dirHandle);
}

/**
 * Universal folder loader fallback using `<input type="file" webkitdirectory />`.
 * Works even inside iframes or Firefox/Safari where `showDirectoryPicker` is unavailable.
 */
export async function loadFilesFromFolderInput(
  fileList: FileList,
  existingClasses: string[],
): Promise<PcFolderLoadResult> {
  const files = Array.from(fileList);
  const firstRel = (files[0] as File & { webkitRelativePath?: string })?.webkitRelativePath ?? '';
  const folderName = firstRel.includes('/') ? firstRel.split('/')[0] : 'Thư mục cục bộ';

  const imageFiles: File[] = [];
  const textFiles = new Map<string, File>();

  for (const file of files) {
    // Chỉ đọc tệp ở cấp đầu của thư mục (giống khi mở bằng showDirectoryPicker), để không lẫn
    // ảnh/nhãn trong thư mục con như `_sao_luu_nhan`.
    const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath ?? '';
    if (rel.split('/').length > 2) continue;
    const lower = file.name.toLowerCase();
    if (IMAGE_EXT_RE.test(lower)) {
      imageFiles.push(file);
    } else if (ANN_EXT_RE.test(lower) || lower === 'simulation.ini') {
      textFiles.set(lower, file);
    }
  }

  return buildFramesFromFileMap(imageFiles, textFiles, existingClasses, folderName, null);
}

/**
 * Directly writes the annotation file (and `classes.txt` for YOLO/YOLO-OBB) back into the connected PC folder.
 */
export async function saveAnnotationToPcDirectory(
  dirHandle: PcDirectoryHandleLike,
  frame: ImageFrame,
  format: ExportFormat,
  classes: string[],
): Promise<string> {
  const { content, extension } = formatAnnotationOutput(frame, format, classes);
  const baseName = frame.name.replace(/\.[^.]+$/, '');
  const outName = `${baseName}${extension}`;

  const fileHandle = await dirHandle.getFileHandle(outName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(content);
  await writable.close();

  if (format === 'YOLO' || format === 'YOLO-OBB') {
    const clsHandle = await dirHandle.getFileHandle('classes.txt', { create: true });
    const clsWriter = await clsHandle.createWritable();
    await clsWriter.write(classes.join('\n') + '\n');
    await clsWriter.close();
  }

  return outName;
}

/**
 * Saves `[BackgroundRoi]` to `simulation.ini` directly inside the connected PC folder.
 */
export async function saveSimulationIniToPcDirectory(
  dirHandle: PcDirectoryHandleLike,
  bgModel: BackgroundRoiModel,
): Promise<void> {
  const fileHandle = await dirHandle.getFileHandle('simulation.ini', { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(serializeBackgroundRoiIni(bgModel) + '\n');
  await writable.close();
}

/**
 * Sao lưu nhãn hiện tại của các ảnh vào thư mục con `_sao_luu_nhan/<thời điểm>` trong thư mục PC
 * trước một thao tác hàng loạt (tách khung, dọn khung). Trả về đường dẫn tương đối của bản sao lưu.
 */
export async function backupAnnotationsToPcDirectory(
  dirHandle: PcDirectoryHandleLike,
  frames: ImageFrame[],
  format: ExportFormat,
  classes: string[],
): Promise<string> {
  if (!dirHandle.getDirectoryHandle) {
    throw new Error('Thư mục này không cho phép tạo thư mục con để sao lưu.');
  }
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  const root = await dirHandle.getDirectoryHandle('_sao_luu_nhan', { create: true });
  if (!root.getDirectoryHandle) throw new Error('Không tạo được thư mục sao lưu.');
  const target = await root.getDirectoryHandle(stamp, { create: true });
  for (const f of frames) {
    if (f.boxes.length === 0) continue;
    await saveAnnotationToPcDirectory(target, f, format, classes);
  }
  return `_sao_luu_nhan/${stamp}`;
}
