import {headquarters} from '@/app/lib/headquarters'
import {memberActivation} from '@/app/lib/memberActivation'
import { guideEligible } from '@/app/lib/resellerGuide'
import {joinOrigin,memberOrigin,previewOrigin,settlementOrigin} from '@/app/lib/v3Stage'
import {proposedPrices} from '@/app/lib/v3Membership'
import { NextResponse } from 'next/server'
import { getCurrentUser } from '@/app/lib/auth'
import prisma from '@/app/lib/prisma'
import { getProfilePhotoDisplayUrl } from '@/app/lib/profilePhoto'
import { getPasswordReviewReason, isPasswordReviewDue } from '@/app/lib/passwordReviewPolicy'

export async function GET() {
  try {
    // ── Get current user from cookie ──
    const currentUser = await getCurrentUser()

    if (!currentUser) {
      return NextResponse.json(
        { error: 'Not authenticated.' },
        { status: 401 }
      )
    }

    // ── Fetch fresh user data from database ──
    const user = await prisma.user.findUnique({
      where: { id: currentUser.id },
      select: {
        id: true,
        member_id: true,
        username: true,
        full_name: true,
        email: true,
        mobile: true,
        profile_photo: true,
        role: true,
        status: true,
        address: true,
        street_address: true,
        region_name: true,
        province_name: true,
        city_muni_name: true,
        barangay_name: true,
        zip_code: true,
        created_at: true,
        // Include reseller profile if role is reseller
        password_change_required: true,
        password_is_temporary: true,
        password_retention_stage: true,
        password_prompt_due_at: true,
        reseller_profile: {
          select: {
            id: true,
            total_points: true,
            daily_referral_count: true,
            daily_pairs_count: true,
            points_reset_at: true,
            package: {
              select: {
                id: true,
                name: true,
                price: true,
                direct_referral_bonus: true,
                pairing_bonus_value: true,
                point_php_value: true,
              },
            },
          },
        },
        // Include distributor profile if role is distributor
        distributor_profile: {
          select: {
            id: true,
            dist_level: true,
            coverage_area: true,
            is_active: true,
            fulfillment_outlet_name: true,
            fulfillment_outlet_address: true,
            fulfillment_outlet_region_name: true,
            fulfillment_outlet_province_name: true,
            fulfillment_outlet_city_muni_name: true,
            fulfillment_outlet_barangay_name: true,
            fulfillment_outlet_zip_code: true,
          },
        },
        // Include wallet balance
        wallet: {
          select: {
            balance: true,
            total_earned: true,
            total_withdrawn: true,
          },
        },
      },
    })

    if (!user) {
      return NextResponse.json(
        { error: 'User not found.' },
        { status: 404 }
      )
    }

    // ── Check if account is still active ──
    if (user.status !== 'active') {
      return NextResponse.json(
        { error: 'Account suspended.' },
        { status: 403 }
      )
    }

    const distributor = user.distributor_profile
    const physicalAddress = [
      distributor?.fulfillment_outlet_address,
      distributor?.fulfillment_outlet_barangay_name,
      distributor?.fulfillment_outlet_city_muni_name,
      distributor?.fulfillment_outlet_province_name,
      distributor?.fulfillment_outlet_region_name,
      distributor?.fulfillment_outlet_zip_code,
    ].filter((part, index, values): part is string => Boolean(part?.trim()) && values.indexOf(part) === index).join(', ')
    const registeredAddress = [
      user.street_address,
      user.barangay_name,
      user.city_muni_name,
      user.province_name,
      user.region_name,
      user.zip_code,
    ].filter((part, index, values): part is string => Boolean(part?.trim()) && values.indexOf(part) === index).join(', ')
    const hasPhysicalOutlet = Boolean(distributor?.fulfillment_outlet_address?.trim())
    const posReceiptIdentity = {
      name: distributor?.fulfillment_outlet_name?.trim() || user.full_name,
      address: (hasPhysicalOutlet ? physicalAddress : registeredAddress) || user.address || distributor?.coverage_area || '',
      address_source: hasPhysicalOutlet ? 'physical_outlet' : 'registered_address',
      distributor_level: distributor?.dist_level || null,
    }

    const passwordReviewDue = user.role === 'reseller' && isPasswordReviewDue(
      user.password_change_required,
      user.password_prompt_due_at,
    )
    if(user.id.startsWith('v3_')){
      const origin=memberOrigin()
      if(!origin) return NextResponse.json({error:'Membership unavailable.'},{status:403})
      const [member]=await prisma.$queryRaw<{minimum:number;approved_tier:string|null;verified_bottles:number;directs:number;email_verified:boolean;sponsor:string|null}[]>`
        SELECT (SELECT minimum FROM v3_reseller_settings) minimum,CASE WHEN approved_at<=now() THEN approved_tier END approved_tier,verified_bottles,EXISTS(SELECT 1 FROM v3_referrals r JOIN users u ON u.id=r.user_id WHERE r.user_id=${user.id} AND r.verified_email=lower(trim(u.email))) AS email_verified,(SELECT u.username FROM v3_referrals r JOIN users u ON u.id=r.sponsor_id WHERE r.user_id=${user.id}) AS sponsor,(SELECT count(*)::int FROM v3_referrals WHERE sponsor_id=${user.id}) AS directs
        FROM v3_memberships WHERE user_id=${user.id}`
      if(!member)return NextResponse.json({error:'Membership unavailable.'},{status:403})
      return NextResponse.json({user:{id:user.id,username:user.username,full_name:user.full_name,
        member_id:user.member_id,created_at:user.created_at,status:user.status,address:user.address,mobile:user.mobile,
        sponsor_username:member.sponsor,role:user.role,guide_enabled:false,activation:{goal:5,bottles:Math.min(5,member.verified_bottles),activated_at:null,
          v3:{emailVerified:member.email_verified,preview:Boolean(previewOrigin())&&!settlementOrigin(),link:origin+'/join/'+user.username,directs:member.directs,retail:proposedPrices.retail,loyalty:proposedPrices.loyalty,
            minimum:member.minimum,tier:member.approved_tier,reseller:proposedPrices.reseller}}}},
        {headers:{'Cache-Control':'private, no-store'}})
    }
    const activation = user.role === 'reseller' ? await memberActivation(prisma, user.id) : null
    const registration=joinOrigin()
    const referralLink=registration&&user.role==='reseller'&&user.status==='active'&&user.reseller_profile
      &&!currentUser.is_staff&&!currentUser.is_admin_delegate&&(!activation||activation.activated_at)
      &&/^[a-z0-9_.-]{2,60}$/.test(user.username)
      ? registration+'/join/'+user.username : null
    const response = NextResponse.json({
      user: {
        ...user,
        referral_link:referralLink,
        v3_settlement: Boolean(settlementOrigin()),
        v3_preview: Boolean(previewOrigin()),
        activation,
        hq_site: user.role==='city'&&!currentUser.is_staff&&distributor?.dist_level==='branch'&&(await headquarters(prisma))?.id===user.id,
        guide_enabled: user.role === 'reseller' && !currentUser.is_staff && guideEligible(user.reseller_profile, activation),
        pos_receipt_identity: posReceiptIdentity,
        password_change_required: passwordReviewDue,
        password_review_reason: getPasswordReviewReason(user.password_is_temporary, user.password_retention_stage),
        profile_photo: await getProfilePhotoDisplayUrl(user.profile_photo),
        ...((currentUser.is_staff || currentUser.is_admin_delegate) && {
          full_name: currentUser.actor_name || currentUser.full_name,
          username: currentUser.actor_username || currentUser.username,
        }),
        is_staff: Boolean(currentUser.is_staff),
        is_admin_delegate: Boolean(currentUser.is_admin_delegate),
        admin_access_role: currentUser.admin_access_role || (currentUser.role === 'admin' && !currentUser.is_staff ? 'owner' : null),
        permissions: currentUser.permissions || [],
        staff_type: currentUser.staff_type || null,
        owner_id: currentUser.owner_id || user.id,
      },
    })
    response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate')
    return response

  } catch (error) {
    console.error('[ME ERROR]', error)
    return NextResponse.json(
      { error: 'Something went wrong. Please try again.' },
      { status: 500 }
    )
  }
}
