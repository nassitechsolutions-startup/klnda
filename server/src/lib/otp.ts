import { randomInt } from 'node:crypto'

export function generateOtpCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0')
}

// spec §6.3.1 / §15: WhatsApp first, SMS fallback on delivery failure — neither is wired up yet
// (Meta WhatsApp Business template approval and an SMS gateway are both external, unstarted
// dependencies). This interface is the seam: swap ConsoleOtpProvider for a real one once those
// exist, without touching the route handlers that call it.
export interface OtpProvider {
  sendCode(phoneE164: string, code: string): Promise<void>
}

// Dev-only stand-in: logs the code server-side instead of delivering it. Never used when
// env.isProduction is true — routes/auth.ts refuses to start without a real provider then.
export class ConsoleOtpProvider implements OtpProvider {
  async sendCode(phoneE164: string, code: string): Promise<void> {
    console.log(`[dev otp] would send ${code} to ${phoneE164} via WhatsApp/SMS`)
  }
}
