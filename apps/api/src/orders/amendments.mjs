import {createHash,randomBytes} from 'node:crypto';
import {all,get,run,transaction} from '../db/store.mjs';
import {AppError,ensure} from '../http/validation.mjs';
import {sizeKey,resolveSize} from '../catalog/inventory.mjs';
import {quote,summary,currency} from './freight.mjs';

const tables=new Map([['draft','order_drafts'],['pending','order_verifications'],['order','shop_orders']]);
const rand=()=>randomBytes(8).toString('hex').toUpperCase();
const lines=o=>o.items?.length?o.items:[{sku:o.sku,name:o.product_name||o.sku,quantity:o.quantity,unit_price:o.unit_price}];
const sum=rows=>rows.reduce((s,r)=>s+r.quantity*r.unit_price,0);
const hash=obj=>createHash('sha256').update(JSON.stringify(obj)).digest('hex');
const key=l=>({sku:l.sku,quantity:l.quantity,size:l.size||null});
const printable=l=>l.quantity+' × '+l.name+' ('+l.sku+')'+(l.size?' · size '+l.size:'');
const valid=(ok,msg)=>ensure(ok,409,msg);
const stale='Đơn đã thay đổi hoặc hết hạn. Vui lòng kiểm tra lại trước khi sửa.';
const open="state IN ('customer','shop')";
export const defaults={draft:true,pending:true,order:true,packing:true,separate:true};
export function locked(o){
 return !!(o.tracking||o.shipment||o.archived_at||o.ghn_next||o.ghn_attempts||o.ghn_error||
   (o.freight_state&&o.freight_state!=='ready'));
}
async function load(id,kind,code,sender){
 const table=tables.get(kind);
 valid(table,'Không xác định được loại đơn.');
 const channel=await get('SELECT shipping_policy,amendment_settings,orders_enabled FROM channels WHERE id=$1 FOR SHARE',id);
 valid(channel?.orders_enabled,'Shop cần bật chốt đơn tự động trước khi nhận thay đổi.');
 const o=await get('SELECT * FROM '+table+' WHERE channel_id=$1 AND code=$2 FOR UPDATE',id,code);
 valid(o?.sender_id&&(!sender||sender===o.sender_id),stale);
 if(kind==='draft')valid(o.expires>Date.now(),stale);
 if(kind==='pending')valid(o.status==='pending',stale);
 if(kind==='order')valid(['new','packing'].includes(o.status)&&!locked(o),'Đơn đã chuyển xử lý vận chuyển hoặc có vận đơn. Shop cần kiểm tra với hãng. Bạn có thể đặt đơn riêng.');
 const settings={...defaults,...channel.amendment_settings};
 valid(settings[o.status==='packing'?'packing':kind],'Shop đang tắt thay đổi ở bước này. Bạn liên hệ nhân viên nhé.');
 return {o,policy:channel.shipping_policy,version:hash([o,channel.shipping_policy])};
}

// Run under the caller's transaction. Catalog locks always precede balance locks.
async function calculate(o,kind,requested,policy){
 const id=o.channel_id,code=o.code;
 valid(Array.isArray(requested)&&requested.length>0&&requested.length<=12,'Mỗi đơn cần từ 1 đến 12 mã.');
 const wanted=requested.map(l=>({sku:String(l?.sku||'').trim().toUpperCase(),size:sizeKey(l?.size),quantity:l?.quantity}));
 valid(new Set(wanted.map(l=>l.sku)).size===wanted.length&&wanted.every(l=>l.sku&&l.sku.length<=50&&Number.isInteger(l.quantity)&&l.quantity>=1&&l.quantity<=99&&/^[A-Z0-9.-]{0,16}$/.test(l.size)),'Mỗi mã chỉ xuất hiện một lần. Số lượng từ 1 đến 99.');
 const skus=[...new Set([...lines(o),...wanted].map(l=>l.sku))];
 const products=await all('SELECT sku,name,price,in_stock,size_stock,parcel FROM catalog_products WHERE channel_id=$1 AND sku=ANY($2::text[]) ORDER BY sku FOR UPDATE',id,skus);
 const held=kind==='draft'?[]:await all('SELECT * FROM inventory_allocations WHERE channel_id=$1 AND code=$2 ORDER BY sku FOR UPDATE',id,code);
 const phase=kind==='pending'?'held':'sold';
 valid(held.every(h=>h.phase===phase&&lines(o).some(l=>l.sku===h.sku&&h.quantity===l.quantity&&(!l.size||sizeKey(l.size)===h.size)))&&
   (kind==='draft'||lines(o).every(l=>!l.stock_checked||held.some(h=>h.sku===l.sku))),'Cần đối chiếu tồn kho đã giữ với shop.');
 const items=wanted.map(l=>{
  const p=products.find(p=>p.sku===l.sku);
  valid(p&&Number.isSafeInteger(p.price)&&p.price>0,'Không tìm được giá hợp lệ cho '+l.sku+'.');
  const old=lines(o).find(v=>v.sku===l.sku);
  const credit=held.find(h=>h.sku===l.sku);
  const size=resolveSize(p,l.size)||null;
  if(p.size_stock){
   valid(size,'Chọn size cho '+l.sku+' trong các size '+Object.keys(p.size_stock).join(', ')+'.');
   valid(p.size_stock[size]+(credit?.size===size?credit.quantity:0)>=l.quantity,l.sku+' không đủ hàng size '+size+'.');
  }else valid(p.in_stock&&!credit&&(!size||size===sizeKey(old?.size)&&l.quantity<=old.quantity),'Cần shop xác minh tồn kho '+l.sku+'.');
  const same=old&&sizeKey(old.size)===sizeKey(size);
  if(kind!=='draft'&&same&&old.unit_price!==p.price&&l.quantity>old.quantity)valid(false,'Giá của mã này đã đổi. Bạn đặt riêng phần mua thêm nhé.');
  return {sku:p.sku,name:p.name,quantity:l.quantity,size,unit_price:kind!=='draft'&&same?old.unit_price:p.price,
    parcel:p.parcel,stock_checked:!!p.size_stock,...(same&&old.variant_reviewed?{variant_reviewed:true}:{}),...(same&&old.color?{color:old.color}:{})};
 });
 valid(JSON.stringify(lines(o).map(key))!==JSON.stringify(items.map(key)),'Đơn chưa có thay đổi.');
 valid(!o.freight||policy,'Shop cần kiểm tra chính sách phí giao hàng cũ.');
 const freight=policy&&o.address?await quote(id,policy,items,o.address,o.freight?.carrier,o.freight?.paid??0):null;
 const total=freight?.total??sum(items);
 valid(Number.isSafeInteger(total)&&total<=1000000000,'Tổng tiền vượt giới hạn.');
 return {items,freight,total,held,phase,version:hash([items,freight?{...freight,at:0}:null])};
}

async function reconcile(o,{items,held,phase}){
 const id=o.channel_id;
 for(const sku of [...new Set([...held,...items.filter(i=>i.stock_checked)].map(i=>i.sku))].sort()){
  const old=held.find(i=>i.sku===sku),next=items.find(i=>i.sku===sku&&i.stock_checked);
  if(old&&next&&old.size===next.size&&old.quantity===next.quantity)continue;
  const b=await get('SELECT counts FROM inventory_balances WHERE channel_id=$1 AND sku=$2 FOR UPDATE',id,sku);
  valid(b&&(!old||Object.hasOwn(b.counts,old.size))&&(!next||Object.hasOwn(b.counts,next.size)),'Không thể đối chiếu tồn theo size.');
  if(old)b.counts[old.size]+=old.quantity;
  if(next)valid((b.counts[next.size]-=next.quantity)>=0,'Sản phẩm vừa hết hàng.');
  await run('UPDATE inventory_balances SET counts=$3,revision=revision+1 WHERE channel_id=$1 AND sku=$2',id,sku,JSON.stringify(b.counts));
  if(old)await run('DELETE FROM inventory_allocations WHERE channel_id=$1 AND code=$2 AND sku=$3',id,o.code,sku);
  if(next)await run('INSERT INTO inventory_allocations(channel_id,code,sku,size,quantity,phase) VALUES($1,$2,$3,$4,$5,$6)',id,o.code,sku,next.size,next.quantity,phase);
 }
}
export async function propose(id,kind,code,requested,author,sender,expected){
 return transaction(async()=>{
  const {o,policy,version}=await load(id,kind,code,sender);
  if(expected)valid(expected===hash(o),stale);
  const calc=await calculate(o,kind,typeof requested==='function'?requested(lines(o)):requested,policy);
  const token=rand(),now=Date.now(),state=o.status==='packing'?'shop':'customer';
  const until=Math.min(now+600000,o.expires??Infinity);
  valid(until>now,stale);
  const before=o.freight?.total??sum(lines(o));
  const message=['Đề nghị sửa đơn '+code+' · Trước '+currency(before),...calc.items.map(printable),
   calc.freight?summary(calc.freight):'Tiền hàng mới '+currency(calc.total)+(o.address?'':' (chưa tính phí giao)'),
   'Để áp dụng, gửi ĐỒNG Ý '+token+' trước '+new Date(until).toLocaleTimeString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})+'. Gửi BỎ SỬA '+token+' để giữ đơn cũ.'].join('\n');
  valid(message.length<=1000,'Đề nghị quá dài. Shop cần hỗ trợ.');
  await run("UPDATE order_amendments SET state='superseded' WHERE channel_id=$1 AND kind=$2 AND code=$3 AND "+open,id,kind,code);
  await run(`INSERT INTO order_amendments(channel_id,token,sender_id,kind,code,version,before_items,items,before_total,total,state,author,created,expires,message)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,id,token,o.sender_id,kind,code,hash([version,calc.version]),JSON.stringify(lines(o)),JSON.stringify(calc.items),before,calc.total,state,author,now,until,message);
  return {token,state,message:state==='shop'?'Đơn '+code+' đang đóng gói. Shop cần duyệt thay đổi trước khi gửi bạn xác nhận.':message};
 });
}

export async function decide(id,token,action,sender=null){
 return transaction(async()=>{
  const ref=await get('SELECT kind,code,sender_id FROM order_amendments WHERE channel_id=$1 AND token=$2',id,token);
  valid(ref&&(!sender||sender===ref.sender_id),'Mã thay đổi không hợp lệ.');
  valid(sender?action==='accept'||action==='reject':action==='approve'||action==='reject','Không có quyền xác nhận.');
  const base=action==='reject'?null:await load(id,ref.kind,ref.code,ref.sender_id);
  const a=await get('SELECT * FROM order_amendments WHERE channel_id=$1 AND token=$2 FOR UPDATE',id,token);
  valid(a.expires>Date.now()&&['customer','shop'].includes(a.state),'Đề nghị đã xử lý, bị thay thế hoặc hết hạn.');
  const update=state=>run('UPDATE order_amendments SET state=$3,applied=$4 WHERE channel_id=$1 AND token=$2',id,token,state,Date.now());
  if(action==='reject'){await update('rejected');return 'Đã bỏ đề nghị sửa. Đơn ban đầu được giữ nguyên.';}
  valid(a.state===(action==='approve'?'shop':'customer'),'Đơn đang chờ đúng bên xác nhận.');
  const {o,policy,version}=base;
  const calc=await calculate(o,a.kind,a.items,policy);
  valid(hash([version,calc.version])===a.version,'Đơn, giá hoặc phí giao đã thay đổi. Vui lòng yêu cầu báo lại trước khi xác nhận.');
  valid(a.expires>Date.now(),'Đề nghị đã hết hạn khi kiểm tra lại phí. Hãy tạo đề nghị mới.');
  if(action==='approve'){await update('customer');return a.message;}
  const {items,freight}=calc,first=items[0],now=Date.now();
  if(a.kind!=='draft')await reconcile(o,calc);
  const args=[id,a.code,first.sku,first.quantity,first.unit_price,JSON.stringify(items),freight?JSON.stringify(freight):null];
  const fields='sku=$3,quantity=$4,unit_price=$5,items=$6,freight=$7';
  let message='Đã cập nhật đơn '+a.code+'. Tổng mới '+currency(calc.total)+'.';
  if(a.kind==='draft'){
   const next=rand();
   await run('UPDATE order_drafts SET '+fields+',code=$8,expires=$9 WHERE channel_id=$1 AND code=$2',...args,next,now+1800000);
   const labels={name:'họ tên người nhận',phone:'số điện thoại',address:'địa chỉ giao hàng',...(policy?.route==='buyer'?{carrier:'hãng giao hàng'}:{})};
   const missing=Object.keys(labels).filter(k=>!o.delivery_fields?.[k]);
   message='Đã sửa đơn nháp. '+(o.customer?'Để chốt đơn, gửi XÁC NHẬN '+next+'.':missing.length?'Bạn gửi thêm '+missing.map(k=>labels[k]).join(', ')+' nhé.':'Shop đã lưu đủ thông tin nhận hàng. Bạn nhắn lên đơn để shop kiểm tra lại và gửi mã xác nhận nhé.');
  }else if(a.kind==='pending'){
   await run('UPDATE order_verifications SET '+fields+',confirmed_at=$8 WHERE channel_id=$1 AND code=$2',...args,now);
   message+=' Shop sẽ tiếp tục xác minh thông tin.';
  }else{
   const state=freight&&freight.carrier!=='manual'?(freight.policy.auto?'queued':'ready'):null;
   await run('UPDATE shop_orders SET '+fields+',product_name=$8,updated=GREATEST(updated+1,$9),freight_state=$10,history=history||$11::jsonb WHERE channel_id=$1 AND code=$2',
     ...args,first.name,now,state,JSON.stringify([{status:o.status,at:now,amendment:token,before:a.before_total,total:a.total}]));
  }
  await update('applied');
  return message;
 });
}

export async function listChanges(id){
 const channel=await get('SELECT amendment_settings FROM channels WHERE id=$1',id);
 const orders=[];
 for(const [kind,table] of tables){
  const filter=kind==='draft'?'expires>'+Date.now():kind==='pending'?"status='pending'":"archived_at IS NULL AND status IN ('new','packing')";
  for(const row of await all("SELECT * FROM "+table+" WHERE channel_id=$1 AND sender_id<>'' AND "+filter+" ORDER BY "+({order:'updated',pending:'confirmed_at',draft:'expires'})[kind]+" DESC LIMIT 100",id)){
   orders.push({kind,code:row.code,customer:row.customer,status:row.status||kind,version:hash(row),locked:locked(row),items:lines(row).map(l=>({...key(l),name:l.name}))});
  }
 }
 const changes=await all(`SELECT token,code,kind,before_total,total,message,author,created,expires,before_items,items,
  CASE WHEN state IN ('shop','customer') AND expires<=$2 THEN 'expired' ELSE state END AS state
  FROM order_amendments WHERE channel_id=$1 ORDER BY created DESC LIMIT 100`,id,Date.now());
 const products=await all('SELECT sku,name,size_stock FROM catalog_products WHERE channel_id=$1 ORDER BY name',id);
 return {orders,changes,products,settings:{...defaults,...channel.amendment_settings}};
}

const clean=t=>t.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replaceAll('đ','d').replace(/[^a-z0-9_-]+/g,' ').trim();
const contains=(s,k)=>(' '+s+' ').includes(' '+k+' ');
export async function changeMessage(c,sender,text,createSeparate){
 const input=clean(text.replace(/bỏ (?!món|bớt)/iu,'bỏ món '));
 if(/\b(?:tu van|xem|hoi|goi y|gioi thieu|tim hieu) them\b/.test(input))return null;
 const separate=/\b(?:don rieng|tach don|dat rieng)\b/.test(input);
 if(!separate&&!/\b(?:them|bo sung|gop vao|bo bot|bo mon|bot|doi size|doi sang|doi so luong|sua don|tang len|giam con)\b/.test(input))return null;
 if(/\b(?:khong|ko|dung them|huy|thoi|neu|khong can)\b/.test(input))return null;
 const id=c.id;
 const matches=await all(`SELECT code,'draft' AS kind FROM order_drafts WHERE channel_id=$1 AND sender_id=$2 AND expires>$3
 UNION ALL SELECT code,'pending' FROM order_verifications WHERE channel_id=$1 AND sender_id=$2 AND status='pending'
 UNION ALL SELECT code,'order' FROM shop_orders WHERE channel_id=$1 AND sender_id=$2 AND archived_at IS NULL AND status IN ('new','packing','shipping')`,id,sender,Date.now());
 const orders=matches.some(m=>m.kind==='order')?await all("SELECT * FROM shop_orders WHERE channel_id=$1 AND sender_id=$2 AND archived_at IS NULL AND status IN ('new','packing')",id,sender):[];
 const eligible=matches.filter(m=>m.kind!=='order'||orders.some(o=>o.code===m.code&&!locked(o)));
 if(!eligible.length&&!separate&&matches.length)return /\b(?:don|ma don)\b/.test(input)?'Đơn đã chuyển sang giao vận. Bạn có thể yêu cầu đặt đơn riêng.':null;
 if(!matches.length&&!separate){
  if(/\b(?:gop vao|bo sung vao|them vao) don\b/.test(input))return 'Không có đơn đang mở để gộp. Bạn có thể gửi “Đơn riêng MÃ size M x1” để mua riêng.';
  return null;
 }
 const explicit=input.match(/\b[a-f0-9]{16}\b/g)??[];
 const target=explicit.length?eligible.filter(m=>explicit.includes(m.code.toLowerCase())):eligible;
 if(!separate&&(target.length!==1||(!explicit.length&&matches.length>1)))return 'Bạn ghi lại yêu cầu kèm đúng một mã đơn để shop sửa đúng đơn nhé. '+eligible.slice(0,5).map(m=>m.code).join(', ');
 const products=await all('SELECT sku,name,size_stock FROM catalog_products WHERE channel_id=$1',id);
 const named=products.filter(p=>contains(input,clean(p.sku))||contains(input,clean(p.name)));
 const matching=named.length?named:products.filter(p=>{
  const tokens=clean(p.name).split(' ').filter(t=>!['nam','nu'].includes(t));
  return tokens.length>=2&&contains(input,tokens.slice(0,2).join(' '));
 });
 // Use distinguishing catalog words (colour, model) only when they occur in the request.
 const attributes=new Set(matching.flatMap(p=>clean(p.name).split(' ').filter(t=>contains(input,t)&&t.length>1&&!['nam','nu'].includes(t))));
 const candidates=matching.filter(p=>[...attributes].every(t=>contains(clean(p.name),t)));
 if(candidates.length!==1||/[?？]/.test(text)||/\b(?:va|hoac|chua)\b/.test(input))return 'Shop cần xác nhận từng món. Bạn gửi “Thêm MÃ size M x1” hoặc “Đơn riêng MÃ size M x1” nhé. '+candidates.slice(0,4).map(p=>p.name+' ('+p.sku+')').join(', ');
 const p=candidates[0],size=input.match(/\b(?:size|sz|co) ([a-z0-9-]+)\b/)?.[1]?.toUpperCase();
 const qty=Number(input.match(/\bx ?(\d+)\b/)?.[1]??input.match(/\b(?:them|bo sung|bot|tang len|giam con|so luong|thanh) (\d+)\b/)?.[1]??input.replace(/\b(?:size|sz|co) \d+\b|\b[a-f0-9]{16}\b/g,'').match(/\b(\d+) (?:cai |chiec |doi )?[a-z]/)?.[1]??1);
 if(!Number.isInteger(qty)||qty<1||qty>99)return 'Số lượng cần từ 1 đến 99.';
 if(separate){
  const conf=await get('SELECT amendment_settings FROM channels WHERE id=$1',id);
  if(conf.amendment_settings?.separate===false)return 'Shop đang tắt tạo đơn riêng qua Agent.';
  if(matches.some(m=>m.kind!=='order'))return 'Bạn đang có đơn nháp hoặc đơn chờ xác minh. Hãy hoàn tất đơn đó trước khi tạo đơn riêng để giữ nguyên thông tin.';
  return createSeparate({sku:p.sku,quantity:qty,size});
 }
 const {kind,code}=target[0];
 const result=await propose(id,kind,code,old=>{
  const next=old.map(key),line=next.find(l=>l.sku===p.sku);
  if(/\b(?:bo mon|bo bot|bot|doi size|doi sang|doi so luong|tang len|giam con)\b/.test(input)){
   valid(line,'Đơn chưa có mã '+p.sku+'.');
   if(/\bbo mon\b/.test(input))return next.filter(l=>l!==line);
   if(/\b(?:doi size|doi sang)\b/.test(input)){
    valid(size,'Bạn ghi size mới cạnh mã sản phẩm nhé.');line.size=size;
   }else line.quantity=/\bbot\b/.test(input)?line.quantity-qty:qty;
  }else if(line){
   valid(!size||size===line.size,'Mỗi mã hiện hỗ trợ một size mỗi đơn. Bạn có thể đặt riêng size khác.');
   line.quantity+=qty;
  }else next.push({sku:p.sku,quantity:qty,size});
  return next;
 },'Agent',sender);
 return result.message;
}

// Called inside storeMessage's transaction. A failed change must not commit partial stock moves.
export async function receiveDecision(id,sender,cmd){
 await run('SAVEPOINT amend_delivery');
 try{
  const result=await decide(id,cmd.token,cmd.decision,sender);
  await run('RELEASE SAVEPOINT amend_delivery');
  return result;
 }catch(e){
  await run('ROLLBACK TO SAVEPOINT amend_delivery');
  if(e instanceof AppError)return e.message;
  throw e;
 }
}
export const outstanding=(id,code,kind)=>get('SELECT 1 FROM order_amendments WHERE channel_id=$1 AND code=$2 AND kind=$3 AND expires>$4 AND '+open,id,code,kind,Date.now());

// Same lock order as propose/decide. Re-read proposals after acquiring the
// row lock so a concurrent request cannot slip between the check and update.
export function withStableOrder(id,code,write){
 return transaction(async()=>{
  valid(await get('SELECT 1 FROM shop_orders WHERE channel_id=$1 AND code=$2 FOR UPDATE',id,code),stale);
  valid(!await outstanding(id,code,'order'),'Đơn đang chờ xác nhận thay đổi. Hãy xử lý đề nghị trước khi cập nhật hoặc gửi hãng.');
  return write();
 });
}
