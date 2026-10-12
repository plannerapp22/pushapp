import React, { useCallback, useEffect, useState } from 'react'
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  FlatList,
  Alert,
  TextInput,
  Platform,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { RouteProp } from '@react-navigation/native'
import { supabase } from '../../lib/supabase'
import DateTimePicker from '@react-native-community/datetimepicker'
import { shareInvite } from '../../lib/invites'
import { eventChips } from '../../lib/pushTimes'
import { colors, fonts, spacing, radius } from '../../lib/theme'
import { sendPushNotification, getPushTokensForUsers } from '../../lib/notifications'
import type { HomeStackParamList } from '../../types/navigation'

type Props = {
  navigation: NativeStackNavigationProp<HomeStackParamList, 'PushDetail'>
  route: RouteProp<HomeStackParamList, 'PushDetail'>
}

type Recipient = {
  id: string
  recipient_id: string
  response: boolean | null
  responded_at: string | null
  profile: { phone: string; display_name: string | null }
}

type Responses = {
  going: number // Yes count including the organiser
  yes: { id: string; name: string }[]
  no: { id: string; name: string }[] | null // organiser only
  pending: number
}

type PushData = {
  id: string
  creator_id: string
  question: string
  cap: number | null
  expires_at: string | null
  event_at: string | null
  place: string | null
  status: 'active' | 'cancelled'
  share_token: string
  chat_started: boolean
  created_at: string
  creator: { phone: string; display_name: string | null }
  push_recipients: Recipient[]
}

const ANSWER_ERRORS: Record<string, string> = {
  full: 'All the spots are taken, so you cannot say yes. You can still say no.',
  expired: 'The respond-by time has passed.',
  cancelled: 'The organiser cancelled this push.',
  not_invited: 'You were not invited to this push.',
}

function isExpired(expiresAt: string | null): boolean {
  if (!expiresAt) return false
  return new Date(expiresAt) < new Date()
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const m = Math.floor(diff / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

const whenWhere = (push: PushData) =>
  [
    push.event_at
      ? new Date(push.event_at).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
      : null,
    push.place,
  ]
    .filter(Boolean)
    .join(' · ')

function EditPanel({
  push,
  onSave,
  onCancelPush,
  busy,
}: {
  push: PushData
  onSave: (eventAt: Date | null, place: string) => void
  onCancelPush: () => void
  busy: boolean
}) {
  const [open, setOpen] = useState(false)
  const [eventAt, setEventAt] = useState<Date | null>(push.event_at ? new Date(push.event_at) : null)
  const [place, setPlace] = useState(push.place ?? '')
  const [showPicker, setShowPicker] = useState(false)
  const now = new Date()

  if (push.status === 'cancelled') return null
  if (!open) {
    return (
      <View style={{ flexDirection: 'row', gap: 16, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
        <TouchableOpacity onPress={() => setOpen(true)}>
          <Text style={styles.recipientResponse}>edit time / place</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => shareInvite({ senderName: null, question: push.question, shareToken: push.share_token })}>
          <Text style={styles.recipientResponse}>share link</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={onCancelPush} disabled={busy}>
          <Text style={[styles.recipientResponse, { color: '#ff5c5c' }]}>cancel push</Text>
        </TouchableOpacity>
      </View>
    )
  }
  return (
    <View style={{ paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, gap: 10 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {eventChips(now).map((c) => (
          <TouchableOpacity key={c.key} onPress={() => setEventAt(c.at)}>
            <Text style={styles.recipientResponse}>[{c.label}]</Text>
          </TouchableOpacity>
        ))}
        <TouchableOpacity onPress={() => setShowPicker(true)}>
          <Text style={styles.recipientResponse}>[pick a time]</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setEventAt(null)}>
          <Text style={styles.recipientResponse}>[no time]</Text>
        </TouchableOpacity>
      </View>
      <Text style={styles.recipientName}>{eventAt ? eventAt.toLocaleString() : 'no time set'}</Text>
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
      <TextInput
        style={[styles.recipientName, { borderBottomWidth: 1, borderBottomColor: colors.border, paddingVertical: 6 }]}
        value={place}
        onChangeText={(t) => setPlace(t.slice(0, 200))}
        placeholder="place"
        placeholderTextColor={colors.subtle}
      />
      <View style={{ flexDirection: 'row', gap: 16 }}>
        <TouchableOpacity onPress={() => { setOpen(false); onSave(eventAt, place) }} disabled={busy}>
          <Text style={styles.recipientResponse}>save</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setOpen(false)}>
          <Text style={styles.recipientResponse}>close</Text>
        </TouchableOpacity>
      </View>
    </View>
  )
}

// ─── Sender view ────────────────────────────────────────────────────────────

function SenderView({
  push,
  responses,
  onOpenChat,
  onSaveEdit,
  onCancelPush,
  loading,
  navigation,
}: {
  push: PushData
  responses: Responses | null
  onOpenChat: () => void
  onSaveEdit: (eventAt: Date | null, place: string) => void
  onCancelPush: () => void
  loading: boolean
  navigation: Props['navigation']
}) {
  const yesList = responses?.yes ?? []
  const noList = responses?.no ?? []
  const yesCount = yesList.length
  const noCount = noList.length
  const pendingCount = responses?.pending ?? 0
  const rows = [
    ...yesList.map((r) => ({ ...r, response: true })),
    ...noList.map((r) => ({ ...r, response: false })),
  ]
  const expired = isExpired(push.expires_at)
  const capped = push.cap !== null && (responses?.going ?? 1) >= push.cap

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} activeOpacity={0.6}>
          <Text style={styles.back}>←</Text>
        </TouchableOpacity>
        <Text style={styles.headerSub}>{timeAgo(push.created_at)}</Text>
      </View>

      <FlatList
        data={rows}
        keyExtractor={(r) => r.id}
        ListHeaderComponent={() => (
          <>
            <View style={styles.questionBlock}>
              {(expired || capped || push.status === 'cancelled') && (
                <View style={styles.statusBadge}>
                  <Text style={styles.statusBadgeText}>
                    {push.status === 'cancelled' ? 'cancelled' : expired ? 'expired' : 'capped'}
                  </Text>
                </View>
              )}
              <Text style={styles.questionText}>{push.question}</Text>
              {whenWhere(push) !== '' && <Text style={styles.sentBy}>{whenWhere(push)}</Text>}
              <EditPanel push={push} onSave={onSaveEdit} onCancelPush={onCancelPush} busy={loading} />
              <View style={styles.statsRow}>
                <View style={styles.stat}>
                  <Text style={styles.statNum}>{yesCount}</Text>
                  <Text style={styles.statLabel}>yes</Text>
                </View>
                <View style={styles.statDivider} />
                <View style={styles.stat}>
                  <Text style={styles.statNum}>{noCount}</Text>
                  <Text style={styles.statLabel}>no</Text>
                </View>
                <View style={styles.statDivider} />
                <View style={styles.stat}>
                  <Text style={styles.statNum}>{pendingCount}</Text>
                  <Text style={styles.statLabel}>pending</Text>
                </View>
              </View>
            </View>
            <Text style={styles.listLabel}>responses</Text>
          </>
        )}
        renderItem={({ item: r }) => (
          <View style={styles.recipientRow}>
            <Text style={styles.recipientName}>{r.name}</Text>
            <Text
              style={[styles.recipientResponse, { color: r.response ? colors.accent : colors.muted }]}
            >
              {r.response ? 'yes' : 'no'}
            </Text>
          </View>
        )}
        ListFooterComponent={() =>
          push.chat_started ? (
            <View style={styles.chatButtonWrapper}>
              <TouchableOpacity
                style={styles.chatButton}
                onPress={onOpenChat}
                disabled={loading}
                activeOpacity={0.85}
              >
                <Text style={styles.chatButtonText}>{loading ? 'loading...' : 'open chat →'}</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <Text style={styles.sentBy}>chat opens when the first person says yes.</Text>
          )
        }
        contentContainerStyle={styles.listContent}
      />
    </SafeAreaView>
  )
}

// ─── Recipient view ──────────────────────────────────────────────────────────

function RecipientView({
  push,
  myRecipientRow,
  responses,
  onRespond,
  onOpenChat,
  loading,
  navigation,
}: {
  push: PushData
  myRecipientRow: Recipient
  responses: Responses | null
  onRespond: (response: boolean) => void
  onOpenChat: () => void
  loading: boolean
  navigation: Props['navigation']
}) {
  const senderName =
    push.creator?.display_name || push.creator?.phone || 'someone'
  const myResponse = myRecipientRow.response
  const expired = isExpired(push.expires_at)
  const full = push.cap !== null && (responses?.going ?? 1) >= push.cap && myResponse !== true

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} activeOpacity={0.6}>
          <Text style={styles.back}>←</Text>
        </TouchableOpacity>
        <Text style={styles.headerSub}>from {senderName}</Text>
      </View>

      <View style={styles.questionBlock}>
        <Text style={styles.questionText}>{push.question}</Text>
        <Text style={styles.sentBy}>{timeAgo(push.created_at)}</Text>
        {whenWhere(push) !== '' && <Text style={styles.sentBy}>{whenWhere(push)}</Text>}
        {push.status === 'cancelled' && <Text style={styles.expiredNote}>cancelled by the organiser.</Text>}
        {responses && (
          <Text style={styles.sentBy}>
            {responses.yes.length > 0 ? `going: ${responses.yes.map((y) => y.name).join(', ')}` : 'nobody has said yes yet'}
            {responses.pending > 0 ? ` · ${responses.pending} yet to answer` : ''}
          </Text>
        )}
      </View>

      {myResponse !== null ? (
        <View style={styles.respondedBlock}>
          <Text style={styles.respondedLabel}>you said</Text>
          <Text
            style={[
              styles.respondedValue,
              { color: myResponse ? colors.accent : colors.muted },
            ]}
          >
            {myResponse ? 'yes' : 'no'}
          </Text>

          {push.chat_started && myResponse && (
            <TouchableOpacity
              style={styles.chatButton}
              onPress={onOpenChat}
              activeOpacity={0.85}
            >
              <Text style={styles.chatButtonText}>open chat →</Text>
            </TouchableOpacity>
          )}
        </View>
      ) : expired ? (
        <View style={styles.respondedBlock}>
          <Text style={styles.expiredNote}>this push has expired.</Text>
        </View>
      ) : (
        <View style={styles.responseButtons}>
          <TouchableOpacity
            style={[styles.responseBtn, styles.responseBtnNo]}
            onPress={() => onRespond(false)}
            disabled={loading}
            activeOpacity={0.8}
          >
            <Text style={styles.responseBtnText}>No</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.responseBtn, styles.responseBtnYes, full && { opacity: 0.4 }]}
            onPress={() => onRespond(true)}
            disabled={loading || full}
            activeOpacity={0.8}
          >
            <Text style={[styles.responseBtnText, { color: colors.black }]}>{full ? 'Full' : 'Yes'}</Text>
          </TouchableOpacity>
        </View>
      )}
    </SafeAreaView>
  )
}

// ─── Main screen ─────────────────────────────────────────────────────────────

export default function PushDetailScreen({ navigation, route }: Props) {
  const { pushId } = route.params
  const [push, setPush] = useState<PushData | null>(null)
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [actionLoading, setActionLoading] = useState(false)
  const [responses, setResponses] = useState<Responses | null>(null)

  const load = useCallback(async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) return
    setCurrentUserId(user.id)

    const { data } = await supabase
      .from('pushes')
      .select(
        '*, creator:profiles(phone, display_name), push_recipients(id, recipient_id, response, responded_at, profile:profiles(phone, display_name))'
      )
      .eq('id', pushId)
      .single()

    if (data) setPush(data as PushData)

    const { data: resp } = await supabase.rpc('get_push_responses', { p_push: pushId })
    if (resp) setResponses(resp as Responses)
  }, [pushId])

  useEffect(() => {
    load()
  }, [load])

  const handleRespond = async (response: boolean) => {
    if (!push || !currentUserId) return
    setActionLoading(true)

    const { error } = await supabase.rpc('respond_to_push', { p_push: pushId, p_answer: response })
    if (error) {
      const reason = ANSWER_ERRORS[error.message] ?? 'Something went wrong. Try again.'
      Alert.alert(error.message === 'full' ? 'Full' : 'Cannot answer', reason)
      await load()
      setActionLoading(false)
      return
    }

    // Reload locally to reflect the change
    await load()
    setActionLoading(false)

    // Notify the creator — fire and forget
    notifyCreator({ push, responderId: currentUserId, response })
  }

  const notifyCreator = async ({
    push,
    responderId,
    response,
  }: {
    push: PushData
    responderId: string
    response: boolean
  }) => {
    // Fetch responder's display name for the notification body
    const { data: responderProfile } = await supabase
      .from('profiles')
      .select('display_name, phone')
      .eq('id', responderId)
      .single()

    const responderName =
      responderProfile?.display_name || responderProfile?.phone || 'someone'
    const responseWord = response ? 'yes' : 'no'

    const tokens = await getPushTokensForUsers([push.creator_id])
    if (tokens.length === 0) return

    await sendPushNotification({
      to: tokens.map((t) => t.token),
      title: `${responderName} said ${responseWord}.`,
      body: push.question,
      data: { pushId },
    })
  }

  const notifyYesSayers = async (title: string, body: string) => {
    const ids = (responses?.yes ?? []).map((y) => y.id).filter((id) => id !== currentUserId)
    if (ids.length === 0) return
    const tokens = await getPushTokensForUsers(ids)
    if (tokens.length === 0) return
    await sendPushNotification({ to: tokens.map((t) => t.token), title, body, data: { pushId } })
  }

  const handleSaveEdit = async (eventAt: Date | null, place: string) => {
    setActionLoading(true)
    const label = eventAt
      ? eventAt.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
      : null
    const { data, error } = await supabase.rpc('edit_push', {
      p_push: pushId,
      p_event_at: eventAt ? eventAt.toISOString() : null,
      p_place: place,
      p_event_label: label,
    })
    if (error) Alert.alert('Could not save', error.message)
    else if (data?.changed) notifyYesSayers('plans changed', `${push?.question ?? 'a push'}: new time or place`)
    await load()
    setActionLoading(false)
  }

  const handleCancelPush = () => {
    Alert.alert('Cancel this push?', 'Everyone will be told.', [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Cancel push',
        style: 'destructive',
        onPress: async () => {
          setActionLoading(true)
          const { error } = await supabase.rpc('cancel_push', { p_push: pushId })
          if (error) Alert.alert('Could not cancel', error.message)
          else notifyYesSayers('push cancelled', push?.question ?? '')
          await load()
          setActionLoading(false)
        },
      },
    ])
  }

  const handleOpenChat = () => {
    navigation.navigate('Chat', { pushId })
  }

  if (!push || !currentUserId) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => navigation.goBack()} activeOpacity={0.6}>
            <Text style={styles.back}>←</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.loadingState}>
          <Text style={styles.loadingText}>loading...</Text>
        </View>
      </SafeAreaView>
    )
  }

  const isCreator = push.creator_id === currentUserId
  const myRecipientRow = push.push_recipients?.find(
    (r) => r.recipient_id === currentUserId
  )

  if (isCreator) {
    return (
      <SenderView
        push={push}
        responses={responses}
        onOpenChat={handleOpenChat}
        onSaveEdit={handleSaveEdit}
        onCancelPush={handleCancelPush}
        loading={actionLoading}
        navigation={navigation}
      />
    )
  }

  if (myRecipientRow) {
    return (
      <RecipientView
        push={push}
        myRecipientRow={myRecipientRow}
        responses={responses}
        onRespond={handleRespond}
        onOpenChat={handleOpenChat}
        loading={actionLoading}
        navigation={navigation}
      />
    )
  }

  // Fallback (shouldn't happen)
  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} activeOpacity={0.6}>
          <Text style={styles.back}>←</Text>
        </TouchableOpacity>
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
  back: {
    fontFamily: fonts.mono,
    fontSize: 20,
    color: colors.subtle,
  },
  headerSub: {
    fontFamily: fonts.mono,
    fontSize: 10,
    color: colors.muted,
    letterSpacing: 1,
  },
  questionBlock: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xl,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  statusBadge: {
    alignSelf: 'flex-start',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.full,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    marginBottom: spacing.sm,
  },
  statusBadgeText: {
    fontFamily: fonts.mono,
    fontSize: 9,
    color: colors.muted,
    letterSpacing: 1.5,
    textTransform: 'uppercase',
  },
  questionText: {
    fontFamily: fonts.monoBold,
    fontSize: 22,
    color: colors.white,
    letterSpacing: -0.5,
    lineHeight: 30,
  },
  sentBy: {
    fontFamily: fonts.mono,
    fontSize: 10,
    color: colors.subtle,
    marginTop: spacing.sm,
    letterSpacing: 0.5,
  },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.lg,
    gap: spacing.lg,
  },
  stat: {
    alignItems: 'center',
  },
  statNum: {
    fontFamily: fonts.monoBold,
    fontSize: 22,
    color: colors.white,
    letterSpacing: -0.5,
  },
  statLabel: {
    fontFamily: fonts.mono,
    fontSize: 9,
    color: colors.muted,
    letterSpacing: 1.5,
    textTransform: 'uppercase',
    marginTop: 2,
  },
  statDivider: {
    width: 1,
    height: 28,
    backgroundColor: colors.border,
  },
  listLabel: {
    fontFamily: fonts.mono,
    fontSize: 9,
    color: colors.muted,
    letterSpacing: 2,
    textTransform: 'uppercase',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  listContent: {
    paddingBottom: spacing.xxxl,
  },
  recipientRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  recipientName: {
    fontFamily: fonts.mono,
    fontSize: 13,
    color: colors.white,
    letterSpacing: -0.2,
  },
  recipientResponse: {
    fontFamily: fonts.monoBold,
    fontSize: 11,
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  chatButtonWrapper: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xl,
  },
  chatButton: {
    backgroundColor: colors.accent,
    borderRadius: radius.md,
    paddingVertical: 16,
    alignItems: 'center',
  },
  chatButtonText: {
    fontFamily: fonts.monoBold,
    fontSize: 13,
    color: colors.black,
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  respondedBlock: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xxl,
    alignItems: 'center',
    gap: spacing.sm,
  },
  respondedLabel: {
    fontFamily: fonts.mono,
    fontSize: 10,
    color: colors.muted,
    letterSpacing: 2,
    textTransform: 'uppercase',
  },
  respondedValue: {
    fontFamily: fonts.monoBold,
    fontSize: 42,
    letterSpacing: -1,
    textTransform: 'uppercase',
    marginBottom: spacing.lg,
  },
  expiredNote: {
    fontFamily: fonts.mono,
    fontSize: 11,
    color: colors.muted,
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  responseButtons: {
    flexDirection: 'row',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xxl,
    gap: spacing.md,
  },
  responseBtn: {
    flex: 1,
    paddingVertical: 20,
    borderRadius: radius.md,
    alignItems: 'center',
    borderWidth: 1,
  },
  responseBtnNo: {
    backgroundColor: 'transparent',
    borderColor: colors.subtle,
  },
  responseBtnYes: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  responseBtnText: {
    fontFamily: fonts.monoBold,
    fontSize: 18,
    color: colors.white,
    letterSpacing: 1,
  },
  loadingState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    fontFamily: fonts.mono,
    fontSize: 10,
    color: colors.muted,
    letterSpacing: 2,
    textTransform: 'uppercase',
  },
})
