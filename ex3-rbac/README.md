# Ex3 Fullstack RBAC

## Chạy trên Windows

Cần Bun 1.4.4 và một cơ sở dữ liệu MongoDB cho bài tập. Dùng database riêng như it4409_rbac.

1. Mở PowerShell trong thư mục chứa README này và chuẩn bị backend.

   ```powershell
   Set-Location .\backend
   bun install --frozen-lockfile
   if (-not (Test-Path .env)) { Copy-Item .env.example .env }
   bun -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

2. Trong backend/.env, điền MONGODB_URI và dùng chuỗi vừa tạo cho JWT_SECRET. Với MongoDB cục bộ chạy cổng mặc định, URI mẫu là mongodb://127.0.0.1:27017/it4409_rbac.
3. Tạo dữ liệu mẫu và khởi động API.

   ```powershell
   bun seed.js
   bun server.js
   ```

4. Mở terminal thứ hai trong thư mục chứa README và chạy frontend.

   ```powershell
   bun --port=5500 ./frontend/index.html
   ```

5. Mở [frontend kết nối API](http://localhost:5500/?mode=api). Bản [demo dùng dữ liệu trong trình duyệt](http://localhost:5500/) phù hợp để thử giao diện trước khi bật backend.

## Tài khoản kiểm thử

| Vai trò | Email |
|---|---|
| super-admin | admin@example.com |
| user-manager | manager@example.com |
| auditor | auditor@example.com |
| member | member@example.com |

Bốn tài khoản mẫu dùng mật khẩu Demo@2026. Chỉ seed các tài khoản này vào cơ sở dữ liệu thử nghiệm. Seed có thể chạy lại và giữ các tài khoản đã tồn tại.

## Kiểm thử và chuẩn bị nộp

- Import Ex3-RBAC.postman_collection.json vào Postman và chạy toàn bộ collection theo thứ tự. Dùng database đã seed dữ liệu mẫu. T13, T15 và T17 gồm nhiều request để kiểm tra cả thao tác và trạng thái sau thao tác.
- Thư mục screenshots có ảnh giao diện của super-admin, auditor và member.
- Để nạp thông tin học viên theo đề, sao chép backend/seed.users.example.json thành backend/seed.users.json, điền dữ liệu đã được phép sử dụng và bật SEED_USERS_FILE trong .env. Nếu đổi email hoặc mật khẩu của bốn tài khoản kiểm thử, cập nhật biến tương ứng trong Postman. Giữ ít nhất một vai trò tro-giang được gán khi chạy T21.
- Giữ .env, seed.users.json và node_modules trên máy. Gói nộp chứa .env.example và mẫu dữ liệu giả để người chấm có thể cấu hình lại.

## Deploy bằng Git trên Netlify

1. Trong Netlify, chọn **Import an existing project**, kết nối repo GitHub và chọn nhánh cần triển khai.
2. Điền **Base directory** là `ex3-rbac`. File `netlify.toml` đặt lệnh cài dependency trong backend, thư mục publish là `frontend` và API chạy ở `/api/v1` qua Netlify Functions.
3. Để dùng API thật, khai báo `MONGODB_URI` và `JWT_SECRET` trong **Environment variables** cho Functions. Dùng database đã seed và cho phép máy chủ Netlify kết nối đến Atlas. Mở `?mode=api` để dùng API. Trang gốc chạy demo với dữ liệu mẫu.

Khi repo đã liên kết, Git push sẽ kích hoạt deploy theo nhánh được chọn.
