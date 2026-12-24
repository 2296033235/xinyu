import type { ReactNode } from 'react'
import { ArrowLeft, ClipboardList } from 'lucide-react'

export function time(ms: number) {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(ms)
}
export function inputTime(ms: number) {
  return new Date(ms + 8 * 3600000).toISOString().slice(0, 16)
}
export function instant(s: string) {
  return Date.parse(s + ':00+08:00')
}
export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="sv-empty">
      <ClipboardList size={25} strokeWidth={1.45} />
      <div>{children}</div>
    </div>
  )
}
export function Back({ back, label }: { back: () => void; label: string }) {
  return (
    <button type="button" className="sv-link" onClick={back}>
      <ArrowLeft size={17} />
      {label}
    </button>
  )
}
