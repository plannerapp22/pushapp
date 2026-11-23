import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  SectionList,
  Switch,
  Alert,
  Platform,
} from 'react-native'
import DateTimePicker from '@react-native-community/datetimepicker'
import { SafeAreaView } from 'react-native-safe-area-context'
import { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { supabase } from '../../lib/supabase'
import { colors, fonts, spacing, radius } from '../../lib/theme'
import { getDeviceContacts, hasContactsSynced, refreshContactsIfStale, type DeviceContact } from '../../lib/contacts'
import { hashPhone } from '../../lib/hash'
import { inviteBySms } from '../../lib/invites'
import { respondByOptions, eventChips } from '../../lib/pushTimes'
import { buildSections, type PickerContact } from '../../lib/contactSections'
import { addRecents, topRecents, type RecentEntry } from '../../lib/recentRecipients'
import { toE164 } from '../../lib/phone'
import AsyncStorage from '@react-native-async-storage/async-storage'
import type { HomeStackParamList } from '../../types/navigation'

type Props = {
  navigation: NativeStackNavigationProp<HomeStackParamList, 'CreatePush'>
}

const RECENT_KEY = '@push:recent_recipients'
const ROW_H = 56
const SECTION_H = 32
const INVITE_HEADING_H = 34
const MAX_CHARS = 120
const MAX_PLACE = 200

const formatWhen = (d: Date) =>
  d.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

export default function CreatePushScreen({ navigation }: Props) {
  const [question, setQuestion] = useState('')
  const [respondKey, setRespondKey] = useState('24h')
  const [eventAt, setEventAt] = useState<Date | null>(null)
  const [showPicker, setShowPicker] = useState(false)
  const [place, setPlace] = useState('')
  const [capEnabled, setCapEnabled] = useState(false)
  const [capValue, setCapValue] = useState('5')
  const [contacts, setContacts] = useState<DeviceContact[]>([])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [sending, setSending] = useState(false)
  const [contactsSynced, setContactsSynced] = useState(false)
  const [query, setQuery] = useState('')
  const [recentEntries, setRecentEntries] = useState<RecentEntry[]>([])
  const [extras, setExtras] = useState<Record<string, PickerContact>>({}) // chosen people not in the phone book
  const [headerH, setHeaderH] = useState(0)
  const inputRef = useRef<TextInput>(null)
  const listRef = useRef<SectionList<PickerContact>>(null)

  const now = useMemo(() => new Date(), [])
  const respondOptions = useMemo(() => respondByOptions(now), [now])
  const chips = useMemo(() => eventChips(now), [now])

  useEffect(() => {
    setTimeout(() => inputRef.current?.focus(), 150)
    ;(async () => {
      setContactsSynced(await hasContactsSynced())
      setContacts(await getDeviceContacts())
      await refreshContactsIfStale()
      setContacts(await getDeviceContacts())
      try {
        const raw = JSON.parse((await AsyncStorage.getItem(RECENT_KEY)) ?? '[]')
        if (Array.isArray(raw) && raw.every((e) => e && typeof e === 'object' && e.contact)) setRecentEntries(raw)
      } catch {}
    })()
  }, [])

  const toggleSelect = (c: PickerContact) => {
    if (!contacts.some((x) => x.key === c.key)) setExtras((prev) => ({ ...prev, [c.key]: c }))
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(c.key)) next.delete(c.key)
      else next.add(c.key)
      return next
    })
  }

  const capNumber = parseInt(capValue, 10)
  const capValid = !capEnabled || (Number.isFinite(capNumber) && capNumber >= 2)
  const canSend = question.trim().length > 0 && selected.size > 0 && capValid && !sending

  const handleSend = async () => {
    if (!canSend) return

    setSending(true)
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) {
      setSending(false)
      return
    }

    const respondBy = (respondOptions.find((o) => o.key === respondKey) ?? respondOptions[0]).at

    const { data: push, error } = await supabase
      .from('pushes')
      .insert({
        creator_id: user.id,
        question: question.trim(),
        cap: capEnabled ? capNumber : null,
        expires_at: respondBy.toISOString(),
        event_at: eventAt ? eventAt.toISOString() : null,
        place: place.trim() || null,
      })
      .select()
      .single()

    if (error || !push) {
      Alert.alert('Error', 'Failed to send push. Try again.')
      setSending(false)
      return
    }

    // People already on Push get the push directly; the others are invited by link (Invites step).
    const chosen: PickerContact[] = [...contacts, ...Object.values(extras)].filter((c, i, all) => selected.has(c.key) && all.findIndex((x) => x.key === c.key) === i)
    const recipientIds = chosen.filter((c) => c.userId).map((c) => c.userId as string)
    if (recipientIds.length > 0) {
      await supabase.from('push_recipients').insert(
        recipientIds.map((recipientId) => ({ push_id: push.id, recipient_id: recipientId }))
      )
    }

    // People not on Push get a link, sent from this phone's own SMS composer.
    // The push is already saved, so a problem here must never leave the screen stuck.
    const invitePhones = chosen.filter((c) => !c.userId).map((c) => c.phone)
    if (invitePhones.length > 0) {
      try {
        // So the push is waiting for them when they sign up (only scrambled numbers are stored).
        await supabase.rpc('invite_phones', { p_push: push.id, p_hashes: invitePhones.map(hashPhone) })
        const { data: me } = await supabase.from('profiles').select('display_name').eq('id', user.id).maybeSingle()
        await inviteBySms({
          phones: invitePhones,
          senderName: me?.display_name ?? null,
          question: question.trim(),
          shareToken: push.share_token,
        })
      } catch {
        Alert.alert('Push sent', 'The invite message could not be opened. You can share the link from the push screen.')
      }
    }

    // Remember who was asked, so they show first next time.
    try {
      await AsyncStorage.setItem(RECENT_KEY, JSON.stringify(addRecents(recentEntries, chosen, Date.now())))
    } catch {}

    setSending(false)
    navigation.goBack()
  }

  // A phone number typed into the search box can be added even if it is not in the phone book.
  const manual = useMemo<PickerContact | null>(() => {
    if (query.replace(/\D/g, '').length < 8) return null
    const e164 = toE164(query)
    return e164 ? { key: e164, name: e164, phone: e164, userId: null } : null
  }, [query])
  const recents = useMemo(() => topRecents(recentEntries, contacts, 5), [recentEntries, contacts])
  const { sections, letters } = useMemo(() => buildSections(contacts, recents, query, manual), [contacts, recents, query, manual])

  // Jump to a letter: rows and headers have fixed heights, so the position can be computed.
  const jumpTo = (letter: string) => {
    let y = headerH
    for (const sec of sections) {
      if (sec.title === letter) break
      y += SECTION_H + (sec.firstInvite ? INVITE_HEADING_H : 0) + sec.data.length * ROW_H
    }
    listRef.current?.getScrollResponder()?.scrollTo({ y, animated: false })
  }

  const emptyMessage = !contactsSynced
    ? 'sync contacts in profile to find people'
    : 'no contacts found on this phone.'

  const Chip = ({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) => (
    <TouchableOpacity
      style={[styles.chip, active && styles.chipActive]}
      onPress={onPress}
      activeOpacity={0.7}
    >
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    </TouchableOpacity>
  )

  const form = (
    <View onLayout={(e) => setHeaderH(e.nativeEvent.layout.height)}>
      <View style={styles.section}>
        <TextInput
          ref={inputRef}
          style={styles.questionInput}
          value={question}
          onChangeText={(t) => setQuestion(t.slice(0, MAX_CHARS))}
          placeholder="ask something..."
          placeholderTextColor={colors.subtle}
          multiline
          maxLength={MAX_CHARS}
          returnKeyType="done"
          blurOnSubmit
        />
        <Text style={styles.charCount}>
          {question.length}/{MAX_CHARS}
        </Text>
      </View>

      <View style={styles.optionSection}>
        <Text style={styles.sectionLabel}>when (optional)</Text>
        <View style={styles.chipRow}>
          {chips.map((c) => (
            <Chip
              key={c.key}
              label={c.label}
              active={eventAt?.getTime() === c.at.getTime()}
              onPress={() => setEventAt(eventAt?.getTime() === c.at.getTime() ? null : c.at)}
            />
          ))}
          <Chip label="pick a time" active={false} onPress={() => setShowPicker(true)} />
        </View>
        {eventAt && (
          <TouchableOpacity onPress={() => setEventAt(null)} activeOpacity={0.7}>
            <Text style={styles.whenText}>{formatWhen(eventAt)}  ✕</Text>
          </TouchableOpacity>
        )}
        {showPicker && (
          <DateTimePicker
            value={eventAt ?? now}
            mode="datetime"
            minimumDate={now}
            display={Platform.OS === 'ios' ? 'inline' : 'default'}
            themeVariant="dark"
            onChange={(_, d) => {
              if (Platform.OS !== 'ios') setShowPicker(false)
              if (d) setEventAt(d)
            }}
          />
        )}
        {showPicker && Platform.OS === 'ios' && (
          <TouchableOpacity onPress={() => setShowPicker(false)} activeOpacity={0.7}>
            <Text style={styles.whenText}>done</Text>
          </TouchableOpacity>
        )}

        <Text style={[styles.sectionLabel, styles.sectionGap]}>respond by</Text>
        <View style={styles.chipRow}>
          {respondOptions.map((o) => (
            <Chip key={o.key} label={o.label} active={respondKey === o.key} onPress={() => setRespondKey(o.key)} />
          ))}
        </View>

        <Text style={[styles.sectionLabel, styles.sectionGap]}>where (optional)</Text>
        <TextInput
          style={styles.placeInput}
          value={place}
          onChangeText={(t) => setPlace(t.slice(0, MAX_PLACE))}
          placeholder="e.g. the local"
          placeholderTextColor={colors.subtle}
          returnKeyType="done"
        />

        <View style={[styles.optionRow, styles.optionRowLast, styles.sectionGap]}>
          <View style={styles.optionLeft}>
            <Text style={styles.optionTitle}>limit spots</Text>
            <Text style={styles.optionSub}>max people going, including you</Text>
          </View>
          <View style={styles.capRight}>
            {capEnabled && (
              <TextInput
                style={[styles.capInput, !capValid && styles.capInvalid]}
                value={capValue}
                onChangeText={(t) => setCapValue(t.replace(/\D/g, '').slice(0, 3))}
                keyboardType="number-pad"
                maxLength={3}
              />
            )}
            <Switch
              value={capEnabled}
              onValueChange={setCapEnabled}
              trackColor={{ false: colors.dim, true: colors.accent }}
              thumbColor={colors.white}
              ios_backgroundColor={colors.dim}
            />
          </View>
        </View>
      </View>

      <View style={styles.recipientSection}>
        <Text style={styles.sectionLabel}>
          to{selected.size > 0 ? ` · ${selected.size} selected` : ''}
        </Text>
        <TextInput
          style={styles.searchInput}
          value={query}
          onChangeText={setQuery}
          placeholder="search, or type a phone number"
          placeholderTextColor={colors.subtle}
          autoCorrect={false}
          clearButtonMode="while-editing"
        />
      </View>
    </View>
  )

  const sectionTitle: Record<string, string> = { recent: 'frequent', 'on push': 'on push', 'add number': 'add this number' }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} activeOpacity={0.6}>
          <Text style={styles.cancel}>cancel</Text>
        </TouchableOpacity>
        <Text style={styles.title}>new push.</Text>
        <TouchableOpacity onPress={handleSend} disabled={!canSend} activeOpacity={0.8}>
          <Text style={[styles.send, !canSend && styles.sendDisabled]}>
            {sending ? 'sending...' : 'send →'}
          </Text>
        </TouchableOpacity>
      </View>

      <View style={{ flex: 1 }}>
        <SectionList
          ref={listRef}
          style={styles.scroll}
          sections={sections}
          keyExtractor={(c, i) => `${c.key}-${i}`}
          keyboardShouldPersistTaps="handled"
          stickySectionHeadersEnabled={false}
          ListHeaderComponent={form}
          ListEmptyComponent={
            <View style={styles.noContacts}>
              <Text style={styles.noContactsText}>{query ? 'no matches.' : emptyMessage}</Text>
            </View>
          }
          renderSectionHeader={({ section }) => (
            <View>
              {section.firstInvite && (
                <View style={styles.inviteHeading}>
                  <Text style={styles.sectionLabel}>invite to push</Text>
                </View>
              )}
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionHeaderText}>{sectionTitle[section.title] ?? section.title}</Text>
              </View>
            </View>
          )}
          renderItem={({ item: c }) => {
            const isSelected = selected.has(c.key)
            return (
              <TouchableOpacity
                style={[styles.pickRow, isSelected && styles.contactRowSelected]}
                onPress={() => toggleSelect(c)}
                activeOpacity={0.7}
              >
                <View style={[styles.checkbox, isSelected && styles.checkboxSelected]}>
                  {isSelected && <Text style={styles.checkmark}>✓</Text>}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.contactName} numberOfLines={1}>{c.name}</Text>
                  <Text style={styles.contactPhone}>{c.userId ? 'on push' : 'invite'}</Text>
                </View>
              </TouchableOpacity>
            )
          }}
        />
        {letters.length > 1 && (
          <View style={styles.indexBar} pointerEvents="box-none">
            {letters.map((l) => (
              <TouchableOpacity key={l} onPress={() => jumpTo(l)} hitSlop={{ left: 12, right: 8 }}>
                <Text style={styles.indexLetter}>{l}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}
      </View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.black,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  cancel: {
    fontFamily: fonts.mono,
    fontSize: 11,
    color: colors.muted,
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  title: {
    fontFamily: fonts.monoBold,
    fontSize: 15,
    color: colors.white,
    letterSpacing: -0.3,
  },
  send: {
    fontFamily: fonts.monoBold,
    fontSize: 11,
    color: colors.accent,
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  sendDisabled: {
    color: colors.subtle,
  },
  scroll: {
    flex: 1,
  },
  section: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xl,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  questionInput: {
    fontFamily: fonts.monoBold,
    fontSize: 20,
    color: colors.white,
    letterSpacing: -0.5,
    lineHeight: 28,
    minHeight: 80,
    textAlignVertical: 'top',
  },
  charCount: {
    fontFamily: fonts.mono,
    fontSize: 9,
    color: colors.subtle,
    letterSpacing: 1,
    marginTop: spacing.sm,
    textAlign: 'right',
  },
  optionSection: {
    paddingTop: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  sectionLabel: {
    fontFamily: fonts.mono,
    fontSize: 9,
    color: colors.muted,
    letterSpacing: 2,
    textTransform: 'uppercase',
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.sm,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  optionRowLast: {
    marginBottom: 0,
  },
  optionLeft: {
    flex: 1,
    marginRight: spacing.lg,
  },
  optionTitle: {
    fontFamily: fonts.mono,
    fontSize: 13,
    color: colors.white,
    letterSpacing: -0.2,
  },
  optionSub: {
    fontFamily: fonts.mono,
    fontSize: 10,
    color: colors.muted,
    marginTop: 2,
  },
  capRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  capInput: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    fontFamily: fonts.monoBold,
    fontSize: 14,
    color: colors.white,
    textAlign: 'center',
    width: 48,
  },
  recipientSection: {
    paddingTop: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  noContacts: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xl,
  },
  noContactsText: {
    fontFamily: fonts.mono,
    fontSize: 10,
    color: colors.subtle,
    letterSpacing: 1.5,
    textTransform: 'uppercase',
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    gap: spacing.md,
  },
  contactRowSelected: {
    backgroundColor: colors.surface,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.subtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxSelected: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  checkmark: {
    fontFamily: fonts.monoBold,
    fontSize: 12,
    color: colors.black,
    lineHeight: 16,
  },
  contactName: {
    fontFamily: fonts.mono,
    fontSize: 13,
    color: colors.white,
    letterSpacing: -0.2,
  },
  contactPhone: {
    fontFamily: fonts.mono,
    fontSize: 10,
    color: colors.muted,
    marginTop: 2,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: spacing.sm,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  chipText: {
    fontFamily: fonts.mono,
    fontSize: 12,
    color: colors.muted,
  },
  chipTextActive: {
    color: colors.black,
  },
  sectionGap: {
    marginTop: spacing.lg,
  },
  whenText: {
    fontFamily: fonts.mono,
    fontSize: 12,
    color: colors.accent,
    marginTop: spacing.sm,
  },
  placeInput: {
    fontFamily: fonts.mono,
    fontSize: 14,
    color: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingVertical: 8,
    marginTop: spacing.sm,
  },
  capInvalid: {
    borderColor: '#ff5c5c',
  },
  searchInput: {
    fontFamily: fonts.mono,
    fontSize: 14,
    color: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: spacing.sm,
  },
  inviteHeading: {
    height: INVITE_HEADING_H,
    justifyContent: 'flex-end',
    paddingHorizontal: spacing.lg,
  },
  sectionHeader: {
    height: SECTION_H,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.black,
  },
  sectionHeaderText: {
    fontFamily: fonts.monoBold,
    fontSize: 12,
    color: colors.accent,
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  pickRow: {
    height: ROW_H,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: spacing.lg,
  },
  indexBar: {
    position: 'absolute',
    right: 2,
    top: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 8,
  },
  indexLetter: {
    fontFamily: fonts.monoBold,
    fontSize: 10,
    color: colors.accent,
    paddingVertical: 1.5,
    paddingHorizontal: 4,
  },
})
