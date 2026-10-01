import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Loader2, LogOut, Monitor, Smartphone, Tablet } from 'lucide-react'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  listMySessions,
  revokeOtherSessions,
  revokeSession,
  type MySession,
} from '@/lib/sessions'
import { parseUserAgent, type DeviceKind } from '@/lib/userAgent'

function formatRelative(iso: string, t: ReturnType<typeof useTranslation>['t']): string {
  const ms = Date.now() - new Date(iso).getTime()
  const min = Math.floor(ms / 60000)
  if (min < 1) return t('audit.justNow', { defaultValue: 'just now' })
  if (min < 60) return t('audit.minutesAgo', { count: min, defaultValue: '{{count}}m ago' })
  const hours = Math.floor(min / 60)
  if (hours < 24) return t('audit.hoursAgo', { count: hours, defaultValue: '{{count}}h ago' })
  const days = Math.floor(hours / 24)
  return t('audit.daysAgo', { count: days, defaultValue: '{{count}}d ago' })
}

function DeviceIcon({ kind }: { kind: DeviceKind }) {
  if (kind === 'mobile') return <Smartphone className="cmp-device-icon h-4 w-4" />
  if (kind === 'tablet') return <Tablet className="cmp-device-icon h-4 w-4" />
  return <Monitor className="cmp-device-icon h-4 w-4" />
}

interface ActiveSessionsProps {
  /** Hide revoke actions (impersonated session: revoking is the user's call). */
  readOnly?: boolean
}

export function ActiveSessions({ readOnly = false }: ActiveSessionsProps) {
  const { t } = useTranslation()
  const [sessions, setSessions] = useState<MySession[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [revokingId, setRevokingId] = useState<string | null>(null)
  const [confirmOthers, setConfirmOthers] = useState(false)
  const [revokingOthers, setRevokingOthers] = useState(false)

  const refresh = useCallback(async () => {
    try {
      const rows = await listMySessions()
      setSessions(rows)
    } catch {
      setSessions([])
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    listMySessions()
      .then((rows) => { if (!cancelled) setSessions(rows) })
      .catch(() => { if (!cancelled) setSessions([]) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [])

  const handleRevoke = async (id: string) => {
    setRevokingId(id)
    try {
      await revokeSession(id)
      await refresh()
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      toast.error(apiError.detail ?? t('profile.sessions.revokeError', { defaultValue: 'Could not revoke session' }))
    } finally {
      setRevokingId(null)
    }
  }

  const handleRevokeOthers = async () => {
    setRevokingOthers(true)
    try {
      const res = await revokeOtherSessions()
      toast.success(t('profile.sessions.revokeOthersSuccess', {
        count: res.revoked,
        defaultValue: 'Revoked {{count}} other session(s)',
      }))
      await refresh()
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      toast.error(apiError.detail ?? t('profile.sessions.revokeError', { defaultValue: 'Could not revoke sessions' }))
    } finally {
      setRevokingOthers(false)
      setConfirmOthers(false)
    }
  }

  if (loading || sessions === null) {
    return (
      <div className="cmp-active-sessions flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        {t('profile.sessions.loading', { defaultValue: 'Loading sessions…' })}
      </div>
    )
  }

  if (sessions.length === 0) {
    return (
      <p className="cmp-active-sessions text-sm text-muted-foreground">
        {t('profile.sessions.empty', { defaultValue: 'No other active sessions.' })}
      </p>
    )
  }

  const otherCount = sessions.filter((s) => !s.is_current).length

  return (
    <div className="cmp-active-sessions flex flex-col gap-3">
      <ul className="flex flex-col gap-2">
        {sessions.map((s) => {
          const parsed = parseUserAgent(s.user_agent)
          return (
            <li
              key={s.id}
              className="flex items-center justify-between gap-3 rounded-lg border border-border p-3"
            >
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                  <DeviceIcon kind={parsed.deviceKind} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-foreground">
                    {parsed.browser} · {parsed.os}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {s.ip_address ?? '—'}
                    {' · '}
                    {t('profile.sessions.lastActivity', {
                      when: formatRelative(s.last_activity_at, t),
                      defaultValue: 'Last seen {{when}}',
                    })}
                  </p>
                </div>
              </div>
              {s.is_current ? (
                <Badge variant="secondary" className="shrink-0">
                  {t('profile.sessions.currentBadge', { defaultValue: 'This device' })}
                </Badge>
              ) : readOnly ? null : (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleRevoke(s.id)}
                  disabled={revokingId === s.id}
                >
                  {revokingId === s.id
                    ? t('profile.sessions.revoking', { defaultValue: 'Revoking…' })
                    : t('profile.sessions.revokeAction', { defaultValue: 'Revoke' })}
                </Button>
              )}
            </li>
          )
        })}
      </ul>

      {otherCount > 0 && !readOnly && (
        <div className="flex justify-end">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setConfirmOthers(true)}
            disabled={revokingOthers}
          >
            <LogOut className="mr-1 h-4 w-4" />
            {t('profile.sessions.revokeOthersAction', {
              defaultValue: 'Sign out everywhere else',
            })}
          </Button>
        </div>
      )}

      <AlertDialog open={confirmOthers} onOpenChange={setConfirmOthers}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('profile.sessions.revokeOthersConfirmTitle', {
                defaultValue: 'Sign out from other devices?',
              })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('profile.sessions.revokeOthersConfirmBody', {
                count: otherCount,
                defaultValue: 'This will end {{count}} other session(s). You stay signed in on this device.',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              {t('common.cancel', { defaultValue: 'Cancel' })}
            </AlertDialogCancel>
            <AlertDialogAction onClick={handleRevokeOthers} disabled={revokingOthers}>
              {revokingOthers
                ? t('profile.sessions.revoking', { defaultValue: 'Revoking…' })
                : t('profile.sessions.revokeOthersAction', {
                    defaultValue: 'Sign out everywhere else',
                  })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
