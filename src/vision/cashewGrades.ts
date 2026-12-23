import type { SegmentedObject } from './types';

/**
 * Nhận dạng loại hạt điều theo ảnh mẫu trong tài liệu Hợp Phát (mục 1.3, trang 40–44).
 * Có hai trục độc lập, đúng như tài liệu:
 * - Bề mặt: hạt trắng, lụa, sâu, nám, teo, sâu đen. So màu và vết trên hạt với mẫu đã học.
 * - Độ bể: W, WS, B, LP, SP, B-B. So bề ngang hạt với lỗ sàng, nên cần biết tỉ lệ mm/điểm ảnh.
 */

export type SurfaceCode =
  | 'HAT_TRANG' | 'LUA_KIM' | 'LUA_LUNG' | 'LUA_BUNG' | 'LUA_LON'
  | 'HAT_SAU' | 'NAM' | 'NAM_VANG' | 'HAT_TEO' | 'HAT_SAU_DEN';
export type SizeCode = 'W' | 'WS' | 'B' | 'LP' | 'SP' | 'BB';
/** Vật không phải hạt điều (đá, nhựa, vỏ...); không có trong tài liệu, chỉ có khi người dùng dạy. */
export type TaughtCode = SurfaceCode | 'KHAC';

export interface GradeInfo<C extends string> {
  code: C;
  name: string;
  note: string;
}

export const SURFACE_GRADES: GradeInfo<SurfaceCode>[] = [
  { code: 'HAT_TRANG', name: 'Hạt trắng', note: 'Đồng nhất, trắng, vàng nhạt hoặc ngà nhạt' },
  { code: 'LUA_KIM', name: 'Lụa kim', note: 'Dính vỏ lụa từ 3 mm trở xuống' },
  { code: 'LUA_LUNG', name: 'Lụa lưng', note: 'Dính vỏ lụa dọc theo lưng hạt' },
  { code: 'LUA_BUNG', name: 'Lụa bụng', note: 'Dính vỏ lụa ở phần bụng hạt' },
  { code: 'LUA_LON', name: 'Lụa lớn', note: 'Dính vỏ lụa lớn hơn 3 mm' },
  { code: 'HAT_SAU', name: 'Hạt sâu', note: 'Đốm đen, nâu do sâu bệnh' },
  { code: 'NAM', name: 'Nám', note: 'Nhiều vết đốm cộng gộp trên thân' },
  { code: 'NAM_VANG', name: 'Nám vàng', note: 'Vết nám vàng đậm hơn màu hạt' },
  { code: 'HAT_TEO', name: 'Hạt teo', note: 'Hạt teo, bề mặt nhăn' },
  { code: 'HAT_SAU_DEN', name: 'Hạt sâu đen', note: 'Màu khác hoàn toàn, đen hư' },
];

export const SIZE_GRADES: GradeInfo<SizeCode>[] = [
  { code: 'W', name: 'W · Hạt nguyên', note: 'Wholes' },
  { code: 'WS', name: 'WS · Vỡ đôi chiều dọc', note: 'Wholes Splits' },
  { code: 'B', name: 'B · Vỡ ngang', note: 'Butts' },
  { code: 'LP', name: 'LP · Vỡ mảnh lớn', note: 'Không qua lỗ sàng 4,75 mm' },
  { code: 'SP', name: 'SP · Vỡ mảnh nhỏ', note: 'Không qua lỗ sàng 2,80 mm' },
  { code: 'BB', name: 'B-B · Vỡ vụn', note: 'Không qua lỗ sàng 1,70 mm' },
];

/** Đặc trưng bề mặt; hai phần tử đầu là màu thân hạt ln(R/B), ln(R/G), còn lại tả vết trên hạt. */
export type SurfaceVector = number[];
/** [diện tích hạt / bao lồi, bán kính trong² / diện tích, diện tích hạt / khung xoay] */
export type ShapeVector = number[];
export type LogColor = [number, number];

const SHAPE_SCALE = [0.05, 0.045, 0.045];

/**
 * ln(R/B), ln(R/G) của hạt điều bình thường dưới đèn máy X600, đo trên 12 ảnh thật
 * (12/2026). Khi người dùng đã chọn mẫu Tốt thì dùng màu của chính các mẫu đó.
 */
export const X600_ANCHOR: LogColor = [0.595, 0.186];

function percentile(sorted: ArrayLike<number>, q: number): number {
  const i = (sorted.length - 1) * q;
  const lo = Math.floor(i);
  const hi = Math.min(sorted.length - 1, lo + 1);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}

function std(a: ArrayLike<number>): number {
  let s = 0, s2 = 0;
  for (let i = 0; i < a.length; i++) { s += a[i]; s2 += a[i] * a[i]; }
  return Math.sqrt(Math.max(0, s2 / a.length - (s / a.length) ** 2));
}

/** Vết sẫm lớn nhất: tỉ lệ diện tích trên hạt, độ dài/ngang, và số vết. */
function largestPatch(patch: Set<number>, width: number, total: number): { share: number; elongation: number; count: number } {
  let biggest: number[] = [];
  let count = 0;
  const left = new Set(patch);
  for (const start of patch) {
    if (!left.delete(start)) continue;
    const group = [start];
    for (let i = 0; i < group.length; i++) {
      const p = group[i];
      for (const q of [p - 1, p + 1, p - width, p + width]) if (left.delete(q)) group.push(q);
    }
    count++;
    if (group.length > biggest.length) biggest = group;
  }
  let elongation = 1;
  const n = biggest.length;
  if (n > 5) {
    let mx = 0, my = 0, xx = 0, yy = 0, xy = 0;
    for (const p of biggest) { mx += (p % width) / n; my += Math.floor(p / width) / n; }
    for (const p of biggest) {
      const dx = (p % width) - mx, dy = Math.floor(p / width) - my;
      xx += dx * dx / (n - 1); yy += dy * dy / (n - 1); xy += dx * dy / (n - 1);
    }
    xx += 0.1; yy += 0.1;
    const mean = (xx + yy) / 2;
    const diff = Math.sqrt(((xx - yy) / 2) ** 2 + xy * xy);
    elongation = Math.sqrt((mean + diff) / Math.max(1e-6, mean - diff));
  }
  return { share: n / total, elongation, count };
}

export function surfaceVector(rgba: Uint8ClampedArray, width: number, pixels: ArrayLike<number>): SurfaceVector {
  // Bỏ viền hạt 2 px: viền lẫn màu nền băng tải và bóng đổ.
  const inside = new Set<number>();
  for (let i = 0; i < pixels.length; i++) inside.add(pixels[i]);
  let core: number[] = [];
  for (const p of inside) {
    if (inside.has(p - 2) && inside.has(p + 2) && inside.has(p - 2 * width) && inside.has(p + 2 * width)) core.push(p);
  }
  if (core.length < 20) core = Array.from(inside);

  const n = core.length;
  const lum = new Float64Array(n), rg = new Float64Array(n), rb = new Float64Array(n);
  core.forEach((p, i) => {
    const r = rgba[p * 4] + 1, g = rgba[p * 4 + 1] + 1, b = rgba[p * 4 + 2] + 1;
    lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    rg[i] = Math.log(r / g);
    rb[i] = Math.log(r / b);
  });
  // Màu thân hạt = nửa sáng của hạt, bỏ 10 % chói nhất.
  const bright = Float64Array.from(lum).sort();
  const lo = percentile(bright, 0.5), hi = percentile(bright, 0.9);
  let r = 0, g = 0, b = 0, m = 0;
  core.forEach((p, i) => {
    if (lum[i] < lo || lum[i] > hi) return;
    r += rgba[p * 4] + 1; g += rgba[p * 4 + 1] + 1; b += rgba[p * 4 + 2] + 1; m++;
  });
  const body = (0.299 * r + 0.587 * g + 0.114 * b) / m;
  const bodyRG = Math.log(r / g), bodyRB = Math.log(r / b);

  const patch = new Set<number>();
  let brown = 0, ink = 0;
  for (let i = 0; i < n; i++) {
    lum[i] /= body; rg[i] -= bodyRG; rb[i] -= bodyRB;
    const isBrown = rg[i] > 0.12 && lum[i] < 0.85;
    if (isBrown) brown++;
    if (rg[i] < 0.12 && lum[i] < 0.5) ink++;
    if (isBrown || lum[i] < 0.5) patch.add(core[i]);
  }
  const big = largestPatch(patch, width, n);
  const sdL = std(lum), sdRG = std(rg), sdRB = std(rb);
  lum.sort(); rg.sort(); rb.sort();
  return [
    bodyRB, bodyRG,
    ...[0.02, 0.05, 0.15, 0.3].map((q) => percentile(lum, q)),
    ...[0.8, 0.9, 0.95, 0.98].map((q) => percentile(rg, q)),
    ...[0.8, 0.95].map((q) => percentile(rb, q)),
    sdRG, sdRB, sdL, brown / n, ink / n,
    big.share, Math.log(big.elongation), Math.log(big.count + 1),
  ];
}

/** Diện tích bao lồi của các điểm ảnh (tính theo góc ô ảnh). */
function hullArea(pixels: ArrayLike<number>, width: number): number {
  const rows = new Map<number, [number, number]>();
  for (let i = 0; i < pixels.length; i++) {
    const x = pixels[i] % width, y = Math.floor(pixels[i] / width);
    const r = rows.get(y);
    if (!r) rows.set(y, [x, x]);
    else { if (x < r[0]) r[0] = x; if (x > r[1]) r[1] = x; }
  }
  const pts: [number, number][] = [];
  for (const [y, [x0, x1]] of rows) pts.push([x0, y], [x0, y + 1], [x1 + 1, y], [x1 + 1, y + 1]);
  pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const half = (list: [number, number][]) => {
    const h: [number, number][] = [];
    for (const p of list) {
      while (h.length > 1) {
        const [a, b] = [h[h.length - 2], h[h.length - 1]];
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        h.pop();
      }
      h.push(p);
    }
    h.pop();
    return h;
  };
  const hull = [...half(pts), ...half(pts.reverse())];
  let area = 0;
  hull.forEach((p, i) => { const q = hull[(i + 1) % hull.length]; area += p[0] * q[1] - q[0] * p[1]; });
  return Math.abs(area) / 2;
}

/** Bán kính đường tròn lớn nhất nằm gọn trong hạt (khoảng cách chamfer 3-4). */
function inradius(pixels: ArrayLike<number>, width: number): number {
  let x0 = Infinity, x1 = 0, y0 = Infinity, y1 = 0;
  for (let i = 0; i < pixels.length; i++) {
    const x = pixels[i] % width, y = Math.floor(pixels[i] / width);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const w = x1 - x0 + 3, h = y1 - y0 + 3;
  const d = new Int32Array(w * h);
  for (let i = 0; i < pixels.length; i++) d[(Math.floor(pixels[i] / width) - y0 + 1) * w + (pixels[i] % width) - x0 + 1] = 1e6;
  for (let i = w + 1; i < d.length - w - 1; i++) if (d[i]) d[i] = Math.min(d[i], d[i - 1] + 3, d[i - w] + 3, d[i - w - 1] + 4, d[i - w + 1] + 4);
  let max = 0;
  for (let i = d.length - w - 2; i > w; i--) if (d[i]) {
    d[i] = Math.min(d[i], d[i + 1] + 3, d[i + w] + 3, d[i + w + 1] + 4, d[i + w - 1] + 4);
    max = Math.max(max, d[i]);
  }
  return max / 3;
}

export function shapeVector(obj: Pick<SegmentedObject, 'features' | 'pixelIndices'>, width: number): ShapeVector {
  const area = obj.pixelIndices.length;
  return [area / hullArea(obj.pixelIndices, width), inradius(obj.pixelIndices, width) ** 2 / area, obj.features.solidity];
}

function distance(a: number[], b: number[], scale: number[]): number {
  let s = 0;
  for (let i = 0; i < scale.length; i++) s += ((a[i] - b[i]) / scale[i]) ** 2;
  return Math.sqrt(s);
}

/** Bỏ phiếu theo k mẫu gần nhất, có trọng số nghịch đảo khoảng cách. */
function nearest<C extends string>(
  v: number[], samples: { code: C; v: number[] }[], scale: number[], k: number,
): { code: C; confidence: number; distance: number } | null {
  if (samples.length === 0) return null;
  const near = samples
    .map((s) => ({ code: s.code, d: distance(v, s.v, scale) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, k);
  const votes = new Map<C, number>();
  let total = 0;
  for (const s of near) {
    const w = 1 / (s.d + 0.15);
    votes.set(s.code, (votes.get(s.code) ?? 0) + w);
    total += w;
  }
  let best = near[0].code;
  for (const [c, w] of votes) if (w > (votes.get(best) ?? 0)) best = c;
  return { code: best, confidence: (votes.get(best) ?? 0) / total, distance: near[0].d };
}

export interface LibrarySample<C extends string> { code: C; v: number[] }

export interface CashewLibrary {
  /** Mẫu bề mặt trong tài liệu, màu đã cân bằng trắng theo nền ảnh. */
  surface: LibrarySample<SurfaceCode>[];
  shape: LibrarySample<SizeCode>[];
  /** Màu hạt trắng trong tài liệu, dùng để quy đổi sang đèn của máy. */
  anchor: LogColor;
}

/** Mẫu người dùng dạy thêm từ ảnh máy; `v` là đặc trưng gốc dưới đèn của máy. */
export interface TaughtSample { id: string; code: TaughtCode; v: SurfaceVector; thumb?: string }

export interface Recognition {
  surface: TaughtCode | null;
  surfaceConfidence: number;
  /** null khi chưa đặt tỉ lệ mm/điểm ảnh, hoặc vụn nhỏ hơn 1,70 mm. */
  size: SizeCode | null;
  widthMm: number | null;
}

/**
 * Mô hình học từ thư viện mẫu: trung bình từng loại và ma trận hiệp phương sai chung (LDA).
 * Hợp với bộ mẫu nhỏ (94 hạt) hơn so từng mẫu gần nhất: 57 % so với 35 % khi thử bỏ từng hạt ra.
 */
export interface SurfaceModel { means: { code: SurfaceCode; v: number[] }[]; invCov: number[][] }

function invert(m: number[][]): number[][] {
  const n = m.length;
  const a = m.map((row, i) => [...row, ...row.map((_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]];
    const d = a[c][c];
    for (let j = 0; j < 2 * n; j++) a[c][j] /= d;
    for (let r = 0; r < n; r++) {
      const f = a[r][c];
      if (r !== c && f !== 0) for (let j = 0; j < 2 * n; j++) a[r][j] -= f * a[c][j];
    }
  }
  return a.map((row) => row.slice(n));
}

/** Phần trăm co hiệp phương sai về đường chéo, để mô hình không khớp quá mức. */
const SHRINK = 0.3;

export function fitSurfaceModel(samples: LibrarySample<SurfaceCode>[]): SurfaceModel {
  const dim = samples[0].v.length;
  const codes = [...new Set(samples.map((s) => s.code))];
  const means = codes.map((code) => {
    const own = samples.filter((s) => s.code === code);
    return { code, v: Array.from({ length: dim }, (_, i) => own.reduce((t, s) => t + s.v[i], 0) / own.length) };
  });
  const cov = Array.from({ length: dim }, () => new Array<number>(dim).fill(0));
  for (const s of samples) {
    const mean = means.find((m) => m.code === s.code)!.v;
    for (let i = 0; i < dim; i++) for (let j = 0; j < dim; j++) {
      cov[i][j] += ((s.v[i] - mean[i]) * (s.v[j] - mean[j])) / (samples.length - codes.length);
    }
  }
  for (let i = 0; i < dim; i++) for (let j = 0; j < dim; j++) {
    cov[i][j] = i === j ? cov[i][j] + 1e-6 : cov[i][j] * (1 - SHRINK);
  }
  return { means, invCov: invert(cov) };
}

function mahalanobis2(a: number[], b: number[], invCov: number[][]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) {
    const di = a[i] - b[i];
    for (let j = 0; j < a.length; j++) s += di * invCov[i][j] * (a[j] - b[j]);
  }
  return s;
}

/**
 * Khoảng cách tới một mẫu đã dạy được nhân hệ số này trước khi so với khoảng cách tới trung bình
 * loại. Hệ số lớn thì chọn chắc hơn nhưng ít hạt hơn; 1,5 là mức cân bằng khi thử trên ảnh X600.
 */
const TAUGHT_WEIGHT = 1.5;
const COLOR_SCALE = [0.16, 0.07];
/** Màu thân xa mọi mẫu hơn ngưỡng này thì coi là không phải hạt điều. */
export const REJECT_COLOR = 1;

export function machineAnchor(goodColors: ([number, number, number] | undefined)[]): LogColor {
  const c = goodColors.filter((x): x is [number, number, number] => !!x);
  if (c.length < 10) return X600_ANCHOR;
  const med = (a: number[]) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
  return [med(c.map((x) => Math.log((x[0] + 1) / (x[2] + 1)))), med(c.map((x) => Math.log((x[0] + 1) / (x[1] + 1))))];
}

function obbShortSide(obj: Pick<SegmentedObject, 'obb'>): number {
  const [a, b, c] = obj.obb;
  return Math.min(Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(c[0] - b[0], c[1] - b[1]));
}

export function recognizeSurface(
  v: SurfaceVector, lib: CashewLibrary, model: SurfaceModel, taught: TaughtSample[], anchor: LogColor,
): { code: TaughtCode | null; confidence: number } {
  // Quy đổi màu từ đèn của máy về đèn của ảnh tài liệu.
  const shift = (x: number[]) => [x[0] - anchor[0] + lib.anchor[0], x[1] - anchor[1] + lib.anchor[1], ...x.slice(2)];
  const x = shift(v);
  const score = new Map<TaughtCode, number>();
  for (const m of model.means) score.set(m.code, mahalanobis2(x, m.v, model.invCov));
  let nearColor = Infinity;
  for (const s of lib.surface) nearColor = Math.min(nearColor, distance(x, s.v, COLOR_SCALE));
  for (const t of taught) {
    const tv = shift(t.v);
    const d = mahalanobis2(x, tv, model.invCov) * TAUGHT_WEIGHT;
    if (d < (score.get(t.code) ?? Infinity)) score.set(t.code, d);
    if (t.code !== 'KHAC') nearColor = Math.min(nearColor, distance(x, tv, COLOR_SCALE));
  }
  if (nearColor > REJECT_COLOR) return { code: null, confidence: 0 };
  let best: TaughtCode = 'HAT_TRANG';
  for (const [c, d] of score) if (d < score.get(best)!) best = c;
  const low = score.get(best)!;
  let total = 0;
  for (const d of score.values()) total += Math.exp((low - d) / 2);
  return { code: best, confidence: 1 / total };
}

export function recognizeSize(
  obj: Pick<SegmentedObject, 'obb' | 'features' | 'pixelIndices'>, width: number, lib: CashewLibrary, mmPerPx: number | null,
): { size: SizeCode | null; widthMm: number | null } {
  if (!mmPerPx) return { size: null, widthMm: null };
  const widthMm = obbShortSide(obj) * mmPerPx;
  if (widthMm < 1.7) return { size: null, widthMm };
  if (widthMm < 2.8) return { size: 'BB', widthMm };
  if (widthMm < 4.75) return { size: 'SP', widthMm };
  return { size: nearest(shapeVector(obj, width), lib.shape, SHAPE_SCALE, 3)?.code ?? 'LP', widthMm };
}

export function recognizeKernel(
  rgba: Uint8ClampedArray, width: number, obj: SegmentedObject,
  lib: CashewLibrary, model: SurfaceModel, taught: TaughtSample[], anchor: LogColor, mmPerPx: number | null,
): Recognition {
  const s = recognizeSurface(surfaceVector(rgba, width, obj.pixelIndices), lib, model, taught, anchor);
  const z = recognizeSize(obj, width, lib, mmPerPx);
  return { surface: s.code, surfaceConfidence: s.confidence, size: z.size, widthMm: z.widthMm };
}

/** Hạt khớp khi đúng một loại bề mặt đã chọn và (nếu có chọn) đúng một cỡ đã chọn. */
export function matchesSelection(r: Recognition, surfaces: ReadonlySet<string>, sizes: ReadonlySet<string>): boolean {
  if (r.surface === null || r.surface === 'KHAC') return false;
  if (surfaces.size > 0 && !surfaces.has(r.surface)) return false;
  return sizes.size === 0 || (r.size !== null && sizes.has(r.size));
}
