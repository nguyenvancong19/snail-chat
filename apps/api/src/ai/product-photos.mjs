// Resolve references from the current Page only. Model output never supplies URLs.
export function photoRequest({text,products,direct,bundle,history,context,match}){
 const raw=text.normalize('NFC').toLowerCase();
 if(/ảnh hưởng|hình thức|tình hình|hình như|cấu hình|đội hình|màn hình/u.test(raw))return;
 const key=raw.normalize('NFD').replace(/\p{M}/gu,'').replaceAll('đ','d').replace(/[^a-z0-9]+/g,' ').trim();
 if(!/(?:^|[^\p{L}])(?:ảnh|hình)(?!\p{L})/u.test(raw)&&
    !/\b(?:hinh|photo|photos|pics)\b/.test(key)&&
    !(/\b(?:gui|xem|xin) anh\b/.test(key)&&!/(?:gửi|xin|xem) anh\b/u.test(raw)))return;
 // Keep mixed purchases, pricing, corrections and refusals on the existing path.
 if(/\b(?:khong (?:can|gui|lay|muon)|dung gui|khoi|bo qua|gia|bao nhieu|bao tien|chot|mua|dat hang|lay|ship|con hang|doi tra|thanh toan|huy)\b/.test(key))return;
 const ask=reply=>({action:'reply',route:'private',reply,bundle});
 const clarify=()=>ask('Mình muốn xem ảnh mẫu nào ạ? Bạn gửi tên hoặc mã sản phẩm giúp shop nhé.');
 const bySku=new Map(products.map(p=>[p.sku,p]));
 const codes=raw.toUpperCase().match(/\b[A-Z]{2,}\d{2,}\b/g)??[];
 if(codes.some(code=>!bySku.has(code)&&!direct.some(p=>p.sku.split(/[-_]/).includes(code))))return clarify();
 const sets=bundle?.sets??[];
 const choice=key.match(/\b(?:phuong an|pa|combo) *(\d+)\b/);
 const each=/\b(?:tung|moi|tat ca|cac mon|cac san pham|ca bo|combo|ca set)\b/.test(key);
 let rows=direct;
 if(rows.length>1&&!each&&codes.length<2)return clarify();
 if(!rows.length&&sets.length){
  const options=sets.map(lines=>lines.map(line=>bySku.get(line.sku)));
  if(choice&&!options[Number(choice[1])-1])return ask('Mình muốn xem ảnh phương án số mấy ạ?');
  const group=choice?options[Number(choice[1])-1]:options.flat();
  const tokens=key.split(' ').filter(t=>!['anh','hinh','shop','mau','nam','nu','cho','gui','xin','xem','cua','minh','em','san','pham','tung','mon','nhe','nay','do','ca','bo','cac','tat','moi','phuong','an','pa','combo'].includes(t)&&!/^\d+$/.test(t));
  const subset=group.filter(p=>p&&tokens.some(t=>p.name.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replaceAll('đ','d').split(/\s+/).includes(t)));
  if(subset.length>1&&!each)return clarify();
  if(subset.length&&!each)rows=subset;
  else if(sets.length>1&&!choice&&!/\b(?:tat ca|cac phuong an)\b/.test(key))return ask('Bạn muốn xem ảnh phương án nào ạ? Gửi số phương án giúp shop nhé.');
  else if(each||choice||key==='anh'||key==='hinh'||/\b(?:anh|hinh) (?:di|nhe|voi|a|san pham|mau nay)$/.test(key)||/^(?:gui |xin |cho xem )?(?:anh|hinh)$/.test(key))rows=group;
  else return clarify();
 }
 if(!rows.length){
  const last=history.findLast(h=>h.reply||h.sales_sku);
  const recent=last?.sales_sku?[bySku.get(last.sales_sku)]:match(products,last?.reply||context||'');
  if(products.length===1)rows=products;
  else if(recent.length&&(each||recent.length===1)&&/\b(?:tung|nay|do|vua|tren|san pham|mau do)\b/.test(key))rows=recent;
  else return;
 }
 if(rows.some(p=>!p))return clarify();
 const skus=[...new Set(rows.map(p=>p.sku))];
 if(!skus.length||skus.length>6)return ask('Mình gửi giúp shop tối đa 6 mã muốn xem ảnh trong một lượt nhé.');
 const single=skus.length===1;
 return {action:'photos',route:'private',photoSkus:skus,sku:single?skus[0]:undefined,bundle,
  reply:single?'Dạ, shop gửi ảnh mẫu '+skus[0]+' nhé.':'Dạ, shop gửi ảnh theo thứ tự '+skus.join(' → ')+'.'};
}

export function photoPlan(skus,products){
 const rows=skus.map(sku=>products.find(p=>p.sku===sku));
 if(!rows.length||rows.length>6||rows.some(p=>!p))return null;
 const entries=[];
 for(const p of rows){
  const detail=Array.isArray(p.detail_images)?p.detail_images:[];
  const urls=rows.length===1&&detail.length===3?detail:[p.image_url||detail[0]];
  for(const url of urls){
   if(typeof url!=='string'||!(/^(?:https:\/\/|data:image\/(?:jpeg|png|webp);base64,.)/.test(url)))return null;
   entries.push({sku:p.sku,url});
  }
 }
 return {entries,rows};
}
