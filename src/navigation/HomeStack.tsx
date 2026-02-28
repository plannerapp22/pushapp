import React from 'react'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import type { HomeStackParamList } from '../types/navigation'
import HomeScreen from '../screens/app/HomeScreen'
import CreatePushScreen from '../screens/app/CreatePushScreen'
import PushDetailScreen from '../screens/app/PushDetailScreen'
import ChatScreen from '../screens/app/ChatScreen'

const Stack = createNativeStackNavigator<HomeStackParamList>()

export default function HomeStack() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="Home" component={HomeScreen} />
      <Stack.Screen
        name="CreatePush"
        component={CreatePushScreen}
        options={{ presentation: 'modal' }}
      />
      <Stack.Screen name="PushDetail" component={PushDetailScreen} />
      <Stack.Screen name="Chat" component={ChatScreen} />
    </Stack.Navigator>
  )
}
