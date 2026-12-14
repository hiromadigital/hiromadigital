import test from 'node:test'
import assert from 'node:assert/strict'
import {joinOrigin,memberOrigin,previewOrigin} from '../src/app/lib/v3Stage'

test('registration only opens on the canonical production portal or an isolated local database',()=>{
 const env:NodeJS.ProcessEnv={NODE_ENV:'production',VERCEL_ENV:'production',V3_JOIN_ORIGIN:'https://example.test'}
 assert.equal(joinOrigin(env),'https://portal.hiromadigital.com')
 assert.equal(previewOrigin(env),null)
 assert.equal(joinOrigin({...env,VERCEL_ENV:'preview'}),null)
 assert.equal(joinOrigin({...env,VERCEL_ENV:undefined}),null)
 const paused={...env,V3_REGISTRATION_DISABLED:'true'}
 assert.equal(joinOrigin(paused),null)
 assert.equal(memberOrigin(paused),memberOrigin(env))
 const dev:NodeJS.ProcessEnv={NODE_ENV:'development',V3_JOIN_ORIGIN:'http://127.0.0.1:3015',DATABASE_URL:'postgresql://localhost/hiroma_v3_stage'}
 assert.equal(joinOrigin(dev),dev.V3_JOIN_ORIGIN)
 assert.equal(joinOrigin({...dev,DATABASE_URL:'postgresql://other/hiroma_v3_stage'}),null)
})
