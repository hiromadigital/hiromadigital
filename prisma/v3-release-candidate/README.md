# Registration schema release record

Applied on 2026-12-14 to the connected Supabase application database after a public-schema restore rehearsal. The SQL was run in one transaction, outside Prisma migration history. Do not rerun on that target. Reconcile this baseline before introducing a Prisma migration for the same tables.

The migration creates only v3_memberships, v3_referrals and v3_email_checks. It leaves legacy orders, balances, compensation policies and PINs untouched. No V2 migration or sandbox freeze belongs to this release.

To pause enrollment, keep the application route disabled. Preserve any new membership and sponsor records. Do not drop populated tables. This schema does not enable production routes, test IDs, checkout or payouts.

## Read-only rewards release

Apply rewards-readonly.sql once after registration.sql. It creates an empty credit journal and the member balance view. The runtime has read-only access to individual rewards. A database constraint blocks all credit inserts until a separate sales release. There are no sales, simulated credits, funds or withdrawal grants. The available amount means earned credits unlocked at five bottles. Before enabling any holds or withdrawals, deduct reservations, payments and reversals in the same balance snapshot.

## POS Phase 1 candidate

The enrollment schema above remains the live baseline. Do not apply pos-phase1.sql to production. No live route, outlet, SKU or payment writer is enabled. Never apply the numbered staging migrations to a populated deployment.

The new journal references existing users, distributor profiles, referral links, catalog and inventory. It records V3 orders separately from legacy orders so that the existing commerce triggers cannot create duplicate binary or Unilevel awards. The settlement entry point is the insertion of verified evidence by a trusted server process. It is not an API for cashier assertions. Only a confirmed handover may create an order. Keep the verifier and all write grants disabled until Phase 2.

For a City sale, the initial ₱50 or repeat ₱20 is debited from prepaid load. A qualifying ₱199 reseller purchase requires checked retail evidence and a funded company reserve assigned to that outlet. Branch sales use the company sale margin. Reward allocations are held accounting entries only. There are no member wallet postings or withdrawals. The monthly nationwide pool calculation must use the journal exactly once before launch.

Before a pilot, reconcile actual catalog prices, funding sources, City load approvals, payment verification, order and shift reporting, returns, payout controls and staff permissions. Production accounting and the local practice wallet must never be combined. Review and rehearse on a restored clone, including recovery and concurrent debit tests.

To run the fixture on the isolated hiroma-pos-local14 Docker clone, use PowerShell from the repository root. The script rolls back even the candidate DDL. The clone requires the seeded demo owners, no existing outlet profiles and an unused V3 membership.

```powershell
$sql = (Get-Content prisma/v3-release-candidate/rewards-readonly.sql -Raw).Replace('COMMIT;', '') + (Get-Content prisma/v3-release-candidate/pos-phase1.sql -Raw).Replace('BEGIN;', '').Replace('COMMIT;', '') + (Get-Content prisma/v3-release-candidate/test-pos-phase1.sql -Raw)
$sql | docker exec -i hiroma-pos-local14 psql -U postgres -d hiroma_v3_stage -v ON_ERROR_STOP=1
```
