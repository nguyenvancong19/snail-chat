import { requireDeliveryAddress, shippingError } from './delivery-address.mjs';
import { shopFeatures } from '../billing/plan-features.mjs';
import { activePage } from '../shops/tenant.mjs';
import { unseal } from '../auth/crypto.mjs';
import { get, run } from '../db/store.mjs';
import { AppError, ensure } from '../http/validation.mjs';
import { orderItems, orderTotal } from './order-lines.mjs';
import { readShipment } from './shipping.mjs';

const base='https://online-gateway.ghn.vn/shiip/public-api/';
const refreshInterval=5*60_000;
const terminal=new Set(['delivered','returned','cancel','lost','damage']);
const shipping=new Set(['picked','storing','transporting','sorting','delivering','delivery_fail','waiting_to_return','return']);
const catalogCache=new Map();

function ghnDiagnostic(path,reason,code=null){
  console.warn(JSON.stringify({event:'snailchat.ghn.address_or_api_error',path:path.split('?')[0],reason,code}));
}

export async function ghn(path, connection, body) {
  const headers={Token:unseal(connection.sealed_token),ShopId:connection.account_ref};
  if(body)headers['Content-Type']='application/json';
  let response;
  try {
    response=await fetch(base+path,{headers,method:body?'POST':'GET',body:body&&JSON.stringify(body),
      redirect:'error',signal:AbortSignal.timeout(10_000)});
  }catch {ghnDiagnostic(path,'network');throw new AppError(502,'Chưa có phản hồi từ GHN. Kiểm tra trạng thái vận đơn trước khi thao tác lại.');}
  const payload=await response.json().catch(()=>null);
  const code=Number(payload?.code)||response.status;
  if(!response.ok||code!==200||!payload)ghnDiagnostic(path,'api_rejected',code);
  if([401,403].includes(code))throw new AppError(502,'GHN từ chối xác thực. Kiểm tra API token và Shop ID.');
  ensure(response.ok&&code===200&&payload,502,
    'GHN chưa xác nhận yêu cầu (mã '+code+'). Kiểm tra kết nối và cấu hình giao hàng.');
  return payload.data;
}

async function locations(path, connection) {
  const cached=catalogCache.get(path);
  if(cached?.expires>Date.now())return cached.data;
  const data=await ghn(path,connection);
  if(!Array.isArray(data)||!data.length)ghnDiagnostic(path,'empty_or_invalid_catalog');
  ensure(Array.isArray(data)&&data.length,502,'GHN chưa trả danh mục địa chỉ.');
  catalogCache.set(path,{data,expires:Date.now()+6*60*60_000});
  return data;
}

const addressKey=(value)=>String(value??'').normalize('NFC').toLowerCase().replace(/^[\p{P}\s]+|[\p{P}\s]+$/gu,'')
  .replace(/^(?:thành phố|tp|tỉnh|phường|xã|đặc khu|p|x)(?:\.\s*|\s+)/u,'').replace(/\s+/g,' ');
const foldedAddressKey=value=>addressKey(String(value??'').normalize('NFD').replace(/\p{M}/gu,'')
  .replace(/đ/gi,'d').replace(/^(?:thanh pho|tinh|phuong|xa|dac khu)\s+/iu,''));
const locationName=item=>item.name||item.ProvinceName||item.WardName;
function matchedLocation(items, value) {
  const entries=items.filter(item=>item&&locationName(item));
  const active=entries.filter(item=>Number(item.status)===1);
  for(const pool of [active,entries]){
    for(const keyOf of [addressKey,foldedAddressKey]){
      const key=keyOf(value);
      if(!key)return null;
      const canonical=pool.filter(item=>keyOf(locationName(item))===key);
      if(canonical.length)return canonical.length===1?canonical[0]:null;
      const aliases=pool.filter(item=>Array.isArray(item.extension_names)&&
        item.extension_names.some(name=>keyOf(name)===key));
      if(aliases.length)return aliases.length===1?aliases[0]:null;
    }
  }
  return null;
}
const locationId=value=>{
  const id=typeof value==='number'||typeof value==='string'&&/^\d+$/.test(value)?Number(value):NaN;
  return Number.isSafeInteger(id)&&id>0?id:null;
};

export async function resolveGhnAddress(address, connection, forFee=false) {
  const {province:provinceInput,ward:wardInput}=typeof address==='string'?requireDeliveryAddress(address):address;
  const provinces=await locations('v3/master-data/province/all?offset=0&limit=200',connection);
  const province=matchedLocation(provinces,provinceInput);
  if(!province)ghnDiagnostic('v3/master-data/province/all','province_no_unique_match');
  if(!province)throw shippingError('UNRESOLVED_ADDRESS','Không tìm thấy tỉnh/thành theo danh mục GHN.', ['province']);
  const provinceId=locationId(province._id)??locationId(province.ProvinceID);
  ensure(provinceId,502,'GHN chưa trả mã tỉnh/thành hợp lệ.');
  const wards=await locations('v3/master-data/ward/all-by-province-id?offset=0&limit=200&province_id='+provinceId,connection);
  const ward=matchedLocation(wards,wardInput);
  if(!ward)ghnDiagnostic('v3/master-data/ward/all-by-province-id','ward_no_unique_match');
  if(!ward)throw shippingError('UNRESOLVED_ADDRESS','Không tìm thấy phường/xã trong tỉnh/thành đã nhập theo danh mục GHN.', ['ward']);
  const wardId=locationId(ward._id)??locationId(ward.WardID);
  ensure(wardId,502,'GHN chưa trả mã phường/xã hợp lệ.');
  if(forFee)return {id:wardId};
  return {to_ward_name:locationName(ward),to_province_name:locationName(province),is_new_to_address:true};
}

async function createShipment(order) {
  const {length,width,height,weight,payment,note,cod}=order.ghn_config;
  const codAmount=cod?orderTotal(order):0;
  ensure(codAmount<=50_000_000,422,'Tiền thu hộ vượt giới hạn 50 triệu đồng của GHN.');
  const address=await resolveGhnAddress(requireDeliveryAddress(order.address),order);
  const data=await ghn('v2/shipping-order/create',order,{
    client_order_code:'SC-'+order.code,to_name:order.customer,to_phone:order.phone,to_address:order.address,...address,
    weight,length,width,height,payment_type_id:payment,required_note:note,service_type_id:2,cod_amount:codAmount,
    content:orderItems(order).map((line)=>line.quantity+' × '+line.name+(line.size?' size '+line.size:'')).join(', ').slice(0,255),
  });
  const code=data?.order_code;
  ensure(typeof code==='string'&&/^[a-z0-9]{1,50}$/i.test(code),502,'GHN chưa trả mã vận đơn. Hệ thống sẽ thử lại cùng mã đơn.');
  return {code,status:'ready_to_pick',label:'Chờ lấy hàng',expected:typeof data.expected_delivery_time==='string'?data.expected_delivery_time:'',
    carrierCreated:typeof data.created_date==='string'?data.created_date:'',carrierUpdated:'',cod:codAmount,fee:Number.isSafeInteger(data.total_fee)?data.total_fee:null,syncedAt:Date.now()};
}

async function claimOrder() {
  const now=Date.now();
  return get(`WITH due AS (
    SELECT o.channel_id,o.code,c.sealed_token,c.account_ref,tenant.id AS shop_id FROM shop_orders o
    JOIN shop_carriers c ON c.channel_id=o.channel_id AND c.carrier='ghn' AND c.account_ref=o.ghn_shop
    JOIN channels p ON p.id=o.channel_id JOIN entitled_shop_channels entitlement ON entitlement.id=p.id JOIN shops tenant ON tenant.id=p.shop_id AND tenant.status='ACTIVE'
      AND (tenant.expired_at IS NULL OR tenant.expired_at>$1) JOIN users u ON u.id=tenant.owner_id AND u.active=1
    JOIN subscription_plans plan ON plan.code=tenant.subscription_plan AND COALESCE((plan.feature_flags->>'orders')::boolean,plan.order_management)
    WHERE o.archived_at IS NULL AND o.ghn_next<=$1 AND ((o.tracking='' AND c.auto_config IS NOT NULL AND o.status IN ('new','packing'))
      OR (o.tracking<>'' AND o.carrier='ghn'))
    ORDER BY o.ghn_next LIMIT 1 FOR UPDATE OF o SKIP LOCKED
  ) UPDATE shop_orders o SET ghn_next=$2 FROM due
    WHERE o.channel_id=due.channel_id AND o.code=due.code
    RETURNING o.*,due.sealed_token,due.account_ref,due.shop_id`,now,now+90_000);
}

export async function syncGhnOrders() {
  const order=await claimOrder();
  if(!order||!await activePage(order.channel_id)||!(await shopFeatures(order.shop_id))?.order_management)return;
  try{
    const shipment=order.tracking?await readShipment({...order,carrier:'ghn'},order.tracking):await createShipment(order);
    if(shipment.feePending&&order.shipment?.fee>0){
      shipment.fee=order.shipment.fee;
      shipment.feeKind=order.shipment.feeKind;
    }
    shipment.expected||=order.shipment?.expected??'';
    shipment.carrierCreated||=order.shipment?.carrierCreated??'';
    const next=terminal.has(shipment.status)&&!shipment.feePending?null:Date.now()+refreshInterval;
    const status=shipment.status==='delivered'?'delivered':['cancel','returned'].includes(shipment.status)?'cancelled':
      shipping.has(shipment.status)?'shipping':'';
    await run(`UPDATE shop_orders SET carrier='ghn',tracking=$4,shipment=$5,ghn_next=$6,ghn_attempts=0,ghn_error=NULL,
      updated=GREATEST(updated+1,$8),
      history=CASE WHEN $7<>'' AND status<>$7 THEN history||jsonb_build_array(jsonb_build_object('status',$7::text,'at',$8::bigint)) ELSE history END,
      status=CASE WHEN $7<>'' THEN $7 ELSE status END
      WHERE channel_id=$1 AND code=$2 AND ghn_next=$3`,
    order.channel_id,order.code,order.ghn_next,shipment.code,JSON.stringify(shipment),next,status,Date.now());
  }catch(error){
    const attempts=order.ghn_attempts+1;
    const next=error.status===422&&!order.tracking?null:Date.now()+Math.min(60,2**Math.min(attempts,6))*60_000;
    await run(`UPDATE shop_orders SET ghn_next=$4,ghn_attempts=$5,ghn_error=$6 WHERE channel_id=$1 AND code=$2 AND ghn_next=$3`,
      order.channel_id,order.code,order.ghn_next,next,attempts,
      error instanceof AppError?error.message:'Chưa kết nối được GHN. Hệ thống sẽ thử lại.');
  }
}
