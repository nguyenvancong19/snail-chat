'use client';
import {useEffect,useState} from 'react';
import {Button} from './ui.jsx';
import {api} from '../lib/workspace.js';
import './freight.css';

const money=n=>new Intl.NumberFormat('vi-VN').format(n)+'đ';
const initial={mode:'flat',fee:'',freeFrom:0,rules:[],route:'manual',auto:false,cod:true,wrap:0,origin:{},box:{weight:500,length:30,width:20,height:10},note:'KHONGCHOXEMHANG'};
const modes={flat:'Đồng giá',zone:'Theo tỉnh, thành',tiers:'Theo giá trị đơn',free:'Miễn phí',actual:'Theo báo giá hãng'};
const routes={manual:'Shop tự giao',ghn:'Giao Hàng Nhanh',ghtk:'Giao Hàng Tiết Kiệm',cheapest:'Cước thấp nhất có báo giá',buyer:'Khách chọn GHN hoặc GHTK'};
const numeric=(value,set,max=1000000000,min=0)=><input type="number" min={min} max={max} required value={value} onChange={e=>set(e.target.value===''?'':Number(e.target.value))}/>;
// Compare the saved policy independently of JSONB key order.
function policyVersion(value){
 return JSON.stringify(value,(_,item)=>item&&typeof item==='object'&&!Array.isArray(item)
  ?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
}

function warehouseLabel(address){
 const parts=address.split(',').map(part=>part.trim());
 const key=part=>part.normalize('NFC').toLowerCase().replace(/\s+/g,' ');
 return parts.filter((part,i)=>!i||
  !/^(?:phường|xã|thị trấn)\s+/u.test(key(part))||key(part)!==key(parts[i-1])).join(', ');
}

function GhtkFeeCheck({channel,weight}){
 const [address,setAddress]=useState(''),[grams,setGrams]=useState(weight),[value,setValue]=useState(0);
 const [result,setResult]=useState(null),[busy,setBusy]=useState(false);
 async function check(){
  setBusy(true);setResult(null);
  try{
   setResult(await api('orders/ghtk/test-fee','POST',{channel,address,weight:grams,subtotal:value}));
  }catch(error){setResult({ok:false,message:error.message});}
  finally{setBusy(false);}
 }
 const diagnostic=result?.diagnostic;
 return <details className="sc-freight">
  <summary>Kiểm tra báo cước GHTK</summary>
  <div className="sf-stack">
   <small>Dùng kho GHTK đã lưu cho Page. Chỉ kiểm tra cước, không tạo vận đơn.</small>
   <label className="field">Địa chỉ giao thử<input maxLength={350} value={address} onChange={e=>setAddress(e.target.value)} placeholder="Số nhà và đường, phường/xã, tỉnh/thành"/></label>
   <div className="sf-grid">
    <label className="field">Khối lượng thử (g)<input type="number" min={1} max={19999} value={grams} onChange={e=>setGrams(e.target.valueAsNumber||'')}/></label>
    <label className="field">Giá trị hàng thử (đ)<input type="number" min={0} max={1000000000} value={value} onChange={e=>setValue(e.target.value===''?'':e.target.valueAsNumber)}/></label>
   </div>
   <Button type="button" disabled={busy||!address.trim()||!Number.isInteger(grams)||grams<1||grams>19999||!Number.isInteger(value)||value<0||value>1000000000} onClick={check}>{busy?'Đang kiểm tra…':'Gọi thử API tính phí'}</Button>
   {result&&<p role="status">{result.ok?'GHTK trả cước '+money(result.cost):result.message}</p>}
   {result?.providerMessage&&<p>GHTK trả về: {result.providerMessage}</p>}
   {diagnostic&&<small>{['HTTP '+diagnostic.httpStatus,diagnostic.reason,diagnostic.errorCode??diagnostic.carrierCode,diagnostic.logId&&'Log ID '+diagnostic.logId].filter(Boolean).join(' · ')}</small>}
  </div>
 </details>;
}

export function FreightPanel({channel,saved,stats,onSave,draftScope,ghtkConnected,carrierRevision}){
 const [enabled,toggle]=useState(!!saved),[p,set]=useState(saved||initial),[busy,load]=useState(false),[error,fail]=useState(''),[notice,report]=useState(''),[demo,preview]=useState(737000),[place,choose]=useState('');
 const [dirty,setDirty]=useState(false);
 const [warehouses,setWarehouses]=useState(null),[warehouseError,setWarehouseError]=useState('');
 const [warehouseReload,reloadWarehouses]=useState(0);
 const draftKey=draftScope?'snailchat:freight-draft:v1:'+JSON.stringify([draftScope,channel]):null;
 const version=policyVersion(saved);
 useEffect(()=>{
  toggle(!!saved);set(saved||initial);setDirty(false);
  if(!draftKey)return;
  try {
   const draft=JSON.parse(sessionStorage.getItem(draftKey));
   if(draft?.base===version&&draft.policy&&typeof draft.enabled==='boolean'){
    toggle(draft.enabled);set(draft.policy);setDirty(true);
   }
  }catch{}
 },[draftKey,version]);
 function keepDraft(next,active){
  setDirty(true);
  if(!draftKey)return;
  try { sessionStorage.setItem(draftKey,JSON.stringify({base:version,enabled:active,policy:next})); } catch {}
 }
 function update(values){
  const next={...p,...values};
  set(next);keepDraft(next,enabled);report('');fail('');
 }
 const zone=p.mode==='zone',steps=p.mode==='tiers',auto=p.route!=='manual',ghtk=auto&&p.route!=='ghn';
 const loadWarehouses=enabled&&ghtk&&ghtkConnected;
 useEffect(()=>{
  setWarehouses(null);setWarehouseError('');
  if(!loadWarehouses)return;
  const controller=new AbortController();
  api('orders/ghtk/lookup','POST',{channel,operation:'warehouses'},controller.signal)
   .then(({items})=>{if(!controller.signal.aborted)setWarehouses(items);})
   .catch(err=>{if(!controller.signal.aborted)setWarehouseError(err.message);});
  return ()=>controller.abort();
 },[channel,loadWarehouses,carrierRevision,warehouseReload]);
 const savedWarehouseId=p.origin?.address_id;
 const warehouseId=warehouses?.some(item=>item.address_id===savedWarehouseId)?savedWarehouseId:
  !savedWarehouseId&&warehouses?.length===1?warehouses[0].address_id:'';
 const warehouse=warehouses?.find(item=>item.address_id===warehouseId);
 const rule=zone?p.rules.find(r=>r.key===place):steps?[...p.rules].sort((a,b)=>b.key-a.key).find(r=>demo>=r.key):null;
 const charge=p.mode==='free'||p.freeFrom&&demo>=p.freeFrom?0:p.mode==='actual'?null:rule?.fee??p.fee;
 const editRule=(i,v)=>update({rules:p.rules.map((r,j)=>i===j?{...r,...v}:r)});
 async function submit(e){
  e.preventDefault();if(busy||(enabled&&ghtk&&(!ghtkConnected||!warehouse)))return;
  load(true);fail('');report('');
  try{
   const res=await api('orders/freight','POST',{channel,previous:saved,policy:enabled?(ghtk?{...p,origin:{address_id:warehouseId}}:p):null});
   if(draftKey){try { sessionStorage.removeItem(draftKey); } catch {}}
   onSave(res.policy);set(res.policy||initial);toggle(!!res.policy);setDirty(false);report('Đã lưu. Đơn đã chốt giữ nguyên phí.');
  }catch(err){fail(err.message)}finally{load(false)}
 }
 return <><form className="sc-freight" onSubmit={submit}>
  <fieldset disabled={busy}>
   <div className="sf-setting"><label className="check"><input type="checkbox" checked={enabled} onChange={e=>{toggle(e.target.checked);keepDraft(p,e.target.checked);report('');fail('')}}/> <strong>Shop quy định phí giao hàng</strong></label>
   <p className="dim">{enabled?'Shop trả cước cho hãng. Khách chỉ trả phí đã báo khi chốt đơn.':'Đang dùng thiết lập vận chuyển cũ của Page. Bật để tách phí khách trả và cước hãng.'}</p></div>
   {enabled&&<div className="sf-columns"><div className="sf-stack">
    <h3>Phí giao hàng</h3>
    <div className="sf-grid">
     <label className="field">Cách tính phí<select value={p.mode} onChange={e=>update({mode:e.target.value,rules:[]})}>{Object.entries(modes).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
     {!['free','actual'].includes(p.mode)&&<label className="field">{zone||steps?'Phí mặc định':'Phí mỗi đơn'} (đ){numeric(p.fee,fee=>update({fee}),50000000)}</label>}
    </div>
    {(zone||steps)&&<div className="sf-stack">
     {p.rules.map((r,i)=><div key={i} className="sf-rule">
      <label className="field">{zone?'Tỉnh, thành':'Từ (đ)'}{zone?<input required value={r.key} onChange={e=>editRule(i,{key:e.target.value})}/>:numeric(r.key,key=>editRule(i,{key}),1000000000,1)}</label>
      <label className="field">Phí (đ){numeric(r.fee,fee=>editRule(i,{fee}),50000000)}</label>
      <Button aria-label={'Xóa mức '+(i+1)} onClick={()=>update({rules:p.rules.filter((_,j)=>i!==j)})}>Xóa</Button>
     </div>)}
     <Button onClick={()=>update({rules:[...p.rules,{key:'',fee:''}]})}>Thêm mức phí</Button>
    </div>}
    {p.mode!=='free'&&<label className="field">Miễn phí từ (đ){numeric(p.freeFrom,freeFrom=>update({freeFrom}))}<small>Nhập 0 để tắt. Khi tiền hàng đạt mức này, khách được miễn phí giao hàng.</small></label>}
    <h3 className="sf-divider">Giao hàng và thu hộ</h3>
    <label className="field">Đơn vị vận chuyển<select value={p.route} onChange={e=>update({route:e.target.value,auto:e.target.value==='manual'?false:p.auto})}>{Object.entries(routes).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
    {auto&&<label className="check"><input type="checkbox" checked={p.auto} onChange={e=>update({auto:e.target.checked})}/> Tự tạo vận đơn sau khi chốt</label>}
    <label className="check"><input type="checkbox" checked={p.cod} onChange={e=>update({cod:e.target.checked})}/> Thu hộ (COD) cả tiền hàng còn lại và phí giao hàng</label>
    {!p.cod&&<small>Hãng sẽ không thu tiền. Shop tự đối chiếu thanh toán.</small>}
    {ghtk&&<div className="sf-stack">
     <label className="field">Điểm lấy hàng GHTK
      <select required value={warehouseId} disabled={!warehouses?.length} onChange={e=>update({origin:{address_id:e.target.value}})}>
       <option value="">Chọn điểm lấy hàng</option>
       {warehouses?.map(item=><option key={item.address_id} value={item.address_id}>{[item.name,warehouseLabel(item.address)].filter(Boolean).join(' · ')}</option>)}
      </select>
     </label>
     {warehouse&&<small>{warehouseLabel(warehouse.address)}</small>}
     {!ghtkConnected?<small>Kết nối GHTK cho Page để tải danh sách điểm lấy hàng.</small>:
      warehouseError?<p role="alert" className="formerror">{warehouseError}</p>:
      warehouses===null?<small role="status">Đang tải điểm lấy hàng từ GHTK…</small>:
      !warehouses.length?<small>GHTK chưa trả điểm lấy hàng. Kiểm tra kho trong tài khoản GHTK đã kết nối.</small>:
      savedWarehouseId&&!warehouse?<small>Điểm đã lưu không có trong danh sách. Chọn lại điểm lấy hàng.</small>:
      <small>Danh sách lấy từ tài khoản GHTK của Page.</small>}
     {ghtkConnected&&(warehouses||warehouseError)&&<Button type="button" onClick={()=>reloadWarehouses(n=>n+1)}>Tải lại điểm lấy hàng</Button>}
    </div>}
    <details><summary>Kiện hàng và đồng kiểm</summary>
     <p className="dim">Khi đủ thông số từng món, cộng cân nặng và chiều cao, lấy chiều dài và rộng lớn nhất. Nếu chưa có thông số nào, dùng kiện mặc định.</p>
     <div className="sf-grid">{Object.entries({weight:'Khối lượng (g)',length:'Dài (cm)',width:'Rộng (cm)',height:'Cao (cm)'}).map(([k,l])=><label className="field" key={k}>{l}{numeric(p.box[k],v=>update({box:{...p.box,[k]:v}}),k==='weight'?19999:200,1)}</label>)}
     <label className="field">Bao bì cộng thêm (g){numeric(p.wrap,wrap=>update({wrap}),5000)}</label>
     <label className="field">Đồng kiểm GHN<select value={p.note} onChange={e=>update({note:e.target.value})}><option value="KHONGCHOXEMHANG">Không xem</option><option value="CHOXEMHANGKHONGTHU">Xem, không thử</option><option value="CHOTHUHANG">Cho thử</option></select></label></div>
    </details>
   </div><aside className="sf-stack">
    <h3>Xem thử đơn hàng</h3>
    <label className="field">Tiền hàng (đ){numeric(demo,preview)}</label>
    {zone&&<label className="field">Khu vực<select value={place} onChange={e=>choose(e.target.value)}><option value="">Khu vực khác</option>{p.rules.map((r,i)=><option key={i}>{r.key}</option>)}</select></label>}
    <div aria-live="polite"><p>Phí giao hàng <b>{charge===null?'Chờ hãng':charge===''?'Chưa nhập':money(charge)}</b></p>
     <p>Tổng khách trả <b>{typeof charge==='number'&&demo!==''?money(demo+charge):'—'}</b></p></div>
    <small>Shop thanh toán cước cho hãng. Khách chỉ trả tổng tiền hiển thị ở trên.</small>
   </aside></div>}
   {error&&<p role="alert" className="formerror">{error}</p>}{notice&&<p role="status">{notice}</p>}
   {dirty&&<p className="dim" role="status">Có thay đổi chưa lưu. Bấm Lưu chính sách phí để áp dụng cho Page.</p>}
   <div className="sf-save"><Button type="submit" variant="primary" disabled={enabled&&ghtk&&(!ghtkConnected||!warehouse)}>{busy?'Đang lưu…':'Lưu chính sách phí'}</Button></div>
  </fieldset>
  {stats&&<details><summary>Đối soát · {stats.orders} đơn đã có cước</summary>
   <p>Phí thu khách {money(stats.charged)} · Cước hãng {money(stats.cost)} · Chênh lệch {money(stats.charged-stats.cost)}</p>
   <small>Toàn bộ đơn áp dụng chính sách có cước đầy đủ, trừ đơn hủy. Đây là số dự kiến, chưa xác nhận tiền đã về.</small>
  </details>}
 </form>
  {ghtkConnected&&saved?.origin?.address_id&&<GhtkFeeCheck key={saved.origin.address_id} channel={channel} weight={saved.box.weight}/>}
 </>
}
export function FreightInfo({order,owner}){
 const q=order.freight;if(!q)return null;
 const s=order.shipment;
 return <div className="sc-freight sf-info"><strong>{routes[q.carrier]||q.carrier}</strong>
   {s&&(s.senderPays===false||s.cod!=null&&s.cod!==q.cod)&&<p role="alert">Kiểm tra lại bên trả cước và tiền thu hộ với hãng trước khi giao.</p>}
  <p>Phí khách trả {money(q.fee)} · Tổng {money(q.total)} · Đã trả {money(q.paid)} · COD {money(q.cod)}</p>
  {owner&&<small>Cước hãng {s?.fee!=null&&!s.feePending&&!s.feeKind?money(s.fee)+' · Chênh lệch '+money(q.fee-s.fee):'chưa đối soát'}{q.cost!=null?' · Báo giá ban đầu '+money(q.cost):''}</small>}
 </div>
}
