'use client';
import {useEffect,useState} from 'react';
import {Button,Field} from './ui.jsx';
import {api} from '../lib/workspace.js';
import './order-changes.css';

const labels={draft:'Đơn nháp',pending:'Chờ xác minh',new:'Đơn mới',packing:'Đang đóng gói',customer:'Chờ khách xác nhận',shop:'Chờ shop duyệt',expired:'Đã hết hạn',applied:'Đã cập nhật',rejected:'Đã từ chối',superseded:'Đã thay thế'};
const rights={draft:'Sửa đơn nháp',pending:'Sửa đơn chờ xác minh',order:'Sửa đơn mới',packing:'Sửa đơn đang đóng gói sau khi shop duyệt',separate:'Cho Agent tạo đơn riêng'};
const money=n=>Number(n).toLocaleString('vi-VN')+'đ';
const describe=rows=>rows.map(l=>l.quantity+' × '+l.sku+(l.size?' · '+l.size:'')).join(', ');
export function OrderChanges({channel,owner,initial,refresh}){
 const [data,load]=useState(null),[code,choose]=useState(initial||''),[items,edit]=useState([]);
 const [busy,wait]=useState(false),[error,fail]=useState(''),[notice,say]=useState(''),[revision,reload]=useState(0);
 const selected=data?.orders.find(o=>o.code===code);
 useEffect(()=>{
  const ctl=new AbortController();
  wait(true);
  api('orders/changes?channel='+encodeURIComponent(channel),'GET',null,ctl.signal).then(d=>{
   if(ctl.signal.aborted)return;
   load(d);edit(d.orders.find(o=>o.code===code)?.items||[]);
  }).catch(e=>{if(!ctl.signal.aborted)fail(e.message)}).finally(()=>{if(!ctl.signal.aborted)wait(false)});
  return ()=>ctl.abort();
 },[channel,revision]);
 async function submit(action,body){
  fail('');say('');wait(true);
  try{
   const result=await api('orders/changes','POST',{channel,action,...body});
   say(result.message);reload(n=>n+1);refresh();
  }catch(e){fail(e.message);wait(false)}
 }
 function update(i,patch){edit(items.map((l,j)=>i===j?{...l,...patch}:l))}
 const pending=data?.changes.filter(a=>['customer','shop'].includes(a.state))||[];
 return <section className="card sc-freight sc-changes" aria-busy={busy}>
  <div className="toolbar"><h2>Thay đổi đơn hàng</h2><Button disabled={busy} onClick={()=>{fail('');say('');reload(n=>n+1)}}>Tải lại</Button></div>
  <p className="dim">Chọn đơn Messenger để sửa. Đơn hiện tại được giữ nguyên đến khi khách xác nhận. Mã có hiệu lực tối đa 10 phút.</p>
  {error&&<p className="formerror" role="alert">{error}</p>}
  {notice&&<p className="notice" role="status">{notice}</p>}
  {data&&<fieldset disabled={busy}>
   {owner&&<details><summary>Quyền thay đổi đơn</summary>
    {Object.entries(rights).map(([k,label])=><label key={k} className="check"><input type="checkbox" checked={data.settings[k]} onChange={e=>load({...data,settings:{...data.settings,[k]:e.target.checked}})}/>{label}</label>)}
    <Button onClick={()=>submit('settings',{settings:data.settings})}>Lưu quyền</Button>
   </details>}
   <Field label="Đơn cần sửa"><select value={code} onChange={e=>{const k=e.target.value;choose(k);edit(data.orders.find(o=>o.code===k)?.items||[]);fail('');say('')}}>
    <option value="">Chọn mã đơn hoặc người nhận</option>
    {data.orders.map(o=><option key={o.kind+o.code} value={o.code}>{o.code} · {o.customer||'Chưa có tên'} · {labels[o.status]}</option>)}
   </select></Field>
   {selected?.locked?<p className="notice">Đơn có vận đơn hoặc đang đồng bộ. Kiểm tra với hãng trước khi xử lý. Có thể tạo đơn riêng.</p>:selected&&<>
    {items.map((l,i)=>{
     const product=data.products.find(p=>p.sku===l.sku);
     return <div className="change-line" key={i}>
      <Field label={'Sản phẩm '+(i+1)}><select value={l.sku} onChange={e=>update(i,{sku:e.target.value,size:''})}>
       <option value="">Chọn sản phẩm</option>{data.products.map(p=><option key={p.sku} value={p.sku}>{p.name} · {p.sku}</option>)}
      </select></Field>
      <Field label="Size"><select value={l.size||''} disabled={!product?.size_stock} onChange={e=>update(i,{size:e.target.value})}>
       <option value="">{product?.size_stock?'Chọn size':'—'}</option>{Object.keys(product?.size_stock||{}).map(k=><option key={k}>{k}</option>)}
      </select></Field>
      <Field label="Số lượng"><input type="number" min="1" max="99" value={l.quantity||''} onChange={e=>update(i,{quantity:Number(e.target.value)})}/></Field>
      <Button disabled={items.length===1} aria-label={'Bỏ sản phẩm '+(i+1)} onClick={()=>edit(items.filter((_,j)=>j!==i))}>Bỏ</Button>
     </div>
    })}
    <div className="toolbar"><Button disabled={items.length>=12} onClick={()=>edit([...items,{sku:'',quantity:1}])}>Thêm sản phẩm</Button>
     <Button variant="primary" disabled={!items.length||items.some(l=>!l.sku||!l.quantity)} onClick={()=>submit('propose',{kind:selected.kind,code,version:selected.version,items})}>Tạo đề nghị sửa</Button></div>
   </>}
   <h3>Đang xử lý ({pending.length})</h3>
   {pending.length>0&&<small>Với đề nghị do nhân viên tạo hoặc shop vừa duyệt, sao chép nội dung và gửi trong đúng cuộc trò chuyện. Khách cần trả lời mã khi Agent tự động đang bật.</small>}
   {pending.map(a=><article key={a.token}>
     <strong>{a.code} · {labels[a.state]}</strong>
     <p>{money(a.before_total)} → {money(a.total)}</p>
     <small>Trước · {describe(a.before_items)}</small><p>Sau · {describe(a.items)}</p>
     {a.state==='customer'&&<p className="notice">{a.message}</p>}
     <div className="toolbar">
      {a.state==='customer'&&<Button onClick={async()=>{try{await navigator.clipboard.writeText(a.message);say('Đã sao chép đề nghị '+a.code)}catch{fail('Hãy chọn và sao chép phần nội dung ở trên.')}}}>Sao chép để gửi khách</Button>}
      {owner&&a.state==='shop'&&<Button variant="primary" onClick={()=>submit('approve',{token:a.token})}>Duyệt để khách xác nhận</Button>}
      {owner&&<Button onClick={()=>submit('reject',{token:a.token})}>Từ chối</Button>}
     </div>
   </article>)}
   <details><summary>Lịch sử thay đổi gần đây</summary>
    {data.changes.filter(a=>!pending.includes(a)).map(a=><article key={a.token}><strong>{a.code} · {labels[a.state]}</strong>
     <p>{money(a.before_total)} → {money(a.total)}</p><small>{new Date(a.created).toLocaleString('vi-VN')} · {describe(a.before_items)} → {describe(a.items)}</small></article>)}
   </details>
  </fieldset>}
 </section>
}
