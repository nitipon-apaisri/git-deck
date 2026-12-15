import { useEffect, useState } from 'react'

/** Which edges of a sideways-scrolling element have more content hidden past them. */
export function useScrollFade(el: HTMLElement | null): { start: boolean; end: boolean } {
  const [fade, setFade] = useState({ start: false, end: false })
  useEffect(() => {
    if (!el) return
    const update = (): void => {
      const start = el.scrollLeft > 1
      const end = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
      setFade((f) => (f.start === start && f.end === end ? f : { start, end }))
    }
    update()
    el.addEventListener('scroll', update, { passive: true })
    const observer = new ResizeObserver(update)
    observer.observe(el)
    for (const child of el.children) observer.observe(child)
    return () => {
      el.removeEventListener('scroll', update)
      observer.disconnect()
    }
  }, [el])
  return fade
}
