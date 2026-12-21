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
const pasted=quote.reply.split('\n').slice(0,3).join('\n');
test('read back generated prices without treating a paste as authorization',async()=>{
 const result=await ask(pasted);
 assert.equal(result.cartTotal,true);
 assert.deepEqual(result.bundle.sets[0].map(l=>l.size),['30','M','M']);
 const order=await ask('tôi muốn mua '+pasted);
 assert.equal(order.action,'buy');
 assert.equal(order.items.length,3);
 assert.notEqual((await ask('mua '+pasted.replace('329.000','1.000')))?.action,'buy');
});
test('bare numeric values do not start budget consultation',async()=>{
 assert.equal(await ask('123456',null),null);
});
test('ordinary checkout phrases use the same selected cart',async()=>{
 for(const t of ['vậy lên đơn cho tôi đi','lên đơn cho mình nhé','chốt đơn giúp em']){
   assert.equal((await ask(t))?.items?.length,3);
 }
 for(const t of ['đừng lên đơn','chưa chốt','chốt được không?','lên đơn cho tôi 4 món này']){
   assert.notEqual((await ask(t))?.action,'buy');
 }
});
import {activeCart,cartSnapshot,requestedToolOrder,modelPurchase,cartPrompt} from '../apps/api/src/ai/sales-tools.mjs';
test('checkout tool requires evidence and the exact selection',()=>{
 const call={action:'buy',tool:'checkout',stage:'checkout',items:quote.bundle.sets[0]};
 const use=(t,c=call)=>requestedToolOrder(t,c,quote.bundle,products);
 assert.equal(use('lên đơn nguyên set vừa báo nhé').action,'buy');
 for(const t of ['chưa chốt nguyên set','lấy hết được không?', 'mua hết trừ blazer', 'lấy hết 4 món','thêm sơ mi rồi lấy hết'])assert.equal(use(t),null);
 assert.equal(use('lấy hết',{...call,items:call.items.slice(1)}),null);
 assert.equal(modelPurchase('gửi về 1 đường A',[{quantity:1}]),false);
});
test('expired and ambiguous carts cannot be ordered',async()=>{
 const c=cartSnapshot(quote.bundle);
 assert.equal(activeCart(c,c.expires),undefined);
 assert.notEqual((await ask('chốt cho tôi',{...quote.bundle,pendingChoice:{at:Date.now(),index:0}}))?.action,'buy');
 assert.notEqual((await ask('chốt cho tôi',{...quote.bundle,cartAt:Date.now()-1801000}))?.action,'buy');
});
test('accept name-only pasted rows using selected sizes, do not add upsells',async()=>{
 const r=await ask(pasted.split('\n').map(t=>t.split(' (')[0]).join('\n'));
 assert.deepEqual(r.bundle.sets[0].map(l=>l.size),['30','M','M']);
 assert.equal((await ask(quote.reply)).cartTotal,true);
 assert.notEqual((await ask('mua '+pasted+'\nkhông lấy blazer'))?.action,'buy');
});
test('one retry on ambiguous choice and selection by number',async()=>{
 const state={sets:quote.bundle.sets[0].slice(0,2).map(item=>[item]),pendingChoice:{index:0,at:Date.now()}};
 const first=await ask('lấy cái màu tối hơn',state);
 assert.ok(first.bundle.pendingChoice.reasked);
 assert.equal((await ask('lấy cái màu tối hơn',first.bundle)).action,'handoff');
 assert.equal((await ask('2',first.bundle)).bundle.sets[0][0].sku,state.sets[1][0].sku);
});
test('PA aliases plus combined sizes do not depend on model metadata',async()=>{
 const offer={sets:[[...quote.bundle.sets[0].slice(0,2).map(l=>({...l,size:null}))],
   [quote.bundle.sets[0][2]]],cap:{max:1500000,min:0}};
 for(const pa of ['PA 1','pa1','phương án 1','phương án số 1','phương án PA 1']){
  const r=await ask('chốt cho tôi '+pa+' đi\náo thì lấy size M còn quần thì lấy cỡ 30',offer);
  assert.equal(r.action,'buy',pa);
  assert.deepEqual(r.items.map(l=>l.size),['30','M']);
 }
 const variants=products.map(p=>p.sku==='QA101'?{...p,size_stock:{30:1,32:1}}:p);
 const partial=await advise({text:'chốt PA 1\náo size M',previous:offer,products:variants});
 assert.equal(partial.action,'reply');
 assert.equal(partial.bundle.selected,1);
 assert.equal(partial.bundle.sets[0][1].size,'M');
 const final=await advise({text:'quần cỡ 30',previous:partial.bundle,products:variants});
 assert.equal(final.action,'buy');
 assert.deepEqual(final.items.map(l=>l.size),['30','M']);
});
test('choosing plan and specifying sizes without checkout creates a selection only',async()=>{
 const offer={sets:[quote.bundle.sets[0].slice(0,2),[quote.bundle.sets[0][2]]]};
 const result=await ask('chọn PA 1, áo thì lấy size M còn quần thì lấy cỡ 30',offer);
 assert.equal(result.action,'reply');
 assert.equal(result.bundle.selected,1);
 assert.ok(result.bundle.cartAt);
});

const sizeProducts=[
 {sku:'QA101',name:'Quần âu nam đen ống đứng',price:329000,in_stock:true,size_stock:{29:4,30:8,32:0}},
 {sku:'SM101',name:'Áo sơ mi nam trắng dài tay',price:249000,in_stock:true,size_stock:{L:6,M:0,XL:2}}
];
const sizeOffer={sets:[sizeProducts.map(({sku,name,price})=>({sku,name,quantity:1,price}))],cap:{max:1500000,min:0}};
const sizeAsk=(text,previous)=>advise({text,previous,products:sizeProducts});

test('Demo3: independent SKU/type + size clauses with filler words',async()=>{
 const pending=await sizeAsk('chốt cho tôi PA 1 nhé',sizeOffer);
 assert.equal(pending.action,'reply');
 assert.ok(pending.bundle.checkoutPending);
 for(const text of [
  'quần thì lấy cho tôi size 30 còn áo thì lấy tôi size L',
  'QA101 lấy tôi size 30 còn SM101 lấy tôi size L',
  'QA101 thì lấy cho em cỡ 30, SM101 lấy mình sz L',
  'áo thì lấy cho tôi size L; quần thì lấy cho tôi size 30',
  'QA101 lấy tôi size 30\nSM101 lấy tôi size L',
  'QA101 lấy tôi size 30 và áo thì lấy mình size L'
 ]){
  const result=await sizeAsk(text,pending.bundle);
  assert.equal(result.action,'buy',text);
  assert.deepEqual(result.items.map(({sku,size})=>[sku,size]),[['QA101','30'],['SM101','L']],text);
 }
});

test('Demo3: third response is parsed before handoff; unresolved sizes still hit limit',async()=>{
 const first=await sizeAsk('chốt PA 1',sizeOffer);
 const asked=cartPrompt(first,null);
 const second=await sizeAsk('quần size 32 còn áo size M',asked.bundle);
 // Keep the two prior clarification attempts for the same missing SKUs.
 const two={...asked.bundle,prompt_count:2};
 const valid=await sizeAsk('QA101 lấy tôi size 30 còn SM101 lấy tôi size L',two);
 assert.equal(valid.action,'buy');
 assert.deepEqual(valid.items.map(l=>l.size),['30','L']);
 assert.equal(valid.cartState?.prompt_count,0);
 const incomplete=await sizeAsk('quần size 30',two);
 assert.equal(incomplete.action,'reply');
 assert.equal(incomplete.bundle.sets[0][0].size,'30');
 assert.equal(cartPrompt(incomplete,two).bundle.prompt_count,1);
 const unclear=await sizeAsk('quần size 99 còn áo size 99',two);
 assert.notEqual(unclear.action,'buy');
 assert.equal(cartPrompt(unclear,two).action,'handoff');
 assert.notEqual(second.action,'buy');
 for(const text of [
  'QA101 size 30 còn QA101 size 29 còn SM101 size L',
  'ZZ999 quần size 30 còn SM101 size L',
  'QA101 size 30 còn SM101 size M',
  'QA101 size 30 còn SM101 size L, chưa chốt'
 ])assert.notEqual((await sizeAsk(text,two))?.action,'buy',text);
 const extra={...sizeProducts[1],sku:'SM102',name:'Áo sơ mi xanh'};
 const mixed={...two,sets:[[...two.sets[0],{sku:extra.sku,name:extra.name,quantity:1,price:extra.price}]]};
 assert.notEqual((await advise({text:'quần size 30 còn áo size L',previous:mixed,products:[...sizeProducts,extra]}))?.action,'buy');

});
