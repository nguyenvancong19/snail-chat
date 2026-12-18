import test from 'node:test';
import assert from 'node:assert/strict';
import {advise} from '../apps/api/src/ai/bundles.mjs';
const products=[
 ['QA101','Quần âu nam đen ống đứng','30',329000],
 ['SM102','Áo sơ mi nam xanh nhạt','M',229000],
 ['BL101','Blazer nam xanh navy','M',749000]
].map(([sku,name,size,price])=>({sku,name,price,in_stock:true,size_stock:{[size]:1}}));
const quote=await advise({products,text:'Quần âu nam đen size 30\náo sơ mi xanh nhạt size M\náo blazer xanh navy size M'});
const ask=(text,previous=quote.bundle)=>advise({text,previous,products});
test('same checkout for a single message or a split batch',async()=>{
 assert.match(quote.reply,/1\.307\.000/);
 for(const text of ['chốt cho tôi\n3 cái này','chốt cho tôi 3 cái này','chốt\ncho tôi\n3 sản phẩm này','chốt cho tôi']){
  const r=await ask(text);
  assert.equal(r.action,'buy');
  assert.equal(r.bundleOrder,true);
  assert.deepEqual(r.items.map(l=>l.sku),products.map(p=>p.sku));
 }
});
test('count alone, mismatches, cancellations and questions never authorize checkout',async()=>{
 for(const text of ['3 cái này','chốt cho tôi\n4 cái này','chốt cho tôi\n3 cái này?','chốt cho tôi\n3 cái này\nthôi không lấy','chốt cho tôi\nbỏ blazer']){
  const r=await ask(text);
  assert.notEqual(r?.action,'buy');
  assert.doesNotMatch(r?.reply||'',/chưa tìm thấy mẫu ở dòng 1/);
 }
 assert.notEqual((await ask('chốt cho tôi\n3 cái này',null))?.action,'buy');
});
