import { memo } from 'react'
import type { FlowProperties } from '../../types'
import { flowTypeLabel, resourceTypeLabel, routeLabel } from '../../lib/format'
import { badgeTintForFlowType, colorForFlowType } from '../../lib/flowStyle'

export interface SidebarHeaderProps {
  properties: FlowProperties
  onClose: () => void
}

function SidebarHeader({ properties, onClose }: SidebarHeaderProps) {
  const flowType = flowTypeLabel(properties) || 'Unspecified flow'
  const title = resourceTypeLabel(properties) || 'Untitled flow'

  return (
    <header className="sidebar-header">
      <button
        type="button"
        className="icon-button sidebar-header__close"
        onClick={onClose}
        aria-label="Close details panel"
        title="Close"
      >
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
          <path
            d="M3 3l8 8M11 3l-8 8"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      </button>

      <span
        className="flow-badge"
        style={{
          background: badgeTintForFlowType(flowType),
          color: colorForFlowType(flowType),
        }}
      >
        {flowType}
      </span>

      <h2 className="sidebar-header__title">{title}</h2>
      <div className="sidebar-header__route">{routeLabel(properties)}</div>
    </header>
  )
}

export default memo(SidebarHeader)
