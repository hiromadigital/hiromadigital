# Separate Admin Access

Admin Owner creates governance identities in `/dashboard/admin/admin-access`. Employee identities remain in Staff Access. New governance accounts are real `users.role = admin` accounts with `admin_access_managed = true`, linked to their owner through `admin_access_accounts`. No StaffProfile record is created.

## Current scope

- Create individual Viewer, Maker and Approver identities; list them separately from the owner and employee accounts.
- Owner-only role/status management, with audit evidence saved in the same transaction. Changes invalidate existing sessions.
- Delegated module access remains read-only. Makers can submit Product and System Settings proposals through Change Approvals; Approvers can independently approve or reject them. Viewers can read the queue and history. See [Admin change approvals](admin-change-approvals.md).
- Dedicated Account Security page changes only the authenticated actor's password, verifies the old password, saves required audit evidence and invalidates sessions.
- Fresh role/status/owner state is read on every authenticated request. Managed accounts with missing/inactive profiles fail closed. They cannot manage Admin Access, employee access, owner settings, maintenance or unmapped endpoints.
- Request headers carrying the path and method are set from the actual request by the proxy, replacing caller-provided values. They authorize only explicitly mapped read endpoints, own-account security and the dedicated approval API (whose handler checks the fresh actor role). Passkey registration and other owner-scoped authentication mutations are denied to delegates, avoiding enrollment on the owner's account.
- Existing owner data remains scoped to the owner while actor IDs remain individual in the audit trail.

## Rollout

1. Validate the migration and account flows on a disposable/staging database.
2. Apply `20261202120000_add_separate_admin_access` before deploying this application version. It adds the managed-account classification column and separate profile table, and preserves existing admins as owners (`admin_access_managed = false`).
3. Deploy, then sign in as the owner and create one Viewer account. Verify login, allowed reads, denied writes, own password changes, role/status invalidation and audit attribution.
4. Keep each person's credentials separate. No additional admin identities are created automatically.

Migration `20261202120000_add_separate_admin_access` was applied to the connected Supabase database on 2026-12-02 after verifying matching owner/runtime database fingerprints. Its checksum and Prisma migration-history entry were verified. Existing user counts were unchanged (12 users, 1 active interactive admin), and no new accounts were created. Runtime SELECT/INSERT/UPDATE on the new table was verified; DELETE is denied. The application code has not been pushed or deployed by this migration operation.

## Approval workflow

Products and System Settings now use immutable proposals, before/after review, independent approval, stale-data checks, and atomic application with audit evidence. Owner direct-action behavior remains available and audited; mandatory dual control for all Owner actions is outside this release. Payouts and account access changes are not included. See [Admin change approvals](admin-change-approvals.md) for setup and use.
