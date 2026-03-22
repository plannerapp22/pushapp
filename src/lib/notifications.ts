import * as Notifications from 'expo-notifications'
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
      projectId: '29610115-ca12-4bd5-844e-daa828ff5fc6',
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

// ─── Send a push notification via Expo Push API ──────────────────────────────
// Called directly from the client — no server needed for MVP.
export async function sendPushNotification({
  to,
  title,
  body,
  data = {},
}: {
  to: string | string[]
  title: string
  body: string
  data?: Record<string, unknown>
}): Promise<void> {
  const tokens = Array.isArray(to) ? to : [to]
  const validTokens = tokens.filter((t) => t && t.startsWith('ExponentPushToken'))

  if (validTokens.length === 0) return

  const messages = validTokens.map((token) => ({
    to: token,
    sound: 'default',
    title,
    body,
    data,
  }))

  try {
    await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Accept-Encoding': 'gzip, deflate',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(messages),
    })
  } catch {
    // Non-fatal — notifications are best-effort
  }
}

// ─── Fetch push tokens for a list of user IDs ────────────────────────────────
export async function getPushTokensForUsers(
  userIds: string[]
): Promise<{ userId: string; token: string }[]> {
  if (userIds.length === 0) return []

  const { data } = await supabase
    .from('profiles')
    .select('id, expo_push_token')
    .in('id', userIds)
    .not('expo_push_token', 'is', null)

  return (data ?? [])
    .filter((r) => r.expo_push_token)
    .map((r) => ({ userId: r.id, token: r.expo_push_token as string }))
}
