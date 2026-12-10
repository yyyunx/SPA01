import { useEffect } from 'react'

let activeEditors = 0

export function hasUnsavedChanges() {
  return activeEditors > 0
}

function warnOnReload(event: BeforeUnloadEvent) {
  event.preventDefault()
  event.returnValue = true
}

function confirmNavigation(event: MouseEvent) {
  if (event.defaultPrevented || event.button !== 0 ||
    event.metaKey || event.ctrlKey || event.shiftKey || event.altKey ||
    !(event.target instanceof Element)) return
  const anchor = event.target.closest<HTMLAnchorElement>('a[href]')
  if (!anchor || (anchor.target && anchor.target !== '_self') || anchor.hasAttribute('download')) return
  const current = new URL(window.location.href)
  const next = new URL(anchor.href)
  if (next.origin !== current.origin ||
    (next.pathname === current.pathname && next.search === current.search)) return
  if (!window.confirm('修改尚未儲存。確定離開此頁？')) event.preventDefault()
}

export function useWarnUnsavedChanges(changed: boolean) {
  useEffect(() => {
    if (!changed) return
    activeEditors++
    if (activeEditors === 1) {
      window.addEventListener('beforeunload', warnOnReload)
      document.addEventListener('click', confirmNavigation, true)
    }
    return () => {
      activeEditors--
      if (activeEditors === 0) {
        window.removeEventListener('beforeunload', warnOnReload)
        document.removeEventListener('click', confirmNavigation, true)
      }
    }
  }, [changed])
}
