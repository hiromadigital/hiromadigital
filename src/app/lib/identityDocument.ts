import { createHmac } from 'crypto'
import { validateIdentityDocument, normalizeIdentityDocumentNumber } from './identityDocumentInput'
export { IDENTITY_DOCUMENT_TYPES, validateIdentityDocument, normalizeIdentityDocumentNumber, type IdentityDocumentType } from './identityDocumentInput'

export function hashIdentityDocument(type: string, number: string): string {
  validateIdentityDocument(type, number)
  const secret = process.env.IDENTITY_HASH_SECRET || process.env.JWT_SECRET
  if (!secret) throw new Error('Identity matching is not configured.')

  return createHmac('sha256', secret)
    .update(`${type}|${normalizeIdentityDocumentNumber(number)}`)
    .digest('hex')
}
