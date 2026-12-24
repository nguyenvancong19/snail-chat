import {resolveSize,stockText,sizeKey} from '../catalog/inventory.mjs';

function requestedSize(p,s){
 for(const key of [clean(p.sku),p.group,p.root]){
  const match=new RegExp('(?:^| )'+key+'(?: (?:nam|den|trang|xanh|nau|nhat|navy|dai tay|oxford|thi|lay|chon|muon|mac)){0,7} (?:size |sz |co )?(xxxs|xxs|xs|s|m|l|xl|xxl|xxxl|[0-9]{2,3}(?:cm)?)(?: |$)').exec(s);
  if(match)return match[1].toUpperCase();
 }
}
function sized(p,quantity,want){
 if(!p.size_stock)return !want;
 const size=resolveSize(p,want);
 return size?p.size_stock[size]>=quantity:!want&&Object.values(p.size_stock).some(n=>n>=quantity);
}
// Prices and checkout lines never come from a model.
const norm=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replaceAll('đ','d');
const clean=s=>norm(s).replace(/[^a-z0-9]+/g,' ').trim();
const has=(s,term)=>!!term&&(' '+s+' ').includes(' '+term+' ');
const money=n=>n.toLocaleString('vi-VN')+'đ';
export function budget(input){
 const s=norm(input).replace(/(\d{1,3}(?:[.,]\d{3})+)(?![\d.,]|\s*(?:vnd|d|₫|k|tr))/g,'$1d').replace(/(\d+)\s*trieu\s+([1-9])\b/g,'$1tr$2');
 const matches=[...s.matchAll(/(?<![\d.])(\d{1,3}(?:[. ,]\d{3})+|\d+(?:[.,]\d{1,2})?)\s*(trieu|tr|cu|nghin|ngan|k|vnd|d|₫)(\d{1,3})?(?![a-z0-9])|\b(\d{5,9})\b/g)];
 if(matches.every(m=>m[4])&&!/\b(ngan sach|tai chinh|gia|tam|duoi|tren|khoang|toi da|dong|combo)\b/.test(s))return null;
 if(!matches.length)return null;
 const value=([,a,u,b,raw])=>{
  if(raw)return +raw;
  const factor=['trieu','tr','cu'].includes(u)?1e6:['nghin','ngan','k'].includes(u)?1000:1;
  return Math.round((Number(a.replace(/[., ](?=\d{3}\b)/g,'').replace(',','.'))+Number('0.'+(b||0)))*factor);
 };
 const m=matches.at(-1),limit=value(m),prefix=s.slice(0,m.index);
 if(!Number.isSafeInteger(limit)||limit<=0)return null;
 const range=prefix.match(/(\d+(?:[.,]\d+)?)\s*(?:den|toi|-)\s*$/);
 const min=range?value(['',range[1],m[2]]):matches.length>1&&/\bden\b|\btoi\b|-/.test(prefix)?value(matches.at(-2)):0;
 const strict=/duoi|tro lai|do lai|quay dau|khong (?:duoc )?(?:qua|vuot)|toi da|chi co|khong them|khong co them/.test(s);
 const exclusive=/\bduoi\s*$/.test(prefix)&&!/khong duoi\s*$/.test(prefix);
 return {max:limit-Number(exclusive),min,flex:!strict&&/linh dong|co the them|nhinh hon|hon.*mot (?:chut|ti)|co the bu/.test(s),each:/moi (?:mon|cai|san pham)|tung mon/.test(s)};
}
const families=['ao so mi','so mi','ao polo','ao thun','ao phong','quan au','quan tay','quan jeans','quan jean','that lung','day nit','blazer','giay','ca vat','tat','cap','vay','son','kem chong nang','sua rua mat','serum','laptop','chuot','ban phim','tai nghe','dien thoai','op lung','ao','quan'];
const canonical=k=>({'so mi':'ao so mi','quan tay':'quan au','day nit':'that lung','quan jeans':'quan jean'}[k]||k);
export function classify(p){
 const name=clean(p.name);
 const tag=clean(p.description?.match(/^Nhóm: ([^\n]+)/iu)?.[1]);
 const group=canonical(tag||families.find(k=>has(name,k))||name.split(' ').slice(0,2).join(' '));
 const aliases=(p.description??'').match(/^(?:Tên gọi khác|Bí danh):\s*([^\n]+)/imu)?.[1].split(/[|;]/).map(clean).filter(Boolean)??[];
 return {...p,group,nameKey:name,aliases,root:group.startsWith('ao ')?'ao':group.startsWith('quan ')?'quan':group};
}
const reply=(text,state)=>({action:'reply',route:'private',reply:text,bundle:state});
// Preserve clause boundaries before folding words. A size belongs only to a
// uniquely identified line in the current cart, not every matching catalog SKU.
function sizeTokens(clause){
 return [...clause.matchAll(/\b(?:size|sz|co)\s*[:=]?\s*(xxxs|xxs|xs|s|m|l|xl|xxl|xxxl|\d{1,4}(?:\.\d{1,3})?\s*(?:cm|mm|kg|ml|cl|mg|g|l|oz|lb)|\d{2,3}(?![.\d]))\b|(?<![\w.])(\d{1,4}(?:\.\d{1,3})?\s*(?:cm|mm|kg|ml|cl|mg|g|l|oz|lb))\b/g)]
   .map(m=>({size:sizeKey(m[1]??m[2]),text:m[0]}));
}

function checkoutMatches(row,goods,exact,partial=[]){
 if(exact.length)return exact;
 const named=goods.filter(p=>has(row,p.nameKey)||p.aliases.includes(row));
 if(named.length)return named;
 if(partial.length)return partial;
 const grouped=goods.filter(p=>p.group!==p.root&&has(row,p.group));
 return grouped.length?grouped:goods.filter(p=>has(row,p.root));
}

function explicitSizeAnswers(text,products,defaultSku){
 const sizes=new Map(),conflicts=new Set();
 let present=false,unclear=false;
 const goods=products.map(classify);
 for(const clause of norm(text).split(/[,;\n]+|\b(?:con|va)\b/)){
  const row=clean(clause);
  const exact=goods.filter(p=>has(row,clean(p.sku)));
  const found=sizeTokens(clause).map(token=>token.size);
  if(!found.length&&exact.length===1){
   const suffix=row.slice(row.indexOf(clean(exact[0].sku))+clean(exact[0].sku).length).trim();
   const letter=/^(?:(?:thi|lay|cho|minh|toi|em|anh|chi|muon|chon) )*(xxxs|xxs|xs|s|m|l|xl|xxl|xxxl)(?: (?:nhe|nha|a))*$/.exec(suffix);
   if(letter)found.push(sizeKey(letter[1]));
  }
  const anonymous=(goods.length===1||!!defaultSku)&&/^(?:(?:lay|chon|cho|minh|toi|em|anh|chi) )*(?:(?:size|sz|co) )?(?:xxxs|xxs|xs|s|m|l|xl|xxl|xxxl|\d{2,3}|\d{1,4} ?(?:cm|mm|kg|ml))(?: (?:nhe|nha|a))*$/.test(row);
  if(anonymous&&!found.length)found.push(sizeKey(row.match(/\b(?:xxxs|xxs|xs|s|m|l|xl|xxl|xxxl|\d{2,3})\b/)?.[0]));
  if(!found.length){
   if(/\b(?:size|sz)\b/.test(row)){present=true;unclear=true;}
   continue;
  }
  present=true;
  const codeTokens=clause.match(/\b[a-z]{2,}[-_]?\d{2,}\b/g)??[];
  if(codeTokens.some(code=>!/^(?:size|sz|co)\d+$/.test(code)&&!goods.some(p=>norm(p.sku)===code))){
   unclear=true;continue;
  }
  const matched=checkoutMatches(row,goods,exact);
  const candidates=matched.length?matched:anonymous?goods.filter(p=>!defaultSku||p.sku===defaultSku):[];
  if(found.length!==1||candidates.length!==1){
   unclear=true;
   for(const p of candidates){sizes.delete(p.sku);conflicts.add(p.sku)}
   continue;
  }
  const sku=candidates[0].sku,size=found[0];
  if(conflicts.has(sku)||sizes.has(sku)&&sizes.get(sku)!==size){
   unclear=true;sizes.delete(sku);conflicts.add(sku);
  }else sizes.set(sku,size);
 }
 return {present,sizes,conflicts,unclear};
}

// Checkout was explicitly requested in an earlier turn. Always resolve the
// current size answer with the live catalog before counting another prompt.
// Never let a price/stock change, a question or an ambiguous answer create a draft.
export function resumeSizeCheckout(text,previous,products){
 const lines=selectedCart(previous);
 if(!lines||!previous.checkoutPending||/[?？]/.test(text)||
    /\b(?:khong|chua|dung|neu|huy|doi|them|bot|thay|tu van|goi y|bao gia|bao nhieu|ton kho|xem|khac|tru|tach|rieng|thoi|can nhac|phan van)\b/.test(clean(text)))return null;
 const goods=lines.map(l=>products.find(p=>p.sku===l.sku)).filter(Boolean);
 const missingSizes=lines.filter(line=>!line.size&&goods.find(p=>p.sku===line.sku)?.size_stock);
 const parsed=explicitSizeAnswers(text,goods,missingSizes.length===1?missingSizes[0].sku:undefined);
 // Short acknowledgements and unbound size answers still belong to this step.
 if(!parsed.present&&!/^(?:(?:da |vang |ok |uh |um )*(?:da|vang|ok|uh|um)|(?:size |sz |co )?(?:xxxs|xxs|xs|s|m|l|xl|xxl|xxxl|\d{2,3}))$/.test(clean(text)))return null;
 const missing=[],problems=[];
 const next=lines.map(l=>{
  const p=goods.find(p=>p.sku===l.sku);
  if(!p?.in_stock){missing.push(l.sku);problems.push(l.sku+' hiện không còn hàng.');return l}
  const want=parsed.conflicts.has(l.sku)?null:parsed.sizes.get(l.sku)??l.size;
  const size=parsed.conflicts.has(l.sku)?null:resolveSize(p,want);
  if((p.size_stock&&!size)||!sized(p,l.quantity,size)){
   missing.push(l.sku);
   if(want)problems.push(p.name+' không đủ hàng size '+want+'.');
   return {...l,size:null};
  }
  return {...l,size};
 });
 const progressed=next.some((line,index)=>parsed.sizes.has(line.sku)&&!lines[index].size&&!!line.size);
 const state={...previous,sets:[next],...(progressed?{prompt_count:0,prompt_key:'size_checkout'}:{})};
 if(missing.length||parsed.unclear||!parsed.present){
  const detail=missing.map(sku=>{
   const p=goods.find(p=>p.sku===sku);
   return p?p.name+' · '+stockText(p):sku;
  });
  return {...reply([problems.join(' '),'Bạn chọn size cho món còn thiếu nhé. Nếu chọn nhiều món, ghi tên món cạnh size giúp shop.',detail.join(' / ')].filter(Boolean).join(' '),state),
   cartNotice:true,promptKind:'size_checkout',progressed};
 }
 if(previous.flexOffer||!fits(next,previous.cap))
  return reply('Bộ này vượt mức ban đầu. Bạn cho shop biết ngân sách mới để kiểm tra trước khi đặt nhé.',{...state,checkoutPending:false});
 const checked=checkoutSelection(state,products);
 return checked.action==='buy'?{...checked,cartState:{...state,checkoutPending:false,prompt_count:0,prompt_key:undefined}}:checked;
}

const total=lines=>lines.reduce((s,l)=>s+l.price*l.quantity,0);
const fits=(lines,b)=>!b||(b.each?lines.every(l=>l.price<=b.max&&l.price>=b.min):total(lines)<=b.max&&total(lines)>=b.min);
const ordinal=s=>/\b(?:bo|set|combo|phuong an(?: pa)?|pa)\s*(?:thu |so )?(1|2|3|dau|mot|hai|ba)\b/.exec(s)?.[1];
const indexOf=s=>({dau:1,mot:1,hai:2,ba:3}[ordinal(s)]||Number(ordinal(s))||0);
const decline=s=>/khong (?:can |muon )?(?:mua |lay )?them|thoi khoi|dung goi y|khong nang cap/.test(s);
function options(doc){
 const field=(label,def)=>doc.split('\n').find(l=>l.startsWith('- '+label+': '))?.split(': ')[1]??def;
 return {mode:field('Chiến lược combo','Cân bằng'),limit:Math.min(3,parseInt(field('Số phương án','2'))||2),
 extra:Math.min(10,parseInt(field('Mức bù tối đa','10%'))||0),replace:field('Tìm mẫu thay thế','Có')==='Có',add:field('Gợi ý mua kèm','Có')==='Có'};
}
function requested(s,products){
 const keys=[...new Set([...families.map(canonical),...products.flatMap(p=>[p.group,p.root])])].sort((a,b)=>b.length-a.length);
 const found=[];
 let rest=' '+s.replace(/\bao blazer\b/g,'blazer').replace(/\b(?:size|sz|co) (?:[a-z]+|\d{1,3}(?:cm)?)\b/g,' ').replace(/\b(quan|quan au|giay|that lung) \d{2,3}\b/g,'$1').replace(/tat ca/g,'').replace(/\bso mi\b/g,'ao so mi').replace(/ao ao so mi/g,'ao so mi').replace(/quan tay/g,'quan au').replace(/day nit/g,'that lung')+' ';
 for(const key of keys){
  if(!key||!rest.includes(' '+key+' '))continue;
  const before=rest.slice(0,rest.indexOf(' '+key+' '));
  const quantity=Number(before.match(/(?:^| )(\d{1,2})(?: cai| chiec| doi)?$/)?.[1]??1);
  found.push({key,quantity});
  rest=rest.replaceAll(' '+key+' ',' ');
 }
 return found;
}
function recentBudget(history){
 return history.slice(-8).some(t=>(!t.created||t.created>Date.now()-1800000)&&budget(t.text));
}
function rank(lines,s){
 let score=0;
 for(const p of lines){
  for(const w of new Set(p.nameKey.split(' ')))if(has(s,w))score+=4;
  if(p.group==='ao so mi'&&/cong so|di lam/.test(s))score+=4;
  if(p.group==='ao so mi')score++;
  if(p.group==='ao so mi'&&has(p.nameKey,'trang')&&lines.some(x=>x.root==='quan'&&has(x.nameKey,'den')))score+=2;
  for(const other of lines)if(other!==p&&has(clean(p.description),other.nameKey))score+=2;
 }
 return score;
}
// Resolve an enumerated cart before recommendation. Previous offers may disambiguate
// a name, but may never supply a missing line, size or quantity.
// Keep only catalog identifiers, sizes and quantities for a pending choice.
// Each option replaces the ambiguous line. Nothing is appended to the basket.
function choiceQuote(sets,index,products,at=Date.now(),checkout=false){
 const rows=[],verified=[];
 const count=sets[0]?.length;
 if(!count||count>12||!Number.isInteger(index)||index<0||index>=count)return cartNotice('Bạn gửi lại mã từng món để shop kiểm tra nhé.');
 for(const set of sets){
  if(!Array.isArray(set)||set.length!==count||new Set(set.map(l=>l?.sku)).size!==count)continue;
  const fresh=[];
  for(const line of set){
   const p=products.find(p=>p.sku===line?.sku);
   if(!p?.in_stock||!Number.isSafeInteger(p.price)||p.price<=0||!Number.isInteger(line.quantity)||line.quantity<1||line.quantity>99||
    (line.size!=null&&(typeof line.size!=='string'||!/^[A-Z0-9.-]{1,16}$/.test(line.size)))||
    (p.size_stock&&!sized(p,line.quantity,line.size)))break;
   fresh.push({sku:p.sku,price:p.price,quantity:line.quantity,size:resolveSize(p,line.size)});
  }
  if(fresh.length!==count)continue;
  const pick=fresh[index],p=products.find(p=>p.sku===pick.sku);
  rows.push((rows.length+1)+'. '+p.name+' ('+p.sku+')'+(pick.size?' · size '+pick.size:'')+' → '+money(total(fresh)));
  verified.push(fresh);
 }
 if(!rows.length)return cartNotice('Danh sách vừa chọn không còn đủ hàng. Bạn gửi lại mã và size để shop kiểm tra nhé.');
 const fixed=verified[0].filter((_,i)=>i!==index).map(l=>l.quantity+' × '+l.sku+(l.size?' size '+l.size:'')).join(', ');
 const message=[fixed?'Các món đã rõ: '+fixed+'.':'','Tổng tiền hàng theo từng lựa chọn (chưa tính phí giao):',...rows,'Bạn chọn mẫu nào ạ? Gửi tên màu hoặc mã sản phẩm giúp shop nhé.'].filter(Boolean).join('\n');
 if(message.length>990)return cartNotice('Bạn gửi mã cụ thể của món thứ '+(index+1)+' để shop tính đúng tổng tiền nhé.');
 return {...reply(message,{sets:verified,pendingChoice:{index,at,checkout},stop:true,offered:true}),cartNotice:true,promptKind:'offer_choice'};
}

function resumeChoice(text,previous,products){
 const choice=previous?.pendingChoice,sets=previous?.sets;
 if(!choice||!Number.isFinite(choice.at)||Date.now()-choice.at>1800000||!Array.isArray(sets)||!sets.length||sets.length>6||/[?？]/.test(text))return null;
 const input=clean(text);
 if(text.includes('\n')||/\b(?:khong|huy|bo|doi|them|thay|bot|khoi|chua)\b/.test(input))return null;
 const refreshed=choiceQuote(sets,choice.index,products,choice.at,choice.checkout===true);
 const finish=(valid,original)=>{
  const lines=choice.checkout===true?original:valid;
  const state={sets:[lines],selected:1,cartAt:Date.now(),stop:true,cap:previous.cap};
  if(choice.checkout!==true)return cartTotal('tổng tiền',[],products,state);
  if(previous.cap&&!fits(valid,previous.cap)){
   const priced=cartTotal('tổng tiền',[],products,{...state,sets:[valid]});
   priced.reply='Tổng vượt ngân sách trước đó. '+priced.reply;
   return priced;
  }
  if(sizeTokens(norm(text)).length)return resumeSizeCheckout(text,{...state,checkoutPending:true},products)
   ??checkoutSelection(state,products);
  return checkoutSelection(state,products);
 };
 const count=totalQuestion.exec(input);
 if(count&&count[1]&&Number(count[1])!==sets[0]?.length)return cartNotice('Số món đã thay đổi. Bạn gửi lại danh sách cần tính nhé.');
 const number=/^(?:chon |lay |mau |so thu tu |so |phuong an |pa *)?([1-6])$/.exec(input);
 if(number&&sets[Number(number[1])-1]){
  const pick=sets[Number(number[1])-1][choice.index];
  const valid=refreshed.bundle?.sets.find(set=>set[choice.index].sku===pick.sku);
  return valid?finish(valid,sets[Number(number[1])-1]):cartNotice('Mẫu vừa chọn đã hết hàng.');
 }
 const label=sizeTokens(norm(text)).reduce((value,token)=>value.replace(clean(token.text),' '),input).trim().replace(/^(?:(?:toi|em|minh|anh|chi|chon|lay|chot|mau|ma|cai|quan|au|ao) )+/,'').replace(/ (?:nhe|a|nha)$/,'');
 const matches=sets.filter(set=>{
  const p=products.find(p=>p.sku===set?.[choice.index]?.sku);
  return p&&label&&(clean(p.sku)===label||has(clean(p.name),label)||classify(p).aliases.includes(label));
 });
 if(matches.length===1){
  const valid=refreshed.bundle?.sets.find(set=>set[choice.index].sku===matches[0][choice.index].sku);
  if(!valid)return cartNotice('Mẫu vừa chọn không còn đủ hàng. Shop cần kiểm tra lại size trước khi báo giá.');
  return finish(valid,matches[0]);
 }
 if(count||matches.length||/\b(?:chot|lay|mua|chon|tinh lai|bao gia|tong tien)\b/.test(input)){
  if(!refreshed.bundle)return refreshed;
  refreshed.reply='Bạn chọn bằng số thứ tự giúp shop nhé.\n'+refreshed.reply;
  return refreshed;
 }
 return null;
}

const cartNotice=message=>({...reply(message),cartNotice:true});

// A selected cart is a customer selection, never a recommendation or a model draft.
// The envelope travels in the existing per-sender bundle_quote JSON.
export function selectedCart(state){
 if(!state?.cartAt||Date.now()-state.cartAt>1800000||state.pendingChoice||
    state.selected!==1||state.sets?.length!==1)return null;
 const lines=state.sets[0];
 return Array.isArray(lines)&&lines.length&&lines.length<=12&&
   lines.every(l=>l&&typeof l.sku==='string'&&Number.isInteger(l.quantity)&&l.quantity>0&&l.quantity<=99&&
    Number.isSafeInteger(l.price)&&l.price>0)&&new Set(lines.map(l=>l.sku)).size===lines.length?lines:null;
}

export function checkoutSelection(state,products,count){
 const lines=selectedCart(state);
 if(!lines)return cartNotice('Shop chưa có giỏ đã chọn. Mình muốn lấy những mẫu nào ạ?');
 const units=lines.reduce((n,l)=>n+l.quantity,0);
 if(count!=null&&count!==units)return {...cartNotice('Giỏ hiện có '+units+' món. Bạn muốn thay đổi món nào ạ?'),cartState:state};
 const items=[];
 for(const l of lines){
  const p=products.find(p=>p.sku===l.sku);
  if(!p?.in_stock)return {...cartNotice((p?.name??l.name??l.sku)+' hiện không còn hàng. Bạn muốn bỏ món này hay chọn mẫu khác ạ?'),cartState:state};
  if(p.size_stock&&!l.size)return {...cartNotice('Bạn chọn size cho '+p.name+' giúp shop nhé. '+stockText(p)),
    bundle:{...state,checkoutPending:true},promptKind:'size_checkout',progressed:!state.checkoutPending};
  if(!sized(p,l.quantity,l.size))return {...cartNotice(p.name+' không đủ hàng size '+l.size+'. Bạn chọn size khác nhé. '+stockText(p)),bundle:{...state,checkoutPending:true,sets:[lines.map(row=>row.sku===l.sku?{...row,size:null}:row)]},promptKind:'size_checkout'};
  if(p.price!==l.price){
   const fresh=cartTotal('tổng tiền',[],products,state);
   fresh.reply='Giá vừa thay đổi. Bạn xem lại trước khi đặt nhé.\n'+fresh.reply;
   return fresh;
  }
  items.push({sku:l.sku,size:l.size,quantity:l.quantity,quotedPrice:l.price});
 }
 return {action:'buy',bundleOrder:true,items};
}

// A bare list with sizes is a quote, never an authorization to place an order.
const countValue=t=>/^\d+$/.test(t)?Number(t):['','mot','hai','ba','bon','nam','sau','bay','tam','chin','muoi'].indexOf(t);
const sizedRow=t=>/\b(?:size|sz|co) [a-z0-9]+$/.test(clean(t));

// Recover a split list only for a fresh quote. A model reply is never a product line.
function recentList(history,expected){
 const rows=[];
 for(const turn of history.slice(-24).reverse()){
  if(!turn.created||Date.now()-turn.created>600000||turn.role==='staff')break;
  if(turn.text){
   const block=turn.text.split(/[\n;]+/).map(t=>t.trim()).filter(Boolean);
   if(!rows.length&&expected&&block.length===1&&Number(itemCount.exec(clean(block[0]))?.[1])===expected)continue;
   if(!block.every(sizedRow))break;
   rows.unshift(...block);
  }
  if(rows.length>12)return [];
 }
 return rows;
}
function parseSelection(text){
 const rows=text.split(/[\n;]+/).map(t=>t.trim()).filter(Boolean);
 const labels=rows.map(clean);
 const affirm=/^(?:da|vang|ok|dung|dung vay|dung roi|chinh xac)(?: a)?$/;
 const wants=/^(?:(?:da|vang|ok|dung vay|dung roi) )?(?:(?:toi|minh|em|anh|chi) )?(?:(?:muon|chi) )*(?:lay|chot|mua|dat hang)(?: cho (?:toi|em|anh|chi|minh))? (?:(\d{1,2}|mot|hai|ba|bon|nam|sau|bay|tam|chin|muoi) )?(?:cai|mon|san pham|mau|sp|bo|set|combo|gio hang)(?: nay| do| tren| vua roi| kia)?(?: thoi| nhe| nha| a)*$/;
 const rest=labels.filter(t=>!affirm.test(t));
 // Parse the entire customer turn before treating numeric rows as product lines.
 const utterance=rest.join(' ').trim();
 const purchase=wants.exec(utterance);
 const commit=/^(?:vay )?(?:(?:toi|em|anh|chi|minh) )?(?:chot(?: don)?|len don|dat don)(?: (?:giup|cho) (?:toi|em|anh|chi|minh))?(?: di| nhe| nha| a)*$/;
 return {rows,labels,rest,utterance,purchase,commit,wants,affirm};
}
export function selectedPurchase(text){
 if(/[?？]/.test(text))return null;
 const {purchase,commit,utterance}=parseSelection(text);
 if(!purchase&&!commit.test(utterance)&&! /^(?:ok |vay )?(?:chot|len don|dat don|lay|mua)(?: (?:cho|giup) (?:toi|minh|em|anh|chi))? (?:nguyen set|nguyen bo|toan bo|ca gio|ca set|tat ca|het)(?: vua bao| vua chon| nay| do)?(?: di| nhe| nha| a)*$/.test(utterance))return null;
 return {count:purchase?.[1]?countValue(purchase[1]):undefined};
}
function selectionTurn(text,products,previous,history){
 const {rows,labels,rest,utterance,purchase,commit,wants,affirm}=parseSelection(text);
 if(selectedCart(previous)&&selectedPurchase(text))
  return checkoutSelection(previous,products,selectedPurchase(text).count);
 if(rest.length===1&&itemCount.test(utterance)&&selectedCart(previous)){
  const n=Number(itemCount.exec(utterance)[1]);
  const units=selectedCart(previous).reduce((sum,l)=>sum+l.quantity,0);
  return {...cartNotice(n===units?'Mình muốn đặt '+n+' món vừa báo giá luôn ạ?':'Giỏ đang có '+units+' món. Mình muốn thay đổi món nào ạ?'),cartState:previous};
 }
 if(purchase&&!/[?？]/.test(text)&&(purchase[1]||selectedCart(previous))){
  const count=purchase[1]?countValue(purchase[1]):undefined;
  if(previous?.pendingChoice&&Date.now()-previous.pendingChoice.at>1800000)return cartNotice('Danh sách cũ đã hết hạn. Mình chọn lại mẫu nào ạ?');
  if(previous?.pendingChoice)return resumeChoice(text,previous,products)??cartNotice('Bạn muốn chọn mẫu số mấy ạ?');
  if(!previous&&count&&history.length){
   const recent=recentList(history,count);
   if(recent.length===count)return selectionTurn([...recent,count+' món này'].join('\n'),products,null,[])??cartNotice('Bạn xác nhận mẫu muốn đặt giúp shop nhé.');
  }
  return checkoutSelection(previous,products,count);
 }
 if(rows.length&&!rest.length&&selectedCart(previous))return reply('Shop đã ghi nhận lựa chọn. Mình muốn đặt các món này luôn hay cần xem thêm thông tin ạ?',previous);
 const sizes=rows.filter(sizedRow);
 const declared=labels.map(t=>itemCount.exec(t)?.[1]??totalQuestion.exec(t)?.[1]??wants.exec(t)?.[1]).filter(Boolean).map(countValue);
 if(history.length&&declared.length&&sizes.length<declared[0]&&labels.every((t,i)=>sizedRow(rows[i])||itemCount.test(t)||totalQuestion.test(t))){
  const recent=recentList(history);
  if(recent.length&&recent.length+sizes.length===declared[0])
   return selectionTurn([...recent,...rows].join('\n'),products,previous,[]);
 }
 if(sizes.some(t=>/\b(?:chot|lay|mua|dat hang) .*?\d+ /.test(clean(t))))return null;
 if(!sizes.length||/[?？]/.test(text))return null;
 if(!labels.some(t=>itemCount.test(t))&&sizes.every(t=>/^(?:(?:voi|va) )?\d+ /.test(clean(t))))return null;
 if(!rows.every((t,i)=>sizes.includes(t)||itemCount.test(labels[i])||totalQuestion.test(labels[i])||affirm.test(labels[i])||wants.test(labels[i])))return null;
 if(sizes.length<2&&!labels.some(t=>itemCount.test(t)||totalQuestion.test(t)))return null;
 const lines=sizes.map(t=>/^(?:(?:voi|va) )?\d+ /.test(clean(t))?norm(t).replace(/^(?:voi|va) /,''): '1 '+t);
 const units=lines.reduce((n,t)=>n+Number(clean(t).split(' ')[0]),0);
 if(declared.some(n=>n!==units))return cartNotice('Shop đọc được '+units+' món. Bạn kiểm tra giúp số lượng muốn lấy nhé.');
 return cartTotal([...lines,'tổng tiền'].join('\n'),[],products,previous);
}

const listedPurchase=/^(?:(?:da|vay|ok|shop oi) )*(?:(?:em|anh|chi|minh|toi) )?(?:(?:muon|chi|xin) )*(?:dat (?:hang|don|mua)|len don|chot|lay|mua|dat)\b(?: (?:cho|giup))?(?: (?:em|anh|chi|minh|toi))?(?: (?:dung|chi))?/;
export function checkoutCartReference(text,products,previous){
 const lines=selectedCart(previous);
 if(!lines||/[?？|\n;]/.test(text))return null;
 const raw=norm(text).trim();
 const head=listedPurchase.exec(raw);
 if(!head)return null;
 const input=raw.slice(head[0].length).trim();
 const tokens=sizeTokens(input);
 const reference=clean(tokens.reduce((value,token)=>value.replace(token.text,' '),input))
  .replace(/ (?:di|nhe|nha|a)$/,'');
 const generic=/^(?:cai|mau|chiec|mon) (?:nay|do|kia|vua chon)$/.test(reference);
 const match=/^(?:cai |mau |chiec )?(.+?) (?:do|nay|luc nay|vua chon|vua roi)$/.exec(reference);
 if(!generic&&(!match||/\b(?:khong|chua|neu|hoi|xem|them|doi|bot|thay|gia|bao nhieu|het|con|tu van|goi y|size|sz|co)\b/.test(match[1])))return null;
 const goods=products.filter(p=>lines.some(l=>l.sku===p.sku)).map(classify);
 const name=match?.[1]??'';
 const words=name.split(' ');
 const candidates=goods.filter(p=>generic||p.nameKey===name||p.aliases.includes(name)||
  words.every(word=>p.nameKey.split(' ').includes(word)));
 if(!candidates.length)return null;
 if(candidates.length>1||new Set(tokens.map(token=>token.size)).size>1){
  return {...cartNotice('Bạn chọn giúp shop tên mẫu và size muốn lấy nhé. '+candidates.map(p=>p.name).join(' / ')),cartState:previous};
 }
 const product=candidates[0],line=lines.find(l=>l.sku===product.sku);
 const next={...line,size:tokens[0]?.size??line.size};
 const state={...previous,sets:[[next]],selected:1,stop:true};
 if(!fits([next],previous.cap))return {...cartNotice('Lựa chọn này chưa khớp ngân sách đã đặt. Bạn xác nhận lại giúp shop nhé.'),cartState:previous};
 return checkoutSelection(state,products);
}

export const hasListedPurchase=text=>text.split('\n').some(line=>listedPurchase.test(clean(line)));

export function listedCart(text,products,previous,quoteOnly=false,resolveChoices=true){
 const goods=products.map(classify);
 const raw=norm(text).replace(/[\u200b-\u200d\ufeff]/g,'').trim();
 // Treat purchase instructions, item rows and the declared count separately.
 // Never resolve a correction by filling missing items from an old offer.

 const counted=/^(\d{1,2}|mot|hai|ba|bon|nam|sau|bay|tam|chin|muoi) (?:san pham|mon|cai|mau|sp|thu)(?: (?:kia|tren|nay|do|vua roi|sau|thoi|nhe|nha|a))*$/;
 const parts=[],other=[],counts=[];
 let explicit=false;
 for(const fragment of raw.split(/(?:[\n;]+|,\s*(?=(?:va |voi )?\d+\s)|\s+(?:va|voi|\+)\s+(?=\d+\s))/)){
  let row=fragment.trim().replace(/^(?:voi|va|\+)\s+(?=\d+\s)/,'');
  if(!row)continue;
  const line=clean(row);
  const head=listedPurchase.exec(clean(row.replace(/^khong\s*[,!:.–-]\s*/,'')));
  if(head&&!/^khong\s+(?:chot|muon|mua|lay|dat)/.test(row)){
   const tail=head.input.slice(head[0].length).trim();
   const count=counted.exec(tail);
   if(count){
    counts.push(countValue(count[1]));
    explicit=true;
    continue;
   }
   if(/^(?:(?:bo|set|combo|don|cac mon|nhung mon|phuong an)(?: (?:nay|do|sau|tren|so [123]|[123]))?)?(?: nhe| nha| a)?$/.test(tail)){
    explicit=true;
    continue;
   }
   if(/^\d+ /.test(tail)&&!/^khong\b/.test(line)){
    row=row.slice(row.search(/\d/));
    explicit=true;
   }else if(raw===fragment&&!quoteOnly&&!/[?？|]/.test(text)&&
       !/\b(?:con khong|con hang|bao nhieu|gia|hoi|tu van|goi y|xem|neu|chua|khong|them|doi|bot|thay)\b/.test(tail)&&
       goods.some(p=>has(tail,p.group)||has(tail,p.nameKey)||has(tail,clean(p.sku))||
        p.aliases.some(alias=>has(tail,alias)))){
    row='1 '+row.replace(listedPurchase,'').trim();
    explicit=true;
   }
  }
  if(itemCount.test(line)){
    counts.push(Number(itemCount.exec(line)[1]));
    continue;
  }
  if(/^\d+\s/.test(row))parts.push(row);
  else if(!/^(?:shop oi|da|ok|nhe|cam on shop)$/.test(line))other.push(line);
 }
 const sizeRows=parts.filter(x=>/\b(?:size|sz|co)\s*[:=]?\s*[a-z0-9]/.test(x));
 const clarify=cartNotice;
 const askList=()=>clarify('Bạn gửi giúp shop danh sách chính xác các món cần chốt, kèm số lượng và size nếu có nhé.');
 if(!parts.length){
  if(counts.length)return cartNotice('Bạn muốn lấy những mẫu nào trong danh sách ạ?');
  return null;
 }
 if(!quoteOnly&&!explicit&&!sizeRows.length)return null;
 if(!quoteOnly&&!explicit&&parts.length===1&&!previous?.sets?.length)return null;
 if(/[?？|]/.test(raw)||other.length||/\b(?:khong|chua|ko|huy|neu|tham khao|can nhac|doi tra|hoi thu|hay la|hoac|so sanh)\b/.test(clean(parts.join(' ')))){
  if(!explicit&&/\b(?:tu van|goi y|ngan sach)\b/.test(clean(raw)))return null;
  return askList();
 }
 if(!quoteOnly&&!explicit&&parts.length===1)return clarify('Bạn muốn chỉ lấy món vừa gửi hay đang bổ sung size cho một món trong bộ ạ?');
 if(counts.some(n=>n!==parts.length))return clarify('Shop nhận được '+parts.length+' dòng sản phẩm. Bạn kiểm tra lại số món muốn chốt giúp shop nhé.');
 if(parts.length>12)return clarify('Shop hỗ trợ tối đa 12 mã mỗi đơn. Bạn tách danh sách giúp shop nhé.');
 const sets=Array.isArray(previous?.sets)?previous.sets:[];
 const priorSet=sets[(previous?.selected??(sets.length===1?1:0))-1];
 const selected=Array.isArray(priorSet)?priorSet.filter(l=>l?.sku):[];
 const items=[];
 const key=v=>clean(v).replace(/^ao blazer\b/,'blazer').replace(/^quan tay\b/,'quan au');
 for(const [index,part] of parts.entries()){
  const row=part.replace(/\s+(?:nhe|nha|a)[.!]*$/,'').replace(/[.!]+$/,'');
  const parsed=/^([1-9]\d?)\s+(?:(?:cai|chiec|doi)\s+)?(.+)$/.exec(row);
  if(!parsed)return askList();
  const [,count,label]=parsed;
  const quantity=Number(count);
  const tokens=sizeTokens(label);
  if(new Set(tokens.map(token=>token.size)).size>1)return askList();
  const name=key(tokens.reduce((value,token)=>value.replace(token.text,' '),label))
    .replace(/\b(?:thi|lay|cho|minh|toi|em|anh|chi|muon|chon|ma)\b/g,' ').replace(/ +/g,' ').trim();
  const exact=goods.filter(p=>has(name,clean(p.sku)));
  if((name.match(/\b[a-z]{2,}[-_]?\d{2,}\b/g)??[]).some(code=>!exact.some(p=>norm(p.sku)===code)))return clarify('Shop chưa tìm thấy mã ở dòng '+(index+1)+'. Bạn kiểm tra lại mã nhé.');
  const partial=goods.filter(p=>{
    const words=key(p.name).split(' ');
    let pos=-1;
    return name&&name.split(' ').every(t=>(pos=words.indexOf(t,pos+1))>=0);
  });
  // Natural phrasing can reverse modifiers (e.g. “tay dài” vs “dài tay”).
  // Require every customer token within the same catalog name before falling back to the category.
  const reordered=partial.length?partial:goods.filter(p=>{
   const words=key(p.name).split(' ');
   return name&&name.split(' ').every(word=>words.includes(word));
  });
  let candidates=checkoutMatches(name,goods,exact,reordered);
  let size=tokens[0]?.size??(exact.length===1?explicitSizeAnswers(label,exact).sizes.get(exact[0].sku):undefined);
  if(candidates.length>1){
   const prior=candidates.filter(p=>selected.some(l=>l.sku===p.sku));
   if(prior.length===1)candidates=prior;
  }
  if(candidates.length>1){
   const available=candidates.filter(p=>p.in_stock&&(!p.size_stock||sized(p,quantity,size)));
   if(!available.length)return clarify('Không có mẫu phù hợp còn đủ hàng ở dòng '+(index+1)+'. Bạn kiểm tra lại size nhé.');
   if(resolveChoices&&available.length<=6){
    const choices=[];
    for(const candidate of available){
     const rows=parts.slice();
     rows[index]=quantity+' '+candidate.sku+(size?' size '+size:'');
     const parsed=listedCart(rows.join('\n'),products,previous,true,false);
     if(parsed?.action!=='quote')return parsed??askList();
     choices.push(parsed.items);
    }
    const offer=choiceQuote(choices,index,products,Date.now(),!quoteOnly&&explicit);
    if(offer.bundle&&previous?.cap)offer.bundle.cap=previous.cap;
    return offer;
   }
   return clarify('Bạn muốn chọn mẫu nào ở dòng '+(index+1)+'? '+available.slice(0,5).map(p=>p.name+' ('+p.sku+')').join(', '));
  }
  if(candidates.length===1&&explicit&&!exact.length&&
     !has(name,candidates[0].nameKey)&&!candidates[0].aliases.includes(name)&&!reordered.includes(candidates[0])){
   return clarify('Bạn xác nhận giúp shop mẫu '+candidates[0].name+' hay mẫu khác nhé.');
  }
  if(!candidates.length)return clarify('Shop chưa tìm thấy mẫu ở dòng '+(index+1)+'. Bạn cho shop biết tên mẫu hoặc màu để kiểm tra nhé.');
  const p=candidates[0];
  if(!size&&/\b(?:size|sz|co)\b/.test(label))return clarify('Bạn chọn size cho '+p.name+' giúp shop nhé. '+stockText(p));
  size??=selectedCart(previous)?.find(line=>line.sku===p.sku)?.size;
  if(items.some(i=>i.sku===p.sku))return clarify('Mã '+p.sku+' xuất hiện nhiều lần. Bạn xác nhận lại số lượng và size giúp shop nhé.');
  if(!quoteOnly&&!size&&!explicit)return clarify('Bạn xác nhận giúp shop mã và số lượng từng món muốn đặt nhé.');
  if(!p.in_stock||p.size_stock&&!sized(p,quantity,size))return clarify(p.sku+' không đủ hàng'+(size?' size '+size:'')+'. '+stockText(p));
  items.push({sku:p.sku,quantity,size:!size&&p.size_stock&&!quoteOnly?null:resolveSize(p,size),quotedPrice:p.price});
 }
 const lines=items.map(l=>({...l,price:l.quotedPrice}));
 if(quoteOnly)return {action:'quote',items};
 const missing=lines.filter(l=>!l.size&&products.find(p=>p.sku===l.sku)?.size_stock);
 if(missing.length){
  const state={sets:[lines],selected:1,cartAt:Date.now(),checkoutPending:true,cap:previous?.cap};
  return {...clarify('Bạn chọn size giúp shop trước khi chốt nhé. '+missing.map(l=>{const p=products.find(p=>p.sku===l.sku);return p.name+' · '+stockText(p);}).join(' / ')),
   bundle:state,promptKind:'size_checkout',progressed:!previous?.checkoutPending};
 }

 const changed=items.some(i=>selected.some(l=>l.sku===i.sku&&l.price!==i.quotedPrice));
 if(changed||previous?.cap&&(previous.cap.each?lines.some(l=>l.price>previous.cap.max):total(lines)>previous.cap.max)){
  return reply((changed?'Giá đã thay đổi. ':'Tổng vượt ngân sách trước đó. ')+lines.map(l=>l.quantity+' × '+l.sku+(l.size?' size '+l.size:'')).join(', ')+'. Tiền hàng '+money(total(lines))+'. Bạn xác nhận lại lựa chọn giúp shop nhé.',
   {sets:[lines],stop:true,offered:true,selected:1,cap:previous?.cap});
 }
 return {action:'buy',listedCart:true,items};
}

// A total request is read-only. Resolve the latest contiguous customer list,
// never a subset guessed from an older recommendation.
const itemCount=/^(\d{1,2}) (?:san pham|cai|mon|mau|sp)(?: nay| do| tren| kia)?$/;
const totalQuestion=/^(?:(?:tinh )?tong(?: tien)? )?(?:(\d{1,2}) (?:san pham|cai|mon|mau|sp)(?: nay| do| tren| kia)? )?(?:gia bao tien|gia bao nhieu|bao nhieu tien|bao nhieu|bao tien|het bao nhieu|tong cua toi|tong la may|tong(?: cong)?(?: tien)?|tinh tong(?: tien)?|tong gia|tinh tien)(?: la)?(?: bao nhieu| bao tien)?(?: tien)?(?: cho (?:toi|minh|em|anh|chi))?(?: voi| nhe| vay| a)?$/;
function cartTotal(text,history,products,previous){
 const split=t=>norm(t).split(/[\n;,]+/).map(x=>x.trim()).filter(Boolean);
 const current=split(text);
 if(!current.some(t=>totalQuestion.test(clean(t))))return null;
 const lines=[],counts=[];
 const ask=()=>cartNotice('Bạn xác nhận giúp shop tên hoặc mã từng món và số lượng để tính đúng tổng tiền nhé.');
 const item=t=>/^(?:(?:voi|va) )?\d+\s+/.test(t);
 function collect(t){
  const m=totalQuestion.exec(clean(t))||itemCount.exec(clean(t));
  if(m){if(m[1])counts.push(+m[1]);return true}
  if(!item(t))return false;
  lines.push(t);return true;
 }
 if(!current.every(collect))return partsLookLikeCart()?ask():null;
 function partsLookLikeCart(){return current.some(t=>item(t)&&!totalQuestion.test(clean(t)))}
 if(!lines.length){
  const recent=[];
  for(const turn of history.slice(-16).reverse()){
   if(turn.created&&Date.now()-turn.created>1800000)break;
   if(turn.reply||!turn.text)break;
   const block=split(turn.text);
   if(!block.every(t=>totalQuestion.test(clean(t))||itemCount.test(clean(t))||item(t))){if(!recent.length)return ask();break;}
   recent.unshift(...block);
  }
  recent.forEach(collect);
 }
 if(counts.some(n=>n!==counts[0]))return ask();
 if(lines.length){
  if(counts.some(n=>n!==lines.length))return ask();
  const parsed=listedCart(lines.join('\n'),products,previous,true);
  if(parsed?.action!=='quote')return parsed??ask();
  return quote(parsed.items);
 }
 const sets=previous?.sets;
 const selected=Array.isArray(sets)&&sets[(previous.selected??(sets.length===1?1:0))-1];
 if(!Array.isArray(selected)||!selected.length||selected.length>12||counts.some(n=>n!==selected.reduce((sum,l)=>sum+l?.quantity,0)))return ask();
 return quote(selected,!!previous.selected);

 function quote(items,confirmed=true){
  const details=[],snapshot=[];
  for(const line of items){
   const p=products.find(p=>p.sku===line?.sku);
   const qty=line?.quantity;
   if(!p||!Number.isInteger(qty)||qty<1||qty>99||!Number.isSafeInteger(p.price)||p.price<=0)return ask();
   if(!p.in_stock||p.size_stock&&!sized(p,qty,line.size))return reply(p.sku+' không đủ hàng theo yêu cầu. '+stockText(p));
   const size=resolveSize(p,line.size);
   snapshot.push({sku:p.sku,name:p.name,price:p.price,quantity:qty,size});
   details.push(qty+' × '+p.name+' ('+p.sku+')'+(size?' · size '+size:'')+' · '+money(qty*p.price));
  }
  const body=details.join('\n')+'\nTổng tiền hàng '+money(total(snapshot))+'.\nChưa gồm phí giao hàng.';
  if(body.length>920)return ask();
  return {...reply(body,{sets:[snapshot],...(confirmed?{cartAt:Date.now(),selected:1}:{}),stop:true,offered:true,cap:previous?.cap}),cartTotal:true};
 }
}

export async function advise({text,history=[],products,previous,guide='',infer}){
 const s=clean(String(text).replace(/(?<!\p{L})(?:vậy|cấp|tắt|tất cả|tất nhiên|đôi khi)(?!\p{L})/giu,' ')).replace(/\bso mi\b/g,'ao so mi').replace(/ao ao so mi/g,'ao so mi').replace(/quan tay/g,'quan au').replace(/day nit/g,'that lung'),cfg=options(guide);
 if(!s)return null;
 // Handle pasted shop lines before the generic name parser. Never import prices.
 if(/(?:^|\s)\d+\s*×/u.test(text)){
  const rows=text.trim().split(/\n+/).map(s=>s.trim());
  const buy=/^(?:tôi muốn mua|mình muốn mua|mua|chốt|lấy)\s+/iu.test(rows[0]);
  rows[0]=rows[0].replace(/^(?:tôi muốn mua|mình muốn mua|mua|chốt|lấy)\s+/iu,'');
  const lines=[];
  for(const row of rows){
   if(row==='Chưa gồm phí giao hàng.'||/^Tổng tiền hàng [\d.]+đ\.?$|^Phí giao [\d.]+đ · Tổng [\d.]+đ\.?$/iu.test(row))continue;
   const m=/^([1-9]\d?)\s*×\s*(.+?)(?:\s+\(([a-z0-9_-]+)\))?(?:\s*·\s*size\s+([\w.-]+))?(?:\s*·\s*([\d.]+)đ)?$/iu.exec(row);
   if(!m)return cartNotice('Bạn muốn chỉnh lại danh sách hay xem tổng tiền của các món vừa gửi ạ?');
   const found=products.filter(p=>clean(p.name)===clean(m[2])&&(!m[3]||p.sku.toUpperCase()===m[3].toUpperCase()));
   if(found.length!==1)return cartNotice('Bạn kiểm tra lại tên và mã của '+m[2]+' giúp shop nhé.');
   const p=found[0],prior=selectedCart(previous)?.find(l=>l.sku===p.sku);
   const size=m[4]||prior?.size;
   if(m[5]&&Number(m[5].replaceAll('.',''))!==p.price*Number(m[1]))return cartNotice('Giá '+p.sku+' khác danh mục. Bạn yêu cầu shop báo giá mới nhé.');
   lines.push({sku:p.sku,price:p.price,size,quantity:Number(m[1])});
  }
  if(lines.length){
   const state={cartAt:Date.now(),selected:1,sets:[lines],stop:true,offered:true};
   if(!selectedCart(state))return cartNotice('Bạn kiểm tra lại mã trùng và số lượng từng món nhé.');
   const checked=checkoutSelection(state,products);
   if(checked.action!=='buy')return checked;
   if(buy)return {...checked,listedCart:true};
   return cartTotal('tổng tiền',[],products,state);
  }
 }
 // Recover only the old, explicit clarification boundary. Never replay a checkout.
 if(!previous&&history.length&&s.split(' ').length<=6&&!text.includes('\n')){
  const last=history.findLastIndex(r=>r.reply);
  const prompt=history[last];
  if(prompt?.role==='agent'&&prompt.created>=Date.now()-1800000&&
     /^Bạn cho shop xin mã sản phẩm ở dòng \d+ để lấy đúng mẫu nhé[.]?$/.test(prompt.reply)){
   const turns=last===history.length-1?history.slice(0,last):history.slice(last+1);
   const old=cartTotal('tổng tiền',turns,products,null);
   if(old?.bundle?.pendingChoice){
    const recovered=resumeChoice(text,old.bundle,products);
    if(recovered)return recovered;
   }
  }
 }
 if(previous?.cartAt&&!selectedCart(previous))previous=null;
 if(previous?.reset)history=[];
 const referenced=checkoutCartReference(text,products,previous);
 if(referenced)return referenced;
 const sizeCheckout=resumeSizeCheckout(text,previous,products);
 if(sizeCheckout)return sizeCheckout;
 const selection=selectionTurn(text,products,previous,history);
 if(selection)return selection;
 const choice=resumeChoice(text,previous,products);
 if(choice)return choice;
 if(previous?.pendingChoice&&!indexOf(s))previous=null;
 const bill=cartTotal(text,history,products,previous);
 if(bill)return bill;
 const listed=listedCart(text,products,previous);
 if(listed)return listed;
 const b=budget(text);
 const sizeQuery=/\b(?:size|sz|co)\s*(?:xxxs|xxs|xs|s|m|l|xl|xxl|xxxl|[0-9]{2,3}(?:cm)?)\b/.test(s);
 const lookup=products.filter(p=>p.size_stock&&has(s,clean(p.sku)));
 if(lookup.length===1&&!b&&!/combo|phoi do|chot|dat mua|phuong an/.test(s)&&!previous?.selected&&/\b(?:con|het|size|sz|ton kho)\b/.test(s)){
   const p=lookup[0];
   return reply(p.name+' ('+p.sku+') · '+stockText(p)+'. Giá '+money(p.price)+'.');
 }
 if(cfg.mode==='Tắt')return null;
 const valid=Array.isArray(previous?.sets)&&previous.sets.length>0&&previous.sets.length<=3&&previous.sets.every(set=>Array.isArray(set)&&set.length>0&&set.length<=8&&set.every(l=>l&&typeof l.sku==='string'&&Number.isInteger(l.quantity)&&l.quantity>=1&&l.quantity<=99));
 const last=valid?previous:null;
 const n=indexOf(s);
 const explicitBuy=/\b(?:chot|lay|mua|dat)\b/.test(s)&&!/\b(?:khong|chua|dung|neu|huy|doi|them|bot|thay|tu van|goi y)\b/.test(s)&&!/[?？]/.test(text);
 const buy=(explicitBuy&&((!!n&&/\b(?:chot|mua|dat|lay)(?: (?:cho|giup|toi|minh|em|anh|chi)){0,3} (?:phuong an|pa|bo|set|combo)|\b(?:phuong an(?: pa)?|pa)\s*(?:so )?[1-3] (?:chot|mua|dat)\b/.test(s))||/^(?:ok )?(?:chot|lay|mua|dat)(?: cho)?(?: anh| em| minh| toi)? (?:bo|set|combo|phuong an)(?: (?:thu |so )?(?:[123]|dau tien|dau|mot|hai|ba|nay|do|vua roi))?(?: di| nhe| nha| a)?$/.test(s)))||
  (!!last?.checkoutPending&&sizeQuery&&!/[?？]/.test(text)&&!/\b(?:khong|chua|doi|them|bot|thay|huy)\b/.test(s));
 const follow=last&&(n||buy||sizeQuery&&!b&&!/combo moi/.test(s)||/^(?:ben )?shop co khong$/.test(s)||b&&/ngan sach moi|tang len|nang len/.test(s)||decline(s)||/\b(?:them|bo |doi |bot |thay |van duoi|tinh lai|tong |set nay|combo nay|re hon|con duoi)/.test(s));
 // A checkout reference that needs interpretation is not a new combo request.
 if(selectedCart(previous)&&!follow&&/\b(?:len don|chot|dat hang|lay|mua)\b/.test(s)&&!b&&!/\b(?:tu van|goi y|phoi do)\b/.test(s))return null;
 const trigger=buy||n||/\b(?:combo|set|phoi do|ngan sach|tai chinh|ca bo|nguyen bo|tron bo|mot bo|tu van.*(?: voi | va )|ao quan|quan ao.*that lung)\b/.test(s);
 if(!follow&&!trigger&&!b&&!sizeQuery)return null;
 if(!follow&&!b&&!sizeQuery&&!/combo|set|phoi|tu van|ngan sach|tai chinh|tron bo|mot bo/.test(s)&&!buy&&!n&&!recentBudget(history))return null;
 if(/\b(?:khong mua|huy bo|thoi khong lay)\b/.test(s)&&!decline(s))return null;
 if(!follow&&!trigger&&b&&/^(?:0|84)\d{8,10}$/.test(s))return null;
 if(!trigger&&!follow&&/don hang|thanh toan|chuyen khoan|giam gia|tra gop|hoan tien|phi giao|dat coc|khuyen mai/.test(s))return null;
 if(/tra cuu|huy don|doi tra|hoan tien|khieu nai|bao hanh|doi don|ma don/.test(s))return null;
 if(/phi ship|giao hang/.test(s)&&!b)return null;
 const goods=products.map(classify),byId=new Map(goods.map(p=>[p.sku,p]));
 const available=goods.filter(p=>p.in_stock&&Number.isSafeInteger(p.price)&&p.price>0);
 const recent=history.filter(t=>!t.created||t.created>Date.now()-1800000).slice(-8).map(t=>t.text).filter(Boolean);
 const cap=b??(follow?last.cap:trigger&&!/khong gioi han|khong quan trong/.test(s)?recent.toReversed().map(budget).find(Boolean):null);
 if(follow&&b&&last.cap&&!/ngan sach moi|tang len|nang len/.test(s)&&!last.cap.flex&&b.max>last.cap.max)Object.assign(cap,last.cap);
 const stop=decline(s)||!!(follow&&last.stop)||recent.some(t=>decline(clean(t)));
 const state={cap,stop,sets:[],offered:!!(follow&&last.offered)};
 if(/gom (?:ca )?ship|bao gom (?:ca )?(?:phi )?ship|ca tien ship|ca ship|phi ship|phi giao hang|tinh ship/.test(s))return reply('Bạn cho shop biết khu vực nhận hàng để kiểm tra phí giao trước khi tính ngân sách nhé.');
 if(n&&!last)return reply('Bạn gửi lại tên hoặc mã các món để shop đối chiếu giúp nhé.');
 if(buy&&!last)return reply('Bạn gửi giúp shop mã các món muốn lấy để đối chiếu lại trước khi đặt nhé.');

 const tokens=new Set(norm(text).match(/[a-z0-9_-]+/g)??[]);
 const codes=goods.filter(p=>tokens.has(norm(p.sku))&&(/\d/.test(p.sku)||/\bma\b/.test(s)));
 const unknown=[...tokens].some(t=>/^[a-z]{2,}[-_]?\d{2,}$/.test(t)&&!codes.some(p=>norm(p.sku)===t));
 if(unknown)return reply('Có mã shop chưa đối chiếu được. Bạn kiểm tra lại mã giúp shop nhé.');
 if(codes.length&&needsOutsideCodes())return reply('Bạn gửi đủ mã cho từng món hoặc chỉ tên nhóm cần phối để shop báo đủ bộ nhé.');
 function needsOutsideCodes(){return requested(s,goods).some(x=>!codes.some(p=>[p.group,p.root].includes(x.key)))}
 let needs=codes.length?codes.map(p=>({key:p.group,sku:p.sku,quantity:1})):requested(s,goods),base=[],changed=false;
 if(codes.length&&/\b(?:x|sl) ?[0-9]+/.test(s))return reply('Bạn gửi từng mã và số lượng theo mẫu MUA mã x1, mã x2 khi muốn đặt hàng nhé.');
 if(/\b(?:khong lay|khong muon|khong thich|tru mau) /.test(s)&&!decline(s))return reply('Bạn cho shop biết các món muốn giữ lại để tránh chọn nhầm nhé.',last);
 if(follow){
  if(decline(s))return reply('Dạ, shop sẽ giữ nguyên lựa chọn và không gợi ý mua thêm ạ.',{...last,stop:true});
  const extra=last.extra&&byId.get(last.extra.sku);
  const addExtra=extra&&/\bthem\b/.test(s)&&needs.some(x=>x.key===extra.group||x.key===extra.root);
  if(!n&&last.sets.length>1&&!last.selected&&!addExtra)return {...reply('Bạn muốn chọn phương án số mấy để shop tính đúng các món ạ?',last),cartNotice:true,promptKind:'offer_choice'};
  const id=n||last.selected||1;
  const old=last.sets[id-1];
  if(!old)return {...reply('Bạn chọn giúp shop một số trong các phương án vừa gửi nhé.',last),cartNotice:true,promptKind:'offer_choice'};
  const sizeProblems=[];
  const sizeAnswers=explicitSizeAnswers(text,old.map(l=>byId.get(l.sku)).filter(Boolean));
  for(const l of old){
   const p=byId.get(l.sku);
   if(!p?.in_stock||!p.price){
    if(!p||!cfg.replace)return reply('Một món trong bộ vừa chọn không còn sẵn. Bạn muốn shop phối lại bộ khác không ạ?',state);
    const other=available.find(x=>x.group===p.group&&!old.some(l=>l.sku===x.sku)&&fits(old.map(line=>({...line,price:line.sku===l.sku?x.price:byId.get(line.sku)?.price??Infinity})),cap));
    return reply('Một món trong bộ đã hết hàng. '+(other?'Bạn có muốn shop kiểm tra mẫu thay thế '+other.name+' ('+other.sku+') không ạ?':'Bạn muốn shop phối lại bộ khác không ạ?'),state);
   }
   if(p.price!==l.price)changed=true;
   const want=sizeAnswers.conflicts.has(l.sku)?null:(sizeAnswers.present?sizeAnswers.sizes.get(l.sku):requestedSize(p,s))??l.size;
   if(!sized(p,l.quantity,want)){
    sizeProblems.push(p.sku+' không đủ hàng theo size yêu cầu. '+stockText(p));
    base.push({...p,quantity:l.quantity,size:undefined});
   }else base.push({...p,quantity:l.quantity,size:resolveSize(p,want)});
  }
  if(buy&&!changed&&last.flexOffer)return reply('Bộ này vượt mức ban đầu. Bạn cho shop biết ngân sách mới để kiểm tra trước khi đặt nhé.',last);
  const missing=base.filter(p=>p.size_stock&&!p.size);
  const chosen={...last,pendingChoice:undefined,prompt_count:0,prompt_key:undefined,sets:[base.map(({sku,name,quantity,price,size})=>({sku,name,quantity,price,size}))],selected:1,cartAt:Date.now(),stop:true,extra:undefined,checkoutPending:buy};
  if(sizeProblems.length)return {...reply(sizeProblems.join(' / ')+' Bạn chọn size khác nhé.',chosen),cartNotice:true,promptKind:'size_checkout',progressed:!last.checkoutPending};
  if(buy&&sizeAnswers.unclear&&!missing.length)return {...reply('Bạn ghi rõ mã và size của từng món giúp shop trước khi chốt nhé.',chosen),cartNotice:true,promptKind:'size_checkout',progressed:!last.checkoutPending};
  if(buy&&missing.length)return {...reply('Bạn chọn size giúp shop trước khi chốt nhé. '+missing.map(p=>p.sku+' · '+stockText(p)).join(' / '),chosen),cartNotice:true,promptKind:'size_checkout',progressed:!last.checkoutPending};
  if(buy&&!changed&&fits(base,cap))return {action:'buy',bundleOrder:true,items:base.map(({sku,quantity,price,size})=>({sku,quantity,size,quotedPrice:price}))};
  if((n||last.selected&&sizeQuery||buy)&&!/\b(?:them|bot|doi|thay|bo)\b/.test(s)){
   const priced=cartTotal('tổng tiền',[],products,chosen);
   if(changed&&priced?.reply)priced.reply='Giá vừa thay đổi. Bạn kiểm tra lại trước khi đặt nhé.\n'+priced.reply;
   return priced;
  }
  if((/(?:bỏ|bớt|loại) /iu.test(text)||/^bo (?!thu|so|dau|mot|hai|ba|nay|do|vua|\d)/.test(s))&&needs.length){
    base=base.filter(p=>!needs.some(x=>[p.root,p.group].includes(x.key)));needs=[];
    if(!base.length)return reply('Bạn muốn chọn lại những món nào ạ?',{sets:[],reset:true});
  }else if(/\b(?:doi|thay) /.test(s)&&needs.length){
    base=base.filter(p=>!needs.some(x=>[p.root,p.group].includes(x.key)||p.root===x.key.split(' ')[0]));
  }else if(!/\bthem\b/.test(s))needs=[];
  if(/\b(?:doi|thay|them|bot) /.test(s)&&!needs.length&&!/bot /.test(s))return reply('Bạn cho shop biết tên món và màu hoặc mã muốn chọn nhé.',last);
 }
 if(!follow&&!needs.length&&trigger&&!/combo moi/.test(s)&&recent.length)needs=requested(clean(recent.slice(-2).join(' ')),goods);
 if(!base.length&&!needs.length&&b&&!/cong so|di lam|dung de|di choi|qua tang|combo|phoi do/.test(s))return reply('Bạn muốn shop tư vấn những món nào trong ngân sách này ạ?',state);
 if(!base.length&&!needs.length&&infer&&available.length){
  const keys=[...new Set(available.map(p=>p.group))];
  const plan=await infer(keys.slice(0,250));
  if(Array.isArray(plan?.groups))needs=[...new Set(plan.groups)].filter(k=>keys.includes(k)).slice(0,6).map(key=>({key,quantity:1}));
 }
 if(!base.length&&!needs.length)return reply('Bạn muốn chọn những món nào và dùng dịp gì để shop gợi ý đúng nhu cầu ạ?');
 if(needs.length+base.length>8||needs.some(x=>!x.quantity))return reply('Bạn xác nhận lại các món và số lượng cần mua để shop kiểm tra nhé.');
 if(sizeQuery&&!follow&&!goods.some(p=>requestedSize(p,s)))return reply('Bạn ghi mã và size cạnh nhau giúp shop, ví dụ SM101 size L nhé.');
 let combos=[base];
 for(const {key,quantity,sku} of needs){
  const colors=['den','trang','xanh','nau','xam','do','hong','vang'].filter(w=>has(s,key+' '+w)||has(s,key+' mau '+w)||has(s,key+' nam '+w));
  const choices=available.filter(p=>sized(p,quantity,requestedSize(p,s))&&(!sku||sku===p.sku)&&[p.group,p.root].includes(key)&&colors.every(w=>has(p.nameKey,w)))
    .sort((a,b)=>a.price-b.price||a.sku.localeCompare(b.sku));
  if(!choices.length){
   const match=goods.find(p=>(!sku||p.sku===sku)&&[p.group,p.root].includes(key)&&colors.every(w=>has(p.nameKey,w))&&p.size_stock&&requestedSize(p,s));
   if(match)return reply('Chưa đủ hàng cho lựa chọn này. '+match.name+' ('+match.sku+') · '+stockText(match)+'. Bạn muốn đổi size hoặc số lượng không ạ?',state);
   const alternative=cfg.replace&&available.filter(p=>p.group===key&&sized(p,quantity,requestedSize(p,s))&&fits([...base,{...p,quantity}],cap)).sort((a,b)=>a.price-b.price)[0];
   return reply('Shop chưa tìm thấy đủ mẫu còn hàng đúng yêu cầu. '+(alternative?'Bạn có muốn thay bằng '+alternative.name+' ('+alternative.sku+') không ạ?':'Bạn cho shop biết món ưu tiên nhé.'),state);
  }
  // Retain affordable options, strongest matches and candidates near a requested range.
  const relevant=choices.map(p=>({p,score:rank([p],s)})).sort((a,b)=>b.score-a.score).slice(0,12).map(v=>v.p);
  const ranged=cap?.min?choices.filter(p=>p.price*quantity>=cap.min/needs.length).slice(0,8):[];
  const candidates=[...new Set([...choices.slice(0,12),...relevant,...ranged])];
  const next=combos.flatMap(lines=>candidates.filter(p=>!lines.some(l=>l.sku===p.sku)).map(p=>[...lines,{...p,quantity,size:resolveSize(p,requestedSize(p,s))}]));
  next.sort((a,b)=>total(a)-total(b));
  combos=next.length<=160?next:[...new Set([...next.slice(0,80),...next.map(lines=>({lines,score:rank(lines,s)})).sort((a,b)=>b.score-a.score).slice(0,80).map(v=>v.lines)])];
 }
 if(!combos.length)return reply('Shop chưa tìm được tổ hợp phù hợp. Bạn có thể cho biết từng món cần mua không ạ?');
 const sorted=combos.filter(l=>fits(l,cap)).sort((a,b)=>(/re nhat|tiet kiem/.test(s)?0:rank(b,s)-rank(a,s))||total(a)-total(b));
 let intro=changed?'Giá đã thay đổi, bạn xem lại trước khi chốt nhé.':'Dạ, shop gợi ý như sau ạ.';
 // Prefer distinct core items over a list differing only by a belt.
 const selected=sorted.slice(0,1);
 const distinct=sorted.filter(lines=>lines.some(l=>!['that lung','tat','ca vat'].includes(l.group)&&!selected[0].some(x=>x.sku===l.sku)));
 for(const lines of [...distinct,...sorted]){
  if(selected.length>=cfg.limit)break;
  if(!selected.includes(lines))selected.push(lines);
 }
 if(changed&&!selected.length)return reply('Giá vừa thay đổi và bộ đã chọn không còn khớp ngân sách. Bạn muốn shop phối lại không ạ?',state);
 if(!sorted.length&&cap&&cap.min>0&&combos.every(l=>total(l)<cap.min))return reply('Các phương án tìm được đều thấp hơn khoảng bạn chọn. Bạn muốn xem bộ tiết kiệm hơn không ạ?',state);
 const pitch=!state.offered&&!stop&&cfg.mode!=='Nhẹ nhàng'&&!buy;
 if(!selected.length){
  const low=combos[0],gap=total(low)-cap.max;
  if(pitch&&cap.flex&&!cap.each&&gap>0&&gap*100<=cap.max*cfg.extra){
   intro='Nếu linh động thêm '+money(gap)+', bạn có thể tham khảo phương án sau.';selected.push(low);state.offered=true;state.flexOffer=true;
  }else{
   const partial=cfg.replace&&!cap.each&&!cap.min&&low.length>1?low.toSorted((a,b)=>a.price*a.quantity-b.price*b.quantity).filter((p,i,a)=>total(a.slice(0,i+1))<=cap.max):[];
   if(!partial.length)return reply('Shop chưa tìm được phương án đúng ngân sách. Bạn muốn đổi mẫu hay điều chỉnh số món ạ?',state);
   intro='Chưa đủ ngân sách cho cả bộ. Nếu ưu tiên một phần, bạn có thể chọn:';selected.push(partial);
  }
 }
 const blocks=[];
 for(const lines of selected){
  const block='Phương án '+(blocks.length+1)+'\n'+lines.map(p=>'• '+p.quantity+' × '+p.name+' ('+p.sku+')'+(p.size?' · size '+p.size:'')+' · '+money(p.price*p.quantity)).join('\n')+'\nTổng tiền hàng: '+money(total(lines));
  if(blocks.join('\n\n').length+block.length>680)break;
  blocks.push(block);
  state.sets.push(lines.map(({sku,name,quantity,price,size})=>({sku,name,quantity,price,...(size?{size}:{})})));
 }
 if(follow&&selectedCart(last)&&state.sets.length===1){state.selected=1;state.cartAt=Date.now();}
 if(!blocks.length)return {action:'handoff',reason:'Báo giá quá dài, cần shop hỗ trợ.'};
 let end=blocks.length>1?'Bạn thích phương án nào ạ?':'Bạn muốn shop kiểm tra thêm chi tiết nào ạ?';
 if(pitch&&cfg.add&&sorted.length&&cap&&!cap.each&&!follow&&cfg.mode!=='Nhẹ nhàng'){
  const lines=selected[0],roots=lines.map(p=>p.root);
  const linked=new Set(lines.flatMap(p=>(p.description?.match(/^Mua kèm: (.+)$/imu)?.[1]??'').toUpperCase().split(',').map(x=>x.trim())));
  const extra=available.toSorted((a,b)=>Number(linked.has(b.sku))-Number(linked.has(a.sku))).find(p=>!roots.includes(p.root)&&
   (linked.has(p.sku)||roots.includes('quan')&&['giay','that lung','blazer'].includes(p.group)||roots.includes('laptop')&&['chuot','ban phim'].includes(p.group))&&fits([...lines,{...p,quantity:1}],cap));
  if(extra&&(cfg.mode==='Chủ động'||lines.length>=2)&&extra.name.length<90){
   state.extra={sku:extra.sku,price:extra.price};
   end='Nếu thêm '+extra.name+' ('+extra.sku+') vào phương án 1, tổng là '+money(total(lines)+extra.price)+'. Bạn có muốn xem thêm không ạ?';state.offered=true;
  }
 }
 return {...reply([intro,...blocks,'Chưa gồm phí giao hàng. '+end].join('\n\n'),state),recommendation:!follow};
}
