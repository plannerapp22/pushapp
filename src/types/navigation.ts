export type AuthStackParamList = {
  Splash: undefined
  Phone: undefined
  OTP: { phone: string }
  ContactsSync: undefined
}

export type HomeStackParamList = {
  Home: undefined
  CreatePush: undefined
  PushDetail: { pushId: string }
  Chat: { pushId: string }
  ClaimCode: undefined
}

export type AppTabsParamList = {
  Feed: undefined
  History: undefined
  Profile: undefined
}
