import type { GroundTruthItem } from './types';

export interface SyntheticFrameData {
  id: string;
  name: string;
  width: number;
  height: number;
  description: string;
  rgba: Uint8ClampedArray;
  groundTruth: GroundTruthItem[];
}

// Deterministic LCG PRNG so tests and UI renders are 100% reproducible
function createRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * Generates a realistic 2048x416 synthetic X600 X-ray conveyor frame matching README 3.3:
 * - Blue perforated conveyor belt with regular holes every 22px (darker, still high B-R)
 * - Dark gray 4% right machine edge rail (x >= 1966, B-R ~ 0)
 * - Cashew/nut kernels: good, touching pair, black-spot, broken, stone, discolored, edge-touching
 */
export function generateSyntheticX600Frame(
  preset: 'frame1' | 'frame2' | 'goodBatch',
): SyntheticFrameData {
  const width = 2048;
  const height = 416;
  const rgba = new Uint8ClampedArray(width * height * 4);
  const seedMap = { frame1: 3301, frame2: 3302, goodBatch: 3303 };
  const rand = createRng(seedMap[preset]);

  const railStartX = Math.floor(width * 0.96); // 1966px (4% dark right rail)
  const holeSpacing = 22;
  const holeRadiusSq = 3.2 * 3.2;

  // 1. Paint blue perforated conveyor belt + 4% dark gray right rail
  for (let y = 0; y < height; y++) {
    const scanBand = Math.sin(y * 0.08) * 2.5;
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x++) {
      const idx = rowOffset + x * 4;
      const noise = (rand() - 0.5) * 4;

      if (x >= railStartX) {
        // Dark gray machine edge rail (B - R ≈ 0)
        const base = 35 + ((x - railStartX) % 7 === 0 ? 3 : 0) + noise * 0.8;
        rgba[idx] = clampByte(base);
        rgba[idx + 1] = clampByte(base + 1);
        rgba[idx + 2] = clampByte(base + 3);
        rgba[idx + 3] = 255;
        continue;
      }

      // Check 22px perforation grid
      const hx = ((x + 11) % holeSpacing) - 11;
      const hy = ((y + 11) % holeSpacing) - 11;
      const d2 = hx * hx + hy * hy;

      if (d2 <= holeRadiusSq) {
        // Perforation hole: darker than belt, yet keeps strong B - R (~95) so 6-ch Khung Nền keeps it as background
        const depth = 1 - d2 / holeRadiusSq;
        const r = 46 - 24 * depth + noise;
        const g = 110 - 42 * depth + noise;
        const b = 176 - 50 * depth + noise;
        rgba[idx] = clampByte(r);
        rgba[idx + 1] = clampByte(g);
        rgba[idx + 2] = clampByte(b);
        rgba[idx + 3] = 255;
      } else {
        // Clean blue conveyor surface
        const r = 46 + scanBand * 0.4 + noise;
        const g = 112 + scanBand * 0.6 + noise;
        const b = 178 + scanBand + noise;
        rgba[idx] = clampByte(r);
        rgba[idx + 1] = clampByte(g);
        rgba[idx + 2] = clampByte(b);
        rgba[idx + 3] = 255;
      }
    }
  }

  // Build seed layout (leave x: 24..210, y: 40..360 clean belt zone on left for easy Khung Nền drawing!)
  const groundTruth: GroundTruthItem[] = [];

  if (preset === 'goodBatch') {
    // 22 diverse good kernels across the conveyor belt
    const cols = 11;
    const rows = 2;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cx = 290 + c * 148 + (rand() - 0.5) * 28;
        const cy = 118 + r * 176 + (rand() - 0.5) * 30;
        const rx = 25 + (rand() - 0.5) * 6;
        const ry = 14 + (rand() - 0.5) * 3;
        const angleRad = (rand() - 0.5) * Math.PI;
        groundTruth.push({
          kind: 'good',
          label: 'Tot',
          cx,
          cy,
          rx,
          ry,
          angleRad,
        });
      }
    }
  } else {
    const isF2 = preset === 'frame2';
    // 21 good kernels arranged cleanly in non-overlapping grid cells (leaving x: 20..215 clear empty belt!)
    const goodCoords: [number, number][] = isF2
      ? [
          [285, 86], [420, 92], [565, 82], [710, 98], [855, 86], [1005, 92], [1155, 84],
          [1305, 96], [1455, 88], [1605, 92], [1760, 88],
          [300, 212], [450, 206], [610, 218], [910, 210], [1070, 216],
          [1370, 208], [1530, 214], [1700, 206],
          [340, 336], [650, 330],
        ]
      : [
          [280, 90], [430, 84], [575, 94], [725, 86], [875, 92], [1025, 84], [1175, 96],
          [1325, 86], [1475, 94], [1625, 88], [1775, 94],
          [295, 214], [445, 220], [600, 208], [900, 218], [1060, 208],
          [1365, 216], [1525, 208], [1690, 218],
          [330, 334], [640, 338],
        ];

    for (const [cx, cy] of goodCoords) {
      groundTruth.push({
        kind: 'good',
        label: 'Tot',
        cx: cx + (rand() - 0.5) * 10,
        cy: cy + (rand() - 0.5) * 10,
        rx: 25 + (rand() - 0.5) * 4.5,
        ry: 14.5 + (rand() - 0.5) * 2.2,
        angleRad: (rand() - 0.5) * Math.PI,
      });
    }

    // 2 touching good kernels (slight contact neck so Euclidean distance + watershed separates them)
    const tx = isF2 ? 755 : 745;
    const ty = isF2 ? 215 : 215;
    groundTruth.push({
      kind: 'touching',
      label: 'Tot',
      cx: tx - 22,
      cy: ty - 3,
      rx: 25,
      ry: 14.5,
      angleRad: 0.14,
    });
    groundTruth.push({
      kind: 'touching',
      label: 'Tot',
      cx: tx + 22,
      cy: ty + 3,
      rx: 25,
      ry: 14.5,
      angleRad: -0.18,
    });

    // 6 defects: 2 black_spot, 2 broken, 1 stone, 1 discolored
    const defects: Omit<GroundTruthItem, 'label'>[] = isF2
      ? [
          { kind: 'black_spot', cx: 1218, cy: 214, rx: 25, ry: 14.5, angleRad: 0.35 },
          { kind: 'black_spot', cx: 495, cy: 334, rx: 24, ry: 14, angleRad: -0.42 },
          { kind: 'broken', cx: 820, cy: 332, rx: 25, ry: 14.5, angleRad: 0.22 },
          { kind: 'broken', cx: 1140, cy: 336, rx: 24, ry: 14.5, angleRad: -0.55 },
          { kind: 'stone', cx: 1435, cy: 334, rx: 16, ry: 13.5, angleRad: 0.4 },
          { kind: 'discolored', cx: 1730, cy: 332, rx: 25, ry: 14.5, angleRad: -0.25 },
        ]
      : [
          { kind: 'black_spot', cx: 1215, cy: 214, rx: 25, ry: 14.5, angleRad: -0.25 },
          { kind: 'black_spot', cx: 485, cy: 334, rx: 25, ry: 14.2, angleRad: 0.45 },
          { kind: 'broken', cx: 815, cy: 334, rx: 25, ry: 14.5, angleRad: -0.18 },
          { kind: 'broken', cx: 1125, cy: 332, rx: 24.5, ry: 14.2, angleRad: 0.62 },
          { kind: 'stone', cx: 1425, cy: 334, rx: 16.5, ry: 13.5, angleRad: 0.3 },
          { kind: 'discolored', cx: 1720, cy: 332, rx: 25, ry: 14.5, angleRad: 0.15 },
        ];

    for (const d of defects) {
      groundTruth.push({
        ...d,
        label: d.kind === 'stone' ? '1_tap_chat' : 'Loi',
      });
    }

    // 1 kernel touching the right dark machine rail (should be ignored when ignoreEdge=true)
    groundTruth.push({
      kind: 'edge_good',
      label: 'Tot',
      cx: railStartX - 10,
      cy: isF2 ? 156 : 268,
      rx: 25,
      ry: 14.5,
      angleRad: 0.1,
    });
  }

  // 2. Render each kernel/object onto the RGBA buffer
  for (const item of groundTruth) {
    renderSeedObject(rgba, width, height, item, rand);
  }

  const meta = {
    frame1: {
      id: 'x600-frame-1',
      name: 'X600_ca1_001.png',
      description:
        'Ảnh chuẩn kiểm thử X600 #1 — 21 hạt tốt, 2 hạt dính nhau, 2 đốm đen, 2 hạt vỡ, 1 viên đá, 1 đổi màu, 1 chạm viền.',
    },
    frame2: {
      id: 'x600-frame-2',
      name: 'X600_ca1_002.png',
      description:
        'Ảnh kiểm chứng X600 #2 (chưa từng học Khung Nền) — kiểm tra độ khái quát chéo khung hình.',
    },
    goodBatch: {
      id: 'x600-good-3',
      name: 'X600_mau_tot_003.png',
      description:
        'Lô 22 hạt tốt đa dạng góc xoay & kích thước — dùng nhanh "Học mọi mẫu trên ảnh hiện tại".',
    },
  }[preset];

  return {
    ...meta,
    width,
    height,
    rgba,
    groundTruth,
  };
}

export function renderSeedObject(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  item: GroundTruthItem,
  rand: () => number,
) {
  const cos = Math.cos(-item.angleRad);
  const sin = Math.sin(-item.angleRad);
  const pad = Math.ceil(Math.max(item.rx, item.ry) + 6);
  const x0 = Math.max(0, Math.floor(item.cx - pad));
  const x1 = Math.min(width - 1, Math.ceil(item.cx + pad));
  const y0 = Math.max(0, Math.floor(item.cy - pad));
  const y1 = Math.min(height - 1, Math.ceil(item.cy + pad));

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x - item.cx;
      const dy = y - item.cy;
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;

      // Subtle kidney curvature for cashew kernels (except stone)
      const curveShift = item.kind === 'stone' ? 0 : 0.12 * item.ry * ((lx / item.rx) ** 2 - 0.5);
      const ny = (ly - curveShift) / item.ry;
      const nx = lx / item.rx;
      const r2 = nx * nx + ny * ny;

      if (item.kind === 'broken') {
        // Broken kernel: missing right ~42% with a jagged diagonal fracture edge
        const fractureX = 0.08 + 0.14 * Math.sin(ny * 5.2);
        if (r2 > 1.0 || nx > fractureX) continue;
      } else if (item.kind === 'stone') {
        // Angular pebble/stone shape
        const ang = Math.atan2(ny, nx);
        const facet = 1 + 0.1 * Math.cos(ang * 3 + 0.6) + 0.06 * Math.sin(ang * 5);
        if (r2 > facet * facet) continue;
      } else {
        if (r2 > 1.0) continue;
      }

      const thickness = Math.sqrt(Math.max(0, 1 - Math.min(1, r2)));
      const grain = (rand() - 0.5) * 6;
      const idx = (y * width + x) * 4;

      if (item.kind === 'stone') {
        // High X-ray absorption dense mineral (very dark gray-slate)
        const v = 56 - 22 * thickness + grain;
        rgba[idx] = clampByte(v + 2);
        rgba[idx + 1] = clampByte(v + 4);
        rgba[idx + 2] = clampByte(v + 12);
        rgba[idx + 3] = 255;
      } else if (item.kind === 'discolored') {
        // Oxidized / burned reddish-brown kernel
        const r = 178 - 22 * thickness + grain;
        const g = 92 - 18 * thickness + grain;
        const b = 64 - 14 * thickness + grain;
        rgba[idx] = clampByte(r);
        rgba[idx + 1] = clampByte(g);
        rgba[idx + 2] = clampByte(b);
        rgba[idx + 3] = 255;
      } else {
        // Standard healthy X-ray kernel (warm amber-beige translucent organic density)
        let r = 212 - 26 * thickness + grain;
        let g = 186 - 24 * thickness + grain;
        let b = 126 - 18 * thickness + grain;

        // Black-spot defect: dark dense internal inclusion + borehole/cavity check
        if (item.kind === 'black_spot') {
          const sx = (lx - item.rx * 0.18) / 5.4;
          const sy = (ly + item.ry * 0.08) / 4.8;
          const sd2 = sx * sx + sy * sy;
          if (sd2 < 1.0) {
            const spotStrength = Math.sqrt(1 - sd2);
            r -= 142 * spotStrength;
            g -= 130 * spotStrength;
            b -= 86 * spotStrength;
          }
        }

        rgba[idx] = clampByte(r);
        rgba[idx + 1] = clampByte(g);
        rgba[idx + 2] = clampByte(b);
        rgba[idx + 3] = 255;
      }
    }
  }
}

export function rgbaToDataUrl(rgba: Uint8ClampedArray, width: number, height: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const imageData = new ImageData(new Uint8ClampedArray(rgba), width, height);
  ctx.putImageData(imageData, 0, 0);
  return canvas.toDataURL('image/png');
}
