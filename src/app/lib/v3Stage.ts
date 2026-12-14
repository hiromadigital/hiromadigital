// Shared by proxy and server only. No production flag can enable the local preview.
export function joinOrigin(env:NodeJS.ProcessEnv=process.env) {
  if(env.NODE_ENV!=='development'||!env.V3_JOIN_ORIGIN||!env.DATABASE_URL)return null
  try{
    const db=new URL(env.DATABASE_URL)
    if(!['postgres:','postgresql:'].includes(db.protocol)||
      !['localhost','127.0.0.1'].includes(db.hostname)||db.pathname!=='/hiroma_v3_stage')return null
    return /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(env.V3_JOIN_ORIGIN)?env.V3_JOIN_ORIGIN:null
  }catch{return null}
}
