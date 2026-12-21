import {checkoutTurn} from './checkout-turn.mjs';
import {checkoutSelection,selectedCart} from './bundles.mjs';
import {canonicalPhone,orderCommand} from '../orders/order-flow.mjs';
import {currency,destination,feeFor} from '../orders/freight.mjs';
import {wantsPerson} from './message-batch.mjs';

const code='0000000000000001';
const select=items=>({cartAt:Date.now(),sets:[items],selected:1});
const line=l=>l.quantity+' × '+l.sku+(l.size?' · size '+l.size:'');
export function previewCheckout(previous,products,policy){
 // The browser supplies test data only. Revalidate all items against this Page.
 const valid=Number.isFinite(previous?.expires)&&previous.expires>Date.now()&&previous.expires<=Date.now()+1800000;
 let draft=valid&&Array.isArray(previous.items)&&selectedCart(select(previous.items))?{
   code,items:previous.items,delivery_fields:previous.delivery_fields||{},customer:previous.customer,
   phone:previous.phone,address:previous.address,freight:previous.freight,expires:previous.expires
 }:null;
 const check=()=>checkoutSelection(select(draft.items),products);
 const adapter={
  current:()=>draft,blocked:()=>false,policy:()=>policy,catalog:()=>products,
  save:(fields,refresh=false)=>{if(draft&&!draft.customer){draft.delivery_fields=fields;if(refresh)draft.expires=Date.now()+1800000}},
  canRecover:async draftCode=>!draftCode||draftCode===code,
  submit(command){
   if(command.kind==='buy'){
    const items=(command.items??[command]).map(l=>({sku:l.sku,quantity:l.quantity,size:l.size,
      price:l.quotedPrice??products.find(p=>p.sku===l.sku)?.price}));
    const result=checkoutSelection(select(items),products);
    if(result.action!=='buy')return result.reply;
    draft={items,code,expires:Date.now()+1800000};
    return items.map(line).join('\n')+'\nBạn gửi họ tên, số điện thoại và địa chỉ nhận hàng nhé.';
   }
   const [customer,phone,address,carrier]=command.parts;
   const result=check();
   if(result.action!=='buy'){
    Object.assign(draft,{customer:null,phone:null,address:null,freight:null,delivery_fields:{name:customer,phone,address,carrier}});
    return result.reply;
   }
   if(!canonicalPhone(phone)||typeof customer!=='string'||typeof address!=='string'||address.length<8)
    return 'Kiểm tra lại thông tin giao hàng thử.';
   const subtotal=draft.items.reduce((sum,l)=>sum+l.quantity*l.price,0);
   let province='';
   if(policy){
    try{province=destination(address).province}catch(e){return e.message}
    if(policy.mode==='actual')return 'Cần báo cước trực tiếp từ hãng. Bản thử dừng trước khi gọi hãng.';
   }
   const bill=policy?feeFor(policy,subtotal,province):null;
   Object.assign(draft,{customer,phone,address,freight:{carrier,total:bill?.total??subtotal},delivery_fields:{}});
   return draft.items.map(line).join('\n')+'\nTiền hàng '+currency(subtotal)+(bill?' · Phí giao '+currency(bill.fee)+' · Tổng '+currency(bill.total):' · Chưa tính phí giao')+'\nGửi XÁC NHẬN '+code+' để thử bước cuối.';
  }
 };
 return {
  state:()=>draft,
  async handle(text,bundle,proposal=null){
   if(wantsPerson(text))return 'Khách yêu cầu gặp nhân viên. Dừng trả lời tự động.';
   const cmd=orderCommand(text);
   if(cmd?.kind==='cancel'){draft=null;return 'Đã xóa nháp thử.'}
   if(cmd?.kind==='confirm'){
    if(!draft?.customer||cmd.code!==code)return 'Chưa đủ thông tin hoặc sai mã thử.';
    const result=check();
    if(result.action!=='buy')return result.reply;
    if(policy?.mode==='actual')return 'Cần báo cước trực tiếp từ hãng. Bản thử dừng trước khi gọi hãng.';
    const sum=draft.items.reduce((n,l)=>n+l.quantity*l.price,0);
    const total=policy?feeFor(policy,sum,destination(draft.address).province).total:sum;
    if(total!==draft.freight?.total){
     draft={items:draft.items,expires:draft.expires,code,delivery_fields:{name:draft.customer,phone:draft.phone,address:draft.address}};
     return 'Phí giao đã thay đổi. Bạn xác nhận lại địa chỉ để tính lại tổng thử nhé.';
    }
    draft=null;
    return 'Đã mô phỏng bước xác nhận. Không tạo đơn, giữ kho hay gọi hãng.';
   }
   return checkoutTurn(text,bundle,proposal,adapter);
  }
 };
}
