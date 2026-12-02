import { AsyncLocalStorage } from 'node:async_hooks'
import type { adminActorMetadata } from './adminAuditPolicy'

export const adminAuditContext = new AsyncLocalStorage<ReturnType<typeof adminActorMetadata> & {
  audit_request_id: string
  method: string
  path: string
  ip_address: string
  device: string
}>()
