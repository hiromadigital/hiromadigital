// Loaded before dotenv/config in each test process. Never inherit app credentials from .env.
import { devNull } from 'node:os'
process.env.DOTENV_CONFIG_PATH=devNull
for(const name of ['DATABASE_URL','DIRECT_URL','EARNINGS_TEST_DATABASE_URL','HIROMA_REGISTRATION_E2E_DATABASE_URL','SPONSOR_TEST_DATABASE_URL','TEST_DATABASE_URL','UNILEVEL_INTEGRATION_DATABASE_URL']){
  const raw=process.env[name]
  if(!raw)continue
  const url=new URL(raw)
  if(!['postgres:','postgresql:'].includes(url.protocol)||!['localhost','127.0.0.1','[::1]'].includes(url.hostname)
    || !/^\/[a-z0-9_]*test[a-z0-9_]*$/i.test(url.pathname)||url.searchParams.has('host')||url.searchParams.has('hostaddr')){
    throw new Error(name+' must point to an isolated local test database. Unset it to skip database tests.')
  }
}
