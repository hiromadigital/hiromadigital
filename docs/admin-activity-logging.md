# Admin activity logging

The existing admin Audit Logs screen (`/dashboard/admin/audit-logs`) defaults to Admin Activity. All Activity preserves the original system-wide view. Filters cover actor name/username/ID, action, outcome, category, risk, and Philippine calendar dates. CSV exports the current page only and escapes formulas and quotes. Sensitive fields are redacted when writing new metadata and when reading old metadata.

## Identity

Use one account per person. Owner sessions record the signed-in admin. Admin staff sessions record their own actor ID, name and username separately from `owner_id` and `effective_role`. Request context is isolated with AsyncLocalStorage. Existing detailed events retain their subject/user ID and receive the actor metadata. This does not rewrite history: old events lacking an actor snapshot cannot reliably identify which person used a shared account.

## Coverage

- All 40 active POST/PUT/PATCH/DELETE handlers below `/api/admin` have a shared audit boundary. The permanently denied admin reseller-registration endpoint is unchanged.
- Ten additional mutation handlers in payment methods, PIN requests/payment, inventory transfers, PIN-transfer receipts and support replies use the same boundary for effective admin sessions. Support typing indicators are deliberately excluded.
- The boundary saves `admin_request_started` before invoking a handler. If that write fails, the handler is not invoked and returns 503. It records completed/failed HTTP results afterward and correlates them using `audit_request_id`. Query strings, request bodies, cookies and authorization headers are not captured. Existing business `request_id` values are preserved.
- An HTTP result is request evidence, not a complete database diff. If its audit write fails after an action may have committed, the original response is preserved to avoid prompting unsafe retries. The durable start record remains, and server logs report the missing outcome with its audit request ID.
- Password, PIN and passkey successful sign-ins save evidence before issuing a session cookie. Existing password-login failures continue using the existing failure events. Passkey verification failures without an identified actor remain generic authentication failures.
- Admin logout writes an awaited event but remains available if the audit store fails.
- Admin password changes, general system settings, product create/update/archive (both product routes), admin-owner profile changes and admin staff create/access changes write required evidence in the same database transaction. Relevant non-secret before/after values are included. Existing financial transactional logs remain in place.
- Background jobs, direct SQL changes, reads, browser navigation, externally initiated changes and endpoints outside the covered groups are not guaranteed to have admin-request evidence. A future endpoint under `/api/admin` must use the shared boundary; the coverage test enforces this.

## Protection and rollout

The existing `audit_logs_append_only` trigger prevents row updates/deletes, and existing evidence-time triggers assign database timestamps. This change needs no new schema migration. Database owners can still alter triggers; this is not an independently tamper-proof external archive. The audit API requires admin role and explicit `audit_logs:view` for staff, in addition to the existing proxy permission checks.

No production deployment or database writes are performed as part of the local code checks. Check the screen with authorized individual admin accounts on the local/staging application before rollout. Test mutations against a disposable database rather than the production database configured in a developer environment.

## Verification

Run `npx tsx --test tests/adminActivity.test.ts tests/requiredAuditLogging.test.ts tests/adminStaffPermissions.test.ts` plus the relevant auth/payment regression suites, then `npx tsc --noEmit` and the production build. The focused tests exercise failure-before-mutation, missing outcome preservation, actor isolation, redaction, date boundaries, permission enforcement, pagination bounds and endpoint coverage.
