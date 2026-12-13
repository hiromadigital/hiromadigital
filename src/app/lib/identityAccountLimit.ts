import type { Prisma } from '@prisma/client'

type IdentityTx = Prisma.TransactionClient

export class IdentityAccountLimitError extends Error {
  constructor() {
    super('This ID already belongs to a reseller. Please use account recovery.')
    this.name = 'IdentityAccountLimitError'
  }
}

export async function claimIdentityAccountSlot(tx: IdentityTx, identityHash: string) {
  const changed = await tx.$executeRaw`
    INSERT INTO "identity_account_limits" ("identity_hash", "count", "max_allowed", "updated_at")
    VALUES (${identityHash}, 1, 1, CURRENT_TIMESTAMP)
    ON CONFLICT ("identity_hash") DO UPDATE
    SET "count" = "identity_account_limits"."count" + 1,
        "updated_at" = CURRENT_TIMESTAMP
    WHERE "identity_account_limits"."count" < "identity_account_limits"."max_allowed" AND "identity_account_limits"."count" = 0
  `
  if (changed !== 1) throw new IdentityAccountLimitError()
}
