import type {NextRequest} from 'next/server'
import { loadReport, loadAction } from '@/app/lib/loadReport'
export const GET=(req:NextRequest)=>loadReport(req,'city')
export const POST=(req:NextRequest)=>loadAction(req,'city')
