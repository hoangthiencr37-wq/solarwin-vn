# Solarwin

Website điện mặt trời và hệ quản trị nội dung Solarwin. Website dùng React, TanStack Start và Vite. Admin kết nối hai Cloudflare Workers viết bằng Hono, lưu nội dung và báo giá trong D1, lưu biến thể WebP trong KV. Bản phát triển Local dùng Wrangler và Miniflare.

## Chạy Local

Yêu cầu Node.js 22 trở lên. Dùng Bun để cài theo lockfile. Các lệnh npm bên dưới chỉ gọi script của dự án.

```powershell
bun install --frozen-lockfile
npm run dev:all
```

| Dịch vụ | Địa chỉ |
| --- | --- |
| Website | http://127.0.0.1:3000/ |
| Vật tư | http://127.0.0.1:3000/vat-tu |
| Admin | http://127.0.0.1:3001/ |
| API Local | http://127.0.0.1:8787/health |

Lần đầu chạy, script nạp nội dung và ảnh từ source vào D1 và KV Local. Trạng thái nằm dưới `.wrangler/solarwin-local`. Các lần chạy sau giữ dữ liệu đã sửa, các yêu cầu báo giá, phiên bản xuất bản và thư viện ảnh. Dừng cả stack bằng Ctrl+C.

| Vai trò | Email | Mật khẩu Local |
| --- | --- | --- |
| Super Admin | `super@solarwin.test` | `Solarwin-Local-Super-2026` |
| Admin | `admin@solarwin.test` | `Solarwin-Local-Admin-2026` |
| Staff | `staff@solarwin.test` | `Solarwin-Local-Staff-2026` |

Ba tài khoản trên chỉ dành cho bộ seed Local. Dùng **Xem bản nháp** khi đã đăng nhập Admin. Sau khi bấm **Xuất bản**, tải lại website để nhận bản mới khi cache hết hạn. Form báo giá Local dùng trình xác minh chống spam mô phỏng, ghi bản tiếp nhận thật vào D1 Local.

## Kiểm tra

```powershell
npm run typecheck
npm run build
npm run build:admin
npm run test:local
```

Playwright dùng Chrome cài sẵn trên Windows khi có. Trên máy khác có thể cài Chromium của Playwright hoặc đặt `SOLARWIN_CHROME` trỏ đến trình duyệt. Bộ test tự chạy stack trên cổng riêng và ghi dữ liệu vào một thư mục QA độc lập. Build công khai kiểm tra HTML có nội dung và canonical ở cả hai route.

Xem [hướng dẫn sao lưu, khôi phục và bàn giao](docs/local-operations.md).
Xem [cấu hình, checklist và lệnh triển khai Backend độc lập](docs/backend-cloud.md).
