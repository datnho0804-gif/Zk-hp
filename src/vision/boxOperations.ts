import type { AnnotationBox, ObbPolygon, Point2D, Rect } from './types';

// Okabe-Ito colorblind-safe high-contrast palette for X-ray & blue-belt backgrounds (up to 8 classes)
export const MODERN_CLASS_PALETTE = [
  '#10B981', // Tot — Emerald
  '#EF4444', // 1_tap_chat — Crimson
  '#F59E0B', // TapChat — Amber
  '#E11D48', // Loi — Rose-Red
  '#06B6D4', // Cyan
  '#A855F7', // Purple
  '#EC4899', // Magenta
  '#84CC16', // Lime
];

const FIXED_CLASS_COLORS: Record<string, string> = {
  Tot: '#10B981',
  '1_tap_chat': '#EF4444',
  Loi: '#F97316',
  TapChat: '#F59E0B',
};

export function getModernLabelColor(label: string): string {
  if (FIXED_CLASS_COLORS[label]) return FIXED_CLASS_COLORS[label];
  let hash = 17;
  for (let i = 0; i < label.length; i++) {
    hash = (hash * 31 + label.charCodeAt(i)) | 0;
  }
  return MODERN_CLASS_PALETTE[Math.abs(hash) % MODERN_CLASS_PALETTE.length];
}

export function computeObbCorners(rect: Rect, angleDeg: number): ObbPolygon {
  const cx = rect.x + rect.w * 0.5;
  const cy = rect.y + rect.h * 0.5;
  const hw = rect.w * 0.5;
  const hh = rect.h * 0.5;
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const local: Point2D[] = [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh],
  ];

  return local.map(([lx, ly]) => [
    cx + lx * cos - ly * sin,
    cy + lx * sin + ly * cos,
  ]) as ObbPolygon;
}

export function getBoxCorners(box: AnnotationBox): ObbPolygon {
  if (box.obb) return box.obb;
  if (box.angleDeg && Math.abs(box.angleDeg) > 0.01) {
    return computeObbCorners(box.rect, box.angleDeg);
  }
  return [
    [box.rect.x, box.rect.y],
    [box.rect.x + box.rect.w, box.rect.y],
    [box.rect.x + box.rect.w, box.rect.y + box.rect.h],
    [box.rect.x, box.rect.y + box.rect.h],
  ];
}

export function obbToAabb(obb: ObbPolygon): Rect {
  let minX = obb[0][0];
  let maxX = obb[0][0];
  let minY = obb[0][1];
  let maxY = obb[0][1];
  for (let i = 1; i < 4; i++) {
    if (obb[i][0] < minX) minX = obb[i][0];
    if (obb[i][0] > maxX) maxX = obb[i][0];
    if (obb[i][1] < minY) minY = obb[i][1];
    if (obb[i][1] > maxY) maxY = obb[i][1];
  }
  return {
    x: minX,
    y: minY,
    w: Math.max(2, maxX - minX),
    h: Math.max(2, maxY - minY),
  };
}

export function pointInBox(px: number, py: number, box: AnnotationBox): boolean {
  if (box.visible === false) return false;
  const corners = getBoxCorners(box);
  // Standard winding / ray casting for convex 4-gon
  let inside = false;
  for (let i = 0, j = 3; i < 4; j = i++) {
    const xi = corners[i][0];
    const yi = corners[i][1];
    const xj = corners[j][0];
    const yj = corners[j][1];
    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function moveBoxClamped(
  box: AnnotationBox,
  dx: number,
  dy: number,
  imgW: number,
  imgH: number,
): AnnotationBox {
  const clampedDx = Math.max(-box.rect.x, Math.min(imgW - (box.rect.x + box.rect.w), dx));
  const clampedDy = Math.max(-box.rect.y, Math.min(imgH - (box.rect.y + box.rect.h), dy));
  const nextRect: Rect = {
    x: Math.round(box.rect.x + clampedDx),
    y: Math.round(box.rect.y + clampedDy),
    w: box.rect.w,
    h: box.rect.h,
  };
  const nextObb = box.obb
    ? (box.obb.map(([px, py]) => [px + clampedDx, py + clampedDy]) as ObbPolygon)
    : undefined;
  const nextPts = box.featurePoints
    ? (box.featurePoints.map(([px, py]) => [px + clampedDx, py + clampedDy]) as Point2D[])
    : undefined;
  return {
    ...box,
    rect: nextRect,
    obb: nextObb,
    featurePoints: nextPts,
  };
}

/**
 * Resizes a box by dragging corner index (0=TL, 1=TR, 2=BR, 3=BL).
 * Fixes WinForms CanvasControl.cs:743 symmetry bug: for OBB boxes, anchors the opposite corner
 * so dragging 1 corner adjusts only that corner & adjacent edges cleanly!
 */
export function resizeBoxCorner(
  box: AnnotationBox,
  cornerIdx: number,
  targetX: number,
  targetY: number,
  imgW: number,
  imgH: number,
): AnnotationBox {
  const cx = Math.max(0, Math.min(imgW, targetX));
  const cy = Math.max(0, Math.min(imgH, targetY));

  if (!box.obb && (!box.angleDeg || Math.abs(box.angleDeg) < 0.01)) {
    let x0 = box.rect.x;
    let y0 = box.rect.y;
    let x1 = box.rect.x + box.rect.w;
    let y1 = box.rect.y + box.rect.h;

    if (cornerIdx === 0) {
      x0 = cx;
      y0 = cy;
    } else if (cornerIdx === 1) {
      x1 = cx;
      y0 = cy;
    } else if (cornerIdx === 2) {
      x1 = cx;
      y1 = cy;
    } else if (cornerIdx === 3) {
      x0 = cx;
      y1 = cy;
    }

    const nx0 = Math.min(x0, x1);
    const ny0 = Math.min(y0, y1);
    const nw = Math.max(6, Math.abs(x1 - x0));
    const nh = Math.max(6, Math.abs(y1 - y0));
    return {
      ...box,
      rect: { x: Math.round(nx0), y: Math.round(ny0), w: Math.round(nw), h: Math.round(nh) },
    };
  }

  // OBB corner resize keeping opposite corner anchored
  const corners = getBoxCorners(box);
  const oppIdx = (cornerIdx + 2) % 4;
  const anchor = corners[oppIdx];
  const angleRad = ((box.angleDeg ?? 0) * Math.PI) / 180;
  const ux = Math.cos(angleRad);
  const uy = Math.sin(angleRad);
  const vx = -uy;
  const vy = ux;

  const dx = cx - anchor[0];
  const dy = cy - anchor[1];
  const projU = dx * ux + dy * uy;
  const projV = dx * vx + dy * vy;

  const clampedU = Math.abs(projU) < 8 ? (projU >= 0 ? 8 : -8) : projU;
  const clampedV = Math.abs(projV) < 8 ? (projV >= 0 ? 8 : -8) : projV;

  const newCenter: Point2D = [
    anchor[0] + 0.5 * (clampedU * ux + clampedV * vx),
    anchor[1] + 0.5 * (clampedU * uy + clampedV * vy),
  ];
  const newW = Math.abs(clampedU);
  const newH = Math.abs(clampedV);
  const newObb = computeObbCorners(
    {
      x: newCenter[0] - newW / 2,
      y: newCenter[1] - newH / 2,
      w: newW,
      h: newH,
    },
    box.angleDeg ?? 0,
  );
  return {
    ...box,
    rect: obbToAabb(newObb),
    obb: newObb,
  };
}

export function rotateBox(box: AnnotationBox, nextAngleDeg: number): AnnotationBox {
  const normalized = ((nextAngleDeg % 360) + 360) % 360;
  const signed = normalized > 180 ? normalized - 360 : normalized;
  const corners = getBoxCorners(box);
  const cx = (corners[0][0] + corners[1][0] + corners[2][0] + corners[3][0]) * 0.25;
  const cy = (corners[0][1] + corners[1][1] + corners[2][1] + corners[3][1]) * 0.25;
  const w = Math.max(6, Math.hypot(corners[1][0] - corners[0][0], corners[1][1] - corners[0][1]));
  const h = Math.max(6, Math.hypot(corners[2][0] - corners[1][0], corners[2][1] - corners[1][1]));
  const newObb = computeObbCorners({ x: cx - w / 2, y: cy - h / 2, w, h }, signed);
  return {
    ...box,
    angleDeg: Number(signed.toFixed(1)),
    obb: newObb,
    rect: obbToAabb(newObb),
  };
}

export function addFeaturePoint(
  box: AnnotationBox,
  px: number,
  py: number,
  maxPoints: number,
): { ok: true; box: AnnotationBox } | { ok: false; reason: string } {
  const pts = box.featurePoints ?? [];
  if (pts.length >= maxPoints) {
    return { ok: false, reason: `Khung này đã đủ tối đa ${maxPoints} điểm đặc trưng XY.` };
  }
  const dup = pts.some(([x, y]) => (x - px) ** 2 + (y - py) ** 2 < 9);
  if (dup) {
    return { ok: false, reason: 'Vị trí này đã có điểm đặc trưng XY.' };
  }
  return {
    ok: true,
    box: {
      ...box,
      featurePoints: [...pts, [Math.round(px), Math.round(py)]],
    },
  };
}

export interface ClassStatRow {
  label: string;
  count: number;
  percent: number;
  color: string;
}

export function computeDatasetStatistics(
  frames: { boxes: AnnotationBox[] }[],
): {
  totalImages: number;
  labeledImages: number;
  totalBoxes: number;
  rows: ClassStatRow[];
} {
  const counts = new Map<string, number>();
  let labeledImages = 0;
  let totalBoxes = 0;

  for (const f of frames) {
    if (f.boxes.length > 0) labeledImages++;
    for (const b of f.boxes) {
      const key = b.label || '(Trống)';
      counts.set(key, (counts.get(key) ?? 0) + 1);
      totalBoxes++;
    }
  }

  const rows: ClassStatRow[] = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([label, count]) => ({
      label,
      count,
      percent: totalBoxes > 0 ? (count * 100) / totalBoxes : 0,
      color: getModernLabelColor(label),
    }));

  return {
    totalImages: frames.length,
    labeledImages,
    totalBoxes,
    rows,
  };
}
