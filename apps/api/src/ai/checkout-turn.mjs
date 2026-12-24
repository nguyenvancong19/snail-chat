import {deliveryAddressLabel as street,mergeDeliveryAddress} from '../orders/delivery-address.mjs';
import {carrierCodes} from '../orders/freight.mjs';
import {checkoutResponse} from '../orders/checkout-response.mjs';
import {outstanding} from '../orders/amendments.mjs';
import {all,get,run} from '../db/store.mjs';
import {canonicalPhone,deliveryParts,orderCommand,orderReply} from '../orders/order-flow.mjs';
import {selectedCart, selectedPurchase, resumeSizeCheckout, hasListedPurchase, listedCart, checkoutCartReference} from './bundles.mjs';
import {salesTools,draftCartSnapshot} from './sales-tools.mjs';
export {activeCart,cartSnapshot,cartPrompt} from './sales-tools.mjs';

const fold=s=>s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replaceAll('đ','d');
const labels={name:'họ tên người nhận',phone:'số điện thoại',address:'địa chỉ giao hàng',carrier:'hãng giao hàng'};
const namePattern=/^[\p{L}][\p{L} .'-]{1,99}$/u;
const deliveryKey='delivery_fields';


// Unknown phrases stay with the conversation agent. Do not turn questions
// or cancellations into a partial purchase.
export function splitDelivery(text){
 const parts={},remaining=[];
 let invalid=false;
 const put=(key,value)=>{
   value=value?.trim();
   if(key==='phone'){
     const phone=canonicalPhone(value);
     value=/^0[35789]\d{8}$/.test(phone)?phone:null;
   }
   if(key==='carrier')value=value?.toLowerCase();
   if(!value||key==='name'&&!namePattern.test(value)||
      key==='carrier'&&!carrierCodes.includes(value)||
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
   // A line may contain a name, phone and address separated by spaces.
   const combined=line.match(/^(.+?)\s+(?:(?:sđt|sdt|số điện thoại|đt)\s*:?\s*)?((?:\+84|0)[35789]\d{8})[,;\s]+(.+)$/iu);
   if(combined&&(street.test(combined[3])||combined[3].split(',').length>=3)){
     const fields=deliveryParts(combined.slice(1));
     if(fields?.name&&fields.phone&&fields.address){
       for(const [key,value] of Object.entries(fields))put(key,value);
       continue;
     }
   }
   const phone=fold(line).match(/^(?:(?:sdt|so dien thoai|dt|so)(?: cua (?:toi|anh|em|minh))?(?: la)?\s*:?\s*)?([+\d][\d .()-]{7,})$/);
   const name=line.match(/^(?:họ tên|người nhận|tên người nhận|tên(?: tôi| mình| em| anh)?|(?:tôi|mình|anh|em) tên|ho ten|ten)(?: là)?(?:\s*:\s*|\s+)(.+)$/iu);
   const address=street.exec(line);
   if(phone)put('phone',phone[1]);
   else if(address)put('address',address[1]);
   else if(name)put('name',name[1]);
   else if(/^(?:so nha|so \d|ngo|ngach|duong|pho|thon|xom)\s/.test(fold(line))&&deliveryParts([line])?.address)put('address',line);
   else if(carrierCodes.includes(fold(line)))put('carrier',line);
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
  catalog:skus=>skus?all('SELECT sku,name,price,in_stock,size_stock,description FROM catalog_products WHERE channel_id=$1 AND sku=ANY($2::text[])',id,skus):
    all('SELECT sku,name,price,in_stock,size_stock,description FROM catalog_products WHERE channel_id=$1',id),
  submit:command=>orderReply(id,sender,text,templates,cases,command),
  blocked:code=>outstanding(id,code,'draft'),
  hasCarrierChoice:async()=>(await all('SELECT carrier FROM shop_carriers WHERE channel_id=$1',id)).length!==1,
  policy:async()=>(await get('SELECT shipping_policy FROM channels WHERE id=$1',id))?.shipping_policy,
  save:(fields,refresh=false)=>run('UPDATE order_drafts SET delivery_fields=$3,expires=CASE WHEN $4 THEN GREATEST(expires,$5) ELSE expires END WHERE channel_id=$1 AND sender_id=$2 AND customer IS NULL',id,sender,JSON.stringify(fields),refresh,Date.now()+1800000),
  pending:async()=>{
    const value=(await get('SELECT pending_delivery FROM messenger_contacts WHERE channel_id=$1 AND sender_id=$2',id,sender))?.pending_delivery;
    return value?.expires>Date.now()?value.fields:{};
  },
  savePending:fields=>run('UPDATE messenger_contacts SET pending_delivery=$3 WHERE channel_id=$1 AND sender_id=$2',id,sender,
    fields?JSON.stringify({fields,expires:Date.now()+1800000}):null),
  canRecover:async code=>!await get("SELECT 1 FROM order_verifications WHERE channel_id=$1 AND sender_id=$2 AND (code=$3 OR status IN ('pending','verified')) UNION ALL SELECT 1 FROM shop_orders WHERE channel_id=$1 AND sender_id=$2 AND code=$3",id,sender,code??null)
 });
}

// The simulator supplies an isolated adapter. No implicit fallbacks to live writes.
export async function checkoutTurn(text,bundle,proposal,{current,catalog,submit,blocked,policy:shipping,save,pending=async()=>({}),savePending=async()=>{},hasCarrierChoice=async()=>true,canRecover=async()=>false}){
 if(/[?？]/.test(text))return null;
 const {parts,remaining,invalid}=splitDelivery(text);
 let d=await current();
 let prior=d?.delivery_fields??{};
 const addressFields=prior.addressIssue?.missingFields??[];
 if(prior.address&&addressFields.length===1&&!/[?？]/.test(text)){
   const field=addressFields[0];
   const patterns={
    district:/^(?:quận|huyện|thị xã|q\.|h\.)\s*[: -]?\s*[\p{L}0-9 .-]{2,80}$/iu,
    ward:/^(?:phường|xã|thị trấn|đặc khu|p\.|x\.)\s*[: -]?\s*[\p{L}0-9 .-]{2,80}$/iu,
    province:/^(?:tỉnh|thành phố|tp\.?)\s*[: -]?\s*[\p{L}0-9 .-]{2,80}$/iu
   };
   const candidate=parts.address??(remaining.length===1?remaining[0]:'');
   if(patterns[field]?.test(candidate)){
     parts.address=mergeDeliveryAddress(prior.address,{[field]:candidate});
     if(remaining[0]===candidate)remaining.shift();
   }else if(field==='district'&&!parts.address&&remaining.length===1&&
      candidate.length<=80&&/^[\p{L}.-]+(?:\s+[\p{L}.-]+)+$/u.test(candidate)&&
      !/\b(?:chot|huy|doi|mua|lay|gia|ship|shop|gui|vang|cam on|khong|chua|len don|xac nhan)\b/.test(fold(candidate))){
     parts.address=mergeDeliveryAddress(prior.address,{district:candidate});
     remaining.shift();
   }
 }

 const lines=selectedCart(bundle);
 const recoverable=!d&&lines&&(bundle?.draftCode||bundle?.checkoutPending);
 if(!proposal&&!d&&!lines&&!Object.keys(parts).length&&!invalid&&!remaining.some(t=>orderCommand(t)?.kind==='buy')&&!text.includes('×')&&!hasListedPurchase(text))return null;
 // Bare names and street lines are only meaningful in a delivery turn.
 if(!d?.customer&&(d||lines)){
   const inferred={};
   const keep=[];
   for(const row of remaining){
     if(!parts.name&&(!prior.name||fold(row)===fold(prior.name))&&!inferred.name&&/^[\p{L}]+(?: +[\p{L}]+){1,4}$/u.test(row)&&!deliveryParts([row])?.address&&
        !/\b(shop|chot|huy|mua|ao|quan|dat|lay|them|doi|khong|xin chao|gia|tong|cam on|len don|san pham|duoc|yes|ok|vang|chua|dung|gui|thong tin|tu van|ship|bao lau|khi nao|giao hang|mo cua|con hang)\b/.test(fold(row)))
       inferred.name=row;
     else if(!parts.address&&(!prior.address||fold(row)===fold(prior.address))&&!inferred.address&&deliveryParts([row])?.address&&row.length<=350&&!/(size|×|\d{9})/i.test(row)&&!/\b(?:chot|lay|mua|them|doi|pa|phuong an|bao gia)\b/.test(fold(row)))
       inferred.address=deliveryParts([row]).address;
     else keep.push(row);
   }
   if(d||(recoverable&&!keep.length)||selectedPurchase(keep.join('\n'))){
     Object.assign(parts,inferred);
     remaining.splice(0,remaining.length,...keep);
   }
 }
 if(invalid&&!d&&!lines)return 'Bạn kiểm tra lại thông tin nhận hàng giúp shop nhé.';
 let hasDetails=Object.keys(parts).length>0;
 if(!d&&hasDetails){
   const fields={...await pending(),...parts};
   await savePending(fields);
   if(!remaining.length&&!recoverable)return lines
     ?'Shop đã ghi nhận thông tin nhận hàng. Bạn xác nhận chốt giỏ đã chọn nhé.'
     :'Shop đã ghi nhận thông tin nhận hàng. Bạn muốn đặt món nào ạ?';
 }
 if(!hasDetails&&!remaining.length&&!invalid)return null;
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
   Object.assign(parts,{...await pending(),...parts});
   await save({...prior,...parts},true);
   await savePending(null);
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
   if(!proposal&&!d&&lines&&!command&&hasListedPurchase(request)){
     const checked=checkoutCartReference(request,await catalog(lines.map(l=>l.sku)),bundle);
     if(checked?.action==='buy')proposal=checked;
     else if(checked)return checked;
   }
   if(!proposal&&!d&&lines&&bundle.checkoutPending&&command?.kind!=='buy'){
     const checked=resumeSizeCheckout(request,bundle,await catalog(lines.map(l=>l.sku)));
     if(checked?.action==='buy')proposal=checked;
     else if(checked)return checked;
   }
   let purchase;
   const choice=selectedPurchase(request);
   if(!proposal&&!d&&!choice&&!command&&hasListedPurchase(request)){
     const checked=listedCart(request,await catalog(),bundle);
     if(checked?.action==='buy')proposal=checked;
     else if(checked)return checked;
   }
   if(!proposal&&!d&&hasDetails&&bundle&&!choice&&!command){
     const checked=await salesTools(await catalog(),bundle).consult(request);
     if(checked?.action==='buy')proposal=checked;
   }
   if(proposal)purchase={...proposal,kind:'buy',natural:true};
   else if(command?.kind==='buy')purchase=command;
   else if(!d&&lines&&choice){
     const products=await catalog(lines.map(l=>l.sku));
     const checked=salesTools(products,bundle).checkout(choice.count);
     if(checked.action!=='buy')return checked;
     purchase={kind:'buy',items:checked.items};
   }else if(!d||!choice){
     if(!d)return hasDetails?(lines?'Bạn xác nhận chốt giỏ đã chọn để shop tiếp tục nhận thông tin giao hàng nhé.':'Bạn muốn đặt những món nào ạ? Shop cần xác định giỏ trước khi nhận thông tin giao hàng.'):null;
     if(!hasDetails&&/\b(?:huy|doi|them|bot|thay|mua|tu van|goi y|bao gia|xem|tra cuu|sua don|ship|bao lau|khi nao|mo cua|con hang)\b/.test(fold(request)))return null;
   }
   if(d&&choice?.count&&choice.count!==(d.items?.length?d.items:[d]).reduce((n,l)=>n+l.quantity,0))
     return 'Số lượng khác đơn nháp. Bạn muốn thay đổi món nào ạ?';
   if(!d&&purchase){
     const reply=await submit(purchase);
     d=await current();
     if(!d)return missingDraftReply(reply);
     prior=d.delivery_fields??{};
     const carried=await pending();
     Object.assign(parts,{...carried,...parts});
     hasDetails=Object.keys(parts).length>0;
     if(hasDetails)await save({...prior,...parts},true);
     await savePending(null);
     if(!hasDetails){
       await save({...d.delivery_fields,prompt_key:deliveryKey,prompt_count:0});
       return reply;
     }
   }else if(d&&purchase){
     const old=d.items?.length?d.items:[d];
     const next=purchase.items??[purchase];
     if(next.length!==old.length||!next.every(l=>old.some(o=>o.sku===l.sku&&o.quantity===l.quantity&&(o.size??null)===(l.size??null))))
       return 'Bạn đang có một đơn nháp. Bạn muốn sửa đơn này hay hủy nháp để đặt lại ạ?';
   }
 }
 if(!d&&lines&&(hasDetails||invalid))return 'Bạn xác nhận chốt giỏ đã chọn để shop tiếp tục nhận thông tin giao hàng nhé.';
 if(!d)return hasDetails?'Shop chưa có đơn nháp. Bạn muốn đặt những món nào ạ?':null;
 if(await blocked(d.code))
   return 'Đơn đang có đề nghị sửa. Bạn đồng ý hoặc bỏ sửa trước khi cập nhật thông tin nhé.';
 if(d.customer&&!hasDetails)return 'Bạn kiểm tra đơn và gửi XÁC NHẬN '+d.code+' nếu thông tin đã đúng nhé.';
 const saved=d.customer?{name:d.customer,phone:d.phone,address:d.address,carrier:d.freight?.carrier}:prior;
 const fields={...saved,...parts};
 delete fields.prompt_count;delete fields.prompt_key;
 const policy=await shipping();
 const requireCarrier=policy?.route==='buyer'&&await hasCarrierChoice();
 const keys=Object.keys(labels).filter(k=>k!=='carrier'||requireCarrier);
 const missing=keys.filter(k=>!fields[k]);
 if(!missing.length){
   // Persist progress before stock or shipping validation, including on a retry.
   await save(fields,keys.some(k=>!saved[k]&&fields[k]));
   return submit({kind:'details',parts:keys.map(k=>fields[k])});
 }
 const progressed=keys.some(k=>!saved[k]&&fields[k]);
 const prompt_count=progressed?0:(prior.prompt_count??0)+1;
 await save({...fields,prompt_key:deliveryKey,prompt_count},progressed);
 if(prompt_count>=3){
   const summary=(d.items?.length?d.items:[d]).map(l=>l.sku+(l.size?' · '+l.size:'')+' × '+l.quantity).join(', ');
   return {action:'handoff',reasonCode:'delivery_limit',reason:'Đơn nháp '+d.code+' ('+summary+') còn thiếu '+missing.map(k=>labels[k]).join(', ')+'. Nhân viên tiếp tục hỗ trợ.'};
 }
 return checkoutResponse({fields,missing});
}

function missingDraftReply(answer){
 if(typeof answer==='string'&&!/đã ghi nhận|đã tạo|đã lên đơn|gửi họ tên|gửi.*địa chỉ/iu.test(answer))return answer;
 return {action:'handoff',reasonCode:'draft_write_missing',reason:'Chưa xác minh được bản ghi đơn nháp. Giữ giỏ hiện tại, nhân viên kiểm tra để tránh mất đơn.'};
}
