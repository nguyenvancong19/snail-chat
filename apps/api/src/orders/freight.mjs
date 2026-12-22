import {ghtkJson,ghtkPickupProvince} from './ghtk.mjs';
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
 const route=choicesOf(x.route,['manual','ghn','ghtk','cheapest','buyer']);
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
export function destination(address){
 const parts=address.split(',').map(v=>v.trim());
 ensure(parts.length>=3&&parts.every(v=>v.length>=2),422,'Gửi địa chỉ gồm số nhà và đường, phường/xã, tỉnh/thành, cách nhau bằng dấu phẩy.');
 const province=parts.pop(),district=/^(quận|huyện|thị xã|q\.)\s*/iu.test(parts.at(-1))?parts.pop():'',ward=parts.pop();
 ensure(parts.length&&ward&&province,422,'Thiếu tên đường hoặc phường/xã.');
 return {address:parts.join(', '),ward,province,district};
}
// GHTK permits three-level addresses and legacy addresses with a district.
function ghtkDestination(address){
 const parsed=destination(address);
 const parts=address.split(',').map(part=>part.trim());
 if(!parsed.district&&parts.length===4&&
    !/^(?:phường|xã|thị trấn|p\.|x\.)\s*/iu.test(parts[2])&&
    (/^(?:phường|xã|thị trấn|p\.|x\.)\s*/iu.test(parts[1])||
     (/^\d/u.test(parts[0])&&!/\d/.test(parts[1]+parts[2])))){
  return {address:parts[0],ward:parts[1],district:parts[2],province:parts[3]};
 }
 return parsed;
}
export async function rate(c,p,d,address,box,subtotal,onDiagnostic){
 if(c.carrier==='ghn'){
 const {ghn,resolveGhnAddress}=await import('./ghn-auto.mjs');
  const loc=await resolveGhnAddress([d.address,d.ward,d.province].join(", "),c,true);
  const res=await ghn('v2/shipping-order/fee',c,{...box,service_type_id:2,is_new_to_address:true,to_ward_id_v2:loc.id,to_address_v2:address,insurance_value:0});
  return {carrier:'ghn',ref:c.account_ref,cost:amount(res?.total,50000000)};
 }
 const {district,...destinationFields}=ghtkDestination(address);
 const o=p.origin;
 const province=ghtkPickupProvince(o);
 const pickup=o.address_id?{pick_address_id:o.address_id,
  ...(province?{pick_province:province}:{}),...(o.ward?{pick_ward:o.ward}:{})
 }:{
  ...(o.address?{pick_address:o.address}:{}),...(o.province?{pick_province:o.province}:{}),
  ...(o.district?{pick_district:o.district}:{}),...(o.ward?{pick_ward:o.ward}:{})
 };
 const query=new URLSearchParams({...destinationFields,...(district?{district}:{}),...pickup,
  weight:String(box.weight),value:String(subtotal),transport:'road'});
 const {fee}=await ghtkJson(c,'/services/shipment/fee',{query,permission:'Tính phí',onDiagnostic});
 ensure(fee?.delivery!==false,422,'GHTK báo chưa hỗ trợ tuyến lấy và giao hàng này. Shop cần kiểm tra lại hai địa chỉ hoặc chọn hãng khác.');
 ensure(fee?.delivery===true&&fee.fee!=null,422,'GHTK chưa trả báo cước hợp lệ. Shop cần kiểm tra cấu hình lấy hàng và thử lại.');
 return {carrier:'ghtk',ref:c.account_ref,cost:amount(Number(fee.fee)+Number(fee.insurance_fee??0),50000000)};
}
export async function quote(id,p,items,address,choice='',paid=0){
 if(!p)return null;
 const d=destination(address),box=pack(p,items);
 const subtotal=items.reduce((n,l)=>n+l.unit_price*l.quantity,0);
 let result={carrier:'manual',cost:null};
 if(p.route!=='manual'){
  const routes=p.route==='cheapest'||p.route==='buyer'?['ghn','ghtk']:[p.route];
  if(p.route==='buyer'){
   ensure(routes.includes(choice),422,'Gửi lại Họ tên | Số điện thoại | Địa chỉ | GHN hoặc GHTK để chọn hãng.');
   routes.splice(0,2,choice);
  }
  const links=await all('SELECT * FROM shop_carriers WHERE channel_id=$1 AND carrier=ANY($2::text[])',id,routes);
  ensure(links.length,422,'Shop cần kiểm tra kết nối giao hàng.');
  const rates=await Promise.allSettled(links.map(c=>rate(c,p,d,address,box,subtotal)));
  const ok=rates.filter(r=>r.status==='fulfilled').map(r=>r.value).sort((a,b)=>a.cost-b.cost);
  if(!ok.length)throw rates[0].reason;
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
 const q=o.freight,p=q.policy;
 ensure(c.account_ref===q.ref&&c.carrier===q.carrier,409,'Tài khoản vận chuyển đã thay đổi.');
 const lines=o.items?.length?o.items:[{name:o.product_name,quantity:o.quantity,unit_price:o.unit_price}];
 const id='SC-'+o.code;
 if(c.carrier==='ghn'){
 const {ghn,resolveGhnAddress}=await import('./ghn-auto.mjs');
  const d=destination(o.address);
  const address=await resolveGhnAddress([d.address,d.ward,d.province].join(", "),c);
  const r=await ghn('v2/shipping-order/create',c,{client_order_code:id,to_name:o.customer,to_phone:o.phone,to_address:o.address,...address,...q.box,payment_type_id:1,required_note:p.note,service_type_id:2,cod_amount:q.cod,
   content:lines.map(l=>l.quantity+' × '+l.name+(l.size?' size '+l.size:'')).join(', ').slice(0,255)});
  ensure(r?.order_code,502,'Thiếu mã vận đơn.');
  return {code:r.order_code,fee:r.total_fee??null,status:'ready_to_pick',label:'Chờ lấy hàng',syncedAt:Date.now(),cod:q.cod};
 }
 const origin=p.origin;
 const r=await ghtkJson(c,'/services/shipment/order',{method:'POST',permission:'Tạo đơn hàng',body:{products:lines.map(l=>({name:l.name+(l.size?' size '+l.size:''),price:l.unit_price,quantity:l.quantity,
  weight:(l.parcel?.weight??q.box.weight/lines.reduce((n,v)=>n+v.quantity,0))/1000})),
  order:{id,...Object.fromEntries(Object.entries(origin).map(([k,v])=>['pick_'+k,v])),name:o.customer,tel:o.phone,...ghtkDestination(o.address),hamlet:'Khác',is_freeship:1,pick_money:q.cod,value:q.subtotal,transport:'road',weight_option:'kilogram',total_weight:q.box.weight/1000}}});
 ensure(r.order?.label,502,'Thiếu mã vận đơn.');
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
 }catch{
  await run("UPDATE shop_orders SET freight_state='check',updated=GREATEST(updated+1,$3) WHERE channel_id=$1 AND code=$2 AND freight_state='sending'",o.channel_id,o.code,Date.now());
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
