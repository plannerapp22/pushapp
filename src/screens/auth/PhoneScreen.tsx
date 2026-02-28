import React, { useState } from 'react'
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { supabase } from '../../lib/supabase'
import { colors, fonts, spacing } from '../../lib/theme'
import type { AuthStackParamList } from '../../types/navigation'

type Props = {
  navigation: NativeStackNavigationProp<AuthStackParamList, 'Phone'>
}

function toE164(input: string): string {
  const digits = input.replace(/\D/g, '')
  if (digits.startsWith('61')) return '+' + digits
  if (digits.startsWith('0')) return '+61' + digits.slice(1)
  return '+61' + digits
}

export default function PhoneScreen({ navigation }: Props) {
  const [phone, setPhone] = useState('')
  const [loading, setLoading] = useState(false)

  const digits = phone.replace(/\D/g, '')
  const isValid = digits.length >= 9

  const handleSendCode = async () => {
    const formatted = toE164(phone)
    setLoading(true)
    const { error } = await supabase.auth.signInWithOtp({ phone: formatted })
    setLoading(false)

    if (error) {
      Alert.alert('Error', error.message)
      return
    }
    navigation.navigate('OTP', { phone: formatted })
  }

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
        >
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.back}>
            <Text style={styles.backText}>←</Text>
          </TouchableOpacity>

          <Text style={styles.title}>What's your{'\n'}number?</Text>
          <Text style={styles.subtitle}>We'll send you a code. No spam, ever.</Text>

          <View style={styles.inputWrapper}>
            <Text style={styles.countryCode}>+61</Text>
            <TextInput
              style={styles.input}
              value={phone}
              onChangeText={setPhone}
              placeholder="04__ ___ ___"
              placeholderTextColor={colors.subtle}
              keyboardType="phone-pad"
              autoFocus
              maxLength={12}
              returnKeyType="done"
              onSubmitEditing={isValid ? handleSendCode : undefined}
            />
          </View>

          <Text style={styles.country}>Australia ▾</Text>

          <TouchableOpacity
            style={[styles.btnPrimary, !isValid && styles.btnDisabled]}
            onPress={handleSendCode}
            disabled={!isValid || loading}
            activeOpacity={0.85}
          >
            <Text style={styles.btnPrimaryText}>
              {loading ? 'Sending...' : 'Send code'}
            </Text>
          </TouchableOpacity>

          <Text style={styles.legal}>
            By continuing you agree to our{'\n'}Terms & Privacy Policy
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.black,
  },
  scroll: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingBottom: spacing.xl,
  },
  back: {
    paddingVertical: spacing.md,
  },
  backText: {
    fontFamily: fonts.mono,
    fontSize: 20,
    color: colors.subtle,
  },
  title: {
    fontFamily: fonts.monoBold,
    fontSize: 26,
    color: colors.white,
    letterSpacing: -0.5,
    lineHeight: 34,
    marginBottom: spacing.sm,
    marginTop: spacing.md,
  },
  subtitle: {
    fontFamily: fonts.sans,
    fontSize: 14,
    color: colors.muted,
    marginBottom: spacing.xl,
    lineHeight: 22,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.dim,
    borderRadius: 8,
    paddingHorizontal: 14,
    marginBottom: 10,
  },
  countryCode: {
    fontFamily: fonts.mono,
    fontSize: 15,
    color: colors.white,
    paddingVertical: 16,
    paddingRight: 12,
    borderRightWidth: 1,
    borderRightColor: colors.border,
    marginRight: 2,
  },
  input: {
    flex: 1,
    fontFamily: fonts.mono,
    fontSize: 15,
    color: colors.white,
    paddingVertical: 16,
    paddingLeft: 12,
  },
  country: {
    fontFamily: fonts.mono,
    fontSize: 10,
    color: colors.subtle,
    marginBottom: spacing.xl,
    paddingLeft: 2,
    letterSpacing: 0.5,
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
    marginBottom: spacing.xl,
  },
  btnDisabled: {
    opacity: 0.35,
  },
  btnPrimaryText: {
    fontFamily: fonts.monoBold,
    fontSize: 11,
    color: colors.black,
    letterSpacing: 2,
    textTransform: 'uppercase',
  },
  legal: {
    fontFamily: fonts.sans,
    fontSize: 11,
    color: colors.dim,
    textAlign: 'center',
    lineHeight: 18,
    marginTop: 'auto',
    paddingTop: spacing.xl,
  },
})
