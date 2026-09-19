import { useEffect, useRef } from 'react'
// Namespace import: works whether @types/leaflet exposes `export =` or ES-module
// style named exports, and gives access to L.Polyline / L.Marker as types too.
import * as L from 'leaflet'
import { MapContainer, TileLayer, useMap } from 'react-leaflet'

import type { FlowFeature, LineGeometry, ThicknessMetric } from '../types'
import { resourceTypeLabel, routeLabel } from '../lib/format'
import {
  BASE_OPACITY,
  HOVER_OPACITY,
  HOVER_WEIGHT_BOOST,
  NO_VALUE_OPACITY,
  SELECTED_HALO_BOOST,
  SELECTED_WEIGHT_BOOST,
  arrowSize,
  colorForFlow,
  hitWeight,
  thicknessFor,
} from '../lib/flowStyle'

const WORLD_CENTER: L.LatLngExpression = [20, 0]
const WORLD_ZOOM = 2

// --- geometry helpers -----------------------------------------------------

/** Normalise either geometry type to a list of lines of [lat, lng] pairs. */
function toLines(geometry: LineGeometry): [number, number][][] {
  const lines =
    geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates
  return lines.map((line) => line.map(([lng, lat]) => [lat, lng] as [number, number]))
}

/** Last two vertices of the final line - the direction the arrowhead points. */
function terminalSegment(
  geometry: LineGeometry,
): { from: [number, number]; to: [number, number] } | null {
  const lines = toLines(geometry)
  const last = lines[lines.length - 1]
  if (!last || last.length < 2) return null
  return { from: last[last.length - 2], to: last[last.length - 1] }
}

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (char) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!,
  )
}

/**
 * A single arrowhead at the destination end, as a rotated SVG in a divIcon.
 *
 * The spec's preferred plugin (leaflet-arrowheads) draws repeated arrows along
 * the line and needs extra work to render just one; this is the sanctioned
 * fallback and keeps the dependency surface to Leaflet itself. Bearing is
 * computed in projected space at zoom 0, which is zoom-invariant under Web
 * Mercator, so the arrow stays correctly oriented without recomputing on zoom.
 */
function arrowIcon(color: string, size: number, angleDeg: number): L.DivIcon {
  const html =
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" ` +
    `style="transform: rotate(${angleDeg.toFixed(2)}deg)">` +
    `<path d="M3 3.5 L21.5 12 L3 20.5 L8 12 Z" fill="${color}" />` +
    `</svg>`
  return L.divIcon({
    html,
    className: 'flow-arrow',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  })
}

// --- flow layer -----------------------------------------------------------

interface FlowLayers {
  halo: L.Polyline
  line: L.Polyline
  hit: L.Polyline
  arrow: L.Marker | null
}

interface FlowLayerProps {
  features: FlowFeature[]
  metric: ThicknessMetric
  selectedId: string | null
  onSelect: (id: string | null) => void
  isMobile: boolean
}

function FlowLayer({
  features,
  metric,
  selectedId,
  onSelect,
  isMobile,
}: FlowLayerProps) {
  const map = useMap()
  const layersRef = useRef(new Map<string, FlowLayers>())
  const featuresRef = useRef(new Map<string, FlowFeature>())
  const hoveredRef = useRef<string | null>(null)
  const suppressMapClickRef = useRef(false)

  // Imperative Leaflet handlers are bound once per layer, so they read the
  // current render's values through refs rather than through closure capture.
  const liveRef = useRef({ metric, selectedId, isMobile, onSelect })
  liveRef.current = { metric, selectedId, isMobile, onSelect }

  // Dedicated panes fix the stacking order: halo under line, arrow above both,
  // and the transparent hit target on top so it always wins the click.
  useEffect(() => {
    const panes: [string, number][] = [
      ['flow-halo', 401],
      ['flow-line', 402],
      ['flow-arrow', 403],
      ['flow-hit', 404],
    ]
    for (const [name, zIndex] of panes) {
      const pane = map.getPane(name) ?? map.createPane(name)
      pane.style.zIndex = String(zIndex)
    }
    map.getPane('flow-arrow')?.classList.add('flow-arrow-pane')
  }, [map])

  // Clicking the map background clears the selection. A click on a flow fires
  // on the layer first and then propagates here, so the flag suppresses exactly
  // one map click; the timeout is belt-and-braces if propagation ever stops.
  useEffect(() => {
    const handleMapClick = () => {
      if (suppressMapClickRef.current) {
        suppressMapClickRef.current = false
        return
      }
      liveRef.current.onSelect(null)
    }
    map.on('click', handleMapClick)
    return () => {
      map.off('click', handleMapClick)
    }
  }, [map])

  // Tear down every layer when the component unmounts (including the extra
  // mount/unmount cycle React StrictMode performs in development).
  useEffect(() => {
    const registry = layersRef.current
    return () => {
      for (const group of registry.values()) {
        group.halo.remove()
        group.line.remove()
        group.hit.remove()
        group.arrow?.remove()
      }
      registry.clear()
    }
  }, [])

  useEffect(() => {
    const registry = layersRef.current
    const featureById = featuresRef.current
    featureById.clear()
    for (const feature of features) featureById.set(feature.id, feature)

    /** Style is recomputed in place - layers are never rebuilt for a filter or
     *  metric change, only added when a flow becomes visible. */
    const applyStyle = (id: string) => {
      const group = registry.get(id)
      const feature = featureById.get(id)
      if (!group || !feature) return

      const { metric: liveMetric, selectedId: liveSelected } = liveRef.current
      const color = colorForFlow(feature.properties)
      const { weight: baseWeight, hasValue } = thicknessFor(feature.properties, liveMetric)

      const isSelected = liveSelected === id
      const isHovered = hoveredRef.current === id

      let weight = baseWeight
      if (isSelected) weight += SELECTED_WEIGHT_BOOST
      else if (isHovered) weight += HOVER_WEIGHT_BOOST

      let opacity = hasValue ? BASE_OPACITY : NO_VALUE_OPACITY
      if (isSelected || isHovered) opacity = HOVER_OPACITY

      group.line.setStyle({ color, weight, opacity })

      // A white halo underneath makes the selected flow stand out whatever its
      // own colour is.
      group.halo.setStyle({
        weight: weight + SELECTED_HALO_BOOST,
        opacity: isSelected ? 0.9 : 0,
      })

      group.hit.setStyle({ weight: hitWeight(weight, liveRef.current.isMobile) })

      if (group.arrow) {
        const segment = terminalSegment(feature.geometry)
        if (segment) {
          const from = map.project(L.latLng(segment.from), 0)
          const to = map.project(L.latLng(segment.to), 0)
          const angle = (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI
          group.arrow.setIcon(arrowIcon(color, arrowSize(weight), angle))
          group.arrow.setOpacity(opacity)
        }
      }
    }

    const createLayers = (feature: FlowFeature): FlowLayers => {
      const lines = toLines(feature.geometry)
      // A single line is passed flat; a multi-line geometry stays nested, which
      // is how Leaflet distinguishes one polyline from a multi-polyline.
      const latlngs: L.LatLngExpression[] | L.LatLngExpression[][] =
        lines.length === 1 ? lines[0] : lines

      const halo = L.polyline(latlngs, {
        pane: 'flow-halo',
        color: '#ffffff',
        weight: 0,
        opacity: 0,
        interactive: false,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(map)

      // Interactive as a fallback: if a zero-opacity stroke ever fails to be
      // hit-tested, events land on the visible line instead of nowhere. When
      // the hit band works it covers this line completely and always wins.
      const line = L.polyline(latlngs, {
        pane: 'flow-line',
        weight: 2,
        interactive: true,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(map)

      // Transparent but still painted, so it receives pointer events across a
      // wider band than the visible line - the tap target on touch devices.
      const hit = L.polyline(latlngs, {
        pane: 'flow-hit',
        color: '#000000',
        weight: 14,
        opacity: 0,
        interactive: true,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(map)

      let arrow: L.Marker | null = null
      const segment = terminalSegment(feature.geometry)
      if (segment) {
        arrow = L.marker(L.latLng(segment.to), {
          pane: 'flow-arrow',
          icon: arrowIcon('#000000', 12, 0),
          interactive: false,
          keyboard: false,
        }).addTo(map)
      }

      for (const target of [hit, line]) {
        target.on('click', () => {
          // The map's own click fires straight after this one; the flag stops it
          // from immediately clearing the selection we just made.
          suppressMapClickRef.current = true
          window.setTimeout(() => {
            suppressMapClickRef.current = false
          }, 0)
          liveRef.current.onSelect(feature.id)
        })

        target.on('mouseover', () => {
          hoveredRef.current = feature.id
          applyStyle(feature.id)
        })

        target.on('mouseout', () => {
          if (hoveredRef.current === feature.id) hoveredRef.current = null
          applyStyle(feature.id)
        })
      }

      return { halo, line, hit, arrow }
    }

    const wanted = new Set(features.map((feature) => feature.id))

    // Filtered-out flows are removed from the map entirely, not faded.
    for (const [id, group] of registry) {
      if (wanted.has(id)) continue
      group.halo.remove()
      group.line.remove()
      group.hit.remove()
      group.arrow?.remove()
      registry.delete(id)
      if (hoveredRef.current === id) hoveredRef.current = null
    }

    for (const feature of features) {
      let group = registry.get(feature.id)
      if (!group) {
        group = createLayers(feature)
        registry.set(feature.id, group)
      }

      // Hover tooltips are a pointer affordance; they get in the way on touch.
      // Bound to both event targets for the same reason they both take clicks.
      for (const target of [group.hit, group.line]) {
        if (isMobile) {
          // bindTooltip attaches a focus listener to the path element that
          // dereferences layer._tooltip with no null check, and unbindTooltip
          // nulls _tooltip without detaching it. Focusing a path after a
          // desktop-to-mobile resize would then throw, so drop the listener
          // along with the tooltip.
          const element = (target as unknown as { getElement?: () => Element | null })
            .getElement?.()
          target.unbindTooltip()
          if (element) {
            // Leaflet implements off(element, types) as a batch removal, but
            // @types/leaflet only declares the handler-specific overloads.
            const off = L.DomEvent.off as unknown as (el: Element, types: string) => void
            off(element, 'focus')
          }
          continue
        }
        const resource = resourceTypeLabel(feature.properties) || 'Flow'
        const html =
          `<strong>${escapeHtml(resource)}</strong>` +
          `<div class="flow-tooltip__type">${escapeHtml(routeLabel(feature.properties))}</div>`
        if (target.getTooltip()) {
          target.setTooltipContent(html)
        } else {
          target.bindTooltip(html, {
            sticky: true,
            direction: 'top',
            offset: [0, -8],
            className: 'flow-tooltip',
          })
        }
      }

      applyStyle(feature.id)
    }
  }, [features, metric, selectedId, isMobile, map])

  return null
}

// --- initial view ---------------------------------------------------------

function FitBounds({ features, ready }: { features: FlowFeature[]; ready: boolean }) {
  const map = useMap()
  const fitted = useRef(false)

  useEffect(() => {
    if (!ready || fitted.current) return
    fitted.current = true

    const bounds = L.latLngBounds([])
    for (const feature of features) {
      for (const line of toLines(feature.geometry)) {
        for (const point of line) bounds.extend(point)
      }
    }

    if (bounds.isValid()) map.fitBounds(bounds, { padding: [50, 50] })
    else map.setView(WORLD_CENTER, WORLD_ZOOM)
  }, [map, features, ready])

  return null
}

// --- public component -----------------------------------------------------

export interface FlowMapProps {
  /** Features that survived the filters - these are what get drawn. */
  visibleFeatures: FlowFeature[]
  /** Every loaded feature - the initial viewport fits all of them. */
  allFeatures: FlowFeature[]
  ready: boolean
  metric: ThicknessMetric
  selectedId: string | null
  onSelect: (id: string | null) => void
  isMobile: boolean
}

export default function FlowMap({
  visibleFeatures,
  allFeatures,
  ready,
  metric,
  selectedId,
  onSelect,
  isMobile,
}: FlowMapProps) {
  return (
    <MapContainer
      center={WORLD_CENTER}
      zoom={WORLD_ZOOM}
      minZoom={2}
      scrollWheelZoom
      worldCopyJump
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={19}
      />
      <FitBounds features={allFeatures} ready={ready} />
      <FlowLayer
        features={visibleFeatures}
        metric={metric}
        selectedId={selectedId}
        onSelect={onSelect}
        isMobile={isMobile}
      />
    </MapContainer>
  )
}
