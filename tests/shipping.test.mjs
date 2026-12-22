import {test} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
registerHooks({load(url,ctx,next){
 if(url.endsWith('/db/store.mjs'))return {format:'module',shortCircuit:true,source:'export const get=null,all=null,run=null'};
 if(url.endsWith('/auth/crypto.mjs'))return {format:'module',shortCircuit:true,source:'export const unseal=()=>"test"'};
 if(url.endsWith('/orders/ghn-auto.mjs'))return {format:'module',shortCircuit:true,source:'export const resolveGhnAddress=()=>({}),ghn=(path,c,b)=>{global.payload=b;return {order_code:"mock"}}'};
 return next(url,ctx);
}});
const {policyOf,quote,feeFor,pack,book}=await import('../apps/api/src/orders/freight.mjs');
const p=policyOf({mode:'flat',route:'manual',auto:false,fee:35000,freeFrom:1000000,box:{weight:500,length:30,width:20,height:10},cod:true,wrap:20,note:'KHONGCHOXEMHANG'});
const address='12 Duong A, Phuong B, Quan C, Ha Noi',items=[{name:'Áo',quantity:1,unit_price:737000}];
test('Fixed fee, deposit and free threshold',async()=>{
 const q=await quote('test',p,items,address,'',100000);
 assert.equal(q.cod,672000);assert.equal(q.total,772000);
 assert.equal(feeFor(p,1000000).fee,0);
 await assert.rejects(quote('test',p,items,address,'',772001));
 await assert.rejects(quote('test',p,items,'missing'));
});
test('Area, tiers, incomplete parcels',()=>{
 const zone=policyOf({...p,mode:'zone',rules:[{key:'Hà Nội',fee:15000}]});
 assert.equal(feeFor(zone,800000,'TP. Hà Nội').fee,15000);
 const tiers=policyOf({...p,mode:'tiers',rules:[{key:500000,fee:20000},{key:700000,fee:10000}]});
 assert.equal(feeFor(tiers,737000).fee,10000);
 assert.throws(()=>policyOf({...p,fee:-1}));
 assert.throws(()=>pack(p,[{}, {parcel:p.box}]));
 assert.equal(pack(p,[{parcel:p.box,quantity:2}]).weight,1020);
});
test('Carrier bills sender only, quoted COD exactly once',async()=>{
 const q=await quote('test',p,items,address);
 global.fetch=async(url,opt)=>{global.payload=JSON.parse(opt.body);return Response.json({success:true,order:{label:'mock'}})};
 for(const carrier of ['ghn','ghtk']){
  await book({carrier,account_ref:'shop'},{code:'abc',address,items,freight:{...q,carrier,ref:'shop'}});
  const b=global.payload;
  assert.equal(b.payment_type_id??b.order.is_freeship,1);
  assert.equal(b.cod_amount??b.order.pick_money,772000);
 }
});

test('keep the configured GHTK pickup address when saving a different carrier',()=>{
 const origin={name:'Shop',tel:'0900000000',address:'12 Đường A',ward:'Phường B',district:'Quận C',province:'Hà Nội'};
 const ghtk=policyOf({...p,route:'ghtk',auto:true,origin});
 const ghn=policyOf({...ghtk,route:'ghn'});
 assert.deepEqual(ghn.origin,origin);
 assert.equal(ghn.auto,true);
 assert.deepEqual(policyOf({...ghn,route:'ghtk'}).origin,origin);
 assert.throws(()=>policyOf({...p,route:'ghtk',origin:{}}));
});
