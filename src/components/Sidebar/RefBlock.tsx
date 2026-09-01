import { memo, type ReactNode } from 'react'
import type { FieldValue } from '../../types'
import { asText } from '../../lib/format'

const URL_PATTERN = /(https?:\/\/[^\s<>"')\]]+)/g

/**
 * Turns bare URLs in reference text into links. Trailing sentence punctuation is
 * left outside the link so "...fact-sheet.pdf." does not 404.
 */
function linkify(text: string): ReactNode[] {
  const parts: ReactNode[] = []
  const pattern = new RegExp(URL_PATTERN)
  let lastIndex = 0
  let key = 0
  let match: RegExpExecArray | null

  while ((match = pattern.exec(text)) !== null) {
    const raw = match[1]
    const url = raw.replace(/[.,;:]+$/, '')
    const end = match.index + url.length

    if (match.index > lastIndex) parts.push(text.slice(lastIndex, match.index))
    parts.push(
      <a key={key++} href={url} target="_blank" rel="noopener noreferrer">
        {url}
      </a>,
    )

    lastIndex = end
    pattern.lastIndex = end
  }

  if (lastIndex < text.length) parts.push(text.slice(lastIndex))
  return parts
}

export interface RefBlockProps {
  /** Optional row label, e.g. "Quantitative" or "Financial". */
  label?: string
  value: FieldValue
  emptyText?: string
}

/** A references-and-calculations block: smaller muted text, URLs break anywhere. */
function RefBlock({ label, value, emptyText = 'None recorded' }: RefBlockProps) {
  const text = asText(value)

  return (
    <div className="ref-block">
      {label && <div className="ref-block__label">{label}</div>}
      {text ? (
        <div className="ref-block__body">{linkify(text)}</div>
      ) : (
        <div className="empty-note">{emptyText}</div>
      )}
    </div>
  )
}

export default memo(RefBlock)
