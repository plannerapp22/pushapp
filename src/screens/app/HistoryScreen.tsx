import React, { useCallback, useState } from 'react'
import { View, Text, StyleSheet, FlatList } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useFocusEffect, useNavigation } from '@react-navigation/native'
import { supabase } from '../../lib/supabase'
import { loadFeedItems } from '../../lib/feed'
import { splitFeed, type FeedItem } from '../../lib/feedRules'
import PushCard from '../../components/PushCard'
import { colors, fonts, spacing } from '../../lib/theme'

// History: pushes that left the main list (7 days after the event / respond-by time).
// Nothing is ever deleted.
export default function HistoryScreen() {
  const navigation = useNavigation<any>()
  const [items, setItems] = useState<FeedItem[]>([])

  useFocusEffect(
    useCallback(() => {
      ;(async () => {
        const {
          data: { user },
        } = await supabase.auth.getUser()
        if (!user) return
        setItems(splitFeed(await loadFeedItems(user.id), new Date()).history)
      })()
    }, [])
  )

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>history</Text>
      </View>
      {items.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyLabel}>nothing here yet.</Text>
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(i) => i.pushId}
          contentContainerStyle={{ padding: spacing.lg }}
          renderItem={({ item }) => (
            <PushCard
              item={item}
              onPress={() => navigation.navigate('Feed', { screen: 'PushDetail', params: { pushId: item.pushId } })}
            />
          )}
        />
      )}
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.black },
  header: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  title: { fontFamily: fonts.monoBold, fontSize: 18, color: colors.white },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  emptyLabel: { fontFamily: fonts.mono, fontSize: 12, color: colors.muted },
})
