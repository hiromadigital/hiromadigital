import { redirect } from 'next/navigation'
import { guideViewer } from '@/app/lib/resellerGuide'
import { Player } from '../Guide'

const questions = [
  ['When does member pricing start?', 'The first ₱249 bottle includes registration at no extra fee. It counts toward ten verified bottles. After activation, the proposed ₱199 price starts with eligible bottle eleven. Check the shop for current prices.'],
  ['Can I sell without sponsoring anyone?', 'Yes. Sponsorship is optional. Buying at ₱199 and selling at ₱249 leaves ₱50 per bottle before expenses. Ten such sales leave ₱500 before expenses.'],
  ['What does activation unlock?', 'You can qualify for sales rewards after activation. Purchases before activation do not earn you retroactive commissions. Registering someone alone earns no commission.'],
  ['How do Team Sales Rewards work?', 'The sponsor chain runs up to five levels. Your own sponsored members are level one, and the members they sponsor are level two. At ₱2 per qualifying bottle, 20 bottles at level one and 30 at level two would give you ₱100 if eligible.'],
  ['How do Product Sales Rewards work?', 'One qualifying product unit on each side makes a pair. With 12 on the left and 8 on the right, you have 8 pairs and 4 unmatched units on the left. At the proposed ₱10 maximum, that is ₱80. At 70% funding, it is ₱56. Remaining units follow the applicable carryover rules.'],
  ['Are rewards guaranteed?', 'No. Only qualifying sales count. Eligibility, available funding and program rules affect payouts. Actual earnings may be zero. Check Earnings Wallet for credited amounts.'],
]

export default async function HowItWorks() {
  if (!await guideViewer()) redirect('/dashboard/reseller')
  return <article className="mx-auto max-w-4xl space-y-6 pb-10">
    <section className="rounded-3xl bg-[#091934] p-4 text-white shadow-lg sm:p-7">
      <p className="text-xs font-bold tracking-widest text-cyan-200">MEMBER GUIDE · 3 MIN · ENGLISH</p>
      <h1 className="my-4 text-2xl font-bold sm:text-3xl">How HIROMA Digital works</h1>
      <Player />
      <p className="mt-4 text-sm text-slate-200">Proposed V2 terms and examples are subject to management approval.</p>
    </section>
    <section className="rounded-3xl bg-white p-5 text-[#0d1b3e] shadow-sm sm:p-7">
      <h2 className="mb-3 text-xl font-bold">Membership and ways to earn</h2>
      {questions.map(([q,a]) => <details key={q} className="group border-t border-slate-100">
        <summary className="flex cursor-pointer items-center justify-between gap-4 py-4 font-semibold">
          {q}<span aria-hidden className="text-xl text-teal-700 group-open:rotate-45">+</span>
        </summary>
        <p className="max-w-prose pb-5 leading-relaxed text-slate-600">{a}</p>
      </details>)}
    </section>
  </article>
}
