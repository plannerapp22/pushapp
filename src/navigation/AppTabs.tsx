import React from 'react'
import { View, Text } from 'react-native'
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs'
import type { AppTabsParamList } from '../types/navigation'
import { colors, fonts } from '../lib/theme'
import HomeStack from './HomeStack'
import ActivityScreen from '../screens/app/ActivityScreen'
import ProfileScreen from '../screens/app/ProfileScreen'

const Tab = createBottomTabNavigator<AppTabsParamList>()

function TabIcon({ focused, label }: { focused: boolean; label: string }) {
  return (
    <View style={{ alignItems: 'center', gap: 5 }}>
      <View
        style={{
          width: 18,
          height: 18,
          backgroundColor: focused ? colors.white : 'transparent',
          borderRadius: 3,
          borderWidth: focused ? 0 : 1,
          borderColor: focused ? 'transparent' : colors.subtle,
        }}
      />
      <Text
        style={{
          fontFamily: fonts.mono,
          fontSize: 8,
          color: focused ? colors.white : colors.muted,
          letterSpacing: 1,
          textTransform: 'uppercase',
        }}
      >
        {label}
      </Text>
    </View>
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
          height: 72,
          paddingBottom: 12,
          paddingTop: 8,
        },
        tabBarActiveTintColor: colors.white,
      }}
    >
      <Tab.Screen
        name="Feed"
        component={HomeStack}
        options={{
          tabBarIcon: ({ focused }) => <TabIcon focused={focused} label="feed" />,
        }}
      />
      <Tab.Screen
        name="Activity"
        component={ActivityScreen}
        options={{
          tabBarIcon: ({ focused }) => <TabIcon focused={focused} label="activity" />,
        }}
      />
      <Tab.Screen
        name="Profile"
        component={ProfileScreen}
        options={{
          tabBarIcon: ({ focused }) => <TabIcon focused={focused} label="profile" />,
        }}
      />
    </Tab.Navigator>
  )
}
