import React, { useState } from 'react'
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Alert } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { supabase } from '../../lib/supabase'
import { colors, fonts, spacing } from '../../lib/theme'
import type { HomeStackParamList } from '../../types/navigation'

const ERRORS: Record<string, string> = {
  not_found: 'That code was not found. Check it and try again.',
  already_claimed: 'That code has already been used by someone else.',
  own_push: 'That is your own push.',
  rate_limited: 'Too many tries. Please wait a while and try again.',
}

// A person who answered from the web link enters the code shown there; their answer is attached
// to this account and they land in the push.
export default function ClaimCodeScreen({
  navigation,
}: {
  navigation: NativeStackNavigationProp<HomeStackParamList, 'ClaimCode'>
}) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    setBusy(true)
    const { data, error } = await supabase.rpc('claim_web_response', { p_claim_token: code.trim() })
    setBusy(false)
    if (error || !data) {
      Alert.alert('Could not join', ERRORS[error?.message ?? ''] ?? 'Something went wrong. Try again.')
      return
    }
    navigation.replace('PushDetail', { pushId: data.push_id })
  }

  return (
    <SafeAreaView style={styles.container}>
      <TouchableOpacity onPress={() => navigation.goBack()}>
        <Text style={styles.muted}>← back</Text>
      </TouchableOpacity>
      <Text style={styles.title}>got a code?</Text>
      <Text style={styles.muted}>
        If you answered a push from a link, enter the code shown on that page. Your answer will be added to your account.
      </Text>
      <TextInput
        style={styles.input}
        value={code}
        onChangeText={(t) => setCode(t.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 10))}
        placeholder="CODE"
        placeholderTextColor={colors.subtle}
        autoCapitalize="characters"
        autoCorrect={false}
      />
      <TouchableOpacity
        style={[styles.btn, (code.length < 10 || busy) && { opacity: 0.4 }]}
        disabled={code.length < 10 || busy}
        onPress={submit}
      >
        <Text style={styles.btnText}>{busy ? 'joining...' : 'join →'}</Text>
      </TouchableOpacity>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.black, padding: spacing.lg, gap: 16 },
  title: { fontFamily: fonts.monoBold, fontSize: 22, color: colors.white },
  muted: { fontFamily: fonts.mono, fontSize: 12, color: colors.muted, lineHeight: 18 },
  input: {
    fontFamily: fonts.monoBold, fontSize: 26, color: colors.white, letterSpacing: 4,
    borderBottomWidth: 1, borderBottomColor: colors.border, paddingVertical: 10,
  },
  btn: { backgroundColor: colors.accent, padding: 16, alignItems: 'center', borderRadius: 12 },
  btnText: { fontFamily: fonts.monoBold, color: colors.black, fontSize: 14 },
})
