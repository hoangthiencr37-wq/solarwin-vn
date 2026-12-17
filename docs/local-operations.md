# Vận hành Local Solarwin

## Phát triển và dữ liệu

- `data/site-seed.json` chứa nội dung nguồn, đường dẫn ảnh gốc và ánh xạ đến vị trí sử dụng. `npm run seed:local` áp dụng migration D1 và chỉ chạy đợt nhập ban đầu khi chưa có bản xuất bản. Ảnh nguồn tiếp tục nằm trong repo. Các lần xử lý và ghi ảnh dùng key theo checksum.
- Biên tập thay đổi bản nháp. Dùng **Xem bản nháp** để xem trên bố cục website. Staff có thể gửi duyệt. Admin có thể xuất bản hoặc quay lại bản xuất bản trước. Mục đã xóa mềm nằm trong **Thùng rác**. Ảnh đang được bản nháp hoặc bản công khai sử dụng phải được gỡ khỏi vị trí và xuất bản lại trước khi đưa vào thùng rác.
- Link báo giá hiển thị mặc định trên website. Khi API chưa trả mã yêu cầu từ D1, form giữ dữ liệu người dùng đã nhập trong phiên trang. Yêu cầu thật đã lưu xuất hiện trong **Yêu cầu báo giá**, nơi nhân viên có thể cập nhật trạng thái và xem lịch sử xử lý.
- Hạn mức bắt đầu là 250 MB cho ảnh, 10 MB và 30 megapixel cho file đầu vào trong trình duyệt, tối đa 12 ảnh mỗi lượt. Admin chuyển ảnh sang ba biến thể WebP. Backend áp dụng kích thước, kiểm cấu trúc WebP, checksum và hạn mức lưu trữ. Xóa mềm giữ dung lượng để có thể khôi phục.
- Trang công khai có ảnh nguồn và HTML tĩnh dự phòng. Cache trạng thái xuất bản có hạn ngắn. Sau khi thu hồi ảnh, yêu cầu ảnh động bị từ chối khi cache trạng thái hết hạn. Ảnh dự phòng vốn đã công khai cùng source cần được cập nhật qua một bản frontend sau khi Solarwin yêu cầu thu hồi vĩnh viễn.

## Sao lưu mã hóa và khôi phục

Đặt `SOLARWIN_BACKUP_PASSPHRASE` bằng mật khẩu riêng ít nhất 16 ký tự được giữ trong kho mật khẩu công ty. Lệnh sao lưu lấy SQL và manifest ảnh từ một snapshot đọc D1 Local, xuất các file KV thuộc manifest, rồi mã hóa gói bằng AES-256-GCM. Gói bỏ phiên đăng nhập Local và bộ đếm chống spam. Mật khẩu backup cần được giữ riêng với file.

```powershell
npm run backup:local -- .wrangler/solarwin-2026-12-17.swb
npm run restore:local -- .wrangler/solarwin-2026-12-17.swb restore-2026-12-17
```

Chọn đường dẫn xuất do công ty quản lý. Lệnh khôi phục chỉ ghi vào một thư mục `restore-*` mới dưới `.wrangler`. Dữ liệu cũ vẫn dùng được khi diễn tập thất bại. Công cụ kiểm tra tính xác thực của gói, checksum, quan hệ D1 và manifest biến thể. Dừng stack đang chạy trước khi nghiệm thu stack khôi phục trên cùng cổng.

```powershell
$env:SOLARWIN_LOCAL_STATE = '.wrangler/restore-2026-12-17'
npm run dev:all
Remove-Item Env:SOLARWIN_LOCAL_STATE
```

Kiểm tra ảnh trên cả hai route, một yêu cầu báo giá đã lưu, danh sách tài khoản và bản phát hành hiện tại. Giữ gói sao lưu mã hóa trên máy hoặc NAS công ty và một bản độc lập do công ty quản lý. Nếu máy chạy lịch sao lưu thường xuyên, kiểm tra ngày sao lưu gần nhất trong Admin. Ghi thời gian phục hồi thực tế sau diễn tập.

## Ranh giới Staging và Production

`workers/local/` là entry point Wrangler dành riêng cho máy cục bộ. Cấu hình Local dùng `--local`, loopback và ID mô phỏng. Adapter xác thực Local dùng cookie HttpOnly và tài khoản thử. Entry point `workers/admin/index.ts` chỉ sử dụng Cloudflare Access JWT, còn `workers/public/index.ts` chỉ xác minh báo giá qua Turnstile Siteverify. Local không cần thông tin đăng nhập Cloudflare.

Sau khi người dùng duyệt Local, Staging sẽ cần hostname, Access issuer/audience, Turnstile keys, D1 ID và KV namespace riêng. Production dùng một bộ khác do công ty sở hữu. Khi cấu hình Worker quản trị từ xa, phải áp dụng Access và MFA cho hostname Admin, tắt alias `workers.dev` và preview công khai, dùng bundle Admin được bảo vệ bởi Access và kiểm tra toàn bộ đường truy cập. Ngân sách vẫn là Workers Free, D1 Free, KV Free và Pages Free. Thiết lập sao lưu trên môi trường từ xa và kiểm thử Access/Turnstile thật thuộc mốc Staging đã được duyệt.
