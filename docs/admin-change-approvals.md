# Admin change approvals

Products and the five System Settings fields now have a Maker–Approver workflow at `/dashboard/admin/change-requests` (Security → Change Approvals).

- Maker: propose product creation, updates, archival, or system settings changes; cancel their own pending requests.
- Approver: review the server-recorded before/proposed values, approve or reject another account's request. Rejection requires a reason.
- Viewer: read requests and history only.
- Owner: submit or independently review. Self-approval is prohibited even for Owners. Existing Owner direct mutation routes remain available and audited. This release does **not** impose two-person control on Owner emergency/direct access.
- Employee Staff Access remains separate and cannot access this workflow.

Requests are scoped to the Owner that created the admin identity. They contain immutable proposals and Maker identity, reason, and timestamps. Submission never modifies the catalog or settings. Approval rechecks active database roles, account state, Maker authority, and Owner membership. Pending requests are locked during decisions. Target records are locked and compared against the original snapshot; changed records produce a terminal `stale` request, requiring a fresh submission. Concurrent approvals cannot apply twice. Changes, final status and required audit evidence commit or roll back together. New products record the resulting product ID in approval history and audit metadata.

Requests have pending, approved, rejected, cancelled, or stale status. Submitted proposals and terminal decisions cannot be edited or deleted; database triggers enforce this. A client submission key returns the original immutable request on retry. No arbitrary API paths, queries, or unsupported settings can be submitted.

## Deployment

Apply only `20261204090000_admin_change_approvals` with the database migration identity, after target verification and review. The app runtime role gets SELECT/INSERT/UPDATE on the request table, without DELETE/TRUNCATE. Do not use `db push` or rewrite migration history. The UI fails closed if the approval table is not installed.

Validation: run `npx tsx --test tests/adminApprovalPolicy.test.ts tests/adminAccess.test.ts tests/adminActivity.test.ts`. For transaction coverage, run `tests/adminApprovals.integration.test.ts` with `TEST_DATABASE_URL` pointing to a disposable local PostgreSQL database whose name contains `test`. CI can use its existing local test PostgreSQL service. The integration test refuses remote production database targets and removes only its uniquely named test schema.

## Using the workflow

1. The Owner creates separate Maker and Approver accounts under Admin Access. Each signs in at `/login/admin`.
2. The Maker opens Change Approvals, chooses the action, selects/searches the product when applicable, enters values and a reason, and submits.
3. The Approver opens the pending request and compares the proposed values with the original. They confirm approval or reject with a reason.
4. Approved changes appear in Products or System Settings. The request and Admin Logs retain the Maker, reviewer, before/proposed values, status, and reason.

Payout processing, account access, and other financial actions are outside this release's approval workflow. Delegated direct writes remain blocked.

Migration `20261204090000_admin_change_approvals` was applied to the connected Supabase database on 2026-12-04 after matching owner/runtime database fingerprints. Existing counts stayed at 12 users, 5 products, and 14 settings. Runtime SELECT/INSERT/UPDATE succeeded; DELETE/TRUNCATE and Supabase public REST role access were denied. No admin accounts or production change requests were created during validation.

## End-to-end verification (2026-12-05)

The actual app was tested against a separate local PostgreSQL database with test Owner, Maker, Approver, Viewer, employee and second-Owner accounts. Twenty-six HTTP checks passed through real login, proxy, route handlers and Prisma. Coverage included product create/update/archive, settings application, independent approval, rejection, cancellation, stale changes, role revocation, owner isolation, replay/concurrent decisions and transactional rollback on an intentionally failed audit insert. Stored records were inspected directly.

Browser testing found and fixed a delegated-sidebar crash: menu groups with children have no URL and were being passed to `canDelegateAccess`. Groups now skip URL checks, and an absent/empty path fails closed. A regression assertion covers that input. After the fix, Maker submission, independent Approver confirmation and Viewer-only history were exercised in the real browser UI. The resulting setting changed from 900.00 to 975.00 with exactly one approval audit record. These were isolated test values; no live products, settings or admin accounts were changed during the end-to-end test.
