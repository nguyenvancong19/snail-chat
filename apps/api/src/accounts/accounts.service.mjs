import { checkVersion } from '../http/versions.mjs';
import { get, run, transaction } from '../db/store.mjs';
import { ensure, string } from '../http/validation.mjs';

export async function setUserActive(user,id,body,expected) {
  const userId=string(id,50,{required:true});
  ensure(body&&typeof body==='object'&&!Array.isArray(body)&&Object.keys(body).length===1&&typeof body.active==='boolean',
    400,'Chỉ chấp nhận trạng thái hoạt động active (true hoặc false).');
  await transaction(async()=>{
    await lockUserForAdmin(user,userId,expected);
    await run('UPDATE users SET active=$1 WHERE id=$2',body.active?1:0,userId);
    if(!body.active){
      await run('DELETE FROM sessions WHERE user_id=$1',userId);
      await run('DELETE FROM password_resets WHERE user_id=$1',userId);
    }
  });
}

async function lockUserForAdmin(user,userId,expected) {
  ensure(await get('SELECT 1 FROM sessions JOIN users ON users.id=sessions.user_id WHERE sessions.id=$1 AND sessions.user_id=$2 AND sessions.expires>$3 AND users.is_super_admin AND users.active=1',
    user.session_id,user.id,Date.now()),403,'Phiên Admin đã hết hiệu lực.');
  const target=await get('SELECT email,active,email_verified_at,role,is_super_admin,version FROM users WHERE id=$1 FOR UPDATE',userId);
  ensure(target,404,'Không tìm thấy tài khoản.');
  ensure(userId!==user.id&&target.role==='user'&&!target.is_super_admin,403,'Chỉ có thể thay đổi tài khoản người dùng.');
  checkVersion(target.version,expected);
  return target;
}

export async function verifyUserEmail(user,id,body,expected) {
  const userId=string(id,50,{required:true});
  ensure(body && typeof body.email==='string' && Object.keys(body).length===1,400,'Cần xác nhận địa chỉ email.');
  const changed=await transaction(async()=>{
    const target=await lockUserForAdmin(user,userId,expected);
    ensure(target.email===body.email,412,'Email đã thay đổi. Vui lòng tải lại danh sách.');
    ensure(target.active,409,'Hãy mở khóa tài khoản trước khi xác minh email.');
    if(target.email_verified_at!==null)return false;
    await run('UPDATE users SET email_verified_at=$1,version=version+1 WHERE id=$2',Date.now(),userId);
    await run('DELETE FROM email_verifications WHERE user_id=$1',userId);
    return true;
  });
  if(changed)console.info('admin.email_verified',{actorId:user.id,userId});
  return {ok:true,emailVerified:true,changed};
}
