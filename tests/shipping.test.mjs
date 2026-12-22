import {test} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
registerHooks({load(url,ctx,next){
 if(url.endsWith('/db/store.mjs'))return {format:'module',shortCircuit:true,source:'export const get=null,all=async()=>globalThis.testCarrierLinks??[],run=null'};
 if(url.endsWith('/auth/crypto.mjs'))return {format:'module',shortCircuit:true,source:'export const unseal=()=>"test"'};
 if(url.endsWith('/orders/ghn-auto.mjs'))return {format:'module',shortCircuit:true,source:'export const resolveGhnAddress=()=>({}),ghn=(path,c,b)=>{global.payload=b;return {order_code:"mock",total:21000}}'};
 return next(url,ctx);
}});
const {policyOf,quote,feeFor,pack,book,rate,destination}=await import('../apps/api/src/orders/freight.mjs');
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

test('GHTK quotes addresses with optional or unprefixed districts and separates fee errors',async(t)=>{
 const origin={name:'Shop',tel:'0900000000',address:'12 Đường A',ward:'Phường B',district:'Quận C',province:'Hà Nội'};
 const policy=policyOf({...p,route:'ghtk',origin});
 const connection={carrier:'ghtk',account_ref:'shop'};
 let query,fee={delivery:true,fee:22000};
 t.mock.method(globalThis,'fetch',async(url)=>{
  query=url.searchParams;
  return Response.json({success:true,fee});
 });
 for(const [address,ward,district] of [
  ['109 phố Nhổn, Xuân Phương, Nam Từ Liêm, Hà Nội','Xuân Phương','Nam Từ Liêm'],
  ['23 Đức Diễn, phường Phú Diễn, quận Bắc Từ Liêm, TP. Hà Nội','phường Phú Diễn','quận Bắc Từ Liêm'],
  ['23 Đức Diễn, phường Phú Diễn, Hà Nội','phường Phú Diễn',null]
 ]){
  assert.equal((await rate(connection,policy,destination(address),address,p.box,100000)).cost,22000);
  assert.equal(query.get('ward'),ward);
  assert.equal(query.get('district'),district);
  assert.equal(query.get('pick_address'),origin.address);
 }
 const address='23 Đức Diễn, phường Phú Diễn, Hà Nội';
 fee={delivery:true};
 await assert.rejects(rate(connection,policy,destination(address),address,p.box,100000),/chưa trả báo cước hợp lệ/);
 fee={delivery:false};
 await assert.rejects(rate(connection,policy,destination(address),address,p.box,100000),/bổ sung quận\/huyện/);
});

test('GHTK uses the warehouse ID from the saved policy for quoting and booking',async(t)=>{
 const origin={address_id:'88256',name:'Kho thử',tel:'0900000000',address:'Số nhà 10, Ngõ 182 Phú Diễn, Phường Phú Diễn, Phường Phú Diễn, Hà Nội',ward:'Phường Phú Diễn',district:'Bắc Từ Liêm'};
 const policy=policyOf({...p,route:'ghtk',origin});
 const connection={carrier:'ghtk',account_ref:'shop'};
 assert.equal(policyOf({...policy,route:'ghn'}).origin.address_id,'88256');
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  if(url.pathname.endsWith('/fee')){
   assert.equal(url.searchParams.get('pick_address_id'),'88256');
   assert.equal(url.searchParams.get('pick_district'),'Bắc Từ Liêm');
   assert.equal(url.searchParams.get('pick_address'),'Số nhà 10, Ngõ 182 Phú Diễn, Phường Phú Diễn, Hà Nội');
   assert.equal(url.searchParams.has('pick_tel'),false);
   assert.equal(url.searchParams.get('district'),'Quan C');
   assert.equal(url.searchParams.get('pick_province'),'Hà Nội');
   assert.equal(url.searchParams.get('pick_ward'),'Phường Phú Diễn');
   assert.equal(url.searchParams.get('ward'),'Phuong B');
   return Response.json({success:true,fee:{delivery:true,fee:22000}});
  }
  const {order}=JSON.parse(options.body);
  assert.equal(order.pick_address_id,'88256');
  assert.equal(order.pick_name,origin.name);
  assert.equal(order.pick_tel,origin.tel);
  assert.equal(order.pick_address,'Số nhà 10, Ngõ 182 Phú Diễn, Phường Phú Diễn, Hà Nội');
  assert.equal(order.pick_district,'Bắc Từ Liêm');
  assert.equal(order.pick_province,'Hà Nội');
  assert.equal(order.district,'Quan C');
  assert.equal(order.address,'12 Duong A');
  return Response.json({success:true,order:{label:'mock'}});
 });
 assert.equal((await rate(connection,policy,destination(address),address,p.box,737000)).cost,22000);
 const q=await quote('test',p,items,address);
 assert.equal((await book(connection,{code:'warehouse',address,items,freight:{...q,policy,carrier:'ghtk',ref:'shop'}})).code,'mock');
});

test('GHTK quotes the Nhổn address using the ward selected on the carrier website',async(t)=>{
 const address='Ngõ 81 Nhổn, Phường Xuân Phương, Hà Nội';
 const policy=policyOf({...p,route:'ghtk',origin:{address_id:'88256'}});
 const connection={carrier:'ghtk',account_ref:'shop'};
 const request=t.mock.method(globalThis,'fetch',async(url)=>{
  assert.equal(url.searchParams.get('pick_address_id'),'88256');
  assert.equal(url.searchParams.get('address'),'Ngõ 81 Nhổn');
  assert.equal(url.searchParams.get('ward'),'Phường Xuân Phương');
  assert.equal(url.searchParams.get('province'),'Hà Nội');
  assert.equal(url.searchParams.has('district'),false);
  return Response.json({success:true,fee:{delivery:true,fee:22000}});
 });
 await assert.rejects(()=>quote('test',policy,items,'81 Nhổn'),/phường\/xã/);
 assert.equal(request.mock.callCount(),0);
 assert.equal((await rate(connection,policy,destination(address),address,p.box,737000)).cost,22000);
});

test('GHTK booking explains rejected three-part routes without retrying POST',async t=>{
 const address='thôn Bắc, Xã Lai Khê, Thành phố Hải Phòng';
 const origin={address_id:'88256',address:'Ngõ 182 Phú Diễn, Phường Phú Diễn, Hà Nội'};
 const quoteResult=await quote('test',p,items,address);
 const request=t.mock.method(globalThis,'fetch',async(_url,options)=>{
  const {order}=JSON.parse(options.body);
  assert.equal(order.district,'');
  return Response.json({success:false,fee:{delivery:false}});
 });
 await assert.rejects(book({carrier:'ghtk',account_ref:'shop'},{
  code:'three',items,address,freight:{...quoteResult,carrier:'ghtk',ref:'shop',policy:{...p,origin}}
 }),/bổ sung quận\/huyện/);
 assert.equal(request.mock.callCount(),1);
});

test('checkout quotes the sole connected carrier and keeps the manual route',async t=>{
 t.mock.method(globalThis,'fetch',async()=>Response.json({success:true,fee:{delivery:true,fee:22000}}));
 try{
  for(const carrier of ['ghn','ghtk']){
   globalThis.testCarrierLinks=[{carrier,account_ref:'shop'}];
   const origin={address_id:'88256'};
   const quoted=await quote('test',{...p,route:'buyer',origin},items,address);
   assert.equal(quoted.carrier,carrier);
   assert.equal(quoted.cost,carrier==='ghn'?21000:22000);
   assert.equal((await quote('test',p,items,address)).carrier,'manual');
  }
 }finally{delete globalThis.testCarrierLinks;}
});

test('GHTK accepts two-level addresses and only maps unique verified then-known districts',async t=>{
 const {resolveGhtkDistrict}=await import('../apps/api/src/orders/ghtk.mjs');
 const address='thôn Bắc, xã Lai Khê, thành phố Hải Phòng';
 const location=destination(address);
 const row={province:'Hải Phòng',ward:'Lai Khê',district:'Huyện kiểm thử'};
 assert.equal(resolveGhtkDistrict(location,[row]).district,row.district);
 assert.equal(resolveGhtkDistrict(location,[row,{...row,district:'Huyện khác'}]).district,'');
 const policy={...p,origin:{address_id:'88256'}};
 let delivery=true;
 t.mock.method(globalThis,'fetch',async url=>{
  assert.equal(url.searchParams.has('district'),false);
  return Response.json({success:true,fee:{delivery,fee:22000}});
 });
 const carrier={carrier:'ghtk',account_ref:'shop'};
 assert.equal((await rate(carrier,policy,location,address,p.box,100000)).cost,22000);
 delivery=false;
 await assert.rejects(rate(carrier,policy,location,address,p.box,100000),
  error=>error.errorCode==='MISSING_DISTRICT'&&error.missingFields[0]==='district');
});
