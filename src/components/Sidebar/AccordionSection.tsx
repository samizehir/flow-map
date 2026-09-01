import { memo, type ReactNode } from 'react'

export interface AccordionSectionProps {
  id: string
  name: string
  /** Short right-aligned hint, e.g. "3 entities". */
  hint?: string
  isOpen: boolean
  onToggle: (id: string) => void
  children: ReactNode
}

function Chevron() {
  return (
    <svg
      className="accordion__chevron"
      width="12"
      height="12"
      viewBox="0 0 12 12"
      aria-hidden="true"
    >
      <path
        d="M4.5 2.5L8 6l-3.5 3.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/**
 * Collapsible section shell.
 *
 * The body animates via grid-template-rows 0fr -> 1fr, which reaches the
 * content's natural height without measuring it, so sections with very
 * different content lengths all animate correctly. The body stays mounted so
 * the transition has something to animate.
 */
function AccordionSection({
  id,
  name,
  hint,
  isOpen,
  onToggle,
  children,
}: AccordionSectionProps) {
  const panelId = `section-panel-${id}`

  return (
    <section className={`accordion${isOpen ? ' is-open' : ''}`}>
      <button
        type="button"
        className="accordion__header"
        aria-expanded={isOpen}
        aria-controls={panelId}
        onClick={() => onToggle(id)}
      >
        <Chevron />
        <span className="accordion__name">{name}</span>
        {hint && <span className="accordion__hint">{hint}</span>}
      </button>

      <div className="accordion__body" id={panelId} role="region" aria-hidden={!isOpen}>
        <div className="accordion__body-inner">
          <div className="accordion__content">{children}</div>
        </div>
      </div>
    </section>
  )
}

export default memo(AccordionSection)
