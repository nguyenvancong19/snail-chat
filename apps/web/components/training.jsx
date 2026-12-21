'use client';
import {useEffect,useRef,useState} from 'react';
import {api} from '../lib/workspace.js';
import {Button,CardHead} from './ui.jsx';
import './training.css';

import {industryOptions,switchIndustry,trainingIssue,trainingSkip} from '@reeldesk/bot-rules';
import {examples} from './training-examples.js';
const suggestions={
 general:{limits:'Không tự báo giá, tồn kho hoặc xác nhận đơn nếu chưa có kết quả hệ thống.',escalate:'Chuyển nhân viên khi khách yêu cầu hoặc khi chưa xác định được mẫu sau lần hỏi thứ hai.'},
 sales:{collect:'Tên người nhận, số điện thoại, địa chỉ giao hàng. Chỉ hỏi phần còn thiếu.',order:'Khi khách đã chọn, dừng gợi ý mua thêm. Kiểm tra mẫu, biến thể, số lượng, phí và tổng trước khi xin xác nhận.'},
 policy:{cancel:'Kiểm tra trạng thái đơn trước khi đề nghị sửa. Khi đã giao hãng, chuyển nhân viên hỗ trợ.'},
 support:{lookup:'Dùng mã đơn và đúng kênh đang trò chuyện. Hỏi mã khi có nhiều đơn phù hợp.'},
 tone:{avoid:'Tránh hỏi lại dữ liệu đã có, không thúc ép khách mua thêm.'}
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
 const [business,setBusiness]=useState(false);
 const [turns,chat]=useState([]),[text,write]=useState(''),[confirm,review]=useState(false);
 const [success,setSuccess]=useState(0),receipt=useRef(null);
 const lock=useRef(false),top=useRef(null);
 useEffect(()=>{
  if(!success||open)return;
  receipt.current?.focus({preventScroll:true});
  top.current?.scrollIntoView({block:'start'});
 },[success,open]);
 const schema=data?.schema??[],docs=data?.draft.docs??[],group=schema[step],doc=docs[tab];
 const industryChanged=docs.length>0&&data.draft.source.general?.industry!==form.industry;
 const changed=schema.filter(g=>g.fields.some(([k])=>data.draft.source[g.id]?.[k]!==form[k]?.trim()||industryChanged));
 const dirty=schema.some(g=>g.fields.some(([k])=>(form[k]??'')!==(data.draft.form[k]??'')));
 const [attempted,attempt]=useState(false);
 const [choosing,choose]=useState(false);
 const missing=schema.flatMap((g,i)=>g.fields.filter(f=>trainingIssue(f,form[f[0]])).map(f=>({i,key:f[0],label:f[1]})));
 const frontier=missing[0]?.i??schema.length;
 const left=missing.filter(m=>m.i===step);
 function next(){
  if(!left.length)return move(step+1);
  attempt(true);
  const input=top.current.querySelector('[data-field="'+left[0].key+'"]');
  input?.focus({preventScroll:true});input?.scrollIntoView({block:'center'});
 }
 function pick(name){
  if(data.industry||(!choosing&&form.industry))return;
  if(form.industry&&name!==form.industry&&!window.confirm('Đổi từ '+form.industry+' sang '+name+'? Các gợi ý cũ sẽ được thay. Nội dung bạn tự sửa được giữ lại để bạn kiểm tra.'))return;
  if(form.industry!==name)update(switchIndustry(form,name,sales));
  choose(false);
 }
 const ready=docs.length>0&&!changed.length;
 const edited=Object.keys(edits).length>0;
 const body=d=>edits[d.purpose]??d.content;
 const size=docs.reduce((n,d)=>n+body(d).length,0);
 const over=data&&(data.chars+size>24000||docs.length+data.manual.length>8);
 const manualChange=data&&files&&JSON.stringify(files.filter(f=>!f.id.startsWith('guide-')).map(f=>f.filename))!==JSON.stringify(data.manual);
 const sales=channel.purpose==='sales';
 function move(i){
  attempt(false);choose(false);go(i);review(false);fail('');report('');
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
   const res=await api('bots/agent/training','POST',{action,channel:channel.id,rev:data?.rev,context:data?.context,form,edits,business,...extra});
   if(action==='zip'){download('SnailChat-huong-dan.zip',Uint8Array.from(atob(res.data),c=>c.charCodeAt(0)));return;}
   if(action==='test'){chat([...turns.slice(-7).map(({text,reply,sku,stage})=>({text,reply,sku,stage})),{text,reply:res.reply,sku:res.sku,cart:res.cart,draft:res.draft,stage:res.stage,repairs:res.repairs}]);write('');return;}
   setData(action==='load'?res:{...data,...res,previousIndustry:'',switched:false});setForm(res.draft.form);edit({});chat([]);review(false);
   if(['load','restore'].includes(action)){
    const groups=res.schema??schema;
    const incomplete=groups.findIndex(g=>g.fields.some(f=>trainingIssue(f,res.draft.form[f[0]])));
    const recheck=res.previousIndustry||res.draft.docs.length&&res.draft.source.general?.industry!==res.draft.form.industry||action==='restore'&&res.draft.form.industry!==form.industry;
    toggle(true);move(recheck?0:incomplete<0?groups.length:incomplete);select(0);
   }
   if(action==='generate'){move(schema.length);select(Math.max(0,schema.findIndex(g=>g.id===extra.only)));}
   if(action==='apply'){
    applied(res.files);
    setSuccess(res.draft.docs.length);
    toggle(false);
    return;
   }
   report(({save:'Đã lưu nháp cho Page này.',restore:'Đã phục hồi vào bản nháp. Agent chưa thay đổi.',generate:'Đã tạo và lưu phiên bản mới.',edit:'Đã lưu bản chỉnh sửa.'})[action]??'');
  }catch(e){fail(e.message);requestAnimationFrame(()=>top.current?.querySelector('[role=alert]')?.scrollIntoView({block:'center'}));}
  finally{progress('');lock.current=false;}
 }
 const message=<div aria-live="polite">{error&&<p className="formerror" role="alert">{error}</p>}{notice&&<p>{notice}</p>}{busy&&<small>{busy==='generate'?'AI đang soạn hướng dẫn…':busy==='test'?'Agent đang trả lời thử…':'Đang xử lý…'}</small>}</div>;
 return <section className="card bot-workspace-card sc-train" ref={top}>
  <CardHead title="Trợ lý huấn luyện Agent" subtitle={success?null:'Soạn hướng dẫn cho '+channel.name+' bằng cách trả lời từng nhóm câu hỏi.'}
   action={<Button disabled={!!busy||!files} variant={open?'':'primary'} onClick={()=>open?toggle(false):data? (setSuccess(0),toggle(true)):act('load')}>{open?'Thu gọn':success?'Xem và chỉnh sửa':data?'Tiếp tục':'Mở trợ lý'}</Button>}/>
  {!open&&success>0&&<div className="tr-info tr-row" role="status" ref={receipt} tabIndex={-1}>
   <strong><span aria-hidden="true" style={{color:'var(--green)'}}>✓ </span>Đã áp dụng thành công {success} tệp .md cho Agent của {channel.name}.</strong>
   <small>Chế độ trả lời vẫn giữ nguyên.</small>
  </div>}
  {!open&&!success&&message}
  {open&&data&&<fieldset disabled={!!busy}>
   <div className="tr-row tr-info">
    <span>{sales?data.count+' sản phẩm trong danh mục · Giá và tồn kho được tra khi trả lời.':'Page nội dung · Không dùng tài liệu bán hàng và sau bán.'}</span>
    <span>{channel.memory?.days?'Bộ nhớ '+channel.memory.days+' ngày':'Bộ nhớ đang tắt'}</span>
   </div>
   {manualChange&&<p className="notice">Tệp thủ công vừa thay đổi. Tải lại dữ liệu trước khi tiếp tục.</p>}
   {data.switched&&<p className="notice">Loại Page đã đổi. Hãy tạo bộ hướng dẫn phù hợp.</p>}
   {!data.unified&&<p className="notice">Để dùng bộ tài liệu trong hội thoại thật, hãy cấu hình Agent hợp nhất bên dưới và chọn chế độ xử lý.</p>}
   <nav className="tr-steps" style={{"--steps":schema.length+1}} aria-label="Các bước tạo hướng dẫn">
    {[...schema.map(g=>g.title),'Xem lại và thử'].map((label,i)=><button key={label} type="button" disabled={i>frontier||i>step} aria-current={step===i?'step':undefined} onClick={()=>move(i)}><span>{i+1}</span>{label}</button>)}
   </nav>
   {group?<div className="tr-pane">
    <h3>{group.title}</h3>
    {step===0&&<div className="tr-presets">
     <div className="tr-row">
      <strong>Lĩnh vực * · {form.industry||'Chọn một mẫu'}</strong>
      {form.industry&&!data.industry&&<Button onClick={()=>choose(!choosing)}>{choosing?'Hủy đổi':'Đổi mẫu'}</Button>}
     </div>
     <small>{data.industry?'Đang dùng lĩnh vực của Page. Để đổi, vào Quản lý kênh → Cấu hình kênh, sau đó tải lại trợ lý.':'Chọn một ngành để nhận gợi ý. Khi áp dụng, lĩnh vực này sẽ được lưu cho kênh.'}</small>
     {data.previousIndustry&&<small>Lĩnh vực trước đây là {data.previousIndustry}. Hãy kiểm tra lại nội dung đã nhập.</small>}
     {(!form.industry||choosing)&&<div className="tr-row">{industryOptions(sales).map((n,i)=>
       <Button key={n} data-field={i===0?'industry':undefined} disabled={n===form.industry} onClick={()=>pick(n)}>{n}</Button>)}</div>}
     {attempted&&!form.industry&&<span className="formerror">Hãy chọn lĩnh vực.</span>}
    </div>}
    <div className="tr-row tr-progress"><small>* Cần điền. Với mục còn lại, chọn “Chưa áp dụng” nếu chưa có thông tin. Agent sẽ không dùng mục đó.</small>
      <strong>{group.fields.length-left.length}/{group.fields.length} mục</strong></div>
    {group.lesson&&<details className="tr-bundles" key={group.id}>
     <summary>Kỹ năng Agent sẽ học ở bước này</summary>
     <p>{group.lesson}</p>
    </details>}
    {group.id==='sales'&&<details className="tr-bundles" key={form.comboMode==='Tắt'?'off':'on'} open={left.some(x=>x.key.startsWith('combo'))||undefined}>
     <summary>Tư vấn theo ngân sách · {form.comboMode||'Thiết lập'}{form.comboMode!=='Tắt'&&' · Tối đa '+form.comboLimit+' phương án'}</summary>
     <p>Giá và tình trạng còn hàng lấy từ Danh mục của kênh. Tổng tiền chưa gồm phí giao hàng. Tạo lại hướng dẫn và áp dụng để lưu thay đổi.</p>
     <div className="tr-grid">{group.fields.filter(([key])=>key.startsWith('combo')).map(([key,label,values])=>
      <label key={key} className="tr-field">{label}
       <select data-field={key} value={form[key]||''} disabled={key!=='comboMode'&&form.comboMode==='Tắt'} onChange={e=>update({[key]:e.target.value})}>
        {values.map(v=><option key={v}>{v}</option>)}
       </select><small>{examples[key][1]}</small>
      </label>)}</div>
    </details>}
    {sales&&suggestions[group.id]&&<div className="tr-assist">
      <div><strong>Gợi ý cho {group.title.toLowerCase()}</strong>
      <small>Chỉ điền ô trống. Kiểm tra và điều chỉnh theo quy trình của shop.</small></div>
      <Button disabled={!Object.keys(suggestions[group.id]).some(k=>!form[k]?.trim())} onClick={()=>update(Object.fromEntries(Object.entries(suggestions[group.id]).filter(([k])=>!form[k]?.trim())))}>Điền gợi ý</Button>
    </div>}
    <div className="tr-grid">{group.fields.filter(f=>!f[0].startsWith('combo')).filter(f=>f[0]!=='industry').map(field=>{
     const [key,label,hint,required]=field;
     const [example,note]=key==='scope'?[({
      'Mỹ phẩm':'Chăm sóc da và trang điểm','Ăn uống':'Cơm trưa và đồ uống','Điện tử':'Máy tính và phụ kiện','Dịch vụ':'Tư vấn và thiết kế nội thất',
      'Nội dung cộng đồng':'Tin tức và hoạt động địa phương','Thời trang':'Quần áo công sở và phụ kiện'
     })[form.industry]||'Các nhóm sản phẩm hoặc nội dung chính',examples.scope[1]]:examples[key];
     const skipped=form[key]===trainingSkip;
     const issue=trainingIssue(field,form[key]);
     const show=issue&&((attempted&&left[0]?.key===key)||!!form[key]?.trim());
     const attrs={id:'tr-'+key,'data-field':key,'aria-describedby':'help-'+key,'aria-invalid':!!show,'aria-required':!!required,
      disabled:skipped,value:skipped?'':form[key]??'',onChange:e=>update({[key]:e.target.value})};
     return <div className="tr-field" key={key}>
      <label htmlFor={attrs.id}>{label}{required?' *':''}</label>
      {Array.isArray(hint)?<select {...attrs}><option value="">{skipped?trainingSkip:'Chọn một phương án'}</option>{hint.map(v=><option key={v}>{v}</option>)}</select>:
       suggestions[group.id]?.[key]?<textarea {...attrs} rows={3} maxLength={300} placeholder={skipped?trainingSkip:example} onChange={e=>update({[key]:e.target.value.replace(/[\r\n]+/g,' ')})}/>:
       <input {...attrs} maxLength={300} placeholder={skipped?trainingSkip:'Ví dụ: '+example}/>}
      <small id={'help-'+key}>{show?<span className="formerror">{issue}</span>:<>{!Array.isArray(hint)&&!hint.startsWith('Ví dụ')&&hint.split('.')[0]+'. '}{note}</>}</small>
      {!required&&<label className="tr-skip"><input type="checkbox" checked={skipped} onChange={e=>{
       if(e.target.checked&&form[key]?.trim()&&!window.confirm('Bỏ nội dung mục “'+label+'” khỏi hướng dẫn?'))return;
       update({[key]:e.target.checked?trainingSkip:''});
      }}/> Chưa áp dụng</label>}
     </div>;
    })}</div>
    {attempted&&left.length>0&&<p role="alert" className="formerror">Còn {left.length} mục cần hoàn thành. Bắt đầu từ “{left[0].label}”.</p>}
    {group.id==='tone'&&<blockquote className="tr-info">{form.hello||form.example||({ 'Thân thiện':'Chào bạn, mình có thể giúp gì cho bạn hôm nay?', 'Chuyên nghiệp':'Xin chào, anh/chị cần hỗ trợ thông tin nào ạ?', 'Trẻ trung':'Chào bạn! Hôm nay bạn muốn tìm hiểu gì nhỉ?', 'Nhẹ nhàng':'Mình lắng nghe đây, bạn cần hỗ trợ gì ạ?', 'Ngắn gọn':'Chào bạn, mình hỗ trợ gì ạ?' })[form.style]||'Chọn giọng điệu để xem ví dụ.'}</blockquote>}
    <div className="tr-row tr-actions"><Button disabled={!step} onClick={()=>move(step-1)}>Quay lại</Button>
     <Button onClick={()=>act('save')}>Lưu nháp</Button>
     <Button variant="primary" disabled={choosing} onClick={next}>Tiếp tục</Button></div>
   </div>:<>
    <div className="tr-pane">
     <h3>Kiểm tra trước khi sử dụng</h3>
     {schema.map((g,i)=><details key={g.id}><summary>{g.title} · {g.fields.filter(([k])=>form[k]?.trim()).length}/{g.fields.length} mục</summary>
      {g.fields.map(([k,l])=><p key={k}><b>{l}</b> · {form[k]||'Chưa thiết lập'}</p>)}<Button onClick={()=>move(i)}>Sửa thông tin</Button></details>)}
     {missing.length>0&&<p className="formerror">Còn thiếu {missing.map(x=>x.label).join(', ')}.</p>}
     <small>AI chọn và sắp xếp hướng dẫn. Hệ thống giữ nguyên dữ kiện đã nhập. Tạo và trò chuyện thử sử dụng hạn mức AI của shop.</small>
     <div className="tr-row"><Button onClick={()=>act('save')}>Lưu nháp</Button>
      <Button variant="primary" onClick={()=>act('generate')}>{docs.length?'Tạo lại cả bộ':'Tạo '+schema.length+' tài liệu bằng AI'}</Button></div>
     {industryChanged&&<small>Lĩnh vực đã đổi. Hãy tạo lại cả bộ để dùng cùng một mẫu.</small>}
     {!industryChanged&&!!docs.length&&!!changed.length&&<div className="tr-row">Cần cập nhật {changed.map(g=><Button key={g.id} onClick={()=>act('generate',{only:g.id})}>{g.title}</Button>)}</div>}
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
      {sales&&<div className="tr-row" role="group" aria-label="Chế độ thử">{['Thử phản hồi','Thử chốt đơn'].map((label,i)=><Button key={label} aria-pressed={business===!!i} onClick={()=>{if(business!==!!i){chat([]);write('');setBusiness(!!i)}}}>{label}</Button>)}</div>}
      {business&&sales&&<p className="tr-assist">Mỗi dòng là một tin trong cùng lượt. Thử chọn mẫu, lên đơn và gửi từng thông tin giao hàng. Mã xác nhận chỉ dùng trong bản thử. Không gọi hãng vận chuyển.</p>}
      <small>Dùng danh mục thật và tối đa 8 lượt thử gần nhất. Không đọc lịch sử khách, gửi tin hoặc tạo đơn. Chỉ nhập dữ liệu giả.</small>
      {sales&&<div className="tr-row" role="group" aria-label="Chọn tình huống để thử">
       {(business?['Tính tổng giúp mình','Vậy lên đơn cho tôi đi','Tên: Nguyễn Văn An','SĐT: 0900000000','Gửi về 12 Đường A, Phường B, Hà Nội','XÁC NHẬN 0000000000000001']:['Tôi muốn mua hàng','Tôi chỉ lấy những món vừa chọn','Tính tổng giúp mình','Mình đổi size được không?']).map(sample=>
        <Button key={sample} disabled={!!busy||!!text.trim()} onClick={()=>write(sample)}>{sample}</Button>)}
      </div>}
      {turns.map((t,i)=><div className="tr-test" key={i}><p>{t.text}</p><p>{t.reply}</p><small>{t.stage}{t.repairs?' · Đã sửa phản hồi':''}</small></div>)}
      <textarea rows={3} className="tr-input" aria-label="Tin nhắn thử" placeholder={sales?'Mẫu này còn hàng không?':'Page có nội dung nào mới?'} value={text} maxLength={600} onChange={e=>write(e.target.value)}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&!e.repeat&&text.trim()){e.preventDefault();act('test',{text,history:turns});}}}/>
      <small>Enter để gửi · Shift + Enter để xuống dòng</small>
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
