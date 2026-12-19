import type {NextRequest} from 'next/server'
import {receiveStock,stockAccess} from '@/app/lib/hqStockReceipt'
import prisma from '@/app/lib/prisma'

export async function GET(req:NextRequest){
 const access=await stockAccess(req,false)??await stockAccess(req,true)
 if(!access)return Response.json({}, {status:403})
 const {site}=access
 const products=await prisma.$queryRaw<object[]>`
   SELECT p.id,p.name,coalesce(i.quantity,0) AS units FROM products p
   LEFT JOIN inventory i ON i.product_id=p.id AND i.owner_id=${site.id}
   WHERE p.is_active AND p.type='physical' ORDER BY p.name`
 return Response.json({products},{headers:{'Cache-Control':'private, no-store'}})
}
export async function PUT(req:NextRequest){return receiveStock(req,false)}
