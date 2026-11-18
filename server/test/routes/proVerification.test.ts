import { describe, expect, it } from 'vitest'
import { createOwnerSession, createTestBusiness, createVerifiedClientSession } from '../helpers/fixtures.js'
import { buildTestApp } from '../helpers/testApp.js'
import { testDb } from '../helpers/testDb.js'

async function ownerOf(app: ReturnType<typeof buildTestApp>['app'], opts: Parameters<typeof createTestBusiness>[0] = {}) {
  const business = await createTestBusiness(opts)
  const { cookie } = await createOwnerSession(app, business.ownerEmail)
  return { ...business, cookie }
}

/** The two KYC pieces of §9.0, as the onboarding submit would have stored them. */
async function addDocuments(businessId: string) {
  await testDb().query(
    `INSERT INTO kyc_documents (business_id, kind, file_url, mime_type, size_bytes)
     VALUES ($1, 'RCCM', 'data:application/pdf;base64,AAAA', 'application/pdf', 4),
            ($1, 'NIU', 'data:application/pdf;base64,BBBB', 'application/pdf', 4)`,
    [businessId],
  )
}

async function setKyc(
  businessId: string,
  opts: { status: string; reason?: string | null; submittedAt?: string; reviewedAt?: string | null },
) {
  await testDb().query(
    `UPDATE businesses
        SET kyc_status = $2::kyc_status,
            kyc_reason = $3,
            kyc_submitted_at = COALESCE($4::timestamptz, kyc_submitted_at, now()),
            kyc_reviewed_at = $5::timestamptz
      WHERE id = $1`,
    [businessId, opts.status, opts.reason ?? null, opts.submittedAt ?? null, opts.reviewedAt ?? null],
  )
}

describe('GET /api/pro/booking-link', () => {
  it('refuses anyone but the owning business', async () => {
    const { app } = buildTestApp()

    const anonymous = await app.inject({ method: 'GET', url: '/api/pro/booking-link' })
    expect(anonymous.statusCode).toBe(401)

    const client = await createVerifiedClientSession(app)
    const asClient = await app.inject({ method: 'GET', url: '/api/pro/booking-link', headers: { cookie: client.cookie } })
    expect(asClient.statusCode).toBe(403)
  })

  it('returns the public url, a QR and the share text', async () => {
    const { app } = buildTestApp()
    const owner = await ownerOf(app)

    const response = await app.inject({ method: 'GET', url: '/api/pro/booking-link', headers: { cookie: owner.cookie } })

    expect(response.statusCode).toBe(200)
    const body = response.json()
    expect(body.url).toContain(`/${owner.slug}`)
    expect(body.qrPngDataUrl.startsWith('data:image/png;base64,')).toBe(true)
    expect(body.whatsappText).toContain(body.url)
  })

  // The Host header is attacker-controlled, and this string is what a business prints on a
  // flyer. A poisoned Host would mint a link pointing at someone else's domain.
  it('ignores the Host header when building the url', async () => {
    const { app } = buildTestApp()
    const owner = await ownerOf(app)

    const response = await app.inject({
      method: 'GET',
      url: '/api/pro/booking-link',
      headers: { cookie: owner.cookie, host: 'evil.example.com', 'x-forwarded-host': 'evil.example.com' },
    })

    expect(response.json().url).not.toContain('evil.example.com')
  })

  it('writes the share text in the owner locale', async () => {
    const { app } = buildTestApp()
    const owner = await ownerOf(app)
    await testDb().query('UPDATE users SET locale = $2 WHERE id = $1', [owner.ownerId, 'en'])

    const response = await app.inject({ method: 'GET', url: '/api/pro/booking-link', headers: { cookie: owner.cookie } })

    expect(response.json().whatsappText).toMatch(/^Book at /)
  })

  // §9.7: a business whose subscription is cut keeps read access to its espace pro, and the link
  // is a read. Its public page stays online, it simply takes no bookings.
  it('still answers when the subscription is cut', async () => {
    const { app } = buildTestApp()
    const owner = await ownerOf(app, { subscriptionStatus: 'COUPE' })

    const response = await app.inject({ method: 'GET', url: '/api/pro/booking-link', headers: { cookie: owner.cookie } })

    expect(response.statusCode).toBe(200)
  })
})

describe('GET /api/pro/verification', () => {
  it('refuses a client account', async () => {
    const { app } = buildTestApp()
    const client = await createVerifiedClientSession(app)

    const response = await app.inject({ method: 'GET', url: '/api/pro/verification', headers: { cookie: client.cookie } })

    expect(response.statusCode).toBe(403)
  })

  it('reports an approved file with its review date and no motive', async () => {
    const { app } = buildTestApp()
    const owner = await ownerOf(app)
    await addDocuments(owner.businessId)
    await setKyc(owner.businessId, { status: 'VALIDE', reviewedAt: '2026-06-12T10:00:00Z' })

    const response = await app.inject({ method: 'GET', url: '/api/pro/verification', headers: { cookie: owner.cookie } })

    expect(response.json()).toMatchObject({ status: 'VALIDE', reason: null, canResubmit: false })
    expect(response.json().statusDate).toBe('2026-06-12T10:00:00.000Z')
  })

  // The 48-working-hour promise of §9.3 is counted from the submission, so a pending file shows
  // when it was sent.
  it('reports a pending file with its submission date', async () => {
    const { app } = buildTestApp()
    const owner = await ownerOf(app)
    await setKyc(owner.businessId, { status: 'ATTENTE', submittedAt: '2026-07-14T09:00:00Z', reviewedAt: null })

    const response = await app.inject({ method: 'GET', url: '/api/pro/verification', headers: { cookie: owner.cookie } })

    expect(response.json()).toMatchObject({ status: 'ATTENTE', reason: null, canResubmit: false })
    expect(response.json().statusDate).toBe('2026-07-14T09:00:00.000Z')
  })

  it('reports a rejection with its motive and the right to resubmit', async () => {
    const { app } = buildTestApp()
    const owner = await ownerOf(app)
    await setKyc(owner.businessId, { status: 'REJETE', reason: 'Document illisible', reviewedAt: '2026-07-15T11:00:00Z' })

    const response = await app.inject({ method: 'GET', url: '/api/pro/verification', headers: { cookie: owner.cookie } })

    expect(response.json()).toMatchObject({ status: 'REJETE', reason: 'Document illisible', canResubmit: true })
  })

  // §9.4: a suspension is lifted by an admin, so the motive is shown but resubmission is not
  // offered — it would promise a route out that does not exist.
  it('reports a suspension with its motive but no right to resubmit', async () => {
    const { app } = buildTestApp()
    const owner = await ownerOf(app)
    await setKyc(owner.businessId, { status: 'SUSPENDU', reason: 'Signalements répétés', reviewedAt: '2026-07-15T11:00:00Z' })

    const response = await app.inject({ method: 'GET', url: '/api/pro/verification', headers: { cookie: owner.cookie } })

    expect(response.json()).toMatchObject({ status: 'SUSPENDU', reason: 'Signalements répétés', canResubmit: false })
  })

  // An approved file may still carry the motive of an earlier rejection. Showing it next to
  // "Validé" would be baffling.
  it('withholds a stale motive on an approved file', async () => {
    const { app } = buildTestApp()
    const owner = await ownerOf(app)
    await setKyc(owner.businessId, { status: 'VALIDE', reason: 'Ancien motif de rejet', reviewedAt: '2026-06-12T10:00:00Z' })

    const response = await app.inject({ method: 'GET', url: '/api/pro/verification', headers: { cookie: owner.cookie } })

    expect(response.json().reason).toBeNull()
    expect(response.payload).not.toContain('Ancien motif de rejet')
  })

  it('lists the two current KYC documents', async () => {
    const { app } = buildTestApp()
    const owner = await ownerOf(app)
    await addDocuments(owner.businessId)

    const response = await app.inject({ method: 'GET', url: '/api/pro/verification', headers: { cookie: owner.cookie } })

    // RCCM first: ordering by a Postgres enum follows its declaration order, not the alphabet,
    // and kyc_doc_kind is declared ('RCCM','NIU') — the order §9.0 names the two pieces in.
    expect(response.json().documents.map((d: { kind: string }) => d.kind)).toEqual(['RCCM', 'NIU'])
  })

  // After a resubmission the business should see what it most recently sent, not the rejected
  // pages alongside them.
  it('omits superseded documents', async () => {
    const { app } = buildTestApp()
    const owner = await ownerOf(app)
    await addDocuments(owner.businessId)
    await testDb().query("UPDATE kyc_documents SET superseded_at = now() WHERE business_id = $1 AND kind = 'RCCM'", [
      owner.businessId,
    ])

    const response = await app.inject({ method: 'GET', url: '/api/pro/verification', headers: { cookie: owner.cookie } })

    expect(response.json().documents.map((d: { kind: string }) => d.kind)).toEqual(['NIU'])
  })
})

describe('POST /api/pro/verification/resubmit', () => {
  it('moves a rejected file back to pending with no admin action', async () => {
    const { app } = buildTestApp()
    const owner = await ownerOf(app)
    await addDocuments(owner.businessId)
    await setKyc(owner.businessId, { status: 'REJETE', reason: 'Document illisible', reviewedAt: '2026-07-15T11:00:00Z' })

    const response = await app.inject({ method: 'POST', url: '/api/pro/verification/resubmit', headers: { cookie: owner.cookie } })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ status: 'ATTENTE', reason: null, canResubmit: false })

    const stored = await testDb().query<{ kyc_status: string; kyc_reason: string | null; kyc_reviewed_at: Date | null }>(
      'SELECT kyc_status, kyc_reason, kyc_reviewed_at FROM businesses WHERE id = $1',
      [owner.businessId],
    )
    expect(stored.rows[0]?.kyc_status).toBe('ATTENTE')
    // Cleared with the status: the old motive described a file that has been replaced, and
    // leaving it would show a rejection reason on a pending file.
    expect(stored.rows[0]?.kyc_reason).toBeNull()
    expect(stored.rows[0]?.kyc_reviewed_at).toBeNull()
  })

  it('increments the submission number on the current documents', async () => {
    const { app } = buildTestApp()
    const owner = await ownerOf(app)
    await addDocuments(owner.businessId)
    await setKyc(owner.businessId, { status: 'REJETE', reason: 'Document illisible' })

    await app.inject({ method: 'POST', url: '/api/pro/verification/resubmit', headers: { cookie: owner.cookie } })

    const stored = await testDb().query<{ submission_no: number }>(
      'SELECT submission_no FROM kyc_documents WHERE business_id = $1 AND superseded_at IS NULL',
      [owner.businessId],
    )
    expect(stored.rows.every((row) => row.submission_no === 2)).toBe(true)
  })

  // A transition the state machine does not have is a 409, not a silent no-op that would leave
  // the screen claiming success.
  it.each(['ATTENTE', 'VALIDE', 'SUSPENDU'])('refuses to resubmit from %s', async (status) => {
    const { app } = buildTestApp()
    const owner = await ownerOf(app)
    await setKyc(owner.businessId, { status })

    const response = await app.inject({ method: 'POST', url: '/api/pro/verification/resubmit', headers: { cookie: owner.cookie } })

    expect(response.statusCode).toBe(409)
    expect(response.json()).toMatchObject({ error: { code: 'INVALID_TRANSITION' } })
  })

  it('refuses a client account', async () => {
    const { app } = buildTestApp()
    const client = await createVerifiedClientSession(app)

    const response = await app.inject({ method: 'POST', url: '/api/pro/verification/resubmit', headers: { cookie: client.cookie } })

    expect(response.statusCode).toBe(403)
  })

  // §9.3 says the redeposit reopens the review automatically. A business in read-only because its
  // subscription is cut still needs that route out of a rejection, since being rejected is
  // precisely why it is not earning.
  it('works even when the subscription is cut', async () => {
    const { app } = buildTestApp()
    const owner = await ownerOf(app, { subscriptionStatus: 'COUPE' })
    // A real dossier always has its documents; without them the resubmission is refused as
    // expired (see test/lib/jobs/kycRetention.test.ts), which is not what this case is about.
    await addDocuments(owner.businessId)
    await setKyc(owner.businessId, { status: 'REJETE', reason: 'Document illisible' })

    const response = await app.inject({ method: 'POST', url: '/api/pro/verification/resubmit', headers: { cookie: owner.cookie } })

    expect(response.statusCode).toBe(200)
  })
})
