# Dùng Google AI Studio / Gemini API để rà soát và thiết kế lại giao diện VietLabel 3.3

| Tệp | Dùng để |
|---|---|
| `VietLabel-3.3-ma-nguon.txt` | Tải lên AI Studio. Gộp README và toàn bộ mã nguồn văn bản của `VietLabel-v3/` (main, commit 5486bfb): 26 tệp, 12.592 dòng, khoảng 720 nghìn ký tự, có số dòng để Gemini trích vị trí. Bỏ ảnh PNG, gói zip, biểu tượng. |
| `prompt-ra-soat-gemini.txt` | Prompt 1: tìm lỗi, rủi ro, phản biện thông số thuật toán, đề xuất cải tiến có ưu tiên P0–P3 kèm file:dòng. |
| `prompt-thiet-ke-giao-dien.txt` | Prompt 2: đánh giá giao diện hiện tại, thiết kế lại (khung dây, bảng màu, phím tắt) và lộ trình làm trên WinForms. |
| `anh-giao-dien\` | 5 ảnh chụp giao diện hiện tại, tải lên cùng prompt 2. |
| `chay_gemini_api.py` | Chạy prompt 1 hoặc 2 qua Gemini API thay vì dán tay (tùy chọn). |

## Cách 1: dán tay vào AI Studio
1. Mở https://aistudio.google.com, tạo cuộc trò chuyện mới.
2. Khung bên phải: chọn **Gemini Pro mới nhất** (dòng 3.x Pro). Giữ **Temperature = 1.0** (Google khuyên không hạ với Gemini 3), Thinking level **High**.
3. Bấm **+** cạnh ô chat → **Upload file** → chọn `VietLabel-3.3-ma-nguon.txt`. Bộ đếm token dự kiến khoảng 200–250 nghìn, dưới giới hạn 1 triệu.
   - Với prompt 2, tải thêm 5 ảnh trong `anh-giao-dien\`.
4. Mở tệp prompt, Ctrl+A, Ctrl+C, dán vào ô chat, bấm **Run** (Ctrl+Enter).
5. Nếu Gemini dừng ở "CÒN TIẾP", gõ `tiếp`.
6. Mỗi prompt nên chạy trong một cuộc trò chuyện riêng để câu trả lời không lẫn nhau.

## Cách 2: chạy qua Gemini API (cần Python 3.8 trở lên, không cần cài thêm gói)
Đặt tất cả tệp của gói trong cùng một thư mục, mở PowerShell tại đó:

```
python chay_gemini_api.py --danh-sach-mo-hinh          # xem tên mô hình khóa của bạn dùng được
python chay_gemini_api.py --prompt ra-soat --chi-dem-token
python chay_gemini_api.py --prompt ra-soat
python chay_gemini_api.py --prompt giao-dien           # tự gửi kèm 5 ảnh giao diện
```

- Khóa API lấy ở AI Studio → **Get API key**. Script đọc khóa từ biến môi trường `GEMINI_API_KEY`; nếu chưa đặt, script hỏi khóa và không hiện chữ khi gõ. Khóa không bị ghi ra tệp.
- Mô hình mặc định `gemini-3.1-pro-preview` (tên trên trang Models của Google, tháng 10/2026). Đổi bằng `--model <tên>`.
- Kết quả lưu ra `ket-qua-<prompt>-<giờ>.md` cạnh script. Gặp "CÒN TIẾP", script tự gửi `tiếp` (tối đa 3 lần).
- Mỗi vòng gửi lại toàn bộ mã nguồn (khoảng 200 nghìn token), nên mỗi lần chạy tốn vài trăm nghìn token. Xem giá và hạn mức của khóa trong AI Studio trước khi chạy.
- Script đã thử với máy chủ giả lập (liệt kê mô hình, đếm token, 2 vòng "tiếp", gửi ảnh, báo lỗi khi sai khóa hoặc sai tên mô hình); chưa chạy với khóa thật.

## Lưu ý về dữ liệu
AI Studio và Gemini API gói miễn phí: Google được dùng nội dung gửi lên để cải tiến sản phẩm, và người duyệt có thể đọc (điều khoản "Unpaid Services": https://ai.google.dev/terms). Repo này đang để riêng tư. Nếu mã cần giữ kín, hãy dùng dự án Google Cloud đã bật thanh toán.

## Câu hỏi tiếp theo nên dùng
- `Viết bản sửa đầy đủ cho phát hiện P0-1 dạng unified diff, chỉ C# 5.`
- `Kiểm tra lại từng phát hiện P0, P1: số dòng và đoạn trích có khớp tệp đính kèm không? Rút lại phát hiện nào sai.`
- `Rà sâu riêng src/OnnxEngine.cs về giải phóng bộ nhớ native khi có lỗi giữa chừng.`
- `Rà sâu riêng src/AnnotationIO.cs: viết 15 ca kiểm thử đọc/ghi VOC, YOLO, OBB, kể cả máy Windows tiếng Việt dùng dấu phẩy thập phân.`
- (sau prompt 2) `Viết bản mô phỏng HTML một tệp cho cửa sổ chính theo thiết kế mới để xem trước trên trình duyệt.`

Gemini có thể trích sai số dòng hoặc nhầm hành vi. Trước khi sửa mã, nên đối chiếu từng phát hiện với mã thật.
