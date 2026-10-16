import React, { useState, useRef, useEffect } from 'react'
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { RouteProp } from '@react-navigation/native'
import { supabase } from '../../lib/supabase'
import { colors, fonts, spacing } from '../../lib/theme'
import type { AuthStackParamList } from '../../types/navigation'

type Props = {
  navigation: NativeStackNavigationProp<AuthStackParamList, 'OTP'>
  route: RouteProp<AuthStackParamList, 'OTP'>
}

export default function OTPScreen({ navigation, route }: Props) {
  const { phone } = route.params
  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', ''])
  const [loading, setLoading] = useState(false)
  const [resending, setResending] = useState(false)
  const inputs = useRef<(TextInput | null)[]>([])

  const maskedPhone = phone.replace(/(\+\d{2})(\d+)(\d{3})$/, '$1 ••• •••$3')
  const code = digits.join('')

  useEffect(() => {
    setTimeout(() => inputs.current[0]?.focus(), 100)
  }, [])

  const handleChange = (text: string, index: number) => {
    const typed = text.replace(/\D/g, '')
    const next = [...digits]
    if (typed.length > 1) {
      // A whole code was pasted or auto-filled from the SMS: spread it across the boxes.
      const chars = typed.length >= 6 ? typed.slice(0, 6).split('') : typed.split('')
      const start = typed.length >= 6 ? 0 : index
      chars.forEach((d, k) => {
        if (start + k < 6) next[start + k] = d
      })
      setDigits(next)
      const firstEmpty = next.findIndex((d) => !d)
      inputs.current[firstEmpty === -1 ? 5 : firstEmpty]?.focus()
    } else {
      const digit = typed.slice(-1)
      next[index] = digit
      setDigits(next)
      if (digit && index < 5) {
        inputs.current[index + 1]?.focus()
      }
    }

    const full = next.join('')
    if (full.length === 6 && !next.includes('')) {
      verify(full)
    }
  }

  const handleKeyPress = (e: any, index: number) => {
    if (e.nativeEvent.key === 'Backspace') {
      if (digits[index]) {
        const next = [...digits]
        next[index] = ''
        setDigits(next)
      } else if (index > 0) {
        const next = [...digits]
        next[index - 1] = ''
        setDigits(next)
        inputs.current[index - 1]?.focus()
      }
    }
  }

  const verify = async (otp: string) => {
    setLoading(true)
    const { error } = await supabase.auth.verifyOtp({
      phone,
      token: otp,
      type: 'sms',
    })
    setLoading(false)

    if (error) {
      Alert.alert('Invalid code', 'Please check the code and try again.')
      setDigits(['', '', '', '', '', ''])
      setTimeout(() => inputs.current[0]?.focus(), 50)
      return
    }

    // Auth state change in RootNavigator handles switching to AppTabs.
    // Navigate to ContactsSync for first-time setup.
    navigation.navigate('ContactsSync')
  }

  const handleResend = async () => {
    setResending(true)
    await supabase.auth.signInWithOtp({ phone })
    setResending(false)
    setDigits(['', '', '', '', '', ''])
    setTimeout(() => inputs.current[0]?.focus(), 50)
  }

  return (
    <SafeAreaView style={styles.container}>
      <TouchableOpacity onPress={() => navigation.goBack()} style={styles.back}>
        <Text style={styles.backText}>←</Text>
      </TouchableOpacity>

      <View style={styles.content}>
        <Text style={styles.title}>Check your{'\n'}messages</Text>
        <Text style={styles.subtitle}>Sent to {maskedPhone}</Text>

        <View style={styles.otpRow}>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <TextInput
              key={i}
              ref={(r) => { inputs.current[i] = r }}
              style={[styles.box, digits[i] ? styles.boxFilled : null]}
              value={digits[i]}
              onChangeText={(t) => handleChange(t, i)}
              onKeyPress={(e) => handleKeyPress(e, i)}
              keyboardType="number-pad"
              maxLength={i === 0 ? 6 : 1}
              textContentType="oneTimeCode"
              autoComplete="sms-otp"
              selectTextOnFocus
              caretHidden
            />
          ))}
        </View>

        {code.length === 6 && !loading && (
          <TouchableOpacity
            onPress={() => verify(code)}
            style={styles.verifyBtn}
            activeOpacity={0.8}
          >
            <Text style={styles.verifyText}>Verify →</Text>
          </TouchableOpacity>
        )}

        {loading && (
          <Text style={styles.verifying}>Verifying...</Text>
        )}

        <TouchableOpacity
          onPress={handleResend}
          disabled={resending}
          style={styles.resendBtn}
          activeOpacity={0.6}
        >
          <Text style={styles.resendText}>
            {resending ? 'Sending...' : 'Resend code'}
          </Text>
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
  back: {
    paddingVertical: spacing.md,
  },
  backText: {
    fontFamily: fonts.mono,
    fontSize: 20,
    color: colors.subtle,
  },
  content: {
    flex: 1,
    paddingTop: spacing.md,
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
    marginBottom: spacing.xxl,
    lineHeight: 22,
  },
  otpRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: spacing.xl,
  },
  box: {
    flex: 1,
    height: 56,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    textAlign: 'center',
    fontFamily: fonts.monoBold,
    fontSize: 22,
    color: colors.white,
  },
  boxFilled: {
    borderColor: colors.dim,
    backgroundColor: '#1a1a1a',
  },
  verifying: {
    fontFamily: fonts.mono,
    fontSize: 9,
    color: colors.accent,
    letterSpacing: 2,
    textTransform: 'uppercase',
    textAlign: 'center',
    marginBottom: spacing.md,
  },
  verifyBtn: {
    backgroundColor: colors.white,
    borderRadius: 8,
    paddingVertical: 16,
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  verifyText: {
    fontFamily: fonts.monoBold,
    fontSize: 14,
    color: colors.black,
    letterSpacing: 0.5,
  },
  resendBtn: {
    paddingVertical: spacing.sm,
    alignItems: 'center',
  },
  resendText: {
    fontFamily: fonts.mono,
    fontSize: 10,
    color: colors.subtle,
    textTransform: 'uppercase',
    letterSpacing: 1.5,
  },
})
