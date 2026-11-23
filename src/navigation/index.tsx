import React, { useEffect, useState } from 'react'
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native'
import { Session } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { registerForPushNotifications } from '../lib/notifications'
import AuthStack from './AuthStack'
import AppTabs from './AppTabs'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import NameScreen from '../screens/auth/NameScreen'
import ContactsSyncScreen, { CONTACTS_PROMPTED_KEY } from '../screens/auth/ContactsSyncScreen'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { hasContactsSynced } from '../lib/contacts'

// Exported so App.tsx can drive notification-tap navigation from outside the tree
export const navigationRef = createNavigationContainerRef()

export default function RootNavigator() {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [needsName, setNeedsName] = useState(false)
  const [needsContacts, setNeedsContacts] = useState(false)

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session)
      setLoading(false)
    })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session)

      // Register for push notifications on every sign-in / session restore
      if (session?.user) {
        registerForPushNotifications()
      }
    })

    return () => subscription.unsubscribe()
  }, [])

  // After sign-in, ask for a first name once if the profile has none.
  useEffect(() => {
    if (!session?.user) {
      setNeedsName(false)
      setNeedsContacts(false)
      return
    }
    // Contacts step: once, until they sync or skip.
    Promise.all([AsyncStorage.getItem(CONTACTS_PROMPTED_KEY), hasContactsSynced()])
      .then(([prompted, synced]) => setNeedsContacts(!prompted && !synced))
      .catch(() => setNeedsContacts(false))
    supabase
      .from('profiles')
      .select('display_name')
      .eq('id', session.user.id)
      .single()
      .then(({ data }) => setNeedsName(!!data && !(data.display_name ?? '').trim()))
  }, [session?.user?.id])

  if (loading) return null

  return (
    <NavigationContainer ref={navigationRef}>
      {session ? (
        needsName ? (
          <SafeAreaProvider><NameScreen onDone={() => setNeedsName(false)} /></SafeAreaProvider>
        ) : needsContacts ? (
          <SafeAreaProvider><ContactsSyncScreen onDone={() => setNeedsContacts(false)} /></SafeAreaProvider>
        ) : (
          <AppTabs />
        )
      ) : (
        <AuthStack />
      )}
    </NavigationContainer>
  )
}
