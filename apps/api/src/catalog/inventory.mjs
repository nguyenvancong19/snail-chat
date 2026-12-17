import {ensure} from '../http/validation.mjs';

export const sizeKey=v=>String(v??'').trim().replace(/\s+/g,'').replace(/[–—]/g,'-').toUpperCase();
export function parseInventory(description){
 const text=String(description??'');
 const match=/^Tồn theo size:\s*([^\n]+)$/imu.exec(text);
 if(!match)return {description:text};
 const counts={};
 const [list,sum]=match[1].split(/\.\s*Tổng:\s*/iu);
 for(const part of list.split(';')){
  const [raw,num,...rest]=part.trim().split('=');
  const key=sizeKey(raw);
  ensure(/^[A-Z0-9][A-Z0-9.-]{0,15}$/.test(key)&&!Object.hasOwn(counts,key)&&!rest.length&&/^\d{1,7}$/.test(num?.trim()??''),400,'Kiểm tra tồn theo size. Ví dụ M = 4; L = 2; XL = 0');
  counts[key]=Number(num);
 }
 ensure(Object.keys(counts).length<=40&&(!sum||parseInt(sum,10)===Object.values(counts).reduce((a,b)=>a+b,0)),400,'Tổng tồn không khớp số lượng theo size hoặc vượt 40 size.');
 return {counts,description:text.replace(match[0],'').trim()};
}
export const stockText=p=>Object.entries(p.size_stock??{}).map(([k,n])=>k+' '+(n?'còn '+n:'hết hàng')).join(', ');
export function resolveSize(product,size){
 const stock=product?.size_stock;
 if(!stock)return size;
 const key=sizeKey(size),keys=Object.keys(stock);
 if(!key)return keys.length===1?keys[0]:null;
 return Object.hasOwn(stock,key)?key:Object.hasOwn(stock,key+'CM')?key+'CM':null;
}
export function checkLine(p,l){
 if(!p?.size_stock)return {...l,available:!!p?.in_stock};
 const size=resolveSize(p,l.size),available=!!size&&p.size_stock[size]>=l.quantity;
 return {...l,size,available,stock_checked:available,...(!available?{stockIssue:p.sku+' · '+(size?(p.size_stock[size]===0?'Size '+size+' vừa hết hàng':'Không đủ số lượng size '+size):'Vui lòng chọn đúng size')+'. '+stockText(p)}:{})};
}
