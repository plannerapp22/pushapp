import { useEffect, useRef } from 'react'
import { StatusBar } from 'expo-status-bar'
import * as SplashScreen from 'expo-splash-screen'
import { useFonts, SpaceMono_400Regular, SpaceMono_700Bold } from '@expo-google-fonts/space-mono'
import { DMSans_400Regular, DMSans_500Medium } from '@expo-google-fonts/dm-sans'
import * as Notifications from 'expo-notifications'
import { CommonActions } from '@react-navigation/native'
import RootNavigator, { navigationRef } from './src/navigation'

SplashScreen.preventAutoHideAsync()

export default function App() {
  const [fontsLoaded] = useFonts({
    SpaceMono: SpaceMono_400Regular,
    SpaceMono_Bold: SpaceMono_700Bold,
    DMSans: DMSans_400Regular,
    DMSans_Medium: DMSans_500Medium,
  })

  const notificationListener = useRef<Notifications.EventSubscription | null>(null)
  const responseListener = useRef<Notifications.EventSubscription | null>(null)

  useEffect(() => {
    if (fontsLoaded) {
      SplashScreen.hideAsync()
    }
  }, [fontsLoaded])

  useEffect(() => {
    // Foreground notification display (already configured in notifications.ts)
    // Listener for notifications received while app is foregrounded
    notificationListener.current = Notifications.addNotificationReceivedListener(() => {
      // Nothing needed — the notification handler in notifications.ts shows the alert
    })

    // Listener for when the user taps a notification
    responseListener.current = Notifications.addNotificationResponseReceivedListener(
      (response) => {
        const pushId = response.notification.request.content.data?.pushId as string | undefined
        if (pushId && navigationRef.isReady()) {
          // Navigate to PushDetail inside the home stack
          navigationRef.dispatch(
            CommonActions.navigate({
              name: 'PushDetail',
              params: { pushId },
            })
          )
        }
      }
    )

    return () => {
      notificationListener.current?.remove()
      responseListener.current?.remove()
    }
  }, [])

  if (!fontsLoaded) return null

  return (
    <>
      <StatusBar style="light" />
      <RootNavigator />
    </>
  )
}
