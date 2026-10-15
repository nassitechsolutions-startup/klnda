import type { EmailProvider, PasswordResetEmail } from '../email.js'
import type { ZinduaClient } from './zindua.js'

export interface ZinduaEmailProviderOptions {
  zindua: ZinduaClient
  /** Zindua template slug for the reset link — the spec's `password_reset` template_key (§15). */
  passwordResetTemplate: string
}

/**
 * Transactional e-mail over Zindua. The reset URL is passed as a template variable rather than
 * assembled into a body here, so the message copy and its fr/en variants stay in the provider's
 * templates and the server ships no user-facing text.
 */
export class ZinduaEmailProvider implements EmailProvider {
  private readonly options: ZinduaEmailProviderOptions

  constructor(options: ZinduaEmailProviderOptions) {
    this.options = options
  }

  async sendPasswordResetEmail(message: PasswordResetEmail): Promise<void> {
    await this.options.zindua.send({
      to: message.to,
      channel: 'email',
      template: this.options.passwordResetTemplate,
      locale: message.locale,
      variables: { resetUrl: message.resetUrl, ttlMinutes: String(message.ttlMinutes) },
    })
  }
}
