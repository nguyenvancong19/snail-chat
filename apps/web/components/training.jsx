'use client';
import {useRef,useState} from 'react';
import {api} from '../lib/workspace.js';
import {Button,CardHead} from './ui.jsx';
import './training.css';

const presets={
 'Thời trang':{needs:'Nhu cầu, chiều cao, cân nặng và sở thích nếu cần chọn size',variant:'Màu, size và mã mẫu',match:'Đối chiếu bảng size của từng mẫu, không đoán nếu thiếu bảng.'},
 'Mỹ phẩm':{needs:'Mục đích sử dụng, loại da và thành phần cần tránh',variant:'Dung tích, màu và phiên bản',limits:'Không chẩn đoán hoặc hứa hiệu quả điều trị.'},
 'Ăn uống':{needs:'Số người, khẩu vị và thành phần cần tránh',variant:'Khẩu phần và tùy chọn',limits:'Không cam kết an toàn dị ứng nếu chưa kiểm tra thành phần.'},
 'Điện tử':{needs:'Thiết bị đang dùng, mục đích và ngân sách',variant:'Đời máy, cấu hình và mã phiên bản',match:'Kiểm tra tính tương thích theo thông số trong danh mục.'},
 'Dịch vụ':{needs:'Nhu cầu, khu vực và thời gian mong muốn',limits:'Chưa xác nhận lịch khi chưa được nhân viên kiểm tra.'},
 'Nội dung cộng đồng':{goal:'Giới thiệu nội dung Page',limits:'Không trích dẫn thông tin chưa được xác thực.'}
};
const split='\n## Cách xử lý\n';
function download(name,content){
 const a=document.createElement('a');
 a.href=URL.createObjectURL(new Blob([content],{type:name.endsWith('.zip')?'application/zip':'text/markdown;charset=utf-8'}));
 a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
export function Training({channel,files,applied,legacy}){
 const [open,toggle]=useState(false),[data,setData]=useState(null),[form,setForm]=useState({});
 const [step,go]=useState(0),[tab,select]=useState(0),[edits,edit]=useState({});
 const [busy,progress]=useState(''),[error,fail]=useState(''),[notice,report]=useState('');
 const [turns,chat]=useState([]),[text,write]=useState(''),[confirm,review]=useState(false);
 const lock=useRef(false),top=useRef(null);
 const schema=data?.schema??[],docs=data?.draft.docs??[],group=schema[step],doc=docs[tab];
 const changed=schema.filter(g=>g.fields.some(([k])=>data.draft.source[g.id]?.[k]!==form[k]?.trim()));
 const dirty=schema.some(g=>g.fields.some(([k])=>(form[k]??'')!==(data.draft.form[k]??'')));
 const missing=schema.flatMap((g,i)=>g.fields.filter(([k,,,required])=>required&&!form[k]?.trim()).map(f=>({i,label:f[1]})));
 const ready=docs.length>0&&!changed.length;
 const edited=Object.keys(edits).length>0;
 const body=d=>edits[d.purpose]??d.content;
 const size=docs.reduce((n,d)=>n+body(d).length,0);
 const over=data&&(data.chars+size>24000||docs.length+data.manual.length>8);
 const manualChange=data&&files&&JSON.stringify(files.filter(f=>!f.id.startsWith('guide-')).map(f=>f.filename))!==JSON.stringify(data.manual);
 const sales=channel.purpose==='sales';
 function move(i){
  go(i);review(false);fail('');report('');
  requestAnimationFrame(()=>top.current?.scrollIntoView({block:'start'}));
 }
 function update(values){
  setForm({...form,...values});review(false);chat([]);report('');fail('');
 }
 async function act(action,extra={}){
  if(lock.current)return;
  if(action==='generate'&&missing.length){move(missing[0].i);fail('Hãy điền '+missing[0].label+'.');return;}
  if(edited&&['restore','generate','save','load'].includes(action)&&!window.confirm('Bỏ phần chỉnh sửa tài liệu chưa lưu?'))return;
  lock.current=true;progress(action);fail('');report('');
  try{
   const res=await api('bots/agent/training','POST',{action,channel:channel.id,rev:data?.rev,context:data?.context,form,edits,...extra});
   if(action==='zip'){download('SnailChat-huong-dan.zip',Uint8Array.from(atob(res.data),c=>c.charCodeAt(0)));return;}
   if(action==='test'){chat([...turns.slice(-7),{text,reply:res.reply,sku:res.sku}]);write('');return;}
   setData(action==='load'?res:{...data,...res});setForm(res.draft.form);edit({});chat([]);review(false);
   if(action==='load'){toggle(true);go(res.draft.docs.length?res.schema.length:0);select(0);}
   if(action==='restore'||action==='generate'){move(schema.length);select(Math.max(0,schema.findIndex(g=>g.id===extra.only)));}
   if(action==='apply')applied(res.files);
   report(({save:'Đã lưu nháp cho Page này.',restore:'Đã phục hồi vào bản nháp. Agent chưa thay đổi.',generate:'Đã tạo và lưu phiên bản mới.',apply:'Đã áp dụng tài liệu. Chế độ Agent giữ nguyên.',edit:'Đã lưu bản chỉnh sửa.'})[action]??'');
  }catch(e){fail(e.message);requestAnimationFrame(()=>top.current?.querySelector('[role=alert]')?.scrollIntoView({block:'center'}));}
  finally{progress('');lock.current=false;}
 }
 const message=<div aria-live="polite">{error&&<p className="formerror" role="alert">{error}</p>}{notice&&<p>{notice}</p>}{busy&&<small>{busy==='generate'?'AI đang soạn hướng dẫn…':busy==='test'?'Agent đang trả lời thử…':'Đang xử lý…'}</small>}</div>;
 return <section className="card bot-workspace-card sc-train" ref={top}>
  <CardHead title="Trợ lý huấn luyện Agent" subtitle={'Soạn hướng dẫn cho '+channel.name+' bằng cách trả lời từng nhóm câu hỏi.'}
   action={<Button disabled={!!busy||!files} variant={open?'':'primary'} onClick={()=>open?toggle(false):data?toggle(true):act('load')}>{open?'Thu gọn':data?'Tiếp tục':'Mở trợ lý'}</Button>}/>
  {!open&&message}
  {open&&data&&<fieldset disabled={!!busy}>
   <div className="tr-row tr-info">
    <span>{sales?data.count+' sản phẩm trong danh mục · Giá và tồn kho được tra khi trả lời.':'Page nội dung · Không dùng tài liệu bán hàng và sau bán.'}</span>
    <span>{channel.memory?.days?'Bộ nhớ '+channel.memory.days+' ngày':'Bộ nhớ đang tắt'}</span>
   </div>
   {manualChange&&<p className="notice">Tệp thủ công vừa thay đổi. Tải lại dữ liệu trước khi tiếp tục.</p>}
   {data.switched&&<p className="notice">Loại Page đã đổi. Hãy tạo bộ hướng dẫn phù hợp.</p>}
   {!data.unified&&<p className="notice">Để dùng bộ tài liệu trong hội thoại thật, hãy cấu hình Agent hợp nhất bên dưới và chọn chế độ xử lý.</p>}
   <nav className="tr-row" aria-label="Các bước tạo hướng dẫn">
    {[...schema.map(g=>g.title),'Xem lại và thử'].map((label,i)=><button key={label} type="button" aria-current={step===i?'step':undefined} onClick={()=>move(i)}>{i+1}. {label}</button>)}
   </nav>
   {group?<div className="tr-pane">
    <h3>{group.title}</h3>
    {step===0&&<div className="tr-presets">
     <strong>Mẫu theo ngành</strong><small>Chỉ gợi ý cho ô còn trống. Bạn có thể sửa mọi gợi ý.</small>
     <div className="tr-row">{Object.keys(presets).filter(n=>sales?n!=='Nội dung cộng đồng':['Nội dung cộng đồng','Dịch vụ'].includes(n)).map(n=>
      <Button key={n} onClick={()=>update(Object.fromEntries(Object.entries({industry:n,...presets[n]}).filter(([k])=>!form[k]&&schema.some(g=>g.fields.some(f=>f[0]===k)))))}>{n}</Button>)}</div>
    </div>}
    <p className="dim">* Bắt buộc. Bỏ trống khi chưa xác định. Không nhập dữ liệu riêng của khách, giá hay tồn kho từng mã.</p>
    <div className="tr-grid">{group.fields.map(([key,label,hint,required])=><label className="field" key={key}>
     <span>{label}{required?' *':''}</span>
     {Array.isArray(hint)?<select aria-required={!!required} value={form[key]??''} onChange={e=>update({[key]:e.target.value})}>
      <option value="">Chưa thiết lập</option>{hint.map(v=><option key={v}>{v}</option>)}</select>:
      <><input aria-required={!!required} maxLength={300} value={form[key]??''} onChange={e=>update({[key]:e.target.value})}/><small>{hint}</small></>}
    </label>)}</div>
    {group.id==='tone'&&<blockquote className="tr-info">{form.hello||form.example||({ 'Thân thiện':'Chào bạn, mình có thể giúp gì cho bạn hôm nay?', 'Chuyên nghiệp':'Xin chào, anh/chị cần hỗ trợ thông tin nào ạ?', 'Trẻ trung':'Chào bạn! Hôm nay bạn muốn tìm hiểu gì nhỉ?', 'Nhẹ nhàng':'Mình lắng nghe đây, bạn cần hỗ trợ gì ạ?', 'Ngắn gọn':'Chào bạn, mình hỗ trợ gì ạ?' })[form.style]||'Chọn giọng điệu để xem ví dụ.'}</blockquote>}
    <div className="tr-row"><Button disabled={!step} onClick={()=>move(step-1)}>Quay lại</Button>
     <Button onClick={()=>act('save')}>Lưu nháp</Button>
     <Button variant="primary" onClick={()=>move(step+1)}>Tiếp tục</Button></div>
   </div>:<>
    <div className="tr-pane">
     <h3>Kiểm tra trước khi sử dụng</h3>
     {schema.map((g,i)=><details key={g.id}><summary>{g.title} · {g.fields.filter(([k])=>form[k]?.trim()).length}/{g.fields.length} mục</summary>
      {g.fields.map(([k,l])=><p key={k}><b>{l}</b> · {form[k]||'Chưa thiết lập'}</p>)}<Button onClick={()=>move(i)}>Sửa thông tin</Button></details>)}
     {missing.length>0&&<p className="formerror">Còn thiếu {missing.map(x=>x.label).join(', ')}.</p>}
     <small>AI chọn và sắp xếp hướng dẫn. Hệ thống giữ nguyên dữ kiện đã nhập. Tạo và trò chuyện thử sử dụng hạn mức AI của shop.</small>
     <div className="tr-row"><Button onClick={()=>act('save')}>Lưu nháp</Button>
      <Button variant="primary" onClick={()=>act('generate')}>{docs.length?'Tạo lại cả bộ':'Tạo '+schema.length+' tài liệu bằng AI'}</Button></div>
     {!!docs.length&&!!changed.length&&<div className="tr-row">Cần cập nhật {changed.map(g=><Button key={g.id} onClick={()=>act('generate',{only:g.id})}>{g.title}</Button>)}</div>}
    </div>
    {ready&&doc&&<>
     <div className="tr-pane">
      <div className="tr-row">{docs.map((d,i)=><button key={d.purpose} type="button" aria-pressed={tab===i} onClick={()=>select(i)}>{schema[i].title}</button>)}</div>
      <small>{doc.filename} · {body(doc).length}/8.000 ký tự</small>
      <pre>{doc.content.split(split)[0]}</pre>
      <label className="field">Cách xử lý · Chỉnh sửa trực tiếp
       <textarea rows={6} value={body(doc).split(split).slice(1).join(split)} maxLength={8000-doc.content.split(split)[0].length-split.length}
        onChange={e=>{edit({...edits,[doc.purpose]:doc.content.split(split)[0]+split+e.target.value});review(false);chat([]);report('');}}/></label>
      <div className="tr-row">
       <Button disabled={!edited} onClick={()=>act('edit')}>Lưu chỉnh sửa</Button>
       <Button onClick={()=>act('generate',{only:doc.purpose})}>Tạo lại tệp này</Button>
       <Button onClick={()=>download(doc.filename,body(doc))}>Tải tệp .md</Button>
       <Button onClick={()=>act('zip')}>Tải bộ ZIP</Button>
      </div>
     </div>
     <div className="tr-pane">
      <h3>Trò chuyện thử</h3>
      <small>Dùng danh mục thật và tối đa 8 lượt thử gần nhất. Không đọc lịch sử khách, gửi tin hoặc tạo đơn. Chỉ nhập dữ liệu giả.</small>
      {turns.map((t,i)=><div className="tr-test" key={i}><p>{t.text}</p><p>{t.reply}</p></div>)}
      <input className="tr-input" aria-label="Tin nhắn thử" placeholder={sales?'Mẫu này còn hàng không?':'Page có nội dung nào mới?'} value={text} maxLength={600} onChange={e=>write(e.target.value)}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&!e.repeat&&text.trim()){e.preventDefault();act('test',{text,history:turns});}}}/>
      <div className="tr-row"><Button variant="primary" disabled={!text.trim()} onClick={()=>act('test',{text,history:turns})}>Gửi thử</Button><Button onClick={()=>{chat([]);write('');}}>Xóa hội thoại thử</Button></div>
     </div>
     <div className="tr-pane">
      <strong>{docs.length+data.manual.length}/8 tệp · {(size+data.chars).toLocaleString('vi-VN')}/24.000 ký tự sau khi áp dụng</strong>
      {over&&<p className="formerror">Vượt giới hạn. Hãy giảm nội dung hoặc quản lý các tệp cũ bên dưới.</p>}
      {legacy&&<p className="notice">Hướng dẫn chung mới sẽ thay thế vai trò của hướng dẫn cũ trong cấu hình Agent.</p>}
      {!!data.manual.length&&<small>Tệp tải thủ công được giữ lại. Kiểm tra nội dung trùng hoặc trái ngược với {data.manual.join(', ')}.</small>}
      <label className="check"><input type="checkbox" checked={confirm} onChange={e=>review(e.target.checked)}/> Tôi đã kiểm tra chính sách và đồng ý thay bộ tài liệu do trợ lý tạo trên Page này.</label>
      <Button variant="primary" disabled={over||!confirm} onClick={()=>act('apply')}>Áp dụng cho Agent</Button>
     </div>
    </>}
   </>}
   <div className="tr-feedback">{message}</div>
   <div className="tr-row">
    <details><summary>Lịch sử phiên bản ({data.versions.length})</summary>
     <small>Giữ tối đa 30 phiên bản. Khôi phục chỉ thay bản nháp.</small>
     {data.versions.map(v=><div key={v.id} className="tr-row">{new Date(v.created).toLocaleString('vi-VN')} · {v.kind}
      <Button onClick={()=>{if(window.confirm('Thay bản nháp hiện tại bằng phiên bản này?'))act('restore',{version:v.id});}}>Khôi phục</Button></div>)}
    </details>
    <Button onClick={()=>{if(!dirty||window.confirm('Tải lại và bỏ thay đổi chưa lưu?'))act('load');}}>Tải lại dữ liệu</Button>
   </div>
  </fieldset>}
 </section>;
}
