# Branch and City loyalty POS rehearsal

This is a separate local checkout. It does not post to the legacy POS register, shift totals, financial ledger or live database. Leave production disabled until City wallet settlement, payment verification and approved returns are available.

Use a disposable clone of the seeded hiroma_v3_stage database with scripts 01–16 applied. Use a local Next development server at http://127.0.0.1:3015 with the clone on 127.0.0.1 port 55439, V3_JOIN_ORIGIN set to that server, V3_EMAIL_TRANSPORT=mailpit and a test JWT secret. Never point it at a shared database.

Run `node --env-file=<local-env-file> scripts/v3-pos-local-check.cjs` from the repository. The fixture needs one registered member at zero stamps, five available Sogod Apollo bottles, Sogod Hades and Tacloban Athena and Circe. It temporarily signs in the two disabled demo outlet owners and disables them again on completion. The test consumes demo stock. Use a fresh clone for another run. Run test-pos-return.sql on the same clone to check a reversal in a rolled-back transaction.

In the demo owner dashboard open Point of Sale → Loyalty checkout. Verify an exact username or a Digital ID. Confirm the displayed identity before recording a simulated cash handover. One scent per receipt. Separate any bottles after the fifth into a new receipt. Never use this sandbox as evidence of a real payment or earned balance.

## Local City load
Run test-city-wallet.sql on a fresh stage after 16 and before seeding load. It rolls back. The HTTP check seeds a simulated ₱5,000 approval. Use demo owners only. Earlier POS receipts are excluded.

City → Point of Sale → City load wallet accepts a unique test payment reference. Admin → Finance → City load wallet reviews it. Only approval credits load. The report covers City POS transactions since migration, net of reversals. No online orders, transfers, real payment verification, company GL posting or withdrawals.

City keeps ₱199 before the ₱179 acquisition cost. At ₱249 the ₱50 debit funds affiliate rewards. At ₱219 the ₱20 debit funds ₱10 override, ₱10 pool and ₱0 retained. Migration 16 requires PostgreSQL 17 or newer. Old ₱5 contributions and refunds keep the original rate. No second-level override applies. Branch never draws on City load. All figures are simulated pesos under the fixed local V3 price schedule.
