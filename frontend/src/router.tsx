import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import { AuthGuard } from '@/components/auth/AuthGuard'
import { AuthLayout } from '@/components/auth/AuthLayout'
import { DashboardLayout } from '@/components/layout/DashboardLayout'
import { LoginPage } from '@/pages/LoginPage'
import { SignupPage } from '@/pages/SignupPage'
import { ForgotPasswordPage } from '@/pages/ForgotPasswordPage'
import { ResetPasswordPage } from '@/pages/ResetPasswordPage'
import { ConfirmEmailPage } from '@/pages/auth/ConfirmEmailPage'
import { AcceptInvitePage } from '@/pages/auth/AcceptInvitePage'
import { ActivateTwoFactorPage } from '@/pages/auth/ActivateTwoFactorPage'
import { TeamPage } from '@/pages/team/TeamPage'
import { DashboardPage } from '@/pages/DashboardPage'
import { PlaceholderPage } from '@/pages/PlaceholderPage'
import { ServicesListPage } from '@/pages/services/ServicesListPage'
import { ServiceEditorPage } from '@/pages/services/ServiceEditorPage'
import { ServiceCategoriesPage } from '@/pages/services/ServiceCategoriesPage'
import { ServiceCategoryEditorPage } from '@/pages/services/ServiceCategoryEditorPage'
import { ServicesTrashPage } from '@/pages/services/ServicesTrashPage'
import { PagesTrashPage } from '@/pages/pages/PagesTrashPage'
import { SettingsPage } from '@/pages/settings/SettingsPage'
import { ProfilePage } from '@/pages/settings/ProfilePage'
import { PagesLayout } from '@/pages/pages/PagesLayout'
import { PagesEmptyState } from '@/pages/pages/PagesEmptyState'
import { PageEditorPage } from '@/pages/pages/PageEditorPage'
import { PublicServicesListPage } from '@/pages/public/PublicServicesListPage'
import { PublicServiceDetailPage } from '@/pages/public/PublicServiceDetailPage'
import { SPA_BASE } from '@/lib/spaUrl'

// The router wants the base without trailing slash so a bare "/app" URL
// matches too.
const ROUTER_BASENAME = SPA_BASE || '/'

export function AppRouter() {
  return (
    <BrowserRouter basename={ROUTER_BASENAME}>
      <Routes>
        <Route element={<AuthLayout />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/signup" element={<SignupPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
        </Route>
        {/* Email confirmation landing — public so the link in the
            verification email works for both logged-in and logged-out users. */}
        <Route path="/confirm-email/:key" element={<ConfirmEmailPage />} />
        {/* Staff first-2FA activation link (token in the URL fragment). */}
        <Route path="/2fa/activate" element={<ActivateTwoFactorPage />} />
        {/* Public accept-invite landing — token in query string. The page
            handles both new-user signup (collects password) and existing-user
            link-up (just clicks Accept), then logs the user in directly. */}
        <Route path="/accept-invite" element={<AcceptInvitePage />} />

        <Route element={<AuthGuard />}>
          <Route element={<DashboardLayout />}>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/products" element={<PlaceholderPage />} />
            <Route path="/products/categories" element={<PlaceholderPage />} />
            <Route path="/pages/trash" element={<PagesTrashPage />} />
            <Route path="/pages" element={<PagesLayout />}>
              <Route index element={<PagesEmptyState />} />
              <Route path="new" element={<Navigate to="/pages?new=1" replace />} />
              <Route path=":id" element={<PageEditorPage />} />
            </Route>
            <Route path="/blog" element={<PlaceholderPage />} />
            <Route path="/blog/categories" element={<PlaceholderPage />} />
            <Route path="/services" element={<ServicesListPage />} />
            <Route path="/services/new" element={<Navigate to="/services?new=1" replace />} />
            <Route path="/services/trash" element={<ServicesTrashPage />} />
            <Route path="/services/categories" element={<ServiceCategoriesPage />} />
            <Route path="/services/categories/:id" element={<ServiceCategoryEditorPage />} />
            <Route path="/services/:id" element={<ServiceEditorPage />} />
            <Route path="/bookings" element={<PlaceholderPage />} />
            <Route path="/bookings/appointments" element={<PlaceholderPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/team" element={<TeamPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Route>
        {/* Public routes with locale */}
        <Route path="/p/:tenantSlug/:workspaceSlug/:locale/services" element={<PublicServicesListPage />} />
        <Route path="/p/:tenantSlug/:workspaceSlug/:locale/services/:slug" element={<PublicServiceDetailPage />} />
        {/* Public routes without locale (default) */}
        <Route path="/p/:tenantSlug/:workspaceSlug/services" element={<PublicServicesListPage />} />
        <Route path="/p/:tenantSlug/:workspaceSlug/services/:slug" element={<PublicServiceDetailPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  )
}
