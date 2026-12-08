import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { type AgentPlanView, type ResponseOf, agentEndpoints } from '@stylist/contracts';
import type { z } from 'zod';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { IdempotencyService } from '../../infra/idempotency.service';
import { type AccessClaims, AuthGuard, CurrentAuth } from '../auth';
import { AgentService } from './agent.service';

/** M4.4 (ADR 0039): the buyer's own shopping-agent plans; every route reads only the caller's. */
@Controller('v1/me/agent/plans')
@UseGuards(AuthGuard)
export class AgentController {
  constructor(
    @Inject(AgentService) private readonly agent: AgentService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Post()
  @HttpCode(201)
  plan(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(agentEndpoints.plan.request))
    body: z.output<typeof agentEndpoints.plan.request>,
  ): Promise<AgentPlanView> {
    return this.agent.plan(auth.sub, body);
  }

  @Get()
  list(@CurrentAuth() auth: AccessClaims): Promise<{ items: AgentPlanView[] }> {
    return this.agent.list(auth.sub);
  }

  @Get(':planId')
  get(@CurrentAuth() auth: AccessClaims, @Param('planId') planId: string): Promise<AgentPlanView> {
    return this.agent.get(auth.sub, planId);
  }

  /** One shop's order, on the buyer's confirmation (Idempotency-Key: a double tap buys once). */
  @Post(':planId/confirm')
  @HttpCode(201)
  confirm(
    @CurrentAuth() auth: AccessClaims,
    @Param('planId') planId: string,
    @Body(new ZodBodyPipe(agentEndpoints.confirm.request))
    body: z.output<typeof agentEndpoints.confirm.request>,
    @Headers('idempotency-key') key: string | undefined,
  ): Promise<ResponseOf<typeof agentEndpoints.confirm>> {
    return this.idempotency.run(`agent.confirm:${auth.sub}:${planId}`, key, body, () =>
      this.agent.confirm(auth.sub, planId, body),
    );
  }
}
