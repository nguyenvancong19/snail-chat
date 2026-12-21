import {dispatch,syncGhtk} from "../orders/freight.mjs";
import { memoryTick } from '../ai/chat-memory.mjs';
import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { activateScheduledPlans } from '../billing/plan-changes.mjs';
import { syncGhnOrders } from '../orders/ghn-auto.mjs';
import { stopPageEvents } from '../shops/page-events.mjs';
import { db, run } from '../db/store.mjs';
import { syncMessengerProfiles, checkDueChannels, privateCommentAiTick, queueEnabled, refreshInstagram, replyTick, syncFacebookComments } from './meta.mjs';

@Injectable()
export class QueueService implements OnModuleInit, OnModuleDestroy {
  private profileTimer?: ReturnType<typeof setInterval>;
  private profileWork?: Promise<unknown>;
  private memoryTimer?: ReturnType<typeof setInterval>;
  private memoryWork?: Promise<unknown>;
  private healthTimer?: ReturnType<typeof setInterval>;
  private healthWork?: Promise<unknown>;
  private privateAiTimer?: ReturnType<typeof setInterval>;
  private privateAiWork?: Promise<unknown>;
  private timer?: ReturnType<typeof setInterval>;
  private messageTimer?: ReturnType<typeof setInterval>;
  private commentSyncTimer?: ReturnType<typeof setInterval>;
  private ghnTimer?: ReturnType<typeof setInterval>;
  private ghnWork?: Promise<unknown>;
  private cleanupTimer?: ReturnType<typeof setInterval>;
  private work?: Promise<unknown>;
  private messageWork?: Promise<unknown>;
  private commentSyncWork?: Promise<unknown>;
  private cleanupWork?: Promise<unknown>;

  private billingTimer?: ReturnType<typeof setInterval>;
  private billingWork?: Promise<unknown>;

  onModuleInit() {
    const billingTick=()=>{
      if(this.billingWork)return;
      this.billingWork=activateScheduledPlans().catch((error)=>{
        console.error('Subscription transition error:',error.code??error.name);
      }).finally(()=>{this.billingWork=undefined;});
    };
    billingTick();
    this.billingTimer=setInterval(billingTick,5000);
    if (!queueEnabled) return;
    const profiles=()=>{
      if(this.profileWork)return;
      this.profileWork=syncMessengerProfiles().catch(error=>console.warn('Messenger profiles',error.code??error.name))
        .finally(()=>{this.profileWork=undefined;});
    };
    profiles();
    this.profileTimer=setInterval(profiles,5000);
    this.memoryTimer=setInterval(()=>{
      if(this.memoryWork)return;
      this.memoryWork=memoryTick().catch(error=>console.warn('Memory job',error.code??error.name))
        .finally(()=>{this.memoryWork=undefined;});
    },10000);
    const check=()=>{
      if(this.healthWork)return;
      this.healthWork=checkDueChannels().catch(error=>console.error('Meta health:',error.code??error.name))
        .finally(()=>{this.healthWork=undefined;});
    };
    check();
    this.healthTimer=setInterval(check,15000);
    this.messageTimer = setInterval(() => {
      if (this.messageWork) return;
      this.messageWork = replyTick(true).catch((error) => {
        console.error('Messenger queue error:', error.code ?? error.name);
      }).finally(() => { this.messageWork = undefined; });
    }, 1000);
    this.commentSyncTimer = setInterval(() => {
      if (this.commentSyncWork) return;
      this.commentSyncWork = syncFacebookComments().catch((error) => {
        console.error('Facebook comment sync error:', error.code ?? error.name);
      }).finally(() => { this.commentSyncWork = undefined; });
    }, 2_000);
    this.privateAiTimer = setInterval(() => {
      if (this.privateAiWork) return;
      this.privateAiWork = privateCommentAiTick().catch((error) => {
        console.error('Private comment AI queue error:', error.code ?? error.name);
      }).finally(() => { this.privateAiWork = undefined; });
    }, 2000);
    this.timer = setInterval(() => {
      if (this.work) return;
      this.work = replyTick().catch((error) => {
        console.error('Comment reply queue error:', error.code ?? error.name);
      }).finally(() => { this.work = undefined; });
    }, 2000);
    this.ghnTimer = setInterval(() => {
      if (this.ghnWork) return;
      this.ghnWork = Promise.all([syncGhnOrders(),dispatch(),syncGhtk()]).then(()=>{}).catch((error) => {
        console.error('GHN queue error:', error.code ?? error.name);
      }).finally(() => { this.ghnWork = undefined; });
    }, 2000);
    this.cleanupTimer = setInterval(() => {
      if (this.cleanupWork) return;
      this.cleanupWork = this.cleanup().catch((error) => {
        console.error('Cleanup error:', error.name);
      }).finally(() => { this.cleanupWork = undefined; });
    }, 60 * 60_000);
  }

  async onModuleDestroy() {
    clearInterval(this.profileTimer);
    clearInterval(this.memoryTimer);
    clearInterval(this.healthTimer);
    clearInterval(this.billingTimer);
    clearInterval(this.timer);
    clearInterval(this.privateAiTimer);
    clearInterval(this.messageTimer);
    clearInterval(this.commentSyncTimer);
    clearInterval(this.cleanupTimer);
    clearInterval(this.ghnTimer);
    await Promise.allSettled([this.profileWork,this.memoryWork,this.healthWork,this.billingWork,this.privateAiWork,this.work, this.messageWork, this.commentSyncWork, this.cleanupWork, this.ghnWork]);
    await stopPageEvents();
    await db.end();
  }

  private async cleanup() {
    const now = Date.now();
    await run("UPDATE messenger_contacts SET active_cart=NULL WHERE active_cart IS NOT NULL AND (active_cart->>'expires')::bigint<=$1",now);
    await run("UPDATE order_drafts SET delivery_fields=NULL WHERE expires<=$1 AND delivery_fields IS NOT NULL",now);
    await run("UPDATE messenger_contacts SET pending_delivery=NULL WHERE pending_delivery IS NOT NULL AND (pending_delivery->>'expires')::bigint<=$1",now);
    await run('DELETE FROM sessions WHERE expires<$1', now);
    await run('DELETE FROM oauth WHERE expires<$1', now);
    await run('DELETE FROM meta_choices WHERE expires<$1', now);
    await run('DELETE FROM password_resets WHERE expires<$1', now);
    await run('DELETE FROM email_verifications WHERE expires<$1', now);
    await run('DELETE FROM login_attempts WHERE expires<$1', now);
    await run('DELETE FROM conversation_memories WHERE expires<=$1',now);
    await run(`UPDATE messenger_contacts t SET memory_note=NULL,memory_note_at=NULL,memory_revision=memory_revision+1
      FROM channels c WHERE t.channel_id=c.id AND t.memory_note IS NOT NULL AND t.memory_note_at<=$1::bigint-c.memory_days::bigint*86400000`,now);
    await refreshInstagram();
  }
}
