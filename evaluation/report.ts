import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { Client } from 'pg'
import { langs } from '../shared/interpret'
import { origin } from '../server/tms/client'

// Explicit allowlist: never store customer turns, prompt text or fixture payloads.
const code = z.string().regex(/^[a-zA-Z_ -]{1,60}$/)
const schema = z.object({
  mode: z.enum(['offline', 'hosted']),
  date: z.iso.datetime(),
  pack: z.string().regex(/^[a-f0-9]{12}$/),
  total: z.number().int().positive(),
  passed: z.number().int().nonnegative(),
  distinct: z.number().int().positive(),
  inference: z.object({
    calls: z.number(),
    errors: z.number(),
    gemma: z.number(),
    qwen: z.number(),
    estimated: z.number(),
    duration: z.number(),
  }),
  writing: z
    .object({
      generated: z.number().int().nonnegative(),
      reused: z.number().int().nonnegative(),
      rejected: z.number().int().nonnegative(),
      unavailable: z.number().int().nonnegative(),
    })
    .optional(),
  reusedInputs: z.number().int().nonnegative().optional(),
  results: z
    .array(
      z.object({
        id: z.string().regex(/^\d{3,6}$/),
        lang: z.enum(langs),
        expected: code,
        actual: code,
        errors: z.array(code),
        trace: z.array(code),
        pass: z.boolean(),
      }),
    )
    .max(1000),
})
async function publish() {
  const [file, rev] = process.argv.slice(2)
  if (!file || !rev || !/^[0-9a-f]{7,40}$/.test(rev) || !process.env.PGHOST) throw new Error()
  const { results, ...summary } = schema.parse(JSON.parse(readFileSync(file, 'utf8')))
  if (summary.total !== results.length || results.filter((r) => r.pass).length !== summary.passed)
    throw new Error()
  const db = new Client({
    ssl: process.env.PGSSLROOTCERT
      ? { ca: readFileSync(process.env.PGSSLROOTCERT, 'utf8'), rejectUnauthorized: true }
      : undefined,
  })
  await db.connect()
  try {
    const run = summary.mode + '-' + rev.slice(0, 9) + '-' + Date.now()
    const batch = await db.query(
      `with report as (
     insert into rescue.evaluation_runs(tenant,id,revision,mode,summary)
     select id,$1,$2,$3,$4::jsonb from rescue.tenants where kind='demo' and tms_origin=$6 returning tenant,id
   )
   insert into rescue.evaluation_results(tenant,run,scenario,result)
   select report.tenant,report.id,r->>'id',r from report,jsonb_array_elements($5::jsonb) r`,
      [run, rev, summary.mode, JSON.stringify(summary), JSON.stringify(results), origin],
    )
    if (!batch.rowCount) throw new Error()
    console.log('Added', batch.rowCount, 'redacted', summary.mode, 'results')
  } finally {
    await db.end()
  }
}
publish().catch((err) => {
  console.error(
    err?.code ?? err?.name,
    err instanceof z.ZodError ? err.issues[0]?.path.join('.') : '',
  )
  console.error('Report import failed. Check database, revision and report shape.')
  process.exitCode = 1
})
