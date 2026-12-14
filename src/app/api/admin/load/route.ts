import type {NextRequest} from 'next/server'
import { loadReport, loadAction } from '@/app/lib/loadReport'
export const GET=(req:NextRequest)=>loadReport(req,'admin')
export const POST=(req:NextRequest)=>loadAction(req,'admin')
