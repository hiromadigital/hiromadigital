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

// A recorded owner-requested fresh start changes the display period only.
// Regular deactivations, reservations and withdrawals do not reset earnings.
export function walletDisplayQuery(userId:string,cutoff?:Date){
  return Prisma.sql`
    WITH reset AS (
      SELECT max(created_at) AS at_time FROM wallet_ledger_entries
      WHERE user_id=${userId} AND entry_type='deactivation_forfeit'
        AND metadata->>'source'='owner_requested_maintenance'
        AND metadata ? 'binary_points_reset'
    )
    SELECT w.balance::float8,w.reserved_balance::float8,w.total_earned::float8,w.total_withdrawn::float8,
      reset.at_time AS reset_at,
      CASE WHEN reset.at_time IS NOT NULL THEN
        (SELECT coalesce(sum(e.total_earned_delta),0) FROM wallet_ledger_entries e
         WHERE e.user_id=w.user_id AND e.created_at>reset.at_time)::float8
      END AS earned_since_reset,
      ${cutoff?Prisma.sql`(w.balance-w.reserved_balance-
        (SELECT coalesce(sum(e.balance_delta-e.reserved_delta),0) FROM wallet_ledger_entries e
          WHERE e.user_id=w.user_id AND e.created_at>=${cutoff}))::float8`:Prisma.sql`NULL::float8`} AS closing_available
    FROM wallets w CROSS JOIN reset WHERE w.user_id=${userId}
  `
}
export type WalletDisplay={
  balance:number;reserved_balance:number;total_earned:number;total_withdrawn:number
  reset_at:Date|null;earned_since_reset:number|null;closing_available:number|null
}
