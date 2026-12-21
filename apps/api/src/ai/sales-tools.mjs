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
  if(!Array.isArray(state?.sets)||!state.sets.length)return null;
  return {state,expires:Math.min(now+1800000,(state.cartAt??state.pendingChoice?.at??now)+1800000)};
}
export function activeCart(snapshot,now=Date.now()){
  if(!Number.isFinite(snapshot?.expires)||snapshot.expires<=now||snapshot.expires>now+1800000)return undefined;
  const state=snapshot.state;
  if(!Array.isArray(state?.sets)||!state.sets.length||state.sets.length>6||
     !state.sets.every(set=>Array.isArray(set)&&set.length>0&&set.length<=12&&set.every(l=>typeof l?.sku==='string'&&Number.isInteger(l.quantity))))return undefined;
  if(state?.cartAt&&!selectedCart(state))return undefined;
  return state;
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
