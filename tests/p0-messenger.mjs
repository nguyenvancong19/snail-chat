import {registerHooks} from 'node:module'
import {PGlite} from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const dir='../apps/api/dist/'
// Default: isolated PGlite. Optional: a dedicated PostgreSQL test database
// (fresh random schema, never application tables).
import {AsyncLocalStorage} from 'node:async_hooks';
const pgUrl=process.env.SNAIL_TEST_PG_URL;
const txContext=new AsyncLocalStorage();
let db;
if(pgUrl){
 const {default:pg}=await import('pg');
 pg.types.setTypeParser(20,Number);
 const admin=new pg.Client({connectionString:pgUrl});
 await admin.connect();
 const schema='snailmessenger_test_'+crypto.randomUUID().replaceAll('-','');
 await admin.query('CREATE SCHEMA '+schema);
 const pool=new pg.Pool({connectionString:pgUrl,options:'-c search_path='+schema,max:8});
 db={
  query:(q,p)=>pool.query(q,p),
  exec:q=>pool.query(q),
  transaction:async fn=>{
   const t=await pool.connect();
   try{await t.query('BEGIN');const value=await fn(t);await t.query('COMMIT');return value}
   catch(e){await t.query('ROLLBACK').catch(()=>{});throw e}
   finally{t.release()}
  },
  close:async()=>{await pool.end();await admin.query('DROP SCHEMA '+schema+' CASCADE');await admin.end()}
 };
 console.log('PostgreSQL version:',(await db.query('SHOW server_version')).rows[0].server_version);
}else db=new PGlite();
const {schema}=await import(dir+'db/schema.mjs');
const query=(q,p)=>(txContext.getStore()??db).query(q,p);
global.store={
 all:async(q,...p)=>(await query(q,p)).rows,
 get:async(q,...p)=>(await query(q,p)).rows[0],
 run:async(q,...p)=>{const r=await query(q,p);return {changes:r.rowCount??r.affectedRows}},
 transaction:fn=>txContext.getStore()?fn():db.transaction(t=>txContext.run(t,fn)),
 throttle:async()=>{},uid:()=>crypto.randomUUID()
}
await db.exec(`create table channels(id text primary key,meta_id text,shop_id text,token text,messenger int,message_bot_mode text,message_bot_policy jsonb,page_purpose text,inbound_message_at bigint,message_greeting text,message_personalize bool,orders_enabled bool,catalog_mode text,order_ai_mode text,order_cases jsonb,order_templates jsonb);
insert into channels values ('a','99','s','t',1,'rules','{"unifiedAgent":true,"agentMode":"auto","version":2}','sales',0,'hi',false,false,'off');
create table users(id text,active int,email_verified_at bigint);insert into users values('u',1,1);
create table shops(id text,owner_id text,status text,expired_at bigint);insert into shops values('s','u','ACTIVE',null);
create view entitled_shop_channels as select id from channels;
create table messenger_contacts(channel_id text,sender_id text,last_inbound bigint,profile_refresh_at bigint,profile_checked bigint,agent_resume_at bigint default 0,takeover_actor jsonb, primary key(channel_id,sender_id));
create table catalog_products(channel_id text,sku text,price int,name text,in_stock bool,image_url text,detail_images jsonb);
create table comments(id text);`+schema.slice(schema.indexOf('CREATE TABLE IF NOT EXISTS inbox_messages'),schema.indexOf('CREATE TABLE IF NOT EXISTS agent_training_forms')).split('  CREATE TABLE IF NOT EXISTS messenger_templates')[0].split('  CREATE TABLE IF NOT EXISTS messenger_uploads')[0]+`
create table messenger_uploads(message_id text,request_id text);
alter table inbox_messages add column order_review jsonb,add column sales_inquiry bool,add column sales_sku text,add column queued_by text,add column reply_actor jsonb;`)
registerHooks({load(url,ctx,next){
 if(url.endsWith('/ai/settings.mjs'))return {format:'module',shortCircuit:true,source:'export const activeAiConfig=async()=>({})'};
 if(url.endsWith('/ai/openrouter-client.js'))return {format:'module',shortCircuit:true,source:'export const completeJson=async()=>{if(global.testModel)return global.testModel;throw Error("unexpected model call")}'};
 if(url.endsWith('/db/store.mjs'))return {format:'module',shortCircuit:true,source:'export const {all,get,run,transaction,uid,throttle}=global.store'};return next(url,ctx)}})
const batch=await import(dir+'ai/message-batch.mjs')
const {get,all,run,transaction}=store
const src=fs.readFileSync(new URL('../apps/api/src/meta/meta.mjs',import.meta.url),'utf8')
const slice=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a))).replaceAll('export ','')
let now=1800000000000;Date.now=()=>now
const {parseInventory}=await import(dir+'catalog/inventory.mjs')
const products=[
  {"name": "Quần âu nam đen ống đứng", "sku": "QA101", "price": 329000, "in_stock": 1, "description": "Tồn theo size: 29 = 4; 30 = 8; 32 = 0. Tổng: 12 chiếc."},
  {"name": "Áo sơ mi nam trắng dài tay", "sku": "SM101", "price": 249000, "in_stock": 1, "description": "Tồn theo size: M = 0; L = 6; XL = 2. Tổng: 8 chiếc."},
  {"name": "Thắt lưng nam đen khóa bạc", "sku": "TL101", "price": 159000, "in_stock": 1, "description": "Tồn theo size: 100cm = 7; 110cm = 3. Tổng: 10 chiếc."},
  {"name": "Quần âu nam xanh navy", "sku": "QA102", "price": 359000, "in_stock": 1, "description": "Tồn theo size: 30 = 1; 32 = 5. Tổng: 6 chiếc."},
  {"name": "Quần âu nam xám chì", "sku": "QA103", "price": 349000, "in_stock": 0, "description": "Tồn theo size: 29 = 0; 30 = 0; 32 = 0. Tổng: 0 chiếc."},
  {"name": "Áo sơ mi nam xanh nhạt", "sku": "SM102", "price": 229000, "in_stock": 1, "description": "Tồn theo size: M = 9; L = 1. Tổng: 10 chiếc."},
  {"name": "Áo sơ mi nam sọc xanh", "sku": "SM103", "price": 279000, "in_stock": 0, "description": "Tồn theo size: M = 0; L = 0; XL = 0. Tổng: 0 chiếc."},
  {"name": "Thắt lưng nam nâu", "sku": "TL102", "price": 179000, "in_stock": 1, "description": "Tồn theo size: 110cm = 4. Tổng: 4 chiếc."},
  {"name": "Blazer nam xanh navy", "sku": "BL101", "price": 749000, "in_stock": 1, "description": "Tồn theo size: M = 2; L = 0. Tổng: 2 chiếc."},
  {"name": "Áo polo nam ghi sáng", "sku": "PL101", "price": 199000, "in_stock": 1, "description": "Tồn theo size: M = 3; L = 6. Tổng: 9 chiếc."},
  {"name": "Cà vạt xanh đậm", "sku": "CV101", "price": 99000, "in_stock": 1, "description": "Tồn theo size: 145cm = 10. Tổng: 10 chiếc."},
  {"name": "Tất nam đen cổ cao", "sku": "VO101", "price": 49000, "in_stock": 1, "description": "Tồn theo size: 39–43 = 16. Tổng: 16 đôi."},
  {"name": "Giày Oxford nam đen", "sku": "GN101", "price": 689000, "in_stock": 1, "description": "Tồn theo size: 40 = 4; 41 = 0; 42 = 1. Tổng: 5 đôi."},
  {"name": "Cặp công sở nâu", "sku": "TN101", "price": 459000, "in_stock": 1, "description": "Tồn theo size: Freesize = 3. Tổng: 3 chiếc."},
].map(p=>({...p,size_stock:parseInventory(p.description).counts}));
const flow=await import(dir+'orders/order-flow.mjs')
const {runSalesAgent}=await import(dir+'ai/sales-agent.mjs')
await db.exec(`
ALTER TABLE messenger_contacts ADD active_cart jsonb,ADD pending_delivery jsonb,ADD memory_revision int default 0, ADD memory_since bigint default 0; CREATE TABLE shop_orders(channel_id text,sender_id text,code text,customer text,phone text,address text,created bigint,archived_at bigint,status text);
ALTER TABLE channels ADD shipping_policy jsonb, ADD memory_days int default 15, ADD memory_staff bool default true, ADD memory_preferences bool default true,ADD memory_delivery bool default false,ADD memory_since bigint default 0;
UPDATE channels SET orders_enabled=true,order_cases='[]',order_templates='{}',message_bot_policy=message_bot_policy||'{"rules":[]}'::jsonb;
ALTER TABLE catalog_products ADD size_stock jsonb,ADD description text,ADD parcel jsonb;
ALTER TABLE inbox_messages ADD COLUMN IF NOT EXISTS bundle_quote jsonb;
CREATE TABLE order_drafts(delivery_fields jsonb,channel_id text,sender_id text,code text,sku text,quantity int,unit_price int,customer text,phone text,address text,expires bigint,items jsonb,freight jsonb,primary key(channel_id,sender_id));
CREATE TABLE verified_buyers(channel_id text,sender_id text,phone text);
CREATE TABLE order_verifications(channel_id text,code text,sender_id text,sku text,quantity int,unit_price int,customer text,phone text,address text,confirmed_at bigint,items jsonb,customer_check_required bool,freight jsonb,status text default 'pending');
`)
for(const p of products)await run("INSERT INTO catalog_products(channel_id,sku,name,price,in_stock,size_stock,detail_images) VALUES ('a',$1,$2,$3,true,$4,'[]')",p.sku,p.name,p.price,JSON.stringify(p.size_stock))
const c=await get('select * from channels')
const sent=[],calls=[]
let expectDraftBeforeSend=null,failDraftSend=null;
let interrupt=null
const deps={automationPauseNote:()=>'',MetaError:Error,...batch,...store,s:x=>String(x??''),settings:{fb:{id:'123'}},messageWindow:86400000,receivedMessengerAttachments:a=>a??[],catalogQuestion:()=>false,orderCommand:()=>null,agentCanAnswer:(t,resume)=>t>resume&&now>=resume,agentTakeoverNote:'paused',shopFeatures:async()=>({feature_flags:{messages:true}}),automationAllowed:()=>true,messengerBotDecision:()=>({action:'auto'}),withoutFaqs:x=>x,agentEnabled:()=>true,queueEnabled:true,messengerEnabled:true,queueVerificationNotices:async()=>{},recall:async()=>null,decideBotReply:()=>({}),runSalesAgent:async(c,p,t)=>{calls.push(t);if(interrupt){const cb=interrupt;interrupt=null;await cb()}return {action:'reply',reply:'OK'}},skipRepeat:r=>r,activePage:()=>true,sendReply:async(c,item)=>{sent.push(item.sender_id);return {id:'out'+sent.length}},ensure:(v,n,m)=>{if(!v)throw Error(m)},workActor:()=>({}),AppError:Error}
Object.assign(deps,flow,{shopFeatures:async()=>({order_management:true,feature_flags:{messages:true}}),
 shipmentCustomerReply:async()=>null,
 runSalesAgent:async(c,p,t,opts)=>{calls.push(t);return runSalesAgent(c,p,t,{...opts,previewDocuments:[{purpose:'general',content:'Tư vấn'}]})},
 sendReply:async(c,item)=>{if(item.sender_id===expectDraftBeforeSend){
 const draft=await get('SELECT code FROM order_drafts WHERE channel_id=$1 AND sender_id=$2',c.id,item.sender_id);
 const contact=await get('SELECT active_cart FROM messenger_contacts WHERE channel_id=$1 AND sender_id=$2',c.id,item.sender_id);
 assert.ok(draft,'must persist draft before sending');
 assert.equal(contact.active_cart.state.draftCode,draft.code,'must persist linked cart before sending');
 }if(item.sender_id===failDraftSend)throw Error('test Meta reply lost');sent.push(item.reply);return {id:'out'+sent.length}}})
const list=['1 quần âu size 30','1 áo sơ mi xanh nhạt size M','1 áo blazer size M']
await db.exec(`
ALTER TABLE messenger_contacts ADD COLUMN IF NOT EXISTS memory_note text,ADD COLUMN IF NOT EXISTS memory_note_at bigint;
CREATE TABLE IF NOT EXISTS conversation_memories(shop_id text,channel_id text,sender_id text,summary text,summarized_at bigint,expires bigint);
CREATE TABLE IF NOT EXISTS messenger_page_messages(channel_id text,recipient_id text,created bigint,remote_id text,text text,sales_sku text);
ALTER TABLE inbox_messages ADD COLUMN IF NOT EXISTS order_auto boolean, ADD COLUMN IF NOT EXISTS previous_replies jsonb DEFAULT '[]';
`)
await db.exec("create table inventory_allocations(channel_id text,code text,sku text,size text,quantity int,phase text)")
const {recall}=await import(dir+'ai/chat-memory.mjs')
deps.recall=recall;
Object.assign(deps,await import(dir+'orders/amendments.mjs'),await import(dir+'ai/checkout-turn.mjs'))
await db.exec((await import(dir+'db/migrations/026-amendments.mjs')).amendmentSchema)
// Exercise the deployed handlers without starting Nest or contacting Meta.
const handlers=slice('async function storePageMessage','async function facebookFeedComment')
  +slice('export async function queueReply','async function sendMessengerPayload')
  +slice('function manuallyAnswered','const numberOrNull');
const {receive,tick}=new Function(...Object.keys(deps),handlers+
  ';return {receive:storeMessage,tick:()=>replyTick(true)}')(...Object.values(deps))
let n=0
const push=(sender,text,mid='m'+(++n))=>transaction(()=>receive(c,{sender:{id:sender},recipient:{id:'99'},timestamp:now,message:{mid,text}}))


await run("update channels set shipping_policy=$1",JSON.stringify({mode:'flat',fee:35000,freeFrom:1000000,route:'manual',cod:true,box:{weight:500,length:30,width:20,height:10},wrap:0}));

for(const group of [['Quần âu nam đen size 30\náo sơ mi xanh nhạt size M\náo blazer xanh navy size M'],['vậy lên đơn cho tôi đi','gửi về 12 Duong A, Phuong B, Ha Noi','sdt: 0900000000'],['Nguyen Test']]){
 for(const msg of group){await push('1',msg);now+=1000}
 now+=13000;await tick();console.log(sent.at(-1));now+=100000
}

assert.equal(sent.length,3)
assert.match(sent[1],/họ tên người nhận/i)
assert.match(sent[2],/XÁC NHẬN [A-F0-9]{16}/i)
const drafts=await all('select * from order_drafts')
assert.equal(drafts[0].customer,'Nguyen Test')
assert.equal(drafts[0].freight.total,1307000)
assert.equal(drafts.length,1)
assert.deepEqual(drafts[0].items.map(l=>l.sku),['QA101','SM102','BL101'])
await push('1','lấy thêm cho mình 1 thắt lưng đen size 100cm')
now+=14000;await tick();console.log(sent.at(-1))
const proposal=sent.at(-1).match(/ĐỒNG Ý ([0-9A-F]{16})/)[1]
await push('1','ĐỒNG Ý '+proposal)
now+=14000;await tick();console.log(sent.at(-1))
const latest=await get('select * from order_drafts')
assert.notEqual(latest.code,drafts[0].code)
assert.equal(latest.items.length,4)
assert.equal(latest.freight.total,1466000)
assert.equal(latest.customer,'Nguyen Test')
await push('1','XÁC NHẬN '+latest.code)
now+=13000;await tick()
console.log(sent.at(-1))
assert.equal((await all("select * from order_verifications where status='pending'")).length,1)
assert.equal((await all("select * from order_drafts")).length,0)
const basket='Quần âu nam đen size 30\náo sơ mi xanh nhạt size M\náo blazer xanh navy size M';
async function turn(sender,...parts){
 const start=sent.length;
 for(const msg of parts){await push(sender,msg);now+=500}
 now+=13500;await tick();
 assert.equal(sent.length,start+1,JSON.stringify(parts));
 return sent.at(-1);
}
const draftFor=sender=>get("select * from order_drafts where sender_id=$1",sender);
await run('update channels set memory_days=0');
await turn('2',basket);
assert.match(await turn('2','chốt cho tôi','3 cái này','Nguyen Test | 0900000000 | 12 Duong A, Phuong B, Ha Noi'),/XÁC NHẬN/);
assert.equal((await draftFor('2')).freight.total,1307000);
assert.equal(await draftFor('3'),undefined);
await turn('3',basket);
assert.match(await turn('3','vậy lên đơn cho tôi đi'),/tên/i);
assert.match(await turn('3','Tên: Nguyễn Test'),/điện thoại/);
assert.match(await turn('3','0900000000'),/địa chỉ/);
assert.match(await turn('3','gửi về 12 Duong A, Phuong B, Ha Noi'),/XÁC NHẬN/);
assert.equal((await draftFor('3')).customer,'Nguyễn Test');
await turn('4',basket);
await turn('4','chốt cho tôi','3 cái này');
assert.deepEqual((await draftFor('4')).items.map(l=>l.sku),['QA101','SM102','BL101']);
// At customer confirmation the live catalog, not the copied text, wins.
await turn('5',basket);
await run("update catalog_products set price=330000 where sku='QA101'");
assert.match(await turn('5','lên đơn cho tôi'),/Giá vừa thay đổi/);
assert.equal(await draftFor('5'),undefined);
await turn('5','chốt cho tôi');
assert.equal((await draftFor('5')).items[0].unit_price,330000);
await run("update catalog_products set price=329000 where sku='QA101'");
await turn('6',basket);
await turn('6','shop ơi');
assert.match(await turn('6','lên đơn cho tôi'),/Họ tên/i);
await turn('7',basket);
await push('7','chốt cho tôi','dedup');
await push('7','chốt cho tôi','dedup');
now+=14000;await tick();
assert.equal((await all("select * from inbox_messages where remote_id='dedup'")).length,1);
assert.equal((await draftFor('7')).items.length,3);
await turn('8',basket);
await turn('8','chốt cho tôi','4 cái này');
assert.equal(await draftFor('8'),undefined);
await turn('9',basket);
await turn('9','chốt cho tôi');
await turn('9','Tên: Nguyen Test');
await turn('9','gửi về 12 Duong A, Phuong B, Ha Noi');
await turn('9','SĐT: 0900000000');
assert.equal((await draftFor('9')).freight.total,1307000);
await turn('10',basket);
global.testModel={action:'reply',tool:'total',stage:'quote',reply:'Shop mở cửa đến 22 giờ ạ.',route:'private'};
const mixed=await turn('10','tổng tiền và shop mở tới mấy giờ?');
assert.match(mixed,/1\.307\.000/);
assert.match(mixed,/22 giờ/);
global.testModel={action:'buy',tool:'checkout',stage:'checkout',items:[{sku:'QA101',quantity:1,size:'30'},{sku:'SM102',quantity:1,size:'M'},{sku:'BL101',quantity:1,size:'M'}]};
await turn('10','lên đơn nguyên set vừa báo nhé');
assert.equal((await draftFor('10')).items.length,3);
await turn('11',basket);
await turn('11','không chốt nguyên set');
assert.equal(await draftFor('11'),undefined);
global.testModel=null;
await turn('12',basket);
await turn('12','chốt đơn');
await turn('12','Nguyễn Văn An');
await turn('12','Địa chỉ: 12 Duong A, Phuong B, Ha Noi');
await turn('12','0900000000');
assert.equal((await draftFor('12')).customer,'Nguyễn Văn An');
await turn('13',basket);
await turn('13','chốt cho tôi','Nguyễn Văn An','0900000000','12 Duong A, Phuong B, Ha Noi');
assert.equal((await draftFor('13')).freight.total,1307000);
const copy=(await turn('14',basket)).split('\n').slice(0,3).join('\n');
await turn('14','vậy lên đơn cho tôi đi',copy,'Tên: Nguyen Test','sdt: 0900000000','gửi về 12 Duong A, Phuong B, Ha Noi');
assert.equal((await draftFor('14')).items.length,3);
assert.equal((await draftFor('14')).freight.total,1307000);
{
 const {previewCheckout}=await import(dir+'ai/preview-checkout.mjs');
 const {advise}=await import(dir+'ai/bundles.mjs');
 const snapshot=async()=>JSON.stringify(await Promise.all(['catalog_products','order_drafts','shop_orders'].map(t=>all('select * from '+t))));
 const before=await snapshot();
 const policy=(await get('select shipping_policy from channels')).shipping_policy;
 const {bundle}=await advise({text:basket,products});
 const demo=previewCheckout(null,products,policy);
 const question=await demo.handle('vậy lên đơn cho tôi đi\ngửi về 12 Duong A, Phuong B, Ha Noi\nSĐT: 0900000000',bundle);
 assert.match(question,/tên/i);
 const next=previewCheckout(demo.state(),products,policy);
 assert.match(await next.handle('Tên: Nguyễn Văn An'),/1\.307\.000/);
 const confirm='XÁC NHẬN 0000000000000001';
 const changed=previewCheckout(next.state(),products,{...policy,freeFrom:0});
 assert.match(await changed.handle(confirm),/Phí giao đã thay đổi/);
 assert.match(await next.handle(confirm),/Đã mô phỏng/);
 assert.doesNotMatch(await next.handle(confirm),/Đã mô phỏng/);
 assert.equal(await snapshot(),before);
}
// Screenshot regression through the batched worker and separate cart snapshot.
{
 const before=JSON.stringify(await Promise.all(['order_drafts','shop_orders','catalog_products'].map(t=>all('select * from '+t))));
 global.testModel={action:'reply',stage:'consult',reply:'Với ngân sách 1tr5, mình thích kiểu nào ạ?'};
 const answer=await turn('15','tôi có 1tr5, tư vấn cho tôi vài bộ quần áo công sở đi');
 global.testModel=null;
 assert.match(answer,/Phương án 1/);
 assert.doesNotMatch(answer,/chưa xác minh|9\.999\.999/);
 const contact=await get("SELECT active_cart FROM messenger_contacts WHERE channel_id='a' AND sender_id='15'");
 assert.ok(contact.active_cart?.state?.sets?.length);
 assert.ok(!contact.active_cart.state.cartAt);
 for(const lines of contact.active_cart.state.sets)assert.ok(lines.reduce((sum,l)=>sum+l.price*l.quantity,0)<=1500000);
 const after=JSON.stringify(await Promise.all(['order_drafts','shop_orders','catalog_products'].map(t=>all('select * from '+t))));
 assert.equal(after,before);
 console.log('PASS budget recommendation through batch, saved offers, no checkout or stock changes');
}
// Full regression: budget -> PA + sizes in one batch -> draft -> reordered delivery.
{
 const before=await all('select * from shop_orders');
 // Give the first offered white shirt size M for this positive test.
 await run("UPDATE catalog_products SET size_stock=size_stock||'{\"M\":4}'::jsonb WHERE sku='SM101'");
 global.testModel={action:'reply',stage:'consult',groups:['ao so mi','quan au'],reply:'Với ngân sách 1tr5, mình chọn bộ công sở nhé.'};
 const quote=await turn('16','tôi có 1tr5, tư vấn bộ công sở');
 assert.match(quote,/Phương án 1/);
 const saved=(await get("SELECT active_cart FROM messenger_contacts WHERE sender_id='16'")).active_cart;
 assert.ok(saved.state.sets[0].length>=2);
 const expected=saved.state.sets[0].map(l=>l.sku);
 // Model tries to ask for delivery rather than call checkout; backend must create draft.
 global.testModel={action:'reply',stage:'checkout',reply:'Shop đã chốt đơn, cho em xin số điện thoại nhé.'};
 expectDraftBeforeSend='16';
 await turn('16','chốt cho tôi phương án PA 1 đi','áo thì lấy size M còn quần thì lấy cỡ 30');
 expectDraftBeforeSend=null;
 let draft=await draftFor('16');
 assert.ok(draft,'draft exists before bot asks for information');
 assert.deepEqual(draft.items.map(l=>l.sku),expected);
 assert.ok(draft.items.every(l=>l.size===(l.sku.startsWith('QA')?'30':'M')));
 assert.match(await turn('16','Nguyễn Văn An | 23 Đức Diễn, Phú Diễn, Hà Nội | 0900000000'),/XÁC NHẬN/);
 draft=await draftFor('16');
 assert.equal(draft.customer,'Nguyễn Văn An');
 assert.equal(draft.phone,'0900000000');
 assert.equal(draft.address,'23 Đức Diễn, Phú Diễn, Hà Nội');
 assert.deepEqual(await all('select * from shop_orders'),before);
 global.testModel=null;
 console.log('PASS combined budget, PA + sizes, actual draft before reply, reordered delivery');
}
{
 await turn('17',basket);
 global.testModel={action:'reply',stage:'checkout',reply:'Cho em xin số điện thoại để lên đơn nhé.'};
 await turn('17','lên đơn cho tôi đi');
 assert.ok(await draftFor('17'));
 assert.match(await turn('17','0900000000'),/họ tên người nhận/);
 const final=await turn('17','23 Đức Diễn, Phú Diễn, Hà Nội');
 assert.match(final,/họ tên người nhận/);
 assert.doesNotMatch(final,/số điện thoại|địa chỉ giao hàng|muốn đặt những món nào/iu);
 assert.equal((await draftFor('17')).delivery_fields.phone,'0900000000');
 assert.equal((await draftFor('17')).delivery_fields.address,'23 Đức Diễn, Phú Diễn, Hà Nội');
 assert.match(await turn('17','nguyễn văn an'),/XÁC NHẬN/);
 global.testModel=null;
 console.log('PASS split phone/address/name, checkout survives model reply');
}
{
 await turn('18',basket);
 await turn('18','lên đơn cho tôi đi');
 await turn('18','0900000000');
 await turn('18','0900000000');
 await turn('18','0900000000');
 const count=sent.length;
 await push('18','0900000000');
 now+=13500;await tick();
 assert.equal(sent.length,count,'third identical missing-fields question is not sent');
 const last=await get("SELECT status,reply_error FROM inbox_messages WHERE sender_id='18' ORDER BY created DESC LIMIT 1");
 assert.equal(last.status,'review');
 assert.match(last.reply_error,/còn thiếu/);
 assert.ok(await draftFor('18'));
 assert.ok((await get("SELECT agent_resume_at FROM messenger_contacts WHERE sender_id='18'")).agent_resume_at>now);
 console.log('PASS bounded repeated missing-field prompts, handoff, draft retained');
}
// Demo3 production regression. Use real catalog rows and the same worker batching
// and draft transaction as the Messenger entry point; no LLM is needed for size selection.
for(const [sender,response,repeat] of [
 ['19','quần thì lấy cho tôi size 30 còn áo thì lấy tôi size L',false],
 ['20','QA101 lấy tôi size 30 còn SM101 lấy tôi size L',true]
]){
 global.testModel={action:'reply',stage:'consult',groups:['ao so mi','quan au'],reply:'Với ngân sách 1tr5, mình chọn bộ công sở nhé.'};
 await turn(sender,'tôi có 1tr5, tư vấn bộ công sở');
 global.testModel=null;
 assert.match(await turn(sender,'chốt cho tôi pa 1 nhé'),/chọn size/iu);
 const snapshot=async()=>(await get("SELECT active_cart FROM messenger_contacts WHERE sender_id=$1",sender)).active_cart;
 let active=await snapshot();
 assert.equal(active.state.checkoutPending,true);
 assert.equal(active.state.prompt_count,0);
 assert.deepEqual(active.state.sets[0].map(l=>l.sku).sort(),['QA101','SM101']);
 assert.equal(await draftFor(sender),undefined);
 if(repeat){
   assert.match(await turn(sender,'QA101 size 99 còn SM101 size 99'),/size/iu);
   active=await snapshot();
   assert.equal(active.state.prompt_count,1);
   assert.equal(await draftFor(sender),undefined);
 }
 expectDraftBeforeSend=sender;
 const answer=await turn(sender,response);
 expectDraftBeforeSend=null;
 assert.match(answer,/họ tên|điện thoại|địa chỉ/iu);
 assert.doesNotMatch(answer,/chọn size|hỏi hai lần/iu);
 const draft=await draftFor(sender);
 assert.ok(draft);
 assert.deepEqual(draft.items.map(l=>[l.sku,l.size]).sort(),[['QA101','30'],['SM101','L']]);
 assert.ok((await get("SELECT agent_resume_at FROM messenger_contacts WHERE sender_id=$1",sender)).agent_resume_at<=now);
 assert.equal((await snapshot())?.state?.draftCode,draft.code,'cart must stay linked to the committed draft');
 console.log('PASS Demo3 size clauses, draft persisted before reply, no handoff');
}
{
 const sender='21';
 global.testModel={action:'reply',stage:'consult',groups:['ao so mi','quan au'],reply:'Với ngân sách 1tr5, mình chọn bộ công sở nhé.'};
 await turn(sender,'tôi có 1tr5, tư vấn bộ công sở');
 global.testModel=null;
 await turn(sender,'chốt cho tôi PA 1 nhé');
 await turn(sender,'QA101 size 99 còn SM101 size 99');
 await turn(sender,'QA101 size 99 còn SM101 size 99');
 const count=sent.length;
 await push(sender,'QA101 size 99 còn SM101 size 99');
 now+=13500;await tick();
 assert.equal(sent.length,count,'do not send a third identical missing-size prompt');
 assert.equal(await draftFor(sender),undefined);
 const last=await get("SELECT status,reply_error FROM inbox_messages WHERE sender_id=$1 ORDER BY created DESC LIMIT 1",sender);
 assert.equal(last.status,'review');
 assert.match(last.reply_error,/Đã hỏi hai lần/);
 assert.ok((await get("SELECT agent_resume_at FROM messenger_contacts WHERE sender_id=$1",sender)).agent_resume_at>now);
 console.log('PASS Demo3 unresolved third size response still hands off without creating draft');
}
// Delivery must survive the actual size-confirmation path, including stock changes.
for(const [sender,stockChanged] of [['22',false],['23',true]]){
 global.testModel={action:'reply',stage:'consult',groups:['ao so mi','quan au'],reply:'Với ngân sách 1tr5, mình chọn bộ công sở nhé.'};
 await turn(sender,'tôi có 1tr5, tư vấn bộ công sở');
 global.testModel=null;
 await turn(sender,'chốt cho tôi PA 1 nhé');
 await turn(sender,'quần thì lấy cho tôi size 30 còn áo thì lấy tôi size L');
 const before=await draftFor(sender);
 assert.ok(before);
 assert.deepEqual(before.items.map(l=>[l.sku,l.size]).sort(),[['QA101','30'],['SM101','L']]);
 const beforeCart=(await get("SELECT active_cart FROM messenger_contacts WHERE sender_id=$1",sender)).active_cart;
 assert.equal(beforeCart?.state?.draftCode,before.code);
 if(stockChanged)await run("UPDATE catalog_products SET size_stock=jsonb_set(size_stock,'{L}','0') WHERE sku='SM101'");
 const answer=await turn(sender,'nguyễn văn an','sdt: 0900000000','địa chỉ: 23 đức diễn, phú diễn, hà nội');
 const draft=await draftFor(sender);
 assert.ok(draft,'must not delete draft during delivery');
 const cart=(await get("SELECT active_cart FROM messenger_contacts WHERE sender_id=$1",sender)).active_cart;
 assert.equal(cart.state.draftCode,draft.code);
 assert.deepEqual(draft.items.map(l=>[l.sku,l.size]).sort(),[['QA101','30'],['SM101','L']]);
 if(stockChanged){
   assert.match(answer,/hết hàng|không đủ/iu);
   assert.equal(draft.delivery_fields.name,'nguyễn văn an');
   assert.equal(draft.delivery_fields.phone,'0900000000');
   assert.equal(draft.delivery_fields.address,'23 đức diễn, phú diễn, hà nội');
   await run("UPDATE catalog_products SET size_stock=jsonb_set(size_stock,'{L}','6') WHERE sku='SM101'");
   assert.match(await turn(sender,'sdt: 0900000000'),/XÁC NHẬN/);
 }else{
   assert.match(answer,/XÁC NHẬN/);
   assert.equal(draft.customer,'nguyễn văn an');
   assert.equal(draft.phone,'0900000000');
   assert.equal(draft.address,'23 đức diễn, phú diễn, hà nội');
 }
 console.log('PASS committed cart survives batch shipping details'+(stockChanged?' and stock change':''));
}
{
 const sender='24';
 await turn(sender,basket);
 await turn(sender,'lên đơn cho tôi đi');
 const original=await draftFor(sender);
 await run('DELETE FROM order_drafts WHERE channel_id=$1 AND sender_id=$2','a',sender);
 assert.match(await turn(sender,'nguyễn văn an','sdt: 0900000000','địa chỉ: 23 đức diễn, phú diễn, hà nội'),/XÁC NHẬN/);
 const restored=await draftFor(sender);
 assert.ok(restored);
 assert.notEqual(restored.code,original.code);
 assert.deepEqual(restored.items.map(l=>[l.sku,l.size]),original.items.map(l=>[l.sku,l.size]));
 // Explicit cancel is a tombstone. Delivery arriving later must not restore it.
 await turn(sender,'HỦY NHÁP');
 assert.equal(await draftFor(sender),undefined);
 assert.equal((await get("SELECT active_cart FROM messenger_contacts WHERE sender_id=$1",sender)).active_cart.state.reset,true);
 await turn(sender,'sdt: 0900000000');
 assert.equal(await draftFor(sender),undefined);
 console.log('PASS recover only linked authorized draft; cancellation never resurrects it');
}
{
 const sender='25';
 await turn(sender,basket);
 failDraftSend=sender;
 await push(sender,'lên đơn cho tôi đi');now+=13500;await tick();
 failDraftSend=null;
 const draft=await draftFor(sender);
 assert.ok(draft);
 assert.equal((await get("SELECT active_cart FROM messenger_contacts WHERE sender_id=$1",sender)).active_cart.state.draftCode,draft.code);
 assert.match(await turn(sender,'nguyễn văn an','sdt: 0900000000','địa chỉ: 23 đức diễn, phú diễn, hà nội'),/XÁC NHẬN/);
 assert.ok(await draftFor(sender));
 console.log('PASS Meta send failure cannot roll back committed draft and cart');
}
{
 const sender='26';
 await turn(sender,basket);
 await turn(sender,'lên đơn cho tôi đi');
 const original=await draftFor(sender);
 now+=60000;
 assert.match(await turn(sender,'nguyễn văn an'),/số điện thoại/iu);
 assert.equal((await draftFor(sender)).delivery_fields.name,'nguyễn văn an');
 assert.equal((await draftFor(sender)).code,original.code);
 assert.ok((await draftFor(sender)).expires>original.expires);
 // Direct repeated requests must not reset delivery fields or replace a live draft.
 await transaction(()=>flow.orderReply('a',sender,'MUA',flow.checkoutTemplates({unifiedAgent:true},{}),[],{kind:'buy',items:original.items}));
 assert.equal((await draftFor(sender)).delivery_fields.name,'nguyễn văn an');
 assert.equal((await draftFor(sender)).code,original.code);
 await transaction(()=>flow.orderReply('a',sender,'MUA TL101',flow.checkoutTemplates({unifiedAgent:true},{}),[],{kind:'buy',items:[{sku:'TL101',size:'100cm',quantity:1}]}));
 assert.deepEqual((await draftFor(sender)).items,original.items);
 assert.match(await turn(sender,'sdt: 0900000000'),/địa chỉ/iu);
 assert.match(await turn(sender,'địa chỉ: 23 đức diễn, phú diễn, hà nội'),/XÁC NHẬN/);
 const complete=await draftFor(sender),saved=(await get("SELECT active_cart FROM messenger_contacts WHERE sender_id=$1",sender)).active_cart;
 await turn(sender,'XÁC NHẬN '+complete.code);
 assert.equal(await draftFor(sender),undefined);
 assert.equal((await get("SELECT active_cart FROM messenger_contacts WHERE sender_id=$1",sender)).active_cart.state.reset,true);
 assert.ok(await get('SELECT 1 FROM order_verifications WHERE channel_id=$1 AND sender_id=$2 AND code=$3','a',sender,complete.code));
 // Even an artificially stale mirror cannot resurrect an already-confirmed order.
 await run('UPDATE messenger_contacts SET active_cart=$2 WHERE sender_id=$1',sender,JSON.stringify(saved));
 const n=sent.length;await push(sender,'sdt: 0900000000');now+=13500;await tick();
 assert.equal(sent.length,n);
 assert.equal(await draftFor(sender),undefined);
 console.log('PASS per-field turns, TTL refresh, repeated buy idempotency and stale-confirmed cart guard');
}
const deliveryName='Nguyễn Văn An';
const deliveryPhone='0900000000';
const deliveryAddress='số nhà 23 đường đức diễn, phường phú diễn, thành phố Hà Nội';
for(const [sender,answers,outOfOrder] of [
 ['41',['thắt lưng lấy cho mình 110cm','áo polo lấy size L','áo sơ mi lấy size L'],true],
 ['42',['TL101 110cm, SM102 size L, PL101 size L'],false],
 ['43',['TL101 110cm, SM102 L, PL101 L'],false]
]){
 global.testModel={action:'reply',stage:'consult',reply:'Trong ngân sách 1tr5, shop có bộ phù hợp.'};
 await turn(sender,'tư vấn combo TL101 PL101 SM102 trong 1tr5');
 global.testModel=null;
 assert.match(await turn(sender,'chốt PA 1'),/size/i);
 expectDraftBeforeSend=sender;
 await turn(sender,...answers);
 expectDraftBeforeSend=null;
 const draft=await draftFor(sender);
 assert.deepEqual(draft.items.map(l=>[l.sku,l.size]).sort(),[['PL101','L'],['SM102','L'],['TL101','110CM']]);
 if(outOfOrder){
   assert.match(await turn(sender,[deliveryName,deliveryAddress,deliveryPhone].join(' | ')),/XÁC NHẬN/);
 }else if(sender==='42'){
   assert.match(await turn(sender,deliveryName.toLowerCase()),/số điện thoại/);
   const mid=await turn(sender,'sdt: '+deliveryPhone);
   assert.match(mid,/địa chỉ giao hàng/);
   assert.doesNotMatch(mid,/số điện thoại|họ tên/);
   assert.match(await turn(sender,deliveryAddress),/XÁC NHẬN/);
 }else{
   assert.match(await turn(sender,deliveryName.toLowerCase(),'sdt: '+deliveryPhone,'địa chỉ: '+deliveryAddress),/XÁC NHẬN/);
 }
 const saved=await draftFor(sender);
 assert.equal(saved.phone,deliveryPhone);
 assert.equal(saved.address,deliveryAddress);
 assert.equal(saved.customer.toLowerCase(),deliveryName.toLowerCase());
 assert.deepEqual(saved.items.map(l=>[l.sku,l.size]),draft.items.map(l=>[l.sku,l.size]));
 const {active_cart}=await get('SELECT active_cart FROM messenger_contacts WHERE sender_id=$1',sender);
 assert.equal(active_cart.state.draftCode,saved.code);
 assert.equal(active_cart.stage,'awaiting_confirmation');
}
{
 const sender='44';
 global.testModel={action:'reply',stage:'consult',reply:'Shop có phương án phù hợp.'};
 await turn(sender,'tư vấn combo TL101 PL101 SM102 trong 1tr5');
 global.testModel=null;
 const snapshot=async()=>(await get('SELECT active_cart,agent_resume_at FROM messenger_contacts WHERE sender_id=$1',sender));
 await turn(sender,'chốt PA 1');
 await turn(sender,'TL101 110cm');
 assert.equal((await snapshot()).active_cart.state.prompt_count,0);
 await turn(sender,'SM102 size 99');
 assert.equal((await snapshot()).active_cart.state.prompt_count,1);
 await turn(sender,'PL101 size 99');
 assert.equal((await snapshot()).active_cart.state.prompt_count,2);
 const count=sent.length;
 await push(sender,'ok');
 now+=13500;await tick();
 assert.equal(sent.length,count);
 assert.equal(await draftFor(sender),undefined);
 const contact=await snapshot();
 assert.equal(contact.agent_resume_at,now+900000);
 assert.equal(contact.active_cart.state.sets[0].find(l=>l.sku==='TL101').size,'110CM');
 const last=await get('SELECT reply_error FROM inbox_messages WHERE sender_id=$1 ORDER BY created DESC LIMIT 1',sender);
 assert.match(last.reply_error,/TL101.*110CM/);
}
console.log('PASS unit size combo and delivery permutations through Messenger worker');
for(const [sender,request] of [
 ['51','tôi đặt 1 cà vạt xanh mã CV101 145cm'],
 ['52','tôi muốn mua 1 cà vạt xanh mã CV101 145cm']
]){
 expectDraftBeforeSend=sender;
 await turn(sender,request);
 expectDraftBeforeSend=null;
 assert.deepEqual((await draftFor(sender)).items.map(l=>[l.sku,l.size,l.quantity]),[['CV101','145CM',1]]);
}
{
 const sender='53';
 assert.match(await turn(sender,'tôi đặt 1 áo polo PL101'),/size/i);
 const {active_cart}=await get('SELECT active_cart FROM messenger_contacts WHERE sender_id=$1',sender);
 assert.equal(active_cart.state.checkoutPending,true);
 assert.equal(active_cart.state.sets[0][0].sku,'PL101');
 assert.equal(await draftFor(sender),undefined);
 expectDraftBeforeSend=sender;
 await turn(sender,'lấy size L');
 expectDraftBeforeSend=null;
 assert.deepEqual((await draftFor(sender)).items.map(l=>[l.sku,l.size,l.quantity]),[['PL101','L',1]]);
}
{
 const sender='54',phone='0900000000',name='công cgin',address='số nhà 23 đường đức diễn, phường phú diễn, thành phố Hà Nội';
 await turn(sender,'sdt: '+phone,'tên người nhận: '+name);
 assert.equal(await draftFor(sender),undefined);
 expectDraftBeforeSend=sender;
 const response=await turn(sender,'tôi đặt 1 cà vạt xanh mã CV101 145cm');
 expectDraftBeforeSend=null;
 assert.match(response,/địa chỉ giao hàng/iu);
 assert.doesNotMatch(response,/họ tên|số điện thoại/iu);
 const draft=await draftFor(sender);
 assert.equal(draft.delivery_fields.phone,phone);
 assert.equal(draft.delivery_fields.name,name);
 assert.match(await turn(sender,address),/XÁC NHẬN/);
 const saved=await draftFor(sender);
 assert.equal(saved.phone,phone);
 assert.equal(saved.customer,name);
 assert.equal(saved.address,address);
 assert.deepEqual(saved.items.map(l=>[l.sku,l.size,l.quantity]),[['CV101','145CM',1]]);
 assert.equal((await get('SELECT pending_delivery FROM messenger_contacts WHERE sender_id=$1',sender)).pending_delivery,null);
}
{
 const sender='55',address='số nhà 23 đường đức diễn, phường phú diễn, thành phố Hà Nội';
 await turn(sender,'sdt: 0900000000','tên người nhận: Nguyễn Văn An');
 expectDraftBeforeSend=sender;
 assert.match(await turn(sender,'tôi đặt 1 cà vạt xanh mã CV101 145cm',address),/XÁC NHẬN/);
 expectDraftBeforeSend=null;
 const saved=await draftFor(sender);
 assert.equal(saved.phone,'0900000000');
 assert.equal(saved.customer,'Nguyễn Văn An');
 assert.equal(saved.address,address);
}
console.log('PASS single SKU, size and delivery before checkout');
await db.close();
console.log('PASS checkout, amendments, split details, disabled memory, isolation');
