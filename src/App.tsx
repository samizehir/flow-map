import { useCallback, useEffect, useMemo, useState } from 'react'

import FilterPanel from './components/FilterPanel'
import FlowMap from './components/FlowMap'
import Header from './components/Header'
import Legend from './components/Legend'
import Sidebar from './components/Sidebar/Sidebar'
import ThicknessToggle from './components/ThicknessToggle'

import {
  allSelected,
  applyFilters,
  extractFilterOptions,
  flowTypeOf,
  noneSelected,
  offCount as countOff,
} from './lib/filters'
import { EMPTY_PRICE_BOOK, type PriceBook } from './lib/valuation'
import { fetchApprovedFlows, isBackendConfigured, supabase } from './lib/supabase'
import type {
  Breakpoint,
  FilterCategory,
  FilterState,
  FlowCollection,
  FlowFeature,
  ThicknessMetric,
} from './types'

const EMPTY_FILTERS: FilterState = { flowTypes: {}, resourceTypes: {}, entities: {} }

function readBreakpoint(): Breakpoint {
  if (typeof window === 'undefined') return 'desktop'
  if (window.innerWidth < 768) return 'mobile'
  if (window.innerWidth < 1024) return 'tablet'
  return 'desktop'
}

/** Tracks the layout tier the panels respond to. */
function useBreakpoint(): Breakpoint {
  const [breakpoint, setBreakpoint] = useState<Breakpoint>(readBreakpoint)

  useEffect(() => {
    const onResize = () => setBreakpoint(readBreakpoint())
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  return breakpoint
}

export default function App() {
  const [features, setFeatures] = useState<FlowFeature[]>([])
  const [priceBook, setPriceBook] = useState<PriceBook>(EMPTY_PRICE_BOOK)
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [metric, setMetric] = useState<ThicknessMetric>('quantity')
  const [filterOpen, setFilterOpen] = useState(false)

  const breakpoint = useBreakpoint()
  const isMobile = breakpoint === 'mobile'
  const isDesktop = breakpoint === 'desktop'

  // --- data -------------------------------------------------------------
  // Loaded asynchronously so the page paints immediately as the file grows.
  useEffect(() => {
    let cancelled = false

    const load = async (path: string) => {
      const response = await fetch(`${import.meta.env.BASE_URL}${path}`)
      if (!response.ok) throw new Error(`${path}: ${response.status} ${response.statusText}`)
      return response.json()
    }

    // Approved rows from the backend when one is configured, otherwise the
    // static file. The fallback also covers a backend that is configured but
    // unreachable, so the map never goes blank because of a network problem.
    const loadFlows = async (): Promise<FlowFeature[]> => {
      if (isBackendConfigured) {
        try {
          return await fetchApprovedFlows()
        } catch {
          // fall through to the static file
        }
      }
      const collection = (await load('flows.geojson')) as FlowCollection
      return collection?.features ?? []
    }

    // Flows are required; prices are not. A missing or broken price book costs
    // the automatic valuation panel, not the map.
    Promise.all([
      loadFlows(),
      (load('prices.json') as Promise<PriceBook>).catch(() => EMPTY_PRICE_BOOK),
    ])
      .then(([loaded, prices]) => {
        if (cancelled) return
        setFeatures(loaded)
        setPriceBook(prices ?? EMPTY_PRICE_BOOK)
        // Filter options are derived once per load, never per filter change.
        setFilters(allSelected(extractFilterOptions(loaded)))
        setLoading(false)
      })
      .catch((cause: unknown) => {
        if (cancelled) return
        setError(cause instanceof Error ? cause.message : String(cause))
        setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [])

  // An approval elsewhere shows up here without a reload. Realtime honours the
  // same policies, so only approved rows ever arrive.
  useEffect(() => {
    const client = supabase
    if (!client) return
    const channel = client
      .channel('flows-approved')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'flows' },
        () => {
          fetchApprovedFlows()
            .then((loaded) => {
              setFeatures(loaded)
              setFilters(allSelected(extractFilterOptions(loaded)))
            })
            .catch(() => {
              // A dropped refresh just leaves the current map in place.
            })
        },
      )
      .subscribe()

    return () => {
      void client.removeChannel(channel)
    }
  }, [])

  // --- derived ----------------------------------------------------------
  const options = useMemo(() => extractFilterOptions(features), [features])

  const visibleFeatures = useMemo(
    () => applyFilters(features, filters),
    [features, filters],
  )

  const visibleFlowTypes = useMemo(() => {
    const seen = new Set<string>()
    for (const feature of visibleFeatures) seen.add(flowTypeOf(feature.properties))
    return Array.from(seen).sort((a, b) => a.localeCompare(b))
  }, [visibleFeatures])

  const selectedFeature = useMemo(
    () => visibleFeatures.find((feature) => feature.id === selectedId) ?? null,
    [visibleFeatures, selectedId],
  )

  const offCount = useMemo(() => countOff(filters), [filters])

  // The sidebar cannot outlive its flow being filtered off the map.
  useEffect(() => {
    if (selectedId && !selectedFeature) setSelectedId(null)
  }, [selectedId, selectedFeature])

  // Below desktop the two panels compete for the same space, so only one opens.
  useEffect(() => {
    if (!isDesktop && filterOpen && selectedId) setFilterOpen(false)
  }, [isDesktop, filterOpen, selectedId])

  // --- handlers ---------------------------------------------------------
  const handleSelect = useCallback(
    (id: string | null) => {
      setSelectedId(id)
      if (id !== null && !isDesktop) setFilterOpen(false)
    },
    [isDesktop],
  )

  const handleCloseSidebar = useCallback(() => setSelectedId(null), [])

  const handleFilterOpenChange = useCallback(
    (open: boolean) => {
      setFilterOpen(open)
      if (open && !isDesktop) setSelectedId(null)
    },
    [isDesktop],
  )

  const handleToggleFilter = useCallback((category: FilterCategory, value: string) => {
    setFilters((previous) => ({
      ...previous,
      [category]: { ...previous[category], [value]: !previous[category][value] },
    }))
  }, [])

  const handleSelectAll = useCallback(
    () => setFilters(allSelected(options)),
    [options],
  )

  const handleClearAll = useCallback(() => setFilters(noneSelected(options)), [options])

  // --- render -----------------------------------------------------------
  const sheetOpen = isMobile && (selectedId !== null || filterOpen)
  const hasData = features.length > 0
  const nothingMatches = !loading && !error && hasData && visibleFeatures.length === 0

  return (
    <div className="app">
      <Header />

      <div className="map-shell">
        <FlowMap
          visibleFeatures={visibleFeatures}
          allFeatures={features}
          ready={!loading && !error}
          metric={metric}
          selectedId={selectedId}
          onSelect={handleSelect}
          isMobile={isMobile}
        />

        {loading && (
          <div className="map-message" role="status">
            <div className="spinner" />
            <div className="map-message__body">Loading flows…</div>
          </div>
        )}

        {error && (
          <div className="map-message" role="alert">
            <div className="map-message__title">Could not load flow data</div>
            <div className="map-message__body">
              flows.geojson could not be read. Check that it exists in the public
              folder and is valid JSON.
            </div>
            <div className="map-message__error">{error}</div>
          </div>
        )}

        {!loading && !error && !hasData && (
          <div className="map-message">
            <div className="map-message__title">No flows to display</div>
            <div className="map-message__body">Add flow data to get started.</div>
          </div>
        )}

        {nothingMatches && (
          <div className="map-message map-message--subtle">
            <div className="map-message__title">No flows match the current filters.</div>
            <button
              type="button"
              className="map-message__action"
              onClick={handleSelectAll}
            >
              Reset filters
            </button>
          </div>
        )}

        <FilterPanel
          options={options}
          filters={filters}
          isOpen={filterOpen}
          offCount={offCount}
          onOpenChange={handleFilterOpenChange}
          onToggle={handleToggleFilter}
          onSelectAll={handleSelectAll}
          onClearAll={handleClearAll}
        />

        <ThicknessToggle metric={metric} onChange={setMetric} lifted={sheetOpen} />

        <Legend
          flowTypes={visibleFlowTypes}
          metric={metric}
          shifted={!isMobile && selectedFeature !== null}
          lifted={sheetOpen}
        />

        <Sidebar
          feature={selectedFeature}
          priceBook={priceBook}
          onClose={handleCloseSidebar}
        />
      </div>
    </div>
  )
}
