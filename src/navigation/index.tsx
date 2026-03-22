import React, { useEffect, useState } from 'react'
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native'
import { Session } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { registerForPushNotifications } from '../lib/notifications'
import AuthStack from './AuthStack'
import AppTabs from './AppTabs'

// Exported so App.tsx can drive notification-tap navigation from outside the tree
export const navigationRef = createNavigationContainerRef()

export default function RootNavigator() {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)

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

  if (loading) return null

  return (
    <NavigationContainer ref={navigationRef}>
      {session ? <AppTabs /> : <AuthStack />}
    </NavigationContainer>
  )
}
