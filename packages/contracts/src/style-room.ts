import { z } from 'zod';
import { defineEndpoint, noBody } from './endpoint';
export const CITIES = [
  'tehran',
  'karaj',
  'mashhad',
  'isfahan',
  'rasht',
  'tabriz',
  'shiraz',
  'ahvaz',
  'yazd',
  'qom',
  'bandar',
] as const;
export const weatherSchema = z.object({ temp: z.number(), rain: z.boolean() });
export const voteId = z.string().regex(/^[a-f0-9]{48}$/);
const productRef = z
  .object({
    slug: z.string().regex(/^[a-z0-9-]{3,40}$/),
    productId: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
  })
  .strict();
export const pollSchema = z
  .object({ looks: z.array(z.array(productRef).min(1).max(7)).min(2).max(3) })
  .strict();
export const voteBody = z.object({ index: z.number().int().min(0).max(2) });
const pollView = pollSchema.extend({ votes: z.array(z.number().int()) });
export type PollView = z.infer<typeof pollView>;
export const roomEndpoints = {
  create: defineEndpoint({
    method: 'POST',
    path: '/v1/public/stylist/polls',
    auth: true,
    request: pollSchema,
    response: z.object({ id: voteId }),
  }),
  poll: defineEndpoint({
    method: 'GET',
    path: '/v1/public/stylist/polls/:id',
    auth: false,
    request: noBody,
    response: pollView,
  }),
  vote: defineEndpoint({
    method: 'POST',
    path: '/v1/public/stylist/polls/:id',
    auth: true,
    request: voteBody,
    response: pollView,
  }),
  weather: defineEndpoint({
    method: 'GET',
    path: '/v1/public/stylist/weather/:city',
    auth: false,
    request: noBody,
    response: weatherSchema.nullable(),
  }),
};
