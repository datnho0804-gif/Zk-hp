import type { BackgroundRoiModel, ChannelRange, Rect } from './types';

function percentileSorted(sorted: Int16Array | Uint8Array, p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.floor((p / 100) * (sorted.length - 1))),
  );
  return sorted[idx];
}

function learnChannel(values: Int16Array): ChannelRange {
  values.sort();
  return {
    min: percentileSorted(values, 0.5),
    max: percentileSorted(values, 99.5),
  };
}

/**
 * Learns the 6-channel (R, G, B, B-R, B-G, G-R) background model from an empty conveyor belt ROI
 * using 0.5% - 99.5% percentiles, plus a configurable safety margin (default ±14, range 4..50).
 */
export function learnBackgroundModel(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  rawRoi: Rect,
  margin = 14,
  sourceImageId = '',
): BackgroundRoiModel {
  const x0 = Math.max(0, Math.min(width - 1, Math.floor(rawRoi.x)));
  const y0 = Math.max(0, Math.min(height - 1, Math.floor(rawRoi.y)));
  const x1 = Math.max(x0 + 1, Math.min(width, Math.ceil(rawRoi.x + rawRoi.w)));
  const y1 = Math.max(y0 + 1, Math.min(height, Math.ceil(rawRoi.y + rawRoi.h)));
  const w = x1 - x0;
  const h = y1 - y0;

  if (w < 8 || h < 8) {
    throw new Error('Khung Nền phải có kích thước tối thiểu 8×8 px.');
  }

  const count = w * h;
  const rArr = new Int16Array(count);
  const gArr = new Int16Array(count);
  const bArr = new Int16Array(count);
  const brArr = new Int16Array(count);
  const bgArr = new Int16Array(count);
  const grArr = new Int16Array(count);

  let graySum = 0;
  let k = 0;
  for (let y = y0; y < y1; y++) {
    const rowOff = y * width * 4;
    for (let x = x0; x < x1; x++) {
      const idx = rowOff + x * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      rArr[k] = r;
      gArr[k] = g;
      bArr[k] = b;
      brArr[k] = b - r;
      bgArr[k] = b - g;
      grArr[k] = g - r;
      graySum += 0.299 * r + 0.587 * g + 0.114 * b;
      k++;
    }
  }

  const clampedMargin = Math.max(4, Math.min(50, Math.round(margin)));

  return {
    roi: { x: x0, y: y0, w, h },
    margin: clampedMargin,
    channels: {
      r: learnChannel(rArr),
      g: learnChannel(gArr),
      b: learnChannel(bArr),
      br: learnChannel(brArr),
      bg: learnChannel(bgArr),
      gr: learnChannel(grArr),
    },
    bgGrayMean: graySum / count,
    bgPixelCount: count,
    sourceImageId,
  };
}

/**
 * Computes binary foreground mask (1 = foreground, 0 = background) and background gray mean.
 * If bgModel is provided, uses the 6-channel Khung Nền model (0.5%-99.5% ± margin).
 * Otherwise falls back to legacy 3px-border RGB distance segmentation.
 */
export function computeForegroundMask(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  bgModel: BackgroundRoiModel | null,
): { mask: Uint8Array; bgGrayMean: number } {
  const total = width * height;
  const mask = new Uint8Array(total);

  if (bgModel) {
    const m = bgModel.margin;
    const rMin = bgModel.channels.r.min - m;
    const rMax = bgModel.channels.r.max + m;
    const gMin = bgModel.channels.g.min - m;
    const gMax = bgModel.channels.g.max + m;
    const bMin = bgModel.channels.b.min - m;
    const bMax = bgModel.channels.b.max + m;
    const brMin = bgModel.channels.br.min - m;
    const brMax = bgModel.channels.br.max + m;
    const bgMin = bgModel.channels.bg.min - m;
    const bgMax = bgModel.channels.bg.max + m;
    const grMin = bgModel.channels.gr.min - m;
    const grMax = bgModel.channels.gr.max + m;

    for (let i = 0; i < total; i++) {
      const idx = i * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      const br = b - r;
      const bg = b - g;
      const gr = g - r;

      const isBg =
        r >= rMin &&
        r <= rMax &&
        g >= gMin &&
        g <= gMax &&
        b >= bMin &&
        b <= bMax &&
        br >= brMin &&
        br <= brMax &&
        bg >= bgMin &&
        bg <= bgMax &&
        gr >= grMin &&
        gr <= grMax;

      mask[i] = isBg ? 0 : 1;
    }

    if (bgModel.ignoreXRanges) {
      // Nền tự học: tìm thành băng tải riêng cho từng ảnh, vì mỗi camera có thể có thành băng tải
      // ở phía khác nhau (ảnh X600 thật: camera 0 ở mép phải, camera 1 ở mép trái).
      applyIgnoreXRanges(mask, width, height, detectRailsInImage(rgba, width, height, bgModel));
    }
    return { mask, bgGrayMean: bgModel.bgGrayMean };
  }

  // Legacy 3px-border background estimate (affected by dark right rail & belt holes)
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let borderCount = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x < 3 || y < 3 || x >= width - 3 || y >= height - 3) {
        const idx = (y * width + x) * 4;
        rSum += rgba[idx];
        gSum += rgba[idx + 1];
        bSum += rgba[idx + 2];
        borderCount++;
      }
    }
  }
  const mr = rSum / Math.max(1, borderCount);
  const mg = gSum / Math.max(1, borderCount);
  const mb = bSum / Math.max(1, borderCount);
  const thresholdSq = 34 * 34;

  for (let i = 0; i < total; i++) {
    const idx = i * 4;
    const dr = rgba[idx] - mr;
    const dg = rgba[idx + 1] - mg;
    const db = rgba[idx + 2] - mb;
    mask[i] = dr * dr + dg * dg + db * db > thresholdSq ? 1 : 0;
  }

  const bgGrayMean = 0.299 * mr + 0.587 * mg + 0.114 * mb;
  return { mask, bgGrayMean };
}

/** Xóa tiền cảnh trong các dải cột thành băng tải để chúng không bao giờ thành khung. */
export function applyIgnoreXRanges(
  mask: Uint8Array,
  width: number,
  height: number,
  ranges: [number, number][] | undefined,
): void {
  if (!ranges || ranges.length === 0) return;
  for (const [a, b] of ranges) {
    const x0 = Math.max(0, Math.min(width - 1, Math.round(a)));
    const x1 = Math.max(0, Math.min(width - 1, Math.round(b)));
    if (x1 < x0) continue;
    for (let y = 0; y < height; y++) {
      mask.fill(0, y * width + x0, y * width + x1 + 1);
    }
  }
}

export interface AutoBackgroundSource {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface AutoBackgroundOptions {
  margin?: number;
  /** Số ảnh tối đa dùng để học (mặc định 24, lấy đều trong danh sách). */
  maxFrames?: number;
  /** Cạnh ô lưới vuông dùng để chọn vùng băng tải trống (px). */
  blockSize?: number;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) / 2)];
}

/**
 * Tìm các dải cột thành băng tải: cột khác hẳn màu mặt băng ở mọi ảnh và nối liền tới mép trái
 * hoặc mép phải ảnh. Trả về [x0, x1] (tính cả hai đầu).
 */
export function detectSideRails(sources: AutoBackgroundSource[]): [number, number][] {
  if (sources.length === 0) return [];
  const width = sources[0].width;
  // Trung vị màu từng cột (R, G, B) của mỗi ảnh, rồi trung vị qua các ảnh.
  const colR: number[][] = Array.from({ length: width }, () => []);
  const colG: number[][] = Array.from({ length: width }, () => []);
  const colB: number[][] = Array.from({ length: width }, () => []);
  for (const src of sources) {
    if (src.width !== width) continue;
    const stepY = Math.max(1, Math.floor(src.height / 96));
    for (let x = 0; x < width; x++) {
      const rs: number[] = [];
      const gs: number[] = [];
      const bs: number[] = [];
      for (let y = 0; y < src.height; y += stepY) {
        const idx = (y * width + x) * 4;
        rs.push(src.rgba[idx]);
        gs.push(src.rgba[idx + 1]);
        bs.push(src.rgba[idx + 2]);
      }
      colR[x].push(median(rs));
      colG[x].push(median(gs));
      colB[x].push(median(bs));
    }
  }
  const mr = colR.map(median);
  const mg = colG.map(median);
  const mb = colB.map(median);
  const beltR = median(mr);
  const beltG = median(mg);
  const beltB = median(mb);
  // Thành băng tải / viền máy: màu cột khác hẳn màu mặt băng (khoảng cách RGB > 40),
  // ví dụ dải xám đen cạnh băng xanh. Lỗ trên băng và hạt rải rác không đổi trung vị cột.
  const isRail = (x: number) =>
    Math.hypot(mr[x] - beltR, mg[x] - beltG, mb[x] - beltB) > 40;
  const maxRailWidth = Math.floor(width * 0.25);
  const ranges: [number, number][] = [];

  let l = 0;
  while (l < width && isRail(l)) l++;
  if (l > 0 && l <= maxRailWidth) ranges.push([0, Math.min(width - 1, l + 1)]);

  let r = width - 1;
  while (r >= 0 && isRail(r)) r--;
  if (r < width - 1 && width - 1 - r <= maxRailWidth) ranges.push([Math.max(0, r - 1), width - 1]);

  return ranges;
}

/** Màu mặt băng (R, G, B) suy từ giữa các dải kênh của Khung Nền. */
function beltColorOf(model: BackgroundRoiModel): [number, number, number] {
  const mid = (c: ChannelRange) => (c.min + c.max) / 2;
  return [mid(model.channels.r), mid(model.channels.g), mid(model.channels.b)];
}

/**
 * Tìm thành băng tải trên một ảnh: dải cột nối mép trái/phải có màu trung vị khác hẳn
 * màu mặt băng (khoảng cách RGB > 40), rộng tối đa 25 % ảnh.
 */
export function detectRailsInImage(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  model: BackgroundRoiModel,
): [number, number][] {
  const [br, bgc, bb] = beltColorOf(model);
  const stepY = Math.max(1, Math.floor(height / 64));
  const maxRailWidth = Math.floor(width * 0.25);
  const isRail = (x: number) => {
    const rs: number[] = [];
    const gs: number[] = [];
    const bs: number[] = [];
    for (let y = 0; y < height; y += stepY) {
      const idx = (y * width + x) * 4;
      rs.push(rgba[idx]);
      gs.push(rgba[idx + 1]);
      bs.push(rgba[idx + 2]);
    }
    return Math.hypot(median(rs) - br, median(gs) - bgc, median(bs) - bb) > 40;
  };
  const ranges: [number, number][] = [];
  let l = 0;
  while (l < width && l <= maxRailWidth && isRail(l)) l++;
  if (l > 0 && l <= maxRailWidth) ranges.push([0, Math.min(width - 1, l + 4)]); // +4 px: dải chuyển tiếp sát thành băng tải
  let r = width - 1;
  while (r >= 0 && width - 1 - r <= maxRailWidth && isRail(r)) r--;
  if (r < width - 1 && width - 1 - r <= maxRailWidth) ranges.push([Math.max(0, r - 4), width - 1]);
  return ranges;
}

/**
 * Học Khung Nền 6 kênh tự động từ nhiều ảnh (mặc định 24), không cần kéo khung trên băng trống:
 * 1. Tìm thành băng tải hai bên (dải cột tối nối mép ảnh) và bỏ qua chúng.
 * 2. Chia mỗi ảnh thành ô vuông; giữ các ô sáng và đều nhất (băng tải trống, gồm cả chấm lỗ).
 * 3. Học phân vị 0,5 %–99,5 % trên 6 kênh từ các ô đó, giống Khung Nền vẽ tay.
 */
export function autoLearnBackgroundModel(
  allSources: AutoBackgroundSource[],
  options: AutoBackgroundOptions = {},
): BackgroundRoiModel {
  const usable = allSources.filter((s) => s.rgba && s.width > 0 && s.height > 0);
  if (usable.length === 0) {
    throw new Error('Chưa có ảnh nào để học nền băng tải tự động.');
  }
  const width = usable[0].width;
  const sameSize = usable.filter((s) => s.width === width);
  const maxFrames = Math.max(1, options.maxFrames ?? 24);
  const picked: AutoBackgroundSource[] = [];
  if (sameSize.length <= maxFrames) {
    picked.push(...sameSize);
  } else {
    for (let i = 0; i < maxFrames; i++) {
      picked.push(sameSize[Math.floor((i * sameSize.length) / maxFrames)]);
    }
  }

  const rails = detectSideRails(picked);
  const inRail = (x: number) => rails.some(([a, b]) => x >= a - 2 && x <= b + 2);
  const block = Math.max(12, Math.round(options.blockSize ?? 32));

  interface BlockStat {
    src: AutoBackgroundSource;
    x0: number;
    y0: number;
    mean: number;
    std: number;
  }
  const blocks: BlockStat[] = [];
  for (const src of picked) {
    for (let y0 = 0; y0 + block <= src.height; y0 += block) {
      for (let x0 = 0; x0 + block <= src.width; x0 += block) {
        if (inRail(x0) || inRail(x0 + block - 1)) continue;
        let sum = 0;
        let sum2 = 0;
        let n = 0;
        for (let y = y0; y < y0 + block; y += 2) {
          for (let x = x0; x < x0 + block; x += 2) {
            const idx = (y * src.width + x) * 4;
            const g = 0.299 * src.rgba[idx] + 0.587 * src.rgba[idx + 1] + 0.114 * src.rgba[idx + 2];
            sum += g;
            sum2 += g * g;
            n++;
          }
        }
        const mean = sum / n;
        blocks.push({ src, x0, y0, mean, std: Math.sqrt(Math.max(0, sum2 / n - mean * mean)) });
      }
    }
  }
  if (blocks.length === 0) {
    throw new Error('Ảnh quá nhỏ để học nền tự động. Hãy vẽ Khung Nền bằng tay.');
  }

  // Ô băng trống: sáng (độ xám trong ±12 % mức của các ô sáng, để lấy cả dải băng hơi tối sát
  // thành băng tải) và ít biến động.
  const means = blocks.map((b) => b.mean).sort((a, b) => a - b);
  const brightRef = means[Math.floor(means.length * 0.75)];
  const stds = blocks.map((b) => b.std).sort((a, b) => a - b);
  const stdRef = stds[Math.floor(stds.length * 0.5)];
  let chosen = blocks.filter(
    (b) => Math.abs(b.mean - brightRef) <= Math.max(6, brightRef * 0.12) && b.std <= stdRef * 1.25 + 1,
  );
  if (chosen.length < 4) {
    chosen = [...blocks].sort((a, b) => b.mean - a.mean).slice(0, Math.max(4, Math.ceil(blocks.length * 0.3)));
  }

  // Giới hạn số điểm ảnh để học nhanh (~400k điểm).
  const totalPx = chosen.length * block * block;
  const stride = Math.max(1, Math.round(Math.sqrt(totalPx / 400000)));
  const cap = Math.ceil(totalPx / (stride * stride)) + chosen.length * block * 2;
  const rArr = new Int16Array(cap);
  const gArr = new Int16Array(cap);
  const bArr = new Int16Array(cap);
  const brArr = new Int16Array(cap);
  const bgArr = new Int16Array(cap);
  const grArr = new Int16Array(cap);
  let graySum = 0;
  let k = 0;
  for (const b of chosen) {
    for (let y = b.y0; y < b.y0 + block; y += stride) {
      for (let x = b.x0; x < b.x0 + block; x += stride) {
        if (k >= cap) break;
        const idx = (y * b.src.width + x) * 4;
        const r = b.src.rgba[idx];
        const g = b.src.rgba[idx + 1];
        const bl = b.src.rgba[idx + 2];
        rArr[k] = r;
        gArr[k] = g;
        bArr[k] = bl;
        brArr[k] = bl - r;
        bgArr[k] = bl - g;
        grArr[k] = g - r;
        graySum += 0.299 * r + 0.587 * g + 0.114 * bl;
        k++;
      }
    }
  }

  const margin = Math.max(4, Math.min(50, Math.round(options.margin ?? 14)));
  const first = chosen[0];
  return {
    roi: { x: first.x0, y: first.y0, w: block, h: block },
    margin,
    channels: {
      r: learnChannel(rArr.subarray(0, k)),
      g: learnChannel(gArr.subarray(0, k)),
      b: learnChannel(bArr.subarray(0, k)),
      br: learnChannel(brArr.subarray(0, k)),
      bg: learnChannel(bgArr.subarray(0, k)),
      gr: learnChannel(grArr.subarray(0, k)),
    },
    bgGrayMean: graySum / Math.max(1, k),
    bgPixelCount: k,
    sourceImageId: 'auto',
    ignoreXRanges: rails,
    autoLearnedFrames: picked.length,
  };
}

export function serializeBackgroundRoiIni(model: BackgroundRoiModel): string {
  return [
    '[BackgroundRoi]',
    `Enabled=1`,
    `Rect=${model.roi.x},${model.roi.y},${model.roi.w},${model.roi.h}`,
    `Margin=${model.margin}`,
    `R=${model.channels.r.min},${model.channels.r.max}`,
    `G=${model.channels.g.min},${model.channels.g.max}`,
    `B=${model.channels.b.min},${model.channels.b.max}`,
    `BMinusR=${model.channels.br.min},${model.channels.br.max}`,
    `BMinusG=${model.channels.bg.min},${model.channels.bg.max}`,
    `GMinusR=${model.channels.gr.min},${model.channels.gr.max}`,
    `BgGrayMean=${model.bgGrayMean.toFixed(2)}`,
  ].join('\n');
}
