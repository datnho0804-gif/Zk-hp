import { MANUFACTURER_LIMITS } from './types';
import type {
  BackgroundRoiModel,
  FeatureVector,
  ObbPolygon,
  Point2D,
  Rect,
  RoiLimits,
  SegmentedObject,
} from './types';
import { computeForegroundMask } from './backgroundModel';

export function computeIoU(a: Rect, b: Rect): number {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w);
  const y1 = Math.min(a.y + a.h, b.y + b.h);
  const iw = Math.max(0, x1 - x0);
  const ih = Math.max(0, y1 - y0);
  const inter = iw * ih;
  if (inter <= 0) return 0;
  const union = a.w * a.h + b.w * b.h - inter;
  return union <= 0 ? 0 : inter / union;
}

export function pointInRect(px: number, py: number, r: Rect): boolean {
  return px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h;
}

interface RawComponent {
  pixels: number[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  touchesEdge: boolean;
  touchesBlocked: boolean;
}

/**
 * Fills internal holes smaller than maxHoleArea inside a component so cracks / deep holes
 * inside a defective seed don't fragment it into multiple boxes.
 */
function fillInternalHoles(
  comp: RawComponent,
  width: number,
  maxHoleArea: number,
): number[] {
  const bw = comp.maxX - comp.minX + 3;
  const bh = comp.maxY - comp.minY + 3;
  const grid = new Uint8Array(bw * bh); // 0 = empty, 1 = fg, 2 = outside bg

  for (let i = 0; i < comp.pixels.length; i++) {
    const p = comp.pixels[i];
    const x = (p % width) - comp.minX + 1;
    const y = Math.floor(p / width) - comp.minY + 1;
    grid[y * bw + x] = 1;
  }

  // BFS from outer 1px border (0,0) to mark exterior background = 2
  const queue = new Int32Array(bw * bh);
  let head = 0;
  let tail = 0;
  grid[0] = 2;
  queue[tail++] = 0;

  while (head < tail) {
    const cur = queue[head++];
    const cx = cur % bw;
    const cy = Math.floor(cur / bw);

    if (cx > 0 && grid[cur - 1] === 0) {
      grid[cur - 1] = 2;
      queue[tail++] = cur - 1;
    }
    if (cx + 1 < bw && grid[cur + 1] === 0) {
      grid[cur + 1] = 2;
      queue[tail++] = cur + 1;
    }
    if (cy > 0 && grid[cur - bw] === 0) {
      grid[cur - bw] = 2;
      queue[tail++] = cur - bw;
    }
    if (cy + 1 < bh && grid[cur + bw] === 0) {
      grid[cur + bw] = 2;
      queue[tail++] = cur + bw;
    }
  }

  // Any remaining 0 pixels are internal holes
  const holePixels: number[] = [];
  for (let y = 1; y < bh - 1; y++) {
    for (let x = 1; x < bw - 1; x++) {
      if (grid[y * bw + x] === 0) {
        const gx = x - 1 + comp.minX;
        const gy = y - 1 + comp.minY;
        holePixels.push(gy * width + gx);
      }
    }
  }

  if (holePixels.length > 0 && holePixels.length <= maxHoleArea) {
    return comp.pixels.concat(holePixels);
  }
  return comp.pixels;
}

/** Đỉnh thấp hơn tỉ lệ này so với chỗ dày nhất thì không tính là một hạt riêng. */
const MIN_PEAK_SHARE = 0.62;
/** Chỗ hẹp nhất giữa hai đỉnh phải dưới tỉ lệ này so với đỉnh thấp hơn thì mới là hai hạt dính nhau. */
const NECK_RATIO = 0.86;
/** Vật dài mảnh (dây, rễ, que): dài hơn chỗ dày nhất từ số lần này trở lên, bề ngang tự nhiên không đều. */
const SLENDER = 3;
/** Với vật dài mảnh, chỉ tách khi eo thắt hẳn lại, để mỗi vật chỉ có một khung. */
const SLENDER_NECK_RATIO = 0.55;
/** Phần tách ra dài mảnh từ mức này trở lên được coi là một đoạn của sợi. */
const SLENDER_PART = 2.5;

/**
 * Separates touching seeds using exact Euclidean distance transform + watershed flooding.
 */
function splitTouchingComponent(
  pixels: number[],
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  width: number,
  typicalArea: number,
): number[][] {
  if (pixels.length < typicalArea * 1.48) {
    return [pixels];
  }

  const bw = maxX - minX + 3;
  const bh = maxY - minY + 3;
  const fg = new Uint8Array(bw * bh);
  for (let i = 0; i < pixels.length; i++) {
    const p = pixels[i];
    const x = (p % width) - minX + 1;
    const y = Math.floor(p / width) - minY + 1;
    fg[y * bw + x] = 1;
  }

  // Collect boundary background pixels for exact Euclidean distance transform
  const bgPointsX: number[] = [];
  const bgPointsY: number[] = [];
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      if (fg[y * bw + x] === 0) {
        // Keep only border background pixels adjacent to fg for speed
        const adj =
          (x > 0 && fg[y * bw + x - 1] === 1) ||
          (x + 1 < bw && fg[y * bw + x + 1] === 1) ||
          (y > 0 && fg[(y - 1) * bw + x] === 1) ||
          (y + 1 < bh && fg[(y + 1) * bw + x] === 1);
        if (adj) {
          bgPointsX.push(x);
          bgPointsY.push(y);
        }
      }
    }
  }

  const dist = new Float32Array(bw * bh);
  let maxDist = 0;
  for (let y = 1; y < bh - 1; y++) {
    for (let x = 1; x < bw - 1; x++) {
      if (fg[y * bw + x] === 0) continue;
      let minD2 = 1e9;
      for (let b = 0; b < bgPointsX.length; b++) {
        const dx = x - bgPointsX[b];
        const dy = y - bgPointsY[b];
        const d2 = dx * dx + dy * dy;
        if (d2 < minD2) minD2 = d2;
      }
      const d = Math.sqrt(minD2);
      dist[y * bw + x] = d;
      if (d > maxDist) maxDist = d;
    }
  }

  // Ngập nước theo khoảng cách giảm dần: mỗi đỉnh mở một vùng. Khi hai vùng gặp nhau, độ rộng tại chỗ
  // gặp cho biết đó là eo thắt giữa hai hạt hay chỉ là thân của cùng một vật. Đi theo thân vật nên vật cong
  // (dây, rễ, que) không bị cắt như khi đo eo trên đường thẳng nối hai đỉnh.
  const peakMinDist = Math.max(6.5, maxDist * MIN_PEAK_SHARE);
  const neckRatio = pixels.length / (4 * maxDist * maxDist) >= SLENDER ? SLENDER_NECK_RATIO : NECK_RATIO;
  const order: number[] = [];
  for (let i = 0; i < dist.length; i++) if (dist[i] > 0) order.push(i);
  order.sort((a, b) => dist[b] - dist[a]);

  const around = [-1, 1, -bw, bw, -bw - 1, -bw + 1, bw - 1, bw + 1];
  const label = new Int32Array(bw * bh).fill(-1);
  const parent: number[] = [];
  const peak: number[] = [];
  const find = (k: number): number => {
    while (parent[k] !== k) k = parent[k] = parent[parent[k]];
    return k;
  };
  const contacts: [number, number][] = [];
  for (const i of order) {
    // Điểm thuộc về vùng của láng giềng nằm sâu nhất trong vật, để viền hạt này không lấn sang hạt kia.
    let up = -1;
    for (const d of around) if (label[i + d] >= 0 && (up < 0 || dist[i + d] > dist[up])) up = i + d;
    if (up < 0) {
      label[i] = parent.length;
      parent.push(label[i]);
      peak.push(i);
      continue;
    }
    label[i] = label[up];
    for (const d of around) {
      if (label[i + d] < 0) continue;
      const own = find(label[i]), other = find(label[i + d]);
      if (other === own) continue;
      const [high, low] = dist[peak[own]] >= dist[peak[other]] ? [own, other] : [other, own];
      const lowD = dist[peak[low]];
      const dx = (peak[high] % bw) - (peak[low] % bw);
      const dy = Math.floor(peak[high] / bw) - Math.floor(peak[low] / bw);
      if (lowD < peakMinDist || dist[i] > lowD * neckRatio || dx * dx + dy * dy < 18 * 18) parent[low] = high;
      else contacts.push([low, high]);
    }
  }

  // Hai phần cùng dài mảnh nối nhau là một sợi có chỗ thon ở giữa, không phải hai hạt dính nhau.
  const area = new Map<number, number>();
  for (const i of order) area.set(find(label[i]), (area.get(find(label[i])) ?? 0) + 1);
  const slender = (k: number) => (area.get(k) ?? 0) / (4 * dist[peak[k]] ** 2) >= SLENDER_PART;
  const slenderPart = new Map([...area.keys()].map((k) => [k, slender(k)]));
  for (const [a, b] of contacts) {
    const ra = find(a), rb = find(b);
    if (ra !== rb && slenderPart.get(ra) && slenderPart.get(rb)) parent[ra] = rb;
  }

  const groups = new Map<number, number[]>();
  for (const p of pixels) {
    const k = find(label[(Math.floor(p / width) - minY + 1) * bw + (p % width) - minX + 1]);
    const g = groups.get(k);
    if (g) g.push(p);
    else groups.set(k, [p]);
  }
  return [...groups.values()];
}

export function buildSegmentedObject(
  id: number,
  pixels: number[],
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  bgGrayMean: number,
  ignoreEdge: boolean,
  minArea: number,
  maxArea: number,
  blockedCols: Uint8Array | null = null,
  edgeMode: EdgeMode = 'all',
): SegmentedObject {
  let minX = width;
  let maxX = 0;
  let minY = height;
  let maxY = 0;
  let sumX = 0;
  let sumY = 0;
  let touchesEdge = false;
  let touchesBlocked = false;

  const n = pixels.length;
  for (let i = 0; i < n; i++) {
    const p = pixels[i];
    const x = p % width;
    const y = Math.floor(p / width);
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    sumX += x;
    sumY += y;
    if (x <= 1 || y <= 1 || x >= width - 2 || y >= height - 2) {
      touchesEdge = true;
    }
    if (blockedCols && blockedCols[x] === 1) touchesBlocked = true;
  }

  const cx = sumX / n;
  const cy = sumY / n;

  // PCA for minimum oriented bounding box (OBB)
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const p = pixels[i];
    const dx = (p % width) - cx;
    const dy = Math.floor(p / width) - cy;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  const angleRad = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);

  let minU = 1e9;
  let maxU = -1e9;
  let minV = 1e9;
  let maxV = -1e9;
  for (let i = 0; i < n; i++) {
    const p = pixels[i];
    const dx = (p % width) - cx;
    const dy = Math.floor(p / width) - cy;
    const u = dx * cos + dy * sin;
    const v = -dx * sin + dy * cos;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }

  const obbLenU = Math.max(1, maxU - minU + 1);
  const obbLenV = Math.max(1, maxV - minV + 1);
  const major = Math.max(obbLenU, obbLenV);
  const minor = Math.max(1, Math.min(obbLenU, obbLenV));
  const aspectRatio = major / minor;
  const obbArea = obbLenU * obbLenV;
  const solidity = Math.min(1, n / Math.max(1, obbArea));

  const toImg = (u: number, v: number): Point2D => [
    Math.max(0, Math.min(width - 1, cx + u * cos - v * sin)),
    Math.max(0, Math.min(height - 1, cy + u * sin + v * cos)),
  ];
  const obb: ObbPolygon = [
    toImg(minU, minV),
    toImg(maxU, minV),
    toImg(maxU, maxV),
    toImg(minU, maxV),
  ];

  // Intensity & color features (excluding 2px outer border when computing core absorption & dark spots!)
  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const localMask = new Uint8Array(bw * bh);
  for (let i = 0; i < n; i++) {
    const p = pixels[i];
    localMask[(Math.floor(p / width) - minY) * bw + ((p % width) - minX)] = 1;
  }

  const interiorGrays: number[] = [];
  let sumRB = 0;
  let sumG = 0;
  let sumR = 0;
  let sumGreen = 0;
  let sumB = 0;
  let interiorCount = 0;

  for (let i = 0; i < n; i++) {
    const p = pixels[i];
    const x = p % width;
    const y = Math.floor(p / width);
    const lx = x - minX;
    const ly = y - minY;

    // Check 2px erosion interior
    let isInterior = lx >= 2 && lx < bw - 2 && ly >= 2 && ly < bh - 2;
    if (isInterior) {
      if (
        localMask[ly * bw + lx - 2] === 0 ||
        localMask[ly * bw + lx + 2] === 0 ||
        localMask[(ly - 2) * bw + lx] === 0 ||
        localMask[(ly + 2) * bw + lx] === 0
      ) {
        isInterior = false;
      }
    }

    if (isInterior) {
      const idx = p * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      interiorGrays.push(gray);
      sumG += gray;
      sumRB += r - b;
      sumR += r;
      sumGreen += g;
      sumB += b;
      interiorCount++;
    }
  }

  // Fallback to all pixels if object is too thin
  if (interiorCount < 10) {
    for (let i = 0; i < n; i++) {
      const idx = pixels[i] * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      interiorGrays.push(gray);
      sumG += gray;
      sumRB += r - b;
      sumR += r;
      sumGreen += g;
      sumB += b;
      interiorCount++;
    }
  }

  const meanGray = sumG / Math.max(1, interiorCount);
  const absorption = bgGrayMean - meanGray; // Higher positive = denser/darker than belt
  const colorShift = sumRB / Math.max(1, interiorCount);

  let varSum = 0;
  for (let i = 0; i < interiorGrays.length; i++) {
    const d = interiorGrays[i] - meanGray;
    varSum += d * d;
  }
  const intensityStd = Math.sqrt(varSum / Math.max(1, interiorGrays.length));

  // Dark spot contrast: difference between median interior brightness and 3rd-percentile darkest pixels
  interiorGrays.sort((a, b) => a - b);
  const p03 = interiorGrays[Math.floor(interiorGrays.length * 0.03)] ?? meanGray;
  const p60 = interiorGrays[Math.floor(interiorGrays.length * 0.6)] ?? meanGray;
  const darkSpotMax = Math.max(0, p60 - p03);

  const features: FeatureVector = {
    area: n,
    aspectRatio,
    solidity,
    absorption,
    darkSpotMax,
    colorShift,
    intensityStd,
    meanColor: [
      sumR / Math.max(1, interiorCount),
      sumGreen / Math.max(1, interiorCount),
      sumB / Math.max(1, interiorCount),
    ],
  };

  let rejectedReason: 'edge' | 'small' | 'large' | undefined;
  const edgeHit = edgeMode === 'sides' ? touchesBlocked : touchesEdge;
  if (ignoreEdge && edgeHit) {
    rejectedReason = 'edge';
  } else if (n < minArea || Math.min(maxX - minX + 1, maxY - minY + 1) < 4) {
    // Vật mảnh dưới 4 px (đường nối băng tải, vết xước) không phải hạt.
    rejectedReason = 'small';
  } else if (n > maxArea) {
    rejectedReason = 'large';
  }

  return {
    id,
    rect: {
      x: minX,
      y: minY,
      w: maxX - minX + 1,
      h: maxY - minY + 1,
    },
    obb,
    angleDeg: (angleRad * 180) / Math.PI,
    centroid: { x: cx, y: cy },
    area: n,
    touchesEdge,
    features,
    rejectedReason,
    pixelIndices: pixels,
  };
}

/**
 * - 'sides' (mặc định): chỉ bỏ vật chạm mép trái/phải khi dùng Khung Nền vẽ tay.
 *   Hạt chạm mép trên/dưới (bị cắt do băng tải chạy dọc) vẫn được đánh dấu như bản Windows.
 * - 'all': bỏ mọi vật chạm bất kỳ mép nào (hành vi cũ 3.3).
 */
export type EdgeMode = 'sides' | 'all';

/**
 * Đánh dấu các cột mà vật chạm vào thì bị coi là "chạm mép".
 * - Nền học tự động (có ignoreXRanges): không cột nào. Thành băng tải đã bị xóa khỏi mặt nạ,
 *   nên hạt bị cắt ở mép ảnh hay sát thành băng tải vẫn được đánh dấu phần nằm trên băng
 *   (đúng cách người dùng gán nhãn ảnh X600 thật, có truncated=1).
 * - Nền vẽ tay hoặc không có nền: 2 cột ngoài cùng bên trái và bên phải.
 */
export function buildBlockedColumns(width: number, bgModel: BackgroundRoiModel | null): Uint8Array {
  const cols = new Uint8Array(width);
  const ranges = bgModel?.ignoreXRanges;
  if (ranges) {
    return cols;
  }
  cols[0] = 1;
  if (width > 1) cols[1] = 1;
  if (width > 2) cols[width - 1] = 1;
  if (width > 3) cols[width - 2] = 1;
  return cols;
}

export interface SegmentationOptions {
  edgeMode?: EdgeMode;
  ignoreEdge?: boolean;
  /** Giới hạn kích thước; phần không nêu lấy theo nhà sản xuất. */
  limits?: Partial<RoiLimits>;
  typicalArea?: number;
}

/** Cắt vật vượt Rộng/Cao tối đa thành các đoạn không vượt giới hạn, tính từ góc trên bên trái của vật. */
function cutToMaxSize(pixels: number[], width: number, maxWidth: number, maxHeight: number): number[][] {
  let minX = Infinity, minY = Infinity;
  for (const p of pixels) {
    minX = Math.min(minX, p % width);
    minY = Math.min(minY, Math.floor(p / width));
  }
  const pieces = new Map<string, number[]>();
  for (const p of pixels) {
    const key = `${Math.floor(((p % width) - minX) / maxWidth)},${Math.floor((Math.floor(p / width) - minY) / maxHeight)}`;
    const piece = pieces.get(key);
    if (piece) piece.push(p);
    else pieces.set(key, [p]);
  }
  return [...pieces.values()];
}

export interface SegmentationOutput {
  objects: SegmentedObject[];
  candidates: SegmentedObject[];
  rejected: SegmentedObject[];
  mask: Uint8Array;
  bgGrayMean: number;
  beltForegroundPercent: number;
}

/**
 * Full segmentation pipeline:
 * 1. 6-channel Khung Nền (or fallback 3px border) foreground mask
 * 2. Connected components
 * 3. Internal hole filling (<= 20% typical seed area)
 * 4. Euclidean distance + peak watershed split for touching seeds
 * 5. Edge & size rejection + OBB & 7-feature extraction
 */
export function segmentImage(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  bgModel: BackgroundRoiModel | null,
  options: SegmentationOptions = {},
): SegmentationOutput {
  const ignoreEdge = options.ignoreEdge ?? true;
  const limits = { ...MANUFACTURER_LIMITS, ...options.limits };
  const { minArea, maxArea } = limits;
  const typicalArea = options.typicalArea ?? 1120;
  const edgeMode: EdgeMode = options.edgeMode ?? 'sides';
  const blockedCols =
    edgeMode === 'sides' ? buildBlockedColumns(width, bgModel) : null;

  const { mask, bgGrayMean } = computeForegroundMask(rgba, width, height, bgModel);
  const total = width * height;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);

  const rawComponents: RawComponent[] = [];
  let nonObjectFgPixels = 0;

  for (let i = 0; i < total; i++) {
    if (mask[i] === 0 || visited[i] === 1) continue;

    let head = 0;
    let tail = 0;
    visited[i] = 1;
    queue[tail++] = i;

    const pixels: number[] = [];
    let minX = width;
    let maxX = 0;
    let minY = height;
    let maxY = 0;
    let touchesEdge = false;
    let touchesBlocked = false;

    while (head < tail) {
      const cur = queue[head++];
      pixels.push(cur);
      const x = cur % width;
      const y = Math.floor(cur / width);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (x <= 1 || y <= 1 || x >= width - 2 || y >= height - 2) {
        touchesEdge = true;
      }
      if (blockedCols && blockedCols[x] === 1) touchesBlocked = true;

      if (x > 0 && mask[cur - 1] === 1 && visited[cur - 1] === 0) {
        visited[cur - 1] = 1;
        queue[tail++] = cur - 1;
      }
      if (x + 1 < width && mask[cur + 1] === 1 && visited[cur + 1] === 0) {
        visited[cur + 1] = 1;
        queue[tail++] = cur + 1;
      }
      if (y > 0 && mask[cur - width] === 1 && visited[cur - width] === 0) {
        visited[cur - width] = 1;
        queue[tail++] = cur - width;
      }
      if (y + 1 < height && mask[cur + width] === 1 && visited[cur + width] === 0) {
        visited[cur + width] = 1;
        queue[tail++] = cur + width;
      }
    }

    // Track tiny belt speck noise (e.g. belt holes under legacy 3px border mode)
    if (pixels.length < minArea && !touchesEdge) {
      nonObjectFgPixels += pixels.length;
    }

    if (pixels.length >= 12) {
      rawComponents.push({
        pixels,
        minX,
        maxX,
        minY,
        maxY,
        touchesEdge,
        touchesBlocked: blockedCols ? touchesBlocked : touchesEdge,
      });
    }
  }

  const objects: SegmentedObject[] = [];
  let nextId = 1;

  for (const comp of rawComponents) {
    // Do not try to hole-fill or split giant edge rails
    if (comp.touchesEdge && comp.pixels.length > maxArea) {
      objects.push(
        buildSegmentedObject(
          nextId++,
          comp.pixels,
          rgba,
          width,
          height,
          bgGrayMean,
          ignoreEdge,
          minArea,
          maxArea,
          blockedCols,
          edgeMode,
        ),
      );
      continue;
    }

    const filledPixels =
      comp.pixels.length >= minArea * 0.6
        ? fillInternalHoles(comp, width, Math.round(typicalArea * 0.2))
        : comp.pixels;

    const splitGroups =
      !comp.touchesBlocked && filledPixels.length <= maxArea
        ? splitTouchingComponent(
            filledPixels,
            comp.minX,
            comp.maxX,
            comp.minY,
            comp.maxY,
            width,
            typicalArea,
          )
        : [filledPixels];

    const groups = limits.keepLong
      ? splitGroups
      : splitGroups.flatMap((g) => cutToMaxSize(g, width, Math.max(1, limits.maxWidth), Math.max(1, limits.maxHeight)));

    for (const group of groups) {
      const obj = buildSegmentedObject(
        nextId++,
        group,
        rgba,
        width,
        height,
        bgGrayMean,
        ignoreEdge,
        minArea,
        maxArea,
        blockedCols,
        edgeMode,
      );
      const { x, y, w, h } = obj.rect;
      const thinAtSide = (x === 0 || x + w === width) && w < limits.minWidth;
      const thinAtTop = (y === 0 || y + h === height) && h < limits.minHeight;
      if (!obj.rejectedReason && (thinAtSide || thinAtTop)) obj.rejectedReason = 'small';
      objects.push(obj);
    }
  }

  const candidates = objects.filter((o) => !o.rejectedReason);
  const rejected = objects.filter((o) => Boolean(o.rejectedReason));
  const beltForegroundPercent = (nonObjectFgPixels / total) * 100;

  return {
    objects,
    candidates,
    rejected,
    mask,
    bgGrayMean,
    beltForegroundPercent,
  };
}

/**
 * Finds the best segmented object inside a user-drawn selection box or at a click point.
 * Per README 3.3: "Kéo khung không tách được mẫu theo cách thường thì lấy vùng tiền cảnh lớn nhất trong khung."
 */
export function pickObjectInRegion(
  segmentation: SegmentationOutput,
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  region: Rect,
): SegmentedObject | null {
  const isClick = region.w < 6 && region.h < 6;
  const cx = region.x + region.w / 2;
  const cy = region.y + region.h / 2;

  if (isClick) {
    // Find candidate whose bbox contains click point, closest centroid
    let best: SegmentedObject | null = null;
    let bestDist = 1e9;
    for (const obj of segmentation.candidates) {
      if (pointInRect(cx, cy, obj.rect)) {
        const d = (obj.centroid.x - cx) ** 2 + (obj.centroid.y - cy) ** 2;
        if (d < bestDist) {
          bestDist = d;
          best = obj;
        }
      }
    }
    return best;
  }

  // First try candidates whose centroid lies inside the drawn rectangle (README 3.1 rule)
  let bestCand: SegmentedObject | null = null;
  let bestScore = -1;
  for (const obj of segmentation.candidates) {
    const inside = pointInRect(obj.centroid.x, obj.centroid.y, region);
    const iou = computeIoU(obj.rect, region);
    if (inside || iou > 0.25) {
      const score = (inside ? 1 : 0) + iou;
      if (score > bestScore) {
        bestScore = score;
        bestCand = obj;
      }
    }
  }
  if (bestCand) return bestCand;

  // Fallback: largest foreground pixel blob inside the drawn rectangle
  const x0 = Math.max(0, Math.floor(region.x));
  const y0 = Math.max(0, Math.floor(region.y));
  const x1 = Math.min(width - 1, Math.ceil(region.x + region.w));
  const y1 = Math.min(height - 1, Math.ceil(region.y + region.h));
  const pixels: number[] = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const p = y * width + x;
      if (segmentation.mask[p] === 1) pixels.push(p);
    }
  }
  if (pixels.length < 40) return null;

  return buildSegmentedObject(
    9999,
    pixels,
    rgba,
    width,
    height,
    segmentation.bgGrayMean,
    false,
    40,
    50000,
  );
}

/**
 * Renders the README 3.3 mask preview overlay:
 * - Pink (#ec4899) = candidate objects to be analyzed
 * - Orange (#f97316) = rejected foreground (touching edge like right rail, or too small/large)
 * - Clean background pixels remain transparent so conveyor belt holes stay unchanged
 */
export function buildMaskPreviewRgba(
  segmentation: SegmentationOutput,
  width: number,
  height: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);

  // First paint all raw foreground pixels as subtle orange (catches tiny specks < 12px too)
  for (let i = 0; i < segmentation.mask.length; i++) {
    if (segmentation.mask[i] === 1) {
      const idx = i * 4;
      out[idx] = 249;
      out[idx + 1] = 115;
      out[idx + 2] = 22;
      out[idx + 3] = 165;
    }
  }

  // Paint candidate objects in bright pink
  for (const obj of segmentation.candidates) {
    for (let i = 0; i < obj.pixelIndices.length; i++) {
      const idx = obj.pixelIndices[i] * 4;
      out[idx] = 236;
      out[idx + 1] = 72;
      out[idx + 2] = 153;
      out[idx + 3] = 180;
    }
  }

  return out;
}
