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
