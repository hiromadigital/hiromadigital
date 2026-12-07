import { NextRequest, NextResponse } from 'next/server'
import prisma from './prisma'
import { sponsorChildrenQuery, sponsorPage, sponsorRootQuery, sponsorScopeQuery, SPONSOR_PAGE_SIZE, type SponsorMember } from './sponsorGenealogy'

export async function sponsorGenealogyResponse(req: NextRequest, actorId: string, admin: boolean) {
  const requested = (req.nextUrl.searchParams.get('root_user_id') || '').trim()
  if (requested.length > 80) return NextResponse.json({error:'Invalid member.'},{status:400})
  const page = sponsorPage(req.nextUrl.searchParams.get('page'))
  const search = (req.nextUrl.searchParams.get('search') || '').trim().slice(0,100)
  const result = await prisma.$transaction(async tx => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`
    await tx.$executeRaw`SET LOCAL statement_timeout = '5s'`
    let rootId = requested || actorId
    if (admin && !requested) {
      const root = await tx.user.findUnique({where:{username:'hiroma'},select:{id:true}})
        || await tx.user.findFirst({where:{role:'reseller',binary_tree_node:{is:{sponsor_id:null}}},orderBy:{id:'asc'},select:{id:true}})
      if (!root) return null
      rootId = root.id
    }
    if (!admin && rootId !== actorId) {
      const scope = await tx.$queryRaw<Array<{allowed:boolean}>>(sponsorScopeQuery(actorId,rootId))
      if (!scope[0]?.allowed) return null
    }
    const roots = await tx.$queryRaw<SponsorMember[]>(sponsorRootQuery(rootId))
    if (!roots[0]) return null
    const rows = await tx.$queryRaw<SponsorMember[]>(sponsorChildrenQuery(rootId,page,search))
    return {root:roots[0],children:rows.slice(0,SPONSOR_PAGE_SIZE),page,pageSize:SPONSOR_PAGE_SIZE,hasMore:rows.length>SPONSOR_PAGE_SIZE}
  }, {isolationLevel:'RepeatableRead',timeout:15000})
  // Same response for nonexistent and out-of-scope IDs; never leak member details.
  if (!result) return NextResponse.json({error:'Member is unavailable in this sponsor view.'},{status:404})
  return NextResponse.json(result,{headers:{'Cache-Control':'private, no-store'}})
}
