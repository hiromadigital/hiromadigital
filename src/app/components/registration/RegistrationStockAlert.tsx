import Link from 'next/link'
import type { RegistrationStockError } from '@/app/lib/registrationStockError'

export default function RegistrationStockAlert({ details }: { details: RegistrationStockError }) {
  return (
    <div role="alert" className="mt-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
      <p className="font-semibold">{details.title}</p>
      <p className="mt-1 text-xs leading-relaxed">{details.error}</p>
      <div className="mt-3 overflow-x-auto rounded-lg border border-amber-200 bg-white">
        <table className="w-full text-left text-xs">
          <caption className="sr-only">Products needed to complete this registration package</caption>
          <thead className="bg-amber-100/60"><tr><th className="p-2 font-medium">Product</th><th className="p-2 text-right font-medium">Needed</th><th className="p-2 text-right font-medium">Available</th><th className="p-2 text-right font-medium">Missing</th></tr></thead>
          <tbody>{details.shortages.map((item, index) => <tr key={`${item.product}-${index}`} className="border-t border-amber-100">
            <td className="p-2 break-words">{item.product}</td><td className="p-2 text-right">{item.required}</td><td className="p-2 text-right">{item.available}</td><td className="p-2 text-right font-semibold">{item.missing}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <p className="mt-2 text-xs">Available stock excludes items reserved for other transactions.</p>
      <Link href="/dashboard/city/inventory" target="_blank" rel="noopener noreferrer" className="mt-3 inline-block text-xs font-semibold underline">Open Inventory in a new tab →</Link>
    </div>
  )
}
