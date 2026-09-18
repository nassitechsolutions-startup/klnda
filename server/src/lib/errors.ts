// Stable machine-readable codes, not localized messages: the frontend already owns every string
// a user sees (src/i18n/locales/{fr,en}.json's auth.errors.*) — duplicating translated copy
// here would just give the two codebases two sources of truth to keep in sync. The frontend
// maps `code` (and `field`, when present) to its own existing i18n keys.
export class ApiError extends Error {
  readonly statusCode: number
  readonly code: string
  readonly field?: string

  constructor(statusCode: number, code: string, field?: string) {
    super(code)
    this.statusCode = statusCode
    this.code = code
    this.field = field
  }
}

export const Errors = {
  validation: (field: string, code: string) => new ApiError(400, code, field),
  unauthenticated: () => new ApiError(401, 'UNAUTHENTICATED'),
  invalidCredentials: () => new ApiError(401, 'INVALID_CREDENTIALS'),
  accountSuspended: () => new ApiError(403, 'ACCOUNT_SUSPENDED'),
  accountBanned: () => new ApiError(403, 'ACCOUNT_BANNED'),
  emailTaken: () => new ApiError(409, 'EMAIL_TAKEN', 'email'),
  phoneTaken: () => new ApiError(409, 'PHONE_TAKEN', 'phone'),
  otpInvalid: () => new ApiError(400, 'OTP_INVALID'),
  otpExpired: () => new ApiError(400, 'OTP_EXPIRED'),
  otpResendTooSoon: (retryAfterSeconds: number) => new ApiError(429, 'OTP_RESEND_TOO_SOON', String(retryAfterSeconds)),
  otpRateLimited: () => new ApiError(429, 'OTP_RATE_LIMITED'),
  notFound: () => new ApiError(404, 'NOT_FOUND'),
}
