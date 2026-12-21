import {outstanding} from '../orders/amendments.mjs';
import {all,get,run} from '../db/store.mjs';
import {canonicalPhone,deliveryParts,orderCommand,orderReply} from '../orders/order-flow.mjs';
import {selectedCart, selectedPurchase, resumeSizeCheckout} from './bundles.mjs';
import {salesTools,draftCartSnapshot} from './sales-tools.mjs';
export {activeCart,cartSnapshot,cartPrompt} from './sales-tools.mjs';

const fold=s=>s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replaceAll('đ','d');
const labels={name:'họ tên người nhận',phone:'số điện thoại',address:'địa chỉ giao hàng',carrier:'hãng giao hàng (GHN hoặc GHTK)'};
const namePattern=/^[\p{L}][\p{L} .'-]{1,99}$/u;
const street=/^(?:gửi về|gui ve|giao đến|giao tới|giao về|ship về|địa chỉ(?: nhận hàng)?|dia chi)(?:\s*[:,-]\s*|\s+)(.+)$/iu;

// Unknown phrases stay with the conversation agent. Do not turn questions
// or cancellations into a partial purchase.
export function splitDelivery(text){
 const parts={},remaining=[];
 let invalid=false;
 const put=(key,value)=>{
   value=value?.trim();
   if(key==='phone')value=canonicalPhone(value);
   if(key==='carrier')value=value?.toLowerCase();
   if(!value||key==='name'&&!namePattern.test(value)||
      key==='carrier'&&!['ghn','ghtk'].includes(value)||
      key==='address'&&(value.length<8||value.length>350))invalid=true;
   else parts[key]=value;
 };
 for(const line of text.split(/\n+/).map(t=>t.trim()).filter(Boolean)){
   const cmd=orderCommand(line);
   if(cmd?.parts){
     const fields=deliveryParts(cmd.parts);
     if(!fields||cmd.parts.length>4)invalid=true;
     else for(const [key,value] of Object.entries(fields))put(key,value);
     continue;
   }
   const phone=fold(line).match(/^(?:(?:sdt|so dien thoai|dt|so)(?: cua (?:toi|anh|em|minh))?(?: la)?\s*:?\s*)?([+\d][\d .()-]{7,})$/);
   const name=line.match(/^(?:họ tên|người nhận|tên người nhận|tên(?: tôi| mình| em| anh)?|(?:tôi|mình|anh|em) tên|ho ten|ten)(?: là)?(?:\s*:\s*|\s+)(.+)$/iu);
   const address=street.exec(line);
   if(phone)put('phone',phone[1]);
   else if(address)put('address',address[1]);
   else if(name)put('name',name[1]);
   else if(/^(ghn|ghtk)$/i.test(line))put('carrier',line);
   else remaining.push(line);
 }
 return {parts,remaining,invalid};
}

// Called only while the contact is locked. The draft is authoritative once created.
export async function syncDraftCart(id,sender){
 const draft=await get('SELECT * FROM order_drafts WHERE channel_id=$1 AND sender_id=$2 AND expires>$3 FOR UPDATE',id,sender,Date.now());
 const snapshot=draftCartSnapshot(draft);
 if(snapshot)await run('UPDATE messenger_contacts SET active_cart=$3 WHERE channel_id=$1 AND sender_id=$2',id,sender,JSON.stringify(snapshot));
 return draft;
}

// Caller holds the Messenger contact and job claim in one transaction.
export async function continueCheckout(id,sender,text,bundle,templates,proposal=null,cases=[]){
 return checkoutTurn(text,bundle,proposal,{
  current:()=>get('SELECT * FROM order_drafts WHERE channel_id=$1 AND sender_id=$2 AND expires>$3 FOR UPDATE',id,sender,Date.now()),
  catalog:skus=>skus?all('SELECT sku,name,price,in_stock,size_stock FROM catalog_products WHERE channel_id=$1 AND sku=ANY($2::text[])',id,skus):
    all('SELECT sku,name,price,in_stock,size_stock FROM catalog_products WHERE channel_id=$1',id),
  submit:command=>orderReply(id,sender,text,templates,cases,command),
  blocked:code=>outstanding(id,code,'draft'),
  policy:async()=>(await get('SELECT shipping_policy FROM channels WHERE id=$1',id))?.shipping_policy,
  save:(fields,refresh=false)=>run('UPDATE order_drafts SET delivery_fields=$3,expires=CASE WHEN $4 THEN GREATEST(expires,$5) ELSE expires END WHERE channel_id=$1 AND sender_id=$2 AND customer IS NULL',id,sender,JSON.stringify(fields),refresh,Date.now()+1800000),
  canRecover:async code=>!await get("SELECT 1 FROM order_verifications WHERE channel_id=$1 AND sender_id=$2 AND (code=$3 OR status IN ('pending','verified')) UNION ALL SELECT 1 FROM shop_orders WHERE channel_id=$1 AND sender_id=$2 AND code=$3",id,sender,code??null)
 });
}

// The simulator supplies an isolated adapter. No implicit fallbacks to live writes.
export async function checkoutTurn(text,bundle,proposal,{current,catalog,submit,blocked,policy:shipping,save,canRecover=async()=>false}){
 if(/[?？]/.test(text))return null;
 const {parts,remaining,invalid}=splitDelivery(text);
 let d=await current();
 let prior=d?.delivery_fields??{};
 const lines=selectedCart(bundle);
 const recoverable=!d&&lines&&(bundle?.draftCode||bundle?.checkoutPending);
 if(!proposal&&!d&&!lines&&!Object.keys(parts).length&&!invalid&&!remaining.some(t=>orderCommand(t)?.kind==='buy')&&!text.includes('×'))return null;
 // Bare names and street lines are only meaningful in a delivery turn.
 if(!d?.customer&&(d||lines)){
   const inferred={};
   const keep=[];
   for(const row of remaining){
     if(!parts.name&&(!prior.name||fold(row)===fold(prior.name))&&!inferred.name&&/^[\p{L}]+(?: +[\p{L}]+){1,5}$/u.test(row)&&!deliveryParts([row])?.address&&
        !/\b(shop|chot|huy|mua|ao|quan|dat|lay|them|doi|khong|xin chao|gia|tong|cam on|len don|san pham|duoc|yes|ok|vang|chua|dung|gui|thong tin)\b/.test(fold(row)))
       inferred.name=row;
     else if(!parts.address&&(!prior.address||fold(row)===fold(prior.address))&&!inferred.address&&deliveryParts([row])?.address&&row.length<=350&&!/(size|×|\d{9})/i.test(row)&&!/\b(?:chot|lay|mua|them|doi|pa|phuong an|bao gia)\b/.test(fold(row)))
       inferred.address=deliveryParts([row]).address;
     else keep.push(row);
   }
   if(((d||recoverable)&&!keep.length)||selectedPurchase(keep.join('\n'))){
     Object.assign(parts,inferred);
     remaining.splice(0,remaining.length,...keep);
   }
 }
 if(invalid)return 'Bạn kiểm tra lại thông tin nhận hàng giúp shop nhé. Có thể gửi riêng từng mục hoặc gửi Họ tên | Số điện thoại | Địa chỉ.';
 const hasDetails=Object.keys(parts).length>0;
 if(!hasDetails&&!remaining.length)return null;
 if(!d&&lines&&bundle?.draftCode&&(hasDetails||selectedPurchase(remaining.join('\n')))&&!await canRecover(bundle.draftCode))
   return {action:'handoff',reasonCode:'draft_conflict',reason:'Đơn trước có thể đã được xác nhận. Nhân viên kiểm tra lại để không tạo đơn trùng.'};
 // A persisted checkout intent is required; a mere recommendation or a stale
 // chat-history quote may never recreate a lost draft.
 if(recoverable&&hasDetails&&!remaining.length){
   if(!bundle.draftCode&&!await canRecover(null))return {action:'handoff',reasonCode:'draft_conflict',reason:'Đơn trước có thể đã được xác nhận. Nhân viên kiểm tra lại để không tạo đơn trùng.'};
   const checked=salesTools(await catalog(lines.map(l=>l.sku)),bundle).checkout();
   if(checked.action!=='buy')return checked;
   const answer=await submit({...checked,kind:'buy',natural:true});
   d=await current();
   if(!d)return missingDraftReply(answer);
   prior=d.delivery_fields??{};
 }
 if(remaining.length){
   const request=remaining.join('\n');
   const command=remaining.length===1?orderCommand(request):null;
   if(!proposal&&request.includes('×')&&(d||hasDetails||remaining.some(t=>selectedPurchase(t)))){
     // A copied quote can share a batch with a separate order instruction.
     const rows=request.split('\n');
     const intent=rows.filter(row=>selectedPurchase(row));
     const body=rows.filter(row=>!selectedPurchase(row)).join('\n');
     const products=await catalog();
     const tools=salesTools(products,bundle);
     const paste=await tools.consult(body);
     if(intent.length===1&&paste?.cartTotal&&selectedCart(paste.bundle)){
       const checked=salesTools(products,paste.bundle).checkout(selectedPurchase(intent[0]).count);
       if(checked.action!=='buy')return checked;
       proposal=checked;
     }
     else if(paste?.action==='buy')proposal=paste;
     else if(paste)return paste;
   }
   // Resolve a reply to the outstanding size prompt before any retry/handoff
   // logic or model call. A complete answer proceeds straight to the draft writer.
   if(!proposal&&!d&&lines&&bundle.checkoutPending&&command?.kind!=='buy'){
     const checked=resumeSizeCheckout(request,bundle,await catalog(lines.map(l=>l.sku)));
     if(checked?.action==='buy')proposal=checked;
     else if(checked)return checked;
   }
   let purchase;
   const choice=selectedPurchase(request);
   if(!proposal&&!d&&hasDetails&&bundle&&!choice&&!command){
     const checked=await salesTools(await catalog(),bundle).consult(request);
     if(checked?.action==='buy')proposal=checked;
   }
   if(proposal)purchase={...proposal,kind:'buy',natural:true};
   else if(command?.kind==='buy')purchase=command;
   else if(lines&&choice){
     const products=await catalog(lines.map(l=>l.sku));
     const checked=salesTools(products,bundle).checkout(choice.count);
     if(checked.action!=='buy')return checked;
     purchase={kind:'buy',items:checked.items};
   }else if(!d||!choice){
     return hasDetails?'Bạn muốn đặt những món nào ạ? Shop cần xác định giỏ trước khi nhận thông tin giao hàng.':null;
   }
   if(d&&choice?.count&&choice.count!==(d.items?.length?d.items:[d]).reduce((n,l)=>n+l.quantity,0))
     return 'Số lượng khác đơn nháp. Bạn muốn thay đổi món nào ạ?';
   if(!d&&purchase){
     const reply=await submit(purchase);
     d=await current();
     if(!d)return missingDraftReply(reply);
     prior=d.delivery_fields??{};
     if(!hasDetails){
       const policy=await shipping();
       const keys=Object.keys(labels).filter(k=>k!=='carrier'||policy?.route==='buyer');
       await save({...d.delivery_fields,prompt_key:keys.join(','),prompt_count:1});
       return reply;
     }
   }else if(d&&purchase){
     const old=d.items?.length?d.items:[d];
     const next=purchase.items??[purchase];
     if(next.length!==old.length||!next.every(l=>old.some(o=>o.sku===l.sku&&o.quantity===l.quantity&&(o.size??null)===(l.size??null))))
       return 'Bạn đang có một đơn nháp. Bạn muốn sửa đơn này hay hủy nháp để đặt lại ạ?';
   }
 }
 if(!d)return hasDetails?'Shop chưa có đơn nháp. Bạn muốn đặt những món nào ạ?':null;
 if(await blocked(d.code))
   return 'Đơn đang có đề nghị sửa. Bạn đồng ý hoặc bỏ sửa trước khi cập nhật thông tin nhé.';
 if(d.customer&&!hasDetails)return 'Bạn kiểm tra đơn và gửi XÁC NHẬN '+d.code+' nếu thông tin đã đúng nhé.';
 const saved=d.customer?{name:d.customer,phone:d.phone,address:d.address,carrier:d.freight?.carrier}:prior;
 const fields={...saved,...parts};
 delete fields.prompt_count;delete fields.prompt_key;
 const policy=await shipping();
 const keys=Object.keys(labels).filter(k=>k!=='carrier'||policy?.route==='buyer');
 const missing=keys.filter(k=>!fields[k]);
 if(!missing.length){
   const answer=await submit({kind:'details',parts:keys.map(k=>fields[k])});
   // A carrier or address correction should not discard the other fields.
   await save(fields,hasDetails);
   return answer;
 }
 const prompt_key=missing.join(',');
 const prompt_count=prior.prompt_key===prompt_key?(prior.prompt_count??0)+1:1;
 await save({...fields,prompt_key,prompt_count},missing.length<Object.keys(labels).filter(k=>k!=='carrier'||policy?.route==='buyer').filter(k=>!saved[k]).length);
 if(prompt_count>=3)return {action:'handoff',reasonCode:'delivery_limit',reason:'Đơn nháp '+d.code+' còn thiếu '+missing.map(k=>labels[k]).join(', ')+'. Nhân viên tiếp tục hỗ trợ.'};
 return 'Shop đã ghi nhận đơn. Bạn gửi thêm '+missing.map(k=>labels[k]).join(', ')+' nhé.';
}

function missingDraftReply(answer){
 if(typeof answer==='string'&&!/đã ghi nhận|đã tạo|đã lên đơn|gửi họ tên|gửi.*địa chỉ/iu.test(answer))return answer;
 return {action:'handoff',reasonCode:'draft_write_missing',reason:'Chưa xác minh được bản ghi đơn nháp. Giữ giỏ hiện tại, nhân viên kiểm tra để tránh mất đơn.'};
}
