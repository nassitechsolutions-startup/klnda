import { useEffect, useState } from 'react'
import { spaceGate } from '@/components/SpaceGate'
import { SectionError, SectionLoading } from '@/components/PageLoading'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router-dom'
import { Icon, type IconName } from '@/components/Icon'
import { IconInput } from '@/components/IconInput'
import { IconSelect } from '@/components/IconSelect'
import { Button } from '@/components/ui/button'
import { getCategories, type BusinessCategory, isValidCategoryOther, OTHER_CATEGORY_SLUG } from '@/lib/categoriesApi'
import { validateRequired } from '@/features/onboarding/lib/validation'
import { useSession } from '@/hooks/useSession'
import { ApiRequestError } from '@/lib/api'
import { navigateAway } from '@/lib/browserNavigation'
import { validateEmail } from '@/lib/email'
import { BookingLinkPanel } from './components/BookingLinkPanel'
import { CalendarSyncPanel } from './components/CalendarSyncPanel'
import { ImageUploadField } from './components/ImageUploadField'
import { ProToast, type ProToastContent } from './components/ProToast'
import { VerificationPanel } from './components/VerificationPanel'
import { BANNER_RULES, LOGO_RULES, BANNER_CROP, LOGO_CROP } from './lib/imageValidation'
import * as proApi from './lib/proApi'
import type { ProBookingLink, ProCalendar, ProProfile, ProProfileInput, ProVerification } from './lib/proApi'
import { ProLayout } from './ProLayout'

type FieldKey = keyof ProProfileInput

const FIELDS: { key: FieldKey; icon: IconName; labelKey: string }[] = [
  { key: 'name', icon: 'store', labelKey: 'pro.profile.fields.name' },
  { key: 'categorySlug', icon: 'tag', labelKey: 'pro.profile.fields.category' },
  { key: 'address', icon: 'map-pin', labelKey: 'pro.profile.fields.address' },
  { key: 'area', icon: 'map', labelKey: 'pro.profile.fields.area' },
  { key: 'phone', icon: 'phone', labelKey: 'pro.profile.fields.phone' },
  { key: 'email', icon: 'mail', labelKey: 'pro.profile.fields.email' },
]

function toInput(profile: ProProfile): ProProfileInput {
  return {
    name: profile.name,
    categorySlug: profile.categorySlug,
    categoryOther: profile.categoryOther ?? '',
    address: profile.address,
    area: profile.area,
    phone: profile.phone,
    email: profile.email,
  }
}

/**
 * Espace pro › Profil (klnda-spec.md §9.1, `Pro - Tech.dc.html` section 5).
 *
 * Read mode by default, with an explicit Modifier step before anything is editable. That is the
 * mockup's own behaviour and it matters here: these are the fields a client sees on the public
 * page, so an accidental keystroke should not be able to change the business's phone number.
 */
export function ProProfilePage() {
  const { t, i18n } = useTranslation()
  const location = useLocation()
  const navigate = useNavigate()
  const session = useSession()

  const [profile, setProfile] = useState<ProProfile | null>(null)
  const [categories, setCategories] = useState<BusinessCategory[]>([])
  const [bookingLink, setBookingLink] = useState<ProBookingLink | null>(null)
  const [verification, setVerification] = useState<ProVerification | null>(null)
  const [calendar, setCalendar] = useState<ProCalendar | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)

  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<ProProfileInput | null>(null)
  const [errors, setErrors] = useState<Partial<Record<FieldKey, string>>>({})
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState<ProToastContent | null>(null)

  useEffect(() => {
    if (session.user?.role !== 'business_owner') return
    setLoading(true)
    setLoadError(false)
    // The booking link and the category list are both secondary to the page: a failure on either
    // must not turn the whole screen into an error state, so each falls back on its own.
    Promise.all([
      proApi.getProfile(),
      getCategories().catch(() => ({ categories: [] })),
      proApi.getBookingLink().catch(() => null),
      proApi.getVerification().catch(() => null),
      proApi.getCalendar().catch(() => null),
    ])
      .then(([loadedProfile, loadedCategories, loadedLink, loadedVerification, loadedCalendar]) => {
        setProfile(loadedProfile)
        setCategories(loadedCategories.categories)
        setBookingLink(loadedLink)
        setVerification(loadedVerification)
        setCalendar(loadedCalendar)
      })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false))
  }, [session.user?.role])

  // Back from Google's calendar consent (§8.5): ?calendar=choose opens the choice, which the panel
  // shows on its own once loaded; anything else is a message. Consumed once, then removed.
  useEffect(() => {
    const outcome = new URLSearchParams(location.search).get('calendar')
    if (!outcome) return
    navigate({ pathname: location.pathname, search: '' }, { replace: true })
    if (outcome === 'choose') return
    const key = outcome === 'cancelled' ? 'cancelled' : outcome === 'scopes' ? 'scopes' : 'failed'
    showToast('alert-circle', t(`pro.profile.calendar.outcomes.${key}.title`), t(`pro.profile.calendar.outcomes.${key}.body`))
    // Runs once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function showToast(icon: IconName, title: string, body: string) {
    setToast({ icon, title, body })
    window.setTimeout(() => setToast(null), 4200)
  }

  function reportError(err: unknown) {
    // The documents of a dossier rejected over a year ago are deleted under the retention rule, so
    // there is nothing left to resend: the owner has to go through support, and is told so.
    if (err instanceof ApiRequestError && err.code === 'KYC_DOCUMENTS_EXPIRED') {
      showToast('alert-circle', t('pro.profile.toasts.documentsExpired.title'), t('pro.profile.toasts.documentsExpired.body'))
      return
    }
    const readOnly = err instanceof ApiRequestError && err.code === 'READ_ONLY'
    showToast(
      'alert-circle',
      readOnly ? t('pro.profile.toasts.readOnly.title') : t('pro.errors.generic'),
      readOnly ? t('pro.readOnlyNotice') : t('pro.errors.generic'),
    )
  }

  function startEditing() {
    if (!profile) return
    setDraft(toInput(profile))
    setErrors({})
    setEditing(true)
  }

  function cancelEditing() {
    setEditing(false)
    setDraft(null)
    setErrors({})
  }

  function validate(input: ProProfileInput): Partial<Record<FieldKey, string>> {
    const found: Partial<Record<FieldKey, string>> = {}
    for (const { key } of FIELDS) {
      if (key === 'email') continue
      if (validateRequired(input[key])) found[key] = t('pro.profile.errors.required')
    }
    const emailError = validateEmail(input.email)
    if (emailError) found.email = t(`pro.profile.errors.email.${emailError}`)
    if (input.categorySlug === OTHER_CATEGORY_SLUG && !isValidCategoryOther(input.categoryOther)) found.categoryOther = t('onboarding.errors.categoryOther')
    return found
  }

  async function handleSave() {
    if (!draft) return
    const found = validate(draft)
    setErrors(found)
    if (Object.keys(found).length > 0) return

    setSaving(true)
    try {
      const saved = await proApi.updateProfile(draft)
      setProfile(saved)
      setEditing(false)
      setDraft(null)
      showToast('store', t('pro.profile.toasts.saved.title'), t('pro.profile.toasts.saved.body'))
    } catch (err) {
      reportError(err)
    } finally {
      setSaving(false)
    }
  }

  async function handleLogo(file: File) {
    try {
      const { logoUrl } = await proApi.uploadLogo(file)
      setProfile((prev) => (prev ? { ...prev, logoUrl } : prev))
      showToast('image-plus', t('pro.profile.toasts.logo.title'), t('pro.profile.toasts.logo.body'))
    } catch (err) {
      reportError(err)
      throw err
    }
  }

  async function handleBanner(file: File) {
    try {
      const { bannerUrl } = await proApi.uploadBanner(file)
      setProfile((prev) => (prev ? { ...prev, bannerUrl } : prev))
      showToast('image-plus', t('pro.profile.toasts.banner.title'), t('pro.profile.toasts.banner.body'))
    } catch (err) {
      reportError(err)
      throw err
    }
  }

  function categoryLabel(slug: string): string {
    const match = categories.find((category) => category.slug === slug)
    if (!match) return slug
    return i18n.language === 'en' ? match.nameEn : match.nameFr
  }

  const gate = spaceGate('pro', session, location.pathname)
  if (gate !== null || !session.user) return gate

  const shown = editing && draft ? draft : profile ? toInput(profile) : null

  return (
    <ProLayout>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-h2 font-semibold tracking-[-.02em] text-ink-strong">{t('pro.profile.title')}</h1>
        {profile && !editing && (
          <Button variant="outline" onClick={startEditing}>
            <Icon name="pencil" size={16} aria-hidden="true" />
            {t('pro.profile.edit')}
          </Button>
        )}
        {profile && editing && (
          <div className="flex items-center gap-2.5">
            <Button variant="ghost" onClick={cancelEditing} disabled={saving}>
              {t('pro.profile.cancel')}
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving ? t('pro.profile.saving') : t('pro.profile.save')}
            </Button>
          </div>
        )}
      </div>

      {loading ? (
        <SectionLoading />
      ) : loadError || !profile || !shown ? (
        <SectionError message={t('pro.errors.generic')} onRetry={() => window.location.reload()} />
      ) : (
        <>
          <section className="mt-5 rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm">
            <h2 className="font-mono text-overline font-medium uppercase text-rose-500">{t('pro.profile.sections.info')}</h2>

            <div className="mt-4 flex flex-col gap-3">
              <ImageUploadField
                shape="wide"
                icon="image-plus"
                label={t('pro.profile.banner.label')}
                hint={t('pro.profile.banner.hint')}
                badge={t('pro.profile.banner.ratio')}
                buttonLabel={t('pro.profile.banner.action')}
                currentUrl={profile.bannerUrl}
                rules={BANNER_RULES}
                crop={BANNER_CROP}
                cropTitle={t('imageCrop.bannerTitle')}
                onPicked={handleBanner}
              />
              <ImageUploadField
                shape="square"
                icon="store"
                label={t('pro.profile.logo.label')}
                hint={t('pro.profile.logo.hint')}
                buttonLabel={t('pro.profile.logo.action')}
                currentUrl={profile.logoUrl}
                rules={LOGO_RULES}
                crop={LOGO_CROP}
                cropTitle={t('imageCrop.logoTitle')}
                onPicked={handleLogo}
              />
            </div>

            <dl className="mt-4 grid gap-3.5 sm:grid-cols-2">
              {FIELDS.map((field) => {
                const value = shown[field.key]
                const error = errors[field.key]
                return (
                  <div key={field.key}>
                    <dt className="text-caption font-medium text-ink-muted">{t(field.labelKey)}</dt>
                    <dd className="mt-1.5">
                      {!editing ? (
                        <span className="flex items-center gap-2.5 text-body text-ink-strong">
                          <Icon name={field.icon} size={16} className="shrink-0 text-ink-subtle" aria-hidden="true" />
                          {field.key === 'categorySlug' ? (shown.categorySlug === OTHER_CATEGORY_SLUG && shown.categoryOther ? shown.categoryOther : categoryLabel(value)) : value}
                        </span>
                      ) : field.key === 'categorySlug' ? (
                        <IconSelect
                          icon={field.icon}
                          error={Boolean(error)}
                          aria-label={t(field.labelKey)}
                          value={value}
                          onChange={(event) => setDraft((prev) => (prev ? { ...prev, categorySlug: event.target.value } : prev))}
                        >
                          {categories.map((category) => (
                            <option key={category.slug} value={category.slug}>
                              {i18n.language === 'en' ? category.nameEn : category.nameFr}
                            </option>
                          ))}
                        </IconSelect>
                      ) : (
                        <IconInput
                          icon={field.icon}
                          error={Boolean(error)}
                          aria-label={t(field.labelKey)}
                          type={field.key === 'email' ? 'email' : 'text'}
                          value={value}
                          onChange={(event) => setDraft((prev) => (prev ? { ...prev, [field.key]: event.target.value } : prev))}
                        />
                      )}
                      {error && (
                        <p className="mt-1.5 text-caption text-status-danger-fg" role="alert">
                          {error}
                        </p>
                      )}
                      {/* With "Autre", the kind of business, shown to visitors in its place. */}
                      {editing && field.key === 'categorySlug' && value === OTHER_CATEGORY_SLUG && (
                        <div className="mt-2.5">
                          <IconInput
                            icon="tag"
                            error={Boolean(errors.categoryOther)}
                            aria-label={t('onboarding.fields.categoryOther')}
                            placeholder={t('onboarding.fields.categoryOtherPlaceholder')}
                            maxLength={60}
                            value={shown.categoryOther}
                            onChange={(event) => setDraft((prev) => (prev ? { ...prev, categoryOther: event.target.value } : prev))}
                          />
                          {errors.categoryOther && (
                            <p className="mt-1.5 text-caption text-status-danger-fg" role="alert">
                              {errors.categoryOther}
                            </p>
                          )}
                        </div>
                      )}
                    </dd>
                  </div>
                )
              })}
            </dl>

            <p className="mt-4 flex items-start gap-2 text-caption text-ink-muted">
              <Icon name="info" size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
              {t('pro.profile.publicNotice')}
            </p>
          </section>

          {verification && (
            <VerificationPanel
              verification={verification}
              onResubmit={async () => {
                try {
                  setVerification(await proApi.resubmitVerification())
                  showToast(
                    'file-search',
                    t('pro.profile.toasts.resubmitted.title'),
                    t('pro.profile.toasts.resubmitted.body'),
                  )
                } catch (err) {
                  reportError(err)
                }
              }}
            />
          )}

          {calendar && (
            <CalendarSyncPanel
              calendar={calendar}
              onConnect={async () => {
                try {
                  // The server hands back the Google consent URL instead of redirecting, so the
                  // navigation happens here and the session cookie never rides a cross-origin
                  // redirect chain.
                  const { authorizationUrl } = await proApi.startCalendarConnect()
                  navigateAway(authorizationUrl)
                } catch (err) {
                  reportError(err)
                }
              }}
              onLoadCalendars={async () => (await proApi.listCalendars()).calendars}
              onChoose={async (calendarId) => {
                try {
                  setCalendar(await proApi.chooseCalendar(calendarId))
                  showToast('calendar-check', t('pro.profile.toasts.calendarOn.title'), t('pro.profile.toasts.calendarOn.body'))
                } catch (err) {
                  reportError(err)
                }
              }}
              onDisconnect={async () => {
                try {
                  setCalendar(await proApi.disconnectCalendar())
                  showToast(
                    'unlink',
                    t('pro.profile.toasts.calendarOff.title'),
                    t('pro.profile.toasts.calendarOff.body'),
                  )
                } catch (err) {
                  reportError(err)
                }
              }}
            />
          )}

          {bookingLink && (
            <BookingLinkPanel
              link={bookingLink}
              onCopied={() => showToast('copy', t('pro.profile.toasts.copied.title'), t('pro.profile.toasts.copied.body'))}
              onDownloaded={() => showToast('download', t('pro.profile.toasts.qr.title'), t('pro.profile.toasts.qr.body'))}
            />
          )}
        </>
      )}

      <ProToast toast={toast} />
    </ProLayout>
  )
}
