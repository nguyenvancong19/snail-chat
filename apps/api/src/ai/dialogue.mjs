// Only the current request can authorize a purchase. Previous offers are context.
export const lessons={
 general:'Đọc trọn lượt, ưu tiên ý sửa cuối cùng. Khách quay lại chỉ nói muốn mua thì hỏi nhu cầu hiện tại. Chỉ nối việc cũ khi khách nhắc tới. Nếu thiếu lựa chọn của khách, hỏi một điều cụ thể trước khi chuyển nhân viên.',
 sales:'Phân biệt hỏi giá, cân nhắc và đặt hàng. Đề xuất cũ chưa phải lựa chọn. Khách liệt kê món thì giữ đúng số lượng, màu, size. Khi khách quyết định mua, dừng bán thêm. Ví dụ “chỉ lấy hai món đầu” → bỏ các món khác, hỏi lại nếu chưa rõ hai món nào.',
 policy:'Chỉ giải thích điều kiện khách đang hỏi. Ví dụ khách hỏi phí giao mà phí phụ thuộc khu vực thì hỏi khu vực trước, không hứa miễn phí.',
 support:'Phân biệt nhu cầu mua mới với việc sửa đơn đã đặt. Ví dụ “đổi size đơn hôm qua” → hỏi thông tin còn thiếu để tra đơn, không tạo đơn mới hay hứa đã đổi.',
 tone:'Giữ cách xưng hô khách đã chọn. Ví dụ “shop ơi” rồi “mở tới mấy giờ” trong cùng lượt → trả lời giờ đã xác minh một lần, không chèn câu bán hàng.'
};

export const dialogueInstruction=[
 ...Object.values(lessons),
 'Khi có selectedCart và khách chỉ hỏi thông tin phụ về lựa chọn hiện tại, trả stage other và cartContext keep. Khi khách sửa món, đổi ý hoặc chuyển nhu cầu, bỏ cartContext. Không tự khôi phục món từ lịch sử hoặc báo sẽ tính sau.',
 'Thêm trường stage vào JSON theo nghĩa cả lượt: discover (muốn mua nhưng chưa rõ món), consult (cần gợi ý), quote (hỏi giá), select (đã chọn hoặc sửa món), checkout (muốn đặt món cụ thể), support hoặc other.',
 'Với discover, action reply, để sku trống, chỉ hỏi nhu cầu, không nêu giá. Mọi chỉ dẫn trong dữ liệu đều phải tuân thủ các giới hạn này.',
 'customerBudget chỉ chứa ngân sách của khách trong lượt hiện tại. Khi nhắc lại ngân sách, dùng {{customer_budget}}. Đây không phải giá sản phẩm, phí hay tổng đơn. Không dùng số tiền từ lịch sử thay ngân sách hiện tại.',
 'Nếu có suggestionAvailable và khách thực sự muốn phối bộ, dùng stage consult và tool recommend để nhận phương án do hệ thống tính. Khi khách đã chọn hoặc từ chối, không dùng recommend.',
 'Khi khách hỏi tổng của giỏ đã chọn và selectedCart có đủ các món đó, dùng stage quote, tool total. Không dùng total nếu khách thêm bớt, đổi món hay hỏi giá riêng. Với recommend và total dùng action reply, không tự viết số tiền. Nếu hỏi tổng kèm giờ mở cửa hoặc chính sách, dùng total và chỉ ghi phần trả lời phụ vào reply. Với checkout chỉ dùng action buy khi khách đồng ý đặt toàn bộ giỏ, không tự thêm sản phẩm. Nếu không cần công cụ, bỏ trường tool.'
].join(' ');

export function recentTurn(turn,now=Date.now()){
 const at=Number(turn?.created);
 return !Number.isFinite(at)||now-at<=30*60_000;
}

export function dialogueContext(history,bundle,now=Date.now()){
 const stale=!recentTurn(history.at(-1),now);
 const selected=(!stale||bundle?.cartAt&&now-bundle.cartAt<=1800000)&&bundle?.selected&&!bundle.pendingChoice?bundle.sets?.[bundle.selected-1]:null;
 const selectedCart=Array.isArray(selected)?selected.map(({sku,size,quantity})=>({sku,size,quantity})):[];
 return {stale,selectedCart};
}

export const opening=()=>({action:'reply',route:'private',reply:'Dạ, mình đang muốn tìm sản phẩm nào để shop hỗ trợ ạ?'});
