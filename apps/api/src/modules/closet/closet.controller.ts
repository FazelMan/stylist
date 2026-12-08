import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  type CapsuleResponse,
  type ClosetItem,
  type ClosetResponse,
  closetEndpoints,
} from '@stylist/contracts';
import type { z } from 'zod';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { type AccessClaims, AuthGuard, CurrentAuth } from '../auth';
import { ClosetService } from './closet.service';

/** M4.2 (ADR 0037): the buyer's own closet; every route reads only the caller's rows. */
@Controller('v1/me/closet')
@UseGuards(AuthGuard)
export class ClosetController {
  constructor(@Inject(ClosetService) private readonly closet: ClosetService) {}

  @Get()
  list(@CurrentAuth() auth: AccessClaims): Promise<ClosetResponse> {
    return this.closet.list(auth.sub);
  }

  @Post('link')
  @HttpCode(201)
  addLink(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(closetEndpoints.addLink.request))
    body: z.output<typeof closetEndpoints.addLink.request>,
  ): Promise<ClosetItem> {
    return this.closet.addLink(auth.sub, body.url, body.colorName);
  }

  @Post('photo')
  @HttpCode(201)
  addPhoto(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(closetEndpoints.addPhoto.request))
    body: z.output<typeof closetEndpoints.addPhoto.request>,
  ): Promise<ClosetItem> {
    return this.closet.addPhoto(auth.sub, body);
  }

  @Post('capsule')
  @HttpCode(200)
  capsule(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(closetEndpoints.capsule.request))
    body: z.output<typeof closetEndpoints.capsule.request>,
  ): Promise<CapsuleResponse> {
    return this.closet.capsule(auth.sub, body);
  }

  @Delete(':itemId')
  @HttpCode(204)
  remove(@CurrentAuth() auth: AccessClaims, @Param('itemId') itemId: string): Promise<void> {
    return this.closet.remove(auth.sub, itemId);
  }
}
