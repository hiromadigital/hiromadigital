import { guideViewer } from '@/app/lib/resellerGuide'
import prisma from '@/app/lib/prisma'
import { createReadStream } from 'node:fs'
import { stat, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { createHash, createHmac } from 'node:crypto'

const headers = { 'Cache-Control': 'private, no-store', 'Cross-Origin-Resource-Policy': 'same-origin' }
const fail = (status: number) => new Response(null, { status, headers })
const key = (id: string) => createHash('sha256').update('orientation-v2:' + id).digest('hex')
const sign = (id: string, start: number) => createHmac('sha256', process.env.JWT_SECRET!)
  .update(key(id) + ':' + start).digest('hex')

export async function GET(request: Request) {
  const user = await guideViewer()
  if (!user) return fail(403)
  const asset = new URL(request.url).searchParams.get('asset')
  const dir = process.env.HIROMA_GUIDE_DIR || (process.env.NODE_ENV === 'development'
    ? resolve(process.cwd(), '../hiroma-digital-explainer/english-plus/output') : null)
  if (!dir) return fail(503)
  const base = join(dir, 'HIROMA-V2-Enhanced')
  const file = base + '.mp4'
  const info = await stat(file).catch(() => null)
  if (!info?.size) return fail(503)
  if (!asset) {
    const done = await prisma.auditLog.findUnique({ where: { id: key(user.id) }, select: { id: true } })
    const start = Date.now()
    return Response.json({ done: !!done, start, token: sign(user.id, start) }, { headers })
  }
  if (asset === 'captions') {
    const srt = await readFile(base + '.srt', 'utf8').catch(() => null)
    if (!srt) return fail(404)
    return new Response('WEBVTT\n\n' + srt.replace(/(\d\d:\d\d:\d\d),(\d{3})/g, '$1.$2'),
      { headers: { ...headers, 'Content-Type': 'text/vtt; charset=utf-8' } })
  }
  if (asset !== 'video') return fail(404)
  const size = info.size
  const range = request.headers.get('range')
  const match = range?.match(/^bytes=(\d*)-(\d*)$/)
  const start = match && !match[1] ? Math.max(0, size - Number(match[2])) : Number(match?.[1] || 0)
  const end = match?.[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1
  if (range && (!match || start > end)) return new Response(null, {
    status: 416, headers: { ...headers, 'Content-Range': 'bytes */' + size },
  })
  const body = Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream
  return new Response(body, { status: range ? 206 : 200, headers: {
    ...headers, 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes',
    'Content-Length': String(end - start + 1),
    ...(range ? { 'Content-Range': 'bytes ' + start + '-' + end + '/' + size } : {}),
  } })
}

export async function POST(request: Request) {
  const user = await guideViewer()
  if (!user) return fail(403)
  const ticket = await request.json().catch(() => null)
  if (!Number.isSafeInteger(ticket?.start) || ticket.token !== sign(user.id, ticket.start)
    || Date.now() - ticket.start < 179000) return fail(400)
  await prisma.auditLog.createMany({ skipDuplicates: true, data: [{
    id: key(user.id), user_id: user.id, user_role: user.role, user_name: user.full_name,
    activity_type: 'reseller_orientation_completed', category: 'membership',
    description: 'Completed the HIROMA Digital V2 video guide.',
  }] })
  return new Response(null, { status: 204, headers })
}
