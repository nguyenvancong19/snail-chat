import {registerHooks} from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';
import {photoPlan} from '../apps/api/dist/ai/product-photos.mjs';
const codes=['QA101','SM102','BL101'];
const rows=global.catalog=codes.map((sku,i)=>({sku,name:['Quần âu nam đen','Áo sơ mi xanh','Blazer xanh navy'][i],image_url:'https://example.com/'+sku+'.jpg',detail_images:[],detail_count:0,price:100000,in_stock:true}));
registerHooks({load(url,ctx,next){
 const source=url.endsWith('/db/store.mjs')?'export const all=async()=>global.catalog,get=null,run=null,transaction=null,uid=null,throttle=async()=>{}':
 url.endsWith('/ai/settings.mjs')?'export const activeAiConfig=async()=>({})':
 url.endsWith('/ai/openrouter-client.js')?'export const completeJson=async()=>({action:"reply",reply:"normal"})':null;
 return source?{format:'module',shortCircuit:true,source}:next(url,ctx);
}});
const {runSalesAgent}=await import('../apps/api/dist/ai/sales-agent.mjs');
const bundle={sets:[codes.map(sku=>({sku,quantity:1,price:100000}))]};
const ask=(text,options={})=>runSalesAgent({id:'test',page_purpose:'sales'},{unifiedAgent:true,rules:[]},text,{previewDocuments:[{purpose:'general',content:'Tư vấn'}],bundle,...options});
test('Combo, order, explicit SKU, ambiguity',async()=>{
 const res=await ask('shop cho em xin ảnh từng sản phẩm nhé');
 assert.deepEqual(res.photoSkus,codes);
 assert.deepEqual(res.bundle,bundle);
 assert.deepEqual((await ask('xin ảnh BL101')).photoSkus,['BL101']);
 assert.deepEqual((await ask('xin hình blazer')).photoSkus,['BL101']);
 const two={bundle:{sets:[bundle.sets[0],bundle.sets[0].slice(1)]}};
 assert.equal((await ask('cho xem ảnh từng sản phẩm',two)).action,'reply');
 assert.deepEqual((await ask('xin ảnh phương án 2',two)).photoSkus,codes.slice(1));
 assert.equal((await ask('xin ảnh XX999')).action,'reply');
 assert.notEqual((await ask('anh muốn hỏi hình thức thanh toán')).action,'photos');
 assert.notEqual((await ask('shop ơi')).action,'photos');
});
test('Fallback, detail gallery, absent SKU, Page isolation',()=>{
 assert.equal(photoPlan(codes,rows.slice(1)),null);
 assert.equal(photoPlan(['QA101'],rows).entries[0].url,rows[0].image_url);
 const detail_images=rows.map(r=>r.image_url);
 assert.equal(photoPlan(['QA101'],[{...rows[0],detail_images}]).entries.length,3);
 assert.equal(photoPlan(['QA101'],[{...rows[0],image_url:'http://invalid'}]),null);
});
