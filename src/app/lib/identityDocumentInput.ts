export const IDENTITY_DOCUMENT_TYPES = [
  'National ID',
  'Passport',
  'Driver’s License',
  'TIN ID',
  'UMID',
  'PhilHealth ID',
  'Voter’s ID',
  'Postal ID',
  'PRC ID',
] as const

export type IdentityDocumentType = (typeof IDENTITY_DOCUMENT_TYPES)[number]

export function normalizeIdentityDocumentNumber(value: string): string {
  return value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
}

export function validateIdentityDocument(type: string, number: string): asserts type is IdentityDocumentType {
  if (!IDENTITY_DOCUMENT_TYPES.includes(type as IdentityDocumentType)) {
    throw new Error('Please select a valid ID type.')
  }
  if (normalizeIdentityDocumentNumber(number).length < 4) {
    throw new Error('Please enter a valid ID number.')
  }
}

