import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { AtSign, Copy, Eye, EyeOff, Globe, Hash, KeyRound, Mail, Monitor, Moon, Pencil, Sun } from 'lucide-react'
import { useUrlModal } from '@/hooks/useUrlModal'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { MobileBreadcrumbBar } from '@/components/layout/Breadcrumb'
import { localizedErrorOr } from '@/lib/api'
import { useAuthStore } from '@/stores/auth'
import {
  cancelPendingEmail,
  changePassword,
  fetchPendingEmail,
  resendEmailConfirmation,
  updateMe,
  updateTheme,
  updateUiLocale,
} from '@/lib/auth'
import { applyTheme } from '@/lib/theme'
import { shouldShowEmail, userDisplayName, userInitials } from '@/lib/user'
import { ChangeEmailModal } from '@/components/profile/ChangeEmailModal'
import { ActiveSessions } from '@/components/profile/ActiveSessions'
import { TwoFactorSection } from '@/components/profile/TwoFactorSection'

const ALL_LOCALES = [
  { code: 'es', label: 'Español' },
  { code: 'en', label: 'English' },
  { code: 'pt', label: 'Português' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'it', label: 'Italiano' },
]

// One Intl.DateTimeFormat per locale, cached at module scope so it survives
// component unmounts and is allocated only once per language ever.
const memberSinceFormatters = new Map<string, Intl.DateTimeFormat>()
function getMemberSinceFormatter(locale: string): Intl.DateTimeFormat {
  let f = memberSinceFormatters.get(locale)
  if (!f) {
    f = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric' })
    memberSinceFormatters.set(locale, f)
  }
  return f
}

function formatRelativeShort(iso: string, t: ReturnType<typeof useTranslation>['t']): string {
  const ms = Date.now() - new Date(iso).getTime()
  const min = Math.floor(ms / 60000)
  if (min < 1) return t('audit.justNow', { defaultValue: 'just now' })
  if (min < 60) return t('audit.minutesAgo', { count: min, defaultValue: '{{count}}m ago' })
  const hours = Math.floor(min / 60)
  if (hours < 24) return t('audit.hoursAgo', { count: hours, defaultValue: '{{count}}h ago' })
  const days = Math.floor(hours / 24)
  return t('audit.daysAgo', { count: days, defaultValue: '{{count}}d ago' })
}

export function ProfilePage() {
  const { t, i18n } = useTranslation()
  const user = useAuthStore((s) => s.user)
  const setUser = useAuthStore((s) => s.setUser)

  const dateFormatter = getMemberSinceFormatter(i18n.language)

  const [uiLocale, setUiLocale] = useState(user?.ui_locale || i18n.language)
  // Theme is server-side now; localStorage is just a pre-auth cache. Server
  // value (user.theme) wins on every load — see hydration effect below.
  const [theme, setTheme] = useState<'system' | 'light' | 'dark'>(
    () => (user?.theme as 'system' | 'light' | 'dark' | undefined)
      ?? (localStorage.getItem('theme') as 'system' | 'light' | 'dark' | null)
      ?? 'system',
  )
  const [savingTheme, setSavingTheme] = useState(false)
  const editNameModal = useUrlModal('edit-profile-name')
  const passwordModal = useUrlModal('change-password')
  const emailModal = useUrlModal('change-email')

  const [pendingEmail, setPendingEmail] = useState<string | null>(null)
  const [resending, setResending] = useState(false)
  const [cancelling, setCancelling] = useState(false)

  const refreshPending = useCallback(async () => {
    // The email section is hidden while impersonating: nothing to refresh.
    if (user?.is_hijacked) return
    try {
      const res = await fetchPendingEmail()
      setPendingEmail(res.pending_email)
    } catch {
      setPendingEmail(null)
    }
  }, [user?.is_hijacked])

  useEffect(() => {
    void refreshPending()
  }, [refreshPending])

  // Identity dialogs aren't mounted while impersonating; drop a stale
  // `?modal=change-email|change-password` from the URL (a navigation side
  // effect, so it belongs in an effect, not in render).
  const isHijacked = Boolean(user?.is_hijacked)
  const { open: emailOpen, closeModal: closeEmailModal } = emailModal
  const { open: passwordOpen, closeModal: closePasswordModal } = passwordModal
  useEffect(() => {
    if (!isHijacked) return
    if (emailOpen) closeEmailModal()
    else if (passwordOpen) closePasswordModal()
  }, [isHijacked, emailOpen, passwordOpen, closeEmailModal, closePasswordModal])

  const handleResend = async () => {
    setResending(true)
    try {
      await resendEmailConfirmation()
      toast.success(t('profile.emailChange.resentToast'))
    } catch {
      toast.error(t('common.saveError', { defaultValue: 'Could not resend' }))
    } finally {
      setResending(false)
    }
  }

  const handleCancelPending = async () => {
    setCancelling(true)
    try {
      await cancelPendingEmail()
      setPendingEmail(null)
      toast.success(t('profile.emailChange.cancelledToast'))
    } catch {
      toast.error(t('common.saveError', { defaultValue: 'Could not cancel' }))
    } finally {
      setCancelling(false)
    }
  }

  const initial = userInitials(user)
  const displayName = userDisplayName(user)

  return (
    <div className="cmp-profile-page">
      <MobileBreadcrumbBar />
      <div className="flex flex-col gap-6 p-6 lg:p-8">
        <h1 className="text-2xl font-semibold text-foreground">
          {t('profile.title', { defaultValue: 'Profile' })}
        </h1>

        {/* Header band: avatar + name + email + role + Edit */}
        <Card className="p-6">
          <div className="flex items-center gap-4">
            <Avatar className="h-16 w-16">
              <AvatarFallback className="bg-indigo-500 text-xl font-semibold uppercase text-white">
                {initial}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="truncate text-lg font-semibold text-foreground">{displayName || '—'}</p>
                {user?.role && (
                  <Badge variant="outline" className="capitalize">{user.role}</Badge>
                )}
              </div>
              {shouldShowEmail(user) && (
                <p className="truncate text-sm text-muted-foreground">{user?.email}</p>
              )}
              {user?.public_id && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(user.public_id)
                      toast.success(t('profile.userIdCopied'))
                    } catch {
                      toast.error(t('common.saveError', { defaultValue: 'Could not copy' }))
                    }
                  }}
                  title={t('profile.userIdHint')}
                  className="mt-1 inline-flex items-center gap-1.5 rounded-md bg-muted px-2 py-0.5 font-mono text-xs text-muted-foreground transition hover:bg-accent hover:text-foreground"
                  aria-label={t('profile.userIdCopy')}
                >
                  <Hash className="h-3 w-3" />
                  {user.public_id}
                  <Copy className="h-3 w-3 opacity-60" />
                </button>
              )}
              {user && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {t('profile.memberSince', {
                    date: dateFormatter.format(new Date(user.date_joined)),
                    defaultValue: 'Member since {{date}}',
                  })}
                  {user.last_login && (
                    <>
                      {' · '}
                      {t('profile.lastLogin', {
                        when: formatRelativeShort(user.last_login, t),
                        defaultValue: 'Last login {{when}}',
                      })}
                    </>
                  )}
                </p>
              )}
            </div>
            <Button variant="outline" onClick={() => editNameModal.openModal()}>
              <Pencil className="h-4 w-4" />
              {t('profile.edit', { defaultValue: 'Edit' })}
            </Button>
          </div>
        </Card>

        {/* Security */}
        <Card className="gap-4 p-6">
          <h2 className="text-base font-semibold text-foreground">
            {t('profile.security', { defaultValue: 'Security' })}
          </h2>

          {user?.is_hijacked ? (
            <p className="rounded-md border border-border bg-muted p-3 text-sm text-muted-foreground">
              {t('profile.identityLockedHijack', {
                defaultValue: 'Email, password and two-factor settings are hidden while you impersonate this user. Only the user can change them.',
              })}
            </p>
          ) : (
            <>
              {/* Email change */}
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-50 text-sky-500 dark:bg-sky-950/40">
                    <AtSign className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground">
                      {t('profile.email', { defaultValue: 'Email' })}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">{user?.email}</p>
                  </div>
                </div>
                <Button variant="outline" size="sm" onClick={() => emailModal.openModal()}>
                  {t('profile.emailChange.editAction')}
                </Button>
              </div>

              {pendingEmail && (
                <div className="flex flex-col gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 dark:border-amber-900 dark:bg-amber-950/30">
                  <div className="flex items-start gap-3">
                    <Mail className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-amber-900 dark:text-amber-200">
                        {t('profile.emailChange.pendingTitle')}
                      </p>
                      <p className="text-xs text-amber-800 dark:text-amber-300">
                        {t('profile.emailChange.pendingBody', { email: pendingEmail })}
                      </p>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={handleResend} disabled={resending}>
                      {resending
                        ? t('profile.emailChange.resending')
                        : t('profile.emailChange.resendAction')}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={handleCancelPending} disabled={cancelling}>
                      {t('profile.emailChange.cancelAction')}
                    </Button>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-50 text-amber-500 dark:bg-amber-950/40">
                    <KeyRound className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-foreground">
                      {t('profile.changePassword', { defaultValue: 'Password' })}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {user?.has_password === false
                        ? t('profile.setPasswordHint', {
                            defaultValue: 'Set a password so you can log in with email + password (in addition to Google).',
                          })
                        : t('profile.changePasswordHint', {
                            defaultValue: 'Change your password without leaving the dashboard.',
                          })}
                    </p>
                  </div>
                </div>
                <Button variant="outline" size="sm" onClick={() => passwordModal.openModal()}>
                  {user?.has_password === false
                    ? t('profile.setPasswordBtn', { defaultValue: 'Set password' })
                    : t('profile.changePasswordBtn', { defaultValue: 'Change password' })}
                </Button>
              </div>

              {/* Two-factor authentication */}
              <div className="border-t border-border pt-4">
                <TwoFactorSection />
              </div>
            </>
          )}

          {/* Active sessions sub-section. Filtered to the current user's
              non-hijack sessions; revoke ends the matching django_session
              so the other device gets 401 on its next request. */}
          <div className="flex flex-col gap-3 border-t border-border pt-4">
            <div>
              <p className="text-sm font-medium text-foreground">
                {t('profile.sessions.title', { defaultValue: 'Active sessions' })}
              </p>
              <p className="text-xs text-muted-foreground">
                {t('profile.sessions.description', {
                  defaultValue: 'Devices where this account is currently signed in. Revoke any session to sign out from that device.',
                })}
              </p>
            </div>
            <ActiveSessions readOnly={Boolean(user?.is_hijacked)} />
          </div>
        </Card>

        {!user?.is_hijacked && <ChangeEmailModal onChangeRequested={refreshPending} />}

        {/* Preferences */}
        <Card className="gap-4 p-6">
          <h2 className="text-base font-semibold text-foreground">
            {t('profile.preferences', { defaultValue: 'Preferences' })}
          </h2>

          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-50">
                  <Globe className="h-4 w-4 text-indigo-500" />
                </div>
                <div>
                  <p className="text-sm font-medium text-foreground">
                    {t('profile.uiLanguage', { defaultValue: 'Interface language' })}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t('profile.uiLanguageHint', { defaultValue: 'Language for menus and buttons.' })}
                  </p>
                </div>
              </div>
              <Select
                value={uiLocale}
                onValueChange={async (val) => {
                  if (!val) return
                  setUiLocale(val)
                  i18n.changeLanguage(val)
                  localStorage.setItem('ui_locale', val)
                  try {
                    await updateUiLocale(val)
                  } catch { /* best-effort */ }
                }}
              >
                <SelectTrigger className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ALL_LOCALES.map((l) => (
                    <SelectItem key={l.code} value={l.code}>
                      {l.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-50 dark:bg-amber-950/40">
                  {theme === 'dark' ? (
                    <Moon className="h-4 w-4 text-amber-500" />
                  ) : theme === 'light' ? (
                    <Sun className="h-4 w-4 text-amber-500" />
                  ) : (
                    <Monitor className="h-4 w-4 text-amber-500" />
                  )}
                </div>
                <div>
                  <p className="text-sm font-medium text-foreground">
                    {t('profile.theme', { defaultValue: 'Theme' })}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t('profile.themeHint', { defaultValue: 'Choose light, dark, or follow system.' })}
                  </p>
                </div>
              </div>
              <Select
                value={theme}
                disabled={savingTheme}
                onValueChange={async (val) => {
                  if (!val) return
                  const next = val as 'system' | 'light' | 'dark'
                  // Optimistic UI: apply locally so the user sees the switch
                  // instantly. Server is best-effort; on failure we toast and
                  // keep the optimistic value (localStorage stays in sync).
                  setTheme(next)
                  applyTheme(next)
                  setSavingTheme(true)
                  try {
                    await updateTheme(next)
                    if (user) setUser({ ...user, theme: next })
                  } catch {
                    toast.error(t('common.saveError', { defaultValue: 'Could not save' }))
                  } finally {
                    setSavingTheme(false)
                  }
                }}
              >
                <SelectTrigger className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="system">
                    {t('profile.themeSystem', { defaultValue: 'System' })}
                  </SelectItem>
                  <SelectItem value="light">
                    {t('profile.themeLight', { defaultValue: 'Light' })}
                  </SelectItem>
                  <SelectItem value="dark">
                    {t('profile.themeDark', { defaultValue: 'Dark' })}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </Card>
      </div>

      {editNameModal.open && user && (
        <EditNameDialog
          open={editNameModal.open}
          onClose={editNameModal.closeModal}
          firstName={user.first_name}
          lastName={user.last_name}
          onSaved={(updated) => {
            setUser(updated)
            editNameModal.closeModal()
          }}
        />
      )}

      {passwordModal.open && !user?.is_hijacked && (
        <ChangePasswordDialog
          open={passwordModal.open}
          onClose={passwordModal.closeModal}
          hasPassword={user?.has_password !== false}
        />
      )}
    </div>
  )
}

// ----- Edit name dialog -----

const nameSchema = z.object({
  first_name: z.string().max(150),
  last_name: z.string().max(150),
})

type NameFormValues = z.infer<typeof nameSchema>

interface EditNameDialogProps {
  open: boolean
  onClose: () => void
  firstName: string
  lastName: string
  onSaved: (user: import('@/lib/auth').AuthUser) => void
}

function EditNameDialog({ open, onClose, firstName, lastName, onSaved }: EditNameDialogProps) {
  const { t } = useTranslation()
  const [saving, setSaving] = useState(false)

  const form = useForm<NameFormValues>({
    resolver: zodResolver(nameSchema),
    defaultValues: { first_name: firstName, last_name: lastName },
  })

  const onSubmit = async (data: NameFormValues) => {
    setSaving(true)
    try {
      const updated = await updateMe(data)
      toast.success(t('profile.accountSaved', { defaultValue: 'Profile saved' }))
      onSaved(updated)
    } catch (err: unknown) {
      const apiError = err as { detail?: string; first_name?: string; last_name?: string }
      if (apiError.first_name) {
        form.setError('first_name', { message: apiError.first_name })
      }
      if (apiError.last_name) {
        form.setError('last_name', { message: apiError.last_name })
      }
      toast.error(apiError.detail ?? t('profile.accountSaveError', { defaultValue: 'Could not save profile' }))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="cmp-edit-name-dialog sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('profile.accountInfo', { defaultValue: 'Account info' })}</DialogTitle>
          <DialogDescription>
            {t('profile.accountInfoHint', { defaultValue: 'Edit your first and last name.' })}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
            <FormField
              control={form.control}
              name="first_name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('profile.firstName', { defaultValue: 'First name' })}</FormLabel>
                  <FormControl>
                    <Input {...field} maxLength={150} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="last_name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('profile.lastName', { defaultValue: 'Last name' })}</FormLabel>
                  <FormControl>
                    <Input {...field} maxLength={150} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
                {t('profile.accountCancel', { defaultValue: 'Cancel' })}
              </Button>
              <Button type="submit" disabled={saving}>
                {saving
                  ? t('profile.accountSaving', { defaultValue: 'Saving…' })
                  : t('profile.accountSave', { defaultValue: 'Save' })}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}

// ----- Change password dialog -----

interface ChangePasswordDialogProps {
  open: boolean
  onClose: () => void
  /** True when the user already has a usable password (needs current). False for social-only users setting one for the first time. */
  hasPassword: boolean
}

function ChangePasswordDialog({ open, onClose, hasPassword }: ChangePasswordDialogProps) {
  const { t } = useTranslation()
  const [saving, setSaving] = useState(false)
  const [showCurrent, setShowCurrent] = useState(false)
  const [showNew, setShowNew] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)

  const passwordSchema = z
    .object({
      current_password: hasPassword
        ? z.string().min(1, t('profile.fieldRequired', { defaultValue: 'Required' }))
        : z.string().optional(),
      new_password: z.string().min(8, t('profile.passwordTooShort', { defaultValue: 'Minimum 8 characters' })),
      confirm_password: z.string().min(1, t('profile.fieldRequired', { defaultValue: 'Required' })),
    })
    .refine((data) => data.new_password === data.confirm_password, {
      message: t('profile.passwordMismatch', { defaultValue: 'Passwords do not match' }),
      path: ['confirm_password'],
    })

  type PasswordFormValues = z.infer<typeof passwordSchema>

  const form = useForm<PasswordFormValues>({
    resolver: zodResolver(passwordSchema),
    defaultValues: { current_password: '', new_password: '', confirm_password: '' },
  })

  const onSubmit = async (data: PasswordFormValues) => {
    setSaving(true)
    try {
      const payload = hasPassword
        ? data
        : { new_password: data.new_password, confirm_password: data.confirm_password }
      await changePassword(payload)
      toast.success(
        hasPassword
          ? t('profile.passwordChanged', { defaultValue: 'Password changed' })
          : t('profile.passwordSet', { defaultValue: 'Password set' }),
      )
      form.reset()
      onClose()
    } catch (err: unknown) {
      const apiError = err as {
        detail?: string
        current_password?: string
        new_password?: string | string[]
        confirm_password?: string
      }
      if (apiError.current_password) {
        form.setError('current_password', { message: apiError.current_password })
      }
      if (apiError.new_password) {
        const msg = Array.isArray(apiError.new_password)
          ? apiError.new_password.join(' ')
          : apiError.new_password
        form.setError('new_password', { message: msg })
      }
      if (apiError.confirm_password) {
        form.setError('confirm_password', { message: apiError.confirm_password })
      }
      if (!apiError.current_password && !apiError.new_password && !apiError.confirm_password) {
        // Coded errors (`reauth_required`, `locked`…) come translated.
        toast.error(localizedErrorOr(err, t('profile.passwordChangeError', { defaultValue: 'Could not change password' })))
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="cmp-change-password-dialog sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {hasPassword
              ? t('profile.changePassword', { defaultValue: 'Change password' })
              : t('profile.setPassword', { defaultValue: 'Set password' })}
          </DialogTitle>
          <DialogDescription>
            {hasPassword
              ? t('profile.changePasswordHint', {
                  defaultValue: 'Change your password without leaving the dashboard.',
                })
              : t('profile.setPasswordHint', {
                  defaultValue: 'Set a password so you can log in with email + password (in addition to Google).',
                })}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
            {hasPassword && (
              <FormField
                control={form.control}
                name="current_password"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('profile.currentPassword', { defaultValue: 'Current password' })}</FormLabel>
                    <div className="relative">
                      <FormControl>
                        <Input
                          {...field}
                          type={showCurrent ? 'text' : 'password'}
                          autoComplete="current-password"
                          className="pr-10"
                        />
                      </FormControl>
                      <button
                        type="button"
                        onClick={() => setShowCurrent((v) => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                        aria-label={showCurrent
                          ? t('profile.hidePassword', { defaultValue: 'Hide password' })
                          : t('profile.showPassword', { defaultValue: 'Show password' })}
                      >
                        {showCurrent ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
            <FormField
              control={form.control}
              name="new_password"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('profile.newPassword', { defaultValue: 'New password' })}</FormLabel>
                  <div className="relative">
                    <FormControl>
                      <Input
                        {...field}
                        type={showNew ? 'text' : 'password'}
                        autoComplete="new-password"
                        className="pr-10"
                      />
                    </FormControl>
                    <button
                      type="button"
                      onClick={() => setShowNew((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      aria-label={showNew
                        ? t('profile.hidePassword', { defaultValue: 'Hide password' })
                        : t('profile.showPassword', { defaultValue: 'Show password' })}
                    >
                      {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="confirm_password"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('profile.confirmPassword', { defaultValue: 'Confirm password' })}</FormLabel>
                  <div className="relative">
                    <FormControl>
                      <Input
                        {...field}
                        type={showConfirm ? 'text' : 'password'}
                        autoComplete="new-password"
                        className="pr-10"
                      />
                    </FormControl>
                    <button
                      type="button"
                      onClick={() => setShowConfirm((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      aria-label={showConfirm
                        ? t('profile.hidePassword', { defaultValue: 'Hide password' })
                        : t('profile.showPassword', { defaultValue: 'Show password' })}
                    >
                      {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
                {t('profile.accountCancel', { defaultValue: 'Cancel' })}
              </Button>
              <Button type="submit" disabled={saving}>
                {saving
                  ? t('profile.accountSaving', { defaultValue: 'Saving…' })
                  : hasPassword
                    ? t('profile.changePasswordBtn', { defaultValue: 'Change password' })
                    : t('profile.setPasswordBtn', { defaultValue: 'Set password' })}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
