/**
 * Xử lý ảnh CHỈ dùng để hiển thị trên màn hình: tăng nét (unsharp mask) và
 * nội suy chất lượng cao (Lanczos3 / Catmull-Rom) khi thu phóng.
 *
 * Không module nào ở đây được dùng cho nhận diện hay xuất nhãn: frame.rgba gốc
 * giữ nguyên, vì các ngưỡng của thuật toán đã chỉnh theo ảnh gốc.
 */

/** Độ nét mặc định (%) cho ảnh X-ray: tăng rõ biên hạt mà chưa làm nổi nhiễu nền. */
export const DEFAULT_SHARPEN_PERCENT = 80;

/** Bán kính Gaussian (sigma, px ảnh gốc) của unsharp mask. ~1 px hợp với chi tiết hạt điều. */
const SHARPEN_SIGMA = 1.0;

/** Chênh lệch độ sáng nhỏ hơn ngưỡng này (0..255) coi là nhiễu, không tăng nét. */
const SHARPEN_THRESHOLD = 2;

function gaussianKernel(sigma: number): Float32Array {
  const radius = Math.max(1, Math.ceil(sigma * 3));
  const k = new Float32Array(radius * 2 + 1);
  let sum = 0;
  for (let i = -radius; i <= radius; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    k[i + radius] = v;
    sum += v;
  }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  return k;
}

/**
 * Unsharp mask trên độ chói (luma): out = in + amount·(Y − blur(Y)), cộng cùng một
 * lượng vào R, G, B nên không sinh viền màu. Trả về mảng mới, không sửa `src`.
 *
 * @param amountPercent 0 = tắt, 100 = tăng biên gấp đôi (amount 1.0), tối đa 300.
 */
export function sharpenForDisplay(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  amountPercent: number,
): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(src.length);
  const amount = Math.max(0, Math.min(300, amountPercent)) / 100;
  if (amount <= 0 || width < 3 || height < 3) {
    out.set(src);
    return out;
  }

  const n = width * height;
  const luma = new Float32Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    luma[p] = 0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2];
  }

  const k = gaussianKernel(SHARPEN_SIGMA);
  const r = (k.length - 1) >> 1;
  const tmp = new Float32Array(n);
  // Ngang
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let acc = 0;
      for (let t = -r; t <= r; t++) {
        let xx = x + t;
        if (xx < 0) xx = 0;
        else if (xx >= width) xx = width - 1;
        acc += luma[row + xx] * k[t + r];
      }
      tmp[row + x] = acc;
    }
  }
  // Dọc + áp dụng
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let acc = 0;
      for (let t = -r; t <= r; t++) {
        let yy = y + t;
        if (yy < 0) yy = 0;
        else if (yy >= height) yy = height - 1;
        acc += tmp[yy * width + x] * k[t + r];
      }
      const p = y * width + x;
      const i = p * 4;
      const diff = luma[p] - acc;
      if (diff > -SHARPEN_THRESHOLD && diff < SHARPEN_THRESHOLD) {
        out[i] = src[i];
        out[i + 1] = src[i + 1];
        out[i + 2] = src[i + 2];
      } else {
        const d = amount * diff;
        out[i] = src[i] + d;
        out[i + 1] = src[i + 1] + d;
        out[i + 2] = src[i + 2] + d;
      }
      out[i + 3] = src[i + 3];
    }
  }
  return out;
}

function sinc(x: number): number {
  if (x === 0) return 1;
  const px = Math.PI * x;
  return Math.sin(px) / px;
}

function lanczos3(x: number): number {
  const ax = Math.abs(x);
  return ax < 3 ? sinc(ax) * sinc(ax / 3) : 0;
}

/** Catmull-Rom (bicubic a = −0,5): nét, ít gợn hơn Lanczos khi phóng lớn. */
function catmullRom(x: number): number {
  const ax = Math.abs(x);
  if (ax < 1) return 1.5 * ax * ax * ax - 2.5 * ax * ax + 1;
  if (ax < 2) return -0.5 * ax * ax * ax + 2.5 * ax * ax - 4 * ax + 2;
  return 0;
}

interface AxisWeights {
  start: Int32Array; // chỉ số pixel nguồn đầu tiên của mỗi pixel đích
  count: Int32Array; // số tap
  weights: Float32Array; // count[j] trọng số liên tiếp, bước = maxTaps
  maxTaps: number;
}

/**
 * Trọng số một trục. Pixel đích j (tâm j + 0,5) ứng với tọa độ nguồn
 * srcStart + (j + 0,5)·srcLen/dstLen (cùng hệ "cạnh pixel" như canvas drawImage).
 */
function buildAxisWeights(
  srcStart: number,
  srcLen: number,
  dstLen: number,
  srcSize: number,
): AxisWeights {
  const scale = dstLen / srcLen; // >1: phóng to
  const kernel = scale > 2 ? catmullRom : lanczos3;
  const baseSupport = scale > 2 ? 2 : 3;
  // Thu nhỏ: giãn kernel theo 1/scale để lọc chống răng cưa.
  const filterScale = scale < 1 ? scale : 1;
  const support = baseSupport / filterScale;
  const maxTaps = Math.ceil(support * 2) + 2;

  const start = new Int32Array(dstLen);
  const count = new Int32Array(dstLen);
  const weights = new Float32Array(dstLen * maxTaps);
  const step = srcLen / dstLen;

  for (let j = 0; j < dstLen; j++) {
    const center = srcStart + (j + 0.5) * step - 0.5; // tâm theo chỉ số pixel
    let lo = Math.ceil(center - support);
    let hi = Math.floor(center + support);
    if (hi - lo + 1 > maxTaps) hi = lo + maxTaps - 1;
    let sum = 0;
    const base = j * maxTaps;
    let c = 0;
    for (let s = lo; s <= hi; s++) {
      const w = kernel((s - center) * filterScale);
      weights[base + c] = w;
      sum += w;
      c++;
    }
    if (sum !== 0) for (let t = 0; t < c; t++) weights[base + t] /= sum;
    // Kẹp ở biên: dồn trọng số ra ngoài ảnh vào pixel mép.
    if (lo < 0 || hi >= srcSize) {
      const clampedLo = Math.max(0, lo);
      const clampedHi = Math.min(srcSize - 1, hi);
      const merged = new Float32Array(Math.max(1, clampedHi - clampedLo + 1));
      for (let t = 0; t < c; t++) {
        const s = Math.min(srcSize - 1, Math.max(0, lo + t));
        merged[s - clampedLo] += weights[base + t];
      }
      for (let t = 0; t < merged.length; t++) weights[base + t] = merged[t];
      lo = clampedLo;
      c = merged.length;
    }
    start[j] = lo;
    count[j] = c;
  }
  return { start, count, weights, maxTaps };
}

/**
 * Lấy mẫu lại vùng nguồn (sx, sy, sw, sh — tọa độ thực, đơn vị pixel ảnh gốc)
 * thành ảnh dw×dh bằng bộ lọc tách được: Lanczos3 khi thu nhỏ hoặc phóng ≤2×,
 * Catmull-Rom khi phóng >2×. Kết quả RGBA dùng thẳng cho ImageData.
 */
export function resampleRegion(
  src: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  dw: number,
  dh: number,
): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(Math.max(0, dw * dh * 4));
  if (dw <= 0 || dh <= 0 || sw <= 0 || sh <= 0) return out;

  const xw = buildAxisWeights(sx, sw, dw, srcW);
  const yw = buildAxisWeights(sy, sh, dh, srcH);

  // Dải hàng nguồn cần cho lượt dọc.
  let rowLo = srcH;
  let rowHi = -1;
  for (let j = 0; j < dh; j++) {
    rowLo = Math.min(rowLo, yw.start[j]);
    rowHi = Math.max(rowHi, yw.start[j] + yw.count[j] - 1);
  }
  const rows = rowHi - rowLo + 1;

  // Lượt ngang: rows × dw × 4 (float)
  const mid = new Float32Array(rows * dw * 4);
  for (let r = 0; r < rows; r++) {
    const srow = (rowLo + r) * srcW * 4;
    const mrow = r * dw * 4;
    for (let j = 0; j < dw; j++) {
      const s0 = xw.start[j];
      const c = xw.count[j];
      const base = j * xw.maxTaps;
      let a0 = 0;
      let a1 = 0;
      let a2 = 0;
      let a3 = 0;
      for (let t = 0; t < c; t++) {
        const w = xw.weights[base + t];
        const i = srow + (s0 + t) * 4;
        a0 += src[i] * w;
        a1 += src[i + 1] * w;
        a2 += src[i + 2] * w;
        a3 += src[i + 3] * w;
      }
      const m = mrow + j * 4;
      mid[m] = a0;
      mid[m + 1] = a1;
      mid[m + 2] = a2;
      mid[m + 3] = a3;
    }
  }

  // Lượt dọc
  const rowStride = dw * 4;
  const acc = new Float32Array(rowStride);
  for (let i = 0; i < dh; i++) {
    const r0 = yw.start[i] - rowLo;
    const c = yw.count[i];
    const base = i * yw.maxTaps;
    acc.fill(0);
    // Cộng dồn theo từng hàng nguồn (đọc bộ nhớ liên tiếp, nhanh hơn đi dọc từng cột).
    for (let t = 0; t < c; t++) {
      const w = yw.weights[base + t];
      const mrow = (r0 + t) * rowStride;
      for (let x = 0; x < rowStride; x++) acc[x] += mid[mrow + x] * w;
    }
    out.set(acc, i * rowStride); // Uint8ClampedArray tự làm tròn và kẹp 0..255
  }
  return out;
}
