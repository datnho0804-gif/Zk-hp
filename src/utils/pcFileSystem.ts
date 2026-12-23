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
  /** Bố cục thư mục: ảnh và nhãn ở đâu, nhãn sẽ lưu vào đâu. */
  layout: PcFolderLayout;
  frames: ImageFrame[];
  bgModel: BackgroundRoiModel | null;
  discoveredClasses: string[];
  importedAnnotationCount: number;
  detectedFormat: ExportFormat | null;
  skippedCount: number;
}

/**
 * Bố cục thư mục giống bản Windows gốc: thư mục dự án chứa `IMAGE\` (ảnh .bmp) và `LABEL\` (nhãn .xml).
 * Nếu ảnh nằm ngay trong thư mục đã mở thì nhãn đọc/lưu cạnh ảnh (hoặc trong `LABEL\` nếu có sẵn).
 */
export interface PcFolderLayout {
  /** Tên thư mục con chứa ảnh (vd "IMAGE"), null nếu ảnh nằm ngay thư mục đã mở. */
  imageSubdir: string | null;
  /** Tên thư mục con chứa nhãn (vd "LABEL"), null nếu nhãn lưu cạnh ảnh. */
  labelSubdir: string | null;
}

const IMAGE_DIR_RE = /^(image|images|img|imgs|jpegimages|anh|hinh)$/i;
const LABEL_DIR_RE = /^(label|labels|annotation|annotations|xml|nhan)$/i;
/** Tên thư mục nhãn tạo mới khi ảnh nằm trong IMAGE\ mà chưa có thư mục nhãn (giống bản gốc). */
export const DEFAULT_LABEL_SUBDIR = 'LABEL';

/** Mô tả ngắn nơi lưu nhãn, để hiện trên thanh trạng thái. */
export function describeLabelTarget(folderName: string, layout: PcFolderLayout): string {
  if (layout.labelSubdir) return `${folderName}\\${layout.labelSubdir}`;
  if (layout.imageSubdir) return `${folderName}\\${layout.imageSubdir}`;
  return folderName;
}

/**
 * Lấy thư mục để ghi nhãn theo bố cục. Ảnh trong IMAGE\ mà chưa có thư mục nhãn thì tạo LABEL\.
 */
export async function getLabelDirectory(
  root: PcDirectoryHandleLike,
  layout: PcFolderLayout,
): Promise<PcDirectoryHandleLike> {
  if (layout.labelSubdir) {
    if (!root.getDirectoryHandle) throw new Error('Không mở được thư mục nhãn.');
    return root.getDirectoryHandle(layout.labelSubdir, { create: true });
  }
  return root;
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

export async function decodeImageFile(file: Blob & { name?: string }): Promise<{
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Không thể giải mã tệp ảnh ${file.name ?? ''}`));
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
  layout: PcFolderLayout,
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
        hasLabelFile: candidates.length > 0,
      });
    } catch {
      skippedCount++;
    }
  }

  return {
    folderName,
    dirHandle,
    layout,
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

  // Đọc cấp đầu: tệp ở gốc + thư mục con IMAGE\ / LABEL\ (nếu có).
  const rootImages: File[] = [];
  const rootText = new Map<string, File>();
  let imageDir: PcDirectoryHandleLike | null = null;
  let labelDir: PcDirectoryHandleLike | null = null;
  let imageSubdir: string | null = null;
  let labelSubdir: string | null = null;

  for await (const [entryName, handle] of dirHandle.entries()) {
    if (handle.kind === 'directory') {
      if (!imageDir && IMAGE_DIR_RE.test(entryName)) {
        imageDir = handle as unknown as PcDirectoryHandleLike;
        imageSubdir = entryName;
      } else if (!labelDir && LABEL_DIR_RE.test(entryName)) {
        labelDir = handle as unknown as PcDirectoryHandleLike;
        labelSubdir = entryName;
      }
      continue;
    }
    const lower = entryName.toLowerCase();
    if (IMAGE_EXT_RE.test(lower)) {
      rootImages.push(await (handle as FileSystemFileHandle).getFile());
    } else if (ANN_EXT_RE.test(lower) || lower === 'simulation.ini') {
      rootText.set(lower, await (handle as FileSystemFileHandle).getFile());
    }
  }

  const readFlat = async (dir: PcDirectoryHandleLike) => {
    const images: File[] = [];
    const text = new Map<string, File>();
    for await (const [entryName, handle] of dir.entries()) {
      if (handle.kind !== 'file') continue;
      const lower = entryName.toLowerCase();
      if (IMAGE_EXT_RE.test(lower)) images.push(await (handle as FileSystemFileHandle).getFile());
      else if (ANN_EXT_RE.test(lower) || lower === 'simulation.ini') {
        text.set(lower, await (handle as FileSystemFileHandle).getFile());
      }
    }
    return { images, text };
  };

  const imgPart = imageDir && rootImages.length === 0 ? await readFlat(imageDir) : null;
  const lblPart = labelDir ? await readFlat(labelDir) : null;
  const usesImageSubdir = Boolean(imgPart);

  const imageFiles = imgPart ? imgPart.images : rootImages;
  // Gộp tệp chữ: gốc < thư mục ảnh < thư mục nhãn (nhãn trong LABEL\ được ưu tiên).
  const textFiles = new Map<string, File>(rootText);
  if (imgPart) for (const [k, v] of imgPart.text) textFiles.set(k, v);
  if (lblPart) for (const [k, v] of lblPart.text) textFiles.set(k, v);

  const layout: PcFolderLayout = {
    imageSubdir: usesImageSubdir ? imageSubdir : null,
    labelSubdir: labelSubdir ?? (usesImageSubdir ? DEFAULT_LABEL_SUBDIR : null),
  };

  return buildFramesFromFileMap(imageFiles, textFiles, existingClasses, dirHandle.name, dirHandle, layout);
}

/**
 * Universal folder loader fallback using `<input type="file" webkitdirectory />`.
 * Works even inside iframes or Firefox/Safari where `showDirectoryPicker` is unavailable.
 * Chỉ đọc (không ghi lại được), nhưng hiểu cùng bố cục IMAGE\ + LABEL\ như khi mở trực tiếp.
 */
export async function loadFilesFromFolderInput(
  fileList: FileList,
  existingClasses: string[],
): Promise<PcFolderLoadResult> {
  const files = Array.from(fileList);
  const firstRel = (files[0] as File & { webkitRelativePath?: string })?.webkitRelativePath ?? '';
  const folderName = firstRel.includes('/') ? firstRel.split('/')[0] : 'Thư mục cục bộ';

  const rootImages: File[] = [];
  const rootText = new Map<string, File>();
  const subImages = new Map<string, File[]>();
  const subText = new Map<string, Map<string, File>>();

  for (const file of files) {
    // Chỉ đọc cấp đầu và một cấp thư mục con (IMAGE\, LABEL\); bỏ qua sâu hơn như `_sao_luu_nhan`.
    const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath ?? '';
    const parts = rel.split('/');
    if (parts.length > 3) continue;
    const sub = parts.length === 3 ? parts[1] : null;
    const lower = file.name.toLowerCase();
    const isImg = IMAGE_EXT_RE.test(lower);
    const isText = ANN_EXT_RE.test(lower) || lower === 'simulation.ini';
    if (!isImg && !isText) continue;
    if (!sub) {
      if (isImg) rootImages.push(file);
      else rootText.set(lower, file);
    } else if (isImg) {
      const list = subImages.get(sub) ?? [];
      list.push(file);
      subImages.set(sub, list);
    } else {
      const m = subText.get(sub) ?? new Map<string, File>();
      m.set(lower, file);
      subText.set(sub, m);
    }
  }

  const allSubs = new Set([...subImages.keys(), ...subText.keys()]);
  const imageSubdir = [...allSubs].find((n) => IMAGE_DIR_RE.test(n)) ?? null;
  const labelSubdir = [...allSubs].find((n) => LABEL_DIR_RE.test(n)) ?? null;
  const usesImageSubdir = Boolean(imageSubdir) && rootImages.length === 0;

  const imageFiles = usesImageSubdir ? subImages.get(imageSubdir!) ?? [] : rootImages;
  const textFiles = new Map<string, File>(rootText);
  if (usesImageSubdir) for (const [k, v] of subText.get(imageSubdir!) ?? []) textFiles.set(k, v);
  if (labelSubdir) for (const [k, v] of subText.get(labelSubdir) ?? []) textFiles.set(k, v);

  const layout: PcFolderLayout = {
    imageSubdir: usesImageSubdir ? imageSubdir : null,
    labelSubdir: labelSubdir ?? (usesImageSubdir ? DEFAULT_LABEL_SUBDIR : null),
  };
  return buildFramesFromFileMap(imageFiles, textFiles, existingClasses, folderName, null, layout);
}

/**
 * Directly writes the annotation file (and `classes.txt` for YOLO/YOLO-OBB) back into the connected PC folder.
 */
/** Phiên sao lưu trước khi ghi đè (trình duyệt): mỗi tệp nhãn chép một lần cho mỗi lần mở thư mục. */
export interface PcSaveBackupSession {
  root: PcDirectoryHandleLike;
  dirName: string | null;
  done: Set<string>;
}

export function createPcSaveBackupSession(root: PcDirectoryHandleLike): PcSaveBackupSession {
  return { root, dirName: null, done: new Set() };
}

function backupStampNow(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

async function backupExistingLabelOnce(
  dirHandle: PcDirectoryHandleLike,
  outName: string,
  newContent: string,
  session: PcSaveBackupSession,
): Promise<void> {
  const key = outName.toLowerCase();
  if (session.done.has(key)) return;
  let old: string;
  try {
    old = await (await dirHandle.getFileHandle(outName)).getFile().then((f) => f.text());
  } catch {
    session.done.add(key); // chưa có tệp nhãn: không có gì để sao lưu
    return;
  }
  if (old === newContent) return;
  const root = session.root;
  if (!root.getDirectoryHandle) return;
  if (!session.dirName) session.dirName = `${backupStampNow()}_truoc-khi-luu`;
  const backupRoot = await root.getDirectoryHandle('_sao_luu_nhan', { create: true });
  if (!backupRoot.getDirectoryHandle) return;
  const target = await backupRoot.getDirectoryHandle(session.dirName, { create: true });
  const w = await (await target.getFileHandle(outName, { create: true })).createWritable();
  await w.write(old);
  await w.close();
  session.done.add(key);
}

export async function saveAnnotationToPcDirectory(
  dirHandle: PcDirectoryHandleLike,
  frame: ImageFrame,
  format: ExportFormat,
  classes: string[],
  backupSession?: PcSaveBackupSession,
): Promise<string> {
  const { content, extension } = formatAnnotationOutput(frame, format, classes);
  const baseName = frame.name.replace(/\.[^.]+$/, '');
  const outName = `${baseName}${extension}`;
  // Chép bản nhãn cũ trước lần ghi đè đầu tiên trong phiên (Ctrl+S, Tự lưu); lỗi sao lưu không chặn việc lưu.
  if (backupSession) {
    try {
      await backupExistingLabelOnce(dirHandle, outName, content, backupSession);
    } catch {
      // bỏ qua
    }
  }
  // createWritable ghi vào tệp tạm, chỉ thay tệp thật khi close(): mất điện giữa chừng không làm hỏng nhãn cũ.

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
