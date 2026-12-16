import { CalendarDays, Heart, Wallet } from 'lucide-react'

const tabs = {
  itinerary: { label: '每日行程', Icon: CalendarDays },
  places: { label: '景點收藏', Icon: Heart },
  finance: { label: '旅費分帳', Icon: Wallet },
}

type WorkspaceView = keyof typeof tabs

export function WorkspaceTabs<View extends WorkspaceView>({
  label,
  views,
  selected,
  onSelect,
}: {
  label: string
  views: readonly View[]
  selected: View
  onSelect: (view: View) => void
}) {
  return (
    <nav className="workspace-tabs" aria-label={label}>
      {views.map((view) => {
        const { label, Icon } = tabs[view]
        return (
          <button
            key={view}
            className="button"
            type="button"
            aria-pressed={view === selected}
            onClick={() => onSelect(view)}
          >
            <Icon size={19} aria-hidden="true" />
            {label}
          </button>
        )
      })}
    </nav>
  )
}
