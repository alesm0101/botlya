import { useTranslation } from 'react-i18next'
import { Plus } from 'lucide-react'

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

export function WorkspaceRail() {
  const { t } = useTranslation()

  return (
    <div className="flex w-14 flex-col items-center justify-between rounded-2xl bg-slate-800 py-4">
      <div className="flex flex-col items-center gap-3">
        {mockWorkspaces.map((ws) => (
          <button
            key={ws.id}
            title={ws.name}
            className={`flex h-10 w-10 items-center justify-center rounded-xl text-sm font-bold text-white ${ws.color} ${
              ws.active ? 'ring-2 ring-white/40' : 'opacity-70 hover:opacity-100'
            } transition-opacity`}
          >
            {ws.initial}
          </button>
        ))}
        <button
          title={t('nav.addWorkspace')}
          className="flex h-10 w-10 items-center justify-center rounded-xl border-2 border-dashed border-white/30 transition-colors hover:border-white/50"
        >
          <Plus className="h-[18px] w-[18px] text-white/50" />
        </button>
      </div>
      <div className="flex flex-col items-center">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500">
          <span className="text-sm font-bold text-white">B</span>
        </div>
      </div>
    </div>
  )
}
