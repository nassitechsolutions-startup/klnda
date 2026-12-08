import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon, type IconName } from '@/components/Icon'
import { SectionError, SectionLoading } from '@/components/PageLoading'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { ApiRequestError } from '@/lib/api'
import { CATEGORY_ICONS } from '@/lib/categoryIcons'
import { ImageUploadField } from '@/features/pro/components/ImageUploadField'
import { CATEGORY_CROP, CATEGORY_RULES } from '@/features/pro/lib/imageValidation'
import * as api from '../lib/adminCategoriesApi'
import type { AdminCategory, CategoryIconName } from '../lib/adminCategoriesApi'

type Notify = (icon: IconName, title: string, body: string) => void

/** The message for an error the API names; anything else is the generic failure. */
function errorKey(err: unknown): string {
  const code = err instanceof ApiRequestError ? err.code : ''
  if (code === 'CATEGORY_NAME_TAKEN') return 'nameTaken'
  if (code === 'CATEGORY_IN_USE') return 'inUse'
  if (code === 'LAST_CATEGORY') return 'lastCategory'
  return 'failed'
}

function IconPicker({ value, onChange, label }: { value: string; onChange: (icon: CategoryIconName) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {CATEGORY_ICONS.map((icon) => (
        <button
          key={icon}
          type="button"
          role="radio"
          aria-checked={value === icon}
          aria-label={icon}
          onClick={() => onChange(icon)}
          className={`grid size-9 place-items-center rounded-md border transition-colors ${
            value === icon ? 'border-rose-500 bg-surface-brand-soft text-rose-600' : 'border-border-subtle text-ink-muted hover:border-rose-300'
          }`}
        >
          <Icon name={icon} size={17} />
        </button>
      ))}
    </div>
  )
}

function CategoryRow({
  category,
  first,
  last,
  onChanged,
  onList,
  onDelete,
  notify,
}: {
  category: AdminCategory
  first: boolean
  last: boolean
  onChanged: (updated: AdminCategory) => void
  onList: (categories: AdminCategory[]) => void
  onDelete: (category: AdminCategory) => void
  notify: Notify
}) {
  const { t } = useTranslation()
  const [nameFr, setNameFr] = useState(category.nameFr)
  const [nameEn, setNameEn] = useState(category.nameEn)
  const [icon, setIcon] = useState(category.icon)
  const [busy, setBusy] = useState(false)
  const dirty = nameFr.trim() !== category.nameFr || nameEn.trim() !== category.nameEn || icon !== category.icon

  async function run<T>(action: () => Promise<T>, done: (result: T) => void) {
    setBusy(true)
    try {
      done(await action())
    } catch (err) {
      notify('alert-circle', t('admin.categories.errors.title'), t(`admin.categories.errors.${errorKey(err)}`))
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className={`rounded-2xl border bg-surface-card p-4 shadow-sm ${category.isActive ? 'border-border-subtle' : 'border-dashed border-border-subtle opacity-75'}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-body font-semibold text-ink-strong">
            <Icon name={icon as IconName} size={18} className="text-rose-500" />
            {category.nameFr}
            {!category.isActive && <span className="rounded-pill bg-surface-sunken px-2 py-0.5 text-caption font-medium text-ink-muted">{t('admin.categories.hidden')}</span>}
          </p>
          <p className="mt-0.5 font-mono text-caption text-ink-muted">
            {t('admin.categories.counts', { count: category.businessCount })} ({t('admin.categories.visible', { count: category.visibleCount })}) · /{category.slug}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <Button variant="outline" size="sm" disabled={busy || first} aria-label={t('admin.categories.moveUp', { name: category.nameFr })} onClick={() => void run(() => api.moveCategory(category.id, 'up'), (r) => onList(r.categories))}>
            <Icon name="arrow-up" size={15} />
          </Button>
          <Button variant="outline" size="sm" disabled={busy || last} aria-label={t('admin.categories.moveDown', { name: category.nameFr })} onClick={() => void run(() => api.moveCategory(category.id, 'down'), (r) => onList(r.categories))}>
            <Icon name="arrow-down" size={15} />
          </Button>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void run(() => api.updateCategory(category.id, { isActive: !category.isActive }), onChanged)}>
            <Icon name={category.isActive ? 'eye-off' : 'eye'} size={15} />
            {category.isActive ? t('admin.categories.hide') : t('admin.categories.show')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={busy || category.businessCount > 0}
            title={category.businessCount > 0 ? t('admin.categories.inUseHint') : undefined}
            aria-label={t('admin.categories.delete', { name: category.nameFr })}
            onClick={() => onDelete(category)}
          >
            <Icon name="trash-2" size={15} />
          </Button>
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[220px_1fr]">
        <ImageUploadField
          label={t('admin.categories.photo')}
          hint={t('admin.categories.photoHint')}
          buttonLabel={category.imageUrl ? t('admin.categories.changePhoto') : t('admin.categories.addPhoto')}
          icon="image-plus"
          currentUrl={category.imageUrl}
          rules={CATEGORY_RULES}
          shape="square"
          crop={CATEGORY_CROP}
          cropTitle={t('admin.categories.cropTitle', { name: category.nameFr })}
          disabled={busy}
          onPicked={async (file) => {
            const updated = await api.uploadCategoryImage(category.id, file)
            onChanged(updated)
          }}
        />

        <div className="flex flex-col gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className="text-caption font-medium text-ink-muted">{t('admin.categories.nameFr')}</span>
              <Input value={nameFr} maxLength={60} onChange={(e) => setNameFr(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-caption font-medium text-ink-muted">{t('admin.categories.nameEn')}</span>
              <Input value={nameEn} maxLength={60} onChange={(e) => setNameEn(e.target.value)} />
            </label>
          </div>
          <IconPicker value={icon} onChange={setIcon} label={t('admin.categories.icon')} />
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={busy || !dirty || nameFr.trim() === '' || nameEn.trim() === ''}
              onClick={() =>
                void run(() => api.updateCategory(category.id, { nameFr: nameFr.trim(), nameEn: nameEn.trim(), icon: icon as CategoryIconName }), (updated) => {
                  onChanged(updated)
                  notify('check', t('admin.categories.saved.title'), t('admin.categories.saved.body'))
                })
              }
            >
              {t('admin.categories.save')}
            </Button>
            {category.imageUrl && (
              <Button variant="outline" size="sm" disabled={busy} onClick={() => void run(() => api.removeCategoryImage(category.id), onChanged)}>
                {t('admin.categories.removePhoto')}
              </Button>
            )}
          </div>
        </div>
      </div>
    </li>
  )
}

/**
 * Back-office › Paramètres › Catégories: the list businesses choose from at sign-up, the search
 * filters and the landing page's cards. Every rule is enforced by the API (admin only, unique
 * names, a category in use is hidden rather than deleted, the last visible one stays); the screen
 * only offers what makes sense.
 */
export function SettingsCategoriesTab({ notify }: { notify: Notify }) {
  const { t } = useTranslation()
  const [categories, setCategories] = useState<AdminCategory[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [nameFr, setNameFr] = useState('')
  const [nameEn, setNameEn] = useState('')
  const [icon, setIcon] = useState<CategoryIconName>('sparkles')
  const [creating, setCreating] = useState(false)
  const [toDelete, setToDelete] = useState<AdminCategory | null>(null)

  async function load() {
    setFailed(false)
    try {
      setCategories((await api.listCategories()).categories)
    } catch {
      setFailed(true)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  function replace(updated: AdminCategory) {
    setCategories((list) => list?.map((c) => (c.id === updated.id ? updated : c)) ?? list)
  }

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault()
    setCreating(true)
    try {
      const created = await api.createCategory({ nameFr: nameFr.trim(), nameEn: nameEn.trim(), icon })
      setCategories((list) => [...(list ?? []), created])
      setNameFr('')
      setNameEn('')
      notify('check', t('admin.categories.created.title'), t('admin.categories.created.body', { name: created.nameFr }))
    } catch (err) {
      notify('alert-circle', t('admin.categories.errors.title'), t(`admin.categories.errors.${errorKey(err)}`))
    } finally {
      setCreating(false)
    }
  }

  async function confirmDelete() {
    const category = toDelete
    if (!category) return
    setToDelete(null)
    try {
      await api.deleteCategory(category.id)
      setCategories((list) => list?.filter((c) => c.id !== category.id) ?? list)
      notify('trash-2', t('admin.categories.deleted.title'), t('admin.categories.deleted.body', { name: category.nameFr }))
    } catch (err) {
      notify('alert-circle', t('admin.categories.errors.title'), t(`admin.categories.errors.${errorKey(err)}`))
    }
  }

  if (failed) return <SectionError message={t('admin.errors.generic')} onRetry={() => void load()} />
  if (!categories) return <SectionLoading />

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={(e) => void handleCreate(e)} className="rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm">
        <h2 className="font-mono text-overline font-medium uppercase text-rose-500">{t('admin.categories.newTitle')}</h2>
        <p className="mt-1 font-mono text-caption text-ink-muted">{t('admin.categories.newHint')}</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5">
            <span className="text-caption font-medium text-ink-muted">{t('admin.categories.nameFr')}</span>
            <Input value={nameFr} maxLength={60} onChange={(e) => setNameFr(e.target.value)} required />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-caption font-medium text-ink-muted">{t('admin.categories.nameEn')}</span>
            <Input value={nameEn} maxLength={60} onChange={(e) => setNameEn(e.target.value)} required />
          </label>
        </div>
        <div className="mt-3">
          <IconPicker value={icon} onChange={setIcon} label={t('admin.categories.icon')} />
        </div>
        <Button type="submit" className="mt-4" disabled={creating || nameFr.trim() === '' || nameEn.trim() === ''}>
          <Icon name="plus" size={16} />
          {t('admin.categories.add')}
        </Button>
      </form>

      <ul className="flex flex-col gap-3">
        {categories.map((category, index) => (
          <CategoryRow
            key={category.id}
            category={category}
            first={index === 0}
            last={index === categories.length - 1}
            onChanged={replace}
            onList={setCategories}
            onDelete={setToDelete}
            notify={notify}
          />
        ))}
      </ul>

      <Dialog open={toDelete !== null} onOpenChange={(open) => !open && setToDelete(null)}>
        <DialogContent className="max-w-md">
          <DialogTitle>{t('admin.categories.confirmDelete.title', { name: toDelete?.nameFr ?? '' })}</DialogTitle>
          <DialogDescription>{t('admin.categories.confirmDelete.body')}</DialogDescription>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setToDelete(null)}>
              {t('admin.categories.confirmDelete.cancel')}
            </Button>
            <Button onClick={() => void confirmDelete()}>{t('admin.categories.confirmDelete.confirm')}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
