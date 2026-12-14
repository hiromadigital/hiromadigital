# V3 retirement rehearsal

The local development preview uses a loopback PostgreSQL database named hiroma_v3_stage and a local V3_JOIN_ORIGIN. Run prisma/v3-staging/10-retire-legacy.sql once after the affiliate schema and before test-retire-legacy.sql. The database freeze persists independently of the app. Rebuild the disposable sandbox to reset it.

Never apply this SQL to production. It freezes shared order, POS and commission tables including stock operations and refuses populated legacy tables. V3 checkout and reward entries here are simulations.

## Before a live cutover

- Review the inherited V2 changes against main. Keep the old PR unmerged.
- Restore a verified backup to isolated staging. Reconcile balances, existing PIN obligations, returns, in-flight orders, payouts and queued settlements.
- Assign one reward policy per sale at a defined cutoff. Finish old obligations under their original rules, then retire old schedulers and database enqueue triggers. Preserve audit history.
- Connect V3 to real stock, verified payments, fulfillment and the wallet ledger. Test retries, refunds, concurrent bottle five and six, payout authorization and rollback. Require reconciled totals before deployment.

## Inventory rehearsal

After 10 and demo-stock.sql, apply 11-stock.sql and 12-private-preview.sql in the isolated database. Run test-stock.sql, test-affiliate-ledger.sql, test-repeat-rewards.sql and test-retire-legacy.sql. Tests roll back. The server uses a dedicated database connection. Browser roles have no direct access.

New preview orders reserve outlet stock once. Settlement consumes the hold atomically with rewards. A reversal flags a return for inspection without automatic restocking. Pre-existing pending orders have no hold and cannot settle until reconciled. Pending holds need operator release until an authorized cancellation and expiry workflow is implemented.

## Merge blockers

The V2 base at 077697a includes ten migrations from 20261213010000 through 20261213100000. Review dependencies before running any migration deployment. In particular, exclude obsolete five-level payouts and activation rules from the final execution plan. vercel.json still schedules legacy settlement. Local proxy guards have no effect in production.

## Registration email

Apply 13-email-otp.sql in isolated staging before testing registration. Set V3_EMAIL_TRANSPORT=mailpit for local tests. Explicit V3_EMAIL_TRANSPORT=resend uses RESEND_API_KEY and EMAIL_FROM for real delivery. Keep credentials in server environment variables. Production defaults to Resend once a separate registration release enables the route. This change does not open production registration.

The six-digit challenge lasts ten minutes, with a one-minute resend cooldown per normalized email and five failed attempts per challenge. Resending replaces the prior challenge. Existing request throttles still apply.
