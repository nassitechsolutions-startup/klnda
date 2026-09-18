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
  isProduction: process.env.NODE_ENV === 'production',
}
