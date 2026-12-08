import { describe, expect, it } from 'vitest'
import { IMAGE_LIMITS } from '../../src/lib/imageStore.js'
import { createOwnerSession, createTestBusiness, createVerifiedClientSession } from '../helpers/fixtures.js'
import { buildTestApp } from '../helpers/testApp.js'
import { testDb } from '../helpers/testDb.js'

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

function png(byteLength = 64): Buffer {
  return Buffer.concat([PNG_MAGIC, Buffer.alloc(Math.max(0, byteLength - PNG_MAGIC.length))])
}

/** Hand-built multipart body, so the tests exercise the real parser rather than a stub. */
function multipart(filename: string, contentType: string, bytes: Buffer): { payload: Buffer; headers: Record<string, string> } {
  const boundary = '----klndaTestBoundary'
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`,
    'utf8',
  )
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8')
  return {
    payload: Buffer.concat([head, bytes, tail]),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  }
}

async function ownerOf(app: ReturnType<typeof buildTestApp>['app'], opts: Parameters<typeof createTestBusiness>[0] = {}) {
  const business = await createTestBusiness(opts)
  const { cookie } = await createOwnerSession(app, business.ownerEmail)
  return { ...business, cookie }
}

async function currentProfile(app: ReturnType<typeof buildTestApp>['app'], cookie: string) {
  const response = await app.inject({ method: 'GET', url: '/api/pro/profile', headers: { cookie } })
  return response.json() as Record<string, unknown>
}

describe('GET /api/pro/profile', () => {
  it('refuses anyone but the owning business', async () => {
    const { app } = buildTestApp()

    const anonymous = await app.inject({ method: 'GET', url: '/api/pro/profile' })
    expect(anonymous.statusCode).toBe(401)

    const client = await createVerifiedClientSession(app)
    const asClient = await app.inject({ method: 'GET', url: '/api/pro/profile', headers: { cookie: client.cookie } })
    expect(asClient.statusCode).toBe(403)
  })

  it('returns the editable fields plus the slug and city', async () => {
    const { app } = buildTestApp()
    const owner = await ownerOf(app)

    const profile = await currentProfile(app, owner.cookie)

    expect(profile).toMatchObject({
      slug: owner.slug,
      name: 'Test Salon',
      address: 'Rue Test',
      area: 'Bonapriso',
      city: 'Douala',
    })
    expect(profile.categorySlug).toBeTruthy()
  })
})

describe('PUT /api/pro/profile', () => {
  it('saves the editable fields', async () => {
    const { app } = buildTestApp()
    const owner = await ownerOf(app)
    const profile = await currentProfile(app, owner.cookie)

    const response = await app.inject({
      method: 'PUT',
      url: '/api/pro/profile',
      headers: { cookie: owner.cookie },
      payload: { ...profile, name: 'Salon Éclat Akwa', address: '12 rue des Palmiers', area: 'Akwa', phone: '+237699000111', email: 'contact@eclat.test' },
    })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({
      name: 'Salon Éclat Akwa',
      address: '12 rue des Palmiers',
      area: 'Akwa',
      phone: '+237699000111',
      email: 'contact@eclat.test',
    })
  })

  // Review finding: the profile stored the phone exactly as typed, while the column is read as E.164.
  it('stores the phone in one form, whatever spacing was typed', async () => {
    const { app } = buildTestApp()
    const owner = await ownerOf(app)
    const profile = await currentProfile(app, owner.cookie)

    const response = await app.inject({
      method: 'PUT',
      url: '/api/pro/profile',
      headers: { cookie: owner.cookie },
      payload: { ...profile, phone: '6 99 00 01 11' },
    })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ phone: '+237699000111' })
  })

  it('refuses a phone that is not a Cameroon mobile number, and changes nothing', async () => {
    const { app } = buildTestApp()
    const owner = await ownerOf(app)
    const profile = await currentProfile(app, owner.cookie)

    const response = await app.inject({
      method: 'PUT',
      url: '/api/pro/profile',
      headers: { cookie: owner.cookie },
      payload: { ...profile, phone: 'hello' },
    })

    expect(response.statusCode).toBe(400)
    expect(response.json()).toMatchObject({ error: { code: 'PHONE_INVALID', field: 'phone' } })
    expect((await currentProfile(app, owner.cookie)).phone).toBe(profile.phone)
  })

  // §9.2: the booking link is built from the slug and may already be on printed flyers. A profile
  // form that could change it would silently break links the business has handed out.
  it('ignores an attempt to change the slug', async () => {
    const { app } = buildTestApp()
    const owner = await ownerOf(app)
    const profile = await currentProfile(app, owner.cookie)

    const response = await app.inject({
      method: 'PUT',
      url: '/api/pro/profile',
      headers: { cookie: owner.cookie },
      payload: { ...profile, slug: 'un-autre-slug' },
    })

    expect(response.json().slug).toBe(owner.slug)
    const stored = await testDb().query<{ slug: string }>('SELECT slug FROM businesses WHERE id = $1', [owner.businessId])
    expect(stored.rows[0]?.slug).toBe(owner.slug)
  })

  // The city is part of the KYC file an admin validated (§9.4), so moving town is a
  // re-verification rather than a field edit.
  it('ignores an attempt to change the city', async () => {
    const { app } = buildTestApp()
    const owner = await ownerOf(app)
    const profile = await currentProfile(app, owner.cookie)

    const response = await app.inject({
      method: 'PUT',
      url: '/api/pro/profile',
      headers: { cookie: owner.cookie },
      payload: { ...profile, city: 'Yaoundé' },
    })

    expect(response.json().city).toBe('Douala')
  })

  it('rejects a malformed e-mail and an empty required field', async () => {
    const { app } = buildTestApp()
    const owner = await ownerOf(app)
    const profile = await currentProfile(app, owner.cookie)

    const badEmail = await app.inject({
      method: 'PUT',
      url: '/api/pro/profile',
      headers: { cookie: owner.cookie },
      payload: { ...profile, email: 'pas-une-adresse' },
    })
    expect(badEmail.statusCode).toBe(400)

    const emptyAddress = await app.inject({
      method: 'PUT',
      url: '/api/pro/profile',
      headers: { cookie: owner.cookie },
      payload: { ...profile, address: '   ' },
    })
    expect(emptyAddress.statusCode).toBe(400)
  })

  it('rejects a category that does not exist', async () => {
    const { app } = buildTestApp()
    const owner = await ownerOf(app)
    const profile = await currentProfile(app, owner.cookie)

    const response = await app.inject({
      method: 'PUT',
      url: '/api/pro/profile',
      headers: { cookie: owner.cookie },
      payload: { ...profile, categorySlug: 'categorie-inexistante' },
    })

    expect(response.statusCode).toBe(400)
  })

  // An admin hides a category to stop new businesses joining it; the profile must not be a way in.
  it('refuses a hidden category, but keeps the one the business is already in', async () => {
    const { app } = buildTestApp()
    const owner = await ownerOf(app)
    const profile = await currentProfile(app, owner.cookie)
    const hidden = `cache-${Date.now()}`
    await testDb().query(`INSERT INTO business_categories (slug, name_fr, name_en, icon, is_active) VALUES ($1, 'Cachée ' || $1::text, 'Hidden', 'scissors', false)`, [hidden])

    const moveIn = await app.inject({ method: 'PUT', url: '/api/pro/profile', headers: { cookie: owner.cookie }, payload: { ...profile, categorySlug: hidden } })
    expect(moveIn.statusCode).toBe(400)

    await testDb().query('UPDATE business_categories SET is_active = false WHERE slug = $1', [profile.categorySlug])
    const stay = await app.inject({ method: 'PUT', url: '/api/pro/profile', headers: { cookie: owner.cookie }, payload: { ...profile, name: 'Nouveau nom' } })
    expect(stay.statusCode).toBe(200)
  })

  // §9.7: every /api/pro write is refused while the subscription is cut.
  it('refuses the write when the subscription is cut', async () => {
    const { app } = buildTestApp()
    const owner = await ownerOf(app, { subscriptionStatus: 'COUPE' })

    const response = await app.inject({
      method: 'PUT',
      url: '/api/pro/profile',
      headers: { cookie: owner.cookie },
      payload: { name: 'X', categorySlug: 'x', address: 'x', area: 'x', phone: 'x', email: 'x@y.cm' },
    })

    expect(response.statusCode).toBe(403)
    expect(response.json()).toMatchObject({ error: { code: 'READ_ONLY' } })
  })
})

describe('POST /api/pro/profile/logo and /banner', () => {
  it.each(['logo', 'banner'] as const)('stores a %s and returns its url', async (kind) => {
    const { app } = buildTestApp()
    const owner = await ownerOf(app)
    const { payload, headers } = multipart(`${kind}.png`, 'image/png', png())

    const response = await app.inject({
      method: 'POST',
      url: `/api/pro/profile/${kind}`,
      headers: { ...headers, cookie: owner.cookie },
      payload,
    })

    expect(response.statusCode).toBe(200)
    const url = kind === 'logo' ? response.json().logoUrl : response.json().bannerUrl
    expect(url).toMatch(/^data:image\/png;base64,/)

    const column = kind === 'logo' ? 'logo_url' : 'banner_url'
    const stored = await testDb().query<Record<string, string | null>>(`SELECT ${column} FROM businesses WHERE id = $1`, [
      owner.businessId,
    ])
    expect(stored.rows[0]?.[column]).toBe(url)
  })

  // The client's checks are a courtesy, not a control (ASVS L3 V1/V2). Every one of them is
  // repeated here, against a request that bypassed the browser entirely.
  it('refuses an unsupported declared type', async () => {
    const { app } = buildTestApp()
    const owner = await ownerOf(app)
    const { payload, headers } = multipart('animation.gif', 'image/gif', Buffer.from('GIF89a'))

    const response = await app.inject({
      method: 'POST',
      url: '/api/pro/profile/logo',
      headers: { ...headers, cookie: owner.cookie },
      payload,
    })

    expect(response.statusCode).toBe(400)
    expect(response.json()).toMatchObject({ error: { code: 'FILE_TYPE_UNSUPPORTED' } })
  })

  // The one that matters most: a declared Content-Type proves nothing, so the bytes are read.
  // Without this the endpoint would store a script under a URL the public page serves.
  it('refuses a file whose bytes contradict its declared type', async () => {
    const { app } = buildTestApp()
    const owner = await ownerOf(app)
    const { payload, headers } = multipart('logo.png', 'image/png', Buffer.from('<?php system($_GET["c"]); ?>'))

    const response = await app.inject({
      method: 'POST',
      url: '/api/pro/profile/logo',
      headers: { ...headers, cookie: owner.cookie },
      payload,
    })

    expect(response.statusCode).toBe(400)
    expect(response.json()).toMatchObject({ error: { code: 'FILE_CONTENT_MISMATCH' } })
  })

  it('refuses an empty file', async () => {
    const { app } = buildTestApp()
    const owner = await ownerOf(app)
    const { payload, headers } = multipart('logo.png', 'image/png', Buffer.alloc(0))

    const response = await app.inject({
      method: 'POST',
      url: '/api/pro/profile/logo',
      headers: { ...headers, cookie: owner.cookie },
      payload,
    })

    expect(response.statusCode).toBe(400)
    expect(response.json()).toMatchObject({ error: { code: 'FILE_EMPTY' } })
  })

  it('refuses a logo over its own limit, which a banner would accept', async () => {
    const { app } = buildTestApp()
    const owner = await ownerOf(app)
    const oversized = png(IMAGE_LIMITS.logo.maxBytes + 1024)

    const asLogo = await app.inject({
      method: 'POST',
      url: '/api/pro/profile/logo',
      headers: { ...multipart('logo.png', 'image/png', oversized).headers, cookie: owner.cookie },
      payload: multipart('logo.png', 'image/png', oversized).payload,
    })

    // 413 rather than 400: the request was well-formed, it was simply too big.
    expect(asLogo.statusCode).toBe(413)
    expect(asLogo.json()).toMatchObject({ error: { code: 'FILE_TOO_LARGE' } })

    const asBanner = await app.inject({
      method: 'POST',
      url: '/api/pro/profile/banner',
      headers: { ...multipart('banner.png', 'image/png', oversized).headers, cookie: owner.cookie },
      payload: multipart('banner.png', 'image/png', oversized).payload,
    })

    expect(asBanner.statusCode).toBe(200)
  })

  it('refuses the upload when the subscription is cut', async () => {
    const { app } = buildTestApp()
    const owner = await ownerOf(app, { subscriptionStatus: 'COUPE' })
    const { payload, headers } = multipart('logo.png', 'image/png', png())

    const response = await app.inject({
      method: 'POST',
      url: '/api/pro/profile/logo',
      headers: { ...headers, cookie: owner.cookie },
      payload,
    })

    expect(response.statusCode).toBe(403)
  })

  it('refuses a client account', async () => {
    const { app } = buildTestApp()
    const client = await createVerifiedClientSession(app)
    const { payload, headers } = multipart('logo.png', 'image/png', png())

    const response = await app.inject({
      method: 'POST',
      url: '/api/pro/profile/logo',
      headers: { ...headers, cookie: client.cookie },
      payload,
    })

    expect(response.statusCode).toBe(403)
  })
})
