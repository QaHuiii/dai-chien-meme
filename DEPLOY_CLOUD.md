# Đưa Đại Chiến Meme lên mạng 24/7 (KHÔNG cần mở máy tính)

Vì game có **PK Online thời gian thực (WebSocket)**, cách miễn phí & dễ nhất để ai cũng vào được bằng **4G / Wi-Fi bất kỳ 24/7** là deploy lên **Render.com** (tự động có sẵn `https://` + `wss://`, máy chủ đặt tại **Singapore** nên ping về Việt Nam rất thấp).

---

## Cách nhanh nhất — Render.com (Miễn phí, không cần thẻ)

### Bước 1: Đẩy code lên GitHub
1. Đăng nhập https://github.com → bấm **New repository** (tạo repo tên `dai-chien-meme`, để **Public**).
2. Upload toàn bộ thư mục game (`index.html`, `manifest.json`, `package.json`, `render.yaml`, `Dockerfile`, `css/`, `js/`, `server/`, `assets/`).
   - *Mẹo gọn nhẹ (chỉ ~55MB thay vì 92MB):* bỏ qua thư mục `tools/`, `assets/characters/*/frames/`, file `*.rar`, `*.bat`, `assets/ui/raw_buttons.jpg`.

### Bước 2: Deploy lên Render.com
1. Đăng nhập https://render.com bằng tài khoản GitHub vừa dùng.
2. Bấm **New +** → chọn **Blueprint** (tự đọc file `render.yaml` đã cấu hình sẵn!)
   - *(Hoặc chọn **Web Service** → chọn repo `dai-chien-meme` → Runtime: `Node`, Region: `Singapore`, Build Command: để trống, Start Command: `node server/server.js`, Plan: `Free`).*
3. Bấm **Apply / Create Web Service** → chờ ~1 phút build xong!

### Bước 3: Lấy link cố định chơi vĩnh viễn
- Render sẽ cấp cho bạn 1 link cố định dạng:
  `https://dai-chien-meme.onrender.com`
- Link này hỗ trợ sẵn **HTTPS + WebSocket (`wss://`)**, tối ưu full màn hình & phím cảm ứng điện thoại — gửi cho bạn bè chơi **24/7 kể cả khi bạn tắt máy tính**!

> **Lưu ý gói Free của Render:** Nếu không có ai vào trong **15 phút**, server sẽ tạm ngủ; lần mở đầu tiên sau đó sẽ mất khoảng **30–50 giây** để tự đánh thức lại, sau đó chơi mượt bình thường. Muốn không bao giờ ngủ, có thể nâng cấp gói trả phí hoặc dùng VPS theo `DEPLOY_VPS.md`.

---

## Lựa chọn thay thế khác
- **Railway.app** / **Fly.io** / **Koyeb**: đã kèm sẵn `Dockerfile` tối ưu, chỉ cần chọn repo là tự chạy ngay.
