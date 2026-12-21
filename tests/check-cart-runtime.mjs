import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {advise}=await import('./dist/ai/bundles.mjs');
assert.match(readFileSync('./dist/meta/meta.mjs','utf8'),/result\.listedCart/,'Worker missing listedCart patch');
const products=[['QA101','Qu\u1ea7n \u00e2u nam \u0111en \u1ed1ng \u0111\u1ee9ng',329,'30'],['SM102','\u00c1o s\u01a1 mi nam xanh nh\u1ea1t',229,'M'],['BL101','Blazer nam xanh navy',749,'M'],['PL101','\u00c1o polo nam ghi s\u00e1ng',199,'M'],['BL102','Blazer n\u00e2u',829,'M']].map(([sku,name,n,size])=>({sku,name,price:n*1000,in_stock:true,size_stock:{[size]:2}}));
const previous={sets:[products.slice(0,4).map(({sku,price})=>({sku,quantity:1,price}))],extra:{sku:'PL101',price:199000}};
const text='1 qu\u1ea7n \u00e2u nam \u0111en \u1ed1ng \u0111\u1ee9ng size 30\n1 \u00e1o s\u01a1 mi xanh nh\u1ea1t size m\n1 \u00e1o blazer size m';

for(const turn of ['kh\u00f4ng, t\u00f4i mu\u1ed1n ch\u1ed1t 3 s\u1ea3n ph\u1ea9m kia th\u00f4i\n1 qu\u1ea7n \u00e2u size 30\n1 \u00e1o s\u01a1 mi xanh nh\u1ea1t size M\nv\u1edbi 1 \u00e1o blazer size M\nt\u00f4i ch\u1ed1t 3 c\u00e1i n\u00e0y',text,'ch\u1ed1t cho t\u00f4i b\u1ed9 n\u00e0y\n'+text]){
 const r=await advise({text:turn,products,previous});
 assert.equal(r.action,'buy',r.reply);
 assert.equal(r.listedCart,true);
 assert.deepEqual(r.items.map(i=>[i.sku,i.size]),[['QA101','30'],['SM102','M'],['BL101','M']]);
 assert.equal(r.items.reduce((sum,i)=>sum+i.quantity*i.quotedPrice,0),1307000);
}
console.log('PASS 3/3 | QA101:30 SM102:M BL101:M | 1307000 | no PL101');
