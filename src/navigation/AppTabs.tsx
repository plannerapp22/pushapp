import React from 'react'
import { View } from 'react-native'
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs'
import type { AppTabsParamList } from '../types/navigation'
import { colors } from '../lib/theme'
import HomeScreen from '../screens/app/HomeScreen'
import ActivityScreen from '../screens/app/ActivityScreen'
import ProfileScreen from '../screens/app/ProfileScreen'

const Tab = createBottomTabNavigator<AppTabsParamList>()

function TabIcon({ focused }: { focused: boolean }) {
  return (
    <View
      style={{
        width: 20,
        height: 20,
        backgroundColor: focused ? colors.white : 'transparent',
        borderRadius: 4,
        borderWidth: focused ? 0 : 1,
        borderColor: colors.border,
      }}
    />
  )
}

export default function AppTabs() {
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarShowLabel: false,
        tabBarStyle: {
          backgroundColor: colors.black,
          borderTopColor: colors.border,
          borderTopWidth: 1,
          height: 64,
          paddingBottom: 10,
          paddingTop: 10,
        },
        tabBarIcon: ({ focused }) => <TabIcon focused={focused} />,
        tabBarActiveTintColor: colors.white,
      }}
    >
      <Tab.Screen name="Feed" component={HomeScreen} />
      <Tab.Screen name="Activity" component={ActivityScreen} />
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
  )
}
