import { useEffect, useMemo, useRef, useState } from 'react'
import { spaceGate } from '@/components/SpaceGate'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router-dom'
import { Icon } from '@/components/Icon'
import { IconInput } from '@/components/IconInput'
import { IconSelect } from '@/components/IconSelect'
import { LanguageSwitch } from '@/components/LanguageSwitch'
import { ImageCropDialog } from '@/components/ImageCropDialog'
import { LOGO_CROP } from '@/features/pro/lib/imageValidation'
import { shrinkPhoto } from '@/lib/imageProcessing'
import { scrollToFirstError } from '@/lib/scrollToError'
import { Logo } from '@/components/Logo'
import { ThemeToggle } from '@/components/ThemeToggle'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { useSession } from '@/hooks/useSession'
import { ApiRequestError } from '@/lib/api'
import { validateEmail } from '@/lib/email'
import { cn } from '@/lib/utils'
import { DocumentUploadCard } from './components/DocumentUploadCard'
import { OnboardingStepper } from './components/OnboardingStepper'
import { getCategories, type BusinessCategory, isValidCategoryOther, OTHER_CATEGORY_SLUG } from '@/lib/categoriesApi'
import { BUSINESS_CITIES } from './lib/categories'
import { fileToDataUrl, submitOnboarding } from './lib/onboardingApi'
import { formatFileSize, isValidBusinessPhone, validateDocumentFile, validateRequired } from './lib/validation'

type Step = 1 | 2 | 3
type FieldName = 'name' | 'category' | 'categoryOther' | 'phone' | 'address' | 'area' | 'city' | 'email'

/** Text on a document stays readable at 2200 px; well under the 5 MB limit once a JPEG. */
const DOCUMENT_PHOTO = { maxEdge: 2200, maxBytes: 1_500_000 }

// Business onboarding — spec §9.0: info, KYC documents (RCCM + NIU only), then a summary before
// submission. Reached after a pro account is created (§6, now a business_owner signup via
// /inscription?type=pro — see AuthPage).
export function OnboardingPage() {
  const { t, i18n } = useTranslation()
  const location = useLocation()
  const session = useSession()

  const [step, setStep] = useState<Step>(1)
  const [submitted, setSubmitted] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  const [name, setName] = useState('')
  const [category, setCategory] = useState('')
  // With "Autre", the owner names their kind of business (shown to visitors instead of "Autre").
  const [categoryOther, setCategoryOther] = useState('')
  const isOther = category === OTHER_CATEGORY_SLUG
  const [phone, setPhone] = useState('')
  const [address, setAddress] = useState('')
  const [area, setArea] = useState('')
  const [city, setCity] = useState('')
  const [email, setEmail] = useState('')
  const [touched, setTouched] = useState<Partial<Record<FieldName, boolean>>>({})

  const [logoFile, setLogoFile] = useState<File | null>(null)
  // The photo just picked, waiting to be framed in the crop dialog; then the framed result and
  // its preview, shown at once in place of the placeholder.
  const [logoToCrop, setLogoToCrop] = useState<File | null>(null)
  const [logoPreview, setLogoPreview] = useState<string | null>(null)
  useEffect(() => {
    if (!logoFile) {
      setLogoPreview(null)
      return
    }
    let url: string | null = null
    try {
      url = URL.createObjectURL(logoFile)
    } catch {
      url = null
    }
    setLogoPreview(url)
    return () => {
      if (url) URL.revokeObjectURL(url)
    }
  }, [logoFile])
  const [rccmFile, setRccmFile] = useState<File | null>(null)
  const [niuFile, setNiuFile] = useState<File | null>(null)
  const [rccmNumber, setRccmNumber] = useState('')
  const [niuNumber, setNiuNumber] = useState('')
  const [docError, setDocError] = useState<string>()
  // Per document: both can be prepared at once, and Continue waits for both.
  const [processingDocs, setProcessingDocs] = useState<{ rccm: boolean; niu: boolean }>({ rccm: false, niu: false })
  const processingDoc = processingDocs.rccm || processingDocs.niu
  const [fileErrors, setFileErrors] = useState<{ rccm?: string; niu?: string }>({})
  const [numberErrors, setNumberErrors] = useState<{ rccm?: string; niu?: string }>({})
  const [serverError, setServerError] = useState<string>()

  const [categories, setCategories] = useState<BusinessCategory[]>([])
  useEffect(() => {
    getCategories()
      .then((result) => setCategories(result.categories))
      .catch(() => undefined)
  }, [])

  const timeouts = useRef<number[]>([])
  useEffect(() => () => timeouts.current.forEach((id) => window.clearTimeout(id)), [])

  const fieldErrors = useMemo(() => {
    const errors: Partial<Record<FieldName, string>> = {}
    if (validateRequired(name)) errors.name = t('onboarding.errors.name')
    if (validateRequired(category)) errors.category = t('onboarding.errors.category')
    else if (isOther && !isValidCategoryOther(categoryOther)) errors.categoryOther = t('onboarding.errors.categoryOther')
    if (validateRequired(phone)) errors.phone = t('onboarding.errors.phone')
    else if (!isValidBusinessPhone(phone)) errors.phone = t('onboarding.errors.phoneInvalid')
    if (validateRequired(address)) errors.address = t('onboarding.errors.address')
    if (validateRequired(area)) errors.area = t('onboarding.errors.area')
    if (validateRequired(city)) errors.city = t('onboarding.errors.city')
    const emailError = validateEmail(email)
    if (emailError) errors.email = t(emailError === 'required' ? 'onboarding.errors.email' : 'onboarding.errors.emailInvalid')
    return errors
  }, [name, category, isOther, categoryOther, phone, address, area, city, email, t])

  function showError(field: FieldName) {
    return touched[field] ? fieldErrors[field] : undefined
  }

  function markTouched(field: FieldName) {
    setTouched((prev) => ({ ...prev, [field]: true }))
  }

  // A photo of a document (often 3 to 8 MB straight from the phone, sometimes PNG or HEIC) is
  // turned into a light JPEG first; a PDF is kept as it is. Only then is it checked, so a phone
  // photo is never refused for a weight or a format the person cannot do anything about.
  async function handlePickDoc(kind: 'rccm' | 'niu', file: File) {
    setFileErrors((prev) => ({ ...prev, [kind]: undefined }))
    setServerError(undefined)
    // Some browsers report no type at all for a HEIC photo: then the extension decides, and a
    // picture that cannot be read is reported as such by the decode below.
    const isPdf = file.type === 'application/pdf' || (file.type === '' && /\.pdf$/i.test(file.name))
    // Neither a PDF nor a picture (a Word file, a spreadsheet): say so before trying to read it.
    if (!isPdf && file.type !== '' && !file.type.startsWith('image/')) {
      setFileErrors((prev) => ({ ...prev, [kind]: t('onboarding.errors.docType') }))
      return
    }
    let chosen = file
    if (!isPdf) {
      setProcessingDocs((prev) => ({ ...prev, [kind]: true }))
      try {
        chosen = await shrinkPhoto(file, DOCUMENT_PHOTO)
      } catch {
        setFileErrors((prev) => ({ ...prev, [kind]: t('onboarding.errors.docUnreadable') }))
        return
      } finally {
        setProcessingDocs((prev) => ({ ...prev, [kind]: false }))
      }
    }
    const error = validateDocumentFile(chosen)
    if (error) {
      setFileErrors((prev) => ({ ...prev, [kind]: t(error === 'unsupportedType' ? 'onboarding.errors.docType' : 'onboarding.errors.docSize') }))
      return
    }
    setDocError(undefined)
    if (kind === 'rccm') setRccmFile(chosen)
    else setNiuFile(chosen)
  }

  // A refused submission says what to fix and goes back to the step where it is fixed: a
  // generic "invalid" on the recap left the person with no idea which of 12 fields was wrong.
  function explainSubmitError(err: unknown): { message: string; step: Step } {
    if (!(err instanceof ApiRequestError)) return { message: t('onboarding.errors.submitGeneric'), step: 3 }
    if (err.code === 'NETWORK_ERROR') return { message: t('onboarding.errors.submitNetwork'), step: 3 }
    if (err.code === 'INVALID_TRANSITION') return { message: t('onboarding.errors.alreadySubmitted'), step: 3 }
    if (err.field === 'logo') return { message: t('onboarding.errors.submitLogo'), step: 1 }
    if (err.field === 'rccm' || err.field === 'niu') {
      const kind = err.field
      setFileErrors((prev) => ({ ...prev, [kind]: t('onboarding.errors.docRefused') }))
      return { message: t('onboarding.errors.submitDocument', { doc: kind.toUpperCase() }), step: 2 }
    }
    if (err.field === 'rccmNumber' || err.field === 'niuNumber') {
      const kind = err.field === 'rccmNumber' ? 'rccm' : 'niu'
      setNumberErrors((prev) => ({ ...prev, [kind]: t('onboarding.errors.numberRefused') }))
      return { message: t('onboarding.errors.submitNumber', { doc: kind.toUpperCase() }), step: 2 }
    }
    if (err.field === 'phone') return { message: t('onboarding.errors.phoneInvalid'), step: 1 }
    if (err.field === 'categoryOther') return { message: t('onboarding.errors.categoryOther'), step: 1 }
    if (err.field) return { message: t('onboarding.errors.submitInvalid'), step: 1 }
    return { message: t('onboarding.errors.submitGeneric'), step: 3 }
  }

  async function handleNext() {
    setServerError(undefined)
    if (step === 1) {
      if (Object.keys(fieldErrors).length > 0) {
        setTouched({ name: true, category: true, categoryOther: true, phone: true, address: true, area: true, city: true, email: true })
        scrollToFirstError()
        return
      }
      setStep(2)
      return
    }
    if (step === 2) {
      if (processingDoc) return
      if (!rccmFile || !niuFile) {
        setDocError(t('onboarding.documents.missingError'))
        scrollToFirstError()
        return
      }
      const nextNumberErrors: { rccm?: string; niu?: string } = {}
      if (!rccmNumber.trim()) nextNumberErrors.rccm = t('onboarding.documents.rccm.numberError')
      if (!niuNumber.trim()) nextNumberErrors.niu = t('onboarding.documents.niu.numberError')
      if (Object.keys(nextNumberErrors).length > 0) {
        setNumberErrors(nextNumberErrors)
        scrollToFirstError()
        return
      }
      setStep(3)
      return
    }
    if (!rccmFile || !niuFile) return
    setServerError(undefined)
    setSubmitting(true)
    try {
      const [logoDataUrl, rccmDataUrl, niuDataUrl] = await Promise.all([
        logoFile ? fileToDataUrl(logoFile) : Promise.resolve(null),
        fileToDataUrl(rccmFile),
        fileToDataUrl(niuFile),
      ])
      await submitOnboarding({
        name: name.trim(),
        categorySlug: category,
        categoryOther: isOther ? categoryOther.replace(/s+/g, ' ').trim() : '',
        phone,
        address: address.trim(),
        area: area.trim(),
        city,
        email: email.trim(),
        logo: logoDataUrl && logoFile ? { dataUrl: logoDataUrl, mimeType: logoFile.type } : null,
        rccm: { dataUrl: rccmDataUrl, mimeType: rccmFile.type },
        niu: { dataUrl: niuDataUrl, mimeType: niuFile.type },
        rccmNumber: rccmNumber.trim(),
        niuNumber: niuNumber.trim(),
      })
      setSubmitted(true)
      // The account now has a business: re-read it so "Aller à mon espace" opens the espace pro
      // instead of being sent back here (lib/spaceHome.ts).
      void session.refresh()
    } catch (err) {
      const { message, step: fixAt } = explainSubmitError(err)
      setServerError(message)
      if (fixAt !== 3) {
        setStep(fixAt)
        if (fixAt === 1) setTouched({ name: true, category: true, categoryOther: true, phone: true, address: true, area: true, city: true, email: true })
      }
      scrollToFirstError()
    } finally {
      setSubmitting(false)
    }
  }

  function handleBack() {
    setServerError(undefined)
    setStep((s) => (s === 1 ? s : ((s - 1) as Step)))
    setDocError(undefined)
  }

  const stepLabels = t('onboarding.steps', { returnObjects: true }) as string[]
  const stepTitle = t(`onboarding.screens.step${step}.title`)
  const stepSub = t(`onboarding.screens.step${step}.sub`)
  const nextLabel = step === 3 ? t('onboarding.submit') : t('onboarding.next')

  const categoryName = categories.find((c) => c.slug === category)
  const recap: { label: string; value: string }[] = [
    { label: t('onboarding.fields.name'), value: name },
    {
      label: t('onboarding.fields.category'),
      value: isOther ? categoryOther.trim() : categoryName ? (i18n.language === 'en' ? categoryName.nameEn : categoryName.nameFr) : category,
    },
    { label: t('onboarding.fields.phone'), value: phone },
    { label: t('onboarding.fields.address'), value: address },
    { label: t('onboarding.fields.area'), value: area },
    { label: t('onboarding.fields.city'), value: city },
    { label: t('onboarding.fields.email'), value: email },
  ]

  const doneItems = [
    { icon: 'clock', tone: 'brand', text: t('onboarding.done.item1') },
    { icon: 'settings', tone: 'muted', text: t('onboarding.done.item2') },
    { icon: 'eye-off', tone: 'muted', text: t('onboarding.done.item3') },
  ] as const

  // Once sent, the confirmation stays: the refreshed session now says the owner has a business,
  // which would otherwise send them to the espace pro before they read it.
  const gate = submitted ? null : spaceGate('onboarding', session, location.pathname)
  if (gate !== null || !session.user) return gate

  return (
    <div className="flex min-h-screen flex-col bg-surface-page">
      <div className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-border-subtle bg-surface-page/85 px-6 py-3.5 backdrop-blur-md">
        <Link to="/" className="flex items-center gap-2.5">
          <Logo size={26} />
          <span className="rounded-pill bg-surface-brand-soft px-2.5 py-1 font-mono text-caption font-medium tracking-widest text-rose-500 uppercase">
            {t('onboarding.badge')}
          </span>
        </Link>
        <div className="flex items-center gap-2">
          <LanguageSwitch />
          <ThemeToggle />
          <Button asChild variant="outline" size="sm" className="hidden sm:inline-flex">
            <Link to="/aide-entreprises">
              <Icon name="life-buoy" size={15} />
              {t('onboarding.help')}
            </Link>
          </Button>
        </div>
      </div>

      {!submitted ? (
        <div className="mx-auto flex w-full max-w-190 flex-1 flex-col gap-5.5 px-6 py-8">
          <div>
            <div className="font-mono text-overline text-rose-500 uppercase">{t('onboarding.overline')}</div>
            <h1 className="mt-2 font-display text-display-lg font-semibold tracking-[-.035em] text-ink-strong">{stepTitle}</h1>
            <p className="mt-2.5 max-w-[60ch] text-body text-ink-muted">{stepSub}</p>
          </div>

          <OnboardingStepper current={step} labels={stepLabels} />

          <ImageCropDialog
            file={logoToCrop}
            target={LOGO_CROP}
            title={t('imageCrop.logoTitle')}
            onCancel={() => setLogoToCrop(null)}
            onConfirm={(cropped) => {
              setLogoFile(cropped)
              setLogoToCrop(null)
            }}
          />

          {step === 1 && (
            <div className="rounded-lg border border-border-subtle bg-surface-card p-4.5 shadow-sm sm:p-6">
              <span className="font-mono text-caption font-medium tracking-widest text-rose-500 uppercase">
                {t('onboarding.cards.info')}
              </span>

              <div className="mt-4 flex items-center gap-4">
                <span className="grid size-19 shrink-0 place-items-center overflow-hidden rounded-lg border border-dashed border-border bg-surface-sunken text-ink-muted">
                  {logoPreview ? (
                    <img src={logoPreview} alt={t('onboarding.fields.logo')} className="size-full object-cover" />
                  ) : (
                    <Icon name="image-plus" size={22} />
                  )}
                </span>
                <div className="min-w-0">
                  <div className="font-semibold text-body-sm">{t('onboarding.fields.logo')}</div>
                  <div className="text-caption text-ink-muted">{t('onboarding.fields.logoHint')}</div>
                  <label className="mt-2 inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-md border border-dashed border-border px-3.5 text-body-sm font-semibold text-rose-500 hover:border-rose-500">
                    <Icon name="upload" size={15} />
                    {logoFile ? t('onboarding.fields.logoReplace') : t('onboarding.fields.logoPick')}
                    <input
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      onChange={(e) => {
                        const picked = e.target.files?.[0]
                        if (picked) setLogoToCrop(picked)
                        e.target.value = ''
                      }}
                    />
                  </label>
                </div>
              </div>

              <div className="mt-5 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <Field label={t('onboarding.fields.name')} htmlFor="business-name" error={showError('name')} className="sm:col-span-2">
                  <IconInput
                    id="business-name"
                    icon="store"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onBlur={() => markTouched('name')}
                    placeholder="Salon Éclat"
                    error={Boolean(showError('name'))}
                  />
                </Field>

                <Field label={t('onboarding.fields.category')} htmlFor="business-category" error={showError('category')}>
                  <IconSelect
                    id="business-category"
                    icon="sparkles"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    onBlur={() => markTouched('category')}
                    error={Boolean(showError('category'))}
                  >
                    <option value="">{t('onboarding.fields.selectPlaceholder')}</option>
                    {categories.map((c) => (
                      <option key={c.slug} value={c.slug}>
                        {i18n.language === 'en' ? c.nameEn : c.nameFr}
                      </option>
                    ))}
                  </IconSelect>
                </Field>

                {isOther && (
                  <Field label={t('onboarding.fields.categoryOther')} htmlFor="business-category-other" error={showError('categoryOther')}>
                    <IconInput
                      id="business-category-other"
                      icon="tag"
                      value={categoryOther}
                      maxLength={60}
                      placeholder={t('onboarding.fields.categoryOtherPlaceholder')}
                      onChange={(e) => setCategoryOther(e.target.value)}
                      onBlur={() => markTouched('categoryOther')}
                      error={Boolean(showError('categoryOther'))}
                    />
                  </Field>
                )}

                <Field label={t('onboarding.fields.phone')} htmlFor="business-phone" error={showError('phone')}>
                  <IconInput
                    id="business-phone"
                    icon="phone"
                    inputMode="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    onBlur={() => markTouched('phone')}
                    placeholder="+237 6 99 12 34 56"
                    error={Boolean(showError('phone'))}
                  />
                </Field>

                <Field label={t('onboarding.fields.address')} htmlFor="business-address" error={showError('address')} className="sm:col-span-2">
                  <IconInput
                    id="business-address"
                    icon="map-pin"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    onBlur={() => markTouched('address')}
                    placeholder="Rue Njo-Njo"
                    error={Boolean(showError('address'))}
                  />
                </Field>

                <Field label={t('onboarding.fields.area')} htmlFor="business-area" error={showError('area')}>
                  <IconInput
                    id="business-area"
                    icon="navigation"
                    value={area}
                    onChange={(e) => setArea(e.target.value)}
                    onBlur={() => markTouched('area')}
                    placeholder="Bonapriso"
                    error={Boolean(showError('area'))}
                  />
                </Field>

                <Field label={t('onboarding.fields.city')} htmlFor="business-city" error={showError('city')}>
                  <IconSelect
                    id="business-city"
                    icon="building-2"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    onBlur={() => markTouched('city')}
                    error={Boolean(showError('city'))}
                  >
                    <option value="">{t('onboarding.fields.selectPlaceholder')}</option>
                    {BUSINESS_CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </IconSelect>
                </Field>

                <Field label={t('onboarding.fields.email')} htmlFor="business-email" error={showError('email')} className="sm:col-span-2">
                  <IconInput
                    id="business-email"
                    type="email"
                    icon="mail"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onBlur={() => markTouched('email')}
                    placeholder="contact@saloneclat.cm"
                    error={Boolean(showError('email'))}
                  />
                </Field>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="rounded-lg border border-border-subtle bg-surface-card p-4.5 shadow-sm sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <span className="font-mono text-caption font-medium tracking-widest text-rose-500 uppercase">
                  {t('onboarding.cards.documents')}
                </span>
                <span className="text-caption text-ink-muted">{t('onboarding.documents.formats')}</span>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div className="flex flex-col gap-3.5">
                  <DocumentUploadCard
                    label={t('onboarding.documents.rccm.label')}
                    description={t('onboarding.documents.rccm.description')}
                    file={rccmFile}
                    error={fileErrors.rccm}
                    processing={processingDocs.rccm}
                    onPick={(file) => void handlePickDoc('rccm', file)}
                    onRemove={() => setRccmFile(null)}
                  />
                  <Field label={t('onboarding.documents.rccm.numberLabel')} htmlFor="rccm-number" error={numberErrors.rccm}>
                    <IconInput
                      id="rccm-number"
                      icon="file-badge-2"
                      value={rccmNumber}
                      onChange={(e) => {
                        setRccmNumber(e.target.value)
                        setNumberErrors((prev) => ({ ...prev, rccm: undefined }))
                      }}
                      placeholder={t('onboarding.documents.rccm.numberPlaceholder')}
                      error={Boolean(numberErrors.rccm)}
                    />
                  </Field>
                </div>
                <div className="flex flex-col gap-3.5">
                  <DocumentUploadCard
                    label={t('onboarding.documents.niu.label')}
                    description={t('onboarding.documents.niu.description')}
                    file={niuFile}
                    error={fileErrors.niu}
                    processing={processingDocs.niu}
                    onPick={(file) => void handlePickDoc('niu', file)}
                    onRemove={() => setNiuFile(null)}
                  />
                  <Field label={t('onboarding.documents.niu.numberLabel')} htmlFor="niu-number" error={numberErrors.niu}>
                    <IconInput
                      id="niu-number"
                      icon="hash"
                      value={niuNumber}
                      onChange={(e) => {
                        setNiuNumber(e.target.value)
                        setNumberErrors((prev) => ({ ...prev, niu: undefined }))
                      }}
                      placeholder={t('onboarding.documents.niu.numberPlaceholder')}
                      error={Boolean(numberErrors.niu)}
                    />
                  </Field>
                </div>
              </div>

              <div className="mt-4 flex items-start gap-2.5 rounded-md border border-border-subtle bg-surface-sunken px-3.5 py-3 text-body-sm text-ink-muted">
                <Icon name="info" size={16} className="mt-0.5 shrink-0 text-rose-500" />
                <span>{t('onboarding.documents.note')}</span>
              </div>

              {docError && (
                <div role="alert" className="mt-3 flex items-center gap-2 text-body-sm text-status-danger-fg">
                  <Icon name="alert-circle" size={15} />
                  {docError}
                </div>
              )}
            </div>
          )}

          {step === 3 && (
            <div className="flex flex-col gap-4">
              <div className="rounded-lg border border-border-subtle bg-surface-card p-4.5 shadow-sm sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <span className="font-mono text-caption font-medium tracking-widest text-rose-500 uppercase">
                    {t('onboarding.cards.info')}
                  </span>
                  <Button type="button" variant="outline" size="sm" onClick={() => {
                      setServerError(undefined)
                      setStep(1)
                    }}>
                    <Icon name="pencil" size={13} />
                    {t('onboarding.edit')}
                  </Button>
                </div>
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {recap.map((item) => (
                    <div key={item.label} className="rounded-md border border-border-subtle bg-surface-page px-3.5 py-3">
                      <div className="font-mono text-caption text-ink-muted uppercase">{item.label}</div>
                      <div className="mt-0.5 truncate text-body-sm text-ink-strong">{item.value || '—'}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-lg border border-border-subtle bg-surface-card p-4.5 shadow-sm sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <span className="font-mono text-caption font-medium tracking-widest text-rose-500 uppercase">
                    {t('onboarding.cards.documents')}
                  </span>
                  <Button type="button" variant="outline" size="sm" onClick={() => {
                      setServerError(undefined)
                      setStep(2)
                    }}>
                    <Icon name="pencil" size={13} />
                    {t('onboarding.edit')}
                  </Button>
                </div>
                <div className="mt-4 flex flex-col gap-2.5">
                  {[
                    { label: t('onboarding.documents.rccm.label'), file: rccmFile, number: rccmNumber },
                    { label: t('onboarding.documents.niu.label'), file: niuFile, number: niuNumber },
                  ].map((d) => (
                    <div key={d.label} className="flex items-center gap-2.5 rounded-md border border-border-subtle bg-surface-page px-3.5 py-3">
                      <span className="grid size-8 shrink-0 place-items-center rounded-md bg-status-success-bg text-status-success-fg">
                        <Icon name="file-check-2" size={15} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-body-sm font-semibold text-ink-strong">
                          {d.label} · {d.number}
                        </span>
                        <span className="block truncate font-mono text-caption text-ink-muted">
                          {d.file ? `${d.file.name} · ${formatFileSize(d.file.size, i18n.language)}` : ''}
                        </span>
                      </span>
                      <Icon name="check" size={15} className="shrink-0 text-status-success-fg" />
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex items-start gap-2.5 rounded-md border border-rose-500 bg-surface-brand-soft px-3.5 py-3 text-body-sm text-ink-strong">
                <Icon name="clock" size={16} className="mt-0.5 shrink-0 text-rose-500" />
                <span>{t('onboarding.reviewNote')}</span>
              </div>

            </div>
          )}

          {serverError && (
            <div role="alert" className="flex items-start gap-2 rounded-md border border-status-danger-fg bg-status-danger-bg px-3.5 py-3 text-body-sm text-status-danger-fg">
              <Icon name="alert-circle" size={15} className="mt-0.5 shrink-0" />
              {serverError}
            </div>
          )}

          <div className="flex items-center gap-3">
            {step > 1 && (
              <Button type="button" variant="outline" onClick={handleBack}>
                <Icon name="arrow-left" size={15} />
                {t('onboarding.back')}
              </Button>
            )}
            <Button type="button" onClick={() => void handleNext()} disabled={submitting || processingDoc} size="lg" className="flex-1">
              {submitting ? <Icon name="rotate-cw" size={16} className="animate-spin-slow" /> : nextLabel}
            </Button>
          </div>
        </div>
      ) : (
        <div className="mx-auto flex w-full max-w-190 flex-1 flex-col px-6 py-8">
          <div className="rounded-2xl border border-border-subtle bg-surface-card p-6 shadow-xl sm:p-8.5">
            <span className="grid size-14 place-items-center rounded-pill bg-surface-brand-soft text-rose-500">
              <Icon name="send" size={22} />
            </span>
            <h2 className="mt-4.5 font-display text-display-lg font-semibold tracking-[-.035em] text-ink-strong">
              {t('onboarding.doneTitle')}
            </h2>
            <p className="mt-2.5 max-w-[56ch] text-body text-ink-muted">{t('onboarding.doneBody')}</p>

            <div className="mt-5 flex flex-col gap-2.5">
              {doneItems.map((item) => (
                <div key={item.text} className="flex items-start gap-2.5 rounded-md border border-border-subtle bg-surface-page px-3.5 py-3">
                  <span
                    className={cn(
                      'grid size-6.5 shrink-0 place-items-center rounded-sm',
                      item.tone === 'brand' ? 'bg-surface-brand-soft text-rose-500' : 'bg-surface-sunken text-ink-muted',
                    )}
                  >
                    <Icon name={item.icon} size={14} />
                  </span>
                  <span className="text-body-sm text-ink-strong">{item.text}</span>
                </div>
              ))}
            </div>

            <div className="mt-5.5 flex flex-wrap gap-2.5">
              <Button asChild size="lg">
                <Link to="/pro">
                  <Icon name="arrow-right" size={16} />
                  {t('onboarding.doneCta')}
                </Link>
              </Button>
              <Button asChild variant="outline" size="lg">
                <Link to="/aide-entreprises">
                  <Icon name="life-buoy" size={16} />
                  {t('onboarding.doneHelp')}
                </Link>
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
