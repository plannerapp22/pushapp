import * as Notifications from 'expo-notifications'
import Constants from 'expo-constants'
import { Platform } from 'react-native'
import { supabase } from './supabase'

// ─── Configure how notifications appear when app is in foreground ────────────
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
})

// ─── Register device for push notifications ──────────────────────────────────
// Saves the Expo push token to the current user's profile row.
// Requires: profiles table has an expo_push_token TEXT column.
// SQL to add: ALTER TABLE profiles ADD COLUMN IF NOT EXISTS expo_push_token TEXT;
export async function registerForPushNotifications(): Promise<string | null> {
  // Push notifications only work on physical devices (and in custom dev builds)
  if (Platform.OS === 'web') return null

  // Request permission
  const { status: existingStatus } = await Notifications.getPermissionsAsync()
  let finalStatus = existingStatus

  if (existingStatus !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync()
    finalStatus = status
  }

  if (finalStatus !== 'granted') return null

  // Get the token
  let token: string | null = null
  try {
    const result = await Notifications.getExpoPushTokenAsync({
      projectId: Constants.expoConfig?.extra?.eas?.projectId,
    })
    token = result.data
  } catch {
    return null
  }

  if (!token) return null

  // Save token to Supabase profile
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (user) {
    await supabase
      .from('profiles')
      .update({ expo_push_token: token })
      .eq('id', user.id)
  }

  return token
}

// Notifications are sent by the server (database triggers + the send-notifications function).
