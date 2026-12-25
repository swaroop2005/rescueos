import { z } from 'zod'

export const langs = ['en', 'hinglish', 'hi', 'ta'] as const
export type Lang = (typeof langs)[number]
export const slots = ['morning', 'afternoon', 'evening'] as const
export type Slot = (typeof slots)[number]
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
export const observation = z.object({
  goal: z.enum(goals),
  day: z.number().int().min(0).max(3).nullable(),
  slot: z.enum(slots).nullable(),
  ambiguous: z.boolean(),
})
export type Observation = z.infer<typeof observation>
export const analysisInput = z
  .object({
    words: z.string().min(1).max(380),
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
