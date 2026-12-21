import {test} from 'node:test';
import assert from 'node:assert/strict';
import {advise} from '../apps/api/src/ai/bundles.mjs';
const products=[['QA101','Quần âu nam đen ống đứng',329,'30'],['SM102','Áo sơ mi nam xanh nhạt',229,'M'],['BL101','Blazer nam xanh navy',749,'M'],['PL101','Áo polo nam ghi sáng',199,'M'],['BL102','Blazer nâu',829,'M']].map(([sku,name,n,size])=>({sku,name,price:n*1000,in_stock:true,size_stock:{[size]:2}}));
const previous={sets:[products.slice(0,4).map(({sku,price})=>({sku,quantity:1,price}))],extra:{sku:'PL101',price:199000}};
const text='1 quần âu nam đen ống đứng size 30\n1 áo sơ mi xanh nhạt size m\n1 áo blazer size m';
const ask=(t,opts={})=>advise({text:t,products,previous,...opts});
test('Explicit lines replace all past suggestions in order',async()=>{
 for(const t of ['không, tôi muốn chốt 3 sản phẩm kia thôi\n1 quần âu size 30\n1 áo sơ mi xanh nhạt size M\nvới 1 áo blazer size M\ntôi chốt 3 cái này',text,'chốt cho tôi bộ này\n'+text,'em chốt '+text,text.replaceAll('\n',', ')]){
 const out=await ask(t);
 assert.equal(out.action,'buy');assert.equal(out.listedCart,true);
 assert.deepEqual(out.items.map(i=>[i.sku,i.quantity,i.size]),[['QA101',1,'30'],['SM102',1,'M'],['BL101',1,'M']]);
 assert.equal(out.items.reduce((n,i)=>n+i.quotedPrice*i.quantity,0),1307000);
 }
});
test('Clarify only, no alternative SKU when unavailable, ambiguous or price changed',async()=>{
 for(const r of [await ask(text,{previous:null}),await ask(text.replace('size 30','size 31')),await ask(text.replace('1 áo','3 áo')),await ask(text,{products:products.map(p=>p.sku==='QA101'?{...p,price:330000}:p)})]){
 assert.equal(r.action,'reply');assert.doesNotMatch(r.reply,/PL101|mua thêm/);
 }
});
test('No implied order for questions or refusal',async()=>{
 for(const t of [text+'?',text+'\nkhông lấy nữa','tư vấn giúp em '+text])assert.notEqual((await ask(t))?.action,'buy');
});
test('No fallback to previous four-item offer on conflicting or incomplete checkout',async()=>{
 for(const t of ['tôi chốt 3 cái này','tôi chốt 4 sản phẩm\n'+text,'chốt 3 sản phẩm\n1 quần âu size 30','không chốt\n'+text,text+'\nhủy đơn','tôi chốt 3 cái này\n'+text+'\n1 áo polo size M']){
  const out=await ask(t);
  assert.equal(out.action,'reply',t);
  assert.doesNotMatch(out.reply,/PL101|Phương án|gợi ý|1\.506\.000/);
  assert.equal(out.bundle,undefined);
 }
});
