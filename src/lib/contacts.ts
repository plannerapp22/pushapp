import * as Contacts from 'expo-contacts'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { supabase } from './supabase'
import { toE164 } from './phone'
import { hashPhone } from './hash'

const MATCHED_CONTACTS_KEY = '@push:matched_contact_ids'
const MATCHED_PROFILES_KEY = '@push:matched_contact_profiles'
const CONTACTS_SYNCED_KEY = '@push:contacts_synced'

// ─── Core sync ───────────────────────────────────────────────────────────────
// 1. Request permission
// 2. Read all contacts from device
// 3. Normalise phone numbers
// 4. Send hashes to match_contacts (server returns matches only)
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
      const normalised = toE164(ph.number ?? '')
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

  // Send only SHA-256 hashes (never raw numbers). The server returns registered matches
  // and discards everything else. Batches of 1000 are the server's per-call limit.
  const hashes = phones.filter((p) => p !== user?.phone && `+${user?.phone}` !== p).map(hashPhone)
  const batchSize = 1000
  const allMatches: { id: string; display_name: string | null }[] = []

  for (let i = 0; i < hashes.length; i += batchSize) {
    const { data: matches, error } = await supabase.rpc('match_contacts', {
      p_hashes: hashes.slice(i, i + batchSize),
    })
    if (error) throw error
    if (matches) allMatches.push(...matches)
  }

  const matchedIds = allMatches.map((m) => m.id)

  // Persist to AsyncStorage
  await AsyncStorage.setItem(CONTACTS_SYNCED_KEY, 'true')
  await AsyncStorage.setItem(MATCHED_CONTACTS_KEY, JSON.stringify(matchedIds))
  await AsyncStorage.setItem(MATCHED_PROFILES_KEY, JSON.stringify(allMatches))

  return { permissionGranted: true, matchedCount: matchedIds.length, matchedIds }
}

// ─── Read helpers ─────────────────────────────────────────────────────────────
// Matched contacts as returned by the server (id + name). Profiles of non-participants are
// not readable directly, so this is the only source of names before a push is shared.
export async function getMatchedContacts(): Promise<{ id: string; display_name: string | null }[]> {
  try {
    const raw = await AsyncStorage.getItem(MATCHED_PROFILES_KEY)
    return raw ? JSON.parse(raw) : []
  } catch {
    return []
  }
}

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
