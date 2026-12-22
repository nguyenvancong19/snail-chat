import {test} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';

registerHooks({load(url,ctx,next){
 if(url.endsWith('/db/store.mjs'))return {format:'module',shortCircuit:true,
  source:'export const all=null,get=null,run=null,transaction=null'};
 return next(url,ctx);
}});
const {splitDelivery}=await import('../apps/api/src/ai/checkout-turn.mjs');

test('Messenger extracts delivery addresses introduced by abbreviated labels',()=>{
 const address='số 109 phố Nhổn, phường Xuân Phương, thành phố Hà Nội';
 for(const label of ['dchi: ','đc - ','dc, ','đ/c ','d/c:','đchi: ']){
  assert.deepEqual(splitDelivery(label+address),{parts:{address},remaining:[],invalid:false});
 }
});

const {checkoutTurn}=await import('../apps/api/src/ai/checkout-turn.mjs');
const {parseDeliveryAddress}=await import('../apps/api/src/orders/delivery-address.mjs');
const {checkoutResponse}=await import('../apps/api/src/orders/checkout-response.mjs');
const {summary}=await import('../apps/api/src/orders/freight.mjs');

test('one address contract accepts both two-level routes and reports missing ward',()=>{
 for(const raw of ['số 109 phố Nhổn, phường Xuân Phương, thành phố Hà Nội',
  'thôn Bắc, xã Lai Khê, thành phố Hải Phòng']){
  const parts=parseDeliveryAddress(raw);
  assert.equal(parts.raw,raw);
  assert.equal(parts.district,'');
  assert.equal(parts.status,'resolved');
  assert.deepEqual(parts.missingFields,[]);
 }
 assert.equal(parseDeliveryAddress('thôn Bắc, thành phố Hải Phòng').errorCode,'MISSING_WARD');
 assert.deepEqual(parseDeliveryAddress('thôn Bắc, xã Lai Khê').missingFields,['province']);
});

test('natural delivery details can be submitted in one line',()=>{
 assert.deepEqual(splitDelivery('người nhận: Phó Đức Chính sdt: 0705865134 dchi: thôn Bắc, xã Lai Khê, thành phố Hải Phòng').parts,{
  name:'Phó Đức Chính',phone:'0705865134',address:'thôn Bắc, xã Lai Khê, thành phố Hải Phòng'
 });
});

test('subsequent district answer is merged with saved street, ward, name and phone',async()=>{
 const draft={code:'TEST',delivery_fields:{}};
 const submitted=[];
 const deps={
  current:async()=>draft,blocked:async()=>false,policy:async()=>({route:'ghtk'}),
  save:async fields=>{draft.delivery_fields=fields;},
  submit:async command=>{
   submitted.push(command.parts);
   if(!draft.delivery_fields.address.includes('huyện')){
    const issue={errorCode:'MISSING_DISTRICT',missingFields:['district']};
    draft.delivery_fields.addressIssue=issue;
    return checkoutResponse({fields:draft.delivery_fields,issue});
   }
   return 'XÁC NHẬN TEST';
  }
 };
 assert.match(await checkoutTurn('người nhận: Phó Đức Chính\nsdt: 0705865134',null,null,deps),/gửi thêm địa chỉ giao hàng/);
 const blocked=await checkoutTurn('dchi: thôn Bắc, xã Lai Khê, thành phố Hải Phòng',null,null,deps);
 assert.match(blocked,/gửi thêm quận\/huyện/);
 assert.doesNotMatch(blocked,/Họ tên \| Số điện thoại/);
 assert.equal(await checkoutTurn('huyện kiểm thử',null,null,deps),'XÁC NHẬN TEST');
 assert.deepEqual(submitted.at(-1),['Phó Đức Chính','0705865134','thôn Bắc, xã Lai Khê, huyện kiểm thử, thành phố Hải Phòng']);
});

test('GHN and GHTK share the same order confirmation format',()=>{
 const render=carrier=>checkoutResponse({items:'1 × Áo',code:'TEST',
  totals:summary({carrier,subtotal:100000,fee:35000,total:135000,cod:135000})});
 assert.equal(render('ghn').replace('GHN','GHTK'),render('ghtk'));
 assert.match(render('ghtk'),/^Đơn gồm:[\s\S]*Nếu đúng, gửi XÁC NHẬN TEST\.$/);
});
