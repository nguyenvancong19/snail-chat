import {registerHooks} from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';
registerHooks({load(url,ctx,next){
 const source=url.endsWith('/db/store.mjs')?'export const all=async()=>[],get=null,run=null,transaction=null,uid=null,throttle=async()=>{}':
 url.endsWith('/ai/settings.mjs')?'export const activeAiConfig=async()=>({})':
 url.endsWith('/ai/openrouter-client.js')?'export const completeJson=async()=>{global.calls++;return {action:"reply",reply:global.draft}}':null;
 return source?{format:'module',shortCircuit:true,source}:next(url,ctx);
}});
const {runSalesAgent}=await import('../apps/api/dist/ai/sales-agent.mjs');
const run=(text,opts={})=>runSalesAgent({id:'test',page_purpose:'sales'},{unifiedAgent:true,rules:[]},text,{
 previewDocuments:[{purpose:'general',content:'Tư vấn bán hàng.'}],
 history:[{text:'tổng của tôi bao tiền',reply:'dạ của anh là 1tr4'}],...opts});
test('Greeting after a staff quote',async()=>{
 global.calls=0;
 for(const text of ['shop ơi','Shop ơiii!','SHOP OI','xin chào shop','alo','shop ơi\nshop ơi']){
 const r=await run(text,{batchMessages:text.split('\n')});
 assert.equal(r.action,'reply');assert.match(r.reply,/shop đây/);assert.doesNotMatch(r.reply,/\d|giá|chốt/);
 }
 assert.equal(global.calls,0);
});
test('Mixed turn retains question',async()=>{
 global.draft='Shop mở cửa lúc 8 giờ.';
 const batchMessages=['shop ơi','mấy giờ mở cửa'];
 assert.equal((await run(batchMessages.join('\n'),{batchMessages})).reply,global.draft);
});
test('Unsafe drafts still held separately',async()=>{
 for(const [draft,reason] of [['Dạ của anh là 1tr4',/số tiền/],['Tổng là 1.400.000đ',/số tiền/],['Đã chốt đơn rồi ạ',/chốt đơn/]]){
 global.draft=draft;
 const r=await run('shop ơi, tư vấn giúp mình');
 assert.equal(r.action,'handoff');assert.match(r.reason,reason);
 }
});
