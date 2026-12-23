export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Point2D = [number, number];
export type ObbPolygon = [Point2D, Point2D, Point2D, Point2D];

export type ExportFormat = 'PascalVOC' | 'YOLO' | 'YOLO-OBB' | 'CreateML';

export type RgbnMode = 'RGB' | 'NRG' | 'NGB' | 'NRB';

export type ToolMode =
  | 'select'
  | 'drawRect'
  | 'drawObb'
  | 'quickClick'
  | 'markXY'
  | 'drawBgRoi'
  | 'pickGoodSample'
  | 'erase';

export interface ChannelRange {
  min: number;
  max: number;
}

export interface BackgroundRoiModel {
  roi: Rect;
  margin: number;
  channels: {
    r: ChannelRange;
    g: ChannelRange;
    b: ChannelRange;
    br: ChannelRange;
    bg: ChannelRange;
    gr: ChannelRange;
  };
  bgGrayMean: number;
  bgPixelCount: number;
  sourceImageId: string;
  /**
   * Các dải cột [x0, x1] thành băng tải / viền máy tìm thấy lúc học (chỉ để ghi nhận).
   * Có trường này nghĩa là nền được học tự động: khi tách hạt, thành băng tải được tìm lại
   * trên từng ảnh và coi là nền, và không bỏ vật nào vì chạm mép.
   */
  ignoreXRanges?: [number, number][];
  /** Số ảnh đã dùng khi học nền tự động. */
  autoLearnedFrames?: number;
}

export interface FeatureVector {
  area: number;
  aspectRatio: number;
  solidity: number;
  absorption: number;
  darkSpotMax: number;
  colorShift: number;
  intensityStd: number;
  /** Màu trung bình (R, G, B) phần lõi hạt; dùng để so màu với bộ mẫu Tốt. */
  meanColor?: [number, number, number];
}

export interface GoodSample {
  id: string;
  index: number;
  imageId: string;
  rect: Rect;
  centroid: { x: number; y: number };
  features: FeatureVector;
  thumbnailDataUrl?: string;
}

export interface AnnotationBox {
  id: string;
  label: string;
  rect: Rect;
  obb?: ObbPolygon;
  angleDeg?: number;
  score?: number;
  reasons?: string[];
  source: 'manual' | 'anomaly' | 'quick' | 'ai' | 'simulation' | 'svm' | 'auto' | 'split';
  verified?: boolean;
  difficult?: boolean;
  /** PascalVOC <truncated>: hạt bị cắt ở mép ảnh (giữ nguyên khi đọc rồi ghi lại). */
  truncated?: boolean;
  visible?: boolean;
  featurePoints?: Point2D[];
}

export interface GroundTruthItem {
  kind: 'good' | 'touching' | 'black_spot' | 'broken' | 'stone' | 'discolored' | 'edge_good';
  label: string;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  angleRad: number;
}

export interface ImageFrame {
  id: string;
  name: string;
  width: number;
  height: number;
  isSynthetic: boolean;
  description?: string;
  groundTruth?: GroundTruthItem[];
  boxes: AnnotationBox[];
  verified: boolean;
  dirty: boolean;
  /** Ảnh này đã có tệp nhãn trên ổ đĩa (để tự lưu ghi đè cả khi đã xóa hết khung). */
  hasLabelFile?: boolean;
  /** Bản .exe: đường dẫn ảnh và tệp nhãn trên ổ đĩa (mở bằng hộp "Mở thư mục đĩa"). */
  diskPath?: string;
  annotationPath?: string | null;
  rgba?: Uint8ClampedArray;
  dataUrl?: string;
}

export interface SegmentedObject {
  id: number;
  rect: Rect;
  obb: ObbPolygon;
  angleDeg: number;
  centroid: { x: number; y: number };
  area: number;
  touchesEdge: boolean;
  features: FeatureVector;
  rejectedReason?: 'edge' | 'small' | 'large';
  pixelIndices: number[];
}

export interface ColorModel {
  mean: [number, number, number];
  /** Ma trận hiệp phương sai nghịch đảo 3×3, xếp theo hàng. */
  invCov: number[];
}

export interface AnomalyModelStats {
  count: number;
  /** Mô hình màu của mẫu Tốt (khoảng cách Mahalanobis trên R, G, B); có khi đủ ≥ 5 mẫu có màu. */
  color?: ColorModel | null;
  means: FeatureVector;
  stds: FeatureVector;
  autoThreshold: number;
  looScores: number[];
}

export interface DetectionResult {
  newBoxes: AnnotationBox[];
  totalCandidates: number;
  rejectedEdgeCount: number;
  skippedGoodOverlap: number;
  skippedExistingOverlap: number;
  thresholdUsed: number;
  foregroundBeltPercent: number;
}

export interface AiReviewItem {
  boxId: string;
  currentLabel: string;
  suggestedLabel: string;
  confidence: number;
  reason: string;
  selected: boolean;
}

/** Giới hạn kích thước vật thể, cùng nghĩa với màn hình "Limit Roi Size" của nhà sản xuất X600. */
export interface RoiLimits {
  minArea: number;
  maxArea: number;
  /** Bề rộng nhỏ nhất của vật chạm mép trái/phải ảnh. */
  minWidth: number;
  /** Bề cao nhỏ nhất của vật chạm mép trên/dưới ảnh. */
  minHeight: number;
  maxWidth: number;
  maxHeight: number;
  /** true: vật vượt Rộng/Cao tối đa vẫn giữ một khung. false: cắt khung theo hai giới hạn đó. */
  keepLong: boolean;
}

/** Thông số mặc định của nhà sản xuất. Riêng keepLong là lựa chọn của phần mềm này. */
export const MANUFACTURER_LIMITS: RoiLimits = {
  minArea: 250,
  maxArea: 100000,
  minWidth: 10,
  minHeight: 10,
  maxWidth: 1024,
  maxHeight: 160,
  keepLong: true,
};

export interface SimulationParams extends RoiLimits {
  useBgRoi: boolean;
  bgThreshold: number;
  morphMode: 'none' | 'open' | 'close' | 'dilate' | 'erode';
  morphRadius: number;
  // Color rules
  grayEnabled: boolean;
  graySelectDark: boolean;
  grayThreshold: number;
  grayMinSpot: number;
  discolorEnabled: boolean;
  discolorMode: 'RG' | 'RB' | 'GB';
  discolorThreshold: number;
  discolorMinSpot: number;
  hsvEnabled: boolean;
  hsvHLow: number;
  hsvHHigh: number;
  hsvSLow: number;
  hsvSHigh: number;
  hsvVLow: number;
  hsvVHigh: number;
  hsvMinSpot: number;
  // Shape rules
  areaRuleEnabled: boolean;
  areaSelectBig: boolean;
  areaThreshold: number;
  aspectRuleEnabled: boolean;
  aspectSelectRound: boolean;
  aspectThreshold: number;
}

export const DEFAULT_SIMULATION_PARAMS: SimulationParams = {
  useBgRoi: true,
  bgThreshold: 35,
  morphMode: 'none',
  morphRadius: 1,
  ...MANUFACTURER_LIMITS,
  grayEnabled: true,
  graySelectDark: true,
  grayThreshold: 95,
  grayMinSpot: 25,
  discolorEnabled: false,
  discolorMode: 'RG',
  discolorThreshold: 45,
  discolorMinSpot: 40,
  hsvEnabled: false,
  hsvHLow: 0,
  hsvHHigh: 35,
  hsvSLow: 60,
  hsvSHigh: 255,
  hsvVLow: 30,
  hsvVHigh: 255,
  hsvMinSpot: 30,
  areaRuleEnabled: false,
  areaSelectBig: false,
  areaThreshold: 750,
  aspectRuleEnabled: false,
  aspectSelectRound: true,
  aspectThreshold: 1.35,
};
