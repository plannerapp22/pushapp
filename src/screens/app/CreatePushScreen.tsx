import React, { useEffect, useRef, useState } from 'react'
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Switch,
  Alert,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { supabase } from '../../lib/supabase'
import { colors, fonts, spacing, radius } from '../../lib/theme'
import { getMatchedContactIds, hasContactsSynced } from '../../lib/contacts'
import { sendPushNotification, getPushTokensForUsers } from '../../lib/notifications'
import type { HomeStackParamList } from '../../types/navigation'

type Props = {
  navigation: NativeStackNavigationProp<HomeStackParamList, 'CreatePush'>
}

type Profile = {
  id: string
  phone: string
  display_name: string | null
}

const MAX_CHARS = 120

export default function CreatePushScreen({ navigation }: Props) {
  const [question, setQuestion] = useState('')
  const [capEnabled, setCapEnabled] = useState(false)
  const [capValue, setCapValue] = useState('5')
  const [expiryEnabled, setExpiryEnabled] = useState(false)
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [sending, setSending] = useState(false)
  const [contactsSynced, setContactsSynced] = useState(false)
  const inputRef = useRef<TextInput>(null)

  useEffect(() => {
    setTimeout(() => inputRef.current?.focus(), 150)
    loadProfiles()
  }, [])

  const loadProfiles = async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) return

    const synced = await hasContactsSynced()
    setContactsSynced(synced)

    if (!synced) {
      // Contacts not yet synced — show empty list with prompt
      setProfiles([])
      return
    }

    const matchedIds = await getMatchedContactIds()

    if (matchedIds.length === 0) {
      // Contacts synced but nobody is on Push yet
      setProfiles([])
      return
    }

    // Only show profiles that exist in the user's contacts
    const { data } = await supabase
      .from('profiles')
      .select('id, phone, display_name')
      .in('id', matchedIds)
      .neq('id', user.id)
      .order('display_name', { ascending: true, nullsFirst: false })

    setProfiles(data ?? [])
  }

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }

  const handleSend = async () => {
    if (!question.trim() || selected.size === 0) return

    setSending(true)
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) {
      setSending(false)
      return
    }

    const expiresAt = expiryEnabled
      ? new Date(Date.now() + 60 * 60 * 1000).toISOString()
      : null
    const cap = capEnabled ? parseInt(capValue, 10) || null : null

    const { data: push, error } = await supabase
      .from('pushes')
      .insert({
        creator_id: user.id,
        question: question.trim(),
        cap,
        expires_at: expiresAt,
        chat_started: false,
      })
      .select()
      .single()

    if (error || !push) {
      Alert.alert('Error', 'Failed to send push. Try again.')
      setSending(false)
      return
    }

    const recipientIds = Array.from(selected)
    const recipientRows = recipientIds.map((recipientId) => ({
      push_id: push.id,
      recipient_id: recipientId,
      response: null,
    }))

    await supabase.from('push_recipients').insert(recipientRows)

    // Send push notifications — fire and forget, non-blocking
    notifyRecipients({ recipientIds, pushId: push.id, question: question.trim() })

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

  const canSend = question.trim().length > 0 && selected.size > 0 && !sending

  const emptyMessage = !contactsSynced
    ? 'sync contacts in profile to find people'
    : 'none of your contacts are on push yet.'

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} activeOpacity={0.6}>
          <Text style={styles.cancel}>cancel</Text>
        </TouchableOpacity>
        <Text style={styles.title}>new push.</Text>
        <TouchableOpacity
          onPress={handleSend}
          disabled={!canSend}
          activeOpacity={0.8}
        >
          <Text style={[styles.send, !canSend && styles.sendDisabled]}>
            {sending ? 'sending...' : 'send →'}
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled">
        {/* Question input */}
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

        {/* Options */}
        <View style={styles.optionSection}>
          <Text style={styles.sectionLabel}>options</Text>

          <View style={styles.optionRow}>
            <View style={styles.optionLeft}>
              <Text style={styles.optionTitle}>expire in 1 hour</Text>
              <Text style={styles.optionSub}>push closes automatically</Text>
            </View>
            <Switch
              value={expiryEnabled}
              onValueChange={setExpiryEnabled}
              trackColor={{ false: colors.dim, true: colors.accent }}
              thumbColor={colors.white}
              ios_backgroundColor={colors.dim}
            />
          </View>

          <View style={[styles.optionRow, styles.optionRowLast]}>
            <View style={styles.optionLeft}>
              <Text style={styles.optionTitle}>cap responses</Text>
              <Text style={styles.optionSub}>lock after N yes responses</Text>
            </View>
            <View style={styles.capRight}>
              {capEnabled && (
                <TextInput
                  style={styles.capInput}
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

        {/* Recipient picker */}
        <View style={styles.recipientSection}>
          <Text style={styles.sectionLabel}>
            to{selected.size > 0 ? ` · ${selected.size} selected` : ''}
          </Text>

          {profiles.length === 0 ? (
            <View style={styles.noContacts}>
              <Text style={styles.noContactsText}>{emptyMessage}</Text>
            </View>
          ) : (
            profiles.map((p) => {
              const isSelected = selected.has(p.id)
              return (
                <TouchableOpacity
                  key={p.id}
                  style={[styles.contactRow, isSelected && styles.contactRowSelected]}
                  onPress={() => toggleSelect(p.id)}
                  activeOpacity={0.7}
                >
                  <View style={[styles.checkbox, isSelected && styles.checkboxSelected]}>
                    {isSelected && <Text style={styles.checkmark}>✓</Text>}
                  </View>
                  <View>
                    {p.display_name ? (
                      <>
                        <Text style={styles.contactName}>{p.display_name}</Text>
                        <Text style={styles.contactPhone}>{p.phone}</Text>
                      </>
                    ) : (
                      <Text style={styles.contactName}>{p.phone}</Text>
                    )}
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
})
