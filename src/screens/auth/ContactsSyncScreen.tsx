import React, { useState } from 'react'
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { colors, fonts, spacing } from '../../lib/theme'

// This screen appears once after first login.
// Navigation to AppTabs happens automatically via RootNavigator auth state.
export default function ContactsSyncScreen() {
  const [syncing, setSyncing] = useState(false)

  const handleSync = async () => {
    setSyncing(true)
    // TODO: expo-contacts permission + hash + upload
    // For now just proceed — auth state change will switch to AppTabs
    setSyncing(false)
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.content}>
        <Text style={styles.title}>Find your{'\n'}people.</Text>
        <Text style={styles.subtitle}>
          See which of your contacts are on Push. We never store or share your contacts.
        </Text>

        <View style={styles.iconBox}>
          <Text style={styles.icon}>📒</Text>
          <Text style={styles.iconLabel}>{'Sync once.\nDone.'}</Text>
        </View>

        <TouchableOpacity
          style={styles.btnPrimary}
          onPress={handleSync}
          disabled={syncing}
          activeOpacity={0.85}
        >
          <Text style={styles.btnPrimaryText}>
            {syncing ? 'Syncing...' : 'Sync contacts'}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.btnGhost} onPress={handleSync} activeOpacity={0.6}>
          <Text style={styles.btnGhostText}>Skip for now</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.black,
    paddingHorizontal: 20,
  },
  content: {
    flex: 1,
    paddingTop: spacing.xxxl,
  },
  title: {
    fontFamily: fonts.monoBold,
    fontSize: 26,
    color: colors.white,
    letterSpacing: -0.5,
    lineHeight: 34,
    marginBottom: spacing.sm,
  },
  subtitle: {
    fontFamily: fonts.sans,
    fontSize: 14,
    color: colors.muted,
    marginBottom: spacing.xl,
    lineHeight: 22,
  },
  iconBox: {
    backgroundColor: '#111111',
    borderWidth: 1,
    borderColor: '#1a1a1a',
    borderRadius: 12,
    padding: spacing.xl,
    marginBottom: spacing.xl,
    alignItems: 'center',
  },
  icon: {
    fontSize: 36,
    opacity: 0.35,
    marginBottom: spacing.sm,
  },
  iconLabel: {
    fontFamily: fonts.mono,
    fontSize: 11,
    color: colors.subtle,
    letterSpacing: 1.5,
    textAlign: 'center',
    lineHeight: 22,
  },
  btnPrimary: {
    backgroundColor: colors.accent,
    borderRadius: 10,
    paddingVertical: 15,
    alignItems: 'center',
    marginBottom: spacing.sm,
    shadowColor: colors.accent,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 16,
  },
  btnPrimaryText: {
    fontFamily: fonts.monoBold,
    fontSize: 11,
    color: colors.black,
    letterSpacing: 2,
    textTransform: 'uppercase',
  },
  btnGhost: {
    paddingVertical: 12,
    alignItems: 'center',
  },
  btnGhostText: {
    fontFamily: fonts.mono,
    fontSize: 10,
    color: colors.muted,
    letterSpacing: 2,
    textTransform: 'uppercase',
  },
})
