# SnailChat • Hội thoại bán hàng

## Cài đặt

Bản vá dành cho cây mã đã có Cart Recovery, bộ nhớ, gom tin, vận chuyển, ảnh và trợ lý huấn luyện. Sao lưu trước khi chép đè. Nếu đang phát triển song song, gộp thay đổi theo từng tệp. Giải nén ở cùng cấp với compose.yaml. Không cần xóa dữ liệu hoặc chạy migration.

```powershell
docker compose up -d --build --force-recreate api web
docker compose exec -T api node --input-type=module -e "import {lessons} from './dist/ai/dialogue.mjs'; console.log(Object.keys(lessons))"
docker compose exec -T api grep -n dialogueInstruction dist/ai/sales-agent.mjs
```

Cần thấy general, sales, policy, support, tone và dòng sử dụng dialogueInstruction. Nếu dùng worker độc lập, cập nhật cả tiến trình xử lý tin nhắn dùng cùng mã. Để hoàn tác, khôi phục tệp đã sao lưu và build lại. Nếu đã thay tài liệu, khôi phục thêm phiên bản tài liệu trong trợ lý.

## Phạm vi

- Messenger của Page bán hàng bật Agent hợp nhất. Mô hình đọc mục tiêu, dữ kiện, hướng dẫn và tin hiện tại, trả thêm ý định trong cùng lần sinh lời thoại. Khi có bộ gợi ý mới, mô hình có thể chọn công cụ đề xuất. Công cụ tính tổng lấy giỏ đã chọn và tra lại danh mục. Không cho mô hình tự đặt giá.
- Vẫn dùng các nhánh chuyên biệt cho lời chào, ảnh, phí giao, giỏ liệt kê rõ, tiếp tục combo và nghiệp vụ đơn. Bộ phân tích từ khóa còn hoạt động ở các nhánh đó. Không huấn luyện lại trọng số mô hình.
- Sau 30 phút không tương tác, không tự dùng giỏ trước đó. Loại phản hồi cũ và mã gợi ý quá 30 phút khỏi ngữ cảnh lời thoại. Tin khách, thông tin sở thích, ghi chú và tóm tắt vẫn theo cấu hình bộ nhớ. Không xóa lịch sử.
- Khi lời thoại bị từ chối hoặc lặp, cho tối đa hai lần sửa. Mỗi lần đều kiểm tra lại. Không chuyển bản sửa thành lệnh mua. Nếu mô hình nhận ra khách mới thăm dò nhưng vẫn trả lời sai, hỏi nhu cầu. Giá chưa xác minh, yêu cầu gặp người thật hoặc ca không giải quyết được vẫn có thể cần nhân viên. Thử lại có thể phát sinh chi phí và độ trễ. Giới hạn này áp dụng cho soạn lời thoại, không gồm phân nhóm sản phẩm.
- Không đổi bảng dữ liệu, phép tính vận chuyển, khóa kho, cơ chế gửi ảnh hay tiếp quản. Không tự gửi lại tin cũ.

## Huấn luyện và kiểm chứng

Hướng dẫn chung có hiệu lực ngay khi cập nhật API. Năm tệp cũ không bị ghi đè. Muốn đưa bài học vào Markdown, mở trợ lý, đọc mục kỹ năng, tạo lại tài liệu, xem lại phần chỉnh tay trước khi áp dụng. Các nút thử chỉ điền nội dung vào ô soạn.

1. Thử “Tôi muốn mua hàng” sau một báo giá cũ. Mong đợi hỏi nhu cầu, không báo lại giá cũ.
2. Yêu cầu phối đồ theo ngân sách. Sau đó chỉ chọn ba món. Mong đợi tách gợi ý khỏi giỏ thật, hỏi màu nếu còn nhiều mã, không cộng áo polo.
3. Hỏi lại tổng bằng câu tự nhiên. Đối chiếu giá hiện hành, số lượng, size, phí. Không tạo đơn khi chỉ hỏi giá.
4. Kiểm tra riêng trên Page thử trước khi triển khai rộng. Trò chuyện thử dùng tối đa tám lượt mô phỏng, không mô phỏng thời gian nghỉ dài, hàng đợi hay gửi Meta thật.

Có thể chạy kiểm thử kèm theo tại thư mục dự án với Node 24 và dependencies đã cài.

```powershell
npm run build --workspace @reeldesk/api
node --test tests/dialogue.test.mjs
```

Kiểm thử cục bộ dùng phản hồi mô hình giả lập. Không dùng kết quả này để suy ra tỷ lệ hiểu đúng ngoài thực tế. Chưa truy cập máy chủ thật hoặc tài khoản Meta của shop.
