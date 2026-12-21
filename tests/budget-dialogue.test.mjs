import {registerHooks} from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
const products=[['QA101','Quần âu nam đen',329000],['SM102','Áo sơ mi xanh',229000],['PL101','Áo polo',199000]]
 .map(([sku,name,price])=>({sku,name,price,in_stock:true,description:''}));
let responses=[],inputs=[];
registerHooks({load(url,context,next){
 const source=url.endsWith('/db/store.mjs')?'export const all=async()=>globalThis.budgetProducts,get=null,run=null,transaction=null,uid=null,throttle=async()=>{}':
 url.endsWith('/ai/settings.mjs')?'export const activeAiConfig=async()=>({})':
 url.endsWith('/ai/openrouter-client.js')?'export const completeJson=async(c,p,i)=>globalThis.budgetComplete(p,i)':null;
 return source?{format:'module',source,shortCircuit:true}:next(url,context);
}});
globalThis.budgetComplete=(prompt,input)=>{inputs.push({prompt,input:JSON.parse(input)});return responses.shift()};
const {runSalesAgent}=await import('../apps/api/dist/ai/sales-agent.mjs');
const disabled=[{purpose:'general',content:'Tư vấn.'},{purpose:'sales',id:'guide-sales',content:'- Chiến lược combo: Tắt'}];
const query='tôi có 1tr5, tư vấn cho tôi vài bộ quần áo công sở đi';
const reply=(text,stage='consult',tool)=>({action:'reply',reply:text,stage,...(tool?{tool}:{})});
async function run(text,drafts,{items=products,options={},channel={},docs}={}){
 responses=[...drafts];inputs=[];globalThis.budgetProducts=items;
 return runSalesAgent({id:'a',page_purpose:'sales',...channel},{unifiedAgent:true,rules:[]},text,{
  previewDocuments:docs??[{purpose:'general',content:'Tư vấn dựa trên danh mục.'}],...options});
}
function verified(result){
 assert.equal(result.action,'reply');assert.ok(result.bundle?.sets.length);
 assert.ok(result.bundle.sets.length<=3);
 for(const set of result.bundle.sets){
  let total=0;
  for(const line of set){
   const p=products.find(p=>p.sku===line.sku);assert.ok(p);assert.equal(line.price,p.price);
   total+=line.price*line.quantity;
  }
  assert.ok(total<=1500000);assert.match(result.reply,new RegExp(total.toLocaleString('vi-VN').replaceAll('.','\\.')));
 }
 assert.doesNotMatch(result.reply,/999\.000|9\.999\.999|đã tạo đơn/i);
}
test('screenshot request uses verified recommendations when model omits tool',async()=>{
 const result=await run(query,[reply('Với ngân sách 1tr5, mình thích kiểu nào ạ?')]);
 verified(result);assert.equal(inputs.length,1);assert.equal(inputs[0].input.suggestionAvailable,true);
});
test('recommendation tool tolerates absent stage and quote stage',async()=>{
 for(const stage of [undefined,'quote']){
  verified(await run(query,[reply('Tổng 9.999.999đ',stage,'recommend')]));
  assert.equal(inputs.length,1);
 }
});
test('invalid monetary draft falls back to a verified quote instead of repair loop',async()=>{
 const result=await run(query,[reply('Tổng bộ là 999.000đ','quote')]);
 verified(result);assert.equal(inputs.length,1);assert.equal(result.reasonCode,'recommendation_fallback');
});
test('one repair may request a read-only recommendation',async()=>{
 const result=await run(query,[reply('Tổng 9.999.999đ','select'),reply('','consult','recommend')]);
 verified(result);assert.equal(inputs.length,2);assert.equal(result.repairs,1);
});
test('budget acknowledgement renders only the current customer amount',async()=>{
 for(const amount of ['1tr5','1.5tr','1.500.000đ','{{customer_budget}}']){
  const answer='Với ngân sách '+amount+' của bạn, bạn muốn tìm món nào ạ?';
  const result=await run('tài chính của tôi 1tr5',[reply(answer,'discover')],{docs:disabled});
  assert.equal(result.action,'reply');assert.match(result.reply,/1\.500\.000đ/);
  assert.doesNotMatch(result.reply,/\{\{|chưa xác minh/);assert.equal(inputs.length,1);
  assert.equal(inputs[0].input.customerBudget.max,1500000);
 }
});
test('invented price or total remains blocked even if equal to the customer budget',async()=>{
 for(const answer of ['Giá bộ này 1tr5.', 'Tổng tiền là 1.500.000đ.', 'Giá bộ bằng ngân sách 1tr5.', 'Ngân sách 1tr5 là tổng tiền bộ này.']){
  const result=await run('tài chính của tôi 1tr5',[reply(answer,'quote'),reply(answer,'quote')],{docs:disabled});
  assert.equal(result.action,'handoff',answer);assert.equal(inputs.length,2);
 }
});
test('wrong budget and old budget cannot authorize a monetary reply',async()=>{
 for(const [text,answer] of [['tài chính của tôi 1tr5','Với ngân sách 2tr của bạn, mình chọn món nào?'],['tôi muốn mua hàng','Với ngân sách {{customer_budget}}, mình chọn món nào?']]){
  const result=await run(text,[reply(answer,'other'),reply(answer,'other')],{docs:disabled,options:{history:[{text:'ngân sách 2tr',created:Date.now()-3600000}]}});
  assert.equal(result.action,'handoff');assert.equal(inputs.length,2);
 }
});
test('recommendation does not replace a valid product selection or support reply',async()=>{
 for(const stage of ['select','support','other']){
  const result=await run(query,[reply('Bạn muốn chọn mẫu nào ạ?',stage)]);
  assert.ok(!result.bundle);assert.equal(result.reply,'Bạn muốn chọn mẫu nào ạ?');
 }
});
test('missing products and disabled recommendations do not leak model prices',async()=>{
 const a=await run(query,[reply('Tổng là 1tr5','quote'),reply('Tổng là 1tr5','quote')],{items:[]});
 assert.ok(!a.bundle?.sets?.length);assert.notEqual(a.action,'buy');assert.doesNotMatch(a.reply??'',/1tr5/);
 const b=await run(query,[reply('Tổng là 1tr5','quote'),reply('Tổng là 1tr5','quote')],{
 docs:[{purpose:'general',content:'Tư vấn.'},{purpose:'sales',id:'guide-sales',content:'- Chiến lược combo: Tắt'}]});
 assert.ok(!b.bundle);assert.equal(b.action,'handoff');
});
test('selected cart still checks out exactly the selected items',async()=>{
 const selected=products.slice(0,2).map(p=>({sku:p.sku,price:p.price,quantity:1}));
 const result=await run('tôi lấy 2 cái này',[],{options:{bundle:{sets:[selected],selected:1,cartAt:Date.now()}}});
 assert.equal(result.action,'buy');assert.deepEqual(result.items.map(p=>p.sku),['QA101','SM102']);assert.equal(inputs.length,0);
});
test('shipping total is calculated by the configured policy',async()=>{
 const result=await run(query,[reply('Với ngân sách 1tr5, tôi báo tổng 9.999.999đ.')],{
 channel:{shipping_policy:{mode:'flat',fee:35000,freeFrom:0}}});
 verified(result);
 for(const set of result.bundle.sets){
  const total=set.reduce((sum,l)=>sum+l.price*l.quantity,35000);
  assert.ok(result.reply.includes(total.toLocaleString('vi-VN')+'đ'));
 }
});

test('a quoted product price and shipping fee are not customer budgets',async()=>{
 const {budgetContext}=await import('../apps/api/dist/ai/budget-context.mjs');
 for(const text of ['Giá QA101 là 329000đ','Phí giao hàng 35000đ','1 × Quần âu nam đen · 329.000đ'])assert.equal(budgetContext(text),null);
 assert.equal(budgetContext(query).max,1500000);
});
test('a recommendation never authorizes checkout, including on repair',async()=>{
 const result=await run(query,[reply('Tổng là 999.000đ','select'),{action:'buy',stage:'checkout',tool:'checkout',items:[{sku:'PL101',quantity:1}]}]);
 assert.equal(result.action,'handoff');assert.equal(inputs.length,2);
});
test('wrong metadata cannot publish an unsafe price when a safe recommendation exists',async()=>{
 const result=await run(query,[{action:'reply',reply:'Tổng bộ này 999.000đ'}]);
 verified(result);assert.equal(inputs.length,1);assert.equal(result.reasonCode,'recommendation_fallback');
});


test('model cannot ask for delivery to place an order without a verified draft',async()=>{
 const answer=reply('Bạn gửi địa chỉ để shop lên đơn nhé.','other');
 const result=await run('Mình đang xem mẫu', [answer,answer]);
 assert.equal(result.action,'handoff');
 assert.match(result.reason,/chưa có xác nhận/);
});
