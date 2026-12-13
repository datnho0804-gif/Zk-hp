export interface AuditFinding {
  id: string;
  severity: 'P0' | 'P1' | 'P2';
  category: string;
  location: string;
  title: string;
  brokenFeature: string;
  codeExcerpt: string;
  rootCause: string;
  csharpFix: string;
  fixedInWebDemo: boolean;
}

export interface AlgorithmCritiqueRow {
  param: string;
  value: string;
  location: string;
  riskOnRealX600: string;
  calibrationRecommendation: string;
}

export const AUDIT_FINDINGS: AuditFinding[] = [
  {
    id: 'P0-1',
    severity: 'P0',
    category: 'Mô phỏng & Tách nền',
    location: 'src/SimulationDialogs.cs:116-118, 193-199, 296-304',
    title: 'Các hộp thoại Mô phỏng (Tách nền / Hình thái học / Giới hạn ROI) âm thầm làm mất Khung Nền và không có tác dụng',
    brokenFeature: 'Tách nền trực quan, Lọc hình thái học, Giới hạn kích thước khung',
    codeExcerpt: `// src/SimulationDialogs.cs:193-199 (MorphologyDialog)
SimulationConfig tmp = new SimulationConfig {
  BgColorMode = _cfg.BgColorMode, BgThreshold = _cfg.BgThreshold, ...
  // THIẾU: UseBgRoi, BgRMin..BgGRMax, BgRoiMargin!
};`,
    rootCause:
      'MorphologyDialog và LimitRoiSizeDialog tạo bản sao SimulationConfig mà quên chép UseBgRoi & 6 kênh màu → xem trước bị quay về tách nền viền 3 px cũ. Ngược lại, BackgroundSubtractionDialog không tắt UseBgRoi khi bấm Áp dụng nên chỉnh ngưỡng xong hoàn toàn không có tác dụng do VisionCore.cs:170 luôn ưu tiên if (cfg.UseBgRoi).',
    csharpFix: `// Tạo phương thức SimulationConfig.Clone() chép đủ UseBgRoi, BgRMin..BgGRMax, BgRoiMargin.
// Trong BackgroundSubtractionDialog.btnApply: đặt _cfg.UseBgRoi = false; khi người dùng chủ động chuyển sang tách nền theo ngưỡng.`,
    fixedInWebDemo: true,
  },
  {
    id: 'P0-2',
    severity: 'P0',
    category: 'Đọc/Ghi tệp nhãn',
    location: 'src/MainForm.cs:1751 & src/AnnotationIO.cs:269, 416, 555',
    title: 'Mở tệp nhãn rời không đọc được YOLO-OBB & ghi trực tiếp đè tệp dễ hỏng dữ liệu',
    brokenFeature: 'Tệp → Mở tệp nhãn rời (.txt YOLO-OBB) & Lưu nhãn an toàn',
    codeExcerpt: `// src/MainForm.cs:1751
LabelFormat fmt = (ext == ".json") ? LabelFormat.CreateML
  : (ext == ".txt" ? LabelFormat.YOLO : LabelFormat.PascalVOC);`,
    rootCause:
      'Tệp .txt có thể là YOLO (5 cột) hoặc YOLO-OBB (9 cột), nhưng dòng 1751 luôn ép về LabelFormat.YOLO nên nạp tệp OBB bị rỗng/sai tọa độ. Ngoài ra SavePascalVOC/SaveYolo ghi trực tiếp lên đích thay vì ghi tệp .tmp rồi đổi tên nguyên tử.',
    csharpFix: `// Nhận diện .txt 9 cột → LabelFormat.YoloOBB trước khi LoadAnnotationFile.
// Ghi ra annPath + ".tmp", sau đó File.Copy(..., true) + File.Delete(tmp) hoặc File.Replace.`,
    fixedInWebDemo: true,
  },
  {
    id: 'P0-3',
    severity: 'P0',
    category: 'Khung Nền 3.3',
    location: 'src/MainForm.cs:1074-1082',
    title: 'Chỉnh Biên an toàn sau khi chuyển ảnh sẽ học nhầm hạt vào Khung Nền',
    brokenFeature: 'Mẫu lạ → Bước 1 · Biên an toàn (±)',
    codeExcerpt: `// src/MainForm.cs:1076-1078
Bitmap bmp = _canvas.Image as Bitmap;
VisionCore.LearnBackgroundFromRoi(bmp, _simCfg.BgRoiRect, _simCfg, _simCfg.BgRoiMargin);`,
    rootCause:
      'Người dùng vẽ Khung Nền trên ảnh 1 (băng tải trống), chuyển sang ảnh 2 rồi kéo NumericUpDown Biên an toàn: hàm học lại tại đúng tọa độ BgRoiRect trên ảnh 2 — nếu đúng ô đó có hạt điều thì hạt biến thành màu nền!',
    csharpFix: `// Lưu 6 cặp min/max GỐC (chưa cộng margin) trong SimulationConfig, hoặc lưu đường dẫn ảnh nguồn Khung Nền; khi đổi margin chỉ cộng/trừ lại từ giá trị gốc mà không đọc lại pixel ảnh hiện tại.`,
    fixedInWebDemo: true,
  },
  {
    id: 'P0-4',
    severity: 'P0',
    category: 'Bảo mật AI đám mây',
    location: 'src/CloudAi.cs:571-580 & src/MainForm.cs:722',
    title: 'Nút "Kiểm tra kết nối" gửi ảnh ra máy chủ ngoài bỏ qua bước xác nhận ConsentGiven',
    brokenFeature: 'AI đám mây → Cấu hình → Kiểm tra kết nối',
    codeExcerpt: `// src/CloudAi.cs:576
string a = c.Chat(null, new List<ChatTurn> {
  new ChatTurn("user", "Trong ảnh có hình gì?...", new List<Bitmap> { probe })
}, 60);`,
    rootCause:
      'Bước hỏi đồng ý ConsentGiven chỉ kiểm tra trong MainForm.EnsureCloudReady() chứ không kiểm tra ở CloudAiSettingsDialog, và không cảnh báo khi BaseUrl dùng http:// không phải localhost.',
    csharpFix: `// Kiểm tra Uri.Scheme == "https" hoặc host là localhost/127.0.0.1 trước khi gửi; yêu cầu xác nhận khi URL trỏ ra ngoài mạng cục bộ.`,
    fixedInWebDemo: true,
  },
  {
    id: 'P1-1',
    severity: 'P1',
    category: 'Huấn luyện YOLO & Máy chủ GPU',
    location: 'src/YoloDialogs.cs:281, 477-528',
    title: 'Mục Máy chủ GPU chưa huấn luyện từ xa được & lỗi thoát dấu ngoặc kép đường dẫn ổ đĩa gốc',
    brokenFeature: 'AI / YOLO → Huấn luyện mô hình YOLO (Server GPU & đường dẫn D:\\)',
    codeExcerpt: `// src/YoloDialogs.cs:522
string args = string.Format("\\"{0}\\" --images \\"{1}\\" --vietlabel \\"{2}\\" ...",
  script, imgDir, AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\\\'), ...);`,
    rootCause:
      'imgDir không gọi TrimEnd(\'\\\\\'): nếu người dùng chọn thư mục gốc (VD E:\\) thì chuỗi thành --images "E:\\" — Windows command-line thoát dấu " khiến Python nhận sai hoàn toàn tham số.',
    csharpFix: `// Chuẩn hóa mọi tham số đường dẫn: imgDir.TrimEnd('\\\\') và ẩn/đánh dấu rõ trạng thái "Chỉ kiểm tra TCP" cho GPU Server.`,
    fixedInWebDemo: true,
  },
  {
    id: 'P1-2',
    severity: 'P1',
    category: 'Rò rỉ GDI+ & Treo giao diện',
    location: 'src/ExtraDialogs.cs:155, 194 & src/Dialogs.cs:99, 349',
    title: 'Xem lưới khung bao rò rỉ Bitmap khi chuyển trang; Thống kê & Cắt vật liệu treo UI thread',
    brokenFeature: 'Xem lưới khung bao (BndBox View), Thống kê nhãn, Xử lý hàng loạt',
    codeExcerpt: `// src/ExtraDialogs.cs:155 & 194
foreach (Control c in _grid.Controls) c.Dispose(); // PictureBox.Image KHÔNG được Dispose!
thumb = AnnotationIO.CropBoxBitmap(srcImg, ent.Box, margin);`,
    rootCause:
      'Dispose() một Panel không tự động giải phóng Image gán vào PictureBox con → chuyển 20–30 trang xem lưới dễ cạn bộ nhớ GDI+. Đồng thời StatisticsDialog và CropAndSaveMaterials chạy đồng bộ trên luồng UI nên thư mục >300 ảnh bị treo (Not Responding).',
    csharpFix: `// Trước _grid.Controls.Clear(): duyệt đệ quy tìm PictureBox, gọi pb.Image.Dispose() rồi pb.Image = null. Đưa tải thống kê & cắt ảnh vào BatchProgressDialog.`,
    fixedInWebDemo: true,
  },
  {
    id: 'P1-3',
    severity: 'P1',
    category: 'Mẫu lạ & Điều hướng danh sách lọc',
    location: 'src/MainForm.cs:1621-1640 & src/MainForm.cs:2223-2224',
    title: 'Học cả ảnh hiện tại không lọc trùng IoU; nút ◀ ▶ bỏ qua ô lọc tên tệp',
    brokenFeature: 'Học mọi mẫu trên ảnh hiện tại & điều hướng A/D khi đang lọc tên tệp',
    codeExcerpt: `// src/MainForm.cs:2223-2224
private void PrevImage() { if (_allImageFiles.Count > 0 && _currentImageIndex > 0) LoadImageAtIndex(_currentImageIndex - 1); }`,
    rootCause:
      'Bấm "Học mọi mẫu trên ảnh hiện tại" 2 lần sẽ nhân đôi mẫu tốt và vẽ đè nhãn #1..#N. Nút ◀ ▶ và phím A/D luôn duyệt _allImageFiles thay vì _filteredImageFiles.',
    csharpFix: `// Kiểm tra RectIoU > 0.5f trong LearnGoodAllOnCurrentImage trước khi AddSample. Điều hướng Prev/Next dựa trên vị trí hiện tại trong _filteredImageFiles.`,
    fixedInWebDemo: true,
  },
  {
    id: 'P1-4',
    severity: 'P1',
    category: 'ONNX Native Memory & OBB Resize',
    location: 'src/OnnxEngine.cs:171-201 & src/CanvasControl.cs:743-754',
    title: 'Rò rỉ con trỏ native ONNX khi khởi tạo lỗi giữa chừng & kéo 1 góc OBB làm giãn đối xứng cả 2 phía',
    brokenFeature: 'Tải mô hình ONNX lỗi & chỉnh kích thước khung xoay OBB',
    codeExcerpt: `// src/CanvasControl.cs:748-753
float hw = Math.Max(4f, lx); float hh = Math.Max(4f, ly);
b.XMin = _moveOrigBox.CenterX - hw; b.XMax = _moveOrigBox.CenterX + hw;`,
    rootCause:
      'Khi resize khung xoay OBB, tâm bị khóa cứng nên kéo 1 góc làm cả cạnh đối diện dịch theo. Trong OnnxNative, nếu _getInName/_getDims lỗi sau _createSession thì _session không được giải phóng.',
    csharpFix: `// Neo cố định góc đối diện (corner + 2) % 4 khi kéo góc OBB. Bọc phần đọc tên/shape trong constructor OnnxNative bằng try/catch { Dispose(); throw; }.`,
    fixedInWebDemo: true,
  },
];

export const ALGORITHM_CRITIQUE: AlgorithmCritiqueRow[] = [
  {
    param: 'Khung Nền 6 kênh (R,G,B,B−R,B−G,G−R) · phân vị 0,5–99,5%',
    value: 'Biên ±14 (4–50), ROI ≥ 8×8 px',
    location: 'src/VisionCore.cs:105-165',
    riskOnRealX600:
      'Độ sáng ống tia X-ray trôi nhẹ giữa đầu ca và cuối ca hoặc băng tải có vệt dầu/bẩn theo dải dọc khiến biên ±14 cố định có thể sót nền hoặc nuốt hạt nhạt màu.',
    calibrationRecommendation:
      'Tách riêng giá trị gốc chưa cộng biên để chỉnh ±margin không cần đọc lại pixel; thêm nút lấy mẫu gộp 2–3 vùng băng tải (trái/giữa/phải) trên ảnh X600 thật.',
  },
  {
    param: 'Số mẫu Tốt tối thiểu vs 10 đặc trưng',
    value: 'Min = 10 mẫu (khuyến nghị 20)',
    location: 'src/AnomalySetupDialog.cs:16-18',
    riskOnRealX600:
      'Với 10 đặc trưng và chỉ 10 mẫu (1 mẫu/chiều), MAD dễ bằng 0 hoặc bị lệch mạnh nếu 10 hạt chọn quá giống kích cỡ/góc nghiêng → báo nhầm 10–15% hạt tốt.',
    calibrationRecommendation:
      'Giữ mốc mở khóa 10 nhưng hiển thị thanh chất lượng phân bố (độ đa dạng diện tích & tỉ lệ dài/rộng), khuyến khích đạt ≥ 20 mẫu trên 2–3 khung băng tải khác nhau.',
  },
  {
    param: 'Ngưỡng tự hiệu chuẩn LOO',
    value: 'max(4.0σ, P99(LOO) × 1.15)',
    location: 'src/VisionCore.cs:866-890',
    riskOnRealX600:
      'Nếu người dùng chọn nhầm 1 hạt hơi lỗi vào tập mẫu Tốt, P99 tăng vọt kéo ngưỡng tự động lên 7–9σ làm lọt lỗi thật (vỡ nhẹ, đốm nhỏ).',
    calibrationRecommendation:
      'Cảnh báo ngay trong màn hình "Xem mẫu tốt đã học" nếu phát hiện mẫu ngoại lai (LOO > 4.5σ) để kỹ thuật viên loại bỏ 1 chạm.',
  },
  {
    param: 'Lấp lỗ nội hạt & bỏ viền mép độ đậm',
    value: 'Lỗ ≤ 20% diện tích trung vị · cách biên ≥ 2,5 px',
    location: 'src/VisionCore.cs:1058, 1312',
    riskOnRealX600:
      'Hạt điều kích thước nhỏ hoặc mảnh vỡ mỏng dưới 6 px sẽ không còn pixel nội tâm (dist ≥ 2,5 px), tự rơi về dùng cả viền làm lệch độ hấp thụ so với hạt lớn.',
    calibrationRecommendation:
      'Tỉ lệ hóa khoảng cách bỏ viền theo bán kính hạt (min(2.5 px, 0.2 × maxDist)) để hạt nhỏ/mảnh vỡ giữ độ đậm nhất quán.',
  },
];

export const MODERN_CSHARP_THEME_SNIPPET = `// Theme.cs — Hệ thống thiết kế Hiện đại (C# 5 / .NET 4.8 WinForms, không dùng LINQ)
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

namespace VietLabel
{
    internal static class Theme
    {
        // 90-8-2 Industrial Palette (WCAG AA >= 4.5:1)
        public static readonly Color Accent        = Color.FromArgb(0, 86, 179);   // #0056B3 Hop Phat Primary
        public static readonly Color AccentActive  = Color.FromArgb(0, 114, 206);  // #0072CE Active Draw Tool
        public static readonly Color AccentSoft    = Color.FromArgb(232, 243, 255);
        public static readonly Color Window        = Color.FromArgb(245, 247, 250); // #F5F7FA
        public static readonly Color Surface       = Color.FromArgb(255, 255, 255); // #FFFFFF
        public static readonly Color Border        = Color.FromArgb(229, 233, 240); // #E5E9F0
        public static readonly Color Text          = Color.FromArgb(15, 23, 42);    // #0F172A (15.8:1)
        public static readonly Color TextMuted     = Color.FromArgb(85, 99, 120);   // #556378 (5.9:1)
        public static readonly Color Success       = Color.FromArgb(5, 150, 105);   // #059669
        public static readonly Color Warning       = Color.FromArgb(217, 119, 6);   // #D97706
        public static readonly Color Danger        = Color.FromArgb(220, 38, 38);   // #DC2626

        // Darkroom X-Ray Viewport
        public static readonly Color Canvas        = Color.FromArgb(17, 22, 31);    // #11161F
        public static readonly Color CanvasHeader  = Color.FromArgb(24, 31, 43);    // #181F2B
        public static readonly Color CanvasText    = Color.FromArgb(241, 245, 249);
        public static readonly Color CanvasMuted   = Color.FromArgb(148, 163, 184);

        // Colorblind-safe 8-class X-ray palette (Okabe-Ito adapted)
        public static readonly Color[] ClassColors = new Color[]
        {
            Color.FromArgb(16, 185, 129),  // Tot
            Color.FromArgb(239, 68, 68),   // 1_tap_chat
            Color.FromArgb(245, 158, 11),  // TapChat
            Color.FromArgb(249, 115, 22),  // Loi
            Color.FromArgb(6, 182, 212),   // Class 5
            Color.FromArgb(168, 85, 247),  // Class 6
            Color.FromArgb(236, 72, 153),  // Class 7
            Color.FromArgb(132, 204, 22)   // Class 8
        };

        public static readonly Font UiFont      = new Font("Segoe UI", 9.5f);
        public static readonly Font UiBold      = new Font("Segoe UI Semibold", 9.5f);
        public static readonly Font MonoFont    = new Font("Consolas", 9f);
        public static readonly Font SectionFont = new Font("Segoe UI Semibold", 8f);
    }
}`;
