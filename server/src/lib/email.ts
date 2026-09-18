// No transactional-email provider is wired up yet (external, unstarted dependency — same
// situation as WhatsApp/SMS, see lib/otp.ts). This interface is the seam: swap
// ConsoleEmailProvider for a real one (e.g. Resend, Postmark) once one exists, without touching
// the route handlers that call it.
export interface EmailProvider {
  sendPasswordResetEmail(to: string, resetUrl: string): Promise<void>
}

// Dev-only stand-in: logs the link server-side instead of delivering it. Never used when
// env.isProduction is true — server.ts refuses to start without a real provider then.
export class ConsoleEmailProvider implements EmailProvider {
  async sendPasswordResetEmail(to: string, resetUrl: string): Promise<void> {
    console.log(`[dev email] password reset link for ${to}: ${resetUrl}`)
  }
}
