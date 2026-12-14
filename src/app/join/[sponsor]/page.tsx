import {findSponsor} from '@/app/lib/v3Join'
import JoinForm from './JoinForm'

export const dynamic='force-dynamic'
export const metadata={robots:{index:false,follow:false}}

export default async function Join({params}:{params:Promise<{sponsor:string}>}) {
  const sponsor=await findSponsor((await params).sponsor)
  return <main className="min-h-screen bg-[#070f2c] px-4 py-10 text-[#0d2046]">
    <div className="mx-auto max-w-xl">
      <div className="mb-6 text-center text-lg font-bold tracking-[0.25em] text-white">HIROMA DIGITAL</div>
      <section className="rounded-3xl bg-white p-6 shadow-xl sm:p-9">
        {sponsor ? <JoinForm sponsor={sponsor.username}/> : <><h1 className="text-xl font-bold">Referral link unavailable</h1>
          <p>Ask your sponsor for an active membership link.</p></>}
      </section>
    </div>
  </main>
}
