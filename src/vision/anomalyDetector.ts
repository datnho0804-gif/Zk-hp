import type {
  AnnotationBox,
  AnomalyModelStats,
  BackgroundRoiModel,
  DetectionResult,
  FeatureVector,
  GoodSample,
} from './types';
import { computeIoU, segmentImage } from './segmentation';

type FeatureKey = keyof FeatureVector;

const FEATURE_KEYS: FeatureKey[] = [
  'area',
  'aspectRatio',
  'solidity',
  'absorption',
  'darkSpotMax',
  'colorShift',
  'intensityStd',
];

// Minimum physical std floor prevents artificial blowup when synthetic samples are very uniform
const FEATURE_STD_FLOOR: Record<FeatureKey, number> = {
  area: 85,
  aspectRatio: 0.14,
  solidity: 0.032,
  absorption: 4.5,
  darkSpotMax: 5.5,
  colorShift: 5.0,
  intensityStd: 2.2,
};

const FEATURE_LABELS_VI: Record<FeatureKey, { high: string; low: string }> = {
  area: { high: 'Diện tích quá cỡ', low: 'Diện tích nhỏ / hạt vỡ' },
  aspectRatio: { high: 'Hạt quá dài / dị dạng', low: 'Tỉ lệ dài-rộng ngắn / gãy' },
  solidity: { high: 'Khối đặc bất thường', low: 'Hình dạng khuyết / mẻ góc' },
  absorption: { high: 'Độ hấp thụ X-ray cao (đá / dị vật)', low: 'Độ đậm X-ray quá nhạt' },
  darkSpotMax: { high: 'Có đốm đen / tạp chất cục bộ', low: 'Độ tương phản nội hạt thấp' },
  colorShift: { high: 'Lệch màu đỏ/nâu (đổi màu)', low: 'Lệch sắc lạnh (đá / tạp chất)' },
  intensityStd: { high: 'Mật độ trong hạt không đều', low: 'Bề mặt đồng nhất bất thường' },
};

function computeMeanAndStd(samples: FeatureVector[]): {
  means: FeatureVector;
  stds: FeatureVector;
} {
  const n = Math.max(1, samples.length);
  const means = {} as FeatureVector;
  const stds = {} as FeatureVector;

  for (const key of FEATURE_KEYS) {
    let sum = 0;
    for (let i = 0; i < samples.length; i++) {
      sum += samples[i][key];
    }
    const mean = sum / n;
    means[key] = mean;

    let varSum = 0;
    for (let i = 0; i < samples.length; i++) {
      const d = samples[i][key] - mean;
      varSum += d * d;
    }
    const rawStd = samples.length > 1 ? Math.sqrt(varSum / (samples.length - 1)) : 0;
    stds[key] = Math.max(rawStd, FEATURE_STD_FLOOR[key]);
  }

  return { means, stds };
}

export function scoreFeatureVector(
  features: FeatureVector,
  means: FeatureVector,
  stds: FeatureVector,
): { score: number; reasons: string[] } {
  const contributions: { key: FeatureKey; absZ: number; signedZ: number }[] = [];

  for (const key of FEATURE_KEYS) {
    const signedZ = (features[key] - means[key]) / stds[key];
    contributions.push({ key, absZ: Math.abs(signedZ), signedZ });
  }

  contributions.sort((a, b) => b.absZ - a.absZ);

  const z0 = contributions[0]?.absZ ?? 0;
  const z1 = contributions[1]?.absZ ?? 0;
  // Combine strongest single anomaly feature with multi-feature root-sum-square
  const combined = Math.max(z0, Math.sqrt((z0 * z0 + z1 * z1) / 1.45));

  const reasons = contributions
    .filter((c) => c.absZ >= 2.2)
    .slice(0, 3)
    .map((c) => {
      const dir = c.signedZ >= 0 ? FEATURE_LABELS_VI[c.key].high : FEATURE_LABELS_VI[c.key].low;
      const sign = c.signedZ >= 0 ? '+' : '−';
      return `${dir} (${sign}${c.absZ.toFixed(1)}σ)`;
    });

  if (reasons.length === 0 && contributions[0]) {
    const top = contributions[0];
    const dir = top.signedZ >= 0 ? FEATURE_LABELS_VI[top.key].high : FEATURE_LABELS_VI[top.key].low;
    reasons.push(`${dir} (${top.absZ.toFixed(1)}σ)`);
  }

  return { score: combined, reasons };
}

/**
 * Calibrates Leave-One-Out (LOO) auto threshold per README 3.1/3.3:
 * 99th percentile of LOO scores × 1.15, minimum 4.0σ.
 */
export function calibrateGoodSampleModel(goodSamples: GoodSample[]): AnomalyModelStats | null {
  if (goodSamples.length < 2) return null;

  const vectors = goodSamples.map((s) => s.features);
  const { means, stds } = computeMeanAndStd(vectors);

  const looScores: number[] = [];
  for (let i = 0; i < vectors.length; i++) {
    const others = vectors.filter((_, idx) => idx !== i);
    const { means: looM, stds: looS } = computeMeanAndStd(others);
    const { score } = scoreFeatureVector(vectors[i], looM, looS);
    looScores.push(score);
  }

  const sortedLoo = [...looScores].sort((a, b) => a - b);
  const p99Idx = Math.min(sortedLoo.length - 1, Math.floor(0.99 * (sortedLoo.length - 1)));
  const p99 = sortedLoo[p99Idx] ?? 3.0;
  const autoThreshold = Math.max(4.0, Number((p99 * 1.15).toFixed(2)));

  return {
    count: goodSamples.length,
    means,
    stds,
    autoThreshold,
    looScores,
  };
}

export interface RunAnomalyDetectionParams {
  imageId: string;
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  bgModel: BackgroundRoiModel;
  goodSamples: GoodSample[];
  existingBoxes: AnnotationBox[];
  defectLabel: string;
  useObb: boolean;
  ignoreEdge: boolean;
  thresholdMode: 'auto' | 'manual';
  manualSigma: number;
}

/**
 * Runs VietLabel 3.3 anomaly detection with strict README rules:
 * - Only boxes objects with anomaly score >= threshold using defectLabel
 * - NEVER boxes good samples (skips candidates overlapping a good sample on this image with IoU > 0.5)
 * - Preserves existing boxes (skips candidates overlapping an existing box with IoU > 0.5)
 */
export function runAnomalyDetection(params: RunAnomalyDetectionParams): DetectionResult {
  const stats = calibrateGoodSampleModel(params.goodSamples);
  if (!stats || params.goodSamples.length < 10) {
    throw new Error('Cần tối thiểu 10 mẫu Tốt trước khi chạy phát hiện mẫu khác thường.');
  }

  const typicalArea = Math.max(500, Math.round(stats.means.area));
  const seg = segmentImage(params.rgba, params.width, params.height, params.bgModel, {
    ignoreEdge: params.ignoreEdge,
    typicalArea,
  });

  const thresholdUsed =
    params.thresholdMode === 'auto' ? stats.autoThreshold : Math.max(2.0, params.manualSigma);

  const goodOnThisImage = params.goodSamples.filter((s) => s.imageId === params.imageId);
  const newBoxes: AnnotationBox[] = [];
  let skippedGoodOverlap = 0;
  let skippedExistingOverlap = 0;

  for (const cand of seg.candidates) {
    // Rule: on the image where good samples were selected, skip any candidate overlapping a good sample (IoU > 0.5)
    if (goodOnThisImage.some((g) => computeIoU(cand.rect, g.rect) > 0.5)) {
      skippedGoodOverlap++;
      continue;
    }

    const { score, reasons } = scoreFeatureVector(cand.features, stats.means, stats.stds);
    if (score < thresholdUsed) {
      // Good samples are NEVER boxed
      continue;
    }

    // Rule: preserve existing boxes, skip new box if overlapping existing box (IoU > 0.5)
    if (params.existingBoxes.some((b) => computeIoU(cand.rect, b.rect) > 0.5)) {
      skippedExistingOverlap++;
      continue;
    }

    newBoxes.push({
      id: `anom-${params.imageId}-${cand.id}-${Date.now().toString(36)}`,
      label: params.defectLabel.trim() || '1_tap_chat',
      rect: cand.rect,
      obb: params.useObb ? cand.obb : undefined,
      angleDeg: params.useObb ? Number(cand.angleDeg.toFixed(1)) : undefined,
      score: Number(score.toFixed(2)),
      reasons,
      source: 'anomaly',
      verified: false,
    });
  }

  return {
    newBoxes,
    totalCandidates: seg.candidates.length,
    rejectedEdgeCount: seg.rejected.filter((r) => r.rejectedReason === 'edge').length,
    skippedGoodOverlap,
    skippedExistingOverlap,
    thresholdUsed,
    foregroundBeltPercent: Number(seg.beltForegroundPercent.toFixed(2)),
  };
}
