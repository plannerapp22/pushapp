import React, { useState } from 'react'
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Alert } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { supabase } from '../../lib/supabase'
import { colors, fonts, spacing } from '../../lib/theme'

// Shown once, right after sign-up, until the person has a name. Friends see this name on pushes,
// "who's going" lists and in chat.
export default function NameScreen({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const clean = name.replace(/\s+/g, ' ').trim()

  const save = async () => {
    if (!clean || saving) return
    setSaving(true)
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) {
      setSaving(false)
      return
    }
    const { error } = await supabase.from('profiles').update({ display_name: clean.slice(0, 40) }).eq('id', user.id)
    setSaving(false)
    if (error) {
      Alert.alert('Could not save', 'Check your connection and try again.')
      return
    }
    onDone()
  }

  return (
    <SafeAreaView style={styles.container}>
      <Text style={styles.title}>What should{'\n'}friends call you?</Text>
      <Text style={styles.sub}>Your first name is enough. It shows on pushes and in chats.</Text>
      <TextInput
        style={styles.input}
        value={name}
        onChangeText={(t) => setName(t.slice(0, 40))}
        placeholder="First name"
        placeholderTextColor={colors.subtle}
        autoFocus
        autoCapitalize="words"
        autoComplete="given-name"
        returnKeyType="done"
        onSubmitEditing={save}
        maxLength={40}
      />
      <TouchableOpacity style={[styles.btn, (!clean || saving) && { opacity: 0.4 }]} disabled={!clean || saving} onPress={save}>
        <Text style={styles.btnText}>{saving ? 'saving...' : 'continue →'}</Text>
      </TouchableOpacity>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.black, padding: spacing.lg, gap: 16, justifyContent: 'center' },
  title: { fontFamily: fonts.monoBold, fontSize: 28, color: colors.white },
  sub: { fontFamily: fonts.mono, fontSize: 12, color: colors.muted, lineHeight: 18 },
  input: {
    fontFamily: fonts.monoBold, fontSize: 24, color: colors.white,
    borderBottomWidth: 1, borderBottomColor: colors.border, paddingVertical: 10,
  },
  btn: { backgroundColor: colors.accent, padding: 16, alignItems: 'center', borderRadius: 12, marginTop: 8 },
  btnText: { fontFamily: fonts.monoBold, color: colors.black, fontSize: 14 },
})
