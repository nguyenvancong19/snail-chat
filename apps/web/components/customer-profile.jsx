'use client';

import {useState} from 'react';
import {useDisplayLocale} from '../lib/display-locale.jsx';
import {api} from '../lib/workspace.js';
import {Dialog} from './forms.jsx';
import {Field} from './ui.jsx';

export function CustomerAvatar({item}){
  const letters=item.author.startsWith('Khách · ')?item.author.slice(-2):
    item.author.trim().split(/\s+/).slice(-2).map(s=>Array.from(s)[0]).join('').toLocaleUpperCase('vi');
  return <span aria-hidden="true" className="page-avatar customer-avatar">{letters}
    {item.avatar&&<img key={item.avatar} src={item.avatar} alt="" loading="lazy" referrerPolicy="no-referrer"
      onError={event=>{event.currentTarget.hidden=true;}}/>}
  </span>;
}

export function CustomerProfile({item,channel}){
  const {copy}=useDisplayLocale();
  const [editing,setEditing]=useState(null);
  const [saved,setSaved]=useState(null);
  const current=saved?.nicknameVersion>item.nicknameVersion?{...item,...saved}:item;
  const canEdit=Number.isInteger(item.nicknameVersion);
  async function submit(data){
    const result=await api('messenger/nickname','POST',{channel:channel.id,sender:item.senderId,
      nickname:String(data.get('nickname')??'').trim(),version:editing.nicknameVersion});
    setSaved(result);
  }
  return <>
    <button type="button" className="customer-identity" aria-haspopup="dialog"
      aria-label={copy('Hồ sơ khách hàng')+' · '+current.author} onClick={()=>setEditing(current)}>
      <CustomerAvatar item={current}/>
      <span><strong>{current.author}</strong><small>{channel.name}</small></span>
      <span className="customer-detail-icon" aria-hidden="true">›</span>
    </button>
    {editing&&<Dialog title={copy('Hồ sơ khách hàng')} close={()=>setEditing(null)}
      label={copy('Lưu biệt danh')} submit={canEdit?submit:undefined}>
      <div className="customer-info">
        <CustomerAvatar item={current}/>
        <div><strong>{item.customerName||copy('Chưa có tên từ Messenger')}</strong><p>{channel.name}</p></div>
      </div>
      {canEdit?<Field label={copy('Biệt danh trong Shop')}>
        <input name="nickname" maxLength={60} defaultValue={editing.nickname} placeholder={copy('Ví dụ: Anh Minh')}/>
      </Field>:<p>{current.author}</p>}
      {canEdit&&<p className="dim">{copy('Chỉ thành viên được phân quyền nhìn thấy biệt danh. Để trống để dùng lại tên Messenger.')}</p>}
      <details className="customer-code"><summary>{copy('Mã khách hàng')}</summary><code>{item.senderId}</code></details>
    </Dialog>}
  </>;
}
