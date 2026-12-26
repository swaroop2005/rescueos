import { z } from 'zod'

import { langs, slots } from './language'
export { langs, slots, type Lang, type Slot } from './language'
export const goals = [
  'delivery',
  'address',
  'prepaid',
  'return',
  'dispute',
  'operator',
  'policy',
  'abuse',
  'unrelated',
  'unsure',
] as const
// These are conversation moves, never permissions to call the TMS. The
// assistant chooses the language and fills facts from the current case.
export const moves = [
  'request',
  'greeting',
  'thanks',
  'pause',
  'order_info',
  'attempt_info',
  'status',
  'payment_info',
  'return_info',
  'address_help',
  'landmark_help',
  'dates',
  'slots',
  'repeat',
  'choices',
] as const
export type Move = (typeof moves)[number]
export const attitudes = ['neutral', 'apologetic', 'frustrated', 'concerned'] as const
export type Attitude = (typeof attitudes)[number]
export const references = [
  'first',
  'second',
  'third',
  'fourth',
  'last',
  'earlier',
  'later',
] as const
export const observation = z.object({
  goal: z.enum(goals),
  day: z.number().int().min(0).max(3).nullable(),
  slot: z.enum(slots).nullable(),
  ambiguous: z.boolean(),
  move: z.enum(moves).optional(),
  attitude: z.enum(attitudes).optional(),
  detected: z.enum(langs).optional().catch(undefined),
  question: z.string().max(110).nullable().optional().catch(null),
  reference: z.enum(references).nullable().optional(),
  // A verbatim time or selection clue from already-filtered words, checked before use.
  cue: z.string().max(64).nullable().optional(),
})
export type Observation = z.infer<typeof observation>
export const analysisInput = z
  .object({
    words: z.string().min(1).max(380),
    dayOffset: z.number().int().min(0).max(3).optional(),
    previous: z
      .object({
        waitingFor: z.enum(['day', 'slot', 'review', 'clarification', 'followup']),
        dayOffset: z.number().int().min(0).max(3).optional(),
        slot: z.enum(slots).optional(),
        about: z.enum(moves).optional(),
      })
      .strict()
      .optional(),
    language: z.enum(langs),
    context: z.enum(['delivery', 'address', 'prepaid', 'return', 'unknown']),
    provider: z.enum(['auto', 'gemma', 'qwen']).default('auto'),
  })
  .strict()
export type AnalysisInput = z.infer<typeof analysisInput>
export const analysisResult = z.object({
  observation,
  provider: z.enum(['gemma', 'qwen']),
  model: z.string(),
  input: z.number().nonnegative(),
  output: z.number().nonnegative(),
  ms: z.number().nonnegative(),
})
export type Analysis = z.infer<typeof analysisResult>
export const GEMMA = '@cf/google/gemma-4-26b-a4b-it'
export const QWEN = 'qwen/qwen3.8-27b'
