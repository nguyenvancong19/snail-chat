const labels={
 praise:'Lời khen', criticism:'Góp ý, phàn nàn', purchase:'Muốn mua hàng',
 product:'Hỏi sản phẩm', question:'Hỏi thông tin', support:'Hỗ trợ sau bán',
 other:'Khác', spam:'Spam'
};

export function commentInstruction(policy){
 return [
  'Đọc bình luận theo bài đăng, cách nói địa phương, phủ định, mỉa mai và mục đích chính. Nếu vừa khen vừa hỏi mua, ưu tiên yêu cầu mua. Nếu đang phàn nàn về đơn đã mua, ưu tiên hỗ trợ.',
  'Trả JSON {action:"reply|ignore|handoff",intent:"praise|criticism|purchase|product|question|support|other|spam",route:"public|private|both",publicReply:"",privateReply:"",sku:""}. Điền riêng từng kênh đã chọn.',
  'Khen: cảm ơn cụ thể, tự nhiên, chỉ công khai. Chê: ghi nhận đúng điều chưa hài lòng, không tranh cãi, không bán thêm. Khiếu nại nghiêm trọng, tranh chấp hoặc chưa hiểu ý: handoff. Spam, chỉ tag hoặc vô nghĩa: ignore.',
  'Câu hỏi chung trả lời công khai. Hỏi sản phẩm hoặc muốn mua: ưu tiên cả hai nếu phù hợp. Tin riêng đi thẳng vào điều khách cần. Nếu khách từ chối inbox chỉ dùng public. Không đăng thông tin riêng tư, xin SĐT công khai, hứa đã inbox, tạo đơn hay xác nhận đã chốt.',
  policy.commentVary!==false?'Thay đổi cách diễn đạt theo từ ngữ và chi tiết riêng của từng bình luận.':'Bám sát mẫu câu trong tài liệu comments khi phù hợp.',
  'Dùng giọng shop, 1–2 câu ngắn mỗi kênh. Ưu tiên commentGuide cho văn phong, privateGuide cho tin riêng, handoffGuide cho trường hợp cần nhân viên. Không sao chép máy móc ví dụ.',
  policy.commentPublicReply===false?'Chỉ dùng private khi khách có nhu cầu phù hợp.':'',
  policy.commentPrivateReply===false?'Chỉ dùng public, vấn đề riêng chuyển nhân viên.':'',
  policy.commentPublicPrice?'Giá công khai chỉ dùng {{price}}.':'Không nêu giá công khai, kể cả bằng chữ.',
  policy.commentUseName?'Có thể dùng {{customer_name}} một lần.':'Không gọi tên khách.'
 ].join(' ');
}

export async function commentResponse(result,policy,validate,noInbox){
 const intent=result?.intent;
 const category=Object.hasOwn(labels,intent)?labels[intent]:'Khác';
 const review=reason=>({action:'handoff',category,reason});
 if(!result||!Object.hasOwn(labels,intent))return review('Chưa xác định được mục đích bình luận.');
 if(intent==='spam'||result.action==='ignore')return {action:'ignore',category};
 if(result.action!=='reply'||!['public','private','both'].includes(result.route))
  return review('Cần nhân viên kiểm tra bình luận.');
 const post=policy.commentPublicReply!==false&&result.route!=='private';
 const message=policy.commentPrivateReply!==false&&!noInbox&&result.route!=='public'&&
  ['product','purchase','support','criticism','question'].includes(intent);
 if(!post&&!message)return review('Kênh phản hồi phù hợp đang tắt hoặc khách từ chối nhắn riêng.');
 const answers={};
 for(const route of ['public','private']){
  if(route==='public'?!post:!message)continue;
  const reply=result[route+'Reply'];
  if(typeof reply!=='string'||!reply.trim())return review('Thiếu nội dung phản hồi.');
  if(route==='public'&&(!policy.commentPublicPrice&&reply.includes('{{price}}')||
    /\{\{(?:contact|address|shipping|free|offer)\}\}|(?:số điện thoại|sđt|địa chỉ nhận|mã đơn|đã inbox|đã nhắn riêng)/iu.test(reply)))
   return review('Kiểm tra thông tin trước khi đăng công khai.');
  const answer=await validate({...result,route,reply});
  if(answer.action!=='reply'||answer.route!==route)return review(answer.reason||'Cần kiểm tra nội dung.');
  if(route==='public'&&(/[\w.+-]+@[\w.-]+|(?:\d[ .()-]*){8,}/u.test(answer.reply)||
    !policy.commentPublicPrice&&/\d[\d., ]*\s*(?:đ|₫|vnd|k\b|triệu)/iu.test(answer.reply)))
   return review('Nội dung công khai cần shop duyệt.');
  answers[route]=answer;
 }
 const main=answers.private??answers.public;
 return {...main,category,route:post&&message?'both':main.route,publicReply:answers.public?.reply};
}
