import {after} from 'next/server'
import prisma from './prisma'
import {sendSMS} from './sms'
import {claimRewardSms,deliverReward,type RewardNotice} from './rewardNotice'

export function rewardSmsEnabled(){
  return process.env.VERCEL_ENV==='production'&&!!process.env.SEMAPHORE_API_KEY?.trim()&&process.env.REWARD_SMS_DISABLED!=='true'
}

export function scheduleRewardSms(ticket:string,starter=false){
  if(process.env.VERCEL_ENV!=='production'||process.env.NODE_ENV!=='production')return
  try{
    after(async()=>{
      try{
        const [reward]=await prisma.$queryRaw<RewardNotice[]>(claimRewardSms(ticket,starter))
        if(!reward)return
        const status=await deliverReward(reward,rewardSmsEnabled(),sendSMS)
        await prisma.$executeRaw`UPDATE v3_reward_sms SET status=${status} WHERE ticket=${ticket}::uuid AND status='started'`
      }catch{console.error('[Reward SMS] Unable to process notification')}
    })
  }catch{console.error('[Reward SMS] Unable to schedule notification')}
}
