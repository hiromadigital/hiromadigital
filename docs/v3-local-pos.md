# Branch and City loyalty POS rehearsal

This is a separate local checkout. It does not post to the legacy POS register, shift totals, financial ledger or live database. Leave production disabled until City wallet settlement, payment verification and approved returns are available.

Use a disposable clone of the seeded hiroma_v3_stage database with scripts 01–14 applied. Use a local Next development server at http://127.0.0.1:3015 with the clone on 127.0.0.1 port 55439, V3_JOIN_ORIGIN set to that server, V3_EMAIL_TRANSPORT=mailpit and a test JWT secret. Never point it at a shared database.

Run `node --env-file=<local-env-file> scripts/v3-pos-local-check.cjs` from the repository. The fixture needs one registered member at zero stamps, five available Sogod Apollo bottles, Sogod Hades and Tacloban Athena and Circe. It temporarily signs in the two disabled demo outlet owners and disables them again on completion. The test consumes demo stock. Use a fresh clone for another run. Run test-pos-return.sql on the same clone to check a reversal in a rolled-back transaction.

In the demo owner dashboard open Point of Sale → Loyalty checkout. Verify an exact username or a Digital ID. Confirm the displayed identity before recording a simulated cash handover. One scent per receipt. Separate any bottles after the fifth into a new receipt. Never use this sandbox as evidence of a real payment or earned balance.
