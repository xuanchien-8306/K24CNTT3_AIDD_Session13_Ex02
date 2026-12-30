# S13 Bài 02 – Một yêu cầu hỏng làm cả web tắt

## 1. Nguyên nhân gây lỗi

Trong `server/index.js` (HTTP server viết bằng `node:http` thuần), có 3 nguyên nhân gốc rễ khiến một request JSON hỏng làm sập toàn bộ tiến trình server:

1. **Gọi `JSON.parse(raw)` không có `try/catch`:**
   - Tại `POST /api/bookings` (dòng 110 cũ): gọi trực tiếp `const body = JSON.parse(raw);`. Khi nhận JSON sai cú pháp (`{bad`) hoặc body rỗng (`""`), `JSON.parse` ném ra `SyntaxError`.
   - Tại `PATCH` / `POST /api/bookings/:id/cancel` (dòng 201 cũ): gọi trực tiếp `const parsed = JSON.parse(raw);` khi `raw.trim()` không rỗng. Khi nhận `{bad`, `JSON.parse` ném ra `SyntaxError`.
2. **Không kiểm tra kiểu dữ liệu sau khi parse JSON:**
   - Tại `POST /api/bookings` (dòng 112 cũ): destructuring trực tiếp `const { roomId, ... } = body;`. Khi gửi `null`, `JSON.parse('null')` trả về `null`, gây ra `TypeError: Cannot destructure property 'roomId' of 'body' as it is null.`.
   - Ngoài ra, `roomId` chưa kiểm tra chặt kiểu (ví dụ `true` hoặc `[1]` ép sang `Number` thành `1`), `repeatWeekly` / `skipConflicts` chưa kiểm tra kiểu `boolean`, và ở `PATCH /api/bookings/:id/cancel`, payload `null` hoặc `{"scope": 123}` bị bỏ qua âm thầm và trả về HTTP `200` thay vì `400`.
3. **Thiếu lớp `try/catch` bao toàn bộ async request handler của `createServer`:**
   - Vì callback của `createServer(async (request, response) => { ... })` là hàm `async`, mọi exception không được bắt sẽ trở thành unhandled promise rejection, làm Node.js dừng ngay tiến trình server (`exitCode = 1`) và ngắt toàn bộ web.

## 2. Các API đã kiểm tra

- `GET /api/health` (kiểm tra trạng thái sống của server sau từng request)
- `POST /api/bookings` (đặt lịch phòng họp)
- `PATCH /api/bookings/:id/cancel` (hủy lịch đặt)
- `PATCH /api/bookings/:id/reschedule` (đổi giờ lịch đặt – kiểm tra thêm trong bộ test tự động để đảm bảo xử lý đồng nhất)

## 3. Dữ liệu dùng để tái hiện lỗi

| STT | Loại dữ liệu | Nội dung gửi |
|---|---|---|
| 1 | JSON sai cú pháp | `{bad` |
| 2 | Dữ liệu trống | Body rỗng `""` |
| 3 | Null | `null` |
| 4 | Thiếu trường bắt buộc | `{"roomId":1,"owner":"Nam"}` |
| 5 | Sai kiểu dữ liệu | `{"roomId":true,"owner":123,"title":["hop"],"date":20301220,"startTime":900,"endTime":1000}` và `{"scope":123}` (trên API hủy lịch) |

## 4. Dòng SyntaxError nguyên bản (từ terminal khi chạy `npm run server`)

Khi gửi `{bad` tới `POST /api/bookings`:

```text
<anonymous_script>:1
{bad
 ^

SyntaxError: Expected property name or '}' in JSON at position 1 (line 1 column 2)
    at JSON.parse (<anonymous>)
    at Server.<anonymous> (file:///C:/Users/Admin/Documents/ADV-K24/SS13/homework-session-13-bank/ex02/app/server/index.js:110:23)
    at process.processTicksAndRejections (node:internal/process/task_queues:105:5)

Node.js v22.18.0
```

Khi gửi body rỗng `""` tới `POST /api/bookings`:

```text
<anonymous_script>:1


SyntaxError: Unexpected end of JSON input
    at JSON.parse (<anonymous>)
    at Server.<anonymous> (file:///C:/Users/Admin/Documents/ADV-K24/SS13/homework-session-13-bank/ex02/app/server/index.js:110:23)
    at process.processTicksAndRejections (node:internal/process/task_queues:105:5)

Node.js v22.18.0
```

Khi gửi `{bad` tới `PATCH /api/bookings/1/cancel`:

```text
<anonymous_script>:1
{bad
 ^

SyntaxError: Expected property name or '}' in JSON at position 1 (line 1 column 2)
    at JSON.parse (<anonymous>)
    at Server.<anonymous> (file:///C:/Users/Admin/Documents/ADV-K24/SS13/homework-session-13-bank/ex02/app/server/index.js:201:27)
    at process.processTicksAndRejections (node:internal/process/task_queues:105:5)

Node.js v22.18.0
```

Ngoài ra, khi gửi `null` tới `POST /api/bookings` xuất hiện lỗi `TypeError` cũng làm tắt server:

```text
TypeError: Cannot destructure property 'roomId' of 'body' as it is null.
    at Server.<anonymous> (file:///C:/Users/Admin/Documents/ADV-K24/SS13/homework-session-13-bank/ex02/app/server/index.js:112:7)
```

Log đầy đủ được lưu tại `evidence/02-reproduce-before-fix.txt`.

## 5. Bảng kết quả trước khi sửa

| STT | API | Dữ liệu gửi | HTTP Status | Phản hồi / Lỗi thực tế | Server còn chạy? |
|---|---|---|---|---|---|
| 1 | `POST /api/bookings` | `{bad` | Không phản hồi (`ECONNRESET`) | `SyntaxError: Expected property name or '}' in JSON at position 1 (line 1 column 2)` | Không (tắt, `exitCode: 1`) |
| 2 | `POST /api/bookings` | `""` (Body rỗng) | Không phản hồi (`ECONNRESET`) | `SyntaxError: Unexpected end of JSON input` | Không (tắt, `exitCode: 1`) |
| 3 | `POST /api/bookings` | `null` | Không phản hồi (`ECONNRESET`) | `TypeError: Cannot destructure property 'roomId' of 'body' as it is null.` | Không (tắt, `exitCode: 1`) |
| 4 | `POST /api/bookings` | `{"roomId":1,"owner":"Nam"}` | `400` | `{"error":"Thông tin chưa hợp lệ"}` | Có (`/api/health` 200 OK) |
| 5 | `POST /api/bookings` | `{"roomId":true,"owner":123,"title":["hop"],"date":20301220,"startTime":900,"endTime":1000}` | `400` | `{"error":"Thông tin chưa hợp lệ"}` | Có (`/api/health` 200 OK) |
| 6 | `PATCH /api/bookings/1/cancel` | `{bad` | Không phản hồi (`ECONNRESET`) | `SyntaxError: Expected property name or '}' in JSON at position 1 (line 1 column 2)` | Không (tắt, `exitCode: 1`) |
| 7 | `PATCH /api/bookings/1/cancel` | `null` | `200` | `{"ok":true,"id":1,"status":"cancelled","cancelledIds":[1]}` (hủy nhầm thay vì báo 400) | Có (`/api/health` 200 OK) |
| 8 | `PATCH /api/bookings/1/cancel` | `{"scope":123}` | `200` | `{"ok":true,"id":1,"status":"cancelled","cancelledIds":[]}` (bỏ qua sai kiểu thay vì báo 400) | Có (`/api/health` 200 OK) |

## 6. Giải pháp đã thực hiện

Trong `server/index.js`:

1. **Tạo hàm dùng chung `parseJsonBody(request, {allowEmpty = false})`:**
   - Đọc body từ request; nếu rỗng và không cho phép rỗng thì trả về lỗi tiếng Việt `Dữ liệu gửi lên không được để trống`.
   - Bọc `JSON.parse(raw)` trong `try/catch`; nếu sai cú pháp trả về lỗi `Dữ liệu JSON không hợp lệ`.
   - Kiểm tra kết quả parse phải là plain object (`isPlainObject`), từ chối `null`, mảng `[]`, chuỗi, số, boolean với thông báo `Dữ liệu gửi lên phải là một đối tượng JSON hợp lệ`.
2. **Áp dụng đồng nhất cho toàn bộ các endpoint nhận JSON:**
   - `POST /api/bookings`: dùng `parseJsonBody(request)`, bổ sung `parseRoomId` (chỉ chấp nhận số nguyên dương hoặc chuỗi số nguyên dương, từ chối boolean/mảng/object) và kiểm tra kiểu `boolean` cho `repeatWeekly`, `skipConflicts`.
   - `PATCH` / `POST /api/bookings/:id/cancel`: dùng `parseJsonBody(request, {allowEmpty: true})` và kiểm tra `scope` chỉ nhận `'single'` hoặc `'following'` nếu được truyền, nếu sai trả `400` với thông báo `Phạm vi hủy lịch không hợp lệ`.
   - `PATCH /api/bookings/:id/reschedule`: dùng `parseJsonBody(request)` để xử lý thống nhất.
3. **Tách `handleRequest` và bọc lớp `try/catch` ngoài cùng tại `createServer`:**
   - Mọi lỗi không mong muốn đều được bắt, ghi log nội bộ bằng `console.error`, và trả HTTP `500` với thông báo tiếng Việt chung (`Đã xảy ra lỗi hệ thống, vui lòng thử lại sau`), không rò rỉ stack trace và không làm dừng tiến trình server.

## 7. Bảng kết quả sau khi sửa

Thực hiện trên **một tiến trình server duy nhất** chạy bằng `npm run server` (log chi tiết tại `evidence/06-verify-after-fix.txt`):

| STT | API | Dữ liệu gửi | HTTP Status | Thông báo | Server còn chạy? |
|---|---|---|---|---|---|
| 1 | `POST /api/bookings` | `{bad` | `400` | `Dữ liệu JSON không hợp lệ` | Có (`/api/health` 200 OK) |
| 2 | `POST /api/bookings` | `""` (Body rỗng) | `400` | `Dữ liệu gửi lên không được để trống` | Có (`/api/health` 200 OK) |
| 3 | `POST /api/bookings` | `null` | `400` | `Dữ liệu gửi lên phải là một đối tượng JSON hợp lệ` | Có (`/api/health` 200 OK) |
| 4 | `POST /api/bookings` | `{"roomId":1,"owner":"Nam"}` | `400` | `Thông tin chưa hợp lệ` | Có (`/api/health` 200 OK) |
| 5 | `POST /api/bookings` | `{"roomId":true,"owner":123,"title":["hop"],"date":20301220,"startTime":900,"endTime":1000}` | `400` | `Thông tin chưa hợp lệ` | Có (`/api/health` 200 OK) |
| 6 | `PATCH /api/bookings/1/cancel` | `{bad` | `400` | `Dữ liệu JSON không hợp lệ` | Có (`/api/health` 200 OK) |
| 7 | `PATCH /api/bookings/1/cancel` | `null` | `400` | `Dữ liệu gửi lên phải là một đối tượng JSON hợp lệ` | Có (`/api/health` 200 OK) |
| 8 | `PATCH /api/bookings/1/cancel` | `{"scope":123}` | `400` | `Phạm vi hủy lịch không hợp lệ` | Có (`/api/health` 200 OK) |
| 9 | `POST /api/bookings` (hợp lệ) | `{"roomId":1,"owner":"Nam","title":"Kiểm chứng sau sửa lỗi","date":"2030-07-01","startTime":"09:00","endTime":"10:00"}` | `201` | `{"ok":true}` | Có (`/api/health` 200 OK) |

## 8. Kết quả test trước và sau khi sửa

| Giai đoạn | Tổng số test | Pass | Fail | Bằng chứng |
|---|---|---|---|---|
| Ban đầu (trước khi thêm test) | 26 | 26 | 0 | `evidence/01-baseline-tests.txt` |
| RED (sau khi thêm 7 test trong `tests/invalid-input.api.test.js`, trước khi sửa code) | 33 | 26 | 7 | `evidence/03-red-tests.txt` |
| GREEN (sau khi sửa `server/index.js`) | 33 | 33 | 0 | `evidence/04-green-tests.txt` |
| Sau Refactor | 33 | 33 | 0 | `evidence/05-after-refactor-tests.txt` |

## 9. Tổng kết kết quả thực tế trước khi nộp

- Đã sửa đúng nguyên nhân gốc rễ tại `server/index.js` cho cả đặt lịch, hủy lịch, đổi giờ và lớp xử lý lỗi tổng của server.
- Toàn bộ 26 test ban đầu giữ nguyên PASS; 7 test mới cho dữ liệu hỏng đều FAIL ở giai đoạn RED và PASS toàn bộ (33/33) sau khi sửa và refactor.
- Kiểm chứng thực tế trên `npm run server`: 8/8 request lỗi trả HTTP `400` bằng tiếng Việt, không rò rỉ stack trace, server không bị tắt, và request đặt lịch hợp lệ tiếp theo trả HTTP `201` bình thường.
- Đầy đủ tài liệu nộp bài: `answers.md`, `ai-log.md`, thư mục `evidence/`.
- Đã kiểm tra `.gitignore` (loại trừ `node_modules/`, `dist/`, `server/data.db`) và không có file nhạy cảm (`.env`, API key, mật khẩu).
