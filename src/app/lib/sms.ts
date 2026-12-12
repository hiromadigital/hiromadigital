// ============================================================
// Semaphore SMS Helper
// Docs: https://semaphore.co/docs
// ============================================================

const SEMAPHORE_API_URL  = 'https://api.semaphore.co/api/v4/messages'
const SEMAPHORE_API_KEY  = process.env.SEMAPHORE_API_KEY || ''
const SEMAPHORE_SENDER   = process.env.SEMAPHORE_SENDER_NAME || 'HIROMA'

interface SMSResult {
  success: boolean
  error?:  string
}

// ── Format PH mobile number ──
// Accepts: 09XXXXXXXXX, +639XXXXXXXXX, 639XXXXXXXXX
// Returns: 09XXXXXXXXX (Semaphore format)
function formatMobile(mobile: string): string {
  const clean = mobile.replace(/\s+/g, '').replace(/[^0-9+]/g, '')
  if (clean.startsWith('+63')) return '0' + clean.slice(3)
  if (clean.startsWith('63'))  return '0' + clean.slice(2)
  if (clean.startsWith('09'))  return clean
  return clean
}

// ── Send SMS ──
export async function sendSMS(mobile: string, message: string): Promise<SMSResult> {
  if (!SEMAPHORE_API_KEY) {
    console.warn('[SMS] SEMAPHORE_API_KEY not set — skipping SMS')
    return { success: false, error: 'API key not configured' }
  }

  const number = formatMobile(mobile)

  try {
    const res = await fetch(SEMAPHORE_API_URL, {
      method:  'POST',
      signal: AbortSignal.timeout(10000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        apikey:     SEMAPHORE_API_KEY,
        number,
        message,
        sendername: SEMAPHORE_SENDER,
      }),
    })

    const data = await res.json()

    if (!res.ok) {
      console.error('[SMS] Provider rejected request', res.status)
      return { success: false, error: 'SMS provider rejected the request' }
    }

    if (!Array.isArray(data) || data.length !== 1 || !data[0]?.message_id ||
      !['queued', 'pending', 'sent'].includes(String(data[0]?.status).toLowerCase())) {
      return { success: false, error: 'SMS provider did not confirm acceptance' }
    }
    return { success: true }
  } catch (error: any) {
    console.error('[SMS] Request failed')
    return { success: false, error: 'SMS acceptance could not be confirmed' }
  }
}

export function smsWelcomeDistributor(input: { username: string; password: string; branch: boolean }): string {
  return `Welcome to HIROMA! Your ${input.branch ? 'Branch' : 'Distributor'} account is registered.\nUsername: ${input.username}\nTemporary password: ${input.password}\nLogin: https://distributor.hiromadigital.com/login/distributor\nChange your password after signing in. Keep your credentials private.`
}

// ── SMS Templates ──

export function smsWelcomeReseller({
  full_name,
  username,
  package_name,
  password,
}: {
  full_name:    string
  username:     string
  package_name: string
  password:     string
}): string {
  const first_name = full_name.split(' ')[0]
  return `Welcome to HIROMA, ${first_name}! Your account has been successfully activated.

Package: ${package_name}
Username: ${username}
Temporary password: ${password}
Visit https://hiromadigital.com to log in.

Change your password after signing in. Never share your login credentials. Welcome to the HIROMA Digital Community.`
}
