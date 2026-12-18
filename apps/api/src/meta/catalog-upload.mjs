import {createHash} from 'node:crypto';
import sharp from 'sharp';
import {imageBytes} from '../catalog/image-similarity.mjs';
import {get,run} from '../db/store.mjs';
import {AppError} from '../http/validation.mjs';

const limit=4*1024*1024;
const inFlight=new Map();
const failure=(stage,e)=>stage+(e?.code&&Number.isInteger(e.code)?' (Meta '+e.code+')':'');
const pause=()=>new Promise(resolve=>setTimeout(resolve,350));

export async function normalizePhoto(url){
 let bytes;
 if(url.startsWith('data:')){
  const data=/^data:image\/(?:png|jpeg|webp);base64,(.+)$/.exec(url)?.[1];
  if(!data||data.length>Math.ceil(limit/3)*4)throw Error('Ảnh không hợp lệ hoặc quá 4 MB');
  bytes=Buffer.from(data,'base64');
 }else{
  for(let i=0;i<2;i++){
   try{bytes=await imageBytes(url,3);break}
   catch(e){
    if(!i&&(e.http>=500||['ECONNRESET','EAI_AGAIN','ABORT_ERR'].includes(e.code))){await pause();continue}
    throw Error(e.http===200?'Ảnh vượt 4 MB':'Không tải được ảnh'+(e.http?' (HTTP '+e.http+')':''));
   }
  }
 }
 try{
  if(!bytes?.length||bytes.length>limit)throw Error();
  const source=sharp(bytes,{limitInputPixels:16000000,failOn:'error'});
  const meta=await source.metadata();
  if(!['jpeg','png','webp','avif','heif','gif'].includes(meta.format)||meta.pages>1)throw Error();
  const out=await source.rotate().resize(2048,2048,{fit:'inside',withoutEnlargement:true})
   .flatten({background:'#fff'}).jpeg({quality:88}).toBuffer();
  if(out.length>limit)throw Error();
  return out;
 }catch{throw Error('Ảnh lỗi, ảnh động hoặc vượt giới hạn 4 MB / 16 MP')}
}

async function reusable(channel,entry,upload,refresh=false){
 const jpeg=await normalizePhoto(entry.url);
 const digest=createHash('sha256').update(jpeg).digest('hex');
 const keys=[channel.id,channel.meta_id,digest];
 const key=JSON.stringify(keys);
 if(inFlight.has(key))return inFlight.get(key);
 const work=(async()=>{
  if(!refresh){
   const cached=await get('SELECT attachment_id FROM messenger_photo_cache WHERE channel_id=$1 AND page_id=$2 AND digest=$3 AND expires>$4',...keys,Date.now());
   if(cached)return {id:cached.attachment_id,cached:true};
  }
  for(let attempt=0;attempt<2;attempt++){
   const form=new FormData();
   form.set('message',JSON.stringify({attachment:{type:'image',payload:{is_reusable:true}}}));
   form.set('filedata',new Blob([jpeg],{type:'image/jpeg'}),'product.jpg');
   let result;
   try{result=await upload(form)}
   catch(e){
    // Uploading an attachment does not deliver a customer message.
    if(!attempt&&e.retry&&e.httpStatus!==429){await pause();continue}
    throw Error(failure('Không tải được ảnh lên Meta',e));
   }
   const id=result?.attachment_id;
   if(typeof id!=='string'||!id.trim())throw Error('Meta chưa cấp mã ảnh');
   await run('DELETE FROM messenger_photo_cache WHERE expires<=$1',Date.now());
   await run(`INSERT INTO messenger_photo_cache(channel_id,page_id,digest,attachment_id,expires)
    VALUES($1,$2,$3,$4,$5) ON CONFLICT(channel_id,page_id,digest)
    DO UPDATE SET attachment_id=excluded.attachment_id,expires=excluded.expires`,...keys,id,Date.now()+86400000);
   return {id,cached:false};
  }
 })();
 inFlight.set(key,work);
 try{return await work}finally{inFlight.delete(key)}
}

export async function preparePhotos(channel,item,upload){
 const {entries}=item.catalogPhotoBundle;
 let next=0;
 async function worker(){
  while(next<entries.length){
   const entry=entries[next++];
   if(Date.now()>item.reply_claim_until-30000){entry.error='Không đủ thời gian xử lý';continue}
   try{entry.media=await reusable(channel,entry,upload)}
   catch(e){entry.error=e.code?'Không chuẩn bị được ảnh':e.message}
  }
 }
 await Promise.all([worker(),worker()]);
 const ready=entries.filter(e=>e.media);
 if(!ready.length)throw new AppError(422,report(entries));
 if(ready.length!==entries.length)item.reply='Dạ, shop gửi ảnh hiện có của '+[...new Set(ready.map(e=>e.sku))].join(', ')+'. Một số ảnh chưa tải được ạ.';
}

function report(entries){
 return 'Ảnh sản phẩm · '+entries.filter(e=>e.sent).length+'/'+entries.length+' ảnh đã gửi. '+entries.map((e,i)=>
  (i+1)+'. '+e.sku+' — '+(e.sent?'Đã gửi':e.error||'Chưa gửi')).join(' · ');
}

export async function deliverPhotos(channel,item,{send,upload,windowMs}){
 const {entries}=item.catalogPhotoBundle;
 const canSend=()=>item.created>Date.now()-windowMs&&Date.now()<item.reply_claim_until-14000;
 if(!canSend())throw new AppError(409,'Không đủ thời gian gửi ảnh.');
 const id=await send({text:item.reply});
 if(!id)throw Object.assign(new AppError(502,'Chưa xác nhận tin dẫn. Kiểm tra Messenger.'),{ambiguous:true});
 const sentAt=Date.now();
 let uncertain=false;
 for(const [index,e] of entries.entries()){
  if(!e.media)continue;
  for(let attempt=0;attempt<2;attempt++){
   if(!canSend()){e.error='Hết thời gian gửi';break}
   let mid;
   try{
    mid=await send({attachment:{type:'image',payload:{attachment_id:e.media.id}}});
    if(!mid)throw Object.assign(Error(),{ambiguous:true});
   }catch(err){
    if(err.ambiguous||!err.httpStatus){uncertain=true;e.error='Chưa xác nhận, kiểm tra Messenger';break}
    if(!attempt&&err.code===100&&e.media.cached&&item.reply_claim_until-Date.now()>45000){
     try{e.media=await reusable(channel,e,upload,true);continue}
     catch{e.error='Không làm mới được mã ảnh';break}
    }
    if(!attempt&&err.retry&&err.httpStatus===400){await pause();continue}
    e.error=failure('Meta từ chối gửi',err);break;
   }
   e.sent=true;
   try{
    await run(`INSERT INTO messenger_page_messages(channel_id,remote_id,recipient_id,created,text,attachments)
     VALUES($1,$2,$3,$4,'',$5) ON CONFLICT(channel_id,remote_id) DO NOTHING`,channel.id,mid,item.sender_id,Date.now(),
     JSON.stringify([{type:'image',name:e.sku+' · Ảnh '+(index+1),url:e.url}]));
   }catch{throw Object.assign(new AppError(502,'Meta đã nhận ảnh. Cần kiểm tra lịch sử Messenger.'),{ambiguous:true})}
   break;
  }
 }
 if(uncertain)throw Object.assign(new AppError(502,report(entries)),{ambiguous:true});
 return {id,sentAt,warning:entries.every(e=>e.sent)?null:report(entries)};
}
