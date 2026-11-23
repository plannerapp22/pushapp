import React, { useEffect, useState } from 'react'
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ScrollView,
  ActivityIndicator,
  Linking,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { supabase } from '../../lib/supabase'
import { colors, fonts, spacing, radius } from '../../lib/theme'
import { syncContacts, hasContactsSynced } from '../../lib/contacts'
import { listBlocked, unblockUser, SUPPORT_EMAIL } from '../../lib/safety'

type Profile = {
  id: string
  phone: string
  display_name: string | null
}

export default function ProfileScreen() {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [displayName, setDisplayName] = useState('')
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [contactsSynced, setContactsSynced] = useState(false)
  const [syncMatchCount, setSyncMatchCount] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [blocked, setBlocked] = useState<{ id: string; name: string }[]>([])

  useEffect(() => {
    loadProfile()
    listBlocked().then(setBlocked)
  }, [])

  const handleDeleteAccount = () => {
    Alert.alert(
      'Delete your account?',
      'This permanently deletes your profile, the pushes you sent and your messages. It cannot be undone.',
      [
        { text: 'Keep my account', style: 'cancel' },
        {
          text: 'Delete everything',
          style: 'destructive',
          onPress: () =>
            Alert.alert('Are you sure?', 'Last chance. Everything will be deleted now.', [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Yes, delete',
                style: 'destructive',
                onPress: async () => {
                  const { error } = await supabase.rpc('delete_my_account')
                  if (error) {
                    Alert.alert('Could not delete', 'Please try again, or contact support.')
                    return
                  }
                  await supabase.auth.signOut()
                },
              },
            ]),
        },
      ]
    )
  }

  const loadProfile = async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) {
      setLoading(false)
      return
    }

    const { data } = await supabase
      .from('profiles')
      .select('id, phone, display_name')
      .eq('id', user.id)
      .single()

    if (data) {
      setProfile(data)
      setDisplayName(data.display_name ?? '')
    }

    const synced = await hasContactsSynced()
    setContactsSynced(synced)
    setLoading(false)
  }

  const handleSaveName = async () => {
    if (!profile) return
    const trimmed = displayName.trim()
    setSaving(true)

    const { error } = await supabase
      .from('profiles')
      .update({ display_name: trimmed || null })
      .eq('id', profile.id)

    if (error) {
      Alert.alert('Error', 'Could not save name. Try again.')
    } else {
      setProfile((p) => (p ? { ...p, display_name: trimmed || null } : p))
      setEditing(false)
    }
    setSaving(false)
  }

  const handleSyncContacts = async () => {
    setSyncing(true)
    let result
    try {
      result = await syncContacts()
    } catch {
      setSyncing(false)
      Alert.alert('Could not sync', 'Check your connection and try again in a little while.')
      return
    }
    setSyncing(false)
    setContactsSynced(result.permissionGranted)

    if (!result.permissionGranted) {
      Alert.alert(
        'Permission needed',
        'Go to Settings → Push → Contacts to allow access.',
        [{ text: 'OK' }]
      )
      return
    }

    setSyncMatchCount(result.matchedCount)
  }

  const handleSignOut = () => {
    Alert.alert('Sign out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: () => supabase.auth.signOut(),
      },
    ])
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.loadingWrap}>
          <ActivityIndicator color={colors.muted} size="small" />
        </View>
      </SafeAreaView>
    )
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>profile.</Text>
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        {/* ── Phone (read-only) ────────────────────────────── */}
        <View style={styles.section}>
          <Text style={styles.label}>phone</Text>
          <Text style={styles.valueText}>{profile?.phone ?? '—'}</Text>
        </View>

        {/* ── Display name ─────────────────────────────────── */}
        <View style={styles.section}>
          <Text style={styles.label}>display name</Text>
          {editing ? (
            <View style={styles.editRow}>
              <TextInput
                style={styles.nameInput}
                value={displayName}
                onChangeText={setDisplayName}
                placeholder="your name"
                placeholderTextColor={colors.subtle}
                maxLength={40}
                autoFocus
                returnKeyType="done"
                onSubmitEditing={handleSaveName}
              />
              <TouchableOpacity
                style={[styles.saveBtn, saving && styles.saveBtnDisabled]}
                onPress={handleSaveName}
                disabled={saving}
                activeOpacity={0.8}
              >
                <Text style={styles.saveBtnText}>{saving ? '...' : 'save'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => {
                  setDisplayName(profile?.display_name ?? '')
                  setEditing(false)
                }}
                activeOpacity={0.6}
              >
                <Text style={styles.cancelBtnText}>cancel</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity onPress={() => setEditing(true)} activeOpacity={0.7}>
              <Text style={[styles.valueText, !profile?.display_name && styles.valuePlaceholder]}>
                {profile?.display_name ?? 'tap to add your name →'}
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {/* ── Contacts ─────────────────────────────────────── */}
        <View style={styles.section}>
          <Text style={styles.label}>contacts</Text>
          <Text style={styles.subText}>
            {contactsSynced
              ? syncMatchCount !== null
                ? `${syncMatchCount} friend${syncMatchCount !== 1 ? 's' : ''} found on your last sync.`
                : 'Contacts synced.'
              : 'Not synced yet. Sync to find friends on Push.'}
          </Text>
          <TouchableOpacity
            style={[styles.rowButton, syncing && styles.rowButtonDisabled]}
            onPress={handleSyncContacts}
            disabled={syncing}
            activeOpacity={0.7}
          >
            <Text style={styles.rowButtonText}>
              {syncing ? 'syncing...' : contactsSynced ? 're-sync contacts' : 'sync contacts'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* ── Safety ───────────────────────────────────────── */}
        <View style={styles.section}>
          <Text style={styles.signOutText}>blocked people</Text>
          {blocked.length === 0 ? (
            <Text style={styles.signOutText}>nobody blocked.</Text>
          ) : (
            blocked.map((b) => (
              <TouchableOpacity
                key={b.id}
                onPress={async () => {
                  if (await unblockUser(b.id)) setBlocked((prev) => prev.filter((x) => x.id !== b.id))
                }}
              >
                <Text style={styles.signOutText}>{b.name}  ·  unblock</Text>
              </TouchableOpacity>
            ))
          )}
          {SUPPORT_EMAIL !== '' && (
            <TouchableOpacity onPress={() => Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=Push%20complaint`)}>
              <Text style={styles.signOutText}>report a problem: {SUPPORT_EMAIL}</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* ── Sign out ─────────────────────────────────────── */}
        <View style={styles.section}>
          <TouchableOpacity
            style={styles.signOutButton}
            onPress={handleSignOut}
            activeOpacity={0.7}
          >
            <Text style={styles.signOutText}>sign out</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.signOutButton} onPress={handleDeleteAccount} activeOpacity={0.7}>
            <Text style={[styles.signOutText, { color: '#ff5c5c' }]}>delete account</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.black,
  },
  loadingWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  header: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerTitle: {
    fontFamily: fonts.monoBold,
    fontSize: 18,
    color: colors.white,
    letterSpacing: -0.5,
  },
  scroll: {
    paddingBottom: spacing.xxxl,
  },
  section: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: spacing.sm,
  },
  label: {
    fontFamily: fonts.mono,
    fontSize: 9,
    color: colors.muted,
    letterSpacing: 2,
    textTransform: 'uppercase',
  },
  valueText: {
    fontFamily: fonts.mono,
    fontSize: 15,
    color: colors.white,
    letterSpacing: -0.2,
  },
  valuePlaceholder: {
    color: colors.subtle,
    fontSize: 13,
  },
  editRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  nameInput: {
    flex: 1,
    fontFamily: fonts.mono,
    fontSize: 15,
    color: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: colors.accent,
    paddingVertical: 4,
    letterSpacing: -0.2,
  },
  saveBtn: {
    backgroundColor: colors.accent,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  saveBtnDisabled: {
    opacity: 0.5,
  },
  saveBtnText: {
    fontFamily: fonts.monoBold,
    fontSize: 10,
    color: colors.black,
    letterSpacing: 1.5,
    textTransform: 'uppercase',
  },
  cancelBtn: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
  },
  cancelBtnText: {
    fontFamily: fonts.mono,
    fontSize: 10,
    color: colors.muted,
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  subText: {
    fontFamily: fonts.sans,
    fontSize: 13,
    color: colors.muted,
    lineHeight: 20,
  },
  rowButton: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    marginTop: spacing.xs,
  },
  rowButtonDisabled: {
    opacity: 0.5,
  },
  rowButtonText: {
    fontFamily: fonts.mono,
    fontSize: 11,
    color: colors.white,
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  signOutButton: {
    alignSelf: 'flex-start',
    paddingVertical: spacing.sm,
  },
  signOutText: {
    fontFamily: fonts.mono,
    fontSize: 11,
    color: '#e05555',
    letterSpacing: 1.5,
    textTransform: 'uppercase',
  },
})
