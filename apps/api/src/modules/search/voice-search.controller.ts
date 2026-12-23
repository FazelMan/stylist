import { Body, Controller, Get, Headers, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import {
  type VoiceFeedbackBody,
  type VoicePartial,
  type VoiceSearch,
  voiceFeedbackBody,
} from '@stylist/contracts';
import type { Request, Response } from 'express';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { VoiceSearchService } from './voice-search.service';

/** Voice search (ADR 0086): no login. Listed in the critical test tenant-endpoints. */
@Controller('v1/public/voice-search')
export class VoiceSearchController {
  constructor(@Inject(VoiceSearchService) private readonly voice: VoiceSearchService) {}

  /** Whether to show the microphone; the same for every visitor. */
  @Get()
  async status(@Res({ passthrough: true }) res: Response): Promise<{ available: boolean }> {
    res.setHeader('Cache-Control', 'public, max-age=60');
    return { available: await this.voice.available() };
  }

  @Post()
  @HttpCode(200)
  search(
    @Req() req: Request,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<VoiceSearch> {
    res.setHeader('Cache-Control', 'no-store');
    return this.voice.search(req.body, req.ip ?? 'unknown', idempotencyKey?.slice(0, 200));
  }

  /** The text so far, for the search box to fill in while the shopper speaks. */
  @Post('partial')
  @HttpCode(200)
  partial(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<VoicePartial> {
    res.setHeader('Cache-Control', 'no-store');
    return this.voice.partial(req.body, req.ip ?? 'unknown');
  }

  @Post('feedback')
  @HttpCode(204)
  async feedback(
    @Body(new ZodBodyPipe(voiceFeedbackBody)) body: VoiceFeedbackBody,
    @Req() req: Request,
  ): Promise<void> {
    await this.voice.recordFeedback(body, req.ip ?? 'unknown');
  }
}
