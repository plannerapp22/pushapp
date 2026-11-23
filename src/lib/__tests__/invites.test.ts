import { describe, it, expect } from 'vitest'
import { buildInviteMessage, pushLink } from '../inviteMessage'

describe('invite message', () => {
  it('builds the web link from the base url and token', () => {
    expect(pushLink('https://push-app.netlify.app/', 'abc123')).toBe('https://push-app.netlify.app/p/abc123')
    expect(pushLink('https://push-app.netlify.app', 'abc123')).toBe('https://push-app.netlify.app/p/abc123')
  })
  it('includes sender, question and link', () => {
    const m = buildInviteMessage({ senderName: 'Ben', question: 'Drinks tonight?', link: 'https://x/p/t' })
    expect(m).toBe('Ben: Drinks tonight?\n\nYes or no here: https://x/p/t')
  })
  it('falls back to a generic sender', () => {
    expect(buildInviteMessage({ senderName: null, question: 'Coffee?', link: 'https://x/p/t' })).toMatch(/^Someone: Coffee\?/)
  })
})
