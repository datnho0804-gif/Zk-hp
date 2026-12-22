import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Maximize2, Minus, Plus, Scan } from 'lucide-react';
import type {
  AnnotationBox,
  BackgroundRoiModel,
  GoodSample,
  ImageFrame,
  Rect,
  RgbnMode,
  ToolMode,
} from '../vision/types';
import {
  getBoxCorners,
  getModernLabelColor,
  moveBoxClamped,
  pointInBox,
  resizeBoxCorner,
  rotateBox,
} from '../vision/boxOperations';
import { resampleRegion, sharpenForDisplay } from '../vision/displayEnhance';

export interface CanvasViewportProps {
  frame: ImageFrame | null;
  toolMode: ToolMode;
  selectedBoxId: string | null;
  bgModel: BackgroundRoiModel | null;
  goodSamplesOnFrame: GoodSample[];
  showMaskPreview: boolean;
  maskPreviewRgba: Uint8ClampedArray | null;
  showZoomOverlay: boolean;
  displayLabels: boolean;
  hideAllBoxes: boolean;
  drawSquares: boolean;
  brightness: number; // 30..200, default 100
  gamma: number; // 0.3..2.5, default 1.0
  rgbnMode: RgbnMode;
  /** Tăng nét hiển thị (unsharp mask), 0 = tắt. Không ảnh hưởng dữ liệu nhận diện. */
  sharpenPercent?: number;
  /** true: phóng to giữ ô điểm ảnh vuông (xem từng pixel); false: nội suy mịn chất lượng cao. */
  pixelZoom?: boolean;
  zoomTrigger?: { type: 'in' | 'out' | 'fit' | 'actual'; seq: number };
  onSelectBox: (id: string | null) => void;
  onUpdateBox: (box: AnnotationBox) => void;
  onCreateRectBox: (rect: Rect, asObb: boolean) => void;
  onQuickClick: (x: number, y: number) => void;
  onAddFeaturePoint: (boxId: string, x: number, y: number) => void;
  onFinishBgRoi: (rect: Rect) => void;
  onPickGoodSample: (rect: Rect) => void;
  /** Gọi một lần khi bắt đầu kéo/đổi cỡ/xoay khung, để ghi lại trạng thái cho Ctrl+Z. */
  onBeginBoxEdit?: () => void;
  /** Công cụ xóa nhanh (G): nhấp hoặc kéo vùng để xóa khung. */
  onEraseRegion?: (rect: Rect) => void;
  onCursorMove: (pt: { x: number; y: number } | null) => void;
  onZoomChange: (zoomPercent: number) => void;
}

const MIN_ZOOM = 0.02;
const MAX_ZOOM = 32;
const HANDLE_RADIUS_PX = 7;
const ROTATE_HANDLE_OFFSET_PX = 24;

function applyImageDisplayTransform(
  src: Uint8ClampedArray,
  brightness: number,
  gamma: number,
  rgbnMode: RgbnMode,
): Uint8ClampedArray<ArrayBuffer> {
  if (brightness === 100 && Math.abs(gamma - 1) < 0.01 && rgbnMode === 'RGB') {
    return new Uint8ClampedArray(src);
  }
  const lut = new Uint8ClampedArray(256);
  const bMul = brightness / 100;
  const invGamma = 1 / Math.max(0.2, gamma);
  for (let i = 0; i < 256; i++) {
    const norm = Math.pow(i / 255, invGamma) * bMul;
    lut[i] = Math.max(0, Math.min(255, Math.round(norm * 255)));
  }

  const out = new Uint8ClampedArray(src.length);
  for (let i = 0; i < src.length; i += 4) {
    const r = lut[src[i]];
    const g = lut[src[i + 1]];
    const b = lut[src[i + 2]];
    if (rgbnMode === 'RGB') {
      out[i] = r;
      out[i + 1] = g;
      out[i + 2] = b;
    } else {
      // Pseudo-NIR approximation from luminance/red emphasis for RGBN visual inspection
      const n = Math.min(255, Math.round(0.45 * r + 0.45 * g + 0.1 * b));
      if (rgbnMode === 'NRG') {
        out[i] = n;
        out[i + 1] = r;
        out[i + 2] = g;
      } else if (rgbnMode === 'NGB') {
        out[i] = n;
        out[i + 1] = g;
        out[i + 2] = b;
      } else {
        out[i] = n;
        out[i + 1] = r;
        out[i + 2] = b;
      }
    }
    out[i + 3] = src[i + 3];
  }
  return out;
}

export const CanvasViewport: React.FC<CanvasViewportProps> = ({
  frame,
  toolMode,
  selectedBoxId,
  bgModel,
  goodSamplesOnFrame,
  showMaskPreview,
  maskPreviewRgba,
  showZoomOverlay,
  displayLabels,
  hideAllBoxes,
  drawSquares,
  brightness,
  gamma,
  rgbnMode,
  sharpenPercent = 0,
  pixelZoom = false,
  zoomTrigger,
  onSelectBox,
  onUpdateBox,
  onCreateRectBox,
  onQuickClick,
  onAddFeaturePoint,
  onFinishBgRoi,
  onPickGoodSample,
  onBeginBoxEdit,
  onEraseRegion,
  onCursorMove,
  onZoomChange,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const minimapRef = useRef<HTMLCanvasElement>(null);
  const imageOffscreenRef = useRef<HTMLCanvasElement | null>(null);
  /** Điểm ảnh hiển thị (sau độ sáng/gamma/tăng nét), dùng cho nội suy chất lượng cao. */
  const displayPixelsRef = useRef<Uint8ClampedArray | null>(null);
  /** Vùng nhìn thấy đã lấy mẫu lại đúng từng pixel màn hình (Lanczos/Catmull-Rom). */
  const refinedRef = useRef<{ key: string; canvas: HTMLCanvasElement; dx: number; dy: number } | null>(null);
  const [refineTick, setRefineTick] = useState(0);
  const maskOffscreenRef = useRef<HTMLCanvasElement | null>(null);

  const [viewportSize, setViewportSize] = useState({ w: 800, h: 500 });
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isFitMode, setIsFitMode] = useState(true);
  const [renderTick, setRenderTick] = useState(0);

  const dragStateRef = useRef<{
    kind: 'none' | 'pan' | 'draw' | 'minimap' | 'moveBox' | 'resizeBox' | 'rotateBox';
    startClientX: number;
    startClientY: number;
    startPanX: number;
    startPanY: number;
    startImgX: number;
    startImgY: number;
    moved: boolean;
    button: number;
    origBox: AnnotationBox | null;
    cornerIdx: number;
    boxCenterX: number;
    boxCenterY: number;
  }>({
    kind: 'none',
    startClientX: 0,
    startClientY: 0,
    startPanX: 0,
    startPanY: 0,
    startImgX: 0,
    startImgY: 0,
    moved: false,
    button: 0,
    origBox: null,
    cornerIdx: -1,
    boxCenterX: 0,
    boxCenterY: 0,
  });

  const [draftRect, setDraftRect] = useState<Rect | null>(null);
  const draftRectRef = useRef<Rect | null>(null);
  const spaceHeldRef = useRef(false);
  const lastRightClickRef = useRef(0);

  const clampPan = useCallback(
    (nextPanX: number, nextPanY: number, z: number, vw: number, vh: number) => {
      if (!frame) return { x: 0, y: 0 };
      const dispW = frame.width * z;
      const dispH = frame.height * z;

      let x = nextPanX;
      let y = nextPanY;

      if (dispW <= vw) {
        x = (vw - dispW) / 2;
      } else {
        x = Math.min(0, Math.max(vw - dispW, x));
      }

      if (dispH <= vh) {
        y = (vh - dispH) / 2;
      } else {
        y = Math.min(0, Math.max(vh - dispH, y));
      }

      return { x, y };
    },
    [frame],
  );

  const computeFitZoom = useCallback(
    (vw: number, vh: number) => {
      if (!frame || vw <= 0 || vh <= 0) return 1;
      const pad = 28;
      const zx = (vw - pad) / frame.width;
      const zy = (vh - pad) / frame.height;
      return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.min(zx, zy)));
    },
    [frame],
  );

  const fitToWindow = useCallback(() => {
    if (!frame) return;
    const z = computeFitZoom(viewportSize.w, viewportSize.h);
    const p = clampPan(0, 0, z, viewportSize.w, viewportSize.h);
    setZoom(z);
    setPan(p);
    setIsFitMode(true);
    onZoomChange(Math.round(z * 100));
  }, [frame, viewportSize, computeFitZoom, clampPan, onZoomChange]);

  const zoomAtPoint = useCallback(
    (nextZoomRaw: number, clientX: number, clientY: number) => {
      if (!frame || !containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;

      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoomRaw));
      const imgX = (sx - pan.x) / zoom;
      const imgY = (sy - pan.y) / zoom;

      const clamped = clampPan(
        sx - imgX * nextZoom,
        sy - imgY * nextZoom,
        nextZoom,
        viewportSize.w,
        viewportSize.h,
      );

      setZoom(nextZoom);
      setPan(clamped);
      setIsFitMode(false);
      onZoomChange(Math.round(nextZoom * 100));
    },
    [frame, pan, zoom, clampPan, viewportSize, onZoomChange],
  );

  const zoomAtCenter = useCallback(
    (nextZoomRaw: number) => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      zoomAtPoint(nextZoomRaw, rect.left + rect.width / 2, rect.top + rect.height / 2);
    },
    [zoomAtPoint],
  );

  // Observe container resize
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const nw = Math.max(100, Math.floor(entry.contentRect.width));
      const nh = Math.max(100, Math.floor(entry.contentRect.height));
      setViewportSize((prev) => (prev.w === nw && prev.h === nh ? prev : { w: nw, h: nh }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const prevSizeRef = useRef(viewportSize);
  useEffect(() => {
    if (!frame) return;
    const prev = prevSizeRef.current;
    prevSizeRef.current = viewportSize;
    if (isFitMode) {
      const z = computeFitZoom(viewportSize.w, viewportSize.h);
      const p = clampPan(0, 0, z, viewportSize.w, viewportSize.h);
      setZoom(z);
      setPan(p);
      onZoomChange(Math.round(z * 100));
    } else if (prev.w > 0 && prev.h > 0) {
      const centerImgX = (prev.w / 2 - pan.x) / zoom;
      const centerImgY = (prev.h / 2 - pan.y) / zoom;
      setPan(
        clampPan(
          viewportSize.w / 2 - centerImgX * zoom,
          viewportSize.h / 2 - centerImgY * zoom,
          zoom,
          viewportSize.w,
          viewportSize.h,
        ),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewportSize.w, viewportSize.h]);

  // Rebuild offscreen image bitmap when frame or display filters change
  const prevFrameIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!frame || !frame.rgba) {
      imageOffscreenRef.current = null;
      return;
    }
    const off = document.createElement('canvas');
    off.width = frame.width;
    off.height = frame.height;
    const ctx = off.getContext('2d');
    if (ctx) {
      const toned = applyImageDisplayTransform(frame.rgba, brightness, gamma, rgbnMode);
      const pixels =
        sharpenPercent > 0 ? sharpenForDisplay(toned, frame.width, frame.height, sharpenPercent) : toned;
      ctx.putImageData(new ImageData(pixels, frame.width, frame.height), 0, 0);
      displayPixelsRef.current = pixels;
    } else {
      displayPixelsRef.current = null;
    }
    imageOffscreenRef.current = off;
    refinedRef.current = null;
    setRenderTick((t) => t + 1);

    if (prevFrameIdRef.current !== frame.id) {
      prevFrameIdRef.current = frame.id;
      const z = computeFitZoom(viewportSize.w, viewportSize.h);
      const p = clampPan(0, 0, z, viewportSize.w, viewportSize.h);
      setZoom(z);
      setPan(p);
      setIsFitMode(true);
      onZoomChange(Math.round(z * 100));
    }
  }, [frame, brightness, gamma, rgbnMode, sharpenPercent, computeFitZoom, clampPan, viewportSize.w, viewportSize.h, onZoomChange]);

  // Rebuild offscreen mask preview canvas
  useEffect(() => {
    if (!frame || !showMaskPreview || !maskPreviewRgba) {
      maskOffscreenRef.current = null;
      setRenderTick((t) => t + 1);
      return;
    }
    const off = document.createElement('canvas');
    off.width = frame.width;
    off.height = frame.height;
    const ctx = off.getContext('2d');
    if (ctx) {
      ctx.putImageData(
        new ImageData(new Uint8ClampedArray(maskPreviewRgba), frame.width, frame.height),
        0,
        0,
      );
    }
    maskOffscreenRef.current = off;
    setRenderTick((t) => t + 1);
  }, [frame, showMaskPreview, maskPreviewRgba]);

  useEffect(() => {
    if (!zoomTrigger || !frame) return;
    if (zoomTrigger.type === 'fit') fitToWindow();
    else if (zoomTrigger.type === 'actual') zoomAtCenter(1);
    else if (zoomTrigger.type === 'in') zoomAtCenter(zoom * 1.25);
    else if (zoomTrigger.type === 'out') zoomAtCenter(zoom / 1.25);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoomTrigger?.seq]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.code === 'Space' &&
        !(e.target instanceof HTMLInputElement) &&
        !(e.target instanceof HTMLTextAreaElement)
      ) {
        spaceHeldRef.current = true;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceHeldRef.current = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const toScreen = useCallback(
    (ix: number, iy: number) => ({ x: pan.x + ix * zoom, y: pan.y + iy * zoom }),
    [pan, zoom],
  );

  const screenToImage = useCallback(
    (clientX: number, clientY: number) => {
      const el = containerRef.current;
      if (!el) return { x: 0, y: 0 };
      const rect = el.getBoundingClientRect();
      return {
        x: (clientX - rect.left - pan.x) / zoom,
        y: (clientY - rect.top - pan.y) / zoom,
      };
    },
    [pan, zoom],
  );

  // Compute screen coordinates for selected box's 4 corners & top-mid rotate handle
  const getRotateHandleScreen = useCallback(
    (box: AnnotationBox) => {
      const corners = getBoxCorners(box);
      const topMidX = (corners[0][0] + corners[1][0]) * 0.5;
      const topMidY = (corners[0][1] + corners[1][1]) * 0.5;
      const edgeDx = corners[1][0] - corners[0][0];
      const edgeDy = corners[1][1] - corners[0][1];
      const len = Math.max(1e-6, Math.hypot(edgeDx, edgeDy));
      // Outward normal pointing "up" from top edge
      const nx = edgeDy / len;
      const ny = -edgeDx / len;
      const base = toScreen(topMidX, topMidY);
      return {
        baseX: base.x,
        baseY: base.y,
        x: base.x + nx * ROTATE_HANDLE_OFFSET_PX,
        y: base.y + ny * ROTATE_HANDLE_OFFSET_PX,
      };
    },
    [toScreen],
  );

  /** Phần ảnh gốc đang nằm trong khung nhìn (theo pixel nguyên, có lề 1 px). */
  const visibleSourceRect = useCallback(() => {
    if (!frame) return null;
    const x0 = Math.max(0, Math.floor(-pan.x / zoom) - 1);
    const y0 = Math.max(0, Math.floor(-pan.y / zoom) - 1);
    const x1 = Math.min(frame.width, Math.ceil((viewportSize.w - pan.x) / zoom) + 1);
    const y1 = Math.min(frame.height, Math.ceil((viewportSize.h - pan.y) / zoom) + 1);
    if (x1 <= x0 || y1 <= y0) return null;
    return { sx: x0, sy: y0, sw: x1 - x0, sh: y1 - y0 };
  }, [frame, pan, zoom, viewportSize]);

  const makeRefineKey = useCallback(() => {
    if (!frame) return null;
    const dpr = window.devicePixelRatio || 1;
    return `${frame.id}|${renderTick}|${zoom}|${pan.x}|${pan.y}|${viewportSize.w}|${viewportSize.h}|${dpr}|${pixelZoom}`;
  }, [frame, renderTick, zoom, pan, viewportSize, pixelZoom]);

  // Sau khi ngừng kéo/zoom ~90 ms: lấy mẫu lại vùng nhìn thấy bằng Lanczos3 (thu nhỏ, phóng ≤2×)
  // hoặc Catmull-Rom (phóng >2×), đúng từng pixel vật lý của màn hình (tính cả tỉ lệ Windows).
  useEffect(() => {
    const pixels = displayPixelsRef.current;
    if (!frame || !pixels) return;
    const key = makeRefineKey();
    if (!key || refinedRef.current?.key === key) return;
    const dpr = window.devicePixelRatio || 1;
    const screenScale = zoom * dpr;
    // Chế độ "Điểm ảnh" khi phóng to: giữ ô vuông nguyên bản, không cần lấy mẫu lại.
    if (pixelZoom && screenScale >= 1) return;
    // Đúng 1:1 với pixel màn hình: trình duyệt đã vẽ chính xác.
    if (Math.abs(screenScale - 1) < 1e-3) return;

    const timer = window.setTimeout(() => {
      const left = Math.max(0, pan.x);
      const top = Math.max(0, pan.y);
      const right = Math.min(viewportSize.w, pan.x + frame.width * zoom);
      const bottom = Math.min(viewportSize.h, pan.y + frame.height * zoom);
      if (right <= left || bottom <= top) return;
      const dx0 = Math.floor(left * dpr);
      const dy0 = Math.floor(top * dpr);
      const dx1 = Math.ceil(right * dpr);
      const dy1 = Math.ceil(bottom * dpr);
      const dw = dx1 - dx0;
      const dh = dy1 - dy0;
      if (dw <= 0 || dh <= 0 || dw * dh > 12_000_000) return;
      const sx = (dx0 / dpr - pan.x) / zoom;
      const sy = (dy0 / dpr - pan.y) / zoom;
      const sw = dw / dpr / zoom;
      const sh = dh / dpr / zoom;
      const data = resampleRegion(pixels, frame.width, frame.height, sx, sy, sw, sh, dw, dh);
      const c = document.createElement('canvas');
      c.width = dw;
      c.height = dh;
      const cctx = c.getContext('2d');
      if (!cctx) return;
      cctx.putImageData(new ImageData(data, dw, dh), 0, 0);
      refinedRef.current = { key, canvas: c, dx: dx0, dy: dy0 };
      setRefineTick((t) => t + 1);
    }, 90);
    return () => window.clearTimeout(timer);
  }, [frame, zoom, pan, viewportSize, pixelZoom, renderTick, makeRefineKey]);

  // Main Canvas Render
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(viewportSize.w * dpr);
    canvas.height = Math.round(viewportSize.h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, viewportSize.w, viewportSize.h);

    if (!frame || !imageOffscreenRef.current) return;

    ctx.save();
    const refined = refinedRef.current;
    const refineKey = makeRefineKey();
    if (refined && refineKey && refined.key === refineKey) {
      // Ảnh đã lấy mẫu lại đúng lưới pixel màn hình: vẽ 1:1, không co giãn thêm.
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(refined.canvas, refined.dx, refined.dy);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    } else {
      // Bản xem nhanh khi đang kéo/zoom: chỉ vẽ phần nhìn thấy, nội suy "high" của trình duyệt.
      const vis = visibleSourceRect();
      if (vis) {
        const screenScale = zoom * dpr;
        ctx.imageSmoothingEnabled = !(pixelZoom && screenScale >= 1);
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(
          imageOffscreenRef.current,
          vis.sx,
          vis.sy,
          vis.sw,
          vis.sh,
          pan.x + vis.sx * zoom,
          pan.y + vis.sy * zoom,
          vis.sw * zoom,
          vis.sh * zoom,
        );
      }
    }

    if (showMaskPreview && maskOffscreenRef.current) {
      ctx.drawImage(
        maskOffscreenRef.current,
        pan.x,
        pan.y,
        frame.width * zoom,
        frame.height * zoom,
      );
    }

    const sx = (ix: number) => pan.x + ix * zoom;
    const sy = (iy: number) => pan.y + iy * zoom;

    // Yellow Khung Nền overlay
    if (bgModel && (showMaskPreview || toolMode === 'drawBgRoi' || bgModel.sourceImageId === frame.id)) {
      const r = bgModel.roi;
      const rx = sx(r.x);
      const ry = sy(r.y);
      const rw = r.w * zoom;
      const rh = r.h * zoom;
      ctx.save();
      ctx.fillStyle = 'rgba(250, 204, 21, 0.14)';
      ctx.strokeStyle = '#FACC15';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.setLineDash([]);
      ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
      const tag = `Khung Nền (${r.w}×${r.h})`;
      const tw = ctx.measureText(tag).width + 10;
      const ty = Math.max(4, ry - 20);
      ctx.fillStyle = '#CA8A04';
      ctx.fillRect(rx, ty, tw, 18);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(tag, rx + 5, ty + 13);
      ctx.restore();
    }

    // Green dashed numbered Good Samples overlay
    for (const gs of goodSamplesOnFrame) {
      const rx = sx(gs.rect.x);
      const ry = sy(gs.rect.y);
      const rw = gs.rect.w * zoom;
      const rh = gs.rect.h * zoom;
      ctx.save();
      ctx.strokeStyle = '#10B981';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 3]);
      ctx.fillStyle = 'rgba(16, 185, 129, 0.12)';
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.setLineDash([]);
      ctx.font = '600 11px "JetBrains Mono", monospace';
      const tag = `#${gs.index}`;
      const tw = ctx.measureText(tag).width + 8;
      const ty = Math.max(4, ry - 17);
      ctx.fillStyle = '#059669';
      ctx.fillRect(rx, ty, tw, 16);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(tag, rx + 4, ty + 12);
      ctx.restore();
    }

    // Annotation boxes (Rect or OBB)
    if (!hideAllBoxes) {
      for (const box of frame.boxes) {
        if (box.visible === false) continue;
        const isSelected = box.id === selectedBoxId;
        const color = getModernLabelColor(box.label);
        const corners = getBoxCorners(box);

        ctx.save();
        ctx.strokeStyle = isSelected ? '#38BDF8' : color;
        ctx.lineWidth = isSelected ? 2.5 : 1.75;
        if (box.difficult) {
          ctx.setLineDash([5, 3]);
        }
        ctx.fillStyle = isSelected ? 'rgba(56, 189, 248, 0.16)' : `${color}1C`;

        ctx.beginPath();
        corners.forEach(([px, py], i) => {
          const cx = sx(px);
          const cy = sy(py);
          if (i === 0) ctx.moveTo(cx, cy);
          else ctx.lineTo(cx, cy);
        });
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);

        // Feature XY points inside box
        if (box.featurePoints && box.featurePoints.length > 0) {
          box.featurePoints.forEach(([fx, fy], ptIdx) => {
            const px = sx(fx);
            const py = sy(fy);
            ctx.beginPath();
            ctx.arc(px, py, 4.5, 0, Math.PI * 2);
            ctx.fillStyle = '#EF4444';
            ctx.fill();
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = '#FFFFFF';
            ctx.stroke();
            ctx.font = '600 10px "JetBrains Mono", monospace';
            ctx.fillStyle = '#FFFFFF';
            ctx.fillText(`P${ptIdx + 1}`, px + 6, py + 3);
          });
        }

        // Smart Label Tag (placed below selected box to keep top OBB rotate handle 100% unobstructed)
        if (displayLabels) {
          const lx = sx(box.rect.x);
          const ly = sy(box.rect.y);
          const parts = [box.label];
          if (box.score !== undefined) parts.push(`${box.score.toFixed(1)}σ`);
          if (box.difficult) parts.push('khó');
          const labelText = parts.join(' · ');
          ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
          const tw = ctx.measureText(labelText).width + 10;
          const placeBelow = isSelected || ly < 22;
          const ty = placeBelow
            ? Math.min(viewportSize.h - 20, sy(box.rect.y + box.rect.h) + 5)
            : ly - 19;
          ctx.fillStyle = isSelected ? '#0284C7' : color;
          ctx.fillRect(lx, ty, tw, 17);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillText(labelText, lx + 5, ty + 12.5);
        }

        // Selection Handles: 4 corners + OBB Rotate Handle
        if (isSelected && toolMode === 'select') {
          corners.forEach(([px, py]) => {
            const hx = sx(px);
            const hy = sy(py);
            ctx.fillStyle = '#FFFFFF';
            ctx.strokeStyle = '#0284C7';
            ctx.lineWidth = 1.75;
            ctx.fillRect(hx - 4, hy - 4, 8, 8);
            ctx.strokeRect(hx - 4, hy - 4, 8, 8);
          });

          const rh = getRotateHandleScreen(box);
          ctx.beginPath();
          ctx.moveTo(rh.baseX, rh.baseY);
          ctx.lineTo(rh.x, rh.y);
          ctx.strokeStyle = '#38BDF8';
          ctx.lineWidth = 1.5;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(rh.x, rh.y, 5.5, 0, Math.PI * 2);
          ctx.fillStyle = '#0284C7';
          ctx.fill();
          ctx.lineWidth = 1.75;
          ctx.strokeStyle = '#FFFFFF';
          ctx.stroke();
        }

        ctx.restore();
      }
    }

    // Active drag draft rectangle
    if (draftRect) {
      const rx = sx(draftRect.x);
      const ry = sy(draftRect.y);
      const rw = draftRect.w * zoom;
      const rh = draftRect.h * zoom;
      ctx.save();
      const draftColor =
        toolMode === 'erase'
          ? '#EF4444'
          : toolMode === 'drawBgRoi'
          ? '#FACC15'
          : toolMode === 'pickGoodSample'
            ? '#10B981'
            : '#38BDF8';
      ctx.strokeStyle = draftColor;
      ctx.fillStyle = `${draftColor}28`;
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.restore();
    }

    ctx.restore();
  }, [
    frame,
    viewportSize,
    zoom,
    pan,
    selectedBoxId,
    bgModel,
    goodSamplesOnFrame,
    showMaskPreview,
    maskPreviewRgba,
    draftRect,
    toolMode,
    displayLabels,
    hideAllBoxes,
    renderTick,
    refineTick,
    pixelZoom,
    getRotateHandleScreen,
  ]);

  const isZoomedBeyondViewport = Boolean(
    frame && (frame.width * zoom > viewportSize.w + 2 || frame.height * zoom > viewportSize.h + 2),
  );

  // Minimap
  useEffect(() => {
    if (!showZoomOverlay || !isZoomedBeyondViewport || !frame || !imageOffscreenRef.current) return;
    const mm = minimapRef.current;
    if (!mm) return;
    const mw = 180;
    const mh = Math.max(42, Math.round((frame.height / frame.width) * mw));
    mm.width = mw;
    mm.height = mh;
    const ctx = mm.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, mw, mh);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(imageOffscreenRef.current, 0, 0, mw, mh);

    const scaleX = mw / frame.width;
    const scaleY = mh / frame.height;
    const vx = (-pan.x / zoom) * scaleX;
    const vy = (-pan.y / zoom) * scaleY;
    const vw = (viewportSize.w / zoom) * scaleX;
    const vh = (viewportSize.h / zoom) * scaleY;

    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2;
    ctx.strokeRect(
      Math.max(1, vx),
      Math.max(1, vy),
      Math.min(mw - 2, vw),
      Math.min(mh - 2, vh),
    );
    ctx.strokeStyle = '#0072CE';
    ctx.lineWidth = 1;
    ctx.strokeRect(
      Math.max(1, vx),
      Math.max(1, vy),
      Math.min(mw - 2, vw),
      Math.min(mh - 2, vh),
    );
  }, [showZoomOverlay, isZoomedBeyondViewport, frame, pan, zoom, viewportSize, renderTick]);

  const handleWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      if (!frame) return;
      e.preventDefault();
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        const delta = e.shiftKey && e.deltaX === 0 ? e.deltaY : e.deltaX;
        setPan((prev) => clampPan(prev.x - delta, prev.y, zoom, viewportSize.w, viewportSize.h));
        return;
      }
      if (e.ctrlKey) {
        setPan((prev) => clampPan(prev.x, prev.y - e.deltaY, zoom, viewportSize.w, viewportSize.h));
        return;
      }
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      zoomAtPoint(zoom * factor, e.clientX, e.clientY);
    },
    [frame, zoom, viewportSize, clampPan, zoomAtPoint],
  );

  const findBoxAtPoint = useCallback(
    (ix: number, iy: number): AnnotationBox | null => {
      if (!frame || hideAllBoxes) return null;
      for (let i = frame.boxes.length - 1; i >= 0; i--) {
        const b = frame.boxes[i];
        if (pointInBox(ix, iy, b)) return b;
      }
      return null;
    },
    [frame, hideAllBoxes],
  );

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!frame) return;

    if (e.button === 2 || e.button === 1 || (e.button === 0 && spaceHeldRef.current)) {
      e.preventDefault();
      if (e.button === 2) {
        const now = Date.now();
        if (now - lastRightClickRef.current < 320) {
          fitToWindow();
          lastRightClickRef.current = 0;
          return;
        }
        lastRightClickRef.current = now;
      }
      dragStateRef.current = {
        kind: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPanX: pan.x,
        startPanY: pan.y,
        startImgX: 0,
        startImgY: 0,
        moved: false,
        button: e.button,
        origBox: null,
        cornerIdx: -1,
        boxCenterX: 0,
        boxCenterY: 0,
      };
      return;
    }

    if (e.button !== 0) return;

    const pt = screenToImage(e.clientX, e.clientY);
    const clampedX = Math.max(0, Math.min(frame.width, pt.x));
    const clampedY = Math.max(0, Math.min(frame.height, pt.y));

    if (toolMode === 'quickClick') {
      onQuickClick(clampedX, clampedY);
      return;
    }

    if (toolMode === 'markXY') {
      const hit = findBoxAtPoint(pt.x, pt.y);
      if (hit) {
        onSelectBox(hit.id);
        onAddFeaturePoint(hit.id, clampedX, clampedY);
      }
      return;
    }

    if (toolMode === 'select') {
      const el = containerRef.current;
      const selBox = frame.boxes.find((b) => b.id === selectedBoxId && b.visible !== false) ?? null;

      if (selBox && el && !hideAllBoxes) {
        const rect = el.getBoundingClientRect();
        const mouseSx = e.clientX - rect.left;
        const mouseSy = e.clientY - rect.top;

        // 1. Check rotate handle hit
        const rh = getRotateHandleScreen(selBox);
        if (Math.hypot(mouseSx - rh.x, mouseSy - rh.y) <= HANDLE_RADIUS_PX + 3) {
          const corners = getBoxCorners(selBox);
          const bcx = (corners[0][0] + corners[1][0] + corners[2][0] + corners[3][0]) * 0.25;
          const bcy = (corners[0][1] + corners[1][1] + corners[2][1] + corners[3][1]) * 0.25;
          dragStateRef.current = {
            kind: 'rotateBox',
            startClientX: e.clientX,
            startClientY: e.clientY,
            startPanX: pan.x,
            startPanY: pan.y,
            startImgX: pt.x,
            startImgY: pt.y,
            moved: false,
            button: 0,
            origBox: selBox,
            cornerIdx: -1,
            boxCenterX: bcx,
            boxCenterY: bcy,
          };
          return;
        }

        // 2. Check 4 corner resize handles
        const corners = getBoxCorners(selBox);
        for (let ci = 0; ci < 4; ci++) {
          const sc = toScreen(corners[ci][0], corners[ci][1]);
          if (Math.hypot(mouseSx - sc.x, mouseSy - sc.y) <= HANDLE_RADIUS_PX + 2) {
            dragStateRef.current = {
              kind: 'resizeBox',
              startClientX: e.clientX,
              startClientY: e.clientY,
              startPanX: pan.x,
              startPanY: pan.y,
              startImgX: pt.x,
              startImgY: pt.y,
              moved: false,
              button: 0,
              origBox: selBox,
              cornerIdx: ci,
              boxCenterX: 0,
              boxCenterY: 0,
            };
            return;
          }
        }
      }

      // 3. Check box body hit (select + drag to move)
      const hit = findBoxAtPoint(pt.x, pt.y);
      if (hit) {
        onSelectBox(hit.id);
        dragStateRef.current = {
          kind: 'moveBox',
          startClientX: e.clientX,
          startClientY: e.clientY,
          startPanX: pan.x,
          startPanY: pan.y,
          startImgX: pt.x,
          startImgY: pt.y,
          moved: false,
          button: 0,
          origBox: hit,
          cornerIdx: -1,
          boxCenterX: 0,
          boxCenterY: 0,
        };
        return;
      }

      // 4. Empty space: pan or click to deselect
      dragStateRef.current = {
        kind: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPanX: pan.x,
        startPanY: pan.y,
        startImgX: pt.x,
        startImgY: pt.y,
        moved: false,
        button: 0,
        origBox: null,
        cornerIdx: -1,
        boxCenterX: 0,
        boxCenterY: 0,
      };
      return;
    }

    // Draw modes: drawRect, drawObb, drawBgRoi, pickGoodSample
    dragStateRef.current = {
      kind: 'draw',
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPanX: pan.x,
      startPanY: pan.y,
      startImgX: clampedX,
      startImgY: clampedY,
      moved: false,
      button: 0,
      origBox: null,
      cornerIdx: -1,
      boxCenterX: 0,
      boxCenterY: 0,
    };
    const initialDraft = { x: clampedX, y: clampedY, w: 0, h: 0 };
    draftRectRef.current = initialDraft;
    setDraftRect(initialDraft);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!frame) return;
    const pt = screenToImage(e.clientX, e.clientY);
    if (pt.x >= 0 && pt.x <= frame.width && pt.y >= 0 && pt.y <= frame.height) {
      onCursorMove({ x: Math.round(pt.x), y: Math.round(pt.y) });
    } else {
      onCursorMove(null);
    }

    const drag = dragStateRef.current;
    if (drag.kind === 'none') return;

    const dxScreen = e.clientX - drag.startClientX;
    const dyScreen = e.clientY - drag.startClientY;
    if (!drag.moved && (Math.abs(dxScreen) > 2 || Math.abs(dyScreen) > 2)) {
      drag.moved = true;
      if (drag.kind === 'moveBox' || drag.kind === 'resizeBox' || drag.kind === 'rotateBox') {
        onBeginBoxEdit?.();
      }
    }

    if (drag.kind === 'pan') {
      setPan(
        clampPan(
          drag.startPanX + dxScreen,
          drag.startPanY + dyScreen,
          zoom,
          viewportSize.w,
          viewportSize.h,
        ),
      );
    } else if (drag.kind === 'moveBox' && drag.origBox && drag.moved) {
      const dxImg = pt.x - drag.startImgX;
      const dyImg = pt.y - drag.startImgY;
      onUpdateBox(moveBoxClamped(drag.origBox, dxImg, dyImg, frame.width, frame.height));
    } else if (drag.kind === 'resizeBox' && drag.origBox && drag.cornerIdx >= 0 && drag.moved) {
      onUpdateBox(
        resizeBoxCorner(drag.origBox, drag.cornerIdx, pt.x, pt.y, frame.width, frame.height),
      );
    } else if (drag.kind === 'rotateBox' && drag.origBox && drag.moved) {
      const angleRad = Math.atan2(pt.y - drag.boxCenterY, pt.x - drag.boxCenterX) + Math.PI / 2;
      const angleDeg = (angleRad * 180) / Math.PI;
      onUpdateBox(rotateBox(drag.origBox, angleDeg));
    } else if (drag.kind === 'draw') {
      let cx = Math.max(0, Math.min(frame.width, pt.x));
      let cy = Math.max(0, Math.min(frame.height, pt.y));
      if (drawSquares && (toolMode === 'drawRect' || toolMode === 'drawObb')) {
        const dx = cx - drag.startImgX;
        const dy = cy - drag.startImgY;
        const side = Math.max(Math.abs(dx), Math.abs(dy));
        cx = Math.max(0, Math.min(frame.width, drag.startImgX + Math.sign(dx || 1) * side));
        cy = Math.max(0, Math.min(frame.height, drag.startImgY + Math.sign(dy || 1) * side));
      }
      const nextDraft = {
        x: Math.min(drag.startImgX, cx),
        y: Math.min(drag.startImgY, cy),
        w: Math.abs(cx - drag.startImgX),
        h: Math.abs(cy - drag.startImgY),
      };
      draftRectRef.current = nextDraft;
      setDraftRect(nextDraft);
    }
  };

  const handleMouseUp = () => {
    const prevKind = dragStateRef.current.kind;
    const prevButton = dragStateRef.current.button;
    const prevMoved = dragStateRef.current.moved;
    const currentDraft = draftRectRef.current;

    dragStateRef.current.kind = 'none';
    dragStateRef.current.origBox = null;
    draftRectRef.current = null;
    setDraftRect(null);

    if (prevKind === 'pan' && prevButton === 0 && !prevMoved) {
      onSelectBox(null);
      return;
    }

    if (prevKind === 'draw' && currentDraft) {
      const finalized = {
        x: Math.round(currentDraft.x),
        y: Math.round(currentDraft.y),
        w: Math.round(currentDraft.w),
        h: Math.round(currentDraft.h),
      };

      if (toolMode === 'erase') {
        onEraseRegion?.(finalized);
      } else if (toolMode === 'drawBgRoi') {
        onFinishBgRoi(finalized);
      } else if (toolMode === 'pickGoodSample') {
        onPickGoodSample(finalized);
      } else if (toolMode === 'drawRect' || toolMode === 'drawObb') {
        if (finalized.w >= 6 && finalized.h >= 6) {
          onCreateRectBox(finalized, toolMode === 'drawObb');
        }
      }
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!frame || toolMode !== 'select') return;
    const pt = screenToImage(e.clientX, e.clientY);
    if (!findBoxAtPoint(pt.x, pt.y)) {
      fitToWindow();
    }
  };

  const handleMinimapPointer = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!frame || !minimapRef.current) return;
    const rect = minimapRef.current.getBoundingClientRect();
    const rx = (e.clientX - rect.left) / rect.width;
    const ry = (e.clientY - rect.top) / rect.height;
    const rawPanX = viewportSize.w / 2 - rx * frame.width * zoom;
    const rawPanY = viewportSize.h / 2 - ry * frame.height * zoom;
    setPan(clampPan(rawPanX, rawPanY, zoom, viewportSize.w, viewportSize.h));
    setIsFitMode(false);
  };

  const cursorClass =
    toolMode === 'select'
      ? 'cursor-default'
      : toolMode === 'quickClick' || toolMode === 'markXY'
        ? 'cursor-pointer'
        : 'cursor-crosshair';

  const activeInstruction =
    toolMode === 'drawBgRoi'
      ? 'Kéo khung trên băng tải trống (gồm chấm lỗ, tránh dải tối mép phải)'
      : toolMode === 'pickGoodSample'
        ? 'Nhấp hoặc kéo khung vào từng hạt Tốt để học (#1..#N, không xuất nhãn)'
        : toolMode === 'markXY'
          ? 'Nhấp vào bên trong một khung nhãn để chấm điểm đặc trưng XY (P1..P5)'
          : toolMode === 'erase'
            ? 'Xóa nhanh (G): nhấp vào khung để xóa, hoặc kéo vùng để xóa mọi khung chạm vào · Esc để thoát'
            : null;

  return (
    <div
      ref={containerRef}
      data-testid="x600-canvas-container"
      data-zoom={Math.round(zoom * 100)}
      data-render-quality={refinedRef.current && refinedRef.current.key === makeRefineKey() ? 'refined' : 'preview'}
      data-tool={toolMode}
      className={`relative flex-1 overflow-hidden bg-[#11161f] dark:bg-[#080c14] select-none ${cursorClass}`}
      onWheel={handleWheel}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={() => {
        onCursorMove(null);
        if (dragStateRef.current.kind === 'pan') {
          dragStateRef.current.kind = 'none';
        }
      }}
      onDoubleClick={handleDoubleClick}
      onContextMenu={(e) => e.preventDefault()}
    >
      <canvas
        ref={canvasRef}
        data-testid="x600-main-canvas"
        className="block w-full h-full"
      />

      {/* Unified non-overlapping Top Overlay Bar */}
      {(showMaskPreview || activeInstruction) && (
        <div className="pointer-events-none absolute top-3 inset-x-3 flex flex-wrap items-center justify-between gap-2">
          {showMaskPreview && (
            <div className="flex items-center gap-3 px-3 py-1.5 rounded-lg bg-slate-900/92 text-slate-100 text-xs border border-white/15 backdrop-blur-xs">
              <span className="flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-xs bg-pink-500 inline-block" />
                Mẫu phân tích
              </span>
              <span className="flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-xs bg-orange-500 inline-block" />
                Bị loại (mép / nhỏ)
              </span>
              <span className="flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-xs border border-yellow-400 bg-yellow-400/30 inline-block" />
                Khung Nền
              </span>
            </div>
          )}

          {activeInstruction && (
            <div className="px-3 py-1.5 rounded-lg bg-slate-900/92 text-slate-100 text-xs font-medium border border-sky-400/40 shadow-md backdrop-blur-xs">
              {activeInstruction}
            </div>
          )}
        </div>
      )}

      {/* Floating Zoom Pill */}
      {showZoomOverlay && frame && (
        <div
          className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1 px-2 py-1 rounded-xl bg-slate-900/90 text-slate-100 border border-white/15 shadow-lg backdrop-blur-xs"
          onMouseDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            aria-label="Thu nhỏ ảnh"
            onClick={() => zoomAtCenter(zoom / 1.25)}
            className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-white/10 transition-colors"
          >
            <Minus className="w-3.5 h-3.5" strokeWidth={1.75} />
          </button>
          <span className="px-2 text-xs font-mono font-medium tabular-nums min-w-[48px] text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            aria-label="Phóng to ảnh"
            onClick={() => zoomAtCenter(zoom * 1.25)}
            className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-white/10 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
          </button>
          <div className="w-px h-4 bg-white/15 mx-0.5" />
          <button
            type="button"
            onClick={fitToWindow}
            className="px-2 h-7 flex items-center gap-1 text-xs font-medium rounded-lg hover:bg-white/10 transition-colors whitespace-nowrap"
          >
            <Maximize2 className="w-3.5 h-3.5" strokeWidth={1.75} />
            Vừa khung
          </button>
          <button
            type="button"
            onClick={() => zoomAtCenter(1)}
            className="px-2 h-7 flex items-center gap-1 text-xs font-mono font-medium rounded-lg hover:bg-white/10 transition-colors whitespace-nowrap"
          >
            <Scan className="w-3.5 h-3.5" strokeWidth={1.75} />
            1:1
          </button>
        </div>
      )}

      {/* Corner Minimap */}
      {showZoomOverlay && isZoomedBeyondViewport && frame && (
        <div
          className="absolute bottom-3 right-3 p-1 rounded-lg bg-slate-900/92 border border-white/20 shadow-lg"
          onMouseDown={(e) => {
            e.stopPropagation();
            dragStateRef.current.kind = 'minimap';
            handleMinimapPointer(e as unknown as React.MouseEvent<HTMLCanvasElement>);
          }}
        >
          <canvas
            ref={minimapRef}
            data-testid="x600-minimap"
            className="block rounded cursor-pointer"
            onMouseMove={(e) => {
              if (e.buttons === 1) handleMinimapPointer(e);
            }}
          />
        </div>
      )}
    </div>
  );
};
