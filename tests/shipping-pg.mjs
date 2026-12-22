import {PGlite} from '@electric-sql/pglite';
import {registerHooks} from 'node:module';
import assert from 'node:assert/strict';
import {schema} from '../apps/api/src/db/schema.mjs';
const db=new PGlite();
await db.exec(schema);await db.exec(schema);console.log("schema ok")
global.store={get:async(s,...p)=>(await db.query(s,p)).rows[0],all:async(s,...p)=>(await db.query(s,p)).rows,run:async(s,...p)=>({changes:(await db.query(s,p)).affectedRows})};
registerHooks({load(url,ctx,next){
 const source=url.endsWith('/db/store.mjs')?'export const {get,all,run}=global.store':url.endsWith('/tenant.mjs')?'export const activePage=()=>true':url.endsWith('/plan-features.mjs')?'export const shopFeatures=()=>({order_management:true})':url.endsWith('/auth/crypto.mjs')?'export const unseal=()=>"test"':url.endsWith('/ghn-auto.mjs')?'export const resolveGhnAddress=()=>({}),ghn=()=>({order_code:"mock"})':null;
 return source?{format:'module',shortCircuit:true,source}:next(url,ctx);
}});
const {dispatch,syncGhtk}=await import('../apps/api/src/orders/freight.mjs');
const {createShopOrder}=await import('../apps/api/src/orders/order-flow.mjs');
await db.exec(`CREATE SCHEMA mock;SET search_path TO mock;
create table channels as select 'a'::text id,'fb'::text platform,'sales'::text page_purpose,'s'::text shop_id,true orders_enabled,1 messenger;
create table shops as select 's'::text id,'u'::text owner_id,'ACTIVE'::text status,null::bigint expired_at,'p'::text subscription_plan;
create table entitled_shop_channels as select id from channels;
create table users as select 'u'::text id,1 active;
create table subscription_plans as select 'p'::text code,true order_management,null::jsonb feature_flags;
create table shop_carriers as select 'a'::text channel_id,'ghn'::text carrier,'x'::text account_ref,'sealed'::text sealed_token,'{}'::jsonb auto_config;
create table shop_orders (like public.shop_orders including defaults);
alter table shop_orders add column if not exists created_actor jsonb;`);
const q={carrier:'ghn',ref:'x',policy:{auto:true},cod:772000,fee:35000};
assert.ok(await createShopOrder('a','test',{freight:q,code:'abc',quantity:1,customer:'test',phone:'0900000000',address:'12 road, Ward, City'},{sku:'a',name:'test',price:737000},Date.now(),true))
await dispatch();assert.equal((await global.store.get("select freight_state from shop_orders")).freight_state,"sent");await dispatch();await syncGhtk();
const o=await global.store.get("select freight-'policy'-'ref' as freight,freight_state,tracking from shop_orders");
assert.equal(o.tracking,'mock');assert.equal(o.freight_state,'sent');console.log(o);
await global.store.run("INSERT INTO shop_carriers VALUES ('a','ghtk','ghtk-shop','sealed',NULL)");
const ghtk={...q,carrier:'ghtk',ref:'ghtk-shop',policy:{
 auto:true,origin:{address_id:'123',address:'Ngõ 182, Phường Phú Diễn, Hà Nội'}
},box:{weight:500},subtotal:737000};
assert.ok(await createShopOrder('a','test-ghtk',{
 freight:ghtk,code:'ghtk-test',quantity:1,customer:'test',phone:'0900000000',
 address:'thôn Bắc, Xã Lai Khê, Thành phố Hải Phòng'
},{sku:'a',name:'test',price:737000},Date.now(),true));
const originalFetch=globalThis.fetch;
let calls=0;
try{
 globalThis.fetch=async()=>{calls++;return Response.json({success:false,fee:{delivery:false}});};
 await dispatch();
 await dispatch();
 const rejected=await global.store.get("SELECT freight_state,tracking,shipment FROM shop_orders WHERE code='ghtk-test'");
 assert.equal(rejected.freight_state,'check');
 assert.equal(rejected.tracking,'');
 assert.match(rejected.shipment.bookingHint,/bổ sung quận\/huyện/);
 assert.equal(calls,1);
}finally{
 globalThis.fetch=originalFetch;
 await db.close();
}
