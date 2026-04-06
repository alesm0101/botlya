import { Bot } from 'lucide-react'

interface AuthLayoutProps {
  children: React.ReactNode
  tagline: string
  subtitle: string
}

export function AuthLayout({ children, tagline, subtitle }: AuthLayoutProps) {
  return (
    <div className="flex min-h-screen">
      {/* Left panel - Form */}
      <div className="flex w-full max-w-[560px] flex-col justify-center px-12 py-8">
        <div className="mb-8 flex items-center gap-2">
          <Bot className="h-8 w-8 text-primary" />
          <span className="text-xl font-bold text-primary">Botlya</span>
        </div>
        {children}
      </div>

      {/* Right panel - Decorative */}
      <div className="hidden flex-1 items-center justify-center bg-muted lg:flex">
        <div className="relative flex flex-col items-center gap-4 px-12 text-center">
          <div className="absolute -left-16 -top-16 h-32 w-32 rounded-full bg-primary/10" />
          <div className="absolute -right-8 bottom-0 h-24 w-24 rounded-full bg-primary/5" />
          <div className="absolute left-8 bottom-8 h-16 w-16 rounded-full bg-primary/15" />
          <h2 className="relative z-10 text-2xl font-semibold text-foreground">
            {tagline}
          </h2>
          <p className="relative z-10 text-sm text-muted-foreground">
            {subtitle}
          </p>
        </div>
      </div>
    </div>
  )
}
