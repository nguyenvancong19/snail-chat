import { Controller, Get, Param, Post, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { ownerOnly } from '../shops/tenant.mjs';
import { access, throttle } from '../db/store.mjs';
import { RoutePolicy, type AppRequest } from '../http/session.guard.js';
import { AppError, choicesOf, ensure, string } from '../http/validation.mjs';
import { bytes, json, jsonBody, parse, redirect, send } from '../http/wire.mjs';
import {
  MetaError, inspectChannel, choosePages, oauthCallback, oauthStart, origin, pageChoices,
  signedWebhook, verifySubscription, webhookEvents,
} from './meta.mjs';

const platformOf = (id: string) => ensure(['fb', 'ig'].includes(id) && id, 404, 'Nền tảng không hợp lệ.');
function connectionMessage(message: string) {
  if(/webhook|quyền truy cập/i.test(message))return 'Chưa thể liên kết kênh. Hãy kiểm tra quyền quản lý và cấp lại quyền.';
  if(/https|meta app|cấu hình meta|callback|redirect|token|api|http |tham số/i.test(message))
    return 'Chưa thể liên kết kênh. Vui lòng liên hệ quản trị viên.';
  return message;
}
function connectionError(error: unknown) {
  return error instanceof AppError || error instanceof MetaError
    ? connectionMessage(error.message) : 'Chưa thể liên kết kênh. Vui lòng thử lại sau.';
}

@Controller('api/meta')
export class MetaController {
  @Get('start')
  async start(@Req() req: AppRequest, @Res() res: Response) {
    ensure(['same-origin', 'none'].includes(req.get('sec-fetch-site') ?? ''), 403, 'Nguồn yêu cầu không hợp lệ.');
    const params = new URL(req.originalUrl, origin).searchParams;
    const id = params.get('channel');
    const channel = id ? await access(req.actor, id) : null;
    const platform = channel?.platform ?? choicesOf(params.get('platform'), ['fb', 'ig']);
    try {
      return redirect(res, await oauthStart(req.actor, platform, channel));
    } catch (error) {
      return redirect(res, '/dashboard?meta=' + encodeURIComponent(connectionError(error)) + '#channels');
    }
  }

  @Post('health/:id')
  async health(@Req() req: AppRequest, @Param('id') id: string) {
    ownerOnly(req.actor);
    const channel=await access(req.actor,id);
    await throttle('meta-check:'+channel.id,4,60000);
    return inspectChannel(channel);
  }

  @RoutePolicy('open')
  @Get('callback/:platform')
  async callback(@Req() req: AppRequest, @Res() res: Response, @Param('platform') id: string) {
    const platform = platformOf(id);
    if(!req.actor)return redirect(res,'/dashboard?meta='+encodeURIComponent('Phiên đăng nhập đã hết hạn. Hãy đăng nhập và kết nối lại kênh.')+'#channels');
    try {
      return redirect(res, await oauthCallback(req.actor, platform, new URL(req.originalUrl, origin).searchParams));
    } catch (error) {
      return redirect(res, '/dashboard?meta=' + encodeURIComponent(connectionError(error)) + '#channels');
    }
  }

  @Get('choices')
  async choices(@Req() req: AppRequest, @Res() res: Response) {
    const flow = new URL(req.originalUrl, origin).searchParams.get('flow');
    const { row, options, slots } = await pageChoices(req.actor, flow);
    return json(res, 200, { single: !!row.channel_id, slots, options: options.map(({ id, name, existing }) => ({ id, name: name || id, existing: !!existing })) });
  }

  @Post('choices')
  async choose(@Req() req: AppRequest, @Res() res: Response) {
    const body = await jsonBody(req);
    const selected = body.pages ?? [body.page];
    ensure(Array.isArray(selected) && selected.length > 0 && selected.length <= 5, 400, 'Chọn từ 1 đến 5 Facebook Page mỗi lần.');
    const ids = [...new Set<string>(selected.map((value: unknown) => string(value, 50, { required: true })))];
    const result=await choosePages(req.actor, string(body.flow, 50), ids);
    return json(res, 200, {...result,failed:result.failed.map(item=>({
      ...item,message:connectionMessage(item.message),
    }))});
  }

  @RoutePolicy('signed')
  @Get('webhook/:platform')
  verify(@Req() req: AppRequest, @Res() res: Response, @Param('platform') id: string) {
    return send(res, 200, verifySubscription(platformOf(id), new URL(req.originalUrl, origin).searchParams),
      { 'Content-Type': 'text/plain; charset=utf-8' });
  }

  @RoutePolicy('signed')
  @Post('webhook/:platform')
  async webhook(@Req() req: AppRequest, @Res() res: Response, @Param('platform') id: string) {
    const platform = platformOf(id);
    const raw = await bytes(req, 1024 * 1024);
    signedWebhook(platform, raw, req.get('x-hub-signature-256'));
    // Meta can emit IDs as JSON integers larger than JavaScript's safe range.
    const body = parse(raw, (_key, value, context) =>
      typeof value === 'number' && !Number.isSafeInteger(value) && /^\d+$/.test(context?.source ?? '')
        ? context.source : value);
    await webhookEvents(platform, body);
    return send(res, 200, 'OK', { 'Content-Type': 'text/plain; charset=utf-8' });
  }
}
