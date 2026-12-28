import {Prisma} from '@prisma/client'

export type RewardNotice={mobile:string|null;affiliate:number;sponsor_override:number}

export function rewardMessage(row:RewardNotice){
  return `Congratulations! You earned PHP ${row.affiliate+row.sponsor_override} in Hiroma Digital Rewards. Open My Wallet to see the details. Thank you for sharing Hiroma with everyone!`
}

// Claim before contacting the provider. Never retry an ambiguous network response.
export function claimRewardSms(ticket:string,starter=false){
  return Prisma.sql`
    WITH reward AS (
      SELECT s.ticket,u.mobile,r.affiliate,${starter?Prisma.sql`(
        SELECT sum(o.sponsor_override) FROM starter_requests p JOIN v3_retail_receipts o ON
         left(o.payment_ref,length(p.receipt)+1)=p.receipt||'-' AND o.member_id=p.buyer AND o.outlet_id=p.outlet
         WHERE s.payment_ref=p.receipt||'-1' AND p.state='completed' AND o.sponsor_id=r.sponsor_id
       )`:Prisma.sql`r.sponsor_override`} AS sponsor_override
      FROM v3_sale_submissions s
      JOIN v3_retail_receipts r ON r.payment_ref=s.payment_ref AND r.member_id=s.buyer_id AND r.outlet_id=s.outlet_id
      JOIN users u ON u.id=r.sponsor_id
      WHERE s.ticket=${ticket}::uuid AND s.approved AND r.affiliate+r.sponsor_override>0
        AND u.role='reseller' AND u.status='active' AND NOT u.login_disabled
    ), claimed AS (
      INSERT INTO v3_reward_sms(ticket) SELECT ticket FROM reward
      ON CONFLICT(ticket) DO NOTHING RETURNING ticket
    )
    SELECT mobile,affiliate::int,sponsor_override::int FROM reward JOIN claimed USING(ticket)`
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
