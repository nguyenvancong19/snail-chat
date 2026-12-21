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
 const shipping=true;
 if(shipping)await db.query("UPDATE channels SET shipping_policy=$1",[JSON.stringify({mode:'flat',fee:35000,route:'manual',auto:false,freeFrom:1000000,cod:true,box:{weight:500,length:30,width:20,height:10},wrap:0})]);
const products=[['QA101','Quần âu nam đen ống đứng',329,'30'],['SM102','Áo sơ mi nam xanh nhạt',229,'M'],['BL101','Blazer nam xanh navy',749,'M'],['PL101','Áo polo nam ghi sáng',199,'M'],['BL102','Blazer nâu',829,'M']].map(([sku,name,n,size])=>({sku,name,price:n*1000,in_stock:true,size_stock:{[size]:2}}));
const previous={sets:[products.slice(0,4).map(({sku,price})=>({sku,quantity:1,price}))],extra:{sku:'PL101',price:199000}};
const text='không, tôi muốn chốt 3 sản phẩm kia thôi\n1 quần âu size 30\n1 áo sơ mi xanh nhạt size M\nvới 1 áo blazer size M\ntôi chốt 3 cái này';

 const {advise}=await import(root+'ai/bundles.mjs');
 for(const p of products){
 await db.query("INSERT INTO inventory_balances VALUES ('test',$1,$2,1)",[p.sku,JSON.stringify(p.size_stock)]);
 await db.query("INSERT INTO catalog_products(channel_id,sku,in_stock,name,price) VALUES ('test',$1,true,$2,$3)",[p.sku,p.name,p.price]);
 }
 const cmd=await advise({products,text,previous});
 const r=await run(()=>orderReply('test','buyer',text,tpl,[],{...cmd,kind:'buy',natural:true}));
 console.log(r);
 const draft=await one('SELECT * FROM order_drafts');
 assert.equal(draft.items.length,3);
 const recap=await run(()=>order('buyer','Nguyen Test | 0900000000 | 12 Duong A, Phuong B, Ha Noi'));
 console.log(recap);assert.match(recap,/1\.307\.000/);assert.doesNotMatch(recap,/PL101/);
 assert.equal((await one('SELECT count(*) AS n FROM shop_orders')).n,0);
 assert.equal((await one('SELECT count(*) AS n FROM order_verifications')).n,0);
 const final=await one('SELECT * FROM order_drafts');
 assert.equal(final.freight.total,1307000);
 await run(()=>order('buyer','XÁC NHẬN '+final.code));
 const pending=await one('SELECT * FROM order_verifications');
 assert.equal(pending.freight.cod,1307000);
 assert.deepEqual(pending.items.map(i=>[i.sku,i.size]),[['QA101','30'],['SM102','M'],['BL101','M']]);
 assert.equal((await one("SELECT size_stock FROM catalog_products WHERE sku='PL101'")).size_stock.M,2);
 console.log('PASS');
}finally{if(created)await db.query('DROP SCHEMA '+schema+' CASCADE');await close()}
