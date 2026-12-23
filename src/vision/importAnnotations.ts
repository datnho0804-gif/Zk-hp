import type { AnnotationBox, BackgroundRoiModel, ExportFormat, ObbPolygon, Point2D } from './types';

function unescapeXml(str: string): string {
  return str
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&');
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export interface ParsedAnnotationResult {
  boxes: AnnotationBox[];
  verified?: boolean;
  detectedFormat: ExportFormat;
  discoveredClasses: string[];
}

export function parsePascalVOCXml(
  xml: string,
  imgWidth: number,
  imgHeight: number,
): ParsedAnnotationResult {
  const verifiedMatch = xml.match(/<verified>\s*(yes|true|1)\s*<\/verified>/i);
  const verified = Boolean(verifiedMatch);

  const objectMatches = xml.match(/<object>[\s\S]*?<\/object>/gi) ?? [];
  const boxes: AnnotationBox[] = [];
  const discoveredClasses: string[] = [];

  for (let i = 0; i < objectMatches.length; i++) {
    const block = objectMatches[i];
    const nameMatch = block.match(/<name>([\s\S]*?)<\/name>/i);
    const label = unescapeXml((nameMatch?.[1] ?? 'Loi').trim()) || 'Loi';
    if (!discoveredClasses.includes(label)) discoveredClasses.push(label);

    const difficultMatch = block.match(/<difficult>\s*(1|true)\s*<\/difficult>/i);
    const difficult = Boolean(difficultMatch);
    const truncated = /<truncated>\s*(1|true)\s*<\/truncated>/i.test(block);

    const xmin = Number(block.match(/<xmin>\s*([-+]?\d+(?:\.\d+)?)\s*<\/xmin>/i)?.[1]);
    const ymin = Number(block.match(/<ymin>\s*([-+]?\d+(?:\.\d+)?)\s*<\/ymin>/i)?.[1]);
    const xmax = Number(block.match(/<xmax>\s*([-+]?\d+(?:\.\d+)?)\s*<\/xmax>/i)?.[1]);
    const ymax = Number(block.match(/<ymax>\s*([-+]?\d+(?:\.\d+)?)\s*<\/ymax>/i)?.[1]);

    if (![xmin, ymin, xmax, ymax].every(Number.isFinite)) continue;

    const x0 = clamp(Math.min(xmin, xmax), 0, imgWidth);
    const y0 = clamp(Math.min(ymin, ymax), 0, imgHeight);
    const x1 = clamp(Math.max(xmin, xmax), 0, imgWidth);
    const y1 = clamp(Math.max(ymin, ymax), 0, imgHeight);
    const w = Math.max(2, Math.round(x1 - x0));
    const h = Math.max(2, Math.round(y1 - y0));

    const xyMatches = block.match(/<xypoint>[\s\S]*?<\/xypoint>/gi) ?? [];
    const featurePoints: Point2D[] = [];
    for (const xyBlock of xyMatches) {
      const px = Number(xyBlock.match(/<x>\s*([-+]?\d+(?:\.\d+)?)\s*<\/x>/i)?.[1]);
      const py = Number(xyBlock.match(/<y>\s*([-+]?\d+(?:\.\d+)?)\s*<\/y>/i)?.[1]);
      if (Number.isFinite(px) && Number.isFinite(py)) {
        featurePoints.push([clamp(px, 0, imgWidth), clamp(py, 0, imgHeight)]);
      }
    }

    boxes.push({
      id: `imp-voc-${i + 1}-${Date.now().toString(36)}`,
      label,
      rect: { x: Math.round(x0), y: Math.round(y0), w, h },
      difficult,
      truncated: truncated || undefined,
      featurePoints: featurePoints.length > 0 ? featurePoints : undefined,
      source: 'manual',
      visible: true,
    });
  }

  return { boxes, verified, detectedFormat: 'PascalVOC', discoveredClasses };
}

/**
 * Parses both 5-column YOLO (`cls cx cy w h`) and 9-column YOLO-OBB (`cls x1 y1 x2 y2 x3 y3 x4 y4`).
 * Automatically detects the format per line — fixes VietLabel C# 3.3 P0-2 where OBB lines were dropped.
 */
export function parseYoloText(
  text: string,
  imgWidth: number,
  imgHeight: number,
  classes: string[],
): ParsedAnnotationResult {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  const boxes: AnnotationBox[] = [];
  const discoveredClasses: string[] = [];
  let hasObb = false;

  for (let i = 0; i < lines.length; i++) {
    const tokens = lines[i].split(/\s+/);
    if (tokens.length !== 5 && tokens.length !== 9) continue;
    const nums = tokens.map(Number);
    if (!nums.every(Number.isFinite)) continue;

    const classIdx = Math.max(0, Math.round(nums[0]));
    const label = classes[classIdx] ?? `class_${classIdx}`;
    if (!discoveredClasses.includes(label)) discoveredClasses.push(label);

    if (tokens.length === 9) {
      hasObb = true;
      const pts: ObbPolygon = [
        [clamp(nums[1] * imgWidth, 0, imgWidth), clamp(nums[2] * imgHeight, 0, imgHeight)],
        [clamp(nums[3] * imgWidth, 0, imgWidth), clamp(nums[4] * imgHeight, 0, imgHeight)],
        [clamp(nums[5] * imgWidth, 0, imgWidth), clamp(nums[6] * imgHeight, 0, imgHeight)],
        [clamp(nums[7] * imgWidth, 0, imgWidth), clamp(nums[8] * imgHeight, 0, imgHeight)],
      ];
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      const angleRad = Math.atan2(pts[1][1] - pts[0][1], pts[1][0] - pts[0][0]);
      const angleDeg = Number(((angleRad * 180) / Math.PI).toFixed(1));

      boxes.push({
        id: `imp-obb-${i + 1}-${Date.now().toString(36)}`,
        label,
        rect: {
          x: Math.round(minX),
          y: Math.round(minY),
          w: Math.max(2, Math.round(maxX - minX)),
          h: Math.max(2, Math.round(maxY - minY)),
        },
        obb: pts,
        angleDeg,
        source: 'manual',
        visible: true,
      });
    } else {
      const cx = nums[1] * imgWidth;
      const cy = nums[2] * imgHeight;
      const w = Math.max(2, nums[3] * imgWidth);
      const h = Math.max(2, nums[4] * imgHeight);
      const x = clamp(cx - w / 2, 0, Math.max(0, imgWidth - 2));
      const y = clamp(cy - h / 2, 0, Math.max(0, imgHeight - 2));

      boxes.push({
        id: `imp-yolo-${i + 1}-${Date.now().toString(36)}`,
        label,
        rect: {
          x: Math.round(x),
          y: Math.round(y),
          w: Math.round(Math.min(w, imgWidth - x)),
          h: Math.round(Math.min(h, imgHeight - y)),
        },
        source: 'manual',
        visible: true,
      });
    }
  }

  return {
    boxes,
    detectedFormat: hasObb ? 'YOLO-OBB' : 'YOLO',
    discoveredClasses,
  };
}

export function parseCreateMLJson(
  jsonText: string,
  imgWidth: number,
  imgHeight: number,
  targetImageName?: string,
): ParsedAnnotationResult {
  const boxes: AnnotationBox[] = [];
  const discoveredClasses: string[] = [];

  try {
    const raw = JSON.parse(jsonText);
    const entries = Array.isArray(raw) ? raw : [raw];
    const matched =
      (targetImageName
        ? entries.find(
            (e) =>
              typeof e?.image === 'string' &&
              e.image.toLowerCase() === targetImageName.toLowerCase(),
          )
        : null) ?? entries[0];

    const annList = Array.isArray(matched?.annotations) ? matched.annotations : [];
    for (let i = 0; i < annList.length; i++) {
      const item = annList[i];
      const label = String(item?.label ?? 'Loi').trim() || 'Loi';
      const c = item?.coordinates;
      if (!c) continue;
      const cx = Number(c.x);
      const cy = Number(c.y);
      const w = Number(c.width);
      const h = Number(c.height);
      if (![cx, cy, w, h].every(Number.isFinite)) continue;
      if (!discoveredClasses.includes(label)) discoveredClasses.push(label);

      const x = clamp(cx - w / 2, 0, Math.max(0, imgWidth - 2));
      const y = clamp(cy - h / 2, 0, Math.max(0, imgHeight - 2));
      boxes.push({
        id: `imp-cml-${i + 1}-${Date.now().toString(36)}`,
        label,
        rect: {
          x: Math.round(x),
          y: Math.round(y),
          w: Math.max(2, Math.round(Math.min(w, imgWidth - x))),
          h: Math.max(2, Math.round(Math.min(h, imgHeight - y))),
        },
        source: 'manual',
        visible: true,
      });
    }
  } catch {
    // Return empty boxes on invalid JSON
  }

  return { boxes, detectedFormat: 'CreateML', discoveredClasses };
}

export function parseAnnotationByFilename(
  annotationFilename: string,
  content: string,
  imgWidth: number,
  imgHeight: number,
  classes: string[],
  imageName?: string,
): ParsedAnnotationResult {
  const lower = annotationFilename.toLowerCase();
  if (lower.endsWith('.xml')) {
    return parsePascalVOCXml(content, imgWidth, imgHeight);
  }
  if (lower.endsWith('.json')) {
    return parseCreateMLJson(content, imgWidth, imgHeight, imageName);
  }
  return parseYoloText(content, imgWidth, imgHeight, classes);
}

export function serializeBackgroundRoiIni(model: BackgroundRoiModel): string {
  return [
    '[BackgroundRoi]',
    `x=${Math.round(model.roi.x)}`,
    `y=${Math.round(model.roi.y)}`,
    `w=${Math.round(model.roi.w)}`,
    `h=${Math.round(model.roi.h)}`,
    `margin=${model.margin}`,
    `r_min=${model.channels.r.min}`,
    `r_max=${model.channels.r.max}`,
    `g_min=${model.channels.g.min}`,
    `g_max=${model.channels.g.max}`,
    `b_min=${model.channels.b.min}`,
    `b_max=${model.channels.b.max}`,
    `br_min=${model.channels.br.min}`,
    `br_max=${model.channels.br.max}`,
    `bg_min=${model.channels.bg.min}`,
    `bg_max=${model.channels.bg.max}`,
    `gr_min=${model.channels.gr.min}`,
    `gr_max=${model.channels.gr.max}`,
    `bg_gray_mean=${Math.round(model.bgGrayMean)}`,
    `bg_pixel_count=${model.bgPixelCount}`,
    ...(model.ignoreXRanges
      ? [
          `ignore_x=${model.ignoreXRanges.map(([a, b]) => `${Math.round(a)}-${Math.round(b)}`).join(';')}`,
          `auto_frames=${model.autoLearnedFrames ?? 0}`,
        ]
      : []),
  ].join('\n');
}

export function parseBackgroundRoiIni(iniText: string): BackgroundRoiModel | null {
  const lines = iniText.split(/\r?\n/);
  let inSection = false;
  const map: Record<string, number> = {};
  let ignoreXRaw: string | null = null;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith(';') || line.startsWith('#')) continue;
    if (line.startsWith('[') && line.endsWith(']')) {
      inSection = line.toLowerCase() === '[backgroundroi]';
      continue;
    }
    if (!inSection) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim().toLowerCase();
    if (key === 'ignore_x') {
      ignoreXRaw = line.slice(eq + 1).trim();
      continue;
    }
    const val = Number(line.slice(eq + 1).trim());
    if (Number.isFinite(val)) {
      map[key] = val;
    }
  }

  const required = [
    'x',
    'y',
    'w',
    'h',
    'margin',
    'r_min',
    'r_max',
    'g_min',
    'g_max',
    'b_min',
    'b_max',
    'br_min',
    'br_max',
    'bg_min',
    'bg_max',
    'gr_min',
    'gr_max',
  ];
  if (!required.every((k) => k in map)) return null;

  let ignoreXRanges: [number, number][] | undefined;
  if (ignoreXRaw !== null) {
    ignoreXRanges = [];
    for (const part of (ignoreXRaw as string).split(';')) {
      const m = /^\s*(\d+)\s*-\s*(\d+)\s*$/.exec(part);
      if (m) ignoreXRanges.push([Number(m[1]), Number(m[2])]);
    }
  }

  return {
    roi: { x: map.x, y: map.y, w: map.w, h: map.h },
    margin: clamp(Math.round(map.margin), 4, 50),
    channels: {
      r: { min: map.r_min, max: map.r_max },
      g: { min: map.g_min, max: map.g_max },
      b: { min: map.b_min, max: map.b_max },
      br: { min: map.br_min, max: map.br_max },
      bg: { min: map.bg_min, max: map.bg_max },
      gr: { min: map.gr_min, max: map.gr_max },
    },
    bgGrayMean: map.bg_gray_mean ?? Math.round((map.r_min + map.r_max + map.g_min + map.g_max + map.b_min + map.b_max) / 6),
    bgPixelCount: map.bg_pixel_count ?? Math.max(1, map.w * map.h),
    sourceImageId: 'simulation.ini',
    ...(ignoreXRanges
      ? { ignoreXRanges, autoLearnedFrames: map.auto_frames ?? undefined }
      : {}),
  };
}
