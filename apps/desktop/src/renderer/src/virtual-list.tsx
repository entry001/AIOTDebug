import { useEffect, useRef, useState, type ReactNode } from 'react'

export function VirtualList(props: {
  count: number
  rowHeight: number
  className?: string
  renderRow: (index: number) => ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const [scrollTop, setScrollTop] = useState(0)
  const [height, setHeight] = useState(240)

  useEffect(() => {
    const element = ref.current
    if (!element) return
    const observer = new ResizeObserver(() => setHeight(element.clientHeight))
    observer.observe(element)
    setHeight(element.clientHeight)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const element = ref.current
    if (!element || !stick.current) return
    element.scrollTop = element.scrollHeight
  }, [props.count])

  const overscan = 8
  const start = Math.max(0, Math.floor(scrollTop / props.rowHeight) - overscan)
  const end = Math.min(props.count, Math.ceil((scrollTop + height) / props.rowHeight) + overscan)
  const rows: ReactNode[] = []
  for (let index = start; index < end; index += 1) rows.push(props.renderRow(index))

  return (
    <div
      ref={ref}
      className={props.className}
      onScroll={(event) => {
        const element = event.currentTarget
        const distance = element.scrollHeight - element.scrollTop - element.clientHeight
        stick.current = distance < props.rowHeight * 2
        setScrollTop(element.scrollTop)
      }}
    >
      <div style={{ height: Math.max(props.count, 1) * props.rowHeight, position: 'relative' }}>
        <div style={{ position: 'absolute', top: start * props.rowHeight, left: 0, right: 0 }}>{rows}</div>
      </div>
    </div>
  )
}
