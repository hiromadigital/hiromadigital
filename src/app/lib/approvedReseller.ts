import prisma from './prisma'

export async function isApprovedReseller(id:string){
  const [row]=await prisma.$queryRaw<{approved:boolean}[]>`
    SELECT EXISTS(SELECT FROM v3_memberships m JOIN users u ON u.id=m.user_id
      WHERE m.user_id=${id} AND m.approved_tier='reseller' AND m.approved_at<=now()
      AND u.role='reseller' AND u.status='active' AND NOT u.login_disabled) approved`
  return row?.approved===true
}

// A preferred pickup location only. Never change sponsorship or assign a profile.
export async function pickupDefault(id:string,assigned?:string|null){
  if(assigned||!id.startsWith('v3_'))return assigned||''
  const [row]=await prisma.$queryRaw<{outlet_id:string}[]>`
    SELECT r.outlet_id FROM v3_retail_receipts r
    JOIN users u ON u.id=r.outlet_id AND u.role='city' AND u.status='active'
    JOIN distributor_profiles d ON d.user_id=u.id AND d.is_active AND d.dist_level IN ('city','branch')
    WHERE r.member_id=${id} ORDER BY r.settled_at DESC,r.payment_ref LIMIT 1`
  return row?.outlet_id||''
}
