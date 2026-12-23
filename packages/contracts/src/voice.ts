import { z } from 'zod';
import { defineEndpoint, emptyResponse, noBody } from './endpoint';
import { feedbackComment } from './evaluation';

// Voice search (ADR 0086): a short recording becomes the text of a normal search. No login. The
// recording is never stored in a file and is cleared before it is read; its text goes only to the
// browser that sent it.

export const VOICE_SAMPLE_RATE = 16_000;
export const VOICE_MAX_SECONDS = 12;
/** WAV header, then 16-bit mono samples; a second of room for the recorder's last block. */
export const VOICE_MAX_BYTES = 44 + (VOICE_MAX_SECONDS + 1) * VOICE_SAMPLE_RATE * 2;
export const VOICE_CONTENT_TYPE = 'audio/wav';

export const VOICE_LANGUAGES = ['fa', 'en'] as const;
export const voiceLanguage = z.enum(VOICE_LANGUAGES);
export type VoiceLanguage = z.infer<typeof voiceLanguage>;

export const voiceStatusSchema = z.object({ available: z.boolean() });

export const voiceSearchSchema = z.object({
  /** What was heard: an estimate the shopper sees and can correct, never certain. */
  text: z.string().min(1).max(200),
  language: voiceLanguage,
});
export type VoiceSearch = z.infer<typeof voiceSearchSchema>;

/** The text so far, while the shopper is still speaking; '' = nothing heard yet. */
export const voicePartialSchema = z.object({
  text: z.string().max(200),
  language: voiceLanguage.nullable(),
});
export type VoicePartial = z.infer<typeof voicePartialSchema>;

/** Fixed reason codes of voice-search feedback (rule 11). */
export const VOICE_FEEDBACK_REASONS = [
  'WORDS_WRONG',
  'LANGUAGE_WRONG',
  'SPEECH_CUT',
  'OTHER',
] as const;

export const voiceFeedbackBody = z
  .object({
    language: voiceLanguage,
    helpful: z.boolean(),
    reasons: z.array(z.enum(VOICE_FEEDBACK_REASONS)).max(4).default([]),
    comment: feedbackComment.optional(),
  })
  .strict();
export type VoiceFeedbackBody = z.output<typeof voiceFeedbackBody>;

export const voiceEndpoints = {
  status: defineEndpoint({
    method: 'GET',
    path: '/v1/public/voice-search',
    request: noBody,
    response: voiceStatusSchema,
    auth: false,
  }),
  /** The body is the WAV file itself (`VOICE_CONTENT_TYPE`), not JSON. */
  search: defineEndpoint({
    method: 'POST',
    path: '/v1/public/voice-search',
    request: noBody,
    response: voiceSearchSchema,
    auth: false,
  }),
  /** The recording from its start until now, sent again and again while it goes on. */
  partial: defineEndpoint({
    method: 'POST',
    path: '/v1/public/voice-search/partial',
    request: noBody,
    response: voicePartialSchema,
    auth: false,
  }),
  feedback: defineEndpoint({
    method: 'POST',
    path: '/v1/public/voice-search/feedback',
    request: voiceFeedbackBody,
    response: emptyResponse,
    auth: false,
  }),
};
