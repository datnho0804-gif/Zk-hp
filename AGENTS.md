# AGENTS.md: quy tắc chung cho AI cùng làm repo này

File này dành cho mọi agent làm việc trong repo (Antigravity, Claude Code, Codex...).
Người dùng là chủ dự án; mọi quyết định cuối cùng thuộc về họ.

## 1. Dự án

- **HPLabel**: ứng dụng gán nhãn ảnh X-ray máy X600 của Hợp Phát (trước đây tên VietLabel).
- Repo `zk-hp` là bản web, PWA và Electron: React 19, Vite 8, Tailwind 4, Express (`server.ts`), TypeScript.
- Bản Windows C# nằm riêng ở `D:\Tools\HPLabel` trên máy người dùng, không thuộc repo này.
- Thư mục chính:
  - `src/App.tsx`: giao diện chính; `src/components/`: các modal và panel.
  - `src/vision/`: xử lý ảnh, khung nhãn, xuất/nhập định dạng (PascalVOC, YOLO, YOLO-OBB, CreateML).
  - `electron/main.cjs`: vỏ desktop, phục vụ `dist/` ở cổng cố định 47833 để giữ localStorage giữa các lần mở.
  - `server.ts`: máy chủ Express, gọi Gemini qua biến `GEMINI_API_KEY` (xem `.env.example`).
- Lockfile là `bun.lock`. Nếu dùng npm, cần `esbuild` ^0.28 (peer của Vite 8).

## 2. Ngôn ngữ

- Trả lời, viết commit message và mô tả PR bằng **tiếng Việt**.
- Chuỗi hiển thị trên giao diện viết tiếng Việt có dấu, trừ file `.bat` (giữ không dấu cho cmd.exe).

## 3. Không được đổi (giữ tương thích bản cũ)

- Khóa localStorage `vietlabel_33_ui_prefs` (trong `src/App.tsx`).
- Biến môi trường `VIETLABEL_URL` (vẫn được đọc song song với `HPLABEL_URL` trong `electron/main.cjs`).
- Thư mục dữ liệu `vietlabel-3-3-xray-x600` nếu gặp ở bất kỳ đâu.
- Cổng 47833 của Electron.

Đổi mấy thứ này sẽ làm người dùng mất cài đặt và dữ liệu cũ. Muốn đổi thì hỏi người dùng trước.

## 4. Chia việc và nhánh

Nhiều agent cùng làm một repo, nên mỗi việc phải nằm trên nhánh riêng:

| Ai làm      | Tiền tố nhánh          | Ví dụ                          |
|-------------|------------------------|--------------------------------|
| Antigravity | `antigravity/<ten-viec>` | `antigravity/sua-xuat-yolo`  |
| Claude      | `claude/<ten-viec>`    | `claude/them-phim-tat`         |

Quy trình:

1. Mỗi việc ứng với một GitHub issue. Đọc kỹ issue trước khi làm; chỉ làm đúng phạm vi đó.
2. Tạo nhánh mới từ `main` mới nhất (`git fetch origin main && git checkout -b antigravity/<ten-viec> origin/main`).
3. **Không** commit hay push thẳng lên `main`. **Không** sửa, rebase hay force-push nhánh của agent khác.
4. Đẩy nhánh rồi mở **Pull Request** về `main`, ghi `Closes #<số issue>` trong mô tả.
5. Không tự gộp PR. Người dùng (hoặc agent được người dùng giao) sẽ review và gộp.
6. Nếu thấy việc đang chồng lên nhánh hoặc PR khác đang mở, dừng lại và báo người dùng.

## 5. Kiểm tra trước khi mở PR

Chạy đủ và ghi kết quả vào mô tả PR:

```bash
npx tsc --noEmit     # kiểm tra kiểu, phải sạch lỗi
npx vite build       # build phải thành công
npm run dev          # mở http://localhost:3000 trên trình duyệt, thử đúng phần vừa sửa
```

- Không commit các thay đổi tự sinh trong `dev-dist/` (service worker của PWA tự tạo lại khi chạy dev).
- Không commit `dist/`, `release/`, `node_modules/`, file `.env`.
- Mô tả PR nêu: đã sửa gì, vì sao, đã kiểm tra thế nào, còn rủi ro gì.

## 6. An toàn dữ liệu

- Thử nghiệm trên **bản sao** ảnh và file nhãn, không dùng dữ liệu thật.
- Hỏi người dùng trước khi sửa nhãn thật hoặc xóa bất kỳ tệp nào trên máy.
- Không đưa khóa API, mật khẩu hay dữ liệu khách hàng vào code, commit hoặc log.

## 7. Phong cách code

- TypeScript strict, component React dạng function và hook.
- Giữ cách đặt tên và cấu trúc hiện có; không đổi định dạng hàng loạt file không liên quan.
- Thay đổi nhỏ, tập trung; mỗi PR một mục đích.
