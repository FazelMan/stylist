import { z } from 'zod';
import { defineEndpoint, noBody } from './endpoint';

export const healthResponse = z.object({
  status: z.enum(['ok', 'degraded']),
  checks: z.object({ database: z.enum(['up', 'down']), redis: z.enum(['up', 'down']) }),
});

export const healthEndpoints = {
  health: defineEndpoint({
    method: 'GET',
    path: '/v1/health',
    request: noBody,
    response: healthResponse,
    auth: false,
  }),
} as const;
