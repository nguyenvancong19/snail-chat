# SnailChat – Tư vấn theo ngân sách

Bản chép đè dựa trên mã SnailChat đã có các bản vá huấn luyện, bộ nhớ, đơn nhiều món và gom tin nhắn. Hãy sao lưu mã và cơ sở dữ liệu, đối chiếu thay đổi riêng trên máy trước khi ghi đè. Giải nén vào thư mục cùng cấp compose.yaml.

```powershell
docker compose up -d --build api web
docker compose logs --tail=80 api web
```

API tự thêm cột JSONB bundle_quote vào inbox_messages lúc khởi động. Không xóa volume. Nếu cần quay lại, khôi phục các tệp cũ rồi build lại. Cột mới có thể giữ nguyên.

## Thiết lập

- Kênh bán hàng cần có Agent đã bật và tài liệu hướng dẫn. Giữ chế độ duyệt nếu cần kiểm tra nội dung trước khi gửi. Đặt hàng tự động cần quyền quản lý đơn, bật đặt hàng và Agent tự động.
- Danh mục Demo3 cũ dùng được trực tiếp. Trong Sửa sản phẩm có thể nhập Nhóm tư vấn và Mã mua kèm. Hai trường này dùng các dòng “Nhóm: Quần âu” và “Mua kèm: TL101, GN101” trong mô tả. Nếu nhập lại bằng Excel, giữ các dòng này trong cột description để giữ cấu hình. Dữ liệu nằm trong giới hạn 700 ký tự của mô tả.
- Cấu hình agent → Trợ lý huấn luyện → Tư vấn và bán hàng → Tư vấn theo ngân sách. Mặc định Cân bằng, tối đa 2 phương án, cho phép gợi ý bù tối đa 10% khi khách nói có thể linh động. Muốn thay đổi, tạo lại hướng dẫn bán hàng, thử và áp dụng. Tắt để dùng lại luồng cũ.
- Khi bật bộ nhớ, Agent lấy báo giá từ phản hồi gần nhất trong lịch sử được phép đọc của đúng khách và kênh. Nếu mất ngữ cảnh, hãy gửi lại yêu cầu. Chế độ trò chuyện thử không tạo đơn hoặc gửi tin thật.

## Kiểm tra

1. Gửi sát nhau “Tài chính của mình tầm 3tr đổ lại”, “Tư vấn áo quần với thắt lưng”, “Combo nào ưng ưng tí”. Đợi hết thời gian gom tin. Demo3 gốc có bộ 737.000đ và bộ 717.000đ, chưa tính vận chuyển.
2. Gửi “Bộ thứ hai”, “Đổi áo trắng”, “Bỏ thắt lưng”, “Thêm giày”, mỗi lần đợi phản hồi. Tổng lần lượt 717.000đ, 737.000đ, 578.000đ và 1.267.000đ.
3. Gửi “Chốt bộ này” để vào luồng đơn nháp. Kiểm tra số lượng và giá trước khi xác nhận. Nếu giá hoặc tồn kho thay đổi, kiểm tra lại trước khi tiếp tục.
4. Thử riêng “Combo sơ mi trắng quần âu đen thắt lưng 700k linh động” và “Combo sơ mi trắng quần âu đen thắt lưng không quá 700k”. Chỉ câu đầu được đề xuất bù thêm.
5. Chạy node --test tests/agent-bundles.test.mjs từ thư mục gốc trên Node 24 để kiểm tra logic.

## Phạm vi

Bản này dành cho tin nhắn riêng của Page bán hàng. Xếp hạng theo nhóm và từ khóa với số ứng viên giới hạn, không duyệt mọi tổ hợp. LLM hỗ trợ nhận diện nhóm khi chưa khớp, không tự đặt giá. Chưa lưu thuộc tính AI suy luận riêng cho từng biến thể. Tồn kho là cờ còn hàng theo mã. Yêu cầu size cụ thể cần nhân viên kiểm tra. Các cấu hình bán kèm không tự tạo ưu đãi. Hãy thử bằng kênh test trước khi bật tự động trên kênh thật.
