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
  const button = useRef<HTMLButtonElement | null>(null)

  const reset = useCallback(() => {
    const current = drag.current
    drag.current = null
    if (frame.current !== null) cancelAnimationFrame(frame.current)
    frame.current = null
    if (current && button.current?.hasPointerCapture(current.id))
      button.current.releasePointerCapture(current.id)
    highlight(null)
  }, [highlight])
  useEffect(() => {
    window.addEventListener('blur', reset)
    return () => {
      window.removeEventListener('blur', reset)
      reset()
    }
  }, [reset])
  function locate() {
    const current = drag.current
    if (!current?.active) return
    const row = document.elementFromPoint(current.x, current.y)?.closest('[data-order-item]')
    const id =
      row?.closest('.itinerary-timeline') === current.list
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
    if (amount) window.scrollBy(0, amount)
    locate()
    frame.current = requestAnimationFrame(scroll)
  }
  function start(event: PointerEvent<HTMLButtonElement>) {
    if (disabled || !event.isPrimary || event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      active: false,
      target: null,
      list: event.currentTarget.closest('.itinerary-timeline'),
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
      current.active = true
      frame.current = requestAnimationFrame(scroll)
    }
    locate()
  }
  function finish(event: PointerEvent<HTMLButtonElement>) {
    if (drag.current?.id !== event.pointerId) return
    locate()
    const target = drag.current.active ? drag.current.target : null
    reset()
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId)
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
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          reset()
        }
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
