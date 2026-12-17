import {Prisma} from '@prisma/client'

export type RewardNotice={mobile:string|null;affiliate:number;sponsor_override:number;available:boolean}

export function rewardMessage(row:RewardNotice){
  const kind=row.affiliate&&row.sponsor_override?'referral rewards':row.affiliate?'affiliate rewards':'sponsorship override'
  const status=row.available?'Credited to your balance':'Your reward is pending'
  return `Congratulations! You earned PHP ${row.affiliate+row.sponsor_override} in Hiroma Digital ${kind}. ${status}. Open My Wallet for details.`
}

// Claim before contacting the provider. Never retry an ambiguous network response.
export function claimRewardSms(ticket:string){
  return Prisma.sql`
    WITH reward AS (
      SELECT s.ticket,u.mobile,r.affiliate,r.sponsor_override,
        coalesce(b.verified_bottles>=5,false) available
      FROM v3_sale_submissions s
      JOIN v3_retail_receipts r ON r.payment_ref=s.payment_ref AND r.member_id=s.buyer_id AND r.outlet_id=s.outlet_id
      JOIN users u ON u.id=r.sponsor_id
      LEFT JOIN v3_member_balances b ON b.user_id=u.id
      WHERE s.ticket=${ticket}::uuid AND s.approved AND r.affiliate+r.sponsor_override>0
        AND u.role='reseller' AND u.status='active' AND NOT u.login_disabled
    ), claimed AS (
      INSERT INTO v3_reward_sms(ticket) SELECT ticket FROM reward
      ON CONFLICT(ticket) DO NOTHING RETURNING ticket
    )
    SELECT mobile,affiliate::int,sponsor_override::int,available FROM reward JOIN claimed USING(ticket)`
}

export async function deliverReward(row:RewardNotice,enabled:boolean,send:(mobile:string,text:string)=>Promise<{success:boolean}>){
  if(!enabled)return 'disabled'
  const mobile=row.mobile?.replace(/[\s()-]/g,'')
  if(!mobile||!/^(?:0|\+?63)9\d{9}$/.test(mobile))return 'invalid_mobile'
  try{
    const result=await send(mobile,rewardMessage(row))
    return result.success?'accepted':'unconfirmed'
  }catch{return 'unconfirmed'}
}
