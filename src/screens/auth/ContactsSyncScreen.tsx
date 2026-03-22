import React, { useState } from 'react'
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { colors, fonts, spacing } from '../../lib/theme'
import { syncContacts } from '../../lib/contacts'

// This screen appears once after first login.
// Navigation to AppTabs happens automatically via RootNavigator auth state change.
export default function ContactsSyncScreen() {
  const [state, setState] = useState<'idle' | 'syncing' | 'done' | 'denied'>('idle')
  const [matchedCount, setMatchedCount] = useState(0)

  const handleSync = async () => {
    setState('syncing')
    const result = await syncContacts()

    if (!result.permissionGranted) {
      setState('denied')
      return
    }

    setMatchedCount(result.matchedCount)
    setState('done')
    // Auth state change drives navigation to AppTabs automatically —
    // no explicit navigate() needed here.
  }

  // Skip: auth state change will navigate to AppTabs automatically.
  const handleSkip = () => {}

  const isSyncing = state === 'syncing'

  const iconEmoji = state === 'done' ? '✓' : state === 'denied' ? '✗' : '📒'
  const iconLabel =
    state === 'done'
      ? `${matchedCount} friend${matchedCount !== 1 ? 's' : ''} found.`
      : state === 'denied'
      ? 'Permission denied.'
      : 'Sync once.\nDone.'

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.content}>
        <Text style={styles.title}>Find your{'\n'}people.</Text>
        <Text style={styles.subtitle}>
          See which of your contacts are on Push. We never store your contacts —
          only a list of matched users already here.
        </Text>

        <View style={[styles.iconBox, state === 'done' && styles.iconBoxDone]}>
          <Text style={[styles.icon, state === 'done' && styles.iconDone]}>{iconEmoji}</Text>
          <Text style={styles.iconLabel}>{iconLabel}</Text>
        </View>

        {state !== 'done' && (
          <>
            <TouchableOpacity
              style={[styles.btnPrimary, isSyncing && styles.btnDisabled]}
              onPress={handleSync}
              disabled={isSyncing}
              activeOpacity={0.85}
            >
              <Text style={styles.btnPrimaryText}>
                {isSyncing ? 'Syncing...' : state === 'denied' ? 'Try again' : 'Sync contacts'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.btnGhost}
              onPress={handleSkip}
              disabled={isSyncing}
              activeOpacity={0.6}
            >
              <Text style={styles.btnGhostText}>Skip for now</Text>
            </TouchableOpacity>
          </>
        )}

        {state === 'done' && (
          <TouchableOpacity
            style={styles.btnPrimary}
            onPress={handleSkip}
            activeOpacity={0.85}
          >
            <Text style={styles.btnPrimaryText}>Continue →</Text>
          </TouchableOpacity>
        )}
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
  iconBoxDone: {
    borderColor: colors.accent,
  },
  icon: {
    fontSize: 36,
    opacity: 0.35,
    marginBottom: spacing.sm,
  },
  iconDone: {
    opacity: 1,
    color: colors.accent,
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
  btnDisabled: {
    opacity: 0.5,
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
