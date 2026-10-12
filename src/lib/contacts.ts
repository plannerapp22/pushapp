import * as Contacts from 'expo-contacts'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { supabase } from './supabase'
import { toE164 } from './phone'
import { hashPhone } from './hash'

const CONTACT_LIST_KEY = '@push:contact_list'
const MATCHED_CONTACTS_KEY = '@push:matched_contact_ids'
const CONTACTS_SYNCED_KEY = '@push:contacts_synced'
const LAST_SYNC_KEY = '@push:contacts_last_sync'
const RESYNC_AFTER_MS = 60 * 60 * 1000 // at most once an hour (the server limits lookups)

// One row per phone-book person, stored on this device only.
// userId is set when that person is on Push (the server told us), otherwise null = "invite".
export type DeviceContact = {
  key: string // E.164 number
  name: string
  phone: string // E.164
  userId: string | null
}

// ─── Core sync ───────────────────────────────────────────────────────────────
// 1. Ask permission  2. Read the phone book  3. Normalise numbers to E.164
// 4. Send only SHA-256 hashes to match_contacts; the server returns registered users
//    and keeps nothing about everyone else  5. Save the list on this device.
export async function syncContacts(): Promise<{
  permissionGranted: boolean
  matchedCount: number
  matchedIds: string[]
}> {
  const { status } = await Contacts.requestPermissionsAsync()
  if (status !== 'granted') {
    return { permissionGranted: false, matchedCount: 0, matchedIds: [] }
  }

  const { data } = await Contacts.getContactsAsync({ fields: [Contacts.Fields.PhoneNumbers] })

  const byPhone = new Map<string, { name: string; phone: string }>()
  for (const contact of data ?? []) {
    for (const ph of contact.phoneNumbers ?? []) {
      const phone = toE164(ph.number ?? '')
      if (phone && !byPhone.has(phone)) {
        byPhone.set(phone, { name: contact.name?.trim() || phone, phone })
      }
    }
  }

  const {
    data: { user },
  } = await supabase.auth.getUser()
  const myPhone = user?.phone ? `+${user.phone.replace(/^\+/, '')}` : null
  if (myPhone) byPhone.delete(myPhone)

  const entries = Array.from(byPhone.values())
  const hashToPhone = new Map(entries.map((e) => [hashPhone(e.phone), e.phone]))
  const hashes = Array.from(hashToPhone.keys())

  const userByPhone = new Map<string, string>()
  const batchSize = 1000 // the server's per-call limit
  for (let i = 0; i < hashes.length; i += batchSize) {
    const { data: matches, error } = await supabase.rpc('match_contacts', {
      p_hashes: hashes.slice(i, i + batchSize),
    })
    if (error) throw error
    for (const m of matches ?? []) {
      const phone = hashToPhone.get(m.phone_hash)
      if (phone) userByPhone.set(phone, m.id)
    }
  }

  const list: DeviceContact[] = entries
    .map((e) => ({ key: e.phone, name: e.name, phone: e.phone, userId: userByPhone.get(e.phone) ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name))
  const matchedIds = list.filter((c) => c.userId).map((c) => c.userId as string)

  await AsyncStorage.setItem(LAST_SYNC_KEY, String(Date.now()))
  await AsyncStorage.setItem(CONTACTS_SYNCED_KEY, 'true')
  await AsyncStorage.setItem(CONTACT_LIST_KEY, JSON.stringify(list))
  await AsyncStorage.setItem(MATCHED_CONTACTS_KEY, JSON.stringify(matchedIds))

  return { permissionGranted: true, matchedCount: matchedIds.length, matchedIds }
}

// ─── Read helpers ─────────────────────────────────────────────────────────────
export async function getDeviceContacts(): Promise<DeviceContact[]> {
  try {
    const raw = await AsyncStorage.getItem(CONTACT_LIST_KEY)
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
    return (await AsyncStorage.getItem(CONTACTS_SYNCED_KEY)) === 'true'
  } catch {
    return false
  }
}

// Quietly refresh the list if it is stale, so friends who just joined show as "on push".
// Only runs when contacts permission was already granted (never prompts).
export async function refreshContactsIfStale(): Promise<void> {
  try {
    if (!(await hasContactsSynced())) return
    const { status } = await Contacts.getPermissionsAsync()
    if (status !== 'granted') return
    const last = Number((await AsyncStorage.getItem(LAST_SYNC_KEY)) ?? 0)
    if (Date.now() - last < RESYNC_AFTER_MS) return
    await syncContacts()
  } catch {
    // best effort: keep showing the saved list
  }
}
