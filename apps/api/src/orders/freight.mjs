import {requireDeliveryAddress,shippingError} from './delivery-address.mjs';
import {ghtkJson,dedupeAddress,ghtkPickupFields,ghtkRouteError,resolveGhtkDistrict} from './ghtk.mjs';
import {ensure,string,choicesOf} from '../http/validation.mjs';
import {all,get,run} from '../db/store.mjs';
const amount=(x,max=1000000000,min=0)=>ensure(Number.isSafeInteger(x)&&x>=min&&x<=max,400,'Giá trị ngoài giới hạn. Kiểm tra số tiền, cân nặng và kích thước.')&&x;
export const currency=n=>n.toLocaleString('vi-VN')+'đ';
const normalize=s=>s.trim().toLowerCase().normalize('NFC').replace(/^(tỉnh|thành phố|tp\.?)\s+/u,'');
export function parcel(x){
 return {weight:amount(x.weight,19999,1),length:amount(x.length,200,1),width:amount(x.width,200,1),height:amount(x.height,200,1)};
}
export function policyOf(x){
 if(x===null)return null;
 ensure(x&&x.box&&typeof x.cod==='boolean'&&typeof x.auto==='boolean',400,'Thiếu thiết lập kiện hàng hoặc thu hộ.');
 const mode=choicesOf(x?.mode,['flat','zone','tiers','free','actual']);
 const route=choicesOf(x.route,['manual',...carrierCodes,'cheapest','buyer']);
 ensure(mode!=='actual'||route!=='manual',400,'Chọn hãng để tính phí thực tế.');
 const rules=[];
 if(['zone','tiers'].includes(mode)){
  ensure(Array.isArray(x.rules)&&x.rules.length&&x.rules.length<=80,400,'Thêm ít nhất một quy tắc.');
  for(const r of x.rules){
   const key=mode==='zone'?normalize(string(r.key,80,{required:true})):amount(r.key,1000000000,1);
   ensure(key&&!rules.some(v=>v.key===key),400,'Điều kiện bị trùng hoặc trống.');
   rules.push({key,fee:amount(r.fee,50000000)});
  }
  if(mode==='tiers')rules.sort((a,b)=>b.key-a.key);
 }
 const origin={};
 const addressId=string(x.origin?.address_id,100);
 if(addressId)origin.address_id=addressId;
 const needsGhtk=!addressId&&['ghtk','buyer','cheapest'].includes(route);
 for(const key of ['name','tel','address','ward','district','province']){
  const value=string(x.origin?.[key],addressId&&key==='address'?1000:150,{required:needsGhtk});
  if(value)origin[key]=value;
 }
 if(needsGhtk)ensure(/^0\d{9,10}$/.test(origin.tel),400,'Kiểm tra số điện thoại lấy hàng.');
 return {mode,route,rules,origin,fee:['actual','free'].includes(mode)?0:amount(x.fee,50000000),
  freeFrom:mode==='free'?0:amount(x.freeFrom),auto:route!=='manual'&&x.auto===true,
  cod:x.cod===true,box:parcel(x.box),wrap:amount(x.wrap,5000),note:choicesOf(x.note,['KHONGCHOXEMHANG','CHOXEMHANGKHONGTHU','CHOTHUHANG'])};
}
export function feeFor(p,subtotal,province='',actual=null){
 let base=p.fee;
 if(p.mode==='zone')base=p.rules.find(r=>r.key===normalize(province))?.fee??base;
 if(p.mode==='tiers')base=p.rules.find(r=>subtotal>=r.key)?.fee??base;
 if(p.mode==='actual')base=amount(actual,50000000);
 const fee=p.freeFrom&&subtotal>=p.freeFrom?0:base;
 return {subtotal,fee,discount:base-fee,total:subtotal+fee};
}
export function pack(p,items){
 if(items.every(l=>!l.parcel))return parcel({...p.box,weight:p.box.weight+p.wrap});
 ensure(items.every(l=>l.parcel),422,'Cần bổ sung kích thước các sản phẩm còn thiếu trước khi ghép kiện.');
 return parcel({weight:items.reduce((a,l)=>a+l.quantity*l.parcel.weight,p.wrap),
 length:Math.max(...items.map(l=>l.parcel.length)),width:Math.max(...items.map(l=>l.parcel.width)),
 height:items.reduce((a,l)=>a+l.quantity*l.parcel.height,0)});
}
export const destination=address=>requireDeliveryAddress(dedupeAddress(address));
const carrierAdapters={
 ghn:{rate:rateGhn,book:bookGhn},
 ghtk:{rate:rateGhtk,book:bookGhtk}
};
export const carrierCodes=Object.keys(carrierAdapters);
export async function rate(connection,policy,address,raw,box,subtotal,onDiagnostic){
 const adapter=carrierAdapters[connection.carrier];
 if(!adapter)throw shippingError('CARRIER_ERROR','Hãng vận chuyển chưa được hỗ trợ.');
 try{return await adapter.rate(connection,policy,address,raw,box,subtotal,onDiagnostic);}
 catch(error){
  if(error?.errorCode)throw error;
  throw shippingError('CARRIER_ERROR',error?.status===422?error.message:
   'Chưa xác minh được cước với hãng vận chuyển. Shop sẽ kiểm tra trước khi chốt.');
 }
}
async function rateGhn(c,p,d,address,box){
 const {ghn,resolveGhnAddress}=await import('./ghn-auto.mjs');
 const loc=await resolveGhnAddress(d,c,true);
 const res=await ghn('v2/shipping-order/fee',c,{...box,service_type_id:2,is_new_to_address:true,to_ward_id_v2:loc.id,to_address_v2:address,insurance_value:0});
 return {carrier:'ghn',ref:c.account_ref,cost:amount(res?.total,50000000)};
}
async function rateGhtk(c,p,d,_address,box,subtotal,onDiagnostic){
 if(!p.origin?.address_id&&!p.origin?.address)throw shippingError('CARRIER_ERROR','Shop cần chọn điểm lấy hàng GHTK trước khi tính phí.');
 const {district,addressDetail,ward,province}=resolveGhtkDistrict(d);
 const {pick_name,pick_tel,...pickup}=ghtkPickupFields(p.origin);
 const query=new URLSearchParams({address:addressDetail,ward,province,...(district?{district}:{}),...pickup,
  weight:String(box.weight),value:String(subtotal),transport:'road'});
 const {fee}=await ghtkJson(c,'/services/shipment/fee',{query,permission:'Tính phí',missingDistrict:!district,onDiagnostic});
 if(fee?.delivery===false)throw ghtkRouteError(district);
 if(fee?.delivery!==true||fee.fee==null)throw shippingError('CARRIER_ERROR','GHTK chưa trả báo cước hợp lệ. Shop cần kiểm tra cấu hình lấy hàng và thử lại.');
 return {carrier:'ghtk',ref:c.account_ref,cost:amount(Number(fee.fee)+Number(fee.insurance_fee??0),50000000)};
}
export async function quote(id,p,items,address,choice='',paid=0){
 if(!p)return null;
 const d=destination(address),box=pack(p,items);
 const subtotal=items.reduce((n,l)=>n+l.unit_price*l.quantity,0);
 let result={carrier:'manual',cost:null};
 if(p.route!=='manual'){
  const connected=await all('SELECT * FROM shop_carriers WHERE channel_id=$1 AND carrier=ANY($2::text[])',id,carrierCodes);
  let links=connected;
  if(connected.length>1&&p.route==='buyer'){
   ensure(connected.some(c=>c.carrier===choice),422,'Bạn chọn hãng giao hàng '+connected.map(c=>c.carrier.toUpperCase()).join(' hoặc ')+' nhé.');
   links=connected.filter(c=>c.carrier===choice);
  }else if(connected.length>1&&p.route!=='cheapest'){
   links=connected.filter(c=>c.carrier===p.route);
  }
  ensure(links.length,422,'Shop cần kiểm tra kết nối giao hàng.');
  const rates=await Promise.allSettled(links.map(c=>rate(c,p,d,address,box,subtotal)));
  const ok=rates.filter(r=>r.status==='fulfilled').map(r=>r.value).sort((a,b)=>a.cost-b.cost);
  if(!ok.length){
   const error=rates[0].reason;
   if(error?.errorCode)throw error;
   throw shippingError('CARRIER_ERROR',error?.status===422?error.message:
    'Chưa xác minh được cước với hãng vận chuyển. Shop sẽ kiểm tra trước khi chốt.');
  }
  result=ok[0];
 }
 const bill=feeFor(p,subtotal,d.province,result.cost);
 amount(paid,bill.total);
 const cod=p.cod?bill.total-paid:0;
 ensure(cod<=50000000,422,'Số tiền thu hộ vượt giới hạn. Liên hệ shop để kiểm tra.');
 return {...bill,...result,paid,cod,box,policy:p,at:Date.now()};
}
export const summary=q=>'Tiền hàng '+currency(q.subtotal)+' · Phí giao '+currency(q.fee)+(q.discount?' (đã miễn)':'')+
 (q.carrier==='manual'?'':' · '+q.carrier.toUpperCase())+'\nTổng thanh toán '+currency(q.total)+' · Thu hộ '+currency(q.cod);
export function feeHint(p){
 return (p.mode==='free'?'Miễn phí vận chuyển':p.mode==='flat'?'Phí giao hàng đồng giá '+currency(p.fee):p.mode==='tiers'?'Phí cơ bản '+currency(p.fee)+p.rules.map(r=>', từ '+currency(r.key)+' phí '+currency(r.fee)).join(''):p.mode==='zone'?'Phí giao hàng tùy tỉnh/thành':'Phí theo báo giá của hãng')+(p.freeFrom?'. Miễn phí từ '+currency(p.freeFrom):'')+'.';
}
export async function book(c,o){
 const q=o.freight;
 ensure(c.account_ref===q.ref&&c.carrier===q.carrier,409,'Tài khoản vận chuyển đã thay đổi.');
 const adapter=carrierAdapters[c.carrier];
 if(!adapter)throw shippingError('CARRIER_ERROR','Hãng vận chuyển chưa được hỗ trợ.');
 const lines=o.items?.length?o.items:[{name:o.product_name,quantity:o.quantity,unit_price:o.unit_price}];
 return adapter.book(c,o,destination(o.address),lines,'SC-'+o.code);
}
async function bookGhn(c,o,d,lines,id){
 const q=o.freight;
 const {ghn,resolveGhnAddress}=await import('./ghn-auto.mjs');
 const address=await resolveGhnAddress(d,c);
 const r=await ghn('v2/shipping-order/create',c,{client_order_code:id,to_name:o.customer,to_phone:o.phone,to_address:o.address,...address,...q.box,payment_type_id:1,required_note:q.policy.note,service_type_id:2,cod_amount:q.cod,
  content:lines.map(l=>l.quantity+' × '+l.name+(l.size?' size '+l.size:'')).join(', ').slice(0,255)});
 ensure(r?.order_code,502,'Thiếu mã vận đơn.');
 return {code:r.order_code,fee:r.total_fee??null,status:'ready_to_pick',label:'Chờ lấy hàng',syncedAt:Date.now(),cod:q.cod};
}
async function bookGhtk(c,o,d,lines,id){
 const q=o.freight;
 const {addressDetail,ward,district,province}=resolveGhtkDistrict(d);
 const hamlet=addressDetail.split(',').map(part=>part.trim()).find(part=>/^(?:thôn|ấp|xóm|tổ|bản)\s+/iu.test(part))??'Khác';
 const r=await ghtkJson(c,'/services/shipment/order',{method:'POST',permission:'Tạo đơn hàng',missingDistrict:!district,body:{products:lines.map(l=>({name:l.name+(l.size?' size '+l.size:''),price:l.unit_price,quantity:l.quantity,
  weight:(l.parcel?.weight??q.box.weight/lines.reduce((n,v)=>n+v.quantity,0))/1000})),
  order:{id,...ghtkPickupFields(q.policy.origin),name:o.customer,tel:o.phone,address:addressDetail,ward,district,province,hamlet,is_freeship:1,pick_money:q.cod,value:q.subtotal,transport:'road',weight_option:'kilogram',total_weight:q.box.weight/1000}}});
 if(r.fee?.delivery===false)throw ghtkRouteError(district);
 if(typeof r.order?.label!=='string'||!r.order.label.trim())throw shippingError('BOOKING_UNCONFIRMED','GHTK chưa trả mã vận đơn. Tra mã SC-… để đối chiếu.',[],502);
 return {code:r.order.label,fee:r.order.fee==null?null:Number(r.order.fee)+Number(r.order.insurance_fee??0),status:'created',label:'Đã tạo vận đơn',syncedAt:Date.now(),cod:q.cod};
}
// Commit the claim before contacting a carrier. Ambiguous requests require reconciliation.
export async function dispatch(){
 await run("UPDATE shop_orders SET freight_state='check',updated=$1 WHERE freight_state='sending' AND updated<$2",Date.now(),Date.now()-180000);
 const o=await get(`WITH candidate AS (
 SELECT channel_id,code FROM shop_orders WHERE freight_state='queued' AND tracking='' AND archived_at IS NULL AND status IN ('new','packing')
 ORDER BY created LIMIT 1 FOR UPDATE SKIP LOCKED)
 UPDATE shop_orders s SET freight_state='sending',updated=GREATEST(updated+1,$1)
 FROM candidate x WHERE s.channel_id=x.channel_id AND s.code=x.code RETURNING s.*`,Date.now());
 if(!o)return;
 try{
 const {activePage}=await import('../shops/tenant.mjs');
 const {shopFeatures}=await import('../billing/plan-features.mjs');
  const c=await get('SELECT c.*,p.shop_id FROM shop_carriers c JOIN channels p ON p.id=c.channel_id WHERE c.channel_id=$1 AND c.carrier=$2',o.channel_id,o.freight.carrier);
  ensure(c&&await activePage(o.channel_id)&&(await shopFeatures(c.shop_id))?.order_management,409,'Kênh tạm dừng.');
  const shipment=await book(c,o);
  await run(`UPDATE shop_orders SET tracking=$3,carrier=$4,shipment=$5,freight_state='sent',
    ghn_shop=CASE WHEN $4='ghn' THEN $6 END,ghn_next=CASE WHEN $4='ghn' THEN $7::bigint END,updated=GREATEST(updated+1,$7)
    WHERE channel_id=$1 AND code=$2 AND freight_state='sending'`,o.channel_id,o.code,shipment.code,c.carrier,JSON.stringify(shipment),c.account_ref,Date.now());
 }catch(error){
  const ghtk=o.freight?.carrier==='ghtk';
  const reason=error?.errorCode??'BOOKING_FAILED';
  const diagnostic=error?.diagnostic;
  const hint=ghtk&&['BOOKING_ACCESS','BOOKING_UNCONFIRMED','BOOKING_REJECTED','ORDER_ID_EXIST','MISSING_DISTRICT','UNRESOLVED_ADDRESS'].includes(reason)
   ?error.message:ghtk?'Chưa xác minh được kết quả tạo vận đơn. Kiểm tra kết nối hãng và tra mã SC-… trước khi gửi lại.':null;
  const detail=ghtk?{bookingHint:hint,bookingError:{
   reason,httpStatus:diagnostic?.httpStatus??null,errorCode:diagnostic?.errorCode??null,logId:diagnostic?.logId??null
  }}:null;
  console.warn(JSON.stringify({event:'snailchat.freight.booking_failed',orderCode:o.code,
   carrier:o.freight?.carrier,reason,status:error?.status??null,...detail?.bookingError}));
  await run(`UPDATE shop_orders SET freight_state='check',updated=GREATEST(updated+1,$3),
    shipment=CASE WHEN $4::jsonb IS NULL THEN shipment ELSE COALESCE(shipment,'{}'::jsonb)||$4::jsonb END
    WHERE channel_id=$1 AND code=$2 AND freight_state='sending'`,o.channel_id,o.code,Date.now(),detail?JSON.stringify(detail):null);
 }
}

// Update the carrier snapshot only. A transit event cannot release reserved inventory.
export async function syncGhtk(){
 const now=Date.now();
 const o=await get(`WITH due AS (
   SELECT s.channel_id,s.code,c.sealed_token,c.account_ref,p.shop_id FROM shop_orders s
   JOIN shop_carriers c ON c.channel_id=s.channel_id AND c.carrier='ghtk'
   JOIN channels p ON p.id=s.channel_id
   WHERE s.carrier='ghtk' AND s.freight IS NOT NULL AND s.tracking<>'' AND s.archived_at IS NULL
     AND s.status IN ('new','packing','shipping') AND NOT (COALESCE(s.shipment,'{}'::jsonb) ? 'cancellationConfirmedAt') AND (s.freight_sync IS NULL OR s.freight_sync<=$1)
   ORDER BY s.freight_sync NULLS FIRST LIMIT 1 FOR UPDATE OF s SKIP LOCKED)
 UPDATE shop_orders o SET freight_sync=$2 FROM due WHERE o.channel_id=due.channel_id AND o.code=due.code
 RETURNING o.*,due.sealed_token,due.account_ref,due.shop_id`,now,now+900000);
 if(!o)return;
 const {activePage}=await import('../shops/tenant.mjs');
 const {shopFeatures}=await import('../billing/plan-features.mjs');
 if(!await activePage(o.channel_id)||!(await shopFeatures(o.shop_id))?.order_management)return;
 const {readShipment}=await import('./shipping.mjs');
 const shipment=await readShipment(o,o.tracking);
 await run(`UPDATE shop_orders SET shipment=$3,updated=GREATEST(updated+1,$4)
   WHERE channel_id=$1 AND code=$2 AND updated=$5 AND tracking=$6 AND archived_at IS NULL
   AND EXISTS(SELECT 1 FROM shop_carriers WHERE channel_id=$1 AND carrier='ghtk' AND sealed_token=$7)`,
   o.channel_id,o.code,JSON.stringify(shipment),Date.now(),o.updated,o.tracking,o.sealed_token);
}
