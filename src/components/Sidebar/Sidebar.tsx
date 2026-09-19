import { memo, useCallback, useEffect, useRef, useState } from 'react'

import type { FieldValue, FlowFeature, FlowProperties } from '../../types'
import {
  asText,
  formatCurrency,
  formatDate,
  formatPercent,
  formatWithUnit,
  isEmpty,
  periodUnit,
  quantitativeUnit,
  resolveOther,
} from '../../lib/format'

import type { PriceBook } from '../../lib/valuation'

import AccordionSection from './AccordionSection'
import AutoValuation from './AutoValuation'
import FieldGroup from './FieldGroup'
import FieldRow from './FieldRow'
import RefBlock from './RefBlock'
import SidebarHeader from './SidebarHeader'
import TimelineView, { buildTimeline } from './TimelineView'

/** Free-text block: prose when populated, italic "None recorded" when not. */
function TextBlock({ value }: { value: FieldValue }) {
  const text = asText(value)
  return text ? (
    <div className="prose">{text}</div>
  ) : (
    <div className="empty-note">None recorded</div>
  )
}

interface SectionProps {
  properties: FlowProperties
  isOpen: boolean
  onToggle: (id: string) => void
}

interface FlowSectionProps extends SectionProps {
  priceBook: PriceBook
}

/* -------------------------------------------------------------------------
   Each section is memoised separately so expanding or collapsing one does not
   re-render the other six.
   ------------------------------------------------------------------------- */

const SectionFlow = memo(function SectionFlow({
  properties,
  priceBook,
  isOpen,
  onToggle,
}: FlowSectionProps) {
  const period = properties.quantitative_period
  const periodText = isEmpty(period)
    ? ''
    : `${asText(period)}${periodUnit(properties) ? ` ${periodUnit(properties)}` : ''}`

  return (
    <AccordionSection id="s1" name="What is this flow?" isOpen={isOpen} onToggle={onToggle}>
      <FieldRow
        label="Quantitative value"
        value={formatWithUnit(properties.quantitative_value, quantitativeUnit(properties))}
        prominent
      />
      <FieldRow
        label="Financial value"
        value={
          isEmpty(properties.financial_value)
            ? ''
            : formatCurrency(
                properties.financial_value,
                resolveOther(
                  properties.financial_currency,
                  properties.financial_currency_other,
                ),
              )
        }
        prominent
      />
      <FieldRow label="Period" value={periodText} />

      <AutoValuation properties={properties} priceBook={priceBook} />

      <FieldGroup heading="Details">
        <TextBlock value={properties.qualitative_details} />
      </FieldGroup>

      <FieldGroup heading="References & calculations">
        <RefBlock label="Quantitative" value={properties.quantitative_refs} />
        <RefBlock label="Financial" value={properties.financial_refs} />
      </FieldGroup>
    </AccordionSection>
  )
})

const SectionOwnership = memo(function SectionOwnership({
  properties,
  isOpen,
  onToggle,
}: SectionProps) {
  // The first ownership entity has no dedicated column, so the origin names it.
  const rows = [
    {
      present: !isEmpty(properties.ownership_pct_1),
      label: asText(properties.origin) || 'Entity 1',
      value: formatPercent(properties.ownership_pct_1),
    },
    {
      present: !isEmpty(properties.ownership_entity_2),
      label: asText(properties.ownership_entity_2),
      value: formatPercent(properties.ownership_pct_2),
    },
    {
      present: !isEmpty(properties.ownership_entity_3),
      label: asText(properties.ownership_entity_3),
      value: formatPercent(properties.ownership_pct_3),
    },
  ].filter((row) => row.present)

  return (
    <AccordionSection
      id="s2"
      name="Who controls it?"
      hint={rows.length > 0 ? `${rows.length} ${rows.length === 1 ? 'entity' : 'entities'}` : undefined}
      isOpen={isOpen}
      onToggle={onToggle}
    >
      {rows.length === 0 ? (
        <div className="empty-note">No ownership entities recorded</div>
      ) : (
        rows.map((row, index) => (
          <FieldRow key={index} label={row.label} value={row.value} />
        ))
      )}
    </AccordionSection>
  )
})

const SectionDestination = memo(function SectionDestination({
  properties,
  isOpen,
  onToggle,
}: SectionProps) {
  const breakdown = [
    { name: properties.resource_dest_1, pct: properties.resource_dest_pct_1 },
    { name: properties.resource_dest_2, pct: properties.resource_dest_pct_2 },
    { name: properties.resource_dest_3, pct: properties.resource_dest_pct_3 },
  ].filter((row) => !isEmpty(row.name))

  return (
    <AccordionSection
      id="s3"
      name="Where does the resource go?"
      isOpen={isOpen}
      onToggle={onToggle}
    >
      <FieldRow label="Origin" value={asText(properties.origin)} />
      <FieldRow label="Destination" value={asText(properties.destination)} />

      <FieldGroup heading="Resource breakdown">
        {breakdown.length === 0 ? (
          <div className="empty-note">No sub-destinations recorded</div>
        ) : (
          breakdown.map((row, index) => (
            <FieldRow key={index} label={asText(row.name)} value={formatPercent(row.pct)} />
          ))
        )}
      </FieldGroup>

      <FieldGroup heading="References & calculations">
        <RefBlock label="Origin" value={properties.origin_refs} />
        <RefBlock label="Destination" value={properties.destination_refs} />
      </FieldGroup>
    </AccordionSection>
  )
})

const SectionMobility = memo(function SectionMobility({
  properties,
  isOpen,
  onToggle,
}: SectionProps) {
  return (
    <AccordionSection
      id="s4"
      name="How does it move?"
      isOpen={isOpen}
      onToggle={onToggle}
    >
      <FieldRow label="Method" value={asText(properties.mobility_method)} stacked />
      <FieldRow
        label="Enabling entities"
        value={asText(properties.mobility_entities)}
        stacked
      />
      <FieldRow
        label="Financial value"
        value={
          isEmpty(properties.mobility_financial_value)
            ? ''
            : formatCurrency(
                properties.mobility_financial_value,
                resolveOther(
                  properties.mobility_currency,
                  properties.mobility_currency_other,
                ),
              )
        }
      />

      <FieldGroup heading="Contract period">
        <FieldRow
          label="Start"
          value={isEmpty(properties.mobility_contract_start)
            ? ''
            : formatDate(properties.mobility_contract_start)}
        />
        <FieldRow
          label="End"
          value={isEmpty(properties.mobility_contract_end)
            ? ''
            : formatDate(properties.mobility_contract_end)}
        />
      </FieldGroup>

      <FieldGroup heading="References & calculations">
        <RefBlock value={properties.mobility_refs} />
      </FieldGroup>
    </AccordionSection>
  )
})

const SectionCpe = memo(function SectionCpe({
  properties,
  isOpen,
  onToggle,
}: SectionProps) {
  return (
    <AccordionSection
      id="s5"
      name="Construction & engineering"
      isOpen={isOpen}
      onToggle={onToggle}
    >
      <FieldRow label="CPE entities" value={asText(properties.cpe_entities)} stacked />
      <FieldRow
        label="Financial value"
        value={
          isEmpty(properties.cpe_financial_value)
            ? ''
            : formatCurrency(
                properties.cpe_financial_value,
                resolveOther(properties.cpe_currency, properties.cpe_currency_other),
              )
        }
      />

      <FieldGroup heading="Contract period">
        <FieldRow
          label="Start"
          value={isEmpty(properties.cpe_contract_start)
            ? ''
            : formatDate(properties.cpe_contract_start)}
        />
        <FieldRow
          label="End"
          value={isEmpty(properties.cpe_contract_end)
            ? ''
            : formatDate(properties.cpe_contract_end)}
        />
      </FieldGroup>

      <FieldGroup heading="References & calculations">
        <RefBlock value={properties.cpe_refs} />
      </FieldGroup>
    </AccordionSection>
  )
})

const SectionTimeline = memo(function SectionTimeline({
  properties,
  isOpen,
  onToggle,
}: SectionProps) {
  const count = buildTimeline(properties).length
  return (
    <AccordionSection
      id="s6"
      name="Timeline"
      hint={count > 0 ? `${count} ${count === 1 ? 'event' : 'events'}` : undefined}
      isOpen={isOpen}
      onToggle={onToggle}
    >
      <TimelineView properties={properties} />
    </AccordionSection>
  )
})

const SectionTransparency = memo(function SectionTransparency({
  properties,
  isOpen,
  onToggle,
}: SectionProps) {
  return (
    <AccordionSection
      id="s7"
      name="Transparency & accountability"
      isOpen={isOpen}
      onToggle={onToggle}
    >
      <FieldGroup heading="Conflicts of interest">
        <TextBlock value={properties.conflicts_of_interest} />
      </FieldGroup>
      <FieldGroup heading="Controversies">
        <TextBlock value={properties.controversies} />
      </FieldGroup>
      <FieldGroup heading="References">
        <TextBlock value={properties.controversy_refs} />
      </FieldGroup>
      <FieldGroup heading="Extra information">
        <TextBlock value={properties.extra_info} />
      </FieldGroup>
    </AccordionSection>
  )
})

/* ------------------------------------------------------------------------- */

export interface SidebarProps {
  feature: FlowFeature | null
  priceBook: PriceBook
  onClose: () => void
}

const DEFAULT_OPEN = { s1: true } as Record<string, boolean>

export default function Sidebar({ feature, priceBook, onClose }: SidebarProps) {
  const isOpen = feature !== null

  // Hold on to the last selected flow so the panel keeps its content while it
  // animates out instead of going blank halfway through the transition.
  const [rendered, setRendered] = useState<FlowFeature | null>(feature)
  const [openSections, setOpenSections] = useState<Record<string, boolean>>(DEFAULT_OPEN)
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (feature) setRendered(feature)
  }, [feature])

  // Switching flows resets the accordion to its default shape and scrolls back
  // to the top, so every flow is read from the same starting point.
  const featureId = feature?.id ?? null
  useEffect(() => {
    if (!featureId) return
    setOpenSections(DEFAULT_OPEN)
    if (scrollRef.current) scrollRef.current.scrollTop = 0
  }, [featureId])

  useEffect(() => {
    if (!isOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen, onClose])

  const handleToggle = useCallback((id: string) => {
    setOpenSections((previous) => ({ ...previous, [id]: !previous[id] }))
  }, [])

  if (!rendered) return null

  const properties = rendered.properties
  const sectionProps = { properties, onToggle: handleToggle }

  return (
    <aside
      className={`sidebar${isOpen ? ' is-open' : ''}`}
      aria-hidden={!isOpen}
      aria-label="Flow details"
    >
      <SidebarHeader properties={properties} onClose={onClose} />

      <div className="sidebar__scroll" ref={scrollRef}>
        <SectionFlow {...sectionProps} priceBook={priceBook} isOpen={!!openSections.s1} />
        <SectionOwnership {...sectionProps} isOpen={!!openSections.s2} />
        <SectionDestination {...sectionProps} isOpen={!!openSections.s3} />
        <SectionMobility {...sectionProps} isOpen={!!openSections.s4} />
        <SectionCpe {...sectionProps} isOpen={!!openSections.s5} />
        <SectionTimeline {...sectionProps} isOpen={!!openSections.s6} />
        <SectionTransparency {...sectionProps} isOpen={!!openSections.s7} />
      </div>
    </aside>
  )
}
