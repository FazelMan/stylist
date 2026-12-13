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
  type FamilyCoordinate,
  type FamilyLink,
  type FamilyList,
  familyEndpoints,
} from '@stylist/contracts';
import type { z } from 'zod';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { type AccessClaims, AuthGuard, CurrentAuth } from '../auth';
import { FamilyService } from './family.service';

/** M4.6 (ADR 0041): family and couple styling; each route acts for the caller only. */
@Controller('v1/me/family')
@UseGuards(AuthGuard)
export class FamilyController {
  constructor(@Inject(FamilyService) private readonly family: FamilyService) {}

  @Get()
  list(@CurrentAuth() auth: AccessClaims): Promise<FamilyList> {
    return this.family.list(auth.sub);
  }

  @Post()
  @HttpCode(201)
  invite(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(familyEndpoints.invite.request))
    body: z.output<typeof familyEndpoints.invite.request>,
  ): Promise<FamilyLink> {
    return this.family.invite(auth.sub, body.phone, body.relation);
  }

  @Post(':linkId/accept')
  @HttpCode(200)
  accept(@CurrentAuth() auth: AccessClaims, @Param('linkId') linkId: string): Promise<FamilyLink> {
    return this.family.accept(auth.sub, linkId);
  }

  @Delete(':linkId')
  @HttpCode(204)
  end(@CurrentAuth() auth: AccessClaims, @Param('linkId') linkId: string): Promise<void> {
    return this.family.end(auth.sub, linkId);
  }

  @Post(':linkId/coordinate')
  @HttpCode(200)
  coordinate(
    @CurrentAuth() auth: AccessClaims,
    @Param('linkId') linkId: string,
    @Body(new ZodBodyPipe(familyEndpoints.coordinate.request))
    body: z.output<typeof familyEndpoints.coordinate.request>,
  ): Promise<FamilyCoordinate> {
    return this.family.coordinate(auth.sub, linkId, body.occasion);
  }
}
