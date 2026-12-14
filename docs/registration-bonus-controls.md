# Product-based compensation retirement

## Approved scope

Future reseller registrations earn no Direct Referral or Package Binary commission and add no Package Binary registration volume, including previously issued unused registration PINs. Sponsor links and left/right placement remain for Product Binary. Previously earned balances, settlement evidence and issued PIN economic snapshots remain unchanged.

Admin compensation settings become read-only retirement status. Silver/Gold remain readable history; new tier creation, non-Starter issuance and package upgrades are blocked. Existing unused upgrade PINs require a separately approved operational resolution; they are not automatically cancelled or refunded.

Starter editing does not require the retirement migration: before cutover, only the uniquely identified existing Starter is editable. Pending cutover does not disable existing registration bonuses. Starter retains editable explicit registration customer pricing, City product allocation and included products. Historical name, legacy funding reference, recruitment bonus values and upgrade contracts are preserved. Existing PINs are not repriced. Equivalent unused-PIN bundle substitution retains its existing financial equivalence checks.

## Product Binary

Each eligible bottle is exactly 1 PU. Future matching requires 1 PU left plus 1 PU right for one pair. Existing stored PU balances are preserved and can participate in future matching at the new threshold. Migration itself does not match or repay historical activity. Ordinary changes to matching threshold and eligible-product PU are blocked after cutover.

Existing funded-pool rules remain: PHP 5 Product Binary allocation per qualifying bottle, with existing Unilevel configuration (currently PHP 1 per level across five default levels). A pair does not guarantee a fixed payment; funded pool and settlement limits still apply. Internal company Branch transfers remain stock movements, not sales or wallet income.

This release does not implement V2 membership pricing, new product prices, ten-bottle activation, load wallets, identity/account-limit changes or PHP 10 + PHP 10 funding. Existing registration pricing is not automatically changed.

## Database boundaries

Apply both migrations in order with the matching application:

1. `20261213010000_registration_bonus_policy`: immutable source decisions and retained-allocation evidence.
2. `20261213020000_retire_recruitment_compensation`: prospective retirement, retained Starter identity, runtime restrictions and 1-PU matching.

The second migration records a database-authored cutover timestamp and retirement version. It rejects ambiguous Starter configuration or eligible products with PU other than 1. It forces future registration decisions OFF regardless of older policies. Disabled allocations become audited company-retained evidence, never wallet credits or new registration reserve obligations.

Database guards prevent new upgrade financials, retired-tier issuance, recruitment configuration changes, policy re-enabling and matching-threshold changes. Registration, stock consumption and durable receipts retain atomicity and replay protection. Historical migrations, tables and financial evidence must not be deleted.

## Local validation — 13 December 2026

- 742 regression checks passed; 13 optional integration checks skipped in that command.
- 22 isolated PostgreSQL integration checks passed; retirement preflight and rollback were rerun successfully after final changes.
- 12 City/Branch HTTP registration scenarios passed under Node 20, including old unused PINs, stock deduction once, retry/recovery, login and retirement enforcement.
- TypeScript and production build passed.

Tests used disposable local databases with SMS/email disabled. Normal environment files target live and must never be used for fixture mutations. These results do not constitute production deployment or live retirement.

## Production release requirements

No production migration or deployment was performed. Before a separately authorized release:

1. Review the exact commit, both migrations and remaining upgrade PIN treatment. Resolve the audit's existing Supabase API exposure finding through a separate security change; these new-object protections do not fix existing broad table grants.
2. Take a fresh protected backup and verify restoration. Record balance, liability, issued PIN, package and PU carryover baselines.
3. Under maintenance, apply both migrations and deploy the matching application. Reconfigure and verify the runtime role and financial release approval SHA through the established process.
4. Verify retirement status, unchanged history/PIN snapshots, Starter catalog, blocked upgrades, product workers and 1-PU matching before reopening.
5. Monitor retained allocations, single PIN/stock consumption and funded product settlements. Production test registrations require operational authorization.

After financial records commit, prefer a compatible forward repair. Do not delete retirement evidence, rewrite snapshots or restore recruitment payouts through table edits. Restoring backups after operations resume requires explicit reconciliation of intervening transactions.
