# Sponsor genealogy

Reseller Affiliates now offers Team Members (the existing placement list) and Sponsor View. Admin Team Structure offers Placement View and Sponsor View; the existing admin member search selects the starting member in either view.

Sponsor View follows `binary_tree_nodes.sponsor_id` (a user ID), never `parent_id` (a placement node ID). It shows a selected member and their direct reseller referrals, 12 per page, with member ID, username, status, joined date, package/rank, sponsor and placement parent. Open a referral to inspect the next level; use the breadcrumb buttons to go back. Search applies only to the selected member's direct referrals. This is an explorer, not an entire-network export or a full-team total.

GET endpoints:
- `/api/reseller/genealogy/sponsors`
- `/api/admin/network/sponsors`

Both accept `root_user_id`, `page`, and `search`. Reseller scope always originates from the authenticated user, regardless of the requested root. An upward sponsor-chain check must prove membership before any details are returned. Placement-only spillover does not grant access. Traversal rejects cycles and stops after 100 sponsor links; deeper or unverifiable membership returns the same 404 as an unavailable member. Admin access retains the existing network permission model; delegated admins and employees require `resellers:view`.

Queries are parameterized and run inside a read-only repeatable-read transaction with a five-second statement timeout. No schema migration, placement change, sponsorship edit or commission recalculation is involved. Mobile/contact details and financial balances are not returned by these endpoints.

Validation: 11 focused checks passed, including actual PostgreSQL queries using temporary tables in an isolated local database. Covered sponsorship versus placement, out-of-team access, descendant access, cycle and depth bounds, pagination, search injection and allowed roles. Three additional real Prisma service checks verified the read-only transaction and unavailable/out-of-scope responses. Production build passed. No production records were changed; browser interaction has not yet been tested for this feature.
