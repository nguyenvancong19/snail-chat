import {advise, checkoutSelection, selectedCart} from './bundles.mjs';

// Only validated catalog rows cross the boundary into orderReply.
export function salesTools(products, previous, history=[]){
  return {
    consult:(text,options={})=>advise({...options,text,products,previous,history}),
    total:()=>advise({text:'tổng tiền',products,previous}),
    checkout:count=>checkoutSelection(previous,products,count)
  };
}
export function cartSnapshot(state,now=Date.now()){
  if(!Array.isArray(state?.sets)||!state.sets.length&&!state.prompt_count&&!state.reset)return null;
  return {state,items:selectedCart(state)??[],stage:selectedCart(state)?'selected':state.sets.length?'offered':'clarify',updated_at:now,prompt_count:state.prompt_count??0,expires:Math.min(now+1800000,(state.cartAt??state.pendingChoice?.at??now)+1800000)};
}
// Mirror the committed draft, never the model proposal. No delivery PII in the cart.
export function draftCartSnapshot(draft,now=Date.now()){
  if(!draft||!Number.isFinite(draft.expires)||draft.expires<=now)return null;
  const items=(draft.items?.length?draft.items:[draft]).map(l=>({
    sku:l.sku,name:l.name??l.sku,size:l.size??null,quantity:l.quantity,price:l.unit_price
  }));
  const state={sets:[items],selected:1,cartAt:now,checkoutPending:false,draftCode:draft.code,
    stop:true,prompt_count:0};
  return {...cartSnapshot(state,now),stage:draft.customer?'awaiting_confirmation':draft.delivery_fields?.name&&draft.delivery_fields?.phone&&draft.delivery_fields?.address?'awaiting_checkout_validation':'awaiting_delivery',expires:draft.expires};
}

export function activeCart(snapshot,now=Date.now()){
  if(!Number.isFinite(snapshot?.expires)||snapshot.expires<=now||snapshot.expires>now+1800000)return undefined;
  const state=snapshot.state;
  if(!Array.isArray(state?.sets)||!state.sets.length&&!state.prompt_count&&!state.reset||state.sets.length>6||
     !state.sets.every(set=>Array.isArray(set)&&set.length>0&&set.length<=12&&set.every(l=>typeof l?.sku==='string'&&Number.isInteger(l.quantity))))return undefined;
  if(state?.cartAt&&!selectedCart(state))return undefined;
  return state;
}

// Same bounded clarification counter for deterministic checkout and AI advice.
export function cartPrompt(offer,previous){
  const state=offer.bundle??offer.cartState??previous??{sets:[]};
  const prompt_key=offer.promptKind??(state.checkoutPending?'size_checkout':state.pendingChoice?'offer_choice':'cart_notice');
  const priorKey=previous?.prompt_key?.startsWith('size:')?'size_checkout':previous?.prompt_key;
  const prompt_count=offer.progressed?0:(priorKey===prompt_key?(previous.prompt_count??0):0)+1;
  if(prompt_count>=3)return {action:'handoff',reasonCode:'notice_limit',
    reason:'Đã hỏi hai lần nhưng chưa rõ lựa chọn. Giỏ hiện tại: '+(selectedCart(state)??state.sets?.[state.selected-1]??[]).map(l=>l.sku+' '+(l.size??'chưa có size')+' x'+l.quantity).join(', ')};
  return {...offer,bundle:{...state,prompt_key,prompt_count}};
}

// A model proposal needs customer evidence. Structured selections have already
// been validated by the catalog tool, and never need numbers in the address.
export function modelPurchase(text,lines){
  const s=text.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replaceAll('đ','d');
  if(!/\b(mua|lay|chot|dat hang|dat mua|len don)\b/.test(s)||
     /[?？]|\b(khong|chua|dung mua|dung chot|neu|ko|can nhac|hoi thu|huy|k mua|k lay)\b/.test(s))return false;
  const tokens=s.replace(/\b(?:size|sz|co)\s*\w+|\b\d{8,}\b/g,' ').match(/\b\d{1,2}\b/g)??[];
  return lines.every(l=>Number.isInteger(l.quantity)&&tokens.includes(String(l.quantity)));
}

// The model may reference the current selection, but it cannot introduce a
// product, override quantities, or turn a conditional question into checkout.
export function requestedToolOrder(text,proposal,state,products){
  if(proposal?.tool!=='checkout'||proposal.stage!=='checkout'||proposal.action!=='buy')return null;
  const selected=selectedCart(state);
  if(/(?:bỏ|trừ|đừng|bớt|chừa|ngoại trừ|tách|riêng)/iu.test(text))return null;
  if(!selected||!Array.isArray(proposal.items)||selected.length!==proposal.items.length)return null;
  const phrase=text.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replaceAll('đ','d');
  if(!/\b(chot|len don|dat mua|lay|dat hang|mua)\b/.test(phrase)||
    /[?？]|\b(ko|k|khong|chua|dung|neu|them|bot|doi|bo qua|tru|huy|thay|khac|size|hay|chi lay|bao nhieu|gia|tinh tien)\b/.test(phrase))return null;
  if(!selected.every(l=>proposal.items.filter(p=>p?.sku===l.sku&&p.quantity===l.quantity&&
      (p.size??null)===(l.size??null)).length===1))return null;
  const units=selected.reduce((sum,l)=>sum+l.quantity,0);
  if((phrase.match(/\d+/g)??[]).some(v=>Number(v)!==units))return null;
  if(!/\b(tat ca|nguyen|ca gio|ca set|het|vua bao|vua chon|nhung mon nay|nhung cai nay)\b/.test(phrase))return null;
  return checkoutSelection(state,products,units);
}
