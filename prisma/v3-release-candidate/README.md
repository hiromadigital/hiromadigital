# Registration schema release record

Applied on 2026-12-14 to the connected Supabase application database after a public-schema restore rehearsal. The SQL was run in one transaction, outside Prisma migration history. Do not rerun on that target. Reconcile this baseline before introducing a Prisma migration for the same tables.

The migration creates only v3_memberships, v3_referrals and v3_email_checks. It leaves legacy orders, balances, compensation policies and PINs untouched. No V2 migration or sandbox freeze belongs to this release.

To pause enrollment, keep the application route disabled. Preserve any new membership and sponsor records. Do not drop populated tables. This schema does not enable production routes, test IDs, checkout or payouts.
