# Backend Cloudflare Solarwin

## Kiến trúc và môi trường

```mermaid
flowchart LR
    Pages["Website trên Cloudflare Pages"] --> Public["Worker Public"]
    Preview["Website và Admin Local"] --> Bridge["Proxy loopback của Vite"]
    Bridge --> Public
    Bridge --> Access["Cloudflare Access + MFA"]
    Access --> Admin["Worker Admin"]
    Public --> D1["D1 của môi trường"]
    Admin --> D1
    Public --> KV["KV của môi trường"]
    Admin --> KV
    Public --> Turnstile["Turnstile Siteverify"]
```

| Môi trường | Backend | Đăng nhập và chống spam |
|---|---|---|
| Local | Wrangler Local, D1/KV mô phỏng và lưu bền vững. | Tài khoản thử và challenge offline. |
| Staging | `api-staging.solarwin.com.vn`, `media-staging.solarwin.com.vn`, `admin-staging.solarwin.com.vn`. | Access app Staging, chính sách MFA qua IdP công ty, Turnstile widget Staging có hostname `127.0.0.1`. |
| Production | `api.solarwin.com.vn`, `media.solarwin.com.vn`, `admin.solarwin.com.vn`. | Access app, MFA, Turnstile widget, JWT audience và secret Production tách riêng. |

`src/` chứa website, `admin/` chứa Admin, `workers/public` và `workers/admin` là entry point cloud. `workers/local/` chỉ dùng cho mô phỏng. `data/site-seed.json` chứa ánh xạ dữ liệu nguồn. Deploy Workers độc lập với Pages và Admin. Hostname công khai chỉ nhận nội dung đã xuất bản, media hoặc báo giá theo từng đích. Hostname Admin kiểm tra Access JWT, tài khoản đang hoạt động và quyền chức năng.

## API và cơ sở dữ liệu

| API | Quyền và mục đích |
|---|---|
| `GET /health`, `GET /v1/site`, `GET/HEAD /images/:id/:size` | Health trên hostname API kiểm tra bản xuất bản và ảnh KV. Nội dung dùng ETag, ảnh chỉ hiển thị khi thuộc bản công khai. |
| `POST /v1/quote-requests` | Public với origin chính xác, Turnstile, giới hạn theo IP và toàn hệ thống, khóa chống ghi trùng. |
| `/api/admin/me`, `/api/admin/health`, `/api/admin/overview` | Tài khoản đang hoạt động. |
| `/api/admin/content`, `/content/:id/move`, `/content/:id/revisions`, `/preview`, `/submit` | CRUD bản nháp theo mẫu, thay đổi thứ tự, xem trước, gửi duyệt và xem lịch sử. Đường dẫn trong bảng sau tiền tố `/api/admin`. |
| `/publish`, `/releases`, `/releases/:id/restore`, `/trash`, `/audit-events` | Admin hoặc Super Admin. Tài khoản Staff không có quyền xuất bản. |
| `/media`, `/media/uploads`, `/media/:id/preview/:size` | Thư viện, upload và xem trước ảnh riêng. Super Admin có thêm `/media/recover-pending` và xóa vĩnh viễn ảnh trong thùng rác đủ điều kiện. |
| `/quote-requests`, `/quote-requests/:id`, `/quote-requests/:id/status` | Nhân viên được cấp Access và có tài khoản Admin ứng dụng. Xem và xử lý báo giá. |
| `/users`, `/users/:id`, `/backups` | Super Admin. Tài khoản được cấp bằng email đã được duyệt trong Access. Đổi tên, đổi quyền, khóa, mở khóa và theo dõi lần backup. |

`db/migrations/0001_cms.sql` định nghĩa nhóm bảng tài khoản, nội dung, phiên bản, xuất bản, media, báo giá, nhật ký và backup. `0002_operations.sql` thêm phiên bản sửa tài khoản, checksum biến thể, index, trạng thái xử lý upload và trigger giữ Super Admin cuối cùng. Các phiên bản sửa và trạng thái báo giá dùng optimistic concurrency. Mỗi ảnh lấy SHA-256 của bản WebP full làm ID. Ảnh ban đầu được tạo lại từ file gốc trong repo. Upload trên Admin giữ master WebP tối ưu và hai bản thu nhỏ. File gốc người dùng chọn có thể tiếp tục được lưu ngoài KV theo quy trình tài liệu công ty.

## Chuẩn bị tài nguyên sau khi có duyệt

1. Dùng account do công ty quản lý, kiểm tra Workers Free, Zero Trust Free và quyền trên zone. Tạo D1 tên `solarwin-staging` và namespace KV riêng. Tạo Production sau khi có phê duyệt riêng. Lưu ID khác nhau cho hai môi trường.
2. Cấu hình Access app riêng cho từng hostname Admin và audience tương ứng. Dùng policy theo danh tính công ty bắt buộc MFA, khóa đường đăng ký và giới hạn phiên. Thêm tài khoản trong Admin chỉ cấp quyền ở D1, người đó vẫn cần được Access cho phép. Khi nghỉ việc, khóa trong Admin và thu hồi phiên hoặc quyền bên IdP/Access.
3. Tạo widget Turnstile Free riêng. Widget Staging dùng bởi ứng dụng Local nên cần hostname `127.0.0.1`. Widget Production dùng `solarwin.com.vn`. Xác nhận action `quote-request` và hostname thực tế nhận từ Siteverify. Secret sử dụng Worker secrets.
4. Sao chép [mẫu thông tin tài nguyên](../workers/cloud-targets.example.json) thành `.wrangler/cloud-targets.json`. Điền account ID, D1 ID, KV ID, issuer và audience. Hai Workers của một môi trường chia sẻ đúng một cặp D1/KV. Công cụ kiểm tra ID và chỉ thiết lập các hostname cố định của môi trường đã chọn. Custom domains của Worker được gắn khi lệnh deploy được duyệt chạy. DNS của website Pages phải giữ nguyên.
5. Cấp token Cloudflare theo quyền cần dùng. Tách operator triển khai Worker và thao tác domain với operator chỉ đọc backup khi có thể. Token qua biến môi trường (`CLOUDFLARE_API_TOKEN`), giữ secret trong kho mật khẩu công ty. Riêng môi trường `staging` có thể dùng phiên OAuth từ `npx wrangler login` khi đặt rõ `SOLARWIN_ALLOW_WRANGLER_OAUTH=1` (môi trường `production` vẫn bắt buộc `CLOUDFLARE_API_TOKEN`). Đặt `SOLARWIN_APPROVED_TARGET` trùng tên môi trường và `SOLARWIN_FREE_PLAN_CONFIRMED=1` sau khi duyệt và xác nhận gói.

## Lệnh kiểm tra và triển khai riêng Backend

Hai lệnh dry-run dưới đây chỉ sinh cấu hình mô phỏng và đóng gói Worker. Có chốt kiểm tra bundle để loại entry points xác thực Local và tài khoản thử.

```powershell
npm run backend:cloud -- dry-run staging
npm run backend:cloud -- dry-run production
```

Sau khi Staging được phê duyệt và tài nguyên đã có, các bước tương ứng là:

```powershell
npm run backend:cloud -- plan staging
npm run backend:cloud -- migrate staging
npm run backend:cloud -- seed staging
npm run backend:cloud -- bootstrap staging
npm run backend:cloud -- deploy staging public
npm run backend:cloud -- secrets staging
npm run backend:cloud -- deploy staging admin
```

Đặt `SOLARWIN_SUPER_ADMIN_EMAIL` và `SOLARWIN_SUPER_ADMIN_NAME` vào phiên terminal trước bootstrap. Script chỉ tạo bản ghi đầu tiên trên database chưa có tài khoản và ghi nhật ký. Dùng email đã được phê duyệt. Trước deploy Admin, xác nhận app Access và MFA đã được bảo vệ đúng bằng `SOLARWIN_ACCESS_POLICY_CONFIRMED=1`. Đặt `SOLARWIN_TURNSTILE_SECRET` và `SOLARWIN_RATE_SECRET` để ghi secret Public sau khi Worker đã tồn tại. Dùng RATE_SECRET ngẫu nhiên. Deploy Public khi Turnstile chưa có secret vẫn từ chối form. Sau seed, script đối chiếu số lượng nội dung/media và checksum KV. Bản nguồn không có báo giá, tài khoản thử hay nhật ký thử.

Production dùng cùng quy trình với đối số `production`, chỉ sau một phê duyệt Production riêng. Sau deploy kiểm tra `https://api-staging.solarwin.com.vn/health`, API nội dung và một ảnh công khai. Các URL `workers.dev` và version previews phải bị tắt trên dashboard. Kiểm tra URL Admin trên hostname sai, không có phiên, phiên sai audience, Staff gọi API xuất bản và tài khoản đã bị khóa.

## Website và Admin Local kết nối Staging

1. Dừng phiên `npm run dev:all` ở cổng 3000 và 3001. Đăng nhập Access bằng tài khoản đã được cấp. Cài cloudflared theo quy trình của công ty nếu cần.
2. Giữ token phiên MFA trong terminal, không đưa vào biến `VITE_*`, source, log hoặc file gửi đi.

```powershell
cloudflared access login https://admin-staging.solarwin.com.vn
$env:SOLARWIN_STAGING_ACCESS_TOKEN = (& cloudflared access token -app=https://admin-staging.solarwin.com.vn).Trim()
$env:VITE_TURNSTILE_SITE_KEY = '<site key công khai của Staging>'
npm run dev:staging
```

3. Mở `http://127.0.0.1:3000` và `http://127.0.0.1:3001`. Proxy Vite giữ Access token ở tiến trình Admin. Nó gửi token người dùng qua HTTPS đến đúng hostname Staging, từ chối origin ngoài loopback, bỏ client-supplied credentials và ngăn chuyển hướng sang đích khác. Website preview bản nháp qua proxy Admin Local. Logout xóa phiên trong proxy Admin. Khi token hết hạn, đăng nhập Access lại và khởi động lại.
4. Khi quay lại Local, dừng tiến trình và chạy `npm run dev:all`. Local không nạp tài nguyên hoặc thông tin xác thực cloud. `dev:staging` chỉ chạy frontend/Admin, không seed dữ liệu hoặc chạy Worker Local.

## Backup, khôi phục, quota và rollback

- Backup từ môi trường đã duyệt: `npm run backend:cloud -- backup staging E:/Solarwin-backups/staging.swb`. Đặt `SOLARWIN_BACKUP_PASSPHRASE` trong terminal, lưu gói mã hóa ở máy/NAS công ty. Script xuất SQL D1 và đối chiếu từng checksum KV. Nếu manifest ảnh thay đổi trong khi chạy, thử lại trong khoảng ít thao tác. Lệnh ghi kết quả thành công vào màn hình Sao lưu.
- Khôi phục: tạo D1 trống tên `solarwin-staging-restore` và namespace KV trống tách khỏi active, đặt đường dẫn file ID restore vào `SOLARWIN_RESTORE_TARGET_CONFIG`. Chạy `npm run backend:cloud -- restore staging E:/Solarwin-backups/staging.swb`. Công cụ từ chối chuyển backup giữa môi trường, đích D1/KV cũ, gói sai checksum và tài nguyên có dữ liệu. Xác minh trên các bindings phục hồi trước khi phê duyệt chuyển traffic. Giữ bindings cũ cho rollback. Với D1 Free, Time Travel là một tùy chọn phục hồi riêng cho database, không thay thế bản sao KV.
- Rollback nội dung trong Admin dùng release trước. Rollback code dùng `npm run backend:cloud -- rollback staging public <worker-version-id>` hoặc `admin`. Migration dữ liệu phải tương thích với phiên bản Worker dự kiến rollback. Rollback code không đảo migration D1.
- Ngân sách dịch vụ tăng thêm **0 đồng/tháng** với các gói Free. Workers Free có 100.000 request/ngày/account và 10 ms CPU/request. D1 Free có 5 triệu hàng đọc/ngày, 100.000 hàng ghi/ngày và 500 MB/database. KV Free có 100.000 lượt đọc, 1.000 lượt ghi/ngày và 1 GB lưu trữ/account. Access Free tối đa 50 người, Turnstile Free dùng widget trong hạn mức. Dung lượng và lượt tải ảnh ứng dụng tính từ D1, số đọc/ghi thực tế toàn account theo dashboard Cloudflare. Ứng dụng chặn ở 250 MB và tối đa 200 lượt thử upload/ngày. Không nâng gói khi chạm giới hạn.
- Pages giữ HTML, nội dung và ảnh tĩnh dự phòng. Khi snapshot động gặp lỗi, giao diện trở lại bản tĩnh. Báo giá hiển thị lỗi để người dùng thử lại hoặc dùng hotline. Kiểm CPU Free thực tế, tỷ lệ cache hit, độ trễ KV, các chế độ lỗi của Access và Turnstile ở Staging trước khi duyệt Production.

[Workers Free](https://developers.cloudflare.com/workers/platform/limits/) · [D1 Free](https://developers.cloudflare.com/d1/platform/pricing/) · [KV Free](https://developers.cloudflare.com/kv/platform/pricing/) · [Access](https://www.cloudflare.com/plans/zero-trust-services/) · [Turnstile](https://developers.cloudflare.com/turnstile/plans/) · [Access CLI](https://developers.cloudflare.com/cloudflare-one/access-controls/authenticate-agents/)

## Checklist trước khi chuyển lưu lượng

- [ ] Công ty nắm quyền tài nguyên, token vận hành được cấp quyền tối thiểu và đã xác nhận gói Free.
- [ ] Hai môi trường có ID D1/KV, Access audience và Turnstile secret riêng. Kiểm chứng workers.dev và preview đã tắt.
- [ ] Seed khớp số lượng và checksum, không có tài khoản thử hay dữ liệu nghiệp vụ thử.
- [ ] Super Admin công ty đăng nhập qua Access + MFA. Kiểm thử khóa tài khoản và quyền của Staff/Admin qua API trực tiếp.
- [ ] Website và Admin Local chạy được qua Staging với widget Turnstile Staging, chỉ nhận origin đã cấu hình.
- [ ] Đã đo quota/CPU và cache ở edge. Đã diễn tập backup truy cập được, phục hồi vào đích riêng và rollback một Worker.
- [ ] Có phê duyệt riêng trước khi thay binding, domain hoặc deployment của Production.
