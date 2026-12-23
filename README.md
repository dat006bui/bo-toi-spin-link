# Spin Link CM (Android APK)

Ứng dụng Android nhận link Spin Coin Master hằng ngày:
- **Mở thẳng game Coin Master** khi bấm *Nhận ngay* (dùng Deep Link trực tiếp vào `com.moonactive.coinmaster`, không qua trình duyệt trung gian).
- **Cập nhật trong app (In-App Auto Update):** Tự kiểm tra phiên bản mới từ `feed/version.json`, hiển thị thông báo cập nhật, tải `.apk` có thanh tiến trình và gọi trình cài đặt ngay trong app.
- **Phục vụ nhiều người dùng & cập nhật link liên tục:** Hỗ trợ nguồn Cloud Feed (`feed/links.json`) tự động cập nhật mỗi 30 phút qua GitHub Actions miễn phí, kèm cơ chế dự phòng tải trực tiếp nếu chưa cấu hình GitHub.

## Cách bật Cloud Feed & Tự động cập nhật cho nhiều người dùng (Miễn phí 100%)

1. Tạo một repository **Public** trên GitHub (ví dụ: `YOUR_GITHUB_USER/spin-link-cm`) và đẩy toàn bộ thư mục này lên.
2. Mở `app/src/main/java/com/spinlink/cm/AppConfig.kt` và thay `YOUR_GITHUB_USER/spin-link-cm` bằng tên tài khoản/repo GitHub của bạn, sau đó build lại APK để gửi cho người dùng.
3. Vào tab **Actions** trên GitHub → bật workflow **Auto Update Coin Master Spin Links** (tự chạy mỗi 30 phút để cập nhật `feed/links.json` cho toàn bộ người dùng).
4. **Khi muốn phát hành bản cập nhật mới cho tất cả người dùng:**
   - Tăng `versionCode` và `versionName` trong `app/build.gradle.kts`, rồi build file APK mới.
   - Tạo một **Release** mới trên GitHub và đính kèm file `.apk`.
   - Cập nhật `versionCode`, `versionName`, `apkUrl`, `changelog` trong `feed/version.json` rồi push lên GitHub.
   - Mọi máy đang cài app sẽ tự nhận thông báo và cập nhật trực tiếp trong app!
