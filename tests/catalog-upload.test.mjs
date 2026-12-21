import {registerHooks,syncBuiltinESMExports} from 'node:module';
import https from 'node:https';
import {EventEmitter} from 'node:events';
import {Readable} from 'node:stream';
import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
const cache=new Map(),saved=[];
global.store={
 async get(sql,...p){return cache.get(JSON.stringify(p.slice(0,3)))},
 async run(sql,...p){
  if(sql.includes('INSERT INTO messenger_photo_cache'))cache.set(JSON.stringify(p.slice(0,3)),{attachment_id:p[3]});
  if(sql.includes('INSERT INTO messenger_page_messages'))saved.push(p);
 }
};
registerHooks({load(url,c,next){return url.endsWith('/db/store.mjs')?{format:'module',shortCircuit:true,source:'export const {run,get}=global.store'}:next(url,c)}});
let source=await sharp({create:{width:20,height:20,channels:3,background:'red'}}).png().toBuffer();
const orig=https.request;
https.request=(url,opts,cb)=>{
 assert.equal(opts.agent,false);assert.equal(typeof opts.lookup,'function');
 const req=new EventEmitter();
 req.end=()=>{
  const res=Readable.from([url.pathname==='/bad'?Buffer.from('<html>'):source]);
  res.statusCode=url.pathname==='/redirect'?302:200;
  res.headers={location:'https://127.0.0.1/private'};
  cb(res);
 };
 return req;
};
syncBuiltinESMExports();
const {preparePhotos,deliverPhotos,normalizePhoto}=await import('../apps/api/dist/meta/catalog-upload.mjs');
const channel={id:'a',meta_id:'page'};
const item=(urls=['/1','/bad','/3'])=>({created:Date.now(),reply_claim_until:Date.now()+120000,reply:'Ảnh',sender_id:'p',
 catalogPhotoBundle:{entries:urls.map((s,i)=>({sku:['QA101','SM102','BL101'][i],url:'https://example.org'+s}))}});
let uploads=0;
async function upload(form){
 assert.deepEqual(JSON.parse(form.get('message')).attachment,{type:'image',payload:{is_reusable:true}});
 const file=form.get('filedata');
 assert.equal(file.type,'image/jpeg');
 assert.equal((await sharp(Buffer.from(await file.arrayBuffer())).metadata()).format,'jpeg');
 return {attachment_id:'id'+(++uploads)};
}
const opts={windowMs:86400000,upload};
test('Redirect to private IP, invalid URL and corrupt file',async()=>{
 await assert.rejects(normalizePhoto('https://example.org/redirect'));
 await assert.rejects(normalizePhoto('http://example.org'));
 await assert.rejects(preparePhotos(channel,item(['/bad']),upload),/0\/1.*QA101/);
});
test('Upload actual JPEG, skip broken image and never send public URL',async()=>{
 const m=item(),sent=[];
 await preparePhotos(channel,m,upload);
 const result=await deliverPhotos(channel,m,{...opts,send:async msg=>{sent.push(msg);return 'mid'+sent.length}});
 assert.equal(sent.length,3);assert.equal(saved.length,2);
 assert.match(result.warning,/2\/3.*SM102.*Ảnh lỗi/);
 for(const x of sent.slice(1))assert.deepEqual(Object.keys(x.attachment.payload),['attachment_id']);
});
test('Cache by Page and bytes, refresh only after explicit rejection',async()=>{
 const before=uploads;
 const m=item(['/1']);await preparePhotos(channel,m,upload);assert.equal(uploads,before);
 let tries=0;
 await deliverPhotos(channel,m,{...opts,send:async msg=>{
  if(msg.attachment&&!tries++)throw Object.assign(Error(),{code:100,httpStatus:400});
  return 'mid';
 }});
 assert.equal(tries,2);assert.equal(uploads,before+1);
 await preparePhotos({...channel,meta_id:'other'},item(['/1']),upload);assert.equal(uploads,before+2);
 source=await sharp(source).negate().png().toBuffer();
 await preparePhotos(channel,item(['/1']),upload);assert.equal(uploads,before+3);
});
test('Ambiguous response never retries that image',async()=>{
 const m=item(['/1','/2']);await preparePhotos(channel,m,upload);
 let count=0;
 await assert.rejects(deliverPhotos(channel,m,{...opts,send:async msg=>{
  if(msg.attachment&&++count===1)throw Object.assign(Error(),{ambiguous:true,retry:true,httpStatus:500});
  return 'mid';
 }}),e=>e.ambiguous&&e.message.includes('1/2'));
 assert.equal(count,2);
});
test.after(()=>{https.request=orig;syncBuiltinESMExports()});
