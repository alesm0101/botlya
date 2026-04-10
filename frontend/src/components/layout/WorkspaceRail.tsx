import { useTranslation } from 'react-i18next'
import { Plus } from 'lucide-react'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

interface Workspace {
  id: string
  initial: string
  name: string
  color: string
  active: boolean
}

const mockWorkspaces: Workspace[] = [
  { id: '1', initial: 'M', name: 'My Store', color: 'bg-indigo-500', active: true },
  { id: '2', initial: 'T', name: 'Tech Blog', color: 'bg-green-500', active: false },
  { id: '3', initial: 'D', name: 'Demo', color: 'bg-slate-400', active: false },
]

function RailButton({
  label,
  active,
  className,
  children,
}: {
  label: string
  active?: boolean
  className?: string
  children: React.ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            className={cn(
              'flex h-10 w-10 items-center justify-center rounded-xl transition-all',
              className,
              active && 'ring-2 ring-white/40',
            )}
          >
            {children}
          </button>
        }
      />
      <TooltipContent side="right" sideOffset={12}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}

export function WorkspaceRail() {
  const { t } = useTranslation()

  return (
    <div className="flex w-14 flex-col items-center justify-between rounded-2xl bg-slate-800 py-4">
      <div className="flex flex-col items-center gap-3">
        {mockWorkspaces.map((ws) => (
          <RailButton
            key={ws.id}
            label={ws.name}
            active={ws.active}
            className={cn(
              'text-sm font-bold text-white',
              ws.color,
              !ws.active && 'opacity-70 hover:opacity-100',
            )}
          >
            {ws.initial}
          </RailButton>
        ))}
        <RailButton
          label={t('nav.addWorkspace')}
          className="border-2 border-dashed border-white/30 hover:border-white/50"
        >
          <Plus className="h-[18px] w-[18px] text-white/50" />
        </RailButton>
      </div>
      <div className="flex flex-col items-center">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500">
          <span className="text-sm font-bold text-white">B</span>
        </div>
      </div>
    </div>
  )
}
