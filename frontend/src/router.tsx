import { BrowserRouter, Route, Routes } from 'react-router'
import { AuthGuard } from '@/components/auth/AuthGuard'
import { AuthLayout } from '@/components/auth/AuthLayout'
import { DashboardLayout } from '@/components/layout/DashboardLayout'
import { LoginPage } from '@/pages/LoginPage'
import { ForgotPasswordPage } from '@/pages/ForgotPasswordPage'
import { ResetPasswordPage } from '@/pages/ResetPasswordPage'
import { DashboardPage } from '@/pages/DashboardPage'
import { PlaceholderPage } from '@/pages/PlaceholderPage'
import { PagesLayout } from '@/pages/pages/PagesLayout'
import { PagesEmptyState } from '@/pages/pages/PagesEmptyState'
import { PageEditorPage } from '@/pages/pages/PageEditorPage'
import { TemplatesPage } from '@/pages/settings/TemplatesPage'
import { TemplateEditorPage } from '@/pages/settings/TemplateEditorPage'

export function AppRouter() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<AuthLayout />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
        </Route>
        <Route element={<AuthGuard />}>
          <Route element={<DashboardLayout />}>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/products" element={<PlaceholderPage />} />
            <Route path="/products/categories" element={<PlaceholderPage />} />
            <Route path="/pages" element={<PagesLayout />}>
              <Route index element={<PagesEmptyState />} />
              <Route path="new" element={<PageEditorPage />} />
              <Route path=":id" element={<PageEditorPage />} />
            </Route>
            <Route path="/blog" element={<PlaceholderPage />} />
            <Route path="/blog/categories" element={<PlaceholderPage />} />
            <Route path="/bookings" element={<PlaceholderPage />} />
            <Route path="/bookings/services" element={<PlaceholderPage />} />
            <Route path="/bookings/appointments" element={<PlaceholderPage />} />
            <Route path="/settings" element={<PlaceholderPage />} />
            <Route path="/settings/templates" element={<TemplatesPage />} />
            <Route path="/settings/templates/:id" element={<TemplateEditorPage />} />
          </Route>
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
