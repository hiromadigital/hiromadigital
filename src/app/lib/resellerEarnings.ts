import { Prisma } from '@prisma/client'

export function availableWalletBalance(balance: number, reserved: number): number {
  return Math.max(0,Math.round(Number(balance)*100)-Math.round(Number(reserved)*100))/100
}

// Count actual wallet credits, with pre-ledger history recognized through its
// immutable migration marker. Pending/unfunded and overflow records are excluded.
// No date filter: withdrawals and reservations cannot reduce lifetime earnings.
export function lifetimeResellerEarningsQuery(userId: string) {
  return Prisma.sql`
    SELECT
      COALESCE(SUM(CASE WHEN e.entry_type='legacy_commission_component' THEN c.amount ELSE e.total_earned_delta END)
        FILTER(WHERE c.type='sponsor_point'),0) product_binary,
      COALESCE(SUM(CASE WHEN e.entry_type='legacy_commission_component' THEN c.amount ELSE e.total_earned_delta END)
        FILTER(WHERE c.type='multilevel'),0) unilevel
    FROM commissions c JOIN wallet_ledger_entries e ON e.commission_id=c.id AND e.user_id=c.user_id
    WHERE c.user_id=${userId} AND NOT c.is_pair_overflow
      AND c.type IN ('sponsor_point','multilevel')
      AND (e.entry_type='legacy_commission_component' OR (e.entry_type='commission_credit' AND e.total_earned_delta>0))
  `
}
