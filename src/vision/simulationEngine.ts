import type {
  AnnotationBox,
  BackgroundRoiModel,
  SimulationParams,
} from './types';
import { computeForegroundMask } from './backgroundModel';
import { segmentImage } from './segmentation';
import { pixelToSvmFeature, rgbToHsv, SvmColorClassifier } from './svmClassifier';

function morphPass1D(
  src: Uint8Array,
  w: number,
  h: number,
  radius: number,
  dilate: boolean,
): Uint8Array {
  const tmp = new Uint8Array(w * h);
  const dst = new Uint8Array(w * h);
  const target = dilate ? 1 : 0;
  const fallback = dilate ? 0 : 1;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let acc = fallback;
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(w - 1, x + radius);
      for (let xx = x0; xx <= x1; xx++) {
        if (src[row + xx] === target) {
          acc = target;
          break;
        }
      }
      tmp[row + x] = acc;
    }
  }

  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(h - 1, y + radius);
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let acc = fallback;
      for (let yy = y0; yy <= y1; yy++) {
        if (tmp[yy * w + x] === target) {
          acc = target;
          break;
        }
      }
      dst[row + x] = acc;
    }
  }

  return dst;
}

export function applyMorphology(
  mask: Uint8Array,
  w: number,
  h: number,
  mode: SimulationParams['morphMode'],
  radius: number,
): Uint8Array {
  const r = Math.max(1, Math.min(5, Math.round(radius)));
  if (mode === 'none') return mask;
  if (mode === 'dilate') return morphPass1D(mask, w, h, r, true);
  if (mode === 'erode') return morphPass1D(mask, w, h, r, false);
  if (mode === 'open') {
    const eroded = morphPass1D(mask, w, h, r, false);
    return morphPass1D(eroded, w, h, r, true);
  }
  const dilated = morphPass1D(mask, w, h, r, true);
  return morphPass1D(dilated, w, h, r, false);
}

export interface SimulationRunOutput {
  badBoxes: AnnotationBox[];
  totalObjects: number;
  badPixelCount: number;
  overlayRgba: Uint8ClampedArray;
}

/**
 * Runs Color (Gray / Discolor / HSV) + Shape + Morphology simulation.
 * FIXES the C# SimulationDialogs.cs bug: properly preserves and honors BackgroundRoiModel
 * whenever params.useBgRoi is true!
 */
export function runColorShapeSimulation(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  bgModel: BackgroundRoiModel | null,
  params: SimulationParams,
  defectLabel = 'Loi',
): SimulationRunOutput {
  const effectiveBg = params.useBgRoi ? bgModel : null;
  const seg = segmentImage(rgba, width, height, effectiveBg, {
    ignoreEdge: true,
    minArea: params.minArea,
    maxArea: params.maxArea,
  });

  const overlayRgba = new Uint8ClampedArray(width * height * 4);
  const badBoxes: AnnotationBox[] = [];
  let badPixelCount = 0;

  for (const obj of seg.candidates) {
    if (obj.rect.w < params.minWidth || obj.rect.h < params.minHeight) continue;

    let objBadPx = 0;
    const reasons: string[] = [];

    for (let i = 0; i < obj.pixelIndices.length; i++) {
      const p = obj.pixelIndices[i];
      const idx = p * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      let isBadPx = false;

      if (params.grayEnabled) {
        const gray = 0.299 * r + 0.587 * g + 0.114 * b;
        if (params.graySelectDark ? gray <= params.grayThreshold : gray >= params.grayThreshold) {
          isBadPx = true;
        }
      }

      if (!isBadPx && params.discolorEnabled) {
        const diff =
          params.discolorMode === 'RG'
            ? r - g
            : params.discolorMode === 'RB'
              ? r - b
              : g - b;
        if (Math.abs(diff) >= params.discolorThreshold) {
          isBadPx = true;
        }
      }

      if (!isBadPx && params.hsvEnabled) {
        const [hd, sat, val] = rgbToHsv(r, g, b);
        const inH =
          params.hsvHLow <= params.hsvHHigh
            ? hd >= params.hsvHLow && hd <= params.hsvHHigh
            : hd >= params.hsvHLow || hd <= params.hsvHHigh;
        if (
          inH &&
          sat >= params.hsvSLow &&
          sat <= params.hsvSHigh &&
          val >= params.hsvVLow &&
          val <= params.hsvVHigh
        ) {
          isBadPx = true;
        }
      }

      if (isBadPx) {
        objBadPx++;
        badPixelCount++;
        overlayRgba[idx] = 239;
        overlayRgba[idx + 1] = 68;
        overlayRgba[idx + 2] = 68;
        overlayRgba[idx + 3] = 190;
      }
    }

    const minSpotReq = Math.min(
      params.grayEnabled ? params.grayMinSpot : 999999,
      params.discolorEnabled ? params.discolorMinSpot : 999999,
      params.hsvEnabled ? params.hsvMinSpot : 999999,
    );
    if (objBadPx >= Math.max(1, minSpotReq)) {
      reasons.push(`Điểm màu lỗi: ${objBadPx} px`);
    }

    if (params.areaRuleEnabled) {
      const hitArea = params.areaSelectBig
        ? obj.area >= params.areaThreshold
        : obj.area <= params.areaThreshold;
      if (hitArea) {
        reasons.push(
          params.areaSelectBig
            ? `Diện tích lớn (${obj.area} px²)`
            : `Diện tích nhỏ (${obj.area} px²)`,
        );
      }
    }

    if (params.aspectRuleEnabled) {
      const hitAspect = params.aspectSelectRound
        ? obj.features.aspectRatio <= params.aspectThreshold
        : obj.features.aspectRatio >= params.aspectThreshold;
      if (hitAspect) {
        reasons.push(`Tỉ lệ dài/rộng ${obj.features.aspectRatio.toFixed(2)}`);
      }
    }

    if (reasons.length > 0) {
      badBoxes.push({
        id: `sim-${obj.id}-${Date.now().toString(36)}`,
        label: defectLabel,
        rect: obj.rect,
        reasons,
        source: 'simulation',
        visible: true,
      });
    }
  }

  return {
    badBoxes,
    totalObjects: seg.candidates.length,
    badPixelCount,
    overlayRgba,
  };
}

export function runSvmSimulation(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  bgModel: BackgroundRoiModel | null,
  goodPoints: { x: number; y: number }[],
  badPoints: { x: number; y: number }[],
  sensitivity = 0,
  minSpot = 20,
  defectLabel = 'Loi',
): SimulationRunOutput {
  if (goodPoints.length === 0 || badPoints.length === 0) {
    throw new Error('Cần chấm ít nhất 1 điểm Mẫu Tốt (xanh) và 1 điểm Mẫu Lỗi (đỏ) trên ảnh.');
  }

  const sampleFeats = (pts: { x: number; y: number }[]) =>
    pts.map((p) => {
      const x = Math.max(0, Math.min(width - 1, Math.round(p.x)));
      const y = Math.max(0, Math.min(height - 1, Math.round(p.y)));
      const idx = (y * width + x) * 4;
      return pixelToSvmFeature(rgba[idx], rgba[idx + 1], rgba[idx + 2]);
    });

  const svm = new SvmColorClassifier();
  svm.train(sampleFeats(goodPoints), sampleFeats(badPoints), 2.5);

  const seg = segmentImage(rgba, width, height, bgModel, { ignoreEdge: true });
  const overlayRgba = new Uint8ClampedArray(width * height * 4);
  const badBoxes: AnnotationBox[] = [];
  let badPixelCount = 0;
  const thr = -sensitivity;

  for (const obj of seg.candidates) {
    let badCnt = 0;
    for (let i = 0; i < obj.pixelIndices.length; i += 2) {
      const p = obj.pixelIndices[i];
      const idx = p * 4;
      const sc = svm.score(pixelToSvmFeature(rgba[idx], rgba[idx + 1], rgba[idx + 2]));
      if (sc >= thr) {
        badCnt += 2;
        badPixelCount += 2;
        overlayRgba[idx] = 239;
        overlayRgba[idx + 1] = 68;
        overlayRgba[idx + 2] = 68;
        overlayRgba[idx + 3] = 195;
      }
    }
    if (badCnt >= minSpot) {
      badBoxes.push({
        id: `svm-${obj.id}-${Date.now().toString(36)}`,
        label: defectLabel,
        rect: obj.rect,
        reasons: [`AI SVM phát hiện ${badCnt} px vùng lỗi`],
        source: 'svm',
        visible: true,
      });
    }
  }

  return {
    badBoxes,
    totalObjects: seg.candidates.length,
    badPixelCount,
    overlayRgba,
  };
}

export function previewBackgroundAndMorphology(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  bgModel: BackgroundRoiModel | null,
  params: SimulationParams,
): { overlayRgba: Uint8ClampedArray; foregroundPercent: number } {
  const effectiveBg = params.useBgRoi ? bgModel : null;
  let { mask } = computeForegroundMask(rgba, width, height, effectiveBg);
  if (params.morphMode !== 'none') {
    mask = applyMorphology(mask, width, height, params.morphMode, params.morphRadius);
  }
  const overlayRgba = new Uint8ClampedArray(width * height * 4);
  let fg = 0;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] === 1) {
      fg++;
      const idx = i * 4;
      overlayRgba[idx] = 16;
      overlayRgba[idx + 1] = 185;
      overlayRgba[idx + 2] = 129;
      overlayRgba[idx + 3] = 165;
    }
  }
  return {
    overlayRgba,
    foregroundPercent: Number(((fg / Math.max(1, mask.length)) * 100).toFixed(2)),
  };
}
