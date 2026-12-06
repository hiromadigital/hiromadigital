import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { Client } from 'pg'
import { createUnilevelDatabase } from './fixtures/unilevelFixture'

const connection = process.env.UNILEVEL_INTEGRATION_DATABASE_URL

test('Supabase API grants do not provision platform roles as financial runtimes', { skip: !connection }, async () => {
  const fixture = await createUnilevelDatabase(connection!, false)
  const admin = new Client({ connectionString: connection! })
  const created: string[] = []
  const queue = 'public.queue_product_binary_pool_order(uuid,timestamptz,integer)'
  await admin.connect()
  try {
    for (const role of ['anon', 'authenticated', 'service_role']) {
      if (!(await admin.query('SELECT 1 FROM pg_roles WHERE rolname=$1', [role])).rowCount) {
        await admin.query(`CREATE ROLE ${role} NOLOGIN ${role === 'service_role' ? 'BYPASSRLS' : 'NOBYPASSRLS'}`)
        created.push(role)
      }
    }
    await fixture.owner.query(`GRANT EXECUTE ON FUNCTION ${queue} TO anon,authenticated,service_role`)
    await assert.rejects(fixture.upgrade(), /Runtime role has owner or administrative privileges/)
    await fixture.owner.query('ROLLBACK')
    await fixture.owner.query(readFileSync('prisma/migrations/20261119005000_restrict_unilevel_runtime_discovery/migration.sql', 'utf8'))
    await fixture.upgrade()
    for (const role of ['anon', 'authenticated', 'service_role']) {
      const access = await fixture.owner.query("SELECT has_function_privilege($1,$2,'EXECUTE') allowed", [role, queue])
      assert.equal(access.rows[0].allowed, false)
    }
    const runtime = await fixture.runtime.query("SELECT has_function_privilege(current_user,'public.process_unilevel_order(text)','EXECUTE') allowed")
    assert.equal(runtime.rows[0].allowed, true)
  } finally {
    await fixture.owner.query('ROLLBACK').catch(() => {})
    await fixture.close()
    for (const role of created.reverse()) await admin.query(`DROP ROLE ${role}`)
    await admin.end()
  }
})
