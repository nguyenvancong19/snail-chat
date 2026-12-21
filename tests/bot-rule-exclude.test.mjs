import test from 'node:test';
import assert from 'node:assert/strict';
import {decideBotReply} from '../packages/bot-rules/index.mjs';
test('exclude applies only to the specific rule; global block is still authoritative',()=>{
 const base={type:'rule',context:[],action:'auto'};
 const policy={blocked:['cấm'],rules:[
  {...base,name:'Price',include:['size'],exclude:['chốt'],reply:'Giá'},
  {...base,name:'Checkout',include:['chốt'],exclude:[],reply:'Chốt'}
 ]};
 assert.equal(decideBotReply(policy,'chốt size M').reply,'Chốt');
 assert.equal(decideBotReply({...policy,rules:policy.rules.slice(0,1)},'chốt size M').action,'review');
 assert.equal(decideBotReply(policy,'chốt size M cấm').action,'blocked');
});
