import {shippingError} from './delivery-address.mjs';
import {unseal} from '../auth/crypto.mjs';
import {AppError,choicesOf,ensure,string} from '../http/validation.mjs';

const origin='https://services.giaohangtietkiem.vn';

const bookingPath='/services/shipment/order';
function bookingError(response,data,missingDistrict){
 const message=typeof data?.message==='string'?data.message.normalize('NFC').toLowerCase():'';
 const code=Number(data?.code??data?.status_code);
 const trace=value=>typeof value==='string'&&/^[a-z0-9_.:-]{1,80}$/i.test(value)?value:null;
 const errorCode=trace(data?.error_code??data?.error?.code);
 const diagnostic={httpStatus:response.status,errorCode,logId:trace(data?.log_id)};
 if(errorCode==='ORDER_ID_EXIST')return Object.assign(
  shippingError('ORDER_ID_EXIST','GHTK đã có đơn theo mã đối tác. Dùng Đồng bộ vận đơn để tra mã SC-….'),{diagnostic});
 if([401,403].includes(response.status)||[401,403].includes(code))return Object.assign(
  shippingError('BOOKING_ACCESS','GHTK từ chối xác thực hoặc quyền Tạo đơn hàng. Kiểm tra token và quyền đã cấp.'),{diagnostic});
 if(!data||response.status>=500)return Object.assign(
  shippingError('BOOKING_UNCONFIRMED','Chưa xác minh được kết quả tạo vận đơn GHTK. Tra mã SC-… trước khi thao tác lại.',[],502),{diagnostic});
 if(missingDistrict&&(data?.fee?.delivery===false||
    /\b(?:district|receiver_district|to_district)\b|quận\s*[/,]\s*huyện|quận hoặc huyện/iu.test(message))&&
    !/pick_|lấy hàng/u.test(message))return Object.assign(ghtkRouteError(false),{diagnostic});
 const hint=/cccd|cmnd|định danh|liên kết ngân hàng/u.test(message)
  ?'GHTK yêu cầu kiểm tra xác minh tài khoản hoặc liên kết ngân hàng trước khi tạo vận đơn.'
  :/pick_|lấy hàng/u.test(message)?'GHTK báo lỗi thông tin lấy hàng. Kiểm tra kho và người liên hệ trong GHTK.'
  :/địa chỉ|phường|quận|tỉnh|district|ward|province/u.test(message)
   ?'GHTK báo lỗi địa chỉ khi tạo vận đơn. Kiểm tra địa chỉ người nhận và kho lấy hàng.'
   :'GHTK từ chối đăng vận đơn. Đối chiếu mã SC-… và mã lỗi trước khi thao tác lại.';
 return Object.assign(shippingError('BOOKING_REJECTED',hint),{diagnostic});
}

async function request(connection,path,{onDiagnostic,method='GET',query,body,permission}){
 ensure(connection.carrier==='ghtk',400,'Tác vụ này chỉ áp dụng cho GHTK.');
 let token;
 try { token=unseal(connection.sealed_token); }
 catch { throw shippingError('BOOKING_ACCESS','Không mở được token GHTK. Hãy nhập lại token.',[],409); }
 const headers={Token:token,'Content-Type':'application/json'};
 if(connection.account_ref)headers['X-Client-Source']=connection.account_ref;
 const url=new URL(path,origin);
 if(query)url.search=new URLSearchParams(query).toString();
 let response;
 try {
  response=await fetch(url,{headers,redirect:'error',signal:AbortSignal.timeout(8000),method,
   ...(body===undefined?{}:{body:JSON.stringify(body)})});
 }catch{
  if(path===bookingPath)throw shippingError('BOOKING_UNCONFIRMED','Chưa xác minh được kết quả tạo vận đơn GHTK. Tra mã SC-… trước khi thao tác lại.',[],502);
  throw new AppError(502,method==='POST'?'Chưa xác minh được kết quả trên GHTK. Hãy đối chiếu vận đơn trước khi thử lại.':'Chưa kết nối được GHTK.');
 }
 if(path==='/services/shipment/fee'){
  if(!onDiagnostic)return response;
  // Only the authenticated shop-owner test supplies this callback.
  return {ok:response.ok,status:response.status,json:()=>response.json(),report(data){
   const redact=value=>token?value.split(token).join('[đã ẩn]'):value;
   const detail=typeof data?.message==='string'?redact(data.message)
    .replace(/[\p{Cc}\p{Cf}]/gu,' ').replace(/https?:\/\/\S+/gi,'[đã ẩn URL]').trim().slice(0,400):'';
   onDiagnostic(detail);
  }};
 }
 if(path===bookingPath)return response;
 if(response.status===401)throw new AppError(422,'GHTK từ chối token. Kiểm tra token còn hiệu lực và đã được duyệt.');
 if(response.status===403)throw new AppError(403,'GHTK từ chối quyền «'+permission+'». Kiểm tra quyền của token và cấu hình truy cập.');
 if(response.status===404)throw new AppError(404,'GHTK không tìm thấy tài nguyên yêu cầu.');
 ensure(response.status<500,502,'GHTK đang lỗi. Kiểm tra trạng thái trên trang của hãng.');
 return response;
}

export async function ghtkJson(connection,path,options){
 const response=await request(connection,path,options);
 const data=await response.json().catch(()=>null);
 const code=Number(data?.code??data?.status_code);
 const feeRequest=path==='/services/shipment/fee';
 if(path===bookingPath&&(!response.ok||data?.success!==true))throw bookingError(response,data,options.missingDistrict);

 if(!feeRequest&&code===401)throw new AppError(422,'GHTK từ chối token. Kiểm tra token còn hiệu lực và đã được duyệt.');
 if(!feeRequest&&code===403)throw new AppError(403,'GHTK từ chối quyền «'+options.permission+'». Kiểm tra quyền của token và cấu hình truy cập.');
 if(!response.ok||data?.success!==true){
  if(feeRequest){
   const message=typeof data?.message==='string'?data.message.normalize('NFC').toLowerCase():'';
   // Carrier error text can include credentials or delivery details. Log only fixed categories.
   const reason=[401,403].includes(response.status)||[401,403].includes(code)?'access':
    /cccd|cmnd|căn cước|định danh|liên kết ngân hàng|\bkyc\b/u.test(message)?'verification':
    /token (?:không hợp lệ|hết hạn)|invalid token|expired token|quyền truy cập|không có quyền|x-client-source/u.test(message)?'access':
    /địa chỉ|phường|quận|tỉnh|pick_address|district|province|ward/u.test(message)?'address':'unknown';
   const carrierCode=Number.isInteger(code)&&code>=100&&code<=599?code:null;
   const trace=value=>typeof value==='string'&&/^[a-z0-9_.:-]{1,80}$/i.test(value)?value:null;
   const diagnostic={httpStatus:response.status,carrierCode,reason,errorCode:trace(data?.error_code),logId:trace(data?.log_id)};
   response.report?.(data);
   console.warn(JSON.stringify({event:'snailchat.ghtk.fee_rejected',...diagnostic}));
   const hints={
    verification:'GHTK yêu cầu kiểm tra xác minh tài khoản trước khi tính phí.',
    access:'GHTK báo lỗi quyền truy cập khi tính phí. Shop kiểm tra quyền Tính phí và cấu hình kết nối.',
    address:'GHTK báo lỗi địa chỉ khi tính phí. Shop kiểm tra điểm lấy hàng và phường/xã, tỉnh/thành của địa chỉ giao.',
    unknown:'GHTK chưa chấp nhận thao tác «Tính phí». Shop kiểm tra báo cước trong phần Hãng vận chuyển.'
   };
   const missingFields=reason==='address'&&!/pick_|lấy hàng/u.test(message)
    ?/\b(?:district|to_district)\b|quận\s*[/,]\s*huyện|quận hoặc huyện/iu.test(message)&&options.missingDistrict?['district']:
     /thiếu (?:tên )?(?:phường|xã)|(?:ward).{0,16}required/u.test(message)?['ward']:[]
    :[];
   const error=missingFields[0]==='district'?ghtkRouteError(false):
    shippingError(missingFields[0]==='ward'?'MISSING_WARD':reason==='address'?'UNRESOLVED_ADDRESS':'CARRIER_ERROR',hints[reason],missingFields);
   throw Object.assign(error,{diagnostic});
  }
  throw new AppError(422,'GHTK chưa chấp nhận thao tác «'+options.permission+'». Kiểm tra dữ liệu và quyền của token.');
 }
 return data;
}

const fields=['pick_province','pick_district','pick_ward','pick_street','pick_hamlet',
 'customer_province','customer_district','customer_ward','customer_street','customer_hamlet'];
const required=(value)=>string(value,160,{required:true});
export async function ghtkLookup(connection,operation,input){
 if(operation==='warehouses')return ghtkJson(connection,'/services/shipment/list_pick_add',{permission:'Địa chỉ lấy hàng'});
 if(operation==='products')return ghtkJson(connection,'/services/kho-hang/thong-tin-san-pham',{
  query:{term:required(input.term)},permission:'Sản phẩm'});
 if(operation==='address-level4')return ghtkJson(connection,'/services/address/getAddressLevel4',{
  query:{province:required(input.province),district:required(input.district),ward_street:required(input.ward_street),address:required(input.address)},
  permission:'Lấy danh sách địa chỉ cấp 4'});
 const deliver=choicesOf(operation,['pick-time','deliver-time'])==='deliver-time';
 const mandatory=deliver?['pick_province','pick_district','customer_province','customer_district']:['pick_province','pick_district'];
 const query={};
 for(const field of fields){
  const value=string(input[field],160,{required:mandatory.includes(field)});
  if(value)query[field]=value;
 }
 if(deliver){
  query.pick_date=required(input.pick_date);
  ensure(/^\d{4}-\d{2}-\d{2}$/.test(query.pick_date),400,'Ngày lấy hàng phải theo mẫu YYYY-MM-DD.');
  query.pick_work_shift=choicesOf(String(input.pick_work_shift),['1','2','3']);
 }
 return ghtkJson(connection,'/services/shipment/'+operation,{query,permission:deliver?'Lấy danh sách ca giao dự kiến':'Lấy danh sách ca lấy dự kiến'});
}

export function dedupeAddress(address){
 const parts=String(address??'').split(',').map(part=>part.trim()).filter(Boolean);
 const key=part=>part.normalize('NFC').toLowerCase().replace(/\s+/g,' ');
 return parts.filter((part,index)=>index===0||key(part)!==key(parts[index-1])).join(', ');
}

export function ghtkPickupFields(origin){
 const contact={...(origin.name?{pick_name:origin.name}:{}),...(origin.tel?{pick_tel:origin.tel}:{})};
 if(origin.address_id)return {pick_address_id:origin.address_id,...contact};
 return {...contact,...Object.fromEntries(Object.entries({
  address:dedupeAddress(origin.address),province:ghtkPickupProvince(origin),
  district:origin.district,ward:origin.ward
 }).filter(([,value])=>value).map(([field,value])=>['pick_'+field,value]))};
}

export const ghtkDistrictHint='GHTK chưa hỗ trợ tuyến với địa chỉ giao hiện tại. Bạn bổ sung quận/huyện nếu có hoặc nhờ shop kiểm tra lại kho lấy hàng.';

export function ghtkRouteError(district){
 return district?shippingError('UNRESOLVED_ADDRESS','GHTK báo chưa hỗ trợ tuyến lấy và giao hàng này. Shop cần kiểm tra lại hai địa chỉ.'):
  shippingError('MISSING_DISTRICT',ghtkDistrictHint,['district']);
}

// Use verified legacy mappings only. Wards can span former districts.
const localityKey=value=>String(value??'').normalize('NFC').trim().toLowerCase()
 .replace(/^(?:thành phố|tp\.?|tỉnh|phường|xã|thị trấn|đặc khu)\s+/u,'').replace(/\s+/g,' ');
let configuredDistricts=[];
try{
 const entries=JSON.parse(process.env.GHTK_LEGACY_DISTRICTS||'[]');
 if(Array.isArray(entries))configuredDistricts=entries;
}catch{console.warn('GHTK_LEGACY_DISTRICTS không phải JSON hợp lệ.');}
export function resolveGhtkDistrict(address,entries=configuredDistricts){
 if(address.district)return address;
 const districts=new Set(entries.filter(entry=>entry&&
  localityKey(entry.province)===localityKey(address.province)&&localityKey(entry.ward)===localityKey(address.ward)&&
  typeof entry.district==='string'&&/^[\p{L}0-9 .-]{2,80}$/u.test(entry.district.trim())).map(entry=>entry.district.trim()));
 return districts.size===1?{...address,district:[...districts][0]}:address;
}

export function ghtkPickupProvince(origin){
 if(origin.province)return origin.province;
 const parts=(origin.address??'').split(',').map(part=>part.trim());
 const last=parts.at(-1);
 // The formatted warehouse address ends in the province, often without a prefix.
 if(parts.length>=2&&/^[\p{L}]+(?:[ .-]+[\p{L}]+)*$/u.test(last)&&
    parts.slice(0,-1).some(part=>/^(?:phường|xã|thị trấn)\s+/iu.test(part))&&
    !/^(?:phường|xã|thị trấn|quận|huyện|thị xã)\s+/iu.test(last))return last;
 return parts.slice(1).find(part=>/^(?:tỉnh|thành phố|tp\.?)\s+/iu.test(part));
}

export async function ghtkWarehouses(connection){
 const {data}=await ghtkLookup(connection,'warehouses',{});
 ensure(Array.isArray(data),502,'GHTK chưa trả danh sách kho hợp lệ.');
 return data.flatMap(row=>{
  const address_id=String(row?.pick_address_id??'').trim();
  const address=typeof row?.address==='string'?dedupeAddress(row.address):'';
  if(!address_id||address_id.length>100||!address)return [];
  const origin={address_id,address};
  for(const key of ['name','tel','province','district','ward']){
   const value=row['pick_'+key];
   if(typeof value==='string'&&value.trim())origin[key]=value.trim();
  }
  // Some GHTK warehouse responses only expose the formatted address.
  const parts=address.split(",").map(part=>part.trim());
  origin.ward ||= parts.find(part=>/^(?:phường|xã|thị trấn)\s+/iu.test(part));
  origin.province ||= ghtkPickupProvince(origin);
  origin.district ||= parts.find(part=>/^(?:quận|huyện|thị xã)\s+/iu.test(part));
  return [Object.fromEntries(Object.entries(origin).filter(([,value])=>value))];
 });
}

function trackingPath(tracking){
 return encodeURIComponent(ensure(/^[a-z0-9][a-z0-9._-]{0,99}$/i.test(tracking)&&tracking,400,'Mã vận đơn GHTK không hợp lệ.'));
}
export function readGhtkOrder(connection,tracking){
 return ghtkJson(connection,'/services/shipment/v2/'+trackingPath(tracking),{permission:'Trạng thái đơn hàng'});
}
export function cancelGhtk(connection,tracking){
 return ghtkJson(connection,'/services/shipment/cancel/'+trackingPath(tracking),{method:'POST',permission:'Hủy đơn hàng'});
}
export async function printGhtk(connection,tracking,pageSize='A6'){
 const response=await request(connection,'/services/label/'+trackingPath(tracking),{
  query:{page_size:choicesOf(pageSize,['A5','A6'])},permission:'In nhãn đơn hàng'});
 ensure(response.ok&&/^application\/pdf\b/i.test(response.headers.get('content-type')??''),422,'GHTK chưa trả nhãn PDF. Kiểm tra vận đơn và quyền in nhãn.');
 const reader=response.body?.getReader();
 ensure(reader,502,'Nhãn PDF GHTK bị trống.');
 const chunks=[];
 let size=0;
 for(;;){
  const {done,value}=await reader.read();
  if(done)break;
  size+=value.length;
  if(size>8*1024*1024){await reader.cancel();throw new AppError(502,'Nhãn PDF GHTK vượt giới hạn tải.');}
  chunks.push(Buffer.from(value));
 }
 const pdf=Buffer.concat(chunks,size);
 ensure(pdf.subarray(0,5).toString()==='%PDF-',502,'Tệp nhãn GHTK không hợp lệ.');
 return pdf;
}
