// Stable machine-readable codes, not localized messages: the frontend already owns every string
// a user sees (src/i18n/locales/{fr,en}.json's auth.errors.*) — duplicating translated copy
// here would just give the two codebases two sources of truth to keep in sync. The frontend
// maps `code` (and `field`/`retryAfterSeconds`, when present) to its own existing i18n keys.
export class ApiError extends Error {
  readonly statusCode: number
  readonly code: string
  readonly field?: string
  readonly retryAfterSeconds?: number

  constructor(statusCode: number, code: string, options?: { field?: string; retryAfterSeconds?: number }) {
    super(code)
    this.statusCode = statusCode
    this.code = code
    this.field = options?.field
    this.retryAfterSeconds = options?.retryAfterSeconds
  }
}

export const Errors = {
  validation: (field: string, code: string) => new ApiError(400, code, { field }),
  unauthenticated: () => new ApiError(401, 'UNAUTHENTICATED'),
  invalidCredentials: () => new ApiError(401, 'INVALID_CREDENTIALS'),
  forbidden: () => new ApiError(403, 'FORBIDDEN'),
  accountSuspended: () => new ApiError(403, 'ACCOUNT_SUSPENDED'),
  accountBanned: () => new ApiError(403, 'ACCOUNT_BANNED'),
  slotTaken: () => new ApiError(409, 'SLOT_TAKEN'),
  invalidTransition: () => new ApiError(409, 'INVALID_TRANSITION'),
  /** The dossier's documents were deleted under the retention rule; sending it again would send nothing. */
  kycDocumentsExpired: () => new ApiError(409, 'KYC_DOCUMENTS_EXPIRED'),
  cancelWindowClosed: () => new ApiError(403, 'CANCEL_WINDOW_CLOSED'),
  readOnly: () => new ApiError(403, 'READ_ONLY'),
  emailTaken: () => new ApiError(409, 'EMAIL_TAKEN', { field: 'email' }),
  phoneTaken: () => new ApiError(409, 'PHONE_TAKEN', { field: 'phone' }),
  otpInvalid: () => new ApiError(400, 'OTP_INVALID'),
  otpExpired: () => new ApiError(400, 'OTP_EXPIRED'),
  otpResendTooSoon: (retryAfterSeconds: number) => new ApiError(429, 'OTP_RESEND_TOO_SOON', { retryAfterSeconds }),
  otpRateLimited: () => new ApiError(429, 'OTP_RATE_LIMITED'),
  /**
   * The code could not leave on WhatsApp: most often a number without WhatsApp (§6.3.1, SMS off).
   * 422, not 5xx: an expected outcome for the person, not a server fault to report to Sentry.
   */
  otpDeliveryFailed: () => new ApiError(422, 'OTP_DELIVERY_FAILED'),
  linkExpired: () => new ApiError(400, 'LINK_EXPIRED'),
  notFound: () => new ApiError(404, 'NOT_FOUND'),
  /** The public contact form has a per-IP ceiling (§14.1); this is it being hit. */
  contactRateLimited: () => new ApiError(429, 'CONTACT_RATE_LIMITED'),
  /** An upload exceeded its per-asset ceiling (§9.1). 413 rather than 400: the request was
   *  well-formed, it was simply too big. */
  fileTooLarge: () => new ApiError(413, 'FILE_TOO_LARGE', { field: 'file' }),
  /**
   * Mobile Money is not configured on this deployment (§10.5).
   *
   * 503 rather than 500: the request was valid and the service is simply unavailable. Refusing
   * outright is deliberate — the alternative would be to grant the subscription without taking
   * payment, which is the bug this replaces.
   */
  /**
   * The credential endpoint is locked after too many failures (§5.2's auth_throttle).
   *
   * Deliberately distinct from INVALID_CREDENTIALS: the caller needs to know that waiting is the
   * answer, not another guess. It reveals nothing about the account — the same lock is returned
   * whether or not the address exists, because the counter is keyed before anything is looked up.
   */
  loginRateLimited: () => new ApiError(429, 'LOGIN_RATE_LIMITED'),
  /**
   * Too many wrong superadmin codes from this admin session (§6.5).
   *
   * The code guards the creation of back-office credentials, so a signed-in admin, or whoever
   * stole their session, must not be able to guess it at request speed.
   */
  superadminCodeRateLimited: () => new ApiError(429, 'SUPERADMIN_CODE_RATE_LIMITED', { field: 'superadminCode' }),
  /** The admin already chose their own password: there is no invitation left to resend. */
  adminAlreadyActive: () => new ApiError(409, 'ADMIN_ALREADY_ACTIVE'),
  /** An invitation went to this admin less than a minute ago (REINVITE_COOLDOWN_SECONDS). */
  adminInviteTooSoon: () => new ApiError(429, 'ADMIN_INVITE_TOO_SOON'),
  paymentsNotConfigured: () => new ApiError(503, 'PAYMENTS_NOT_CONFIGURED'),
  /** §10.2: nothing about a subscription can be done before the business's file is validated. */
  kycNotValidated: () => new ApiError(409, 'KYC_NOT_VALIDATED'),
  /** Two categories must not read the same to a visitor (migration 0025's unique index). */
  categoryNameTaken: () => new ApiError(409, 'CATEGORY_NAME_TAKEN', { field: 'nameFr' }),
  /** A category some business belongs to cannot be deleted, only hidden. */
  categoryInUse: () => new ApiError(409, 'CATEGORY_IN_USE'),
  /** The onboarding needs at least one category to offer. */
  lastCategory: () => new ApiError(409, 'LAST_CATEGORY'),
  /**
   * The provider refused or could not be reached while starting a collection.
   *
   * 502: nothing is wrong with the caller's request, the upstream failed. The attempt is still
   * recorded as a failed payment, so §10.5's attempt count stays honest.
   */
  paymentInitFailed: () => new ApiError(502, 'PAYMENT_INIT_FAILED'),
  /**
   * A collection is already awaiting the subscriber's approval (§10.5).
   *
   * Starting a second one would ask them to approve two debits for the same period.
   */
  paymentAlreadyPending: () => new ApiError(409, 'PAYMENT_ALREADY_PENDING'),
}
