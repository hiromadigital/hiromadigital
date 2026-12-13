# New-registration bonus controls

## Scope and behavior

Admin Settings has independent Direct Referral and Package Binary controls for **new registrations**. This phase does not implement V2 pricing, free membership, ten-bottle activation, load wallets or new product compensation rates. Product Binary and Unilevel retain their existing product-sale rules. Package-upgrade rules remain unchanged; this is not a global compensation shutdown.

A scheduled policy applies to registrations whose database transaction begins on/after its effective time, **including already-issued unused PINs**. Management explicitly approved that scope. It does not rewrite issued PIN economics. Disabled source allocations are recorded in `registration_bonus_retentions`, not issued as commissions, credited as wallet income or deposited into new Package Binary reserve lots. When Package Binary is OFF, registration produces no Package Binary settlement/volume/reward. Network placement and sponsor attribution are still recorded.

Historical financials retain their original enabled defaults. Completed registration snapshots, existing payable lots, wallet balances and carry-over are immutable. Turning a control ON later does not back-pay registrations completed OFF. Replays use the original durable receipt and cannot choose a different policy.

No policy is seeded by the migration. **Existing ON behavior remains until an authorized owner schedules an OFF version.**

## Controls and protection

- Owner Admin only; staff and delegated Admin identities cannot directly read/change these settings.
- Same-origin mutation, Admin Security PIN, reason (10–500 characters), explicit acknowledgment about unused PINs and optimistic latest-policy ID.
- Effective time must be at least one minute ahead and within 90 days. Versions must be appended in increasing effective-time order. Existing scheduled versions cannot be edited/deleted; review history before scheduling a later version.
- Policy creation must commit with matching owner audit evidence. Policy records and retention evidence are append-only, with new table/sequence access revoked from anonymous and authenticated Supabase API roles.
- Registration policy flags and timestamp are authored by a database BEFORE INSERT trigger, not accepted from a client. A shared/exclusive advisory lock serializes policy capture versus policy creation. The frozen decision survives future policy changes.
- DB guards reject attempts to insert Direct Referral/Package Binary commissions or settlement evidence when the source policy is OFF. Deferred commit checks require exact retained allocation evidence and prohibit disabled reserve/settlement obligations.
- Existing registration economics and PIN validators continue to run. Legacy mandatory-bonus/reserve functions are extended only with a source-specific OFF branch; their ON behavior is preserved.
- Runtime provisioning and `verify-financial-runtime-role.ts` include the new protected tables/functions. Runtime may append owner-audited policy versions, but cannot modify policy history or directly write retention evidence.

## Schema and API

Migration: `20261213010000_registration_bonus_policy` (explicit PostgreSQL transaction).

- SQL-owned `registration_bonus_policies`: revision, flags, effective timestamp, owner, reason and creation timestamp.
- `registration_financials`: optional policy reference, two immutable effective flags and DB-authored evaluation timestamp.
- SQL-owned `registration_bonus_retentions`: exact disabled Direct Referral and Package Binary allocations, linked to original registration and policy.
- `GET/PATCH /api/admin/settings/registration-bonuses` and Admin Settings → New registration bonuses. The read response includes current controls, recent version history and all-time policy-retained allocation totals.
- `src/app/lib/registrationBonusPolicy.ts` handles validation and source-decision reads. Registration uses the DB decision after recording its unchanged paid economics.

The schema is not yet migrated in production. Before migration, the new settings endpoint returns a useful migration-required response and registration retains ON behavior. During a migration/app rollout, keep maintenance enabled: the old app does not honor OFF policies and would be rejected by the database guards. Do not schedule OFF until the matching application is deployed and verified.

## Validation and release

Tests cover flag/time/scope validation, owner/origin/Security PIN/stale-request rejection, atomic audit, migration transaction rollback, immutable policies, runtime permissions, product/Unilevel qualification, City/Branch registration, already-issued PINs, ON/OFF combinations, retained amounts, bypass denial, original wallet preservation and replay after re-enabling.

Run tests with explicit local disposable database URLs. HTTP fixtures disable SMS/email providers. Never use the normal `.env.local` database URL for integration tests: it targets live.

Local validation on 13 December 2026: 745 regression tests passed (12 optional integration tests skipped in that command); all 21 isolated PostgreSQL integration checks passed. All nine City/Branch HTTP scenarios passed under Node 20, including real owner settings GET/PATCH, Security PIN verification, matching audit, future scheduling and stale-save rejection. TypeScript and production build passed. The migration's apply/transactional rollback and runtime restrictions were tested on disposable local databases. These results do not claim a production deployment or a live switch change.

Before a separately approved production release:

1. Review the migration, both scopes (registration only and unused PIN applicability), and retained-funds accounting. Resolve the initial audit's existing Supabase API exposure finding under a separately approved security change; this migration only protects its new objects.
2. Take a fresh protected backup, verify a restore and record source/grant/liability baselines. Prior launch backups are not current release backups.
3. Under maintenance, apply the reviewed migration and deploy the matching application. Reconfigure/verify the runtime role and exact financial release approval SHA through the established release process.
4. Confirm old balances, original PIN snapshots, source rules, current ON defaults, product workers and owner access. No direct Admin registration route is enabled by this change.
5. Owner schedules the approved OFF/OFF policy in Admin Settings, verifies history and refreshes after the effective time. Verify an authorized real transaction only with separate operational authorization; do not create production test accounts silently.
6. Resume operation after verification. Monitor immutable policy source, no registration-only commissions, retained allocations, stock/PIN single consumption, sponsor/tree and real product settlement.

Rollback before production writes: use a tested transactional schema/function rollback or restore of the isolated rehearsal, not modifications to historical migration files. After policies or registrations commit, preserve their snapshots/evidence and prefer a compatible application/forward repair. Scheduling a future ON policy is prospective and does not reverse paid balances or create back-pay; it is not a database rollback. No live migration, policy creation, SMS test, deployment or price change is authorized merely by implementing these controls locally.
