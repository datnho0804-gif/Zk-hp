'use strict';

// Đọc/ghi thư mục ảnh trên ổ đĩa cho bản .exe, theo đúng cách bản HPLabel gốc (D:\Tools\HPLabel):
// - Mở "thư mục ảnh nguồn", tùy chọn "thư mục lưu nhãn riêng" và "quét đa cấp" (image/ + label/ lồng nhau).
// - Tìm nhãn: thư mục nhãn riêng → (đa cấp) ../label cạnh image/, ./label → cạnh ảnh.
// - Lưu nhãn: thư mục nhãn riêng → (đa cấp, ảnh trong image/) ../label → cạnh ảnh. Ghi qua tệp tạm.
// - Sao lưu trước thao tác hàng loạt: chép tệp nhãn đang có vào <userData>/label-backups/<ngày giờ>.
// - Sao lưu trước khi ghi đè (Ctrl+S, Tự lưu, khi thoát): bản nhãn cũ của mỗi tệp được chép MỘT lần mỗi phiên
//   vào <userData>/label-backups/<ngày giờ> truoc-khi-luu, nên Tự lưu chạy liên tục cũng không sinh nhiều bản sao.

const fs = require('fs');
const path = require('path');

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.bmp', '.webp', '.tif', '.tiff']);
const LABEL_EXTS = ['.xml', '_obb.txt', '.txt', '.json'];
const SKIP_DIRS = new Set(['label', 'image_cut', 'image_cut_ok', 'simulation', '_sao_luu_nhan']);

function naturalCompare(a, b) {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

function isDir(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function scanImagesSync(rootDir, multilevel) {
  const result = [];
  if (!isDir(rootDir)) return result;
  const walk = (dir, deep) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (deep && !SKIP_DIRS.has(entry.name.toLowerCase())) walk(full, true);
      } else if (entry.isFile() && IMAGE_EXTS.has(path.extname(entry.name).toLowerCase())) {
        result.push(full);
      }
    }
  };
  walk(rootDir, Boolean(multilevel));
  result.sort(naturalCompare);
  return result;
}

// Windows không phân biệt hoa thường: "LABEL" và "label" là một. Trên máy khác thì dò đúng tên có sẵn.
function resolveChildDir(parent, name) {
  const direct = path.join(parent, name);
  if (isDir(direct)) return direct;
  try {
    const hit = fs
      .readdirSync(parent, { withFileTypes: true })
      .find((e) => e.isDirectory() && e.name.toLowerCase() === name.toLowerCase());
    if (hit) return path.join(parent, hit.name);
  } catch {
    // bỏ qua
  }
  return direct;
}

const dirListingCache = new Map();
function listLower(dir) {
  let m = dirListingCache.get(dir);
  if (!m) {
    m = new Map();
    try {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.isFile()) m.set(e.name.toLowerCase(), e.name);
      }
    } catch {
      // thư mục không tồn tại
    }
    dirListingCache.set(dir, m);
  }
  return m;
}

function findLabelInDir(dir, stem) {
  const files = listLower(dir);
  const lowerStem = stem.toLowerCase();
  for (const ext of LABEL_EXTS) {
    const real = files.get(lowerStem + ext);
    if (real && real.toLowerCase() !== 'classes.txt') return path.join(dir, real);
  }
  return null;
}

function labelCandidateDirs(imgPath, labelDir, multilevel) {
  const dirs = [];
  if (labelDir) dirs.push(labelDir);
  if (multilevel) {
    const parentDir = path.dirname(imgPath);
    if (path.basename(parentDir).toLowerCase() === 'image') {
      dirs.push(resolveChildDir(path.dirname(parentDir), 'label'));
    }
    dirs.push(resolveChildDir(parentDir, 'label'));
  }
  dirs.push(path.dirname(imgPath));
  return dirs;
}

function findMatchingAnnotation(imgPath, labelDir, multilevel) {
  const stem = path.basename(imgPath, path.extname(imgPath));
  for (const dir of labelCandidateDirs(imgPath, labelDir, multilevel)) {
    const hit = findLabelInDir(dir, stem);
    if (hit) return hit;
  }
  return null;
}

function readLines(file) {
  try {
    if (!fs.statSync(file).isFile()) return [];
    return fs
      .readFileSync(file, 'utf-8')
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

function openDir({ imageDir, labelDir = null, multilevel = false } = {}) {
  dirListingCache.clear();
  resetSaveBackupSession();
  if (!imageDir || !isDir(String(imageDir))) {
    throw new Error(`Thư mục ảnh không tồn tại: ${String(imageDir || '')}`);
  }
  const imgRoot = path.resolve(String(imageDir));
  const lblRoot = labelDir ? path.resolve(String(labelDir)) : null;
  const imagePaths = scanImagesSync(imgRoot, multilevel);

  const classes = [];
  const pushClasses = (list) => {
    for (const c of list) if (!classes.includes(c)) classes.push(c);
  };
  if (lblRoot) pushClasses(readLines(path.join(lblRoot, 'classes.txt')));
  pushClasses(readLines(path.join(imgRoot, 'classes.txt')));
  pushClasses(readLines(path.join(imgRoot, 'predefined_classes.txt')));
  pushClasses(readLines(path.join(path.dirname(imgRoot), 'predefined_classes.txt')));

  let iniText = null;
  for (const iniName of ['simulation.ini', 'LabelimgConfig.ini']) {
    for (const dir of [imgRoot, lblRoot]) {
      if (!dir) continue;
      const p = path.join(dir, iniName);
      if (!iniText && fs.existsSync(p)) iniText = fs.readFileSync(p, 'utf-8');
    }
  }

  const items = imagePaths.map((fullPath) => {
    const annPath = findMatchingAnnotation(fullPath, lblRoot, multilevel);
    let annContent = null;
    if (annPath) {
      try {
        annContent = fs.readFileSync(annPath, 'utf-8');
      } catch {
        annContent = null;
      }
    }
    return {
      path: fullPath,
      name: path.basename(fullPath),
      annotationPath: annContent !== null ? annPath : null,
      annotationName: annContent !== null ? path.basename(annPath) : null,
      annotationContent: annContent,
    };
  });

  const labelTarget = items.length > 0 ? labelTargetDir(items[0].path, lblRoot, multilevel) : lblRoot || imgRoot;
  return { imageDir: imgRoot, labelDir: lblRoot, multilevel: Boolean(multilevel), labelTarget, classes, iniText, items };
}

function readImageFile(filePath) {
  const abs = path.resolve(String(filePath));
  if (!IMAGE_EXTS.has(path.extname(abs).toLowerCase())) throw new Error('Không phải tệp ảnh.');
  return fs.readFileSync(abs);
}

function atomicWriteText(targetPath, content) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, content, 'utf-8');
  try {
    fs.renameSync(tmpPath, targetPath);
  } catch {
    fs.copyFileSync(tmpPath, targetPath);
    fs.unlinkSync(tmpPath);
  }
}

/** Thư mục sẽ ghi nhãn của một ảnh, theo đúng quy tắc bản gốc. */
function labelTargetDir(imagePath, labelDir, multilevel) {
  const imgAbs = path.resolve(String(imagePath));
  if (labelDir) return path.resolve(String(labelDir));
  const parent = path.dirname(imgAbs);
  if (multilevel && path.basename(parent).toLowerCase() === 'image') {
    return resolveChildDir(path.dirname(parent), 'label');
  }
  return parent;
}

// Phiên sao lưu trước khi ghi đè: một thư mục cho mỗi lần mở thư mục ảnh, mỗi tệp nhãn chép một lần.
let saveBackup = { dir: null, done: new Set(), subdirs: new Map() };
function resetSaveBackupSession() {
  saveBackup = { dir: null, done: new Set(), subdirs: new Map() };
}

/**
 * Chép bản nhãn đang có trên đĩa trước khi ghi đè lần đầu trong phiên. Bỏ qua khi tệp chưa có
 * hoặc nội dung không đổi. Trả về đường dẫn bản sao (hoặc null).
 */
function backupBeforeOverwrite(targetPath, newContent, backupRoot) {
  if (!backupRoot) return null;
  const key = path.resolve(targetPath).toLowerCase();
  if (saveBackup.done.has(key)) return null;
  let old;
  try {
    old = fs.readFileSync(targetPath, 'utf-8');
  } catch {
    // Chưa có tệp nhãn: không có gì để sao lưu. Lần ghi sau trong phiên là bản app tự ghi, không cần chép.
    saveBackup.done.add(key);
    return null;
  }
  if (old === newContent) return null;
  if (!saveBackup.dir) saveBackup.dir = path.join(backupRoot, `${backupStamp()} truoc-khi-luu`);
  const srcDir = path.dirname(targetPath);
  let sub = saveBackup.subdirs.get(srcDir.toLowerCase());
  if (sub === undefined) {
    // Thư mục nhãn đầu tiên nằm ngay trong bản sao lưu; thư mục khác (quét đa cấp) vào 2\, 3\…
    sub = saveBackup.subdirs.size === 0 ? '' : String(saveBackup.subdirs.size + 1);
    saveBackup.subdirs.set(srcDir.toLowerCase(), sub);
    const dir = path.join(saveBackup.dir, sub);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, '_thu-muc-goc.txt'), srcDir, 'utf-8');
  }
  const dest = path.join(saveBackup.dir, sub, path.basename(targetPath));
  fs.writeFileSync(dest, old, 'utf-8');
  saveBackup.done.add(key);
  return dest;
}

function saveLabel(
  { imagePath, labelDir = null, multilevel = false, extension = '.xml', content, classes, format } = {},
  backupRoot = null,
) {
  if (!imagePath || typeof content !== 'string') throw new Error('Thiếu đường dẫn ảnh hoặc nội dung nhãn.');
  const imgAbs = path.resolve(String(imagePath));
  const stem = path.basename(imgAbs, path.extname(imgAbs));
  const targetDir = labelTargetDir(imgAbs, labelDir, multilevel);
  const ext = /^(\.xml|_obb\.txt|\.txt|\.json)$/i.test(String(extension)) ? String(extension) : '.xml';
  const targetPath = path.join(targetDir, `${stem}${ext}`);
  backupBeforeOverwrite(targetPath, content, backupRoot);
  atomicWriteText(targetPath, content);
  if ((format === 'YOLO' || format === 'YOLO-OBB') && Array.isArray(classes) && classes.length > 0) {
    atomicWriteText(path.join(targetDir, 'classes.txt'), classes.map(String).join('\n') + '\n');
  }
  return targetPath;
}

function backupStamp(now = new Date()) {
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 19)
    .replace('T', ' ')
    .replace(/:/g, '-');
}

/** Chép các tệp nhãn đang có vào <backupRoot>/<ngày giờ>, kèm _thu-muc-goc.txt ghi thư mục gốc. */
function backupLabels(files, backupRoot) {
  const sources = (Array.isArray(files) ? files : [])
    .map((f) => path.resolve(String(f)))
    .filter((f) => /\.(xml|txt|json)$/i.test(f) && fs.existsSync(f));
  if (sources.length === 0) return { backupDir: null, count: 0 };
  const backupDir = path.join(backupRoot, backupStamp());
  const dirs = Array.from(new Set(sources.map((f) => path.dirname(f))));
  dirs.forEach((dir, i) => {
    const target = dirs.length === 1 ? backupDir : path.join(backupDir, String(i + 1));
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(path.join(target, '_thu-muc-goc.txt'), dir, 'utf-8');
    const names = sources.filter((f) => path.dirname(f) === dir).map((f) => path.basename(f));
    if (fs.existsSync(path.join(dir, 'classes.txt'))) names.push('classes.txt');
    for (const name of names) fs.copyFileSync(path.join(dir, name), path.join(target, name));
  });
  return { backupDir, count: sources.length };
}

module.exports = {
  openDir,
  readImageFile,
  saveLabel,
  labelTargetDir,
  backupLabels,
  resetSaveBackupSession,
  scanImagesSync,
  findMatchingAnnotation,
};
