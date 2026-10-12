import { Share } from 'react-native'
import * as SMS from 'expo-sms'
import { buildInviteMessage, pushLink } from './inviteMessage'

// Where the web response page lives (Netlify). Set in .env; see .env.example.
export const WEB_BASE_URL = process.env.EXPO_PUBLIC_WEB_BASE_URL ?? 'https://push-app.netlify.app'
// Where people install the app (TestFlight public link now, App Store later). Setting, not hard-coded.
export const APP_INSTALL_URL = process.env.EXPO_PUBLIC_APP_INSTALL_URL ?? ''

export function linkFor(shareToken: string): string {
  return pushLink(WEB_BASE_URL, shareToken)
}

// Invites are sent from the sender's own phone: no server SMS, no cost to us.
export async function inviteBySms(opts: {
  phones: string[]
  senderName: string | null
  question: string
  shareToken: string
}): Promise<'sent' | 'cancelled' | 'unavailable'> {
  const message = buildInviteMessage({
    senderName: opts.senderName,
    question: opts.question,
    link: linkFor(opts.shareToken),
  })
  if (!(await SMS.isAvailableAsync())) {
    await Share.share({ message })
    return 'unavailable'
  }
  const { result } = await SMS.sendSMSAsync(opts.phones, message)
  return result === 'cancelled' ? 'cancelled' : 'sent'
}

// "Drop it into a group chat": native share sheet with the same message.
export async function shareInvite(opts: {
  senderName: string | null
  question: string
  shareToken: string
}): Promise<void> {
  await Share.share({
    message: buildInviteMessage({
      senderName: opts.senderName,
      question: opts.question,
      link: linkFor(opts.shareToken),
    }),
  })
}
