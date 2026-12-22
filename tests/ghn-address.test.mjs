import {test} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';

const stubs={
 'plan-features.mjs':'export const shopFeatures=()=>({})',
 'tenant.mjs':'export const activePage=()=>true',
 'crypto.mjs':'export const unseal=()=> "test"',
 'store.mjs':'export const all=()=>[], get=()=>{}, run=()=>{}'
};
registerHooks({load(url,ctx,next){
 const source=stubs[url.split('/').at(-1)];
 return source?{format:'module',shortCircuit:true,source}:next(url,ctx);
}});
const {resolveGhnAddress}=await import('../apps/api/src/orders/ghn-auto.mjs');

test('GHN resolves the Nhổn address to numeric v3 IDs and preserves catalog names for booking',async t=>{
 const connection={sealed_token:'mock',account_ref:'123'};
 const fetch=t.mock.method(globalThis,'fetch',async input=>{
  const url=new URL(input);
  if(url.pathname.endsWith('/province/all')){
   assert.equal(url.searchParams.get('offset'),'0');
   return Response.json({code:200,data:[{ProvinceID:'1000002',ProvinceName:'Ha Noi',extension_names:['TP.Hà Nội'],status:2}]});
  }
  assert.equal(url.searchParams.get('province_id'),'1000002');
  return Response.json({code:200,data:[{WardID:'1000203',WardName:'Phường Xuân Phương',extension_names:['Xuan Phuong'],status:1}]});
 });
 assert.deepEqual(await resolveGhnAddress('109 phố Nhổn, xuân phương, hà nội',connection,true),{id:1000203});
 assert.deepEqual(await resolveGhnAddress('số 109 phố Nhổn, phường Xuân Phương, thành phố Hà Nội',connection),{
  to_ward_name:'Phường Xuân Phương',to_province_name:'Ha Noi',is_new_to_address:true
 });
 assert.deepEqual(await resolveGhnAddress('số 109 phố Nhổn, phường Xuân Phương, Nam Từ Liêm, (TP.Hà Nội).',connection,true),{id:1000203});
 assert.deepEqual(await resolveGhnAddress('số 109 phố Nhổn, phường Xuân Phương, quận Nam Từ Liêm, thành phố Hà Nội',connection,true),{id:1000203});
 assert.equal(fetch.mock.callCount(),2);
});
