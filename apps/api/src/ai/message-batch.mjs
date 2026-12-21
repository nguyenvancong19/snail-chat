import {get,run,all} from '../db/store.mjs';
import {ensure} from '../http/validation.mjs';

export const behavior=c=>({enabled:c.agent_wait!==0,seconds:c.agent_wait||12,limit:c.agent_limit??30,dedupe:c.agent_dedupe!==false});
export async function configureBehavior(c,{enabled,seconds,limit,dedupe}){
 ensure(typeof enabled==='boolean'&&typeof dedupe==='boolean'&&Number.isInteger(seconds)&&seconds>=5&&seconds<=20&&
   Number.isInteger(limit)&&limit>=seconds&&limit<=60,400,'Chọn thời gian chờ 5–20 giây và tổng thời gian từ mức chờ đến 60 giây.');
 await run('UPDATE channels SET agent_wait=$2,agent_limit=$3,agent_dedupe=$4 WHERE id=$1 AND shop_id=$5',c.id,enabled?seconds:0,limit,dedupe,c.shop_id);
 return {ok:true};
}
const normalized=s=>String(s??'').toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replaceAll('đ','d').replace(/[^a-z0-9]+/g,' ').trim();
export const wantsPerson=text=>/\b(?:(?:gap|noi chuyen voi|chuyen cho|ket noi voi|goi) (?:mot )?(?:nhan vien|nguoi that|quan ly|tu van vien)|khong muon (?:noi chuyen|chat) voi bot)\b/.test(normalized(text))&&!/\b(?:khong|khoi) (?:can |muon )?gap\b/.test(normalized(text));

// Call with the contact locked. A superseded worker cannot commit its old claim.
export async function cancelBatch(channel,sender,through=Number.MAX_SAFE_INTEGER){
 const old=await get(`UPDATE inbox_messages SET status='review',automatic=0,automatic_ack=0,reply=NULL,
  bot_suggestion=NULL,reply_claim_until=0,conversation_ai=false,agent_batch=NULL,bot_category=''
  WHERE channel_id=$1 AND sender_id=$2 AND created<=$3 AND agent_batch IS NOT NULL AND automatic=1
  AND status IN ('queued','sending') AND NOT (agent_batch ? 'dispatch') RETURNING id`,channel,sender,through);
 return old;
}
export async function takePending(channel,sender){
 const old=await get(`SELECT id,agent_batch,status FROM inbox_messages WHERE channel_id=$1 AND sender_id=$2
  AND agent_batch IS NOT NULL AND automatic=1 AND status IN ('queued','sending')
  AND NOT (agent_batch ? 'dispatch') FOR UPDATE`,channel,sender);
 if(!old)return null;
 return {...old.agent_batch,previousId:old.id,retries:old.agent_batch.retries+Number(old.status==='sending')};
}
export async function enqueueBatch(c,id,old,now=Date.now()){
 const {seconds,limit,enabled}=behavior(c);
 const start=old?.start??now;
 const ids=[...(old?.ids??[]),id];
 const retries=old?.retries??0;
 if(ids.length>20||retries>2){
  await run("UPDATE inbox_messages SET reply_error='Khách nhắn liên tục. Nhân viên cần xem lại hội thoại.' WHERE id=$1",id);
  if(old?.previousId)await cancelPrevious(old.previousId);
  return;
 }
 const due=!enabled||ids.length===20?now:Math.min(start+limit*1000,now+seconds*1000);
 await run(`UPDATE inbox_messages SET status='queued',automatic=1,automatic_ack=1,conversation_ai=true,
  agent_batch=$2,bot_category='AI agent' WHERE id=$1`,id,JSON.stringify({ids,start,due,retries}));
 if(old?.previousId)await cancelPrevious(old.previousId);
}
async function cancelPrevious(id){
 await run("UPDATE inbox_messages SET status='review',automatic=0,automatic_ack=0,reply=NULL,bot_suggestion=NULL,reply_claim_until=0,conversation_ai=false,agent_batch=NULL,bot_category='' WHERE id=$1 AND NOT (agent_batch ? 'dispatch')",id);
}
export async function readBatch(item){
 const rows=await all(`SELECT id,remote_id,text,attachments,inbound_quote_mid FROM inbox_messages
  WHERE channel_id=$1 AND sender_id=$2 AND id=ANY($3::text[]) AND NOT bot_blocked
  ORDER BY created,array_position($3::text[],id)`,item.channel_id,item.sender_id,item.agent_batch.ids);
 if(rows.length!==item.agent_batch.ids.length)return null;
 const messages=rows.map(r=>r.text.trim()).filter(Boolean);
 if(messages.join('\n').length>8000||messages.some(t=>t.length>900))return null;
 return {messages,mids:new Set(rows.map(r=>r.remote_id)),attachments:rows.flatMap(r=>r.attachments??[]),
   quote:rows.findLast(r=>r.inbound_quote_mid)?.inbound_quote_mid};
}
export function conciseReply(reply,prior,question,address=''){
 if(!reply||!prior.length||/\b(?:nhac lai|gui lai|noi lai|hoi lai|xac nhan lai)\b/.test(normalized(question)))return reply;
 const split=s=>s.split(/(?<=[.!?])\s+|\n+/u).filter(Boolean);
 const previous=prior.flatMap(split).map(normalized);
 const asks=normalized(question);
 const location=normalized(address).split(' ').slice(0,5).join(' ');
 const omitAddress=location.length>=10&&previous.some(p=>p.includes(location))&&
   !/\b(dia chi|o dau|duong nao|cho nao|chi duong|ban do|dia diem|vi tri|gui lai)\b/.test(asks);
 const seen=new Set();
 const kept=split(reply).filter(line=>{
  const key=normalized(line);
  if(!key)return true;
  if(seen.has(key))return false;
  seen.add(key);
  if(key.length<12)return true;
  if(omitAddress&&key.includes(location)&&!/(?:\d{1,2}[:h]\d{0,2}|giờ|mở cửa|đóng cửa|giao hàng|\?)/iu.test(line))return false;
  if(/\b(dia chi|o dau|duong nao|cho nao|gio mo|may gio|gia|hotline|so dien thoai|bao nhieu)\b/.test(asks)&&/\d/.test(key))return true;
  if(previous.includes(key))return false;
  if(key.length<36||/\d/.test(key))return true;
  const tokens=new Set(key.split(' '));
  return !previous.some(p=>{
   const other=new Set(p.split(' '));
   return tokens.size>=9&&[...tokens].filter(x=>other.has(x)).length/new Set([...tokens,...other]).size>=0.9;
  });
 });
 return kept.join(' ').trim();
}

// Allowlisted metadata only. Never emit the input, response, delivery fields or codes.
export function turnTrace(id,started){
 const trace={event:'snailchat.agent',turn:id,stage:'receive',count:1,repairs:0};
 return {
  batch(n){trace.count=n;trace.stage='batch'},
  route(route,repairs=0){trace.stage=route;trace.repairs=repairs},
  finish(status){console.info(JSON.stringify({...trace,status,elapsedMs:Math.max(0,Date.now()-started)}))}
 };
}
