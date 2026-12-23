import { classifyObject } from './cashewDetector';
import type { AnnotationBox, BackgroundRoiModel, Rect, SegmentedObject } from './types';
import { computeForegroundMask } from './backgroundModel';
import { getBoxCorners, obbToAabb, pointInBox } from './boxOperations';
import { computeIoU, segmentImage, type EdgeMode, type SegmentationOutput } from './segmentation';

/**
 * Đánh dấu tự động, tách khung ôm nhiều hạt và xóa nhanh khung (G / Shift+G / Shift+Delete),
 * tương đương các tính năng của bản Windows HPLabel.
 */

export interface FrameImage {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface MarkingOptions {
  ignoreEdge?: boolean;
  edgeMode?: EdgeMode;
  minArea?: number;
  maxArea?: number;
}

/**
 * Diện tích nhỏ nhất (px) của một hạt khi đánh dấu tự động. Thử trên 25 ảnh X600 thật:
 * tạp chất nhỏ nhất người dùng gán nhãn cỡ 18×19 px; ngưỡng 120 bắt đủ 123/123 khung đã gán,
 * ngưỡng 220 cũ bỏ sót 2.
 */
export const AUTO_MARK_MIN_AREA = 120;

let idCounter = 0;
function newId(prefix: string): string {
  idCounter = (idCounter + 1) % 1_000_000;
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}`;
}

/** Diện tích hạt điển hình = trung vị diện tích các hạt đã tách được (dùng để tách hạt dính nhau). */
export function estimateTypicalArea(seg: SegmentationOutput, fallback = 1120): number {
  const areas = seg.candidates.map((c) => c.area).sort((a, b) => a - b);
  if (areas.length < 3) return fallback;
  return Math.max(60, areas[Math.floor((areas.length - 1) / 2)]);
}

/**
 * Tách ảnh hai lượt: lượt 1 ước lượng kích thước hạt điển hình trên chính ảnh này,
 * lượt 2 dùng kích thước đó để tách các hạt nằm sát nhau thành từng vật riêng.
 */
export function segmentForMarking(
  img: FrameImage,
  bgModel: BackgroundRoiModel | null,
  opts: MarkingOptions = {},
): SegmentationOutput {
  const base = {
    ignoreEdge: opts.ignoreEdge ?? true,
    edgeMode: opts.edgeMode ?? 'sides',
    minArea: opts.minArea ?? AUTO_MARK_MIN_AREA,
    maxArea: opts.maxArea,
  } as const;
  const first = segmentImage(img.rgba, img.width, img.height, bgModel, base);
  const typicalArea = estimateTypicalArea(first);
  if (Math.abs(typicalArea - 1120) < 1) return first;
  return segmentImage(img.rgba, img.width, img.height, bgModel, { ...base, typicalArea });
}

function objectToBox(obj: SegmentedObject, label: string, useObb: boolean, source: AnnotationBox['source']): AnnotationBox {
  return {
    id: newId(source),
    label,
    rect: obj.rect,
    obb: useObb ? obj.obb : undefined,
    angleDeg: useObb ? Number(obj.angleDeg.toFixed(1)) : undefined,
    source,
    visible: true,
  };
}

function boxBounds(box: AnnotationBox): Rect {
  return obbToAabb(getBoxCorners(box));
}

export interface AutoMarkResult {
  newBoxes: AnnotationBox[];
  candidates: number;
  skippedExisting: number;
  rejectedEdge: number;
  topBottomMarked: number;
  /** Số hạt điều được bỏ qua khi onlyForeign bật. */
  skippedCashew: number;
}

/**
 * Đánh dấu tự động mọi hạt trên ảnh (R). Bỏ qua hạt đã có khung (tâm hạt nằm trong khung cũ
 * hoặc IoU > 0,3). Hạt chạm mép trên/dưới vẫn được đánh dấu.
 * onlyForeign: chỉ đánh dấu vật không phải hạt điều.
 */
export function autoMarkFrame(
  img: FrameImage,
  bgModel: BackgroundRoiModel | null,
  existingBoxes: AnnotationBox[],
  label: string,
  useObb: boolean,
  opts: MarkingOptions & { onlyForeign?: boolean } = {},
): AutoMarkResult {
  const seg = segmentForMarking(img, bgModel, opts);
  const newBoxes: AnnotationBox[] = [];
  let skippedExisting = 0;
  let topBottomMarked = 0;
  let skippedCashew = 0;
  for (const obj of seg.candidates) {
    const covered = existingBoxes.some(
      (b) =>
        b.visible !== false &&
        (pointInBox(obj.centroid.x, obj.centroid.y, b) || computeIoU(boxBounds(b), obj.rect) > 0.3),
    );
    if (covered) {
      skippedExisting++;
      continue;
    }
    if (opts.onlyForeign) {
      const kind = classifyObject(img.rgba, img.width, obj);
      if (kind === 'cashew') skippedCashew++;
      if (kind !== 'foreign') continue;
    }
    if (obj.rect.y <= 1 || obj.rect.y + obj.rect.h >= img.height - 1) topBottomMarked++;
    newBoxes.push(objectToBox(obj, label, useObb, 'auto'));
  }
  return {
    newBoxes,
    candidates: seg.candidates.length,
    skippedExisting,
    rejectedEdge: seg.rejected.filter((r) => r.rejectedReason === 'edge').length,
    topBottomMarked,
    skippedCashew,
  };
}

export interface SplitResult {
  boxes: AnnotationBox[];
  /** Số khung cũ ôm từ 2 hạt trở lên đã được tách. */
  splitBoxes: number;
  /** Số khung mới sinh ra từ các khung đã tách. */
  createdBoxes: number;
}

/**
 * Tách khung ôm nhiều hạt (S): mỗi khung chứa tâm của từ 2 hạt trở lên được thay bằng
 * các khung riêng cho từng hạt, giữ nguyên nhãn và kiểu khung (OBB hay chữ nhật).
 */
export function splitMultiSeedBoxes(
  img: FrameImage,
  bgModel: BackgroundRoiModel | null,
  boxes: AnnotationBox[],
  opts: MarkingOptions = {},
): SplitResult {
  if (boxes.length === 0) return { boxes, splitBoxes: 0, createdBoxes: 0 };
  // Không bỏ vật chạm mép ở đây: khung người dùng đã vẽ thì vẫn tách được.
  const seg = segmentForMarking(img, bgModel, { ...opts, ignoreEdge: false });
  const minArea = opts.minArea ?? AUTO_MARK_MIN_AREA;
  const objs = seg.objects.filter((o) => o.area >= minArea);
  const out: AnnotationBox[] = [];
  let splitBoxes = 0;
  let createdBoxes = 0;
  for (const box of boxes) {
    const inside = objs.filter((o) => pointInBox(o.centroid.x, o.centroid.y, box));
    if (inside.length < 2) {
      out.push(box);
      continue;
    }
    splitBoxes++;
    const useObb = Boolean(box.obb);
    for (const o of inside) {
      out.push({
        ...objectToBox(o, box.label, useObb, 'split'),
        verified: false,
        difficult: box.difficult,
      });
      createdBoxes++;
    }
  }
  return { boxes: splitBoxes > 0 ? out : boxes, splitBoxes, createdBoxes };
}

/**
 * Tìm khung trống (Shift+G): khung không chứa tiền cảnh đáng kể (dưới 4 % diện tích khung
 * và dưới 30 điểm ảnh tiền cảnh) theo Khung Nền hiện tại.
 */
export function findEmptyBoxIds(
  img: FrameImage,
  bgModel: BackgroundRoiModel | null,
  boxes: AnnotationBox[],
  mask?: Uint8Array,
): string[] {
  if (boxes.length === 0) return [];
  const fg = mask ?? computeForegroundMask(img.rgba, img.width, img.height, bgModel).mask;
  const empty: string[] = [];
  for (const box of boxes) {
    const r = boxBounds(box);
    const x0 = Math.max(0, Math.floor(r.x));
    const y0 = Math.max(0, Math.floor(r.y));
    const x1 = Math.min(img.width - 1, Math.ceil(r.x + r.w));
    const y1 = Math.min(img.height - 1, Math.ceil(r.y + r.h));
    let total = 0;
    let fgCount = 0;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (box.obb && !pointInBox(x + 0.5, y + 0.5, box)) continue;
        total++;
        if (fg[y * img.width + x] === 1) fgCount++;
      }
    }
    if (total === 0 || (fgCount < 30 && fgCount / total < 0.04)) empty.push(box.id);
  }
  return empty;
}

/**
 * Khung bị xóa nhanh bằng G: nhấp (vùng < 4 px) xóa khung trên cùng chứa điểm nhấp;
 * kéo vùng xóa mọi khung chạm vào vùng kéo.
 */
export function findBoxesHitByRegion(boxes: AnnotationBox[], region: Rect): string[] {
  const visible = boxes.filter((b) => b.visible !== false);
  if (region.w < 4 && region.h < 4) {
    const px = region.x + region.w / 2;
    const py = region.y + region.h / 2;
    for (let i = visible.length - 1; i >= 0; i--) {
      if (pointInBox(px, py, visible[i])) return [visible[i].id];
    }
    return [];
  }
  return visible
    .filter((b) => {
      const r = boxBounds(b);
      return (
        r.x <= region.x + region.w &&
        r.x + r.w >= region.x &&
        r.y <= region.y + region.h &&
        r.y + r.h >= region.y
      );
    })
    .map((b) => b.id);
}

/**
 * Chọn các hạt dùng làm mẫu Tốt cho "Mẫu lạ" từ một ảnh đã gán nhãn.
 * Người dùng X600 chỉ đóng khung tạp chất, nên hạt nào không nằm trong khung lỗi (nhãn khác
 * `goodLabel`) được coi là hạt Tốt. Bỏ hạt chạm mép trên/dưới vì hạt bị cắt có hình dạng lệch.
 */
export function pickGoodSampleCandidates(
  img: FrameImage,
  bgModel: BackgroundRoiModel | null,
  existingBoxes: AnnotationBox[],
  goodLabel: string,
  opts: MarkingOptions = {},
): SegmentedObject[] {
  const seg = segmentForMarking(img, bgModel, opts);
  const defectBoxes = existingBoxes.filter((b) => b.visible !== false && b.label !== goodLabel);
  return seg.candidates.filter((obj) => {
    if (obj.rect.y <= 1 || obj.rect.y + obj.rect.h >= img.height - 1) return false;
    return !defectBoxes.some(
      (b) => pointInBox(obj.centroid.x, obj.centroid.y, b) || computeIoU(boxBounds(b), obj.rect) > 0.1,
    );
  });
}
