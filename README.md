# Flow Map

An interactive web map visualising natural resource flows around the world. Built
with React, Leaflet, and Vite.

> This repository also holds **Thought Flows**, a separate writing site drawn as a
> map, in [`flows-site/`](flows-site/). See its [README](flows-site/README.md) and,
> for the live site (<https://thought-flows.pages.dev>), [DEPLOYMENT.md](flows-site/DEPLOYMENT.md).

## Features

- Interactive polyline map with directional flow arrows
- Data-driven line thickness (logarithmic scale) toggling between quantity and
  financial value
- Color-coded flows by type (material, employment, financial, energy)
- Detailed sidebar panel with 7 collapsible sections including a visual timeline
- Dynamic filter panel that auto-generates options from the data
- Responsive layout for desktop, tablet, and mobile

## Development

    npm install
    npm run dev

## Data pipeline

To regenerate the GeoJSON from source data:

    python scripts/convert_to_geojson.py

Requires the shapefile and CSV exports in the expected locations. See the script
and `data/README.md` for details.

To rebuild the commodity price book, and check the valuation engine against it:

    npm run build:prices
    npm run check:valuation

## Automatic valuation

Flows whose resource matches a standard commodity are valued from a monthly
price series instead of by hand:

    financial value = quantity (converted to the price's unit) x unit price

The demo aluminium flow reproduces the hand-calculated figure to 0.074% —
358,000 Mt at the 2022 calendar-year average of USD 2,706.99/Mt gives
USD 969,102,420, against the USD 968,390,000 recorded from Statista.

Commodities are split two ways in `data/prices/registry.json`: `auto` ones have
a price series, `manual` ones (employment, for instance) have no traded price
and require a hand-entered figure. Adding a commodity is a CSV plus a registry
entry — no code changes. See `data/prices/README.md`.

**The pricing date is a choice, not a detail.** The same 358,000 Mt is worth
USD 969.1M at the 2022 annual average and USD 894.1M at its June 2024
submission month — an 8.4% spread. The survey schema has no field recording the
period a quantity refers to, and the submission date is not the data date, so
the basis is currently selected in the sidebar. A dedicated field for it is the
main schema gap the replacement entry form needs to close.

The engine refuses rather than guessing: out-of-range dates, gaps in a series,
unconvertible units, manual commodities and non-positive quantities all return
an error the caller must handle. Partly-covered periods still return an average
but flag themselves as partial. Every result carries a citation naming the
series, source and months averaged.

## Build

    npm run build

Output is in `dist/`. The site is configured for Netlify deployment via
`netlify.toml`, and for Vercel via `vercel.json`.

---

## Project state

Two things are worth knowing before you run this.

### Geometry is a placeholder

`flowtest.zip` carries the attribute CSV only. The companion shapefile export
(`shapeflow.zip`) holds the actual polylines and was not available at build time,
so `public/flows.geojson` currently uses the two hand-derived lines in
`scripts/placeholder_geometry.json`:

| Record | Line | Recorded `Shape__Length` | Placeholder | Drift |
|---|---|---|---|---|
| Employment Flow | Portland Aluminium smelter → Portland township | 0.0496° | 0.0457° | 8.0% |
| Material Flow | Port of Portland → Yangtze estuary, via the Coral Sea | 89.7354° | 91.1099° | 1.5% |

They were derived from the place names in the CSV and checked against each
record's `Shape__Length`, which ArcGIS records in decimal degrees for a WGS 84
layer. They are plausible, not authoritative.

Drop the shapefile at `data/shapeflow/shapeflow.shp` and re-run the pipeline to
replace them. No application code changes.

### Verification status

The app has been run and the Stage 2–6 testing checklists worked through in a
browser (Node 24.19.0, Vite 5.4.21):

- `tsc --noEmit` clean; `vite build` clean, no errors or warnings
- `vite preview` behaves identically to dev; zero console errors throughout
- Map, sidebar, timeline, filters, thickness toggle, legend, empty states and
  the mobile bottom sheet all verified interactively
- Thickness measured off the rendered SVG: material 3.566px in quantity mode,
  3.499px in financial, employment floored at 1.5px in both

Still unverified: the Python pipeline itself. No Python interpreter is installed
on the build machine, so `scripts/convert_to_geojson.py` has never executed.
`public/flows.geojson` was produced by a PowerShell transcription of the same
mapping logic and then validated — 2 features, `LineString` geometry, 58 clean
property keys, `[lon, lat]` order. The script is therefore the one part of this
repo still to be proven, and running it is the natural first step when the real
shapefile arrives.

## Architecture notes

    scripts/convert_to_geojson.py   CSV + shapefile -> public/flows.geojson
    public/flows.geojson            the only data file the app reads
    src/lib/format.ts               value/date/currency formatting, "Other -" resolution
    src/lib/flowStyle.ts            colour scheme and the log thickness scale
    src/lib/filters.ts              filter option extraction and predicate logic
    src/components/FlowMap.tsx      Leaflet layer management
    src/components/Sidebar/         the 7-section detail panel
    src/components/FilterPanel.tsx  data-driven filters

### Line thickness

    weight = clamp(1.5, a * log10(value + 1) + b, 20)

`a = 7.25` for both metrics — 14.5px across the two decades between the
calibration targets. Only the intercept differs, because tonnages and dollar
amounts occupy different ranges: `b = -36.7` for quantity, `b = -61.65` for
financial. Both constants live in `src/lib/flowStyle.ts`.

One consequence to be aware of: with a 1.5px floor, quantities below ~215,000 and
amounts below ~$600M all render at the floor. That keeps small flows visible and
clickable — which is the point — but it also means the demo employment flow
(760 jobs / $68M) sits at the floor in **both** metrics, so switching the toggle
barely changes the picture with only these two records. Add a third flow in the
hundreds of thousands and the difference becomes obvious. Lower the intercepts to
trade headroom for discrimination at the bottom of the range.

### Deviations from the build specification

Three, each a deliberate choice rather than an omission:

1. **Plain CSS instead of Tailwind or shadcn/ui.** The spec's typography is
   given in exact pixel sizes (11/12/13/14/16px, 0.5–1px rules, letter-spaced
   subheadings). A single tokenised stylesheet expresses that more directly than
   arbitrary-value utility classes, and with no way to run the build here, it
   removes a whole class of PostCSS configuration risk. `src/index.css` is
   organised by component and uses custom properties for the palette.

2. **Custom SVG arrowheads instead of `leaflet-arrowheads`.** This is the third
   option the spec sanctions. It draws exactly one arrowhead at the destination
   end, scales with line weight, needs no extra dependency, and is code that can
   be reasoned about without running it. Bearing is computed in projected space
   at zoom 0, which is zoom-invariant under Web Mercator.

3. **No `<StrictMode>`.** Its development-only double mount is a long-standing
   source of "Map container is already initialized" errors with react-leaflet.
   See the comment in `src/main.tsx`; re-enabling it is one line.

### Filter buckets

Flows with no `nature_of_flow` or `resource_type` group under **Unspecified**,
per the spec. Flows with no ownership entity at all group under **Unattributed** —
an addition, so that every flow is reachable by some filter option and "Clear all"
genuinely empties the map. Neither bucket appears unless the data produces it.
