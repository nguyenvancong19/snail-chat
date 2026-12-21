// Run in the API container from its working directory via node --input-type=module.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
const embedded=process.env.STOCK_EMBEDDED==='yes';
const schema='stocktest_'+randomUUID().replaceAll('-','');
const root=embedded?'../apps/api/src/':'./dist/';
const {stockSchema}=await import(root+'db/migrations/025-size-stock.mjs');
let db,a,b,close,run;
if(embedded){
 const {PGlite}=await import('@electric-sql/pglite');
 const {registerHooks}=await import('node:module');
 db=new PGlite();
 const {AsyncLocalStorage}=await import('node:async_hooks');
 const ctx=new AsyncLocalStorage();
 const query=(sql,args)=>ctx.getStore().query(sql,args);
 global.store={get:async(s,...p)=>(await query(s,p)).rows[0],all:async(s,...p)=>(await query(s,p)).rows,run:async(s,...p)=>({changes:(await query(s,p)).affectedRows})};
 registerHooks({load(url,context,next){return url.endsWith('/db/store.mjs')?{format:'module',shortCircuit:true,source:'export const {get,all,run}=global.store'}:next(url,context)}});
 run=f=>db.transaction(t=>ctx.run(t,f));
 close=()=>db.close();
}else{
 const store=await import(root+'db/store.mjs');
 db=store.db;run=store.transaction;close=()=>db.end();
 db.on('connect',client=>client.query('SET search_path TO '+schema));
}
const {orderReply,checkoutTemplates}=await import(root+'orders/order-flow.mjs');
const tpl=checkoutTemplates({unifiedAgent:true},{});
const setup=`CREATE TABLE channels(id text primary key,memory_days int,memory_delivery bool,memory_since bigint);
INSERT INTO channels VALUES('test',0,false,0);
CREATE TABLE catalog_products(channel_id text,sku text,in_stock bool,name text,price int);
CREATE TABLE shop_orders(channel_id text,code text,sender_id text,sku text,quantity int,status text,items jsonb,customer text,phone text,address text,created bigint,archived_at bigint);
CREATE TABLE order_verifications(channel_id text,code text,sender_id text,sku text,quantity int,status text default 'pending',items jsonb,customer text,phone text,address text,confirmed_at bigint,unit_price int,customer_check_required bool,primary key(channel_id,code));
CREATE TABLE order_drafts(delivery_fields jsonb,channel_id text,sender_id text,code text,sku text,quantity int,unit_price int,customer text,phone text,address text,expires bigint,items jsonb,primary key(channel_id,sender_id));
CREATE TABLE verified_buyers(channel_id text,sender_id text,phone text);
CREATE TABLE messenger_contacts(channel_id text,sender_id text,memory_since bigint);
`+stockSchema+`
ALTER TABLE channels ADD shipping_policy jsonb; ALTER TABLE catalog_products ADD parcel jsonb; ALTER TABLE shop_orders ADD freight jsonb; ALTER TABLE order_drafts ADD freight jsonb; ALTER TABLE order_verifications ADD freight jsonb;
INSERT INTO inventory_balances VALUES ('test','GN101','{"40":4,"42":1}',1);
INSERT INTO catalog_products VALUES ('test','GN101',true,'Giày',689000);`;
const order=(sender,text)=>orderReply('test',sender,text,tpl);
const one=async sql=>(await db.query(sql)).rows[0];
let created=false;
try{
 if(!embedded){await db.query('CREATE SCHEMA '+schema);created=true;await db.query(setup)}else await db.exec(setup);
 const shipping=process.env.TEST_SHIPPING==='yes';
 if(shipping)await db.query("UPDATE channels SET shipping_policy=$1",[JSON.stringify({mode:'flat',fee:35000,route:'manual',auto:false,freeFrom:0,cod:true,box:{weight:500,length:30,width:20,height:10},wrap:0})]);
 for(const sender of ['alice','bob']){
  await run(()=>order(sender,'MUA GN101 size 42 x1'));
  const recap=await run(()=>order(sender,'Test User | 0900000000 | 12 Duong A, Phuong B, Ha Noi'));
  if(shipping)assert.match(recap,/724\.000đ/);
  const code=recap.match(/[0-9A-F]{16}/)[0];
  if(sender==='alice')a=code;else b=code;
 }
 assert.match(await run(()=>order('bob','XÁC NHẬN '+a)),/chưa đúng/);
 const confirm=(sender,code)=>run(()=>order(sender,'XÁC NHẬN '+code));
 // Hold both native sessions at the inventory row until both have attempted confirmation.
 let first,second;
 if(embedded)[first,second]=await Promise.all([confirm('alice',a),confirm('bob',b)]);
 else {
  const gate=await db.connect();
  let contenders,waiting=0;
  try{
   await gate.query('BEGIN');
   await gate.query("SELECT sku FROM catalog_products WHERE sku='GN101' FOR UPDATE");
   contenders=Promise.all([confirm('alice',a),confirm('bob',b)]);
   contenders.catch(()=>{});
   for(let i=0;i<100&&waiting<2;i++){
    const result=await one("SELECT count(*) n FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%sku=ANY%' AND query LIKE '%FOR UPDATE%' AND pid<>pg_backend_pid()");
    waiting=Number(result.n);
    if(waiting<2)await new Promise(resolve=>setTimeout(resolve,30));
   }
  }finally{await gate.query('ROLLBACK');gate.release()}
  [first,second]=await contenders;
  assert.ok(waiting>=2,'Both sessions must contend for the same row');
 }
 const win=await one('SELECT count(*) OVER() AS n,sender_id,code FROM order_verifications');
 assert.equal(Number(win.n),1);
 if(shipping)assert.equal((await one('SELECT freight FROM order_verifications')).freight.cod,724000);
 const alice=win.sender_id==='alice';
 assert.equal(win.code,alice?a:b);
 assert.match(alice?first:second,/đã nhận xác nhận/);
 assert.match(alice?second:first,/42 vừa hết hàng/);
 const losingDraft=(await db.query('SELECT * FROM order_drafts WHERE sender_id=$1',[alice?'bob':'alice'])).rows[0];
 assert.ok(losingDraft,'stock contention must not delete the losing draft');
 assert.equal(losingDraft.items[0].size,'42');
 assert.equal(losingDraft.delivery_fields.phone,'0900000000');
 assert.equal(losingDraft.customer,null,'stale confirmation invalidated until stock is revalidated');
 await confirm(win.sender_id,win.code);
 assert.deepEqual((await one('SELECT size_stock FROM catalog_products')).size_stock,{'40':4,'42':0});
 await db.query("UPDATE order_verifications SET status='rejected'");
 assert.deepEqual((await one('SELECT size_stock FROM catalog_products')).size_stock,{'40':4,'42':1});
 await db.query("UPDATE order_verifications SET status='rejected'");
 assert.deepEqual((await one('SELECT size_stock FROM catalog_products')).size_stock,{'40':4,'42':1});
 console.log('PASS',embedded?'PGlite serialized':'PostgreSQL pool',win.sender_id,'held GN101 size 42; other buyer declined; retry and release OK');
}finally{
 if(created)await db.query('DROP SCHEMA '+schema+' CASCADE');
 await close();
}
