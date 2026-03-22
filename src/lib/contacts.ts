import * as Contacts from 'expo-contacts'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { supabase } from './supabase'

const MATCHED_CONTACTS_KEY = '@push:matched_contact_ids'
const CONTACTS_SYNCED_KEY = '@push:contacts_synced'

// ─── Phone normalisation ─────────────────────────────────────────────────────
// Converts whatever format the phone book gives us into E164 (+XXXXXXXXXXX).
// Assumes Australia (+61) as the default country for local numbers.
// Expand this list as you add more countries.
function normalizePhone(raw: string): string | null {
  // Strip everything except digits and a leading +
  let cleaned = raw.replace(/[^\d+]/g, '').trim()
  if (!cleaned) return null

  if (cleaned.startsWith('+')) {
    // Already has country code — keep as-is, but must have enough digits
    return cleaned.length >= 8 ? cleaned : null
  }

  // Australian local mobile: 04XX XXX XXX → strip leading 0, prepend +61
  if (cleaned.startsWith('0') && cleaned.length === 10) {
    return `+61${cleaned.slice(1)}`
  }

  // 9-digit number without leading 0 (e.g. stored as 4XXXXXXXX)
  if (cleaned.length === 9) {
    return `+61${cleaned}`
  }

  return null
}

// ─── Core sync ───────────────────────────────────────────────────────────────
// 1. Request permission
// 2. Read all contacts from device
// 3. Normalise phone numbers
// 4. Query Supabase for matching profiles
// 5. Persist matched user IDs in AsyncStorage
export async function syncContacts(): Promise<{
  permissionGranted: boolean
  matchedCount: number
  matchedIds: string[]
}> {
  // Request permission
  const { status } = await Contacts.requestPermissionsAsync()
  if (status !== 'granted') {
    return { permissionGranted: false, matchedCount: 0, matchedIds: [] }
  }

  // Read contacts (only phone fields needed)
  const { data } = await Contacts.getContactsAsync({
    fields: [Contacts.Fields.PhoneNumbers],
  })

  if (!data || data.length === 0) {
    await AsyncStorage.setItem(CONTACTS_SYNCED_KEY, 'true')
    await AsyncStorage.setItem(MATCHED_CONTACTS_KEY, JSON.stringify([]))
    return { permissionGranted: true, matchedCount: 0, matchedIds: [] }
  }

  // Collect and deduplicate normalised phone numbers
  const phoneSet = new Set<string>()
  for (const contact of data) {
    for (const ph of contact.phoneNumbers ?? []) {
      const normalised = normalizePhone(ph.number ?? '')
      if (normalised) phoneSet.add(normalised)
    }
  }

  const phones = Array.from(phoneSet)
  if (phones.length === 0) {
    await AsyncStorage.setItem(CONTACTS_SYNCED_KEY, 'true')
    await AsyncStorage.setItem(MATCHED_CONTACTS_KEY, JSON.stringify([]))
    return { permissionGranted: true, matchedCount: 0, matchedIds: [] }
  }

  // Exclude current user's own number
  const {
    data: { user },
  } = await supabase.auth.getUser()

  // Query Supabase in batches of 100 to stay within URL length limits
  const batchSize = 100
  const allMatches: { id: string }[] = []

  for (let i = 0; i < phones.length; i += batchSize) {
    const batch = phones.slice(i, i + batchSize)
    const { data: matches } = await supabase
      .from('profiles')
      .select('id')
      .in('phone', batch)
      .neq('id', user?.id ?? '')

    if (matches) allMatches.push(...matches)
  }

  const matchedIds = allMatches.map((m) => m.id)

  // Persist to AsyncStorage
  await AsyncStorage.setItem(CONTACTS_SYNCED_KEY, 'true')
  await AsyncStorage.setItem(MATCHED_CONTACTS_KEY, JSON.stringify(matchedIds))

  return { permissionGranted: true, matchedCount: matchedIds.length, matchedIds }
}

// ─── Read helpers ─────────────────────────────────────────────────────────────
export async function getMatchedContactIds(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(MATCHED_CONTACTS_KEY)
    return raw ? JSON.parse(raw) : []
  } catch {
    return []
  }
}

export async function hasContactsSynced(): Promise<boolean> {
  try {
    const val = await AsyncStorage.getItem(CONTACTS_SYNCED_KEY)
    return val === 'true'
  } catch {
    return false
  }
}

// ─── Update matched IDs (called after a new user joins) ───────────────────────
// Not needed for MVP — sync is manual (on login or profile screen).
