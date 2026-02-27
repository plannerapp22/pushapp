import React from 'react'
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { colors, fonts, spacing } from '../../lib/theme'
import type { AuthStackParamList } from '../../types/navigation'

type Props = {
  navigation: NativeStackNavigationProp<AuthStackParamList, 'Splash'>
}

export default function SplashScreen({ navigation }: Props) {
  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.center}>
        <Text style={styles.wordmark}>push.</Text>
        <View style={styles.dot} />
        <Text style={styles.tagline}>make it happen</Text>
      </View>

      <View style={styles.actions}>
        <TouchableOpacity
          style={styles.btnPrimary}
          onPress={() => navigation.navigate('Phone')}
          activeOpacity={0.85}
        >
          <Text style={styles.btnPrimaryText}>Get started</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.btnGhost}
          onPress={() => navigation.navigate('Phone')}
          activeOpacity={0.6}
        >
          <Text style={styles.btnGhostText}>Log in</Text>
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
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wordmark: {
    fontFamily: fonts.monoBold,
    fontSize: 48,
    color: colors.white,
    letterSpacing: -2,
    lineHeight: 48,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.accent,
    marginTop: 12,
  },
  tagline: {
    fontFamily: fonts.mono,
    fontSize: 9,
    color: colors.dim,
    letterSpacing: 4,
    textTransform: 'uppercase',
    marginTop: 10,
  },
  actions: {
    paddingBottom: spacing.sm,
    gap: 6,
  },
  btnPrimary: {
    backgroundColor: colors.accent,
    borderRadius: 10,
    paddingVertical: 15,
    alignItems: 'center',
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
