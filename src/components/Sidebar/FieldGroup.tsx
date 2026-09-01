import { memo, type ReactNode } from 'react'

export interface FieldGroupProps {
  /** Small letter-spaced subheading inside a section. */
  heading: string
  children: ReactNode
}

function FieldGroup({ heading, children }: FieldGroupProps) {
  return (
    <div className="field-group">
      <div className="field-group__heading">{heading}</div>
      {children}
    </div>
  )
}

export default memo(FieldGroup)
