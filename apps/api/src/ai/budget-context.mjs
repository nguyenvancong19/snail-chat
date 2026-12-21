import {budget} from './bundles.mjs';

const money=n=>n.toLocaleString('vi-VN')+'đ';
// Customer input only. Never reconstruct this value from old replies or documents.
export function budgetContext(text){
 const normalized=String(text??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replaceAll('đ','d');
 // A quoted product price or a shipping amount is not evidence of a budget.
 if(!/\b(?:ngan sach|tai chinh|(?:toi|minh|em|anh|chi) co|duoi|toi da|tro lai|quay dau|khong qua|tam|khoang|moi mon|tung mon)\b/.test(normalized))return null;
 const cap=budget(text);
 if(!cap)return null;
 return {...cap,label:(cap.min?'từ '+money(cap.min)+' đến ':'')+money(cap.max)+(cap.each?' mỗi món':'')};
}

// Protect only an explicit acknowledgement of the customer's current budget.
// A product price, order total or unrelated amount must still pass validation.
export function protectBudgetReferences(reply,current){
 if(!current||current.min)return reply;
 const amount=String.raw`(?:\d{1,3}(?:[., ]\d{3})+|\d+(?:[.,]\d{1,2})?)\s*(?:triệu|tr|củ|nghìn|ngàn|k|vnđ|vnd|đ|₫)(?:\d{1,3})?(?![\p{L}\d])`;
 const pattern=new RegExp(String.raw`((?:ngân sách|tài chính)(?:\s+(?:của\s+)?(?:anh\/chị|anh|chị|bạn|mình|em|khách(?:\s+hàng)?))?(?:\s+(?:là|khoảng|tầm|có|ở mức|tối đa))?\s*[:=]?\s*)(${amount})`,'giu');
 return reply.replace(pattern,(match,prefix,literal,offset)=>{
  const start=reply.slice(0,offset).search(/[^,;!?\n]*$/u);
  const after=reply.slice(offset+match.length).split(/[,;!?\n]/u)[0];
  const clause=reply.slice(start,offset)+match+after;
  if(/giá|tổng|thành tiền|phí|cước|thanh toán|tiền hàng|đã (?:chốt|tạo|lên) đơn/iu.test(clause))return match;
  const parsed=budget('ngân sách '+literal);
  return parsed?.max===current.max?prefix+'{{customer_budget}}':match;
 });
}
