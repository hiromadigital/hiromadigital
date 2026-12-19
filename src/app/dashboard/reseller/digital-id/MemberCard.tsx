'use client'

import { MembershipContext } from '../MembershipContext'
import { useContext, useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
import styles from './digital-id.module.css'

type Member = {
  sponsor_username?: string | null
  member_id: string | null
  full_name: string
  username: string
  profile_photo: string | null
  status: string
  created_at: string
  reseller_profile: {
    package: { name: string } | null
    rank: string | null
    city_dist: { full_name: string; username: string; member_id?: string | null } | null
  } | null
  binary_tree_node: {
    sponsor: { full_name: string; username: string; member_id?: string | null } | null
  } | null
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase()
}

function registeredDate(date: string) {
  return new Intl.DateTimeFormat('en-PH', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila' }).format(new Date(date))
}

export default function MemberCard() {
  const activation = useContext(MembershipContext)
  const [member, setMember] = useState<Member | null>(null)
  const [error, setError] = useState('')
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [enlargedView, setEnlargedView] = useState<'id' | 'qr' | null>(null)
  const [showBack, setShowBack] = useState(false)
  const [isDownloading, setIsDownloading] = useState(false)
  const [downloadError, setDownloadError] = useState('')
  const cardRef = useRef<HTMLElement>(null)
  const cardStageRef = useRef<HTMLElement>(null)
  const modalCardStageRef = useRef<HTMLDivElement>(null)
  const [cardScale, setCardScale] = useState(1)
  const [rotateCardForPortrait, setRotateCardForPortrait] = useState(false)
  const [modalCardScale, setModalCardScale] = useState(1)
  const [rotateModalCardForPortrait, setRotateModalCardForPortrait] = useState(false)

  useEffect(() => {
    fetch(activation?.v3 ? '/api/auth/me' : '/api/reseller/profile', {cache:'no-store'})
      .then(async (response) => {
        const data = await response.json()
        if (!response.ok || !data.user) throw new Error(data.error || 'Unable to load your digital ID.')
        setMember(data.user)
      })
      .catch((cause) => setError(cause instanceof Error ? cause.message : 'Unable to load your digital ID.'))
  }, [activation?.v3])

  useEffect(() => {
    if (!member?.member_id) {
      return
    }

    const verificationUrl = `${window.location.origin}/verify/member/${encodeURIComponent(member.member_id)}`
    QRCode.toDataURL(verificationUrl, {
      width: 720,
      margin: 4,
      errorCorrectionLevel: 'M',
      color: { dark: '#080f25', light: '#ffffff' },
    }).then(setQrDataUrl).catch(() => setQrDataUrl(''))
  }, [member?.member_id])

  useEffect(() => {
    const stage = cardStageRef.current
    if (!stage) return

    const updateScale = () => {
      const rotateForPortrait = window.matchMedia('(max-width: 760px) and (orientation: portrait)').matches
      setRotateCardForPortrait(rotateForPortrait)
      setCardScale(Math.min(1, stage.clientWidth / (rotateForPortrait ? (860 * 638 / 1011) : 860)))
    }
    updateScale()
    const observer = new ResizeObserver(updateScale)
    observer.observe(stage)
    window.addEventListener('orientationchange', updateScale)
    return () => {
      observer.disconnect()
      window.removeEventListener('orientationchange', updateScale)
    }
  }, [member])

  useEffect(() => {
    if (enlargedView !== 'id') return
    const stage = modalCardStageRef.current
    if (!stage) return

    const updateScale = () => {
      const rotateForPortrait = window.matchMedia('(max-width: 760px) and (orientation: portrait)').matches
      const stageStyles = window.getComputedStyle(stage)
      const contentWidth = stage.clientWidth
        - Number.parseFloat(stageStyles.paddingLeft || '0')
        - Number.parseFloat(stageStyles.paddingRight || '0')
      setRotateModalCardForPortrait(rotateForPortrait)
      const widthScale = contentWidth / (rotateForPortrait ? (860 * 638 / 1011) : 860)
      const heightScale = (window.innerHeight - (rotateForPortrait ? 170 : 150)) / (rotateForPortrait ? 860 : (860 * 638 / 1011))
      setModalCardScale(Math.min(1, widthScale, heightScale))
    }
    updateScale()
    const observer = new ResizeObserver(updateScale)
    observer.observe(stage)
    window.addEventListener('orientationchange', updateScale)
    return () => {
      observer.disconnect()
      window.removeEventListener('orientationchange', updateScale)
    }
  }, [enlargedView])

  useEffect(() => {
    if (!enlargedView) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowBack(false)
        setEnlargedView(null)
      }
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [enlargedView])

  if (error) return <div className="p-6 text-sm text-red-600">{error}</div>
  if (!member) return <div className="p-6 text-sm text-gray-400">Preparing your Digital ID...</div>

  const memberId = member.member_id || 'Pending activation'
  const v3 = activation?.v3
  const pending = activation && (v3 ? activation.bottles < activation.goal : !activation.activated_at) ? activation : null
  const progress = pending ? pending.bottles + '/' + pending.goal : ''
  const membership = v3?.tier==='reseller'?'Business Reseller':v3?.tier==='dealer'?'Authorized Dealer':v3 ? (pending ? 'Registered Member' : 'Loyalty Member') : pending ? 'Activation in progress' : activation ? 'Active Reseller' : null
  const memberType = membership || member.reseller_profile?.package?.name || 'Member'
  const ribbon = v3?.tier==='reseller'?'BUSINESS RESELLER':v3?.tier==='dealer'?'AUTHORIZED DEALER':pending ? 'MEMBER · ' + progress : v3 ? 'LOYALTY MEMBER' : 'ACTIVE RESELLER'
  const sponsor = member.binary_tree_node?.sponsor
  const details = <>
    <Detail label="Member ID" value={memberId} emphasis pending={!member.member_id} />
    <Detail label="Full name" value={member.full_name} />
    <Detail label="Username" value={'@' + member.username} />
    <Detail label="Date registered" value={registeredDate(member.created_at)} />
    <Detail label={membership ? 'Membership' : 'Member type'} value={memberType} />
    {pending ? <div className={styles.lockedBenefit}>
      <strong>🔒 {v3 ? 'Loyalty progress' : 'Reseller benefits'} · {progress}</strong>
      <div className={styles.stamps} aria-hidden="true">
        {Array.from({length:pending.goal},(_,i)=><i key={i} data-earned={i<pending.bottles}/>)}
      </div>
    </div> : <Detail label="Sponsor" value={member.sponsor_username ? '@' + member.sponsor_username : sponsor?.full_name || 'No sponsor recorded'}
      secondary={sponsor?.member_id ? 'Member ID: ' + sponsor.member_id : undefined} />}
  </>

  const handleDownloadId = async () => {
    if (!cardRef.current || isDownloading || !qrDataUrl) return

    setDownloadError('')
    setIsDownloading(true)

    try {
      await document.fonts?.ready
      const { toPng } = await import('html-to-image')
      const imageUrl = await toPng(cardRef.current, {
        cacheBust: true,
        pixelRatio: 3,
      })
      const safeId = (member.member_id || member.username || 'member')
        .replace(/[^a-z0-9_-]+/gi, '-')
        .replace(/^-+|-+$/g, '')
      const downloadLink = document.createElement('a')
      downloadLink.href = imageUrl
      downloadLink.download = `Hiroma-Digital-ID-${safeId}.png`
      document.body.appendChild(downloadLink)
      downloadLink.click()
      downloadLink.remove()
    } catch (cause) {
      console.error('Unable to download Digital ID image.', cause)
      setDownloadError('Unable to prepare the ID image. Please try again.')
    } finally {
      setIsDownloading(false)
    }
  }

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <span className={styles.eyebrow}>HIROMA MEMBER ACCOUNT</span>
          <h1>Digital ID</h1>
          <p>{v3 ? 'Show this Digital ID at a City Distributor or Branch for checkout.' : pending ? 'Show your QR at checkout. Reseller benefits unlock at ' + pending.goal + ' verified bottles.' : 'Show this Digital ID at a City Distributor or Branch for reseller checkout.'}</p>
        </div>
        <button
          type="button"
          className={styles.downloadButton}
          onClick={handleDownloadId}
          disabled={isDownloading || !qrDataUrl}
        >
          {isDownloading ? 'Preparing PNG…' : 'Download ID'}
        </button>
      </header>

      {downloadError ? <p className={styles.downloadError} role="alert">{downloadError}</p> : null}

      <section ref={cardStageRef} className={styles.cards} aria-label="Digital member identity card" style={{ height: `${(rotateCardForPortrait ? 860 : (860 * 638 / 1011)) * cardScale}px` }}>
        <div className={styles.scaledCardCanvas} style={{ transform: rotateCardForPortrait ? `translateX(${(860 * 638 / 1011) * cardScale}px) rotate(90deg) scale(${cardScale})` : `scale(${cardScale})` }}>
          <article ref={cardRef} className={`${styles.idCard} ${styles.frontCard} ${pending ? styles.lockedCard : ''} ${styles.scaledCard}`}>
          <div className={styles.hologramSecurity} aria-hidden="true">
            <span className={styles.hologramSheen} />
            <span className={styles.hologramScanlines} />
            <span className={styles.hologramSeal}>
              <span className={styles.securityChip} />
              <small>AUTHENTIC</small>
            </span>
          </div>
          <div className={styles.officialBrand}>
            <div className={styles.officialCrest}>
                <img src="/hiroma-crest.png" alt="Hiroma" />
            </div>
            <div>
              <strong>HIROMA</strong>
              <span>Digital Member ID</span>
            </div>
          </div>

          <div className={styles.photoPanel}>
            <div className={styles.photoFrame}>
              {member.profile_photo ? <img src={member.profile_photo} alt="" /> : <span>{initials(member.full_name)}</span>}
            </div>
            <div className={styles.memberRibbon}>{ribbon}</div>
          </div>

          <div className={styles.frontDetails}>{details}</div>

          <div className={styles.qrPanel}>
            {qrDataUrl ? <img src={qrDataUrl} alt={`Scan to verify member ${member.member_id}`} /> : <span>{member.member_id ? 'Preparing QR…' : 'Member ID unavailable'}</span>}
            <strong>SCAN TO VERIFY</strong>
          </div>

          <div className={styles.peopleMark} aria-hidden="true">
            <svg viewBox="0 0 64 52" role="presentation">
              <circle cx="32" cy="15" r="8" />
              <path d="M17 42c0-9 6-16 15-16s15 7 15 16v3H17z" />
              <circle cx="14" cy="19" r="6" />
              <path d="M2 41c0-8 5-13 12-13 3 0 6 1 8 3-3 3-5 7-5 14H2z" />
              <circle cx="50" cy="19" r="6" />
              <path d="M47 45c0-7-2-11-5-14 2-2 5-3 8-3 7 0 12 5 12 13v4H47z" />
            </svg>
          </div>
          <div className={styles.crestMark} aria-hidden="true">H</div>

          <footer className={styles.frontFooter}>One Vision. One Community. <b>One Hiroma.</b></footer>
          </article>
        </div>
      </section>

      <div className={styles.enlargeActions} aria-label="Digital ID viewing options">
        <button type="button" className={styles.enlargeButton} onClick={() => { setShowBack(false); setEnlargedView('id') }}>Enlarge ID</button>
        <button type="button" className={styles.enlargeButton} onClick={() => { setShowBack(false); setEnlargedView('qr') }} disabled={!qrDataUrl}>Enlarge QR</button>
      </div>

      {enlargedView ? (
        <div className={styles.modalBackdrop} role="presentation" onMouseDown={() => { setShowBack(false); setEnlargedView(null) }}>
          <section
            className={`${styles.enlargeModal} ${enlargedView === 'id' ? styles.idModal : styles.qrModal}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby={enlargedView === 'id' ? 'enlarge-id-title' : 'enlarge-qr-title'}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className={styles.modalHeader}>
              <h2 id={enlargedView === 'id' ? 'enlarge-id-title' : 'enlarge-qr-title'}>{enlargedView === 'id' ? 'Digital Member ID' : 'Member verification QR'}</h2>
              <button type="button" className={styles.closeModal} onClick={() => { setShowBack(false); setEnlargedView(null) }} aria-label="Close enlarged view">×</button>
            </div>

            {enlargedView === 'id' ? (
              <div ref={modalCardStageRef} className={styles.modalCardViewport}>
                <div className={styles.modalCardStage} style={{ height: `${(rotateModalCardForPortrait ? 860 : (860 * 638 / 1011)) * modalCardScale}px` }}>
                  <div className={`${styles.flipScene} ${showBack ? styles.isFlipped : ''}`} style={{ transform: rotateModalCardForPortrait ? `translateX(${(860 * 638 / 1011) * modalCardScale}px) rotate(90deg) scale(${modalCardScale})` : `scale(${modalCardScale})` }}>
                  <div className={`${styles.flipInner} ${styles.memberFlip}`}>
                    <article
                      hidden={showBack}
                      className={`${styles.idCard} ${styles.frontCard} ${pending ? styles.lockedCard : ''} ${styles.flipFace} ${styles.flipFront}`}
                      role="button"
                      tabIndex={0}
                      aria-label="Show the back of your digital ID"
                      onClick={() => setShowBack((isBack) => !isBack)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          setShowBack((isBack) => !isBack)
                        }
                      }}
                    >
                  <div className={styles.hologramSecurity} aria-hidden="true">
                    <span className={styles.hologramSheen} />
                    <span className={styles.hologramScanlines} />
                    <span className={styles.hologramSeal}>
                      <span className={styles.securityChip} />
                      <small>AUTHENTIC</small>
                    </span>
                  </div>
                  <div className={styles.officialBrand}>
                    <div className={styles.officialCrest}><img src="/hiroma-crest.png" alt="Hiroma" /></div>
                    <div><strong>HIROMA</strong><span>Digital Member ID</span></div>
                  </div>
                  <div className={styles.photoPanel}>
                    <div className={styles.photoFrame}>{member.profile_photo ? <img src={member.profile_photo} alt="" /> : <span>{initials(member.full_name)}</span>}</div>
                    <div className={styles.memberRibbon}>{ribbon}</div>
                  </div>
                  <div className={styles.frontDetails}>{details}</div>
                  <div className={styles.qrPanel}>{qrDataUrl ? <img src={qrDataUrl} alt={`Scan to verify member ${member.member_id}`} /> : <span>{member.member_id ? 'Preparing QR…' : 'Member ID unavailable'}</span>}<strong>SCAN TO VERIFY</strong></div>
                  <div className={styles.peopleMark} aria-hidden="true"><svg viewBox="0 0 64 52" role="presentation"><circle cx="32" cy="15" r="8" /><path d="M17 42c0-9 6-16 15-16s15 7 15 16v3H17z" /><circle cx="14" cy="19" r="6" /><path d="M2 41c0-8 5-13 12-13 3 0 6 1 8 3-3 3-5 7-5 14H2z" /><circle cx="50" cy="19" r="6" /><path d="M47 45c0-7-2-11-5-14 2-2 5-3 8-3 7 0 12 5 12 13v4H47z" /></svg></div>
                  <div className={styles.crestMark} aria-hidden="true">H</div>
                      <footer className={styles.frontFooter}>One Vision. One Community. <b>One Hiroma.</b></footer>
                    </article>
                    <article
                      hidden={!showBack}
                      className={`${styles.idCard} ${styles.backCard} ${styles.flipFace} ${styles.flipBack} ${styles.memberBack} ${rotateModalCardForPortrait ? styles.portraitMemberBack : ''}`}
                      role="button"
                      tabIndex={0}
                      aria-label="Show the front of your digital ID"
                      onClick={() => setShowBack((isBack) => !isBack)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          setShowBack((isBack) => !isBack)
                        }
                      }}
                    >
                      <div className={styles.backBrand}>
                        <div className={styles.backCrest}><img src="/hiroma-crest.png" alt="" /></div>
                        <span>HIROMA DIGITAL</span>
                      </div>
                      <div className={styles.memberBackContent}>
                        <div className={styles.backVerification}>
                          {qrDataUrl ? <img src={qrDataUrl} alt={`Verify member ${memberId}`} /> : <div className={styles.backQrPending}>{member.member_id ? 'Preparing QR…' : 'Member ID unavailable'}</div>}
                          <strong>SCAN TO VERIFY</strong>
                        </div>
                        <div className={styles.backMemberDetails}>
                          <h3>Member verification</h3>
                          <dl>
                            <div><dt>Member ID</dt><dd>{memberId}</dd></div>
                            <div><dt>Full name</dt><dd>{member.full_name}</dd></div>
                            <div><dt>Username</dt><dd>@{member.username}</dd></div>
                            <div><dt>{membership ? 'Membership' : 'Account status'}</dt><dd className={styles.backStatus}>{pending ? membership + ' · ' + progress : membership || member.status}</dd></div>
                          </dl>
                          <p>Scan the QR code to check this member’s current Hiroma record. This digital card identifies a Hiroma member; it is not a government-issued ID.</p>
                        </div>
                      </div>
                      <footer className={styles.backFooter}>One Vision. One Community. <b>One Hiroma.</b></footer>
                    </article>
                  </div>
                </div>
                  </div>
                <div className={styles.modalCardActions}>
                  <button type="button" className={styles.modalActionButton} onClick={() => setShowBack((isBack) => !isBack)}>
                    {showBack ? 'Show front ID' : 'Show back ID'}
                  </button>
                  <button type="button" className={styles.modalActionButton} onClick={() => { setShowBack(false); setEnlargedView('qr') }} disabled={!qrDataUrl}>
                    Enlarge QR
                  </button>
                </div>
              </div>
            ) : (
              <div className={styles.largeQrContent}>
                {qrDataUrl ? <img src={qrDataUrl} alt={`Large verification QR for ${member.full_name}`} /> : null}
                <strong>{memberId}</strong>
                {membership && <p>{membership}{pending && ' · ' + progress}</p>}
                <p>Scan this code to verify the member’s Hiroma Digital ID.</p>
              </div>
            )}
          </section>
        </div>
      ) : null}
    </main>
  )
}

function Detail({ label, value, emphasis, pending, secondary }: { label: string; value: string; emphasis?: boolean; pending?: boolean; secondary?: string }) {
  return <div className={`${styles.detail} ${emphasis ? styles.idDetail : ''}`}><span>{label}</span><strong className={pending ? styles.pending : undefined}>{value}</strong>{secondary ? <small className={styles.detailSecondary}>{secondary}</small> : null}</div>
}
