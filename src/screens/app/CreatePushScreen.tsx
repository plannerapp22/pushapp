import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Switch,
  Alert,
  Platform,
} from 'react-native'
import DateTimePicker from '@react-native-community/datetimepicker'
import { SafeAreaView } from 'react-native-safe-area-context'
import { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { supabase } from '../../lib/supabase'
import { colors, fonts, spacing, radius } from '../../lib/theme'
import { getDeviceContacts, hasContactsSynced, type DeviceContact } from '../../lib/contacts'
import { sendPushNotification, getPushTokensForUsers } from '../../lib/notifications'
import { inviteBySms } from '../../lib/invites'
import { respondByOptions, eventChips } from '../../lib/pushTimes'
import type { HomeStackParamList } from '../../types/navigation'

type Props = {
  navigation: NativeStackNavigationProp<HomeStackParamList, 'CreatePush'>
}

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
  const inputRef = useRef<TextInput>(null)

  const now = useMemo(() => new Date(), [])
  const respondOptions = useMemo(() => respondByOptions(now), [now])
  const chips = useMemo(() => eventChips(now), [now])

  useEffect(() => {
    setTimeout(() => inputRef.current?.focus(), 150)
    ;(async () => {
      setContactsSynced(await hasContactsSynced())
      setContacts(await getDeviceContacts())
    })()
  }, [])

  const toggleSelect = (key: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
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
    const chosen = contacts.filter((c) => selected.has(c.key))
    const recipientIds = chosen.filter((c) => c.userId).map((c) => c.userId as string)
    if (recipientIds.length > 0) {
      await supabase.from('push_recipients').insert(
        recipientIds.map((recipientId) => ({ push_id: push.id, recipient_id: recipientId }))
      )
      notifyRecipients({ recipientIds, pushId: push.id, question: question.trim() })
    }

    // People not on Push get a link, sent from this phone's own SMS composer.
    const invitePhones = chosen.filter((c) => !c.userId).map((c) => c.phone)
    if (invitePhones.length > 0) {
      const { data: me } = await supabase.from('profiles').select('display_name').eq('id', user.id).single()
      await inviteBySms({
        phones: invitePhones,
        senderName: me?.display_name ?? null,
        question: question.trim(),
        shareToken: push.share_token,
      })
    }

    setSending(false)
    navigation.goBack()
  }

  // Fetches Expo tokens for each recipient and sends via Expo Push API
  const notifyRecipients = async ({
    recipientIds,
    pushId,
    question,
  }: {
    recipientIds: string[]
    pushId: string
    question: string
  }) => {
    const tokens = await getPushTokensForUsers(recipientIds)
    if (tokens.length === 0) return
    await sendPushNotification({
      to: tokens.map((t) => t.token),
      title: 'new push.',
      body: question,
      data: { pushId },
    })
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

      <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled">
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
          <Text style={styles.sectionLabel}>respond by</Text>
          <View style={styles.chipRow}>
            {respondOptions.map((o) => (
              <Chip key={o.key} label={o.label} active={respondKey === o.key} onPress={() => setRespondKey(o.key)} />
            ))}
          </View>

          <Text style={[styles.sectionLabel, styles.sectionGap]}>when (optional)</Text>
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

          {contacts.length === 0 ? (
            <View style={styles.noContacts}>
              <Text style={styles.noContactsText}>{emptyMessage}</Text>
            </View>
          ) : (
            contacts.map((c) => {
              const isSelected = selected.has(c.key)
              return (
                <TouchableOpacity
                  key={c.key}
                  style={[styles.contactRow, isSelected && styles.contactRowSelected]}
                  onPress={() => toggleSelect(c.key)}
                  activeOpacity={0.7}
                >
                  <View style={[styles.checkbox, isSelected && styles.checkboxSelected]}>
                    {isSelected && <Text style={styles.checkmark}>✓</Text>}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.contactName}>{c.name}</Text>
                    <Text style={styles.contactPhone}>{c.userId ? 'on push' : 'invite'}</Text>
                  </View>
                </TouchableOpacity>
              )
            })
          )}
        </View>
      </ScrollView>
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
})
