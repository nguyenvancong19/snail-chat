import test from 'node:test';
import assert from 'node:assert/strict';
import {advise} from '../apps/api/src/ai/bundles.mjs';
import {parseInventory} from '../apps/api/src/catalog/inventory.mjs';
const products = [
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
const list='1 quần âu size 30\n1 áo sơ mi xanh nhạt size M\n1 áo blazer size M';
const question='3 cái này giá bao tiền';
const ask=(text,previous,extra={})=>advise({products,text,previous,...extra});
test('Demo3: recover a repeated price request and resolve exactly three items',async()=>{
 const history=(list+'\n3 sản phẩm này\ntổng tiền cho tôi').split('\n').map(text=>({text,created:Date.now()}));
 const first=await ask(question,null,{history});
 const again=await ask(list,first.bundle);
 assert.equal(first.reply,again.reply);
 assert.match(first.reply,/1\.307\.000/);
 assert.match(first.reply,/1\.337\.000/);
 assert.doesNotMatch(first.reply,/PL101|QA103/);
 for(const [label,sku] of [['đen','QA101'],['QA102','QA102'],['xanh navy','QA102']]){
  const chosen=await ask(label,again.bundle);
  const repeat=await ask(question,chosen.bundle);
  assert.deepEqual(repeat.bundle.sets[0].map(x=>x.sku),[sku,'SM102','BL101']);
  const buy=await ask('chốt bộ này',repeat.bundle);
  assert.equal(buy.action,'buy');
  assert.equal(buy.items.length,3);
 }
});
test('recheck stock and price before quoting a choice',async()=>{
 const {bundle}=await ask(list);
 const changed=products.map(p=>p.sku==='QA101'?{...p,price:330000}:p);
 assert.match((await ask('đen',bundle,{products:changed})).reply,/1\.308\.000/);
 const sold=products.map(p=>p.sku==='QA101'?{...p,size_stock:{30:0}}:p);
 assert.match((await ask('đen',bundle,{products:sold})).reply,/không còn đủ/);
 assert.equal((await ask('4 cái này giá bao tiền',bundle)).cartNotice,true);
});
test('old prompt: recover a recent list only, without creating an order',async()=>{
 const prompt={role:'agent',reply:'Bạn cho shop xin mã sản phẩm ở dòng 1 để lấy đúng mẫu nhé.',created:Date.now()};
 const turns=list.split('\n').map(text=>({text,created:Date.now()}));
 for(const history of [[prompt,...turns],[...turns,prompt]]){
  const r=await ask('đen',null,{history});
  assert.equal(r.action,'reply');
  assert.match(r.reply,/1\.307\.000/);
  assert.match((await ask('tổng 3 món này bao nhiêu vậy',null,{history})).reply,/1\.337\.000/);
 }
});
const rows='Quần âu nam đen size 30\náo sơ mi xanh nhạt size M\náo blazer xanh navy size M\n3 sản phẩm này';
test('Demo3 14:38 selection, quote, affirmation, checkout',async()=>{
 const r=await ask(rows);
 assert.match(r.reply,/1\.307\.000/);
 assert.doesNotMatch(r.reply,/PL101|Phương án/);
 const q=await ask('tổng là bao nhiêu',r.bundle);
 const ack=await ask('đúng vậy',q.bundle);
 assert.equal(ack.action,'reply');
 for(const [prompt,b] of [['đúng vậy\ntôi lấy 3 cái này',r.bundle],['tôi lấy 3 cái này',ack.bundle],['chốt bộ này',q.bundle]]){
  const buy=await ask(prompt,b);
  assert.equal(buy.action,'buy');
  assert.equal(buy.bundleOrder,true);
  assert.deepEqual(buy.items.map(i=>[i.sku,i.size,i.quantity]),[['QA101','30',1],['SM102','M',1],['BL101','M',1]]);
 }
});
test('Do not buy ambiguous, expired, changed or declined items',async()=>{
 const {bundle}=await ask(rows);
 const confirm='tôi lấy 3 cái này';
 for(const t of ['tôi lấy 4 cái này','tôi lấy 3 cái này?','không lấy 3 cái này','đúng vậy\ntôi lấy 3 cái này\nbỏ blazer','đúng vậy']){
  assert.notEqual((await ask(t,bundle))?.action,'buy');
 }
 for(const state of [{sets:bundle.sets},{...bundle,cartAt:Date.now()-1800001}])
  assert.notEqual((await ask(confirm,state))?.action,'buy');
 for(const change of [{price:335000},{size_stock:{30:0}},{in_stock:false}]){
  const r=await ask(confirm,bundle,{products:products.map(p=>p.sku==='QA101'?{...p,...change}:p)});
  assert.equal(r.action,'reply');
 }
});
test('split list restores quote only and does not combine staff conversations',async()=>{
 const history=rows.split('\n').slice(0,3).map(text=>({text,role:'customer',created:Date.now()}));
 const q=await ask('3 sản phẩm này',null,{history});
 assert.match(q.reply,/1\.307\.000/);
 const buy=await ask('tôi lấy ba cái này',q.bundle);
 assert.equal(buy.action,'buy');
 const interrupted=await ask('tôi lấy 3 cái này',null,{history:[...history,{role:'staff',reply:q.reply,created:Date.now()}]});
 assert.ok(!interrupted.bundle);
 assert.equal(interrupted.action,'reply');
});
test('existing conversation without a snapshot can only recover a quote',async()=>{
 const history=rows.split('\n').map(text=>({text,role:'customer',created:Date.now()}));
 history.push({role:'agent',reply:'Mình xác nhận lại nhé?',created:Date.now()});
 const quote=await ask('đúng vậy\ntôi lấy 3 cái này',null,{history});
 assert.equal(quote.action,'reply');
 assert.match(quote.reply,/1\.307\.000/);
 assert.equal(quote.bundle.sets[0].length,3);
});
