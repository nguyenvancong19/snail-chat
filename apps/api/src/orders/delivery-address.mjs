import {AppError} from '../http/validation.mjs';

export const deliveryAddressLabel=/^(?:gửi về|gui ve|giao đến|giao tới|giao về|ship về|địa chỉ(?: nhận hàng)?|dia chi|[đd]chi|[đd]\s*\/\s*c|[đd]c)(?:\s*[:,-]\s*|\s+)(.+)$/iu;
const wardPrefix=/^(?:phường|xã|thị trấn|đặc khu|p\.|x\.)\s*/iu;
export const districtPrefix=/^(?:quận|huyện|thị xã|q\.|h\.)(?:\s+|(?<=\.))/iu;
const fieldLabels={addressDetail:'số nhà/đường hoặc thôn/xóm',ward:'phường/xã',district:'quận/huyện',province:'tỉnh/thành'};

export function parseDeliveryAddress(value){
 const raw=String(value??'').trim();
 const input=deliveryAddressLabel.exec(raw)?.[1]??raw;
 const parts=input.split(',').map(v=>v.trim());
 let addressDetail='',ward='',district='',province='';
 if(parts.length<=2){
  if(wardPrefix.test(parts[0]))[ward,province='']=parts;
  else if(wardPrefix.test(parts[1]??''))[addressDetail,ward]=parts;
  else [addressDetail,province='']=parts;
 }else{
  province=parts.pop();
  if(districtPrefix.test(parts.at(-1))||
     parts.length===3&&!wardPrefix.test(parts[2]))district=parts.pop();
  ward=parts.pop();
  addressDetail=parts.join(', ');
 }
 const fields={addressDetail,ward,province};
 const missingFields=Object.keys(fields).filter(key=>fields[key].length<2);
 const errorCode=missingFields.length===1?({ward:'MISSING_WARD',province:'MISSING_PROVINCE',addressDetail:'MISSING_ADDRESS_DETAIL'})[missingFields[0]]:
  missingFields.length?'UNRESOLVED_ADDRESS':null;
 return {raw,addressDetail,ward,district,province,status:missingFields.length?'incomplete':'resolved',missingFields,errorCode};
}

export function shippingError(errorCode,message,missingFields=[],status=422){
 return Object.assign(new AppError(status,message),{errorCode,missingFields});
}
export function requireDeliveryAddress(value){
 const address=parseDeliveryAddress(value);
 if(address.errorCode)throw shippingError(address.errorCode,
  'Bạn bổ sung '+address.missingFields.map(key=>fieldLabels[key]).join(', ')+' để shop kiểm tra địa chỉ nhé.',address.missingFields);
 return address;
}

export function mergeDeliveryAddress(address,changes){
 const parsed=parseDeliveryAddress(address);
 return ['addressDetail','ward','district','province'].map(key=>changes[key]??parsed[key]).filter(Boolean).join(', ');
}
