import type { Locale } from './providers/types.js'

export interface PasswordResetEmail {
  to: string
  resetUrl: string
  locale: Locale
  /** Link lifetime in minutes, stated in the message body (spec §6.4: 30 minutes). */
  ttlMinutes: number
}

// Transactional e-mail goes out through Zindua (lib/providers/zinduaEmail.ts), wired in
// server.ts. This interface keeps the route handlers independent of that choice.
export interface EmailProvider {
  sendPasswordResetEmail(message: PasswordResetEmail): Promise<void>
}

// Dev-only stand-in: logs the link server-side instead of delivering it. Never used when
// env.isProduction is true — server.ts refuses to start without a real provider then.
export class ConsoleEmailProvider implements EmailProvider {
  async sendPasswordResetEmail(message: PasswordResetEmail): Promise<void> {
    console.log(`[dev email] password reset link for ${message.to}: ${message.resetUrl}`)
  }
}
