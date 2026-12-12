# Reseller recovery routing

Password-reset emails target the member application at
`https://portal.hiromadigital.com/reset-password`. When the shared application
origin is the Hiroma marketing domain or another known role/app alias, the
reseller URL resolver maps it to the member portal. Production Vercel fallback
origins map to the same canonical portal. It never selects a production reset
origin from an untrusted request host. Existing origin validation is preserved.

The reset page is public because the single-use token, not a pre-existing login,
authorizes password recovery. Its response disables caching, indexing and
referrer forwarding. Expired, invalid and already-used tokens remain rejected
by the API. The existing password-change/session revocation and passkey cleanup
are preserved.

The token expires after 30 minutes. The optional Resend template's existing
`EXPIRY_HOURS` variable is derived from this TTL and receives `0.5`, rather than
the incorrect `30`. The fallback HTML continues to say 30 minutes. A future
template wording change can display minutes, but must not extend the token TTL.
Admin reset requests lock the account before replacing unused reset tokens.

Previously emailed links are not rewritten, and expired tokens are not revived.
After deployment, request a fresh reset email through the existing Admin flow;
the latest link is the valid one. No new database migration or changes to live
user passwords are necessary for this routing fix.

Reseller welcome SMS is a separate optional action after registration and must
deploy with the current PR's original-password template and verified send route.
Provider acceptance is not handset delivery. Application tests use fake accounts
and mocked/disabled providers, not real customer emails or SMS messages.
