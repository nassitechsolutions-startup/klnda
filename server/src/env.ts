function required(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set — copy server/.env.example to server/.env and fill it in.`)
  return value
}

export const env = {
  databaseUrl: required('DATABASE_URL'),
  port: Number(process.env.PORT ?? 8787),
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
  cookieSecret: required('COOKIE_SECRET'),
  // Base URL of the frontend — used to build the password-reset link (server/src/routes/auth.ts).
  appUrl: process.env.APP_URL ?? 'http://localhost:5173',
  isProduction: process.env.NODE_ENV === 'production',
}
