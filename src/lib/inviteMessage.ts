// Pure helpers for the invite text; the sending itself is in invites.ts.

export function pushLink(webBaseUrl: string, shareToken: string): string {
  return `${webBaseUrl.replace(/\/+$/, '')}/p/${shareToken}`
}

export function buildInviteMessage({
  senderName,
  question,
  link,
}: {
  senderName: string | null
  question: string
  link: string
}): string {
  return `${senderName?.trim() || 'Someone'}: ${question}\n\nYes or no here: ${link}`
}
