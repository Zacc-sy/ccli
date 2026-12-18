import { useEffect, useRef, useState, type JSX, type ReactNode } from 'react'

interface OverlayScrollProps {
  children: ReactNode
  className?: string
  contentClassName?: string
}

/**
 * Scroll container whose scrollbar lives in its own overlay layer, so the
 * scrollbar never takes layout space away from the content. macOS users who
 * set "Show scroll bars: Always" otherwise see the sidebar content shift left
 * whenever the list becomes scrollable.
 */
export function OverlayScroll({
  children,
  className = '',
  contentClassName = ''
}: OverlayScrollProps): JSX.Element {
  const contentRef = useRef<HTMLDivElement | null>(null)
  const trackRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<{
    startY: number
    startScroll: number
    trackHeight: number
    thumbHeight: number
  } | null>(null)
  const [visible, setVisible] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [thumb, setThumb] = useState({ top: 0, height: 0 })

  useEffect(() => {
    const content = contentRef.current
    const track = trackRef.current
    if (!content || !track) return

    const update = (): void => {
      const { scrollTop, scrollHeight, clientHeight } = content
      const overflow = scrollHeight > clientHeight + 1
      setVisible(overflow)
      if (!overflow) {
        setThumb({ top: 0, height: 0 })
        return
      }
      const trackHeight = track.clientHeight
      const height = Math.max(28, (clientHeight / scrollHeight) * trackHeight)
      const maxTop = Math.max(0, trackHeight - height)
      const top = ((scrollTop / Math.max(1, scrollHeight - clientHeight)) * maxTop)
      setThumb({ top, height })
    }

    update()
    const observer = new ResizeObserver(update)
    observer.observe(content)
    observer.observe(track)
    const mutations = new MutationObserver(update)
    mutations.observe(content, {
      childList: true,
      subtree: true,
      characterData: true
    })
    content.addEventListener('scroll', update, { passive: true })
    return () => {
      observer.disconnect()
      mutations.disconnect()
      content.removeEventListener('scroll', update)
    }
  }, [])

  const onThumbMouseDown = (event: React.MouseEvent<HTMLDivElement>): void => {
    event.preventDefault()
    const content = contentRef.current
    const track = trackRef.current
    if (!content || !track) return
    const thumbHeight = thumb.height || 28
    dragRef.current = {
      startY: event.clientY,
      startScroll: content.scrollTop,
      trackHeight: track.clientHeight,
      thumbHeight
    }
    setDragging(true)

    const onMove = (moveEvent: MouseEvent): void => {
      const state = dragRef.current
      if (!state || !content) return
      const maxTop = Math.max(1, state.trackHeight - state.thumbHeight)
      const delta = moveEvent.clientY - state.startY
      content.scrollTop =
        state.startScroll + (delta / maxTop) * (content.scrollHeight - content.clientHeight)
    }
    const onUp = (): void => {
      dragRef.current = null
      setDragging(false)
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  return (
    <div className={`overlay-scroll ${className}`}>
      <div ref={contentRef} className={`overlay-scroll-content ${contentClassName}`}>
        {children}
      </div>
      <div ref={trackRef} className={`overlay-scroll-track ${visible ? 'is-visible' : ''}`}>
        <div
          className={`overlay-scroll-thumb ${dragging ? 'is-dragging' : ''}`}
          style={{ top: `${thumb.top}px`, height: `${thumb.height}px` }}
          onMouseDown={onThumbMouseDown}
        />
      </div>
    </div>
  )
}
