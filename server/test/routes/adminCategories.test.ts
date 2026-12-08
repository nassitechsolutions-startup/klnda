import { describe, expect, it } from 'vitest'
import { createAdminSession, createTestBusiness, createVerifiedClientSession, unique } from '../helpers/fixtures.js'
import { buildTestApp } from '../helpers/testApp.js'
import { testDb } from '../helpers/testDb.js'

type App = Awaited<ReturnType<typeof buildTestApp>>['app']

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(56)])

/** Hand-built multipart body, so the tests exercise the real parser rather than a stub. */
function multipart(contentType: string, bytes: Buffer) {
  const boundary = '----klndaCategoryBoundary'
  const payload = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="photo"\r\nContent-Type: ${contentType}\r\n\r\n`),
    bytes,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ])
  return { payload, headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } }
}

async function create(app: App, cookie: string, nameFr = `Catégorie ${unique()}`, extra: Record<string, unknown> = {}) {
  return app.inject({ method: 'POST', url: '/api/admin/categories', headers: { cookie }, payload: { nameFr, nameEn: 'Category', icon: 'heart', ...extra } })
}

async function publicCategories(app: App) {
  const response = await app.inject({ method: 'GET', url: '/api/businesses/categories?counts=1' })
  return response.json().categories as { id: number; slug: string; nameFr: string; imageUrl: string | null; businessCount: number }[]
}

describe('admin categories: access', () => {
  it('refuses a visitor and a client, on every route', async () => {
    const { app } = buildTestApp()
    const client = await createVerifiedClientSession(app)
    const routes = [
      { method: 'GET', url: '/api/admin/categories' },
      { method: 'POST', url: '/api/admin/categories', payload: { nameFr: 'X', nameEn: 'X', icon: 'heart' } },
      { method: 'PATCH', url: '/api/admin/categories/1', payload: { isActive: false } },
      { method: 'POST', url: '/api/admin/categories/1/move', payload: { direction: 'up' } },
      { method: 'DELETE', url: '/api/admin/categories/1' },
      { method: 'DELETE', url: '/api/admin/categories/1/image' },
    ] as const
    for (const route of routes) {
      const anonymous = await app.inject(route)
      expect(anonymous.statusCode, `${route.method} ${route.url} without a session`).toBe(401)
      const asClient = await app.inject({ ...route, headers: { cookie: client.cookie } })
      expect(asClient.statusCode, `${route.method} ${route.url} as a client`).toBe(403)
    }
  })
})

describe('admin categories: create and edit', () => {
  it('creates a category, last in the list, visible to the public, and journals it', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const name = `Pâtisserie fine ${unique()}`

    const response = await create(app, admin.cookie, name)

    expect(response.statusCode).toBe(201)
    const created = response.json()
    expect(created).toMatchObject({ nameFr: name, icon: 'heart', isActive: true, imageUrl: null, businessCount: 0 })
    expect(created.slug).toMatch(/^patisserie-fine-/)
    const listed = await publicCategories(app)
    expect(listed.at(-1)?.id).toBe(created.id)
    const journal = await testDb().query("SELECT action, target_label FROM moderation_log WHERE actor_user_id = $1", [admin.id])
    expect(journal.rows).toEqual([{ action: 'category_create', target_label: name }])
  })

  // Two categories that read the same would split the businesses between them.
  it('refuses a name already taken, whatever its case or spaces', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const name = `Tatouage ${unique()}`
    await create(app, admin.cookie, name)

    const duplicate = await create(app, admin.cookie, `  ${name.toUpperCase()} `)

    expect(duplicate.statusCode).toBe(409)
    expect(duplicate.json().error).toMatchObject({ code: 'CATEGORY_NAME_TAKEN', field: 'nameFr' })
  })

  it('gives a look-alike name the next free slug', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const base = `Soins ${unique()}`

    const first = (await create(app, admin.cookie, base)).json()
    const second = (await create(app, admin.cookie, `${base} !`)).json()

    expect(second.slug).toBe(`${first.slug}-2`)
  })

  // ?categorie=all is the search's "every category": a category must never get that slug.
  it('never gives a category the reserved slug all', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const created = await create(app, admin.cookie, 'All')
    expect(created.statusCode).toBe(201)
    expect(created.json().slug).toBe('all-2')
  })

  it('refuses an edit that changes nothing', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const created = (await create(app, admin.cookie)).json()
    const response = await app.inject({ method: 'PATCH', url: `/api/admin/categories/${created.id}`, headers: { cookie: admin.cookie }, payload: {} })
    expect(response.statusCode).toBe(400)
  })

  it.each([
    ['an icon outside the list', { icon: 'skull' }],
    ['an empty name', { nameFr: '   ' }],
    ['an unknown field', { slug: 'chosen' }],
  ])('refuses %s', async (_label, extra) => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    expect((await create(app, admin.cookie, `Nom ${unique()}`, extra)).statusCode).toBe(400)
  })

  // The slug is in search links already shared: renaming must not break them.
  it('renames a category and keeps its slug', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const created = (await create(app, admin.cookie)).json()

    const renamed = await app.inject({ method: 'PATCH', url: `/api/admin/categories/${created.id}`, headers: { cookie: admin.cookie }, payload: { nameFr: `Nouveau ${unique()}`, icon: 'gem' } })

    expect(renamed.statusCode).toBe(200)
    expect(renamed.json()).toMatchObject({ slug: created.slug, icon: 'gem' })
  })

  it('hides a category from the public and the sign-up, and shows it again', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const created = (await create(app, admin.cookie)).json()

    await app.inject({ method: 'PATCH', url: `/api/admin/categories/${created.id}`, headers: { cookie: admin.cookie }, payload: { isActive: false } })
    expect((await publicCategories(app)).some((c) => c.id === created.id)).toBe(false)

    await app.inject({ method: 'PATCH', url: `/api/admin/categories/${created.id}`, headers: { cookie: admin.cookie }, payload: { isActive: true } })
    expect((await publicCategories(app)).some((c) => c.id === created.id)).toBe(true)
  })

  // The sign-up must always offer at least one category.
  it('refuses to hide or delete the last visible category', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const kept = (await create(app, admin.cookie)).json()
    await testDb().query('UPDATE business_categories SET is_active = false WHERE id <> $1', [kept.id])

    const hide = await app.inject({ method: 'PATCH', url: `/api/admin/categories/${kept.id}`, headers: { cookie: admin.cookie }, payload: { isActive: false } })
    const remove = await app.inject({ method: 'DELETE', url: `/api/admin/categories/${kept.id}`, headers: { cookie: admin.cookie } })

    expect(hide.json().error.code).toBe('LAST_CATEGORY')
    expect(remove.json().error.code).toBe('LAST_CATEGORY')
  })

  // Two categories created at the same instant can share a position: moving must still work.
  it('moves a category past one that shares its position', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const a = (await create(app, admin.cookie)).json()
    const b = (await create(app, admin.cookie)).json()
    await testDb().query('UPDATE business_categories SET position = $1 WHERE id = $2', [a.position, b.id])

    const moved = await app.inject({ method: 'POST', url: `/api/admin/categories/${b.id}/move`, headers: { cookie: admin.cookie }, payload: { direction: 'up' } })

    const ids = (moved.json().categories as { id: number }[]).map((c) => c.id)
    expect(ids.indexOf(b.id)).toBe(ids.indexOf(a.id) - 1)
  })

  it('moves a category up and down, swapping with its neighbour', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const a = (await create(app, admin.cookie)).json()
    const b = (await create(app, admin.cookie)).json()

    const moved = await app.inject({ method: 'POST', url: `/api/admin/categories/${b.id}/move`, headers: { cookie: admin.cookie }, payload: { direction: 'up' } })

    const ids = (moved.json().categories as { id: number }[]).map((c) => c.id)
    expect(ids.indexOf(b.id)).toBeLessThan(ids.indexOf(a.id))
    const journal = await testDb().query("SELECT metadata FROM moderation_log WHERE actor_user_id = $1 AND action = 'category_update'", [admin.id])
    expect(journal.rows[0]?.metadata).toMatchObject({ categoryId: b.id, fields: ['position'], direction: 'up' })
    // Moving the first one further up changes nothing and fails nothing.
    const first = ids[0]!
    const again = await app.inject({ method: 'POST', url: `/api/admin/categories/${first}/move`, headers: { cookie: admin.cookie }, payload: { direction: 'up' } })
    expect(again.statusCode).toBe(200)
    expect((again.json().categories as { id: number }[])[0]?.id).toBe(first)
  })
})

describe('admin categories: delete', () => {
  it('deletes an unused category', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const created = (await create(app, admin.cookie)).json()

    const response = await app.inject({ method: 'DELETE', url: `/api/admin/categories/${created.id}`, headers: { cookie: admin.cookie } })

    expect(response.statusCode).toBe(204)
    expect((await testDb().query('SELECT 1 FROM business_categories WHERE id = $1', [created.id])).rows).toHaveLength(0)
  })

  // Deleting would orphan the businesses in it: hiding is the way.
  it('refuses to delete a category a business belongs to', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const { businessId } = await createTestBusiness()
    const used = await testDb().query<{ category_id: number }>('SELECT category_id FROM businesses WHERE id = $1', [businessId])

    const response = await app.inject({ method: 'DELETE', url: `/api/admin/categories/${used.rows[0]!.category_id}`, headers: { cookie: admin.cookie } })

    expect(response.statusCode).toBe(409)
    expect(response.json().error.code).toBe('CATEGORY_IN_USE')
  })
})

describe('admin categories: photo', () => {
  it('sets a photo, shown publicly, and removes it', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const created = (await create(app, admin.cookie)).json()

    const upload = await app.inject({ method: 'POST', url: `/api/admin/categories/${created.id}/image`, headers: { cookie: admin.cookie, ...multipart('image/png', PNG).headers }, payload: multipart('image/png', PNG).payload })
    expect(upload.statusCode).toBe(200)
    expect(upload.json().imageUrl).toMatch(/^data:image\/png;base64,/)
    expect((await publicCategories(app)).find((c) => c.id === created.id)?.imageUrl).toBe(upload.json().imageUrl)

    const removed = await app.inject({ method: 'DELETE', url: `/api/admin/categories/${created.id}/image`, headers: { cookie: admin.cookie } })
    expect(removed.json().imageUrl).toBeNull()
  })

  // The bytes decide, not the declared type: the public page serves what is stored.
  it.each([
    ['an SVG', 'image/svg+xml', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')],
    ['a file claiming to be a PNG', 'image/png', Buffer.from('<html>not a png</html>')],
  ])('refuses %s', async (_label, contentType, bytes) => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    const created = (await create(app, admin.cookie)).json()

    const upload = await app.inject({ method: 'POST', url: `/api/admin/categories/${created.id}/image`, headers: { cookie: admin.cookie, ...multipart(contentType, bytes).headers }, payload: multipart(contentType, bytes).payload })

    expect(upload.statusCode).toBe(400)
    expect((await testDb().query('SELECT image_url FROM business_categories WHERE id = $1', [created.id])).rows[0]?.image_url).toBeNull()
  })
})

describe('GET /api/businesses/categories counts', () => {
  // The sign-up and the search read this list often and show no count.
  it('leaves the counts out unless asked', async () => {
    const { app } = buildTestApp()
    const response = await app.inject({ method: 'GET', url: '/api/businesses/categories' })
    expect(response.json().categories[0]).not.toHaveProperty('businessCount')
  })

  // The landing page used to show invented figures ("214 salons").
  it('counts only the businesses a visitor can find', async () => {
    const { app } = buildTestApp()
    const { businessId } = await createTestBusiness()
    const categoryId = (await testDb().query<{ category_id: number }>('SELECT category_id FROM businesses WHERE id = $1', [businessId])).rows[0]!.category_id

    expect((await publicCategories(app)).find((c) => c.id === categoryId)?.businessCount).toBe(1)

    // Pending review: not shown, not counted.
    await testDb().query("UPDATE businesses SET kyc_status = 'ATTENTE' WHERE id = $1", [businessId])
    expect((await publicCategories(app)).find((c) => c.id === categoryId)?.businessCount).toBe(0)
  })
})

describe('admin categories: path', () => {
  // Categories are keyed by a small integer, not a UUID: a malformed number is a 404, not a 500.
  it('answers 404 to a malformed category number', async () => {
    const { app } = buildTestApp()
    const admin = await createAdminSession(app)
    for (const bad of ['abc', '0', '99999999', '1.5']) {
      const response = await app.inject({ method: 'PATCH', url: `/api/admin/categories/${bad}`, headers: { cookie: admin.cookie }, payload: { isActive: true } })
      expect(response.statusCode, bad).toBe(404)
    }
  })
})
