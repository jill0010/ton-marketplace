import { memo } from "react"

export const GramTokenMark = memo(function GramTokenMark({ className = "h-4 w-4", cutout = false }: { className?: string; cutout?: boolean }) {
  // The two original gram-logo.svg contours form one shape with a transparent star.
  if (cutout) return <svg viewBox="0 0 256 256" aria-hidden="true" className={`inline-block shrink-0 ${className}`}>
    <path fill="#fff" fillRule="evenodd" d="M67 31 C77 29 91 30 106 30 H174 C188 30 198 35 205 47 L243 101 C250 112 248 124 239 134 L143 229 C135 237 124 237 116 229 L17 132 C8 123 7 112 14 101 L49 48 C54 39 59 34 67 31Z M158 58 L174 101 L207 113 L174 128 L159 155 L143 128 L110 113 L144 98Z"/>
  </svg>
  return <img src="/gram-logo.svg" alt="" aria-hidden="true" className={`inline-block shrink-0 object-contain ${className}`} />
})
