import {registerHooks} from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';
registerHooks({load(url,ctx,next){
 const source=url.endsWith('/db/store.mjs')?'export const all=async()=>global.products,get=null,run=null,transaction=null,uid=null,throttle=async()=>{}':
 url.endsWith('/ai/settings.mjs')?'export const activeAiConfig=async()=>({})':
 url.endsWith('/ai/openrouter-client.js')?'export const completeJson=async()=>{global.calls++;return {action:"reply",reply:global.draft}}':null;
 return source?{format:'module',shortCircuit:true,source}:next(url,ctx);
}});
const {runSalesAgent}=await import('../apps/api/dist/ai/sales-agent.mjs');

const products=[['QA101','Quần âu nam đen ống đứng',329,'30'],['SM102','Áo sơ mi nam xanh nhạt',229,'M'],['BL101','Blazer nam xanh navy',749,'M'],['PL101','Áo polo nam ghi sáng',199,'M'],['BL102','Blazer nâu',829,'M']].map(([sku,name,n,size])=>({sku,name,price:n*1000,in_stock:true,size_stock:{[size]:2}}));
const previous={sets:[products.slice(0,4).map(({sku,price})=>({sku,quantity:1,price}))],extra:{sku:'PL101',price:199000}};
global.products=products;
global.calls=0;
const list=['1 quần âu size 30','1 áo sơ mi xanh nhạt size M','1 áo blazer size M','3 sản phẩm này','tổng tiền cho tôi'];
const follow='3 cái này giá bao tiền';
const ask=(batchMessages,history=[],bundle=previous)=>runSalesAgent({id:'demo',page_purpose:'sales',shipping_policy:{mode:'flat',fee:35000,freeFrom:1000000}},{unifiedAgent:true,rules:[]},batchMessages.join('\n'),{batchMessages,history,bundle,previewDocuments:[{purpose:'general',content:'Bán hàng'}]});
test('Quote without checkout and repeat on explicit request',async()=>{
 const first=await ask(list);
 for(const r of [first,await ask([follow],list.map(text=>({text,created:Date.now()}))),await ask([follow],[],first.bundle)]){
  assert.equal(r.action,'reply');assert.match(r.reply,/Phí giao 0đ · Tổng 1\.307\.000đ/);
  assert.doesNotMatch(r.reply,/PL101|Phương án|PA 1|chốt/);
  assert.deepEqual(r.bundle.sets[0].map(x=>x.sku),['QA101','SM102','BL101']);
 }
 assert.equal(global.calls,0);
});
test('No guessing three out of four. Check current prices and stock',async()=>{
 assert.doesNotMatch((await ask([follow])).reply,/PL101|\d\.\d{3}/);
 assert.doesNotMatch((await ask(list.slice(1))).reply,/1\.307\.000/);
 const first=await ask(list);
 products[0].price+=1000;
 assert.match((await ask([follow],[],first.bundle)).reply,/1\.308\.000/);
 products[0].size_stock['30']=0;
 assert.match((await ask([follow],[],first.bundle)).reply,/không đủ hàng/);
});
