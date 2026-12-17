import {all,get,run} from '../db/store.mjs';
import {shopFeatures} from '../billing/plan-features.mjs';
import {ensure} from '../http/validation.mjs';

const minute=60000, hour=60*minute;
const clean=v=>typeof v==='string'?v.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'').replace(/\s+/gu,' ').trim().slice(0,160):'';
export async function profileLookup(c,graph,token,image){
  const sender=c.sender_id;
  let name='',avatar='',failure='';
  async function read(path,fields,params){
    try{return await graph('fb',path,{token,fields,params,timeout:5500});}
    catch(error){
      failure=error.code===190?'token':[4,17,32,613].includes(error.code)?'limit':
        [10,200].includes(error.code)?'permission':error.retry?'network':'unavailable';
      return null;
    }
  }
  const retryLater=()=>failure==='token'||failure==='limit'||failure==='network';
  const result=await read(encodeURIComponent(c.meta_id)+'/conversations','participants',{platform:'messenger',user_id:sender,limit:1});
  const customer=result?.data?.[0]?.participants?.data?.find(p=>String(p.id)===sender);
  name=clean(customer?.name);
  if(!name&&!retryLater()){
    const user=await read(sender,'first_name,last_name,profile_pic');
    if(user&&(!user.id||String(user.id)===sender)){
      const first=clean(user.first_name),last=clean(user.last_name);
      name=first&&last?[first,last].join(' ').slice(0,160):'';
      avatar=image(user.profile_pic);
    }
  }
  if(!avatar&&!retryLater()){
    const pic=await read(sender+'/picture',undefined,{redirect:false,type:'normal'});
    if(pic?.data&&!pic.data.is_silhouette)avatar=image(pic.data.url);
    if(!avatar&&customer&&!retryLater()&&!pic?.data?.is_silhouette){
      const info=await read(sender,'profile_pic');
      if(info&&(!info.id||String(info.id)===sender))avatar=image(info.profile_pic);
    }
  }
  return {name,avatar,error:name&&avatar?null:failure||(!name?'missing_name':'missing_avatar')};
}

export async function syncProfiles(graph,validToken,image){
  const now=Date.now(),lease=now+minute;
  const rows=await all(`WITH due AS (
    SELECT t.channel_id,t.sender_id FROM messenger_contacts t
    JOIN channels c ON c.id=t.channel_id JOIN entitled_shop_channels e ON e.id=c.id
    JOIN shops s ON s.id=c.shop_id JOIN users u ON u.id=s.owner_id
    WHERE t.profile_refresh_at<=$1 AND t.sender_id ~ '^[0-9]{1,40}$'
      AND c.platform='fb' AND c.messenger=1 AND c.token IS NOT NULL AND c.meta_id IS NOT NULL
      AND (c.expires IS NULL OR c.expires>$1) AND s.status='ACTIVE' AND (s.expired_at IS NULL OR s.expired_at>$1)
      AND u.active=1 AND u.email_verified_at IS NOT NULL
    ORDER BY (t.last_inbound>$3 AND t.profile_checked IS NULL) DESC,(t.display_name IS NULL) DESC,t.profile_refresh_at,t.last_inbound DESC
    LIMIT 3 FOR UPDATE OF t SKIP LOCKED
  ) UPDATE messenger_contacts t SET profile_refresh_at=$2 FROM due d JOIN channels c ON c.id=d.channel_id
    WHERE t.channel_id=d.channel_id AND t.sender_id=d.sender_id
    RETURNING t.sender_id,t.profile_failures,t.last_inbound,c.id,c.token,c.expires,c.shop_id,c.meta_id`,now,lease,now-10*minute);
  const plans=new Map();
  for(const c of rows)if(!plans.has(c.shop_id))plans.set(c.shop_id,shopFeatures(c.shop_id));
  await Promise.all(rows.map(async c=>{
    let profile;
    try{
      profile=(await plans.get(c.shop_id))?.feature_flags?.messages
        ?await profileLookup(c,graph,validToken(c),image):{error:'plan'};
    }catch{profile={error:'unavailable'};}
    if(profile.error==='limit'||profile.error==='token'){
      await run(`UPDATE messenger_contacts t SET profile_refresh_at=$2 FROM channels c
        WHERE t.channel_id=$1 AND c.id=t.channel_id AND c.token=$3 AND t.profile_refresh_at<=$4`,
        c.id,Date.now()+hour,c.token,now);
    }
    const failures=profile.error?Math.min(8,c.profile_failures+1):0;
    const delay=profile.error==='limit'?hour:profile.error==='plan'?6*hour:
      failures?Math.min(24*hour,15*minute*2**(failures-1)):now-c.last_inbound>15*24*hour?7*24*hour:24*hour;
    await run(`UPDATE messenger_contacts t SET
      display_name=COALESCE(NULLIF($3,''),t.display_name),profile_avatar=COALESCE(NULLIF($4,''),t.profile_avatar),
      profile_checked=$5,profile_refresh_at=$6,profile_failures=$7,profile_error=$8
      FROM channels c WHERE c.id=t.channel_id AND t.channel_id=$1 AND t.sender_id=$2
      AND c.shop_id=$9 AND c.token=$10 AND t.profile_refresh_at=$11`,
      c.id,c.sender_id,profile.name||'',profile.avatar||'',Date.now(),Date.now()+delay,failures,profile.error,c.shop_id,c.token,lease);
  }));
}

export async function changeNickname(c,body){
  ensure(typeof body.sender==='string'&&/^\d{1,40}$/.test(body.sender)&&typeof body.nickname==='string'
    &&body.nickname.length<=60&&Number.isSafeInteger(body.version)&&body.version>0,400,'Thông tin khách không hợp lệ.');
  const nickname=clean(body.nickname)||null;
  const result=await get(`UPDATE messenger_contacts t SET nickname=$3,nickname_version=nickname_version+1
    FROM channels c WHERE t.channel_id=$1 AND t.sender_id=$2 AND c.id=t.channel_id
      AND c.shop_id=$4 AND t.nickname_version=$5
    RETURNING t.profile_label AS author,t.nickname,t.nickname_version AS "nicknameVersion"`,
    c.id,body.sender,nickname,c.shop_id,body.version);
  return ensure(result,409,'Hồ sơ đã thay đổi. Hãy mở lại cuộc trò chuyện.');
}
