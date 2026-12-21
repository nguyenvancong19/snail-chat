import {registerHooks} from 'node:module';
import {test} from 'node:test';
import assert from 'node:assert/strict';
const products=[
 ['QA101','Quần âu nam đen',329],['SM102','Áo sơ mi xanh',229],['TL101','Thắt lưng đen',159],
 ['PL101','Áo polo',199]
].map(([sku,name,k])=>({sku,name,price:k*1000,in_stock:true,description:''}));
global.products=products;
registerHooks({load(url,ctx,next){
 const source=url.endsWith('/db/store.mjs')?'export const all=async()=>global.products,get=null,run=null,transaction=null,uid=null,throttle=async()=>{}':
 url.endsWith('/ai/settings.mjs')?'export const activeAiConfig=async()=>({})':
 url.endsWith('/ai/openrouter-client.js')?'export const completeJson=async(c,p,i)=>{global.inputs.push(JSON.parse(i));return global.responses.shift()}':null;
 return source?{format:'module',shortCircuit:true,source}:next(url,ctx);
}});
const {runSalesAgent}=await import('../apps/api/dist/ai/sales-agent.mjs');
const {sections,renderGuide}=await import('../apps/api/dist/ai/training-guide.mjs');
const run=(text,responses,options={})=>{
 global.inputs=[];global.responses=responses;
 return runSalesAgent({id:'test',page_purpose:'sales'},{unifiedAgent:true,rules:[]},text,{
 previewDocuments:[{purpose:'general',content:'Tư vấn.'}],...options});
};
const reply=(reply,stage='discover')=>({action:'reply',reply,stage});
const bundle={selected:1,sets:[products.slice(0,2).map(p=>({sku:p.sku,quantity:1,price:p.price}))]};
test('14:14 new request after old quote, retry in fresh context',async()=>{
 const r=await run('tôi muốn mua hàng',[reply('Tổng là 1.506.000đ'),reply('Mình muốn tìm sản phẩm nào ạ?')],{
 history:[{text:'Ba món này',reply:'1.506.000đ',created:Date.now()-9240000,sales_sku:'PL101'}],bundle});
 assert.equal(global.inputs.length,2);
 assert.equal(global.inputs[0].history.length,0);
 assert.deepEqual(global.inputs[0].selectedCart,[]);
 assert.equal(r.reply,'Mình muốn tìm sản phẩm nào ạ?');
 assert.ok(!r.sku);
});
test('bounded repairs and no buying in discovery',async()=>{
 const r=await run('mình muốn sắm đồ',[{stage:'discover',action:'buy',sku:'QA101',quantity:1},reply('1tr4'),reply('1tr4')]);
 assert.equal(global.inputs.length,2);assert.equal(r.action,'reply');assert.doesNotMatch(r.reply,/\d/);
});
test('a retry cannot create a purchase',async()=>{
 const r=await run('hỏi giá giùm',[reply('1tr4','quote'),{action:'buy',sku:'QA101',quantity:1}]);
 assert.equal(r.action,'handoff');
});
test('repeated draft rewritten with a new question',async()=>{
 const r=await run('có gì đẹp',[reply('Mình muốn tìm món nào ạ?'),reply('Mình thích phong cách nào ạ?')],{recentReplies:['Mình muốn tìm món nào ạ?']});
 assert.match(r.reply,/phong cách/);
});
test('semantic total uses database values',async()=>{
 const r=await run('ví mình cần chuẩn bị nhiêu đây shop',[{...reply('','quote'),tool:'total'}],{bundle});
 assert.match(r.reply,/558\.000/);
});
test('recommendation tool requires consult intent',async()=>{
 const q='tư vấn combo áo quần với thắt lưng dưới 3tr';
 const r=await run(q,[{...reply('','consult'),tool:'recommend'}]);
 assert.ok(r.bundle?.sets.length);
 const reject=await run(q,[reply('Mình cần phối đồ cho dịp nào ạ?','select')]);
 assert.ok(!reject.bundle);
});
test('all five guides include lessons before the editable block',()=>{
 for(const g of sections(true)){
  const doc=renderGuide(g,{},{[g.id]:[0,1]});
  assert.ok(doc.content.split('## Cách xử lý')[0].includes(g.lesson));
 }
 assert.ok(sections(false).every(g=>!g.lesson));
});
test('old prices stay out of the model after a second recent turn',async()=>{
 await run('mình cần đồ đi làm',[reply('Bạn thích màu gì ạ?')],{history:[
  {text:'chọn đồ',reply:'1.506.000đ',created:String(Date.now()-9240000),sales_sku:'PL101'},
  {text:'mua hàng',reply:'Mình tìm món gì ạ?',created:Date.now()-10000}]});
 const input=global.inputs[0];
 assert.equal(input.history.length,1);
 assert.equal(input.history[0].page,'Mình tìm món gì ạ?');
 assert.ok(!input.currentSkuHint);
});
test('a side question preserves the selection separately from the text',async()=>{
 const state={...bundle,cartAt:Date.now()};
 const r=await run('mình có thể tới cửa hàng xem được chứ?', [{...reply('Dạ mình có thể ghé shop ạ.','other'),cartContext:'keep'}],{bundle:state});
 assert.deepEqual(r.cartState,state);
 const order=await run('tôi lấy 2 cái này',[],{bundle:r.cartState});
 assert.equal(order.action,'buy');
 assert.equal(global.inputs.length,0);
 const reset=await run('mình muốn mua món khác',[reply('Mình tìm sản phẩm nào ạ?')],{bundle:state});
 assert.equal(reset.cartState,undefined);
});
test('two identical replies stop after one repair',async()=>{
 const s='Mình muốn tìm món nào ạ?';
 const r=await run('có gì đẹp',[reply(s),reply(s)],{recentReplies:[s]});
 assert.equal(global.inputs.length,2);
 assert.equal(r.action,'handoff');
});
