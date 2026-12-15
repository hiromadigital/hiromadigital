// Shared by proxy and server only. No production flag can enable the local preview.
export function previewOrigin(env:NodeJS.ProcessEnv=process.env) {
  if(env.NODE_ENV!=='development'||!env.V3_JOIN_ORIGIN||!env.DATABASE_URL)return null
  try{
    const db=new URL(env.DATABASE_URL)
    if(!['postgres:','postgresql:'].includes(db.protocol)||
      !['localhost','127.0.0.1'].includes(db.hostname)||db.pathname!=='/hiroma_v3_stage')return null
    return /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(env.V3_JOIN_ORIGIN)?env.V3_JOIN_ORIGIN:null
  }catch{return null}
}

export function settlementOrigin(env:NodeJS.ProcessEnv=process.env,admin=false){
  if(env.NODE_ENV==='production'&&env.VERCEL_ENV==='production'&&env.V3_RETAIL_DISABLED!=='true')
    return admin?'https://admin.hiromadigital.com':'https://distributor.hiromadigital.com'
  return env.V3_SETTLEMENT_REHEARSAL==='true'?previewOrigin(env):null
}

export function memberOrigin(env:NodeJS.ProcessEnv=process.env){
  if(env.NODE_ENV==='development')return previewOrigin(env)
  if(env.NODE_ENV!=='production'||env.VERCEL_ENV!=='production')return null
  return 'https://portal.hiromadigital.com'
}

export function joinOrigin(env:NodeJS.ProcessEnv=process.env){
  return env.V3_REGISTRATION_DISABLED==='true'?null:memberOrigin(env)
}
