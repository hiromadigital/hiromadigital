import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { randomUUID } from 'node:crypto'
import { buildRegistrationPinSnapshot } from '../src/app/lib/registrationPinSnapshot'

const container = process.env.HIROMA_PRICING_TEST_CONTAINER
test(
  'isolated PostgreSQL migration accepts exact explicit and legacy allocations, rejects tampering, and rolls back cleanly',
  { skip: !container },
  () => {
    const db = `pricing_${randomUUID().replaceAll('-', '')}`
    const run = (args: string[], input?: string) =>
      execFileSync(
        'docker',
        ['exec', ...(input === undefined ? [] : ['-i']), container!, ...args],
        {
          input,
          encoding: 'utf8',
          windowsHide: true,
          maxBuffer: 32 * 1024 * 1024,
          stdio: ['pipe', 'pipe', 'pipe'],
        },
      )
    const sql = (text: string) =>
      run(
        ['psql', '-U', 'postgres', '-d', db, '-v', 'ON_ERROR_STOP=1', '-qAt'],
        text,
      )
    run(['createdb', '-U', 'postgres', db])
    try {
      sql(
        gunzipSync(
          readFileSync('tests/fixtures/unilevelFinancialBaseline.sql.gz'),
        ).toString(),
      )
      const migration = readFileSync(
        'prisma/migrations/20261211120000_explicit_registration_pricing/migration.sql',
        'utf8',
      )
      // Prove transactional rollback before applying for real on this disposable DB.
      sql('BEGIN;\n' + migration + '\nROLLBACK;')
      assert.equal(
        sql(
          "SELECT count(*) FROM information_schema.columns WHERE table_name='packages' AND column_name='registration_customer_price'",
        ).trim(),
        '0',
      )
      sql('BEGIN;\n' + migration + '\nCOMMIT;')
      sql(
        readFileSync(
          'prisma/migrations/20261211121000_correct_referral_manila_date/migration.sql',
          'utf8',
        ),
      )
      assert.equal(
        sql(
          "SELECT prosecdef FROM pg_proc WHERE proname='validate_direct_referral_settlement_insert' AND pronamespace='public'::regnamespace",
        ).trim(),
        't',
      )
      for (const [utc, day] of [
        ['2026-12-10 16:00:00', '2026-12-11'],
        ['2026-12-11 02:00:00', '2026-12-11'],
        ['2026-12-11 15:59:59', '2026-12-11'],
        ['2026-12-11 16:00:00', '2026-12-12'],
      ]) {
        assert.equal(
          sql(
            `SELECT (timestamp '${utc}' AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Manila')::date`,
          ).trim(),
          day,
        )
      }
      sql(
        readFileSync(
          'prisma/migrations/20261211130000_scope_registration_pricing_to_city/migration.sql',
          'utf8',
        ),
      )
      sql(
        "INSERT INTO packages(id,name,price,direct_referral_bonus,pairing_bonus_value,point_php_value,registration_customer_price,registration_product_value) VALUES('00000000-0000-4000-8000-000000000001','City-only pricing fixture',660,300,400,10,2998,1730)",
      )
      sql(
        readFileSync(
          'prisma/migrations/20261211140000_align_branch_registration_customer_total/migration.sql',
          'utf8',
        ),
      )
      const fulfillmentMigration = readFileSync('prisma/migrations/20261211150000_equivalent_registration_fulfillment/migration.sql', 'utf8')
      sql('BEGIN;\n' + fulfillmentMigration + '\nROLLBACK;')
      assert.equal(sql("SELECT to_regclass('public.registration_pin_fulfillments') IS NULL").trim(), 't')
      sql(fulfillmentMigration)
      assert.equal(sql("SELECT prosecdef FROM pg_proc WHERE oid='public.retain_product_binary_package_stock()'::regprocedure").trim(), 't')
      const input = {
        packageId: 'starter',
        packageName: 'Starter',
        configuredPinPrice: 1268,
        directAllocation: 300,
        points: 400,
        acquisitionTier: 'city' as const,
        registration_customer_price: 2998,
        registration_product_value: 1730,
        products: [
          {
            product_id: 'poseidon',
            quantity: 10,
            product: {
              price: 249,
              reseller_price: 183,
              city_price: 163,
              branch_price: 150,
              cost_price: 110,
            },
          },
        ],
      }
      const explicit = buildRegistrationPinSnapshot(input)
      const legacy = buildRegistrationPinSnapshot({
        ...input,
        configuredPinPrice: 660,
        registration_customer_price: null,
        registration_product_value: null,
      })
      const valid = (value: unknown) =>
        sql(
          `SELECT public.registration_snapshot_is_valid($snapshot$${JSON.stringify(value)}$snapshot$::jsonb,'starter')`,
        ).trim()
      assert.equal(valid(explicit), 't')
      assert.equal(valid(legacy), 't')
      const mismatch = structuredClone(explicit)
      mismatch.products[0].outlet_line_total_snapshot = 1830
      assert.equal(valid(mismatch), 'f')
      const partial = structuredClone(explicit)
      delete partial.products[0].outlet_line_total_snapshot
      assert.equal(valid(partial), 'f')
      const fakeRetail = structuredClone(explicit)
      fakeRetail.products[0].srp_snapshot = -1
      assert.equal(valid(fakeRetail), 'f')
      assert.equal(
        sql(
          "SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('registration_snapshot_is_valid','registration_snapshot_matches_pin','validate_registration_pin_snapshot','validate_registration_pin_after_product_snapshot')",
        ).trim(),
        '4',
      )
    } finally {
      run(['dropdb', '-U', 'postgres', db])
    }
  },
)
