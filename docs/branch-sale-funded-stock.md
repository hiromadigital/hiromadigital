# Branch stock custody and sale-funded reserves

Migration `20261212010000_branch_sale_funded_stock` removes the requirement to
pre-fund Product Binary when a company-owned Branch receives an internal stock
transfer. Existing physical receiving validation, inventory accounting, delivery
discrepancy handling and audit records remain in force. Receiving stock creates
no revenue, reserve lot, member qualification, wallet credit or commission.

For a qualified paid-delivered reseller commerce order sold by a Branch, the
weekly pool allocator first consumes legacy funded stock. Any remaining eligible
units are funded at PHP 5 per bottle from that sale's exact company margin.
The separate existing Unilevel policy is preserved: the remaining sale margin
must also cover PHP 1 for each qualification-snapshotted Unilevel level per new
unit. At five levels this requires PHP 10 of total margin per newly funded bottle:
PHP 5 Product Binary and PHP 5 Unilevel. This is a reserve allocation from realized
margin, not a reduction in inventory cost and not a customer price increase.

`branch_product_sale_funding` records the order event, newly funded units, level
policy and company margin. Database-authored item and payment snapshots validate
the source. Deferred checks require the reserve lot and fully funded pool order
to commit together. Unique order/event keys, shared funding locks and read-only
runtime access prevent duplicate funding or independent manual top-ups. Issued
registration PIN allocations, package prices and financial history are untouched.

City franchise resale continues to use genuine upstream funded stock and cannot
create company reserve from its own margin. Existing funded Branch inventory
remains valid; the same units cannot be funded again on resale. Unpaid, unfulfilled,
registration/PIN funding and non-member orders do not use this new funding source.
Low-margin orders remain paid physical sales but their bonus settlement waits or
fails safely; no unfunded credit is issued. Existing durable settlement retries
remain available.

Refund scope: the existing policy makes member/reseller sales final, including
the paid-delivered source seals. This release retains those restrictions; it does
not introduce a member-sale refund or commission clawback workflow. Non-member
POS return/restoration accounting remains unchanged and does not create the new
Branch reserve source. A refundable member-sale policy would need a separate
audited reversal design before enabling it.

Release under maintenance with the matching application and a verified backup.
The migration preserves existing inventory, paid snapshots, reserve lots and
commissions; it creates no reserve from historic internal transfer values.
Pending Branch deliveries can be retried after deployment. Verify physical
receiving and the first paid qualifying sale separately. Do not change accepted
quantities, product prices, costs or eligibility to bypass a funding failure.
