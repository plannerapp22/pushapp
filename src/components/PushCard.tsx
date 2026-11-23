import React from 'react'
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native'
import { colors, fonts, spacing, radius } from '../lib/theme'
import { statusOf, type FeedItem } from '../lib/feedRules'

const whenWhere = (i: FeedItem) =>
  [
    i.eventAt
      ? new Date(i.eventAt).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
      : null,
    i.place,
  ]
    .filter(Boolean)
    .join(' · ')

export default function PushCard({ item, onPress }: { item: FeedItem; onPress: () => void }) {
  const now = new Date()
  const status = statusOf(item, now)
  const urgent = status === 'needs your answer'
  const dim = item.status === 'cancelled' || status === 'expired' || status === 'closed'
  const sender = item.role === 'creator' ? 'you →' : item.creatorName
  const where = whenWhere(item)

  return (
    <TouchableOpacity style={[styles.card, urgent && styles.cardUrgent, dim && { opacity: 0.55 }]} onPress={onPress} activeOpacity={0.7}>
      <Text style={styles.question} numberOfLines={2}>
        {item.question}
      </Text>
      {where !== '' && <Text style={styles.meta}>{where}</Text>}
      <View style={styles.row}>
        <Text style={styles.meta}>{sender}</Text>
        <Text style={[styles.status, urgent && { color: colors.accent }]}>{status}</Text>
      </View>
    </TouchableOpacity>
  )
}

const styles = StyleSheet.create({
  card: {
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.sm,
    gap: 6,
  },
  cardUrgent: { borderColor: colors.accent },
  question: { fontFamily: fonts.monoBold, fontSize: 16, color: colors.white },
  meta: { fontFamily: fonts.mono, fontSize: 12, color: colors.muted },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  status: { fontFamily: fonts.mono, fontSize: 12, color: colors.muted },
})
