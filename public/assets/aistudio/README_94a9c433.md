# VietLabel 3.3

Phần mềm gán nhãn ảnh (PascalVOC / YOLO / CreateML / YOLO-OBB) cho máy X-ray soi hạt Hợp Phát X600 (AI+HD).
Bản 3.1 = **toàn bộ tính năng VietLabel 3.0** + **lõi phát hiện mẫu khác thường của VietLabel 2.2** + các sửa lỗi bên dưới.
Bản 3.2 làm mới giao diện và cách xem ảnh (zoom, kéo ảnh bằng chuột).
Bản 3.3 thêm **khung thiết lập bắt buộc cho Phát hiện mẫu khác thường** (Khung Nền cho băng tải X600 + chọn mẫu Tốt không đóng khung) và **Hỏi AI đám mây**. Định dạng nhãn giữ nguyên.

![Khung thiết lập mẫu khác thường — VietLabel 3.3](docs/mau-la-3.3.png)

- Chạy trên Windows 10/11 64-bit có sẵn .NET Framework 4.8 — **không cần cài .NET 8**.
- AI chạy hoàn toàn trên máy (ONNX Runtime 1.32 CPU), không cần Internet.

## Cài đặt
1. Giải nén **ra ổ đĩa** (VD `D:\Tools\VietLabel`). Không chạy thẳng trong WinRAR/7-Zip: đóng trình giải nén là mất thư mục `models`.
2. Chạy `VietLabel.exe`. Nếu báo lỗi nạp `onnxruntime.dll`: cài *Microsoft Visual C++ Redistributable x64*.

Cấu trúc thư mục:

| Đường dẫn | Nội dung |
|---|---|
| `VietLabel.exe`, `onnxruntime*.dll` | Chương trình |
| `data\predefined_classes.txt` | Danh sách lớp (Tot, Loi, TapChat, 1_tap_chat) |
| `models\` | MobileSAM (kèm sẵn) + mô hình YOLO `.onnx` bạn huấn luyện |
| `tools\` | Huấn luyện YOLO: `HUAN_LUYEN_YOLO.bat`, `train_yolo.py`, `voc_to_yolo.py` |
| `src\`, `build.bat`, `vietlabel.ico` | Mã nguồn — chạy `build.bat` để tự biên dịch lại `VietLabel.exe` |

## Thay đổi ở 3.3

### Khung thiết lập "Phát hiện mẫu khác thường" (nút 🔍 Mẫu lạ, Ctrl+K, hoặc AI / YOLO → Phát hiện mẫu khác thường)
Bấm là mở **cửa sổ nổi** cạnh ảnh (không khóa cửa sổ chính, vẫn chuyển ảnh, zoom, kéo ảnh được). Chỉ chạy được khi đủ 2 bước đầu.

| Bước | Thao tác | Điều kiện đạt (chữ xanh) |
|---|---|---|
| **1 · Khung Nền** | **Vẽ khung Nền trên ảnh** → kéo 1 hình chữ nhật trên băng tải **trống** (lấy cả chấm lỗ, tránh dải viền tối mép phải) | Khung ≥ 8×8 px |
| **2 · Mẫu Tốt** | **Chọn mẫu Tốt trên ảnh** → kéo khung (hoặc nhấp) vào từng mẫu tốt; chuyển ảnh để chọn mẫu đa dạng | ≥ **10** mẫu (khuyến nghị 10–20) |
| **3 · Chạy** | Chọn **nhãn mẫu lỗi** (gõ mới được, vd `1_tap_chat`), OBB, ngưỡng tự động / tự đặt σ, **Bỏ qua vật chạm mép ảnh** (mặc định bật) → **Phát hiện ảnh hiện tại** hoặc **Phát hiện cả thư mục...** | Nút chạy khóa cho tới khi Bước 1 + Bước 2 đạt |

- **Khung Nền:** học dải màu nền theo phân vị 0,5 %–99,5 % trên 6 kênh **R, G, B, B−R, B−G, G−R**, nới thêm **Biên an toàn ±14** (chỉnh 4–50). Điểm ảnh nằm trong cả 6 dải là nền. Chấm lỗ tối hơn mặt băng tải nhưng vẫn giữ độ chênh B−R cao nên vẫn là nền; dải viền máy xám đen (B−R ≈ 0) là tiền cảnh nhưng chạm mép ảnh nên bị bỏ. Mức xám nền khi tính độ đậm mẫu lấy từ Khung Nền, không lấy viền 3 px như trước (viền phải ảnh X600 tối làm lệch). Thông số lưu vào `simulation.ini`, mục `[BackgroundRoi]`. Đã bật Khung Nền thì *Tạo thông minh*, *Nhấp tạo khung (Q)* cũng dùng nó. Bấm **Bỏ khung Nền** để quay về tách nền cũ.
- **Mẫu Tốt chỉ để học:** vùng đã chọn hiện viền **xanh lá nét đứt, đánh số #1…#N**. Đó là lớp phủ tạm: **không** thêm vào danh sách khung, **không** ghi ra XML/YOLO. Chọn trùng một mẫu (IoU > 0,5) thì bỏ qua để không học hai lần. Kéo khung không tách được mẫu theo cách thường thì lấy vùng tiền cảnh lớn nhất trong khung. Mẫu học xong lưu ngay vào `%AppData%\VietLabel\mau-tot-v31.txt`. Đổi ảnh thì viền số biến mất, còn mẫu đã học vẫn giữ.
- **Quy tắc khi chạy từ khung thiết lập:** chỉ vật có điểm ≥ ngưỡng mới được đóng khung với nhãn lỗi đã chọn. **Mẫu tốt không bao giờ bị đóng khung**: tùy chọn cũ "đóng khung cả mẫu tốt" bị tắt cứng. Trên ảnh vừa chọn mẫu, vật trùng một mẫu Tốt (IoU > 0,5) cũng bị bỏ. Khung cũ giữ nguyên, khung mới trùng khung cũ (IoU > 0,5) không thêm.
- **Xem trước mặt nạ tách nền:** hồng là mẫu sẽ được phân tích, cam là tiền cảnh bị loại (chạm mép như dải viền máy, hoặc quá nhỏ/lớn), vàng là Khung Nền. Chấm lỗ băng tải phải giữ nguyên màu nền.

  ![Xem trước mặt nạ tách nền](docs/mau-la-xem-truoc-mat-na.png)
- Đóng cửa sổ thiết lập: canvas tự về chế độ chọn khung, lớp phủ tạm biến mất.

**Kiểm thử trên ảnh giả lập X600** (2048×416, băng tải xanh có chấm lỗ đều mỗi 22 px, dải viền xám đen 4 % mép phải, 21 hạt tốt + 2 hạt dính nhau, 2 hạt có đốm đen, 2 hạt vỡ, 1 viên đá, 1 hạt đổi màu, 1 hạt chạm dải viền; học Khung Nền ở ảnh 1, thử cả ảnh 2 chưa thấy). Chưa thử trên ảnh X600 thật.

| | Nền băng tải bị coi là tiền cảnh | Tách đúng vật | Hạt chạm viền bị bỏ |
|---|---|---|---|
| Cách cũ (màu viền 3 px) | 14,27 % (chấm lỗ) | 29/29 (chấm lỗ bị lọc nhờ diện tích tối thiểu) | Có |
| **Khung Nền**, ảnh 1 / ảnh 2 | **0,01 % / 0,02 %** | **29/29 / 29/29** | Có |

| Số mẫu Tốt đã chọn | Bắt vật lỗi (đốm đen, vỡ, đá, đổi màu) | Hạt tốt bị báo nhầm, ảnh 1 / ảnh 2 | Mẫu tốt bị đóng khung |
|---|---|---|---|
| 10 | 6/6 · 6/6 | 3/23 · 2/23 | 0 |
| 12 | 6/6 · 6/6 | 2/23 · 2/23 | 0 |
| 20 | 6/6 · 6/6 | **0/23 · 0/23** | 0 |

→ 10 mẫu là mức tối thiểu để chạy; **nên chọn khoảng 20 mẫu đa dạng** (dài/ngắn, nằm nghiêng/thẳng) để hết báo nhầm.

### Hỏi AI đám mây (AI / YOLO → AI đám mây; nút 💬 Hỏi AI)
- **Hỏi AI về khung đang chọn** (Ctrl+J) / **về cả ảnh**: gửi ảnh hạt đã cắt và phóng to, kèm tối đa 2 mẫu tốt cùng tấm để so sánh, rồi hỏi đáp tiếp trong một cửa sổ.
- **AI duyệt lại các khung** (Ctrl+Shift+J): AI xem từng khung, đề xuất nhãn kèm độ tin cậy và lý do; dòng AI đề xuất khác nhãn hiện tại được tích sẵn. Bấm **Đổi sang nhãn AI** hoặc **Xóa khung**; không có gì tự đổi khi chưa bấm.
- **Cấu hình AI đám mây:** OpenRouter, OpenAI, Google Gemini, hoặc Ollama / LM Studio chạy trên máy (không gửi ảnh ra ngoài), hoặc máy chủ tùy chỉnh chuẩn OpenAI. Khóa API lưu mã hóa (Windows DPAPI, chỉ tài khoản Windows này giải được) trong `%AppData%\VietLabel\cloud_ai.ini`. Lần đầu gửi ảnh lên máy chủ ngoài, phần mềm hỏi xác nhận.
- Đo trên tấm X-ray giả lập 20 hạt (18 hạt đánh giá, 2 hạt làm mẫu tham chiếu) qua OpenRouter: `z-ai/glm-5.3-flash` đúng **17/18** (≈ 9 s/khung), `deepseek/deepseek-v4.1-flash` đúng **16/18** (≈ 3 s/khung). Không mô hình nào báo nhầm hạt tốt thành lỗi. Hạt vỡ và đá là chỗ hay sai. Khi cố tình gán sai nhãn 3 khung, *AI duyệt lại* với GLM bắt đúng cả 3.
- AI đám mây cần Internet, tính phí theo lượt gọi của nhà cung cấp, và **gửi ảnh ra ngoài**. Ảnh sản xuất nhạy cảm thì dùng Ollama trên máy.

| Hỏi AI về một hạt | AI duyệt lại các khung |
|---|---|
| ![Hỏi AI](docs/hoi-ai-3.3.png) | ![AI duyệt lại](docs/ai-duyet-lai-3.3.png) |

## Thay đổi ở 3.2 — giao diện và thao tác xem ảnh

### Zoom và kéo ảnh bằng chuột
| Thao tác | Tác dụng |
|---|---|
| Lăn chuột | Phóng to / thu nhỏ, giữ nguyên điểm dưới con trỏ |
| Kéo chuột phải (hoặc chuột giữa) | Kéo ảnh trái, phải, lên, xuống — dùng được ở mọi chế độ, kể cả khi đang vẽ khung |
| Kéo chuột trái vào vùng trống | Kéo ảnh (ở chế độ chọn khung); nhấp không kéo thì bỏ chọn như cũ |
| Shift + lăn chuột / bánh xe ngang / vuốt ngang touchpad | Kéo ảnh sang trái / phải |
| Ctrl + lăn chuột | Kéo ảnh lên / xuống |
| Nhấp đúp chuột phải, hoặc nhấp đúp vùng trống | Vừa cửa sổ |
| Thanh thu phóng nổi (cạnh dưới ảnh) | − / mức % / + / Vừa khung / 1:1 |
| Bản đồ thu nhỏ (góc phải dưới, hiện khi ảnh lớn hơn khung nhìn) | Nhấp hoặc kéo để nhảy tới vùng cần xem |
| `+` `-` `Ctrl+0` `Ctrl+1`, Space + kéo | Giữ như 3.1; `+`/`-` nay giữ tâm khung nhìn |

**Giới hạn kéo ở đúng 2 đầu bức ảnh:** khi ảnh lớn hơn vùng nhìn, kéo tới mép ảnh là dừng, không kéo thêm được (không lộ nền tối bên cạnh). Chiều nào ảnh nhỏ hơn vùng nhìn thì ảnh nằm giữa và không kéo theo chiều đó. Mức zoom từ 2 % đến 3200 %.
Có thể tắt thanh thu phóng và bản đồ: **Hiển thị → Hiện thanh thu phóng & bản đồ trên ảnh**.

### Bố cục
- **Thanh công cụ trái chia 4 nhóm:** Tệp · Vẽ khung · Tự động / AI · Xem & công cụ. Nút chế độ vẽ đang bật được tô xanh #0072CE.
- **Thanh tiêu đề ảnh** phía trên vùng ảnh: nút ◀ ▶, tên tệp (kèm "chưa lưu" khi có thay đổi), kích thước ảnh, số thứ tự ảnh.
- **Thanh thông tin phía dưới, nằm ngang** (cao bằng bề rộng thanh công cụ trái, 150 px theo tỉ lệ màn hình), gồm 3 cột: *Thuộc tính nhãn* · *Khung trên ảnh* (có số đếm) · *Tệp ảnh* (ô lọc tên nằm cùng dòng tiêu đề, có số đếm). Hai danh sách xếp nhiều cột, cuộn ngang; danh sách tệp có dấu ✓ xanh cho ảnh đã gán nhãn.
- **Thu gọn từng cột:** bấm nút **−** (hoặc bấm vào dòng tiêu đề) để thu cột về chỉ còn tiêu đề; bấm **+** để mở lại. Cột còn mở tự chiếm chỗ trống. Khi *Thuộc tính nhãn* thu gọn, tiêu đề vẫn hiện tóm tắt (nhãn mặc định nếu đang dùng, "Đã xác minh", số điểm XY).
- **Ẩn cả thanh dưới:** nút **▼** ở góc phải thanh tiêu đề ảnh, phím **F9**, hoặc *Hiển thị → Hiện thanh thông tin phía dưới*. Bấm **▲** / F9 để hiện lại.
- Trạng thái thu gọn và ẩn thanh dưới được nhớ cho lần mở sau.
- **Ảnh tự giãn theo vùng ảnh:** khi ẩn/hiện thanh dưới hay đổi cỡ cửa sổ, ảnh đang ở chế độ *Vừa khung* tự vừa lại vùng mới; nếu đang zoom tay thì giữ nguyên điểm ảnh ở giữa vùng nhìn.
- **Thanh trạng thái** gọn: thông báo · gợi ý thao tác chuột · số khung · tọa độ X/Y · mức zoom · định dạng.
- Màn hình chưa mở ảnh có hướng dẫn bắt đầu.
- **Co giãn theo DPI:** kích thước nút, lề, thanh dưới tự nhân theo tỉ lệ màn hình (125–200 %) nên không bị chật trên laptop 13". Cửa sổ không mở to hơn màn hình.
- Bảng phím tắt (Trợ giúp) bổ sung các thao tác chuột.

## Thay đổi so với 3.0

### Phát hiện mẫu khác thường (AI / YOLO → Phát hiện mẫu khác thường, Ctrl+K)
| Hạng mục | 3.0 | 3.1 |
|---|---|---|
| Tách mẫu dính nhau | Khoảng cách xấp xỉ + đỉnh cục bộ | Khoảng cách Euclid chính xác + h-maxima + watershed |
| Lỗ sâu / vết nứt trong hạt | Không lấp → hạt lỗi bị cắt 2–3 khung | Tự lấp lỗ ≤ 20 % diện tích hạt điển hình |
| Độ đậm | Mức xám tuyệt đối | Độ hấp thụ so với nền, bỏ viền mép 2 px |
| Ngưỡng tự hiệu chuẩn | Chấm trên chính mẫu đã học | Leave-one-out (phân vị 99 % × 1,15, tối thiểu 4σ) |
| Lý do | 1 đặc trưng | Tối đa 3 đặc trưng, nặng nhất trước |
| Học mẫu trong khung đang chọn | IoU ≥ 0,15 | Tâm mẫu nằm trong khung (cả khung xoay) |
| Học hàng loạt | Tính lại sau mỗi mẫu (chậm dần) | Tính lại một lần |
| Mới | — | Menu **Xem mẫu tốt đã học** |

Kết quả trên 40 ảnh X-ray giả lập (mỗi ảnh 10 hạt tốt, 3 cặp dính nhau, 5 hạt lỗi: nứt, lỗ sâu, vỡ, đá, quá cỡ):

| | Tách đúng | Mỗi khung 1 mẫu | Bắt nứt | Bắt lỗ sâu | Báo nhầm | Đạt trọn |
|---|---|---|---|---|---|---|
| 3.0 | 0/40 | 0/40 | 40/40 | 28/40 | 2/400 | 0/40 |
| **3.1** | **40/40** | **40/40** | **40/40** | **40/40** | **0/400** | **40/40** |

> **Phải học lại mẫu tốt một lần.** Đặc trưng mới khác 3.0 nên 3.1 dùng tệp
> `%AppData%\VietLabel\mau-tot-v31.txt`. Tệp cũ `mau-tot.txt` giữ nguyên, không bị xóa.
> Nên học ≥ 20 mẫu tốt đa dạng.

### Khác
- **Chạy hàng loạt không treo cửa sổ**: YOLO cả thư mục, Tạo thông minh cả thư mục, Mẫu lạ cả thư mục, Học mẫu tốt từ thư mục / từ khung nhãn — chạy nền, có thanh tiến trình, thời gian còn lại và nút **Dừng**. Ảnh lỗi được bỏ qua và báo lại, không làm dừng cả lô.
- **MobileSAM**: chọn mặt nạ chứa điểm nhấp và chỉ lấy phần liền khối quanh điểm nhấp (3.0 có thể lấy mặt nạ không chứa điểm nhấp và gộp mảnh rời).
- **YOLO**: lọc khung trùng (NMS) theo từng lớp — khung "Loi" không còn xóa khung "TapChat" nằm chồng.
- **Huấn luyện YOLO**: tự truyền `--labels` khi bạn đã đổi thư mục lưu nhãn (3.0 không tìm thấy .xml).
- **Máy chủ GPU**: ghi rõ *chưa hỗ trợ* — hiện chỉ kiểm tra kết nối, huấn luyện vẫn chạy trên máy này.
- Cảnh báo khi chạy từ thư mục tạm; menu **Công cụ → Mở thư mục models**.
- Học mẫu trong khung đang chọn chỉ xóa khung khi đó là khung mẫu lạ (nhãn "Loi"); khung nhãn khác được giữ.

## Cách dùng nhanh: phát hiện mẫu khác thường
1. Mở thư mục ảnh → **Ctrl+K** (hoặc nút **🔍 Mẫu lạ**) mở khung thiết lập.
2. **Bước 1:** *Vẽ khung Nền trên ảnh* → kéo trên vùng băng tải trống. Bấm *Xem trước mặt nạ tách nền* để chắc chấm lỗ đã sạch.
3. **Bước 2:** *Chọn mẫu Tốt trên ảnh* → kéo khung quanh 10–20 hạt tốt (có thể chuyển ảnh). Ảnh chỉ có hạt tốt thì bấm *Học mọi mẫu trên ảnh hiện tại*.
4. **Bước 3:** chọn nhãn lỗi (vd `1_tap_chat`) → **Phát hiện ảnh hiện tại** hoặc **cả thư mục**: mỗi hạt khác mẫu tốt được đóng một khung riêng.
4. Khung báo nhầm → chọn khung đó trong danh sách **Khung trên ảnh** (thanh dưới) → chuột phải → **Học làm mẫu tốt** (học thêm và xóa khung đó).
5. **Xem lý do các khung vừa đóng** để biết hạt lỗi do đặc trưng nào.

Giới hạn: hai hạt chồng lên nhau hoàn toàn (không còn chỗ thắt) không tách được; lỗi chỉ thấy rõ bằng mắt nhưng không làm đổi hình dạng/độ đậm thì cần YOLO.

## Tự biên dịch
Chạy `build.bat` (dùng `csc.exe` có sẵn trong Windows, .NET Framework 4.x, C# 5). Không cần Visual Studio.
Tham chiếu: `System`, `System.Drawing`, `System.Windows.Forms`, `System.Xml`, cùng `System.Web.Extensions` (đọc JSON cho AI đám mây) và `System.Security` (mã hóa khóa API). Cả 6 thư viện đều có sẵn trong .NET Framework 4.8, không cần cài thêm. Mã nguồn không dùng `System.Linq`.
