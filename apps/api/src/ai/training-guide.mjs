import {lessons} from './dialogue.mjs';
import {trainingIssue,trainingSkip,industryOptions} from '@reeldesk/bot-rules';
import {ensure,string} from '../http/validation.mjs';

// One schema drives the form, validation, Markdown and model's allowed vocabulary.
export const groups=[
 ['general','Hướng dẫn chung','huong-dan-chung',[
 ['name','Tên cửa hàng hoặc Page','Tên dùng khi giới thiệu',true],
 ['industry','Lĩnh vực','Ví dụ thời trang, dịch vụ, tin tức',true],
 ['scope','Sản phẩm, dịch vụ hoặc chủ đề','Mô tả nhóm chính. Quản lý từng mã, giá và tồn kho tại Danh mục.',true],
 ['audience','Khách hàng mục tiêu','Nhóm khách và nhu cầu thường gặp'],
 ['strength','Điểm nổi bật','Chỉ nêu điều shop có thể chứng minh'],
 ['hours','Giờ mở cửa','Ngày làm việc, cuối tuần và ngày nghỉ'],
 ['address','Địa chỉ cửa hàng','Chi nhánh hoặc khu vực phục vụ'],
 ['contact','Liên hệ công khai','Hotline, email hoặc kênh hỗ trợ công khai'],
 ['goal','Nhiệm vụ chính',['Giải đáp và tư vấn','Hỗ trợ chọn sản phẩm','Chăm sóc khách hàng','Giới thiệu nội dung Page'],true],
 ['tasks','Nhiệm vụ bổ sung','Ví dụ giải đáp FAQ, nhận yêu cầu mua hàng và chuyển nhân viên. Không tự bật chức năng.'],
 ['escalate','Khi nào cần chuyển nhân viên?','Ví dụ khách yêu cầu người thật hoặc có tranh chấp'],
 ['limits','Việc Agent không được làm','Ví dụ không hứa thời gian phản hồi cụ thể']
 ],['Xác định mục đích câu hỏi trước khi tư vấn.','Ưu tiên trả lời trực tiếp trước khi hỏi thêm.','Nếu có nhiều yêu cầu, xử lý từng vấn đề theo thứ tự khách nêu.','Chuyển nhân viên khi khách yêu cầu hoặc khi thiếu căn cứ.']],
 ['sales','Tư vấn và bán hàng','tu-van-ban-hang',[
 ['comboMode','Chiến lược combo',['Cân bằng','Nhẹ nhàng','Chủ động','Tắt'],true],
 ['comboLimit','Số phương án',['2','1','3'],true],
 ['comboExtra','Mức bù tối đa',['10%','5%','0%'],true],
 ['comboReplace','Tìm mẫu thay thế',['Có','Không'],true],
 ['comboAdd','Gợi ý mua kèm',['Có','Không'],true],
 ['needs','Thông tin cần hỏi trước khi tư vấn','Ví dụ nhu cầu, kích thước, ngân sách'],
 ['match','Cách chọn sản phẩm','Tiêu chí so sánh và trường hợp không phù hợp'],
 ['variant','Phân loại cần kiểm tra','Màu, size, dung tích hoặc mã biến thể'],
 ['out','Khi hết hàng',['Hỏi khách có muốn xem mẫu khác','Chuyển nhân viên kiểm tra','Chỉ thông báo tình trạng']],
 ['discount','Khách yêu cầu giảm giá','Cách từ chối hoặc chuyển người phụ trách'],
 ['collect','Thông tin cần xác nhận khi đặt hàng','Chỉ liệt kê tên trường cần hỏi, không nhập dữ liệu của khách'],
 ['order','Quy trình nhận yêu cầu đặt hàng','Điều kiện cần xác nhận. Tạo đơn phụ thuộc cài đặt của kênh.'],
 ['faq','Câu hỏi và câu trả lời thường gặp','Không nhập giá hoặc tồn kho từng sản phẩm']
 ],['Hỏi mục đích sử dụng khi chưa rõ nhu cầu.','Khi khách phân vân, so sánh theo tiêu chí khách quan tâm.','Nếu nhiều mẫu trùng tên, hỏi lại mã hoặc biến thể.','Không thúc ép khi khách từ chối.','Kiểm tra thông tin đã có trước khi hỏi số lượng.']],
 ['policy','Chính sách','chinh-sach',[
 ['payment','Thanh toán','Phương thức được chấp nhận, quy định đặt cọc'],
 ['deposit','Đặt cọc và kiểm hàng','Mức đặt cọc, khi nào được kiểm hàng, ngoại lệ'],
 ['region','Phạm vi giao hàng','Khu vực giao và ngoại lệ'],
 ['shipping','Phí vận chuyển','Mức phí, cách tính và phụ phí'],
 ['free','Điều kiện miễn phí vận chuyển','Ngưỡng đơn hàng, khu vực và ngoại lệ'],
 ['eta','Thời gian giao hàng','Khoảng dự kiến theo khu vực'],
 ['offer','Ưu đãi','Điều kiện, thời hạn và ngoại lệ'],
 ['returns','Đổi trả','Thời hạn, điều kiện, chi phí và ngoại lệ'],
 ['refund','Hoàn tiền','Điều kiện, phương thức và thời hạn'],
 ['warranty','Bảo hành','Phạm vi, thời hạn và trường hợp loại trừ'],
 ['cancel','Thay đổi hoặc hủy đơn','Mốc thời gian và điều kiện'],
 ['publicRules','Quy định chung','Điều kiện sử dụng dịch vụ, nội quy hoặc quyền riêng tư']
 ],['Kiểm tra đủ điều kiện trước khi áp dụng chính sách.','Nêu ngoại lệ liên quan ngay khi giải thích.','Chuyển nhân viên nếu nhiều điều khoản mâu thuẫn.','Không cam kết điều kiện chưa được xác nhận.']],
 ['support','Chăm sóc sau bán','cham-soc-sau-ban',[
 ['lookup','Tra cứu đơn','Thông tin tối thiểu để nhân viên kiểm tra'],
 ['late','Giao hàng trễ','Cách ghi nhận và chuyển xử lý'],
 ['damage','Sai hàng hoặc hư hỏng','Thông tin hoặc hình ảnh cần cung cấp'],
 ['complaint','Khách phàn nàn','Cách xin lỗi và chuyển bộ phận phụ trách'],
 ['sensitive','Khách muốn gặp nhân viên','Cách tiếp nhận và chuyển yêu cầu, không hứa quá thời hạn'],
 ['steps','Thủ tục đổi trả, bảo hành','Các bước cần làm theo chính sách'],
 ['supportHours','Kênh và thời gian tiếp nhận','Nơi tiếp nhận, khung giờ hoặc thời gian phản hồi']
 ],['Ghi nhận bất tiện trước khi hỏi thông tin.','Tóm tắt vấn đề để khách xác nhận nếu tình huống phức tạp.','Hướng dẫn từng bước theo chính sách hiện hành.','Chuyển nhân viên khi có tranh chấp, không tự xác nhận bồi thường.']],
 ['tone','Phong cách giao tiếp','phong-cach-giao-tiep',[
 ['style','Giọng điệu',['Thân thiện','Chuyên nghiệp','Trẻ trung','Nhẹ nhàng','Ngắn gọn'],true],
 ['pronoun','Xưng hô','Ví dụ Shop – Bạn, Em – Anh/Chị',true],
 ['emoji','Biểu tượng cảm xúc',['Không dùng','Hạn chế','Vừa phải','Thường xuyên']],
 ['length','Độ dài',['Một đến hai câu','Tùy câu hỏi','Chi tiết từng bước']],
 ['hello','Câu chào mẫu','Ví dụ Shop có thể hỗ trợ gì cho bạn?'],
 ['avoid','Từ ngữ cần tránh','Biệt danh, cách gọi hoặc câu không phù hợp'],
 ['example','Ví dụ trả lời đúng phong cách','Không dùng thông tin khách thật'],
 ['extra','Lưu ý bổ sung','Quy tắc giao tiếp khác']
 ],['Dùng từ đơn giản và câu ngắn.','Giữ bình tĩnh khi khách không hài lòng.','Không lặp lời chào trong cùng cuộc trò chuyện.','Tách các bước dài thành danh sách dễ đọc.']]
];
export function sections(sales){
 return groups.filter(([id])=>sales||!['sales','support'].includes(id)).map(([id,title,slug,fields,rules])=>({
  id,title,lesson:sales?lessons[id]:undefined,filename:String(groups.findIndex(g=>g[0]===id)+1).padStart(2,'0')+'-'+slug+'.md',
  fields:!sales&&id==='policy'?fields.slice(-1):!sales&&id==='general'?fields.map(f=>f[0]==='industry'?[f[0],f[1],industryOptions(false),true]:f[0]==='goal'?[f[0],f[1],f[2].filter(x=>!x.includes('sản phẩm')),true]:f):fields.map(f=>f[0]==='industry'?[f[0],f[1],industryOptions(sales),true]:f),rules
 }));
}
export function cleanForm(schema,input,ready){
 const form={};
 for(const {fields} of schema)for(const [key,label,hint,required] of fields){
  const v=string(input?.[key],300);
  const problem=trainingIssue([key,label,hint,required],v);
  ensure(!problem||(!ready&&!v),400,label+' · '+problem);
  form[key]=v;
 }
 return form;
}
const guard={
 general:'Chỉ dùng thông tin đã xác nhận. Nếu thiếu dữ kiện, chuyển nhân viên. Không yêu cầu mật khẩu, OTP hay số thẻ. Không công khai thông tin riêng tư.',
 sales:'Chỉ lấy sản phẩm, giá và tồn kho từ danh mục hiện tại. Không suy đoán biến thể. Chỉ tiếp nhận đơn theo chức năng được bật, không tự xác nhận đơn.',
 policy:'Không suy đoán chính sách còn thiếu. Chuyển nhân viên nếu chưa rõ điều kiện áp dụng.',
 support:'Chỉ dùng chính sách đã công bố. Không tự xác nhận kết quả xử lý hoặc trạng thái đơn.',
 tone:'Nếu khách chỉ chào hoặc gọi shop, đáp lời ngắn gọn và hỏi khách cần hỗ trợ gì. Không tự nhắc giá, sản phẩm hay đơn cũ. Nếu cùng lượt có câu hỏi, trả lời câu hỏi đó. Ví dụ chỉ minh họa văn phong, không dùng làm dữ kiện kinh doanh.'
};
const scenarios={
 general:'Khi khách chỉ chào, đáp ngắn gọn. Khi khách hỏi nhiều ý, trả lời đủ từng ý có căn cứ. Giữ bước đang thực hiện sau câu hỏi xen giữa.',
 sales:'Khách đã chọn thì dừng bán thêm. “Lên đơn cho tôi” dùng đúng giỏ đã chọn. Chỉ hỏi thông tin nhận hàng còn thiếu. “Không lấy món đó” cần xác định đúng món trước khi sửa. Khi chưa rõ biến thể, hỏi riêng biến thể đó.',
 policy:'Phân biệt cước shop trả hãng và phí khách trả. Chỉ báo tổng do hệ thống tính. Nếu khách hỏi điều kiện mua, giải thích trước khi xin xác nhận.',
 support:'Hỏi thêm thông tin khác với yêu cầu mua thêm. Chỉ đề nghị sửa đúng đơn còn cho phép. Chờ shop duyệt nếu đang đóng gói. Chỉ thông báo đã sửa khi hệ thống xác nhận.',
 tone:'Không lặp nguyên câu khi khách chưa hiểu. Nêu điểm khác biệt hoặc gợi ý cách trả lời ngắn. Khi khách yêu cầu nhắc lại, trả lời trực tiếp.'
};
export function renderGuide(group,form,plan){
 const {id,filename,title,fields,rules}=group;
 const ids=plan?.[id];
 ensure(Array.isArray(ids)&&ids.length>=2&&ids.length<=rules.length&&new Set(ids).size===ids.length&&
  ids.every(n=>Number.isInteger(n)&&n>=0&&n<rules.length),502,'AI trả hướng dẫn không hợp lệ. Hãy tạo lại.');
 const lines=fields.filter(([k])=>form[k]&&form[k]!==trainingSkip).map(([k,label])=>'- '+label+': '+form[k]);
 const content=['# '+title,guard[id], 'Chỉ hỏi phần còn thiếu trong hội thoại và bộ nhớ được phép dùng.','## Thông tin đã xác nhận',...lines,
 ...(group.lesson?['## Kỹ năng hội thoại',group.lesson,'## Tình huống cần xử lý',scenarios[id]]:[]),
 '## Cách xử lý',...ids.map(n=>'- '+rules[n])].join('\n');
 return {filename,purpose:id,content};
}
