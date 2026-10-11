import { parsePhoneNumberFromString } from 'libphonenumber-js'

const DEFAULT_REGION = 'AU'

// Converts whatever a person types or a phone book holds into E.164 (+61412345678),
// or null if it is not a valid number. Local numbers are assumed to be Australian.
export function toE164(input: string): string | null {
  let text = (input ?? '').trim()
  if (!text) return null

  // "61412345678" (country code, no plus) would be read as a local number: add the plus.
  const digits = text.replace(/\D/g, '')
  if (!text.startsWith('+') && !text.startsWith('00') && /^61[2-478]\d{8}$/.test(digits)) {
    text = `+${digits}`
  }
  // International dialling prefix from Australia
  if (text.startsWith('0011')) text = `+${text.slice(4)}`

  const parsed = parsePhoneNumberFromString(text, DEFAULT_REGION)
  return parsed && parsed.isValid() ? parsed.number : null
}
