# V3 retirement rehearsal

The local development preview uses a loopback PostgreSQL database named hiroma_v3_stage and a local V3_JOIN_ORIGIN. Run prisma/v3-staging/10-retire-legacy.sql once after the affiliate schema and before test-retire-legacy.sql. The database freeze persists independently of the app. Rebuild the disposable sandbox to reset it.

Never apply this SQL to production. It freezes shared order, POS and commission tables including stock operations and refuses populated legacy tables. V3 checkout and reward entries here are simulations.

## Before a live cutover

- Review the inherited V2 changes against main. Keep the old PR unmerged.
- Restore a verified backup to isolated staging. Reconcile balances, existing PIN obligations, returns, in-flight orders, payouts and queued settlements.
- Assign one reward policy per sale at a defined cutoff. Finish old obligations under their original rules, then retire old schedulers and database enqueue triggers. Preserve audit history.
- Connect V3 to real stock, verified payments, fulfillment and the wallet ledger. Test retries, refunds, concurrent bottle five and six, payout authorization and rollback. Require reconciled totals before deployment.
