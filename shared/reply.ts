import { z } from 'zod'
import { langs } from './language'

// This is deliberately a closed vocabulary. Even the app cannot attach a
// customer message, example, name, shipment, date or model instruction.
export const replyTasks = [
  'availability',
  'day',
  'day_for_slot',
  'time',
  'visit',
  'change',
  'options',
  'pause',
  'review_again',
  'keep',
  'payment_choice',
  'street',
  'house',
  'landmark',
  'city',
  'postal',
  'check_address',
  'check_payment',
  'check_return',
] as const
export type ReplyTask = (typeof replyTasks)[number]
export const replyInput = z
  .object({
    task: z.enum(replyTasks),
    language: z.enum(langs),
    tone: z.enum(['friendly', 'formal', 'concise']),
    cue: z.enum([
      'neutral',
      'waiting',
      'concerned',
      'apologetic',
      'frustrated',
      'revised',
      'tentative',
      'clarify',
      'repeat',
    ]),
  })
  .strict()
export type ReplyInput = z.infer<typeof replyInput>
export const draftText = z
  .object({
    text: z.string().min(3).max(180),
    ack: z.string().max(90).nullable().optional(),
  })
  .strict()
export type DraftText = z.infer<typeof draftText>
export const writingResult = z
  .object({
    // A rejected reply still used tokens. Discard rejected content at the first boundary.
    draft: draftText.nullable(),
    provider: z.enum(['gemma', 'qwen']),
    input: z.number().int().min(0).max(10000),
    output: z.number().int().min(0).max(1000),
    ms: z.number().int().min(0).max(60000),
  })
  .strict()
export type WritingResult = z.infer<typeof writingResult>
export type WriteReply = (input: ReplyInput) => Promise<WritingResult & { cached?: true }>
