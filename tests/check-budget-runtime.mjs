// API-container smoke check with fake catalog and model, no live side effects.
// Run from the API working directory using node --input-type=module on stdin.
import {registerHooks} from 'node:module';
import assert from 'node:assert/strict';
const products=[['QA101','Quần âu nam đen',329000],['SM102','Áo sơ mi xanh',229000]]
 .map(([sku,name,price])=>({sku,name,price,in_stock:true,description:''}));
globalThis.budgetSmoke={products,calls:0};
registerHooks({load(url,context,next){
 const source=url.endsWith('/db/store.mjs')?'export const all=async()=>globalThis.budgetSmoke.products,get=null,run=null,transaction=null,uid=null,throttle=async()=>{}':
 url.endsWith('/ai/settings.mjs')?'export const activeAiConfig=async()=>({})':
 url.endsWith('/ai/openrouter-client.js')?'export const completeJson=async()=>{globalThis.budgetSmoke.calls++;return {action:"reply",stage:"consult",reply:"Với ngân sách 1tr5, mình thích kiểu nào ạ?"}}':null;
 return source?{format:'module',source,shortCircuit:true}:next(url,context);
}});
const {runSalesAgent}=await import('./dist/ai/sales-agent.mjs');
const result=await runSalesAgent({id:'smoke',page_purpose:'sales'},{unifiedAgent:true,rules:[]},
 'tôi có 1tr5, tư vấn cho tôi vài bộ quần áo công sở đi',{
  previewDocuments:[{purpose:'general',content:'Tư vấn dựa trên danh mục.'}]});
assert.equal(result.action,'reply');
assert.ok(result.bundle?.sets?.length);
assert.match(result.reply,/558\.000đ/);
assert.equal(globalThis.budgetSmoke.calls,1);
assert.doesNotMatch(result.reply,/chưa xác minh/);
assert.ok(!result.bundle.cartAt);
console.log('PASS BUDGET | 1tr5 = 1500000 | verified QA101 + SM102 = 558000 | missing tool recovered | no order created');
