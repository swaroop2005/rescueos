import type { Address } from './domain'
import type { Lang } from './language'

// Only a complete, labelled four-line form uses this path. Free-form replies
// are parsed as conversation, including partial address corrections.
const fields = ['line1', 'landmark', 'city', 'pincode'] as const
const labels: Record<Lang, string[]> = {
  en: ['Address', 'Landmark', 'City', 'Pincode'],
  hinglish: ['Pata', 'Landmark', 'Shehar', 'Pincode'],
  hi: ['पता', 'पहचान', 'शहर', 'पिनकोड'],
  ta: ['முகவரி', 'அடையாளம்', 'நகரம்', 'அஞ்சல் குறியீடு'],
}
export function formatAddressForm(a: Partial<Address>, lang: Lang) {
  return fields.map((field, i) => labels[lang][i] + ': ' + (a[field]?.trim() ?? '')).join('\n')
}
export function readAddressForm(raw: string): Address | undefined {
  const lines = raw.split(/\r?\n/u)
  if (lines.length !== 4) return
  const matched = Object.values(labels).some((group) =>
    group.every(
      (label, i) =>
        lines[i]!.slice(0, label.length + 1).toLowerCase() === label.toLowerCase() + ':',
    ),
  )
  if (!matched) return
  const values = lines.map((s) => s.slice(s.indexOf(':') + 1).trim())
  return { line1: values[0]!, landmark: values[1]!, city: values[2]!, pincode: values[3]! }
}
