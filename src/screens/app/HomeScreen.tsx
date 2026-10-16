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
import { loadFeedItems } from '../../lib/feed'
import { splitFeed, type FeedItem } from '../../lib/feedRules'
import PushCard from '../../components/PushCard'
import type { HomeStackParamList } from '../../types/navigation'

type Props = {
  navigation: NativeStackNavigationProp<HomeStackParamList, 'Home'>
}

export default function HomeScreen({ navigation }: Props) {
  const [feed, setFeed] = useState<FeedItem[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [loadError, setLoadError] = useState(false)

  const loadFeed = useCallback(async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) return
    try {
      const items = await loadFeedItems(user.id)
      setFeed(splitFeed(items, new Date()).main)
      setLoadError(false)
    } catch {
      setLoadError(true) // keep showing what we had; pull to refresh retries
    }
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
        <TouchableOpacity onPress={() => navigation.navigate('ClaimCode')} activeOpacity={0.7}>
          <Text style={styles.emptyLabel}>got a code?</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.fab}
          onPress={() => navigation.navigate('CreatePush')}
          activeOpacity={0.8}
        >
          <Text style={styles.fabText}>+</Text>
        </TouchableOpacity>
      </View>

      {loadError && (
        <TouchableOpacity onPress={refresh} activeOpacity={0.7}>
          <Text style={styles.emptyLabel}>couldn't load. tap to retry.</Text>
        </TouchableOpacity>
      )}
      {!loading && feed.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyLabel}>no pushes yet.</Text>
          <TouchableOpacity onPress={() => navigation.navigate('ClaimCode')} activeOpacity={0.7}>
            <Text style={styles.emptyLabel}>answered from a link? enter your code →</Text>
          </TouchableOpacity>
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
            <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.muted} />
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
