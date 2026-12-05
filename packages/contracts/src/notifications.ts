import { z } from 'zod';
import { defineEndpoint, noBody } from './endpoint';

// ---------- in-app notifications (M1.11, Q141, ADR 0015) ----------

export const notificationSchema = z.object({
  id: z.string(),
  kind: z.string(),
  titleFa: z.string(),
  bodyFa: z.string(),
  /** A panel path (never an external URL). */
  link: z.string().nullable(),
  readAt: z.string().nullable(),
  createdAt: z.string(),
});
export type NotificationItem = z.infer<typeof notificationSchema>;

export const notificationListSchema = z.object({
  items: z.array(notificationSchema),
  unread: z.number().int(),
});
export type NotificationList = z.infer<typeof notificationListSchema>;

export const notificationEndpoints = {
  list: defineEndpoint({
    method: 'GET',
    path: '/v1/me/notifications',
    request: noBody,
    response: notificationListSchema,
    auth: true,
  }),
  markRead: defineEndpoint({
    method: 'POST',
    path: '/v1/me/notifications/:id/read',
    request: noBody,
    response: z.object({ ok: z.literal(true) }),
    auth: true,
  }),
  markAllRead: defineEndpoint({
    method: 'POST',
    path: '/v1/me/notifications/read-all',
    request: noBody,
    response: z.object({ ok: z.literal(true) }),
    auth: true,
  }),
};
