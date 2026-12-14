'use client'

import { useEffect, useRef, useState } from 'react'

const endpoint = '/api/reseller/orientation'
type Ticket = { start: number; token: string; done: boolean }

export function Player({ onFinish, onFailure }: { onFinish?: () => void; onFailure?: () => void }) {
  const [failed, setFailed] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const ref = useRef<HTMLVideoElement>(null)
  function watched(video: HTMLVideoElement) {
    const ranges = video.played
    let end = 0
    for (let i = 0; i < ranges.length && ranges.start(i) <= end + 0.25; i++)
      end = ranges.end(i)
    return end
  }
  const required = !!onFinish

  useEffect(() => {
    const video = ref.current
    if (required && video) {
      video.muted = true
      void video.play().catch(() => setBlocked(true))
    }
  }, [required])

  return <>
    <video ref={ref} controls playsInline preload="none" aria-label="How HIROMA Digital works"
      className="aspect-video w-full max-h-[58dvh] bg-black rounded-xl"
      src={endpoint + '?asset=video'}
      onPlaying={() => setBlocked(false)}
      onError={() => { setFailed(true); onFailure?.() }}
      onRateChange={e => { if (required && e.currentTarget.playbackRate > 1) e.currentTarget.playbackRate = 1 }}
      onSeeking={e => {
        const v = e.currentTarget
        if (required && v.currentTime > watched(v) + 0.25) v.currentTime = watched(v)
      }}
      onEnded={e => {
        if (watched(e.currentTarget) >= e.currentTarget.duration - 0.5) onFinish?.()
        else if (required) {
          e.currentTarget.currentTime = watched(e.currentTarget)
          setBlocked(true)
        }
      }}>
      <track kind="captions" label="English" srcLang="en" src={endpoint + '?asset=captions'} default />
    </video>
    {failed ? <p role="alert" className="py-3">Video unavailable. Check your connection and reload to try again.</p>
      : required && <button className="mt-3 text-sm text-cyan-200 underline" onClick={() => {
        const video = ref.current!
        video.muted = false
        void video.play().catch(() => setBlocked(true))
      }}>{blocked ? 'Play with sound' : 'Turn on sound'}</button>}
  </>
}

export function Orientation() {
  const dialog = useRef<HTMLDialogElement>(null)
  const [ticket, setTicket] = useState<Ticket>()
  const [status, setStatus] = useState<'watch'|'saving'|'done'|'error'|'offline'>('watch')
  useEffect(() => {
    const controller = new AbortController()
    fetch(endpoint, { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        if (!response.ok) return
        const data: Ticket = await response.json()
        if (!data.done && !controller.signal.aborted) setTicket(data)
      }).catch(() => {})
    return () => controller.abort()
  }, [])
  useEffect(() => {
    const modal = dialog.current
    if (ticket) modal?.showModal()
    return () => modal?.close()
  }, [ticket])
  async function save() {
    setStatus('saving')
    const response = await fetch(endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ticket),
    }).catch(() => null)
    setStatus(response?.ok ? 'done' : 'error')
  }
  if (!ticket) return null
  const canClose = status === 'done' || status === 'offline' || status === 'error'
  return <dialog ref={dialog} onCancel={e => e.preventDefault()} aria-labelledby="guide-title"
    className="m-auto w-[94vw] max-w-4xl rounded-3xl bg-[#091934] p-5 text-white shadow-2xl backdrop:bg-slate-950/85 sm:p-7">
    <div className="flex items-center justify-between">
      <p className="text-xs font-bold tracking-widest text-cyan-200">MEMBERSHIP ACTIVE · 3 MIN</p>
      <button aria-label="Close orientation" disabled={!canClose} onClick={() => setTicket(undefined)}
        className="size-9 rounded-full bg-white/10 text-2xl disabled:opacity-30">×</button>
    </div>
    <h2 id="guide-title" className="mb-4 text-2xl font-bold">Welcome to HIROMA Digital</h2>
    <Player onFinish={() => void save()} onFailure={() => setStatus('offline')} />
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
      <p role="status">{status === 'done' ? 'Replay anytime from How It Works.' :
        status === 'saving' ? 'Saving your progress…' :
        status === 'error' ? 'Completion could not be saved. The guide may appear again.' :
        status === 'offline' ? 'We’ll try again next time.' :
        'Watch the full guide once to continue. English captions are available.'}</p>
      {status === 'error' && <button onClick={() => void save()}>Retry saving</button>}
      {canClose && <button className="rounded-xl bg-cyan-200 px-5 py-3 font-bold text-slate-950"
        onClick={() => setTicket(undefined)}>Continue</button>}
    </div>
  </dialog>
}
