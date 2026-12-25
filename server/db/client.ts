import { Client } from 'pg'
import { PgDialect } from 'drizzle-orm/pg-core'
import { sql, type SQL } from 'drizzle-orm'
import type { Env, Context } from '../env'
export { sql }

// Compile parameterised statements with Drizzle. One connection per Worker request.
// Hyperdrive owns the pool. Never cache a socket between edge invocations.
const dialect = new PgDialect()
export class Database {
  constructor(private client: Client) {}
  async rows<T = Record<string, unknown>>(statement: SQL): Promise<T[]> {
    const query = dialect.sqlToQuery(statement)
    return (await this.client.query(query.sql, query.params)).rows as T[]
  }
  async one<T = Record<string, unknown>>(statement: SQL): Promise<T | undefined> {
    return (await this.rows<T>(statement))[0]
  }
  async tx<T>(task: (db: Database) => Promise<T>): Promise<T> {
    await this.client.query('BEGIN')
    try {
      const result = await task(this)
      await this.client.query('COMMIT')
      return result
    } catch (err) {
      await this.client.query('ROLLBACK').catch(() => {})
      throw err
    }
  }
}

export async function withDb<T>(env: Env, ctx: Context, task: (db: Database) => Promise<T>) {
  const client = new Client({
    connectionString: env.DB.connectionString,
    connectionTimeoutMillis: 4500,
  })
  // Surface failures only through bounded requests, never raw driver logs.
  client.on('error', () => {})
  try {
    await client.connect()
    return await task(new Database(client))
  } finally {
    ctx.waitUntil(client.end().catch(() => {}))
  }
}
