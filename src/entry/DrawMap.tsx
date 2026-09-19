import { useCallback, useEffect, useRef } from 'react'
import * as L from 'leaflet'
import { MapContainer, TileLayer, useMap } from 'react-leaflet'

/** Coordinates in GeoJSON order: [longitude, latitude]. */
export type Coord = [number, number]

const EARTH_RADIUS_KM = 6371

export function greatCircleKm(coords: Coord[]): number {
  let total = 0
  for (let i = 1; i < coords.length; i += 1) {
    const [lon1, lat1] = coords[i - 1]
    const [lon2, lat2] = coords[i]
    const toRad = (d: number) => (d * Math.PI) / 180
    const dLat = toRad(lat2 - lat1)
    const dLon = toRad(lon2 - lon1)
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2
    total += 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)))
  }
  return total
}

/** Planar length in decimal degrees - the same measure ArcGIS records as
 *  Shape__Length for a WGS 84 layer, so drawn lines stay comparable with
 *  Survey123 records. */
export function planarDegrees(coords: Coord[]): number {
  let total = 0
  for (let i = 1; i < coords.length; i += 1) {
    const [x1, y1] = coords[i - 1]
    const [x2, y2] = coords[i]
    total += Math.hypot(x2 - x1, y2 - y1)
  }
  return total
}

interface DrawLayerProps {
  coords: Coord[]
  onChange: (coords: Coord[]) => void
  color: string
}

function DrawLayer({ coords, onChange, color }: DrawLayerProps) {
  const map = useMap()
  const lineRef = useRef<L.Polyline | null>(null)
  const markersRef = useRef<L.CircleMarker[]>([])
  const arrowRef = useRef<L.Marker | null>(null)

  // Handlers are bound once; they read the latest values through this ref.
  const liveRef = useRef({ coords, onChange })
  liveRef.current = { coords, onChange }

  useEffect(() => {
    const onClick = (event: L.LeafletMouseEvent) => {
      const { lat, lng } = event.latlng
      const next: Coord[] = [
        ...liveRef.current.coords,
        [Number(lng.toFixed(6)), Number(lat.toFixed(6))],
      ]
      liveRef.current.onChange(next)
    }
    map.on('click', onClick)
    return () => {
      map.off('click', onClick)
    }
  }, [map])

  // Redraw the line, its vertices and the destination arrowhead.
  useEffect(() => {
    const latlngs = coords.map(([lon, lat]) => [lat, lon] as [number, number])

    if (!lineRef.current) {
      lineRef.current = L.polyline(latlngs, {
        color,
        weight: 3,
        opacity: 0.9,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(map)
    } else {
      lineRef.current.setLatLngs(latlngs)
      lineRef.current.setStyle({ color })
    }

    for (const marker of markersRef.current) marker.remove()
    markersRef.current = latlngs.map((point, index) => {
      const isEnd = index === latlngs.length - 1 && latlngs.length > 1
      return L.circleMarker(point, {
        radius: index === 0 || isEnd ? 5 : 4,
        color,
        weight: 2,
        fillColor: index === 0 ? color : '#ffffff',
        fillOpacity: 1,
      })
        .addTo(map)
        .bindTooltip(
          index === 0 ? 'Origin' : isEnd ? 'Destination' : `Point ${index + 1}`,
          { direction: 'top', offset: [0, -6] },
        )
    })

    arrowRef.current?.remove()
    arrowRef.current = null
    if (latlngs.length >= 2) {
      const from = map.project(L.latLng(latlngs[latlngs.length - 2]), 0)
      const to = map.project(L.latLng(latlngs[latlngs.length - 1]), 0)
      const angle = (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI
      arrowRef.current = L.marker(L.latLng(latlngs[latlngs.length - 1]), {
        interactive: false,
        keyboard: false,
        icon: L.divIcon({
          className: 'flow-arrow',
          html:
            `<svg width="18" height="18" viewBox="0 0 24 24" style="transform: rotate(${angle.toFixed(2)}deg)">` +
            `<path d="M3 3.5 L21.5 12 L3 20.5 L8 12 Z" fill="${color}" /></svg>`,
          iconSize: [18, 18],
          iconAnchor: [9, 9],
        }),
      }).addTo(map)
    }
  }, [coords, color, map])

  useEffect(
    () => () => {
      lineRef.current?.remove()
      for (const marker of markersRef.current) marker.remove()
      markersRef.current = []
      arrowRef.current?.remove()
    },
    [],
  )

  return null
}

export interface DrawMapProps {
  coords: Coord[]
  onChange: (coords: Coord[]) => void
  /** Line colour, matched to the chosen flow type. */
  color: string
}

/**
 * Click-to-draw polyline editor - the Survey123 geometry step, in-app.
 *
 * Click adds a vertex; the first is the origin and the last the destination,
 * which is the direction the map's arrowheads point. There is deliberately no
 * vertex dragging: for intercontinental routes the useful edits are "undo the
 * last point" and "start again", and drag handles on a 13-point shipping lane
 * mostly get in the way of panning.
 */
export default function DrawMap({ coords, onChange, color }: DrawMapProps) {
  const undo = useCallback(() => onChange(coords.slice(0, -1)), [coords, onChange])
  const clear = useCallback(() => onChange([]), [onChange])

  return (
    <div className="draw">
      <div className="draw__map">
        <MapContainer center={[20, 0]} zoom={2} minZoom={2} scrollWheelZoom>
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            maxZoom={19}
          />
          <DrawLayer coords={coords} onChange={onChange} color={color} />
        </MapContainer>
      </div>

      <div className="draw__bar">
        <span className="draw__hint">
          {coords.length === 0
            ? 'Click the map to place the origin.'
            : coords.length === 1
              ? 'Click again to place the destination. Add more points to route around coastlines.'
              : `${coords.length} points · ${greatCircleKm(coords).toLocaleString(undefined, { maximumFractionDigits: 0 })} km · ${planarDegrees(coords).toFixed(4)}°`}
        </span>
        <span className="draw__actions">
          <button type="button" className="text-button" onClick={undo} disabled={!coords.length}>
            Undo point
          </button>
          <button type="button" className="text-button" onClick={clear} disabled={!coords.length}>
            Clear
          </button>
        </span>
      </div>
    </div>
  )
}
