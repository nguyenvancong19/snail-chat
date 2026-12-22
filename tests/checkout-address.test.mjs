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
