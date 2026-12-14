import prisma from './prisma'
import {memberActivation} from './memberActivation'
export async function pendingActivation(id:string) {
  const state=await memberActivation(prisma,id)
  return state!==null && !state.activated_at
}
