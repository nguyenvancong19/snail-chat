'use client';

import {useEffect,useState} from 'react';
import {api,formatDate} from '../lib/workspace.js';
import {useDisplayLocale} from '../lib/display-locale.jsx';
import {Dialog} from './forms.jsx';
import {Button,Field} from './ui.jsx';

export function MemorySettings({channel,save}){
  const {copy}=useDisplayLocale();
  const [open,setOpen]=useState(false);
  const config=channel.memory;
  if(!config||!channel.canEditMemory)return null;
  return <section className="card" style={{padding:16}}>
    <div className="tile-actions">
      <div><strong>{copy('Ghi nhớ hội thoại')}</strong>
        <p className="dim">{config.days?config.days+copy(' ngày · Tối đa 500 tin mỗi khách'):copy('Đang tắt')}</p>
      </div>
      <Button icon="settings" onClick={()=>setOpen(true)}>{copy('Tùy chỉnh')}</Button>
    </div>
    {open&&<Dialog title={copy('Ghi nhớ hội thoại')} close={()=>setOpen(false)}
      submit={data=>save('agent/memory/settings',{channel:channel.id,days:Number(data.get('days')),
        staff:data.has('staff'),preferences:data.has('preferences'),delivery:data.has('delivery')})}>
      <p>{channel.name}</p>
      <Field label={copy('Thời gian ghi nhớ')}><select name="days" defaultValue={config.days}>
        <option value="15">{copy('15 ngày')}</option><option value="10">{copy('10 ngày')}</option><option value="0">{copy('Tắt')}</option>
      </select></Field>
      {Object.entries({staff:'Đọc cả lời tư vấn của nhân viên',preferences:'Tóm tắt và ghi nhớ nhu cầu của khách',delivery:'Cho khách chọn lại thông tin giao hàng của đơn gần nhất'}).map(([key,label])=>
        <label className="check" key={key}><input type="checkbox" name={key} defaultChecked={config[key]}/>{copy(label)}</label>)}
      <p className="dim">{copy('Tóm tắt sử dụng hạn mức AI của Shop. Tắt bộ nhớ sẽ xóa ghi chú và bản tóm tắt. Tin nhắn và đơn hàng vẫn được giữ.')}</p>
    </Dialog>}
  </section>;
}

const labels={budget:'Ngân sách',height:'Chiều cao',weight:'Cân nặng',size:'Kích cỡ',color:'Màu sắc',quantity:'Số lượng'};
export function CustomerMemory({channel,sender,name}){
  const {copy}=useDisplayLocale();
  const [open,setOpen]=useState(false),[data,setData]=useState(null),[error,setError]=useState('');
  const [clear,setClear]=useState(false);
  const id=channel.id;
  useEffect(()=>{
    if(!open)return;
    const controller=new AbortController();
    api('agent/memory?'+new URLSearchParams({channel:id,sender}),'GET',undefined,controller.signal)
      .then(value=>{if(!controller.signal.aborted)setData(value);})
      .catch(e=>{if(!controller.signal.aborted)setError(e.message);});
    return ()=>controller.abort();
  },[open,id,sender]);
  function close(){setOpen(false);setData(null);setError('');setClear(false);}
  return <>
    <Button onClick={()=>setOpen(true)}>{copy('Bộ nhớ')}</Button>
    {open&&<Dialog title={copy('Bộ nhớ')+' · '+name} close={close} label={copy(clear?'Xóa bộ nhớ':'Lưu ghi chú')}
      submit={data&&channel.canEditMemory?form=>api('agent/memory','POST',{channel:id,sender,revision:data.revision,clear,note:form.get('note')}):undefined}>
      {error?<p role="alert">{copy(error)}</p>:!data?<p role="status">{copy('Đang tải…')}</p>:<>
        <p className="dim">{data.count+copy(' tin trong ')+channel.memory.days+copy(' ngày gần đây')}</p>
        {data.summary&&<p style={{overflowWrap:'anywhere'}}>{data.summary}</p>}
        {!data.summary&&data.last.map((line,i)=><p key={i} style={{overflowWrap:'anywhere'}}>{line}</p>)}
        {!!Object.keys(data.facts).length&&<><strong>{copy('Thông tin nhận diện từ tin khách')}</strong>
          {Object.entries(data.facts).map(([key,f])=><p key={key}>{copy(labels[key]||key)} · <b>{f.value}</b> {f.sku} <small className="dim">{formatDate(f.at)}</small></p>)}</>}
        {channel.canEditMemory?<><Field label={copy('Ghi chú và đính chính cho Agent')}>
          <textarea name="note" rows={3} disabled={clear} defaultValue={data.note} maxLength={500} placeholder={copy('Không nhập số điện thoại hoặc địa chỉ.')}/>
        </Field>
        <label className="check"><input type="checkbox" checked={clear} onChange={e=>setClear(e.target.checked)}/>{copy('Quên toàn bộ thông tin trước thời điểm này')}</label>
        {clear&&<p role="alert">{copy('Tin nhắn và đơn hàng vẫn còn. Agent sẽ bắt đầu ghi nhớ lại từ tin mới.')}</p>}</>:<p>{data.note}</p>}
      </>}
    </Dialog>}
  </>;
}
