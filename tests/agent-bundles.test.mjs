import {test} from 'node:test';
import assert from 'node:assert/strict';
import {advise,budget} from '../apps/api/src/ai/bundles.mjs';
const products=[
 ['QA101','Quần âu nam đen',329],['SM101','Áo sơ mi nam trắng',249],['TL101','Thắt lưng đen',159],
 ['SM102','Áo sơ mi xanh',229],['PL101','Áo polo',199],['QA103','Quần âu xám',349,false],['GN101','Giày Oxford',689]
].map(([sku,name,k,in_stock=true])=>({sku,name,price:k*1000,in_stock}));
const ask=(text,previous,opts={})=>advise({products,text,previous,...opts});
const q='tài chính của mình có tầm 3tr đổ lại\ntư vấn cho mình áo quần với thắt lưng\ncombo nào ưng ưng tí';
const first=await ask(q);
test('budget formats',()=>{
 for(const [s,m] of [['1tr5',1500000],['3 củ',3000000],['1,5 triệu',1500000],['700.000đ',700000],['dưới 700k',699999],['3.000.000',3000000]])assert.equal(budget(s).max,m);
 assert.equal(budget('1 đến 2 triệu').min,1000000);
 assert.equal(budget('mỗi món 500k').each,true);
});
test('combined messages',()=>{assert.match(first.reply,/737.000đ/);assert.equal(first.bundle.sets.length,2);assert.doesNotMatch(first.reply,/QA103/)});
test('hard cap',async()=>assert.doesNotMatch((await ask('combo sơ mi trắng quần âu thắt lưng không quá 700k')).reply,/737.000|linh động thêm/));
test('flex',async()=>assert.match((await ask('combo sơ mi trắng quần âu thắt lưng 700k linh động')).reply,/37.000đ/));
test('refusal',async()=>assert.ok((await ask('thôi không mua thêm đâu',first.bundle)).bundle.stop));
test('choose, swap, remove, add, checkout',async()=>{
 let r=await ask('bộ thứ hai',first.bundle);
 assert.match(r.reply,/717.000đ/);
 r=await ask('đổi áo trắng',r.bundle);assert.match(r.reply,/737.000đ/);
 r=await ask('bỏ thắt lưng',r.bundle);assert.match(r.reply,/578.000đ/);
 r=await ask('thêm giày',r.bundle);assert.match(r.reply,/1.267.000đ/);
 assert.equal((await ask('chốt bộ này',r.bundle)).items.length,3);
});
test('ambiguous checkout',async()=>assert.equal((await ask('chốt bộ này',first.bundle)).action,'reply'));
test('price and stock changes',async()=>{
 for(const patch of [{price:400000},{in_stock:false}])assert.equal((await ask('chốt bộ đầu tiên',first.bundle,{products:[{...products[0],...patch},...products.slice(1)]})).action,'reply');
});
test('unrelated',async()=>assert.equal(await ask('shop đóng cửa mấy giờ?',first.bundle),null));
test('disabled',async()=>assert.equal(await ask(q,null,{guide:'- Chiến lược combo: Tắt'}),null));
test('other business, suggested sku',async()=>{
 const r=await ask('combo dưới 500k',null,{products:[{sku:'A',name:'Gói cơ bản',price:200000,in_stock:true,description:'Nhóm: Dịch vụ\nMua kèm: B'},{sku:'B',name:'Phụ kiện',price:100000,in_stock:true}],guide:'- Chiến lược combo: Chủ động',infer:async()=>({groups:['dich vu','fake']})});
 assert.match(r.reply,/300.000đ/);
});
