# Registration scent selection — local phase

## Scope

This phase adds one-bottle customer scent selection without activating V2 pricing, reserve rates or membership activation. No production migration, product repricing or deployment is performed. Existing normal environment files target production; only explicit disposable local test databases may be mutated for tests.

Admin Packages > Edit Starter > One-bottle registration scent choices manages an allowlist of active, binary-eligible products. This saves separately from package pricing. It does not reinterpret package contents as alternatives: the one-bottle PIN contract still contains one reference product, and the list defines equivalent alternatives.

A one-bottle PIN with configured options requires an explicit customer choice in the registration form after verification (location step). Only stock available at that outlet, after reservations, is offered. The final review shows the selected scent and exactly one bottle. The choice survives refresh with the registration draft. No password, raw PIN or client-provided price is stored in the draft.

The server checks the allowlist, active product status, available inventory and exact equivalence to issued retail price, reseller price and outlet acquisition cost. The database validates the selected SKU against the current allowlist and prices under row locks. PIN consumption, stock deduction, fulfillment evidence, account creation and recovery receipt commit together. Changed retry details cannot consume the same PIN twice. If stock is unavailable, the form remains and the operator can refresh choices without restarting.

Legacy multi-bottle PINs retain their original economics and equivalent-bundle behavior. Already-paid POS intakes retain their released contents. They cannot be converted to one bottle through a request parameter. New issuance/requests for customer-choice packages require exactly one bottle. Clearing the allowlist restores fixed-bundle operation; existing completed fulfillment evidence remains immutable.

## Prerequisites and release

Migration: `20261213030000_registration_scent_selection`, after the existing fulfillment migration and alongside the matching application. The planned retirement migrations remain part of their own reviewed release. The new migration does not seed an allowlist, change a package quantity, reprice products or PINs, alter reserves or create/activate member accounts.

The current Starter remains the old configuration until a separately reviewed V2 financial cutover. Do not simply change the old package to PHP 249/PHP 50: legacy snapshot validators require funded recruitment allocations even though retirement suppresses new payouts. That requires a versioned V2 source contract with zero recruitment allocations, coordinated product funding and activation protections. This phase deliberately preserves that guard.

Before production rollout, use maintenance, a fresh protected backup with restore verification, matching migrations/application, runtime-role verification and the financial release approval SHA. No production test accounts or SMS are authorized by these local tests. The previous Supabase broad-grants audit finding remains a separate release concern.


## Validation — 13 December 2026

747 regression checks passed (13 optional integrations skipped in that run). The new migration apply/rollback and financial-history/runtime permission check passed on a disposable local database. Twelve legacy HTTP registration scenarios and both new City/Branch scent-selection scenarios passed, including missing/invalid choices, reserved stock, direct invalid-SKU insertion, immutable fulfillment evidence, Admin allowlist save, single consumption, retry/recovery and login. The one-bottle test fixtures deliberately preserve existing price contracts; they do not claim V2 financial rollout. TypeScript and production build passed. No real SMS/email was sent.
