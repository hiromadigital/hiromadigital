# V3 preparation and protection

14 December 2026 · Local review · No production cutover

## Recovery baseline

The V2 guide checkpoint is 18b61a0 on feature/registration-bonus-controls.
The local branch feature/v3-loyalty-affiliate-rewards starts there. Preserve
the V2 branch and the open PR independently of V3.

The private Phase 0 backup contains a verified Git bundle, the external MP4
and subtitles, a PostgreSQL 17 custom dump and a verification manifest.
Keep all of these outside Git. The dump covers public and the launch archive
schema in one read-only snapshot. A disposable network-isolated PostgreSQL
17 restore checked the SHA-256 digest and all 300 table counts (1,783 rows).
The rehearsal used placeholder roles, extensions and --no-owner. It does
not verify production ownership or cover managed Auth, Storage objects,
platform settings, credentials or role definitions. Keep a separately
protected off-device copy before production work.

## Migration gate

The connected target recorded 181 completed migrations through
20261212010000_branch_sale_funded_stock and no unresolved failed executions.
Ten December 13 V2 migrations remain unapplied. Do not run migrate deploy
blindly. The private migration-review.json lists 27 historical checksum
differences after line-ending checks. Two match older Git files. Retrieve
the original release SQL for the other 25 and compare applied functions,
triggers, grants, constraints and ledger invariants on a restored copy.
Differences alone do not establish database corruption. Preserve the
original history and resolve verified gaps with reviewed forward changes.

## Controls and transition plan

1. Keep accountSession, login throttling, staff permissions, payment
   authorization, audit and runtime-role boundaries. The 82 focused tests
   in 18 files passed. They do not certify production permissions or V3.
   Repeat the runtime-role verification against the staging target.
2. Inventory the pending V2 SQL individually. The member activation migration
   requires a unique PIN, starts at one bottle and defaults to ten. V3 free
   registration starts at zero without a PIN. Preserve existing PIN evidence.
   Use explicit cohort and status fields. Never infer V3 access from an
   absent activation row. Review guideViewer and auth/me together.
3. Add versioned price and membership records first. Preserve historic
   order snapshots and existing sponsor links. Require separate authorization
   for reseller and dealer approval. Test mixed orders crossing bottle five.
4. Preserve paid-delivered checks, order uniqueness, row locks and inventory
   reservations. City load SQL debits 50 per unit for the old activation
   flow. Define separate effective-dated funding for V3. Confirm POS proof,
   settlement balance, wholesale eligibility, refund handling and idempotent
   retries before allowing credits. Route all credits through the existing
   commission writer and wallet ledger. Reconcile deposits separately.
5. Keep proposed second-level and pool policies disabled pending decisions.
   Separate loyalty eligibility from payout verification. Snapshot rates and
   implement unique sale, beneficiary and allocation keys. Reconcile monthly
   shares to funded sales and test zero shares, retries and reversals.
6. Preserve legacy commission liabilities and funded inventory. Inventory
   scheduled Product Binary and Unilevel jobs, including the pending V2
   five-level constraint. Separate new business by transaction cohort and
   drain legacy obligations once. Verify no sale receives both plans.
7. Rehearse on disposable staging with outbound SMS, email, payouts and
   cron disabled. Test concurrent orders, failed payments, duplicate identities,
   access across roles, sponsor changes, and ledger totals. Compare before
   and after counts and balances. Review the V3 guide before publishing.

## Release and rollback

Before release obtain a fresh protected backup, rehearse restoration including
managed-service dependencies, and confirm the deployment target and approvals.
Pause writes and jobs during cutover. Keep additive changes compatible with
the actual deployed build. On failure disable new writes and V3 jobs, preserve
post-cutover evidence and reconcile any external payments before rollback.
Never overwrite newer financial activity with an older snapshot. Restore to
a separate target first and verify balances, inventory and permissions.
