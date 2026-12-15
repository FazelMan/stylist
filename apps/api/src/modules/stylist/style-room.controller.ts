import { randomBytes, createHmac } from 'node:crypto';
import { Get, Post, Body, Param, Controller, Inject, Req, UseGuards, Header } from '@nestjs/common';
import { pollSchema, voteId, voteBody, weatherSchema, CITIES } from '@stylist/contracts';
import type { Request } from 'express';
import { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { ENV, type Env } from '../../config/env';
import { RedisService } from '../../infra/redis.service';
import { AuthGuard, CurrentAuth, type AccessClaims } from '../auth';
import { StorefrontService } from '../storefront';

const locations: Record<(typeof CITIES)[number], number[]> = {
  tehran: [35.69, 51.39],
  karaj: [35.84, 50.94],
  mashhad: [36.3, 59.6],
  isfahan: [32.65, 51.67],
  rasht: [37.28, 49.58],
  tabriz: [38.08, 46.29],
  shiraz: [29.59, 52.58],
  ahvaz: [31.32, 48.67],
  yazd: [31.9, 54.37],
  qom: [34.64, 50.87],
  bandar: [27.18, 56.27],
};
const reading = z.object({
  properties: z.object({
    timeseries: z.array(
      z.object({
        time: z.iso.datetime(),
        data: z.object({
          instant: z.object({ details: z.object({ air_temperature: z.number() }) }),
          next_1_hours: z
            .object({ details: z.object({ precipitation_amount: z.number() }) })
            .optional(),
        }),
      }),
    ),
  }),
});

export function forecast(raw: unknown, now = Date.now()) {
  const { properties } = reading.parse(raw);
  const hour = properties.timeseries.find(
    ({ time }) => Date.parse(time) <= now && now - Date.parse(time) < 3600000,
  );
  if (!hour?.data.next_1_hours) return null;
  return weatherSchema.parse({
    temp: Math.round(hour.data.instant.details.air_temperature),
    rain: hour.data.next_1_hours.details.precipitation_amount > 0,
  });
}

@Controller('v1/public/stylist')
export class StyleRoomController {
  constructor(
    @Inject(RedisService) private readonly redis: RedisService,
    @Inject(ENV) private readonly env: Env,
    @Inject(StorefrontService) private readonly catalog: StorefrontService,
  ) {}
  @Get('weather/:city')
  async weather(@Param('city') name: string, @Req() req: Request) {
    const city = z.enum(CITIES).safeParse(name);
    if (!city.success) return null;
    await this.catalog.rateLimit(req.ip ?? 'unknown', 'room-weather', 30, 60);
    const key = 'room:met:' + city.data;
    try {
      const cached = await this.redis.client.get(key);
      if (cached) return weatherSchema.parse(JSON.parse(cached));
      // Collapse concurrent misses across replicas. Back off briefly after a network error.
      if (!(await this.redis.client.set(key + ':lock', '1', 'EX', 60, 'NX'))) return null;
      const [lat, lon] = locations[city.data];
      const contact = this.env.PUBLIC_SITE_URL.startsWith('https://')
        ? new URL(this.env.PUBLIC_SITE_URL).origin
        : 'https://stylist.varzeshkar.com';
      const r = await fetch(
        `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat}&lon=${lon}`,
        {
          headers: { 'User-Agent': `Stylist/1.0 (${contact})` },
          signal: AbortSignal.timeout(4500),
          redirect: 'error',
        },
      );
      if (!r.ok) return null;
      const result = forecast(await r.json());
      if (!result) return null;
      const expires = Date.parse(r.headers.get('expires') ?? '');
      const ttl = Math.max(1200, Math.ceil((expires - Date.now()) / 1000) || 0);
      await this.redis.client.set(key, JSON.stringify(result), 'EX', ttl);
      return result;
    } catch {
      return null;
    }
  }
  @Post('polls')
  @UseGuards(AuthGuard)
  async create(
    @Body(new ZodBodyPipe(pollSchema)) body: z.output<typeof pollSchema>,
    @Req() req: Request,
  ) {
    await this.catalog.rateLimit(req.ip ?? 'unknown', 'look-poll', 10, 3600);
    for (const look of body.looks)
      await Promise.all(look.map((i) => this.catalog.product(i.slug, i.productId)));
    const id = randomBytes(24).toString('hex');
    await this.redis.client.set('looks:' + id, JSON.stringify(body), 'EX', 86400);
    return { id };
  }
  @Get('polls/:id')
  @Header('Cache-Control', 'private, no-store')
  async poll(@Param('id') id: string) {
    const raw = voteId.safeParse(id).success ? await this.redis.client.get('looks:' + id) : null;
    if (!raw) throw new DomainError('NOT_FOUND');
    const { looks } = pollSchema.parse(JSON.parse(raw));
    const votes = await Promise.all(
      looks.map((_, i) => this.redis.client.scard('vote:' + id + ':' + String(i))),
    );
    return { looks, votes };
  }
  @Post('polls/:id')
  @UseGuards(AuthGuard)
  async vote(
    @Param('id') id: string,
    @Body(new ZodBodyPipe(voteBody)) body: z.output<typeof voteBody>,
    @CurrentAuth() auth: AccessClaims,
  ) {
    const { looks } = await this.poll(id);
    if (!looks[body.index]) throw new DomainError('VALIDATION_FAILED', { fields: ['index'] });
    const key = 'vote:' + id + ':';
    const voter = createHmac('sha256', this.env.JWT_SECRET)
      .update(id + ':' + auth.sub)
      .digest('hex');
    const ttl = await this.redis.client.ttl('looks:' + id);
    if (ttl <= 0) throw new DomainError('NOT_FOUND');
    const tx = this.redis.client.multi();
    looks.forEach((_, i) => {
      const k = key + String(i);
      if (i === body.index) tx.sadd(k, voter).expire(k, ttl);
      else tx.srem(k, voter);
    });
    await tx.exec();
    return this.poll(id);
  }
}
