import model from '../data/cashewDetector.json';
import type { SegmentedObject } from './types';

/*
 * Phân biệt hạt điều với tạp chất bằng 3 mạng tích chập nhỏ, học từ ảnh X600 thật đã gán nhãn
 * tap_chat và các dạng hạt điều trong tài liệu phân loại. Tệp JSON chỉ chứa trọng số, không chứa ảnh.
 */

const INPUT_SIZE = 48;

/** Ảnh hạt 48×48, 4 kênh: đỏ, lục, lam (0..1) và mặt nạ. Nền băng tải bị xóa về 0. */
export function detectorInput(
  rgba: Uint8ClampedArray, width: number, obj: Pick<SegmentedObject, 'rect' | 'pixelIndices'>,
): Float32Array {
  const S = INPUT_SIZE, { x, y, w, h } = obj.rect;
  const side = Math.max(w, h, 1) * 1.05;
  const x0 = x + w / 2 - side / 2, y0 = y + h / 2 - side / 2;
  const inside = new Set(obj.pixelIndices);
  const out = new Float32Array(4 * S * S);
  const sub = Math.max(2, Math.ceil(side / S));
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    let r = 0, g = 0, b = 0, m = 0;
    for (let v = 0; v < sub; v++) for (let u = 0; u < sub; u++) {
      const px = Math.floor(x0 + ((i + (u + 0.5) / sub) * side) / S);
      const py = Math.floor(y0 + ((j + (v + 0.5) / sub) * side) / S);
      const p = py * width + px;
      if (px < 0 || py < 0 || px >= width || !inside.has(p)) continue;
      r += rgba[p * 4]; g += rgba[p * 4 + 1]; b += rgba[p * 4 + 2]; m++;
    }
    const k = j * S + i, n = sub * sub;
    out[k] = r / n / 255; out[k + S * S] = g / n / 255; out[k + 2 * S * S] = b / n / 255; out[k + 3 * S * S] = m / n;
  }
  return out;
}

interface ConvLayer { filters: number; scale: number[]; bias: number[]; weights: string }
interface NetworkJson { layers: ConvLayer[]; out: number[]; outBias: number }
interface Network { layers: { filters: number; bias: number[]; weights: Float32Array }[]; out: number[]; outBias: number }

let cached: Network[] | null = null;

/** Giải nén trọng số (int8, base64) ở lần dùng đầu tiên. */
function networks(): Network[] {
  cached ??= (model.networks as NetworkJson[]).map((net) => ({
    out: net.out,
    outBias: net.outBias,
    layers: net.layers.map((l) => {
      const raw = atob(l.weights);
      const perFilter = raw.length / l.filters;
      const weights = Float32Array.from(raw, (c, i) => ((c.charCodeAt(0) << 24) >> 24) * l.scale[Math.floor(i / perFilter)]);
      return { filters: l.filters, bias: l.bias, weights };
    }),
  }));
  return cached;
}

/** Tích chập 3×3 (đệm 0), cắt âm, rồi lấy lớn nhất theo ô 2×2. */
function convPool(input: Float32Array, size: number, layer: Network['layers'][number]): Float32Array {
  const channels = input.length / (size * size), half = size >> 1;
  const out = new Float32Array(layer.filters * half * half);
  const map = new Float32Array(size * size);
  for (let f = 0; f < layer.filters; f++) {
    map.fill(layer.bias[f]);
    for (let c = 0; c < channels; c++) for (let k = 0; k < 9; k++) {
      const w = layer.weights[(f * channels + c) * 9 + k];
      const dy = Math.floor(k / 3) - 1, dx = (k % 3) - 1;
      const yEnd = Math.min(size, size - dy), xEnd = Math.min(size, size - dx);
      for (let y = Math.max(0, -dy); y < yEnd; y++) {
        const to = y * size, from = (c * size + y + dy) * size + dx;
        for (let x = Math.max(0, -dx); x < xEnd; x++) map[to + x] += w * input[from + x];
      }
    }
    for (let y = 0; y < half; y++) for (let x = 0; x < half; x++) {
      const p = 2 * y * size + 2 * x;
      out[(f * half + y) * half + x] = Math.max(0, map[p], map[p + 1], map[p + size], map[p + size + 1]);
    }
  }
  return out;
}

/** Khả năng vật là tạp chất (0..1). Hạt điều mọi dạng và chấm lồi của băng tải cho giá trị thấp. */
export function foreignScore(
  rgba: Uint8ClampedArray, width: number, obj: Pick<SegmentedObject, 'rect' | 'pixelIndices'>,
): number {
  const input = detectorInput(rgba, width, obj);
  const logSize = Math.log(Math.max(obj.rect.w, obj.rect.h, 1) / 80);
  const nets = networks();
  let sum = 0;
  for (const net of nets) {
    let maps = input, size = INPUT_SIZE;
    for (const layer of net.layers) { maps = convPool(maps, size, layer); size >>= 1; }
    const channels = net.layers[net.layers.length - 1].filters, cells = size * size;
    let z = net.outBias + net.out[2 * channels] * logSize;
    for (let c = 0; c < channels; c++) {
      let mean = 0, max = 0;
      for (let i = 0; i < cells; i++) { const v = maps[c * cells + i]; mean += v / cells; if (v > max) max = v; }
      z += net.out[c] * mean + net.out[channels + c] * max;
    }
    sum += z;
  }
  return 1 / (1 + Math.exp(-sum / nets.length));
}

/** Vùng có màu băng tải (chấm lồi): trung bình ln(đỏ/lam) dưới mức mà mọi hạt điều đều vượt xa. */
const BELT_RED_BLUE = -0.6;

export type ObjectKind = 'foreign' | 'cashew' | 'belt';

/** Phân biệt tạp chất, hạt điều và chấm băng tải. Luôn dùng được, không cần dạy trước. */
export function classifyObject(
  rgba: Uint8ClampedArray, width: number, obj: Pick<SegmentedObject, 'rect' | 'pixelIndices'>,
): ObjectKind {
  if (foreignScore(rgba, width, obj) >= model.threshold) return 'foreign';
  let sum = 0;
  for (const p of obj.pixelIndices) sum += Math.log((rgba[p * 4] + 1) / (rgba[p * 4 + 2] + 1));
  return sum / obj.pixelIndices.length < BELT_RED_BLUE ? 'belt' : 'cashew';
}
