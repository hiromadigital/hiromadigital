import {cityLoadCosts} from '@/app/lib/cityLoad'
import { NextRequest, NextResponse } from 'next/server'
import { getCurrentUser } from '@/app/lib/auth'
import prisma from '@/app/lib/prisma'
import { resolveCityReportPeriod } from '@/app/lib/city-report-period'
import { canViewCityDashboardFinancials, toCityDashboardDto } from '@/app/lib/cityDashboardAccess'

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser()
    if (!user || user.role !== 'city') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    const profile = await prisma.distributorProfile.findUnique({
      where: { user_id: user.id },
      select: { dist_level: true, is_active: true },
    })
    const isBranch = profile?.dist_level === 'branch'
    const canViewFinancials = canViewCityDashboardFinancials(user)
    const actorId = user.actor_id || user.id
    const canUseOrders = !user.is_staff || user.permissions?.includes('orders') === true
    const canUseInventory = !user.is_staff || user.permissions?.includes('inventory') === true
    const canUsePos = !user.is_staff || user.permissions?.includes('pos') === true
    const canApprovePos = !user.is_staff || user.permissions?.includes('pos_approve') === true
    const canMonitorPos = !user.is_staff || canApprovePos
    const canSubmitDeposits = isBranch && (!user.is_staff || user.permissions?.includes('deposit_submit') === true)
    const canConfirmDeposits = isBranch && (!user.is_staff || user.permissions?.includes('deposit_confirm') === true)
    const selectedPeriod = resolveCityReportPeriod(req.nextUrl.searchParams, 'all_time')
    const dateFilter = selectedPeriod.start && selectedPeriod.end
      ? { gte: selectedPeriod.start, lt: selectedPeriod.end }
      : undefined
    const inventoryCost = (product: { cost_price: unknown; city_price: unknown; branch_price: unknown }) =>
      isBranch ? Number(product.branch_price) || Number(product.cost_price) : Number(product.city_price) || Number(product.cost_price)

    // Business-day boundaries are always Philippine time, even when Vercel runs in UTC.
    const now = new Date()
    const manilaNow = new Date(now.getTime() + 8 * 60 * 60 * 1000)
    const manilaYear = manilaNow.getUTCFullYear()
    const manilaMonth = manilaNow.getUTCMonth()
    const manilaDay = manilaNow.getUTCDate()
    const toUtcFromManilaMidnight = (year: number, month: number, day: number) =>
      new Date(Date.UTC(year, month, day) - 8 * 60 * 60 * 1000)
    const today = toUtcFromManilaMidnight(manilaYear, manilaMonth, manilaDay)
    const tomorrow = toUtcFromManilaMidnight(manilaYear, manilaMonth, manilaDay + 1)
    const yesterday = toUtcFromManilaMidnight(manilaYear, manilaMonth, manilaDay - 1)
    const monthStart = toUtcFromManilaMidnight(manilaYear, manilaMonth, 1)

    const [
      totalResellers,
      activeResellers,
      newResellersToday,
      newResellersYesterday,
      newResellersThisMonth,
      unusedPins,
      usedPins,
      cancelledPins,
      expiredPins,
      totalPinsRequested,
      totalOrders,
      pendingOrders,
      inventory,
      recentResellers,
      acquisitionMovements,
    ] = await Promise.all([
      prisma.user.count({ where: { role: 'reseller', created_by: user.id } }),
      prisma.user.count({ where: { role: 'reseller', created_by: user.id, status: 'active' } }),
      prisma.user.count({ where: { role: 'reseller', created_by: user.id, created_at: { gte: today, lt: tomorrow } } }),
      prisma.user.count({ where: { role: 'reseller', created_by: user.id, created_at: { gte: yesterday, lt: today } } }),
      prisma.user.count({ where: { role: 'reseller', created_by: user.id, created_at: { gte: monthStart } } }),
      prisma.pin.count({ where: { city_dist_id: user.id, status: 'unused' } }),
      prisma.pin.count({ where: { city_dist_id: user.id, status: 'used'   } }),
      prisma.pin.count({ where: { city_dist_id: user.id, status: 'cancelled' } }),
      prisma.pin.count({ where: { city_dist_id: user.id, status: 'expired' } }),
      prisma.pin.count({ where: { city_dist_id: user.id } }),
      prisma.order.count({ where: { buyer_id: user.id } }),
      prisma.order.count({ where: { buyer_id: user.id, status: 'pending' } }),
      prisma.inventory.findMany({
        where:  { owner_id: user.id },
        select: {
          product_id: true,
          quantity: true,
          low_stock_threshold: true,
          product: { select: { name: true, cost_price: true, city_price: true, branch_price: true } },
        },
      }),
      prisma.user.findMany({
        where:   { role: 'reseller', created_by: user.id },
        orderBy: { created_at: 'desc' },
        take:    5,
        select:  {
          id: true, full_name: true, username: true, created_at: true,
          reseller_profile: { select: { package: { select: { name: true } } } },
        },
      }),
      prisma.inventoryMovement.findMany({
        where: {
          recipient_id: user.id,
          OR: [
            { order_id: { not: null } },
            { received_at: { not: null } },
          ],
        },
        select: {
          product_id: true,
          quantity: true,
          accepted_quantity: true,
          order_id: true,
          unit_price: true,
        },
      }),
    ])

    const lowStockItems = inventory.filter(i => i.quantity > 0 && i.quantity <= i.low_stock_threshold).length
    const outOfStockItems = inventory.filter(i => i.quantity === 0).length
    const totalStock    = inventory.reduce((s, i) => s + i.quantity, 0)
    const [
      pendingCustomerOrders,
      pendingInventoryTransfers,
      pendingPaymentApprovals,
      pendingTransactionApprovals,
      pendingShiftApprovals,
      pendingAdjustments,
      syncAttention,
      openShifts,
      depositConfirmations,
      depositCorrections,
      depositsAwaitingAreaReview,
      activeTerminals,
      approvedRefunds,
    ] = await Promise.all([
      canUseOrders ? prisma.order.count({ where: { seller_id: user.id, status: 'pending' } }) : 0,
      canUseInventory ? prisma.inventoryTransfer.count({ where: { recipient_id: user.id, status: 'in_transit' } }) : 0,
      canApprovePos ? prisma.posRegistrationIntake.count({ where: { owner_id: user.id, status: 'pending_payment_verification' } }) : 0,
      canApprovePos ? prisma.posTransaction.count({ where: { owner_id: user.id, status: 'synced_pending_review' } }) : 0,
      canApprovePos ? prisma.inventoryAuditSession.count({ where: { owner_id: user.id, scope: 'shift_closing', status: 'submitted' } }) : 0,
      canApprovePos ? prisma.posAdjustmentRequest.count({ where: { owner_id: user.id, status: 'pending' } }) : 0,
      canUsePos ? prisma.posTransaction.count({ where: { owner_id: user.id, ...(user.is_staff ? { cashier_id: actorId } : {}), status: { in: ['pending_sync', 'syncing', 'needs_correction'] } } }) : 0,
      canMonitorPos ? prisma.posShift.count({ where: { owner_id: user.id, status: { in: ['open', 'needs_review'] } } }) : 0,
      canConfirmDeposits ? prisma.branchCashDeposit.count({ where: { branch_id: user.id, status: 'submitted', submitted_by: { not: actorId } } }) : 0,
      canSubmitDeposits ? prisma.branchCashDeposit.count({ where: { branch_id: user.id, status: 'needs_explanation', submitted_by: actorId } }) : 0,
      canSubmitDeposits || canConfirmDeposits ? prisma.branchCashDeposit.count({ where: { branch_id: user.id, status: 'confirmed' } }) : 0,
      canMonitorPos ? prisma.posTerminal.findMany({ where: { owner_id: user.id, is_active: true }, select: { last_synced_at: true } }) : [],
      canViewFinancials ? prisma.posAdjustmentRequest.aggregate({
        where: {
          owner_id: user.id,
          status: 'approved',
          request_type: 'refund',
          ...(dateFilter ? { reviewed_at: dateFilter } : {}),
          transaction: { order: { status: 'delivered' } },
        },
        _sum: { amount_snapshot: true },
      }) : { _sum: { amount_snapshot: null } },
    ])
    const pendingPosApprovals = pendingPaymentApprovals + pendingTransactionApprovals + pendingShiftApprovals
    let lastPosSyncAt: Date | null = null
    for (const terminal of activeTerminals as Array<{ last_synced_at: Date | null }>) {
      if (terminal.last_synced_at && (!lastPosSyncAt || terminal.last_synced_at > lastPosSyncAt)) lastPosSyncAt = terminal.last_synced_at
    }
    const approvedRefundAmount = Number(approvedRefunds._sum.amount_snapshot || 0)
    const acquisitionByProduct = new Map<string, { units: number; cost: number }>()
    for (const movement of acquisitionMovements) {
      const receivedUnits = movement.order_id ? movement.quantity : (movement.accepted_quantity ?? 0)
      if (receivedUnits <= 0) continue
      const current = acquisitionByProduct.get(movement.product_id) || { units: 0, cost: 0 }
      current.units += receivedUnits
      current.cost += receivedUnits * Number(movement.unit_price)
      acquisitionByProduct.set(movement.product_id, current)
    }
    const historicalUnitCost = (productId: string, product: { cost_price: unknown; city_price: unknown; branch_price: unknown }) => {
      const snapshot = acquisitionByProduct.get(productId)
      return snapshot && snapshot.units > 0 ? snapshot.cost / snapshot.units : inventoryCost(product)
    }
    const totalInventoryCost = inventory.reduce((sum, item) => sum + item.quantity * historicalUnitCost(item.product_id, item.product), 0)

    // ── Today's walk-in order sales ──
    const todayWalkInItemsPromise = prisma.orderItem.findMany({
      where:  {
        order: {
          seller_id: user.id,
          status: 'delivered',
          OR: [
            { delivered_at: { gte: today, lt: tomorrow } },
            { delivered_at: null, created_at: { gte: today, lt: tomorrow } },
          ],
        },
      },
      select: {
        quantity: true,
        order_id:true, subtotal: true,
        unit_acquisition_cost: true,
        product: { select: { cost_price: true, city_price: true, branch_price: true } },
        order: { select: { is_non_member_sale: true, buyer: { select: { role: true } } } },
      },
    })
    const yesterdayWalkInItemsPromise = prisma.orderItem.findMany({
      where:  {
        order: {
          seller_id: user.id,
          status: 'delivered',
          OR: [
            { delivered_at: { gte: yesterday, lt: today } },
            { delivered_at: null, created_at: { gte: yesterday, lt: today } },
          ],
        },
      },
      select: { quantity: true, subtotal: true },
    })
    // ── Today's PINs used (reseller registrations today) ──
    const pinsUsedTodayPromise = prisma.pin.count({
      where: { city_dist_id: user.id, status: 'used', used_at: { gte: today, lt: tomorrow } },
    })
    const pinsUsedInPeriodPromise = prisma.pin.count({
      where: {
        city_dist_id: user.id,
        status: 'used',
        ...(dateFilter ? { used_at: dateFilter } : {}),
      },
    })

    // Keep registration profit separate from delivered product-sales revenue.
    // Combining the two would mix revenue with profit, but the Overview still
    // needs to surface both amounts for the current business day.
    const recentRegistrationProfitPromise = prisma.registrationFinancial.findMany({
      where: { city_dist_id: user.id, created_at: { gte: yesterday, lt: tomorrow } },
      select: { created_at: true, registration_profit: true },
    }).catch((error) => {
      console.warn('[CITY STATS] Daily registration profit unavailable.', error)
      return []
    })

    // ── All-time product order sales ──
    const deliveredOrdersPromise = prisma.order.findMany({
      where:  {
        seller_id: user.id,
        status: 'delivered',
        ...(dateFilter ? {
          OR: [
            { delivered_at: dateFilter },
            { delivered_at: null, created_at: dateFilter },
          ],
        } : {}),
      },
      select: {
        is_non_member_sale: true,
        buyer: { select: { role: true } },
        items: {
          select: {
            quantity: true, order_id:true, subtotal: true, unit_acquisition_cost: true,
            product: { select: { id: true, cost_price: true, city_price: true, branch_price: true, name: true } },
          },
        },
      },
    })
    const registrationSnapshotsPromise = prisma.registrationFinancial.findMany({
      where: { city_dist_id: user.id, ...(dateFilter ? { created_at: dateFilter } : {}) },
      select: {
        pin_id: true,
        package_id: true,
        customer_payment: true,
        product_acquisition_cost: true,
        reseller_value: true,
        pin_allocation: true,
        registration_profit: true,
        package_name_snapshot: true,
        package_units_snapshot: true,
      },
    }).catch((error) => {
      console.warn('[CITY STATS] Registration ledger unavailable; using legacy PIN calculations.', error)
      return []
    })

    const [
      todayWalkInItems,
      yesterdayWalkInItems,
      pinsUsedToday,
      pinsUsedInPeriod,
      recentRegistrationProfits,
      deliveredOrders,
      registrationSnapshots,
    ] = await Promise.all([
      todayWalkInItemsPromise,
      yesterdayWalkInItemsPromise,
      pinsUsedTodayPromise,
      pinsUsedInPeriodPromise,
      recentRegistrationProfitPromise,
      deliveredOrdersPromise,
      registrationSnapshotsPromise,
    ])

    const loadCosts = await cityLoadCosts(prisma,user.id,[
      ...todayWalkInItems.map(i=>i.order_id), ...deliveredOrders.flatMap(o=>o.items.map(i=>i.order_id))
    ])
    const loadCost = (item:{order_id:string;quantity:number}) => (loadCosts.get(item.order_id)??0)*item.quantity
    const orderLoadCost = deliveredOrders.reduce((sum,o)=>sum+o.items.reduce((s,i)=>s+loadCost(i),0),0)
    const salesRevenueToday     = todayWalkInItems.reduce((s, i) => s + Number(i.subtotal || 0), 0)
    const salesRevenueYesterday = yesterdayWalkInItems.reduce((s, i) => s + Number(i.subtotal || 0), 0)
    const unitsSoldToday        = todayWalkInItems.reduce((s, i) => s + i.quantity, 0)
    let resellerOrderProfitToday = 0
    let nonMemberProfitToday = 0
    for (const item of todayWalkInItems) {
      const unitCost = item.unit_acquisition_cost == null
        ? inventoryCost(item.product)
        : Number(item.unit_acquisition_cost)
      const profit = Number(item.subtotal || 0) - unitCost * item.quantity - loadCost(item)
      if (item.order.is_non_member_sale || item.order.buyer.role !== 'reseller') nonMemberProfitToday += profit
      else resellerOrderProfitToday += profit
    }
    let registrationProfitToday = 0
    let registrationProfitYesterday = 0
    for (const row of recentRegistrationProfits) {
      const profit = Number(row.registration_profit || 0)
      if (row.created_at >= today) registrationProfitToday += profit
      else registrationProfitYesterday += profit
    }
    const cityGrossProfitToday = resellerOrderProfitToday + nonMemberProfitToday + registrationProfitToday
    const orderRevenue   = deliveredOrders.reduce((s, o) => s + o.items.reduce((ss, i) => ss + Number(i.subtotal), 0), 0)
    const orderCost      = deliveredOrders.reduce(
      (s, o) => s + o.items.reduce(
        (ss, i) => ss + (i.unit_acquisition_cost == null
          ? inventoryCost(i.product)
          : Number(i.unit_acquisition_cost)) * i.quantity + loadCost(i),
        0
      ),
      0
    )
    const orderUnitsSold = deliveredOrders.reduce((s, o) => s + o.items.reduce((ss, i) => ss + i.quantity, 0), 0)
    const orderProfit = orderRevenue - orderCost
    const orderCostFallbackRows = deliveredOrders.reduce(
      (count, order) => count + order.items.filter((item) => item.unit_acquisition_cost == null).length,
      0
    )

    // Keep product orders separate from package registrations. A product order is
    // revenue for the City Distributor; a package registration also contains a
    // prepaid PIN allocation is excluded from City revenue, cost, and profit.
    const summarizeProductOrders = (orders: typeof deliveredOrders) => orders.reduce(
      (summary, order) => {
        for (const item of order.items) {
          const revenue = Number(item.subtotal || 0)
          const unitCost = item.unit_acquisition_cost == null
            ? inventoryCost(item.product)
            : Number(item.unit_acquisition_cost)
          summary.revenue += revenue
          summary.cost += unitCost * item.quantity + loadCost(item)
          summary.units += item.quantity
        }
        return summary
      },
      { revenue: 0, cost: 0, profit: 0, units: 0 }
    )
    const resellerProductOrders = summarizeProductOrders(
      deliveredOrders.filter(order => !order.is_non_member_sale && order.buyer.role === 'reseller')
    )
    const walkInProductOrders = summarizeProductOrders(
      deliveredOrders.filter(order => order.is_non_member_sale || order.buyer.role !== 'reseller')
    )
    resellerProductOrders.profit = resellerProductOrders.revenue - resellerProductOrders.cost
    walkInProductOrders.profit = walkInProductOrders.revenue - walkInProductOrders.cost
    // ── Product movement (top products sold) ──
    const productMovement: Record<string, { product_id: string; name: string; qty: number; revenue: number; cost: number }> = {}
    for (const order of deliveredOrders) {
      for (const item of order.items) {
        const productId = item.product.id
        if (!productMovement[productId]) productMovement[productId] = { product_id: productId, name: item.product.name, qty: 0, revenue: 0, cost: 0 }
        productMovement[productId].qty     += item.quantity
        productMovement[productId].revenue += Number(item.subtotal)
        productMovement[productId].cost += (item.unit_acquisition_cost == null
          ? inventoryCost(item.product)
          : Number(item.unit_acquisition_cost)) * item.quantity + loadCost(item)
      }
    }
    const topProducts = Object.values(productMovement).sort((a, b) => b.qty - a.qty).slice(0, 10)

    // ── Package (PIN) sales from reseller registrations ──
    const registrationRows = registrationSnapshots.map((row) => ({
      package_id: row.package_id,
      customer_payment: Number(row.customer_payment),
      product_acquisition_cost: Number(row.product_acquisition_cost),
      reseller_value: Number(row.reseller_value),
      pin_allocation: Number(row.pin_allocation),
      registration_profit: Number(row.registration_profit),
      package_name_snapshot: row.package_name_snapshot,
      package_units_snapshot: row.package_units_snapshot,
    }))
    const ledgerFormulaMismatches = registrationRows.filter((row) =>
      Math.abs(row.registration_profit - (row.reseller_value - row.product_acquisition_cost)) > 0.009
    ).length
    let legacyRegistrationRows = 0
    let unclassifiedUsedPins = 0
    {
      const snapshottedPinIds = new Set(registrationSnapshots.map((row) => row.pin_id))
      const legacyRegistrations = await prisma.pin.findMany({
        where: { city_dist_id: user.id, status: 'used', ...(dateFilter ? { used_at: dateFilter } : {}) },
        select: {
          id: true,
          package_id: true,
          reseller_profile: { select: { user_id: true } },
          package: {
            select: {
              name: true,
              products: {
                select: {
                  quantity: true,
                  product: {
                    select: {
                      price: true,
                      reseller_price: true,
                      cost_price: true,
                      city_price: true,
                      branch_price: true,
                    },
                  },
                },
              },
            },
          },
        },
      })
      for (const pin of legacyRegistrations) {
        if (snapshottedPinIds.has(pin.id)) continue
        if (!pin.reseller_profile) {
          unclassifiedUsedPins += 1
          continue
        }
        legacyRegistrationRows += 1
        const customerPayment = pin.package.products.reduce(
          (sum, item) => sum + Number(item.product.price || 0) * item.quantity,
          0
        )
        const resellerValue = pin.package.products.reduce(
          (sum, item) => sum + (Number(item.product.reseller_price) || Number(item.product.price)) * item.quantity,
          0
        )
        const productAcquisitionCost = pin.package.products.reduce(
          (sum, item) => sum + inventoryCost(item.product) * item.quantity,
          0
        )
        registrationRows.push({
          package_id: pin.package_id,
          customer_payment: customerPayment,
          product_acquisition_cost: productAcquisitionCost,
          reseller_value: resellerValue,
          pin_allocation: Math.max(0, customerPayment - resellerValue),
          registration_profit: resellerValue - productAcquisitionCost,
          package_name_snapshot: pin.package.name,
          package_units_snapshot: null,
        })
      }
    }
    const registrationPackageIds = [...new Set(registrationRows.map((row) => row.package_id))]
    const registrationPackages = await prisma.package.findMany({
      where: { id: { in: registrationPackageIds } },
      select: {
        id: true,
        name: true,
        products: { select: { quantity: true } },
      },
    })
    const registrationPackageMap = new Map(registrationPackages.map((pkg) => [pkg.id, pkg]))

    // Package breakdown. Monetary values come from immutable registration snapshots.
    // Unit counts use the immutable snapshot when present; legacy rows are explicitly
    // counted and fall back to the package's current composition.
    const packageBreakdown: Record<string, {
      package_id: string; name: string; count: number; units: number
      customer_payment: number; revenue: number; pin_allocation: number
      cost: number; profit: number
    }> = {}
    let packageRevenue = 0
    let packageCost = 0
    let packagePinRemittance = 0
    let packageCustomerPayments = 0
    let packageUnitsSold = 0
    let packageUnitFallbackRows = 0
    for (const registration of registrationRows) {
      const pkg = registrationPackageMap.get(registration.package_id)
      const packageId = registration.package_id
      const packageName = registration.package_name_snapshot || pkg?.name || 'Package'
      const currentPackageUnits = (pkg?.products || []).reduce((sum, item) => sum + item.quantity, 0)
      const hasUnitSnapshot = registration.package_units_snapshot != null
      const registrationUnits = hasUnitSnapshot ? registration.package_units_snapshot : currentPackageUnits
      if (!hasUnitSnapshot) packageUnitFallbackRows += 1
      if (!packageBreakdown[packageId]) {
        packageBreakdown[packageId] = {
          package_id: packageId, name: packageName, count: 0, units: 0,
          customer_payment: 0, revenue: 0, pin_allocation: 0, cost: 0, profit: 0,
        }
      }
      const breakdown = packageBreakdown[packageId]
      breakdown.count += 1
      breakdown.units += registrationUnits
      breakdown.customer_payment += Number(registration.customer_payment)
      breakdown.revenue += Number(registration.reseller_value)
      breakdown.pin_allocation += Number(registration.pin_allocation)
      breakdown.cost += Number(registration.product_acquisition_cost)
      breakdown.profit += Number(registration.registration_profit)
      packageCustomerPayments += Number(registration.customer_payment)
      packageRevenue += Number(registration.reseller_value)
      packageCost += Number(registration.product_acquisition_cost)
      packagePinRemittance += Number(registration.pin_allocation)
      packageUnitsSold += registrationUnits
    }
    // Monthly table: every row is intersected with the selected reporting range.
    const monthlyRevenue = await Promise.all(
      Array.from({ length: 6 }, async (_, index) => {
        const d = new Date(now.getFullYear(), now.getMonth() - (5 - index), 1)
        const monthStartDate = new Date(d.getFullYear(), d.getMonth(), 1)
        const monthEndDate = new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59)
        const month = d.toLocaleDateString('en-PH', { month: 'short' })
        const start = dateFilter ? new Date(Math.max(monthStartDate.getTime(), dateFilter.gte.getTime())) : monthStartDate
        const end = dateFilter ? new Date(Math.min(monthEndDate.getTime(), dateFilter.lt.getTime() - 1)) : monthEndDate

        if (end < start) return { month, revenue: 0, resellers: 0 }

        const [revenueResult, resellers] = await Promise.all([
          prisma.orderItem.aggregate({
            where: {
              order: {
                seller_id: user.id,
                status: 'delivered',
                OR: [
                  { delivered_at: { gte: start, lte: end } },
                  { delivered_at: null, created_at: { gte: start, lte: end } },
                ],
              },
            },
            _sum: { subtotal: true },
          }),
          prisma.user.count({
            where: { role: 'reseller', created_by: user.id, created_at: { gte: start, lte: end } },
          }),
        ])

        return {
          month,
          revenue: Number(revenueResult._sum.subtotal || 0),
          resellers,
        }
      })
    )
    // ── Recent orders (walk-in) ──
    const recentOrdersPromise = prisma.order.findMany({
      where:   { seller_id: user.id },
      orderBy: { created_at: 'desc' },
      take:    5,
      select:  {
        id: true, order_number: true, status: true,
        total_amount: true, created_at: true,
        buyer: { select: { full_name: true, username: true } },
      },
    })
    const topEarnersPromise = prisma.resellerProfile.findMany({
      where: { city_dist_id: user.id, user: { status: 'active' } },
      select: {
        user: {
          select: {
            id: true,
            full_name: true,
            username: true,
            wallet: { select: { total_earned: true, balance: true } },
          },
        },
        package: { select: { name: true } },
      },
    })

    const registrationProductProfit = packageRevenue - packageCost
    const combinedProductRevenue = orderRevenue + packageRevenue
    const combinedProductCost = orderCost + packageCost
    const combinedProductProfit = orderProfit + registrationProductProfit
    const totalCustomerCashCollected = orderRevenue + packageCustomerPayments
    // Legacy aliases retained for existing dashboard consumers. They refer only
    // to recognized product value and must not be presented as total cash collected.
    const totalRevenue = combinedProductRevenue
    const totalCost = combinedProductCost
    const totalProfit = combinedProductProfit
    const totalUnitsSold = orderUnitsSold + packageUnitsSold
    // ── Top earners among resellers ──
    const [recentOrders, topEarnerRows] = await Promise.all([recentOrdersPromise, topEarnersPromise])
    const topEarners = topEarnerRows
      .sort((a, b) => Number(b.user.wallet?.total_earned || 0) - Number(a.user.wallet?.total_earned || 0))
      .slice(0, 5)

    const stats = {
        financialIntegrity: {
          ledger_rows: registrationSnapshots.length,
          legacy_reconstructed_rows: legacyRegistrationRows,
          unclassified_used_pins: unclassifiedUsedPins,
          ledger_formula_mismatches: ledgerFormulaMismatches,
          order_cost_fallback_rows: orderCostFallbackRows,
          package_unit_fallback_rows: packageUnitFallbackRows,
        },
        period: {
          value: selectedPeriod.period,
          label: selectedPeriod.label,
          start: selectedPeriod.start?.toISOString() || null,
          end: selectedPeriod.end?.toISOString() || null,
        },
        accountType: profile?.dist_level || 'city',
        isStaff: Boolean(user.is_staff),
        isCityOwner: profile?.dist_level === 'city' && profile.is_active && !user.is_staff &&
          !user.is_admin_delegate && (!user.actor_id || user.actor_id === user.id),
        staffPermissions: user.permissions || [],
        generatedAt: new Date().toISOString(),
        actionSummary: {
          pendingStockOrders: canUseOrders ? pendingOrders : 0,
          pendingCustomerOrders,
          pendingInventoryTransfers,
          lowStockItems: canUseInventory ? lowStockItems : 0,
          outOfStockItems: canUseInventory ? outOfStockItems : 0,
          pendingPosApprovals,
          pendingAdjustments,
          syncAttention,
          openShifts,
          depositConfirmations,
          depositCorrections,
          depositsAwaitingAreaReview,
          activeTerminals: activeTerminals.length,
          lastPosSyncAt: lastPosSyncAt?.toISOString() || null,
        },
        // Today
        salesRevenueToday,
        salesRevenueYesterday,
        registrationProfitToday,
        registrationProfitYesterday,
        resellerOrderProfitToday,
        nonMemberProfitToday,
        cityGrossProfitToday,
        unitsSoldToday,
        newResellersToday,
        newResellersYesterday,
        newResellersThisMonth,
        pinsUsedToday,
        pinsUsedInPeriod,
        // Totals
        totalResellers,
        activeResellers,
        unusedPins,
        usedPins,
        cancelledPins,
        expiredPins,
        totalPinsRequested,
        totalOrders,
        pendingOrders,
        lowStockItems,
        outOfStockItems,
        totalInventoryItems: inventory.length,
        totalStock,
        totalInventoryCost,
        // Revenue
        totalRevenue,
        approvedRefundAmount,
        netSalesAfterAdjustments: totalRevenue - approvedRefundAmount,
        totalCost,
        totalProfit,
        totalUnitsSold,
        orderLoadCost,
        orderRevenue,
        orderCost,
        orderProfit,
        orderUnitsSold,
        resellerProductOrders,
        walkInProductOrders,
        registrationCount: registrationRows.length,
        packageRevenue,
        packageCost,
        packagePinRemittance,
        packageCustomerPayments,
        packageUnitsSold,
        registrationProductProfit,
        branchRegistrationCompanyGrossMargin: isBranch ? packageCustomerPayments - packageCost : null,
        combinedProductRevenue,
        combinedProductCost,
        combinedProductProfit,
        totalCustomerCashCollected,
        // Lists
        topProducts,
        packageBreakdown: Object.values(packageBreakdown).sort((a, b) => b.count - a.count),
        monthlyRevenue,
        recentResellers,
        recentOrders,
        topEarners: topEarners.map(r => ({
          id: r.user.id,
          full_name: r.user.full_name,
          username: r.user.username,
          total_earned: Number(r.user.wallet?.total_earned || 0),
          balance: Number(r.user.wallet?.balance || 0),
          package_name: r.package?.name || '—',
        })),
        inventoryItems: inventory.map(i => ({ name: i.product.name, quantity: i.quantity, low: i.low_stock_threshold })),
      }
    return NextResponse.json({ stats: toCityDashboardDto(stats, canViewFinancials) })
  } catch (error) {
    console.error('[CITY STATS ERROR]', error)
    return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 })
  }
}
