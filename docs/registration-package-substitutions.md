# Equivalent registration package substitutions

An unused registration PIN may redeem the current contents of its package when
the new bundle has the same total units, retail SRP, normal reseller value and
outlet acquisition cost as its original issued bundle. City and Branch acquisition
prices are checked separately. This does not reprice the PIN, registration payment,
Direct Referral, Binary allocation or points. Package names and issued financial
records remain unchanged.

The verifier and registration share one resolver. Registration records the actual
bundle in `registration_pin_fulfillments` in the same transaction as account
creation, PIN redemption, stock deduction and financial settlement. The database
locks the PIN and catalog, validates equivalence against current product rows,
and rejects stale catalog data. Original issuance snapshots remain append-only.
The fulfillment evidence records the initiating actor and timestamp and cannot
be updated, deleted or committed without the completed registration. Inventory
audit events and Product Binary stock reserve accounting use the actual bundle.

Any PIN already associated with a POS intake keeps its original bundle; a prior
payment or product release must not be silently changed during encoding. Used,
cancelled, expired and in-transit PINs cannot create fulfillment evidence.

Changed quantity, cost or product value blocks automatic substitution with an
Admin pricing-review message. This release does not authorize a retroactive
financial adjustment or provide a non-equivalent repricing approval workflow.
Price edits without a change in product IDs/quantities keep the issued bundle's
original prices.

Release: apply `20261211150000_equivalent_registration_fulfillment` and deploy the
matching application in a controlled maintenance window. Do not delete or rewrite
existing PIN snapshots. The migration creates no fulfillment records and performs
no bulk changes to live PINs. Existing unused PINs resolve their equivalent bundle
when verified and record it only when registration commits.
