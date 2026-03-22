import React, { useCallback, useEffect, useState } from 'react'
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  RefreshControl,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { useFocusEffect } from '@react-navigation/native'
import { supabase } from '../../lib/supabase'
import { colors, fonts, spacing, radius } from '../../lib/theme'
import type { HomeStackParamList } from '../../types/navigation'

type Props = {
  navigation: NativeStackNavigationProp<HomeStackParamList, 'Home'>
}

type Recipient = {
  recipient_id: string
  response: boolean | null
}

type Push = {
  id: string
  creator_id: string
  question: string
  cap: number | null
  expires_at: string | null
  chat_started: boolean
  created_at: string
  push_recipients: Recipient[]
}

type ReceivedRow = {
  response: boolean | null
  push: Push & {
    creator: { phone: string; display_name: string | null }
  }
}

type FeedItem = {
  pushId: string
  question: string
  cap: number | null
  expiresAt: string | null
  chatStarted: boolean
  createdAt: string
  role: 'creator' | 'recipient'
  yesCount: number
  noCount: number
  pendingCount: number
  myResponse: boolean | null
  creatorPhone: string
  creatorDisplayName: string | null
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const m = Math.floor(diff / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h`
  return `${Math.floor(h / 24)}d`
}

function isExpired(expiresAt: string | null): boolean {
  if (!expiresAt) return false
  return new Date(expiresAt) < new Date()
}

function isCapped(cap: number | null, yesCount: number): boolean {
  if (cap === null) return false
  return yesCount >= cap
}

function PushCard({
  item,
  onPress,
}: {
  item: FeedItem
  onPress: () => void
}) {
  const expired = isExpired(item.expiresAt)
  const capped = isCapped(item.cap, item.yesCount)
  const statusText = expired ? 'expired' : capped ? 'capped' : 'active'
  const statusColor = expired || capped ? colors.muted : colors.accent

  const senderLabel =
    item.role === 'creator'
      ? 'you →'
      : item.creatorDisplayName || item.creatorPhone

  const responseLabel =
    item.role === 'creator'
      ? `${item.yesCount} yes  ${item.noCount} no`
      : item.myResponse === true
      ? 'you said yes'
      : item.myResponse === false
      ? 'you said no'
      : 'pending'

  return (
    <TouchableOpacity
      style={[styles.card, expired && styles.cardExpired]}
      onPress={onPress}
      activeOpacity={0.7}
    >
      <Text style={styles.cardQuestion} numberOfLines={2}>
        {item.question}
      </Text>
      <View style={styles.cardMeta}>
        <Text style={styles.cardSender}>{senderLabel}</Text>
        <View style={styles.cardRight}>
          <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
          <Text style={styles.cardStatus}>{statusText}</Text>
          <Text style={styles.cardDot}>·</Text>
          <Text style={styles.cardResponse}>{responseLabel}</Text>
          <Text style={styles.cardDot}>·</Text>
          <Text style={styles.cardTime}>{timeAgo(item.createdAt)}</Text>
        </View>
      </View>
    </TouchableOpacity>
  )
}

export default function HomeScreen({ navigation }: Props) {
  const [feed, setFeed] = useState<FeedItem[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)

  const loadFeed = useCallback(async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) return

    const [sentRes, receivedRes] = await Promise.all([
      supabase
        .from('pushes')
        .select('*, push_recipients(recipient_id, response)')
        .eq('creator_id', user.id)
        .order('created_at', { ascending: false }),
      supabase
        .from('push_recipients')
        .select('response, push:pushes(*, creator:profiles(phone, display_name), push_recipients(recipient_id, response))')
        .eq('recipient_id', user.id)
        .order('created_at', { ascending: false }),
    ])

    const sentItems: FeedItem[] = (sentRes.data ?? []).map((p: Push) => {
      const recipients: Recipient[] = p.push_recipients ?? []
      const yesCount = recipients.filter((r) => r.response === true).length
      const noCount = recipients.filter((r) => r.response === false).length
      const pendingCount = recipients.filter((r) => r.response === null).length
      return {
        pushId: p.id,
        question: p.question,
        cap: p.cap,
        expiresAt: p.expires_at,
        chatStarted: p.chat_started,
        createdAt: p.created_at,
        role: 'creator',
        yesCount,
        noCount,
        pendingCount,
        myResponse: null,
        creatorPhone: '',
        creatorDisplayName: null,
      }
    })

    const receivedItems: FeedItem[] = ((receivedRes.data ?? []) as unknown as ReceivedRow[])
      .filter((row: ReceivedRow) => row.push != null)
      .map((row: ReceivedRow) => {
        const p = row.push
        const recipients: Recipient[] = p.push_recipients ?? []
        const yesCount = recipients.filter((r) => r.response === true).length
        const noCount = recipients.filter((r) => r.response === false).length
        const pendingCount = recipients.filter((r) => r.response === null).length
        return {
          pushId: p.id,
          question: p.question,
          cap: p.cap,
          expiresAt: p.expires_at,
          chatStarted: p.chat_started,
          createdAt: p.created_at,
          role: 'recipient',
          yesCount,
          noCount,
          pendingCount,
          myResponse: row.response,
          creatorPhone: p.creator?.phone ?? '',
          creatorDisplayName: p.creator?.display_name ?? null,
        }
      })

    const combined = [...sentItems, ...receivedItems].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    )
    setFeed(combined)
  }, [])

  const refresh = useCallback(async () => {
    setRefreshing(true)
    await loadFeed()
    setRefreshing(false)
  }, [loadFeed])

  useFocusEffect(
    useCallback(() => {
      setLoading(true)
      loadFeed().finally(() => setLoading(false))
    }, [loadFeed])
  )

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.wordmark}>push.</Text>
        <TouchableOpacity
          style={styles.fab}
          onPress={() => navigation.navigate('CreatePush')}
          activeOpacity={0.8}
        >
          <Text style={styles.fabText}>+</Text>
        </TouchableOpacity>
      </View>

      {!loading && feed.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyLabel}>no pushes yet.</Text>
          <TouchableOpacity
            style={styles.emptyBtn}
            onPress={() => navigation.navigate('CreatePush')}
            activeOpacity={0.8}
          >
            <Text style={styles.emptyBtnText}>send a push →</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={feed}
          keyExtractor={(item) => item.pushId}
          renderItem={({ item }) => (
            <PushCard
              item={item}
              onPress={() => navigation.navigate('PushDetail', { pushId: item.pushId })}
            />
          )}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={refresh}
              tintColor={colors.muted}
            />
          }
        />
      )}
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
  wordmark: {
    fontFamily: fonts.monoBold,
    fontSize: 18,
    color: colors.white,
    letterSpacing: -0.5,
  },
  fab: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fabText: {
    fontFamily: fonts.monoBold,
    fontSize: 20,
    color: colors.black,
    lineHeight: 24,
    marginTop: -1,
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyLabel: {
    fontFamily: fonts.mono,
    fontSize: 10,
    color: colors.muted,
    letterSpacing: 2,
    textTransform: 'uppercase',
    marginBottom: spacing.lg,
  },
  emptyBtn: {
    borderWidth: 1,
    borderColor: colors.accent,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  emptyBtnText: {
    fontFamily: fonts.monoBold,
    fontSize: 11,
    color: colors.accent,
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  list: {
    paddingTop: 1,
  },
  card: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  cardExpired: {
    opacity: 0.4,
  },
  cardQuestion: {
    fontFamily: fonts.monoBold,
    fontSize: 15,
    color: colors.white,
    letterSpacing: -0.3,
    lineHeight: 22,
    marginBottom: spacing.sm,
  },
  cardMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardSender: {
    fontFamily: fonts.mono,
    fontSize: 10,
    color: colors.muted,
    letterSpacing: 0.5,
  },
  cardRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  statusDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
  },
  cardStatus: {
    fontFamily: fonts.mono,
    fontSize: 9,
    color: colors.muted,
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  cardDot: {
    fontFamily: fonts.mono,
    fontSize: 9,
    color: colors.subtle,
  },
  cardResponse: {
    fontFamily: fonts.mono,
    fontSize: 9,
    color: colors.muted,
    letterSpacing: 0.5,
  },
  cardTime: {
    fontFamily: fonts.mono,
    fontSize: 9,
    color: colors.subtle,
  },
})
