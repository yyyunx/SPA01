import { GripVertical } from 'lucide-react'
import { useCallback, useEffect, useRef } from 'react'
import type { PointerEvent } from 'react'

interface Drag {
  id: number
  startX: number
  startY: number
  x: number
  y: number
  active: boolean
  target: string | null
  list: Element | null
}

function preventNativeDrag(event: Event) {
  event.preventDefault()
}

export function ItineraryOrderHandle({
  name,
  disabled,
  drop,
  nudge,
  highlight,
}: {
  name: string
  disabled: boolean
  drop: (id: string) => void
  nudge: (direction: -1 | 1) => void
  highlight: (id: string | null) => void
}) {
  const drag = useRef<Drag | null>(null)
  const frame = useRef<number | null>(null)
  const hold = useRef<number | null>(null)
  const button = useRef<HTMLButtonElement | null>(null)

  const reset = useCallback(() => {
    const current = drag.current
    drag.current = null
    if (frame.current !== null) cancelAnimationFrame(frame.current)
    if (hold.current !== null) window.clearTimeout(hold.current)
    frame.current = null
    hold.current = null
    current?.list?.removeEventListener('dragstart', preventNativeDrag, true)
    if (current && button.current?.hasPointerCapture(current.id))
      button.current.releasePointerCapture(current.id)
    highlight(null)
  }, [highlight])
  useEffect(() => {
    function cancelOnEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || !drag.current) return
      event.preventDefault()
      reset()
    }
    window.addEventListener('blur', reset)
    window.addEventListener('keydown', cancelOnEscape)
    return () => {
      window.removeEventListener('blur', reset)
      window.removeEventListener('keydown', cancelOnEscape)
      reset()
    }
  }, [reset])
  function locate() {
    const current = drag.current
    if (!current?.active) return
    const row = document.elementFromPoint(current.x, current.y)?.closest('[data-order-item]')
    const id =
      row?.closest('[data-itinerary-order-list]') === current.list
        ? (row?.getAttribute('data-order-item') ?? null)
        : null
    if (id !== current.target) {
      current.target = id
      highlight(id)
    }
  }
  function scroll() {
    const current = drag.current
    if (!current?.active) return
    const edge = 56
    const amount = current.y < edge ? -12 : current.y > window.innerHeight - edge ? 12 : 0
    if (amount) window.scrollBy({ top: amount, behavior: 'instant' })
    locate()
    frame.current = requestAnimationFrame(scroll)
  }
  function start(event: PointerEvent<HTMLButtonElement>) {
    if (disabled || !event.isPrimary || event.button !== 0) return
    const list = event.currentTarget.closest('[data-itinerary-order-list]')
    // 捲動後游標可能經過連結。排序期間由指標手勢處理，避免原生拖曳取消排序。
    list?.addEventListener('dragstart', preventNativeDrag, true)
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      active: false,
      target: null,
      list,
    }
    if (event.pointerType === 'touch') {
      hold.current = window.setTimeout(() => {
        hold.current = null
        if (!drag.current) return
        drag.current.active = true
        frame.current = requestAnimationFrame(scroll)
        locate()
      }, 320)
    }
  }
  function move(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current
    if (!current || current.id !== event.pointerId) return
    current.x = event.clientX
    current.y = event.clientY
    if (
      !current.active &&
      Math.hypot(current.x - current.startX, current.y - current.startY) >= 6
    ) {
      if (hold.current !== null) {
        reset()
        return
      }
      current.active = true
      frame.current = requestAnimationFrame(scroll)
    }
    locate()
  }
  function finish(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current
    if (current?.id !== event.pointerId) return
    current.x = event.clientX
    current.y = event.clientY
    locate()
    const target = current.active ? current.target : null
    reset()
    if (target && !disabled) drop(target)
  }
  return (
    <button
      ref={button}
      type="button"
      className="text-button itinerary-order-handle"
      disabled={disabled}
      aria-label={'拖曳排序' + name}
      aria-describedby="itinerary-order-help"
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={finish}
      onPointerCancel={reset}
      onLostPointerCapture={reset}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault()
          nudge(event.key === 'ArrowUp' ? -1 : 1)
        }
      }}
    >
      <GripVertical size={20} aria-hidden="true" />
      <span>拖曳排序</span>
    </button>
  )
}
