import {stockOwner} from '@/app/lib/headquarters'
import {resellerMinimum} from '@/app/lib/resellerMinimum'
import {StarterUnavailable,starterPricing} from '@/app/lib/starterPricing'
import {memberActivation,cityHold} from '@/app/lib/memberActivation'
import { NextRequest, NextResponse } from 'next/server'
import { getCurrentUser } from '@/app/lib/auth'
import prisma from '@/app/lib/prisma'

// ── GET products from a specific city distributor's inventory ──
export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser()
    if (!user || user.role !== 'reseller') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const sellerId = req.nextUrl.searchParams.get('seller_id') || req.nextUrl.searchParams.get('city_dist_id')
    if (!sellerId) {
      return NextResponse.json({ error: 'seller_id is required.' }, { status: 400 })
    }

    // Validate city distributor
    const seller = await prisma.user.findFirst({
      where:  { id: sellerId, role: { in: ['city', 'admin'] }, status: 'active' },
      select: { id: true, full_name: true, role: true },
    })

    if (!seller) {
      return NextResponse.json({ error: 'The selected Hiroma fulfillment location is unavailable.' }, { status: 404 })
    }

    const activation=await memberActivation(prisma,user.id)
    const pending=activation && !activation.activated_at
    if(pending && seller.role!=='admin' && !(await prisma.distributorProfile.findFirst({where:{user_id:sellerId,dist_level:'branch',is_active:true}})))
      return NextResponse.json({error:cityHold,products:[]},{status:409})
    // Get products in stock
    const inventory = await prisma.inventory.findMany({
      where: {
        owner_id: await stockOwner(prisma,sellerId),
        quantity: { gt: 0 },
        product:  { is_active: true,...(pending?{...await starterPricing(prisma),binary_eligible:true,pu_value:1}:{}) },
      },
      select: {
        quantity: true,reserved_quantity:true,
        product: {
          select: {
            id:             true,
            name:           true,
            type:           true,
            reseller_price: true, price:true,
            description:    true,
          },
        },
      },
      orderBy: { product: { name: 'asc' } },
    })

    const products = inventory.map((i) => ({
      id:                 i.product.id,
      name:               i.product.name,
      type:               i.product.type,
      description:        i.product.description,
      price:              pending ? Number(i.product.price) : Number(i.product.reseller_price),
      available_quantity: Math.max(0,i.quantity-i.reserved_quantity),
    }))

    return NextResponse.json({ products, seller, minimum:pending?1:await resellerMinimum(prisma) })
  } catch (error) {
    if(error instanceof StarterUnavailable) return Response.json({error:error.message},{status:409})
    console.error('[RESELLER PRODUCTS GET ERROR]', error)
    return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 })
  }
}
