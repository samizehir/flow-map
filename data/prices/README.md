# Commodity prices

Source price series, and the registry that decides which commodities Flow Map
values automatically.

    registry.json                 which commodities exist, and how each is valued
    aluminium-PALUMUSDM.csv       FRED monthly series, USD per metric ton
    ../../public/prices.json      generated - do not edit by hand

Rebuild the generated file with:

    npm run build:prices

## Adding a standard commodity

1. Download the monthly price series as CSV. FRED export format is what the
   parser expects: a date column and one value column, monthly, dated to the
   first of each month.

       observation_date,PALUMUSDM
       1992-01-01,1181.227294921880

2. Save it here as `<commodity>-<SERIES_ID>.csv`.
3. Add an entry to `registry.json` with `"valuation": "auto"`, pointing at the
   file and naming the series, source, currency and price unit.
4. `npm run build:prices`
5. `npm run check:valuation`

No application code changes. The app reads `public/prices.json` at runtime, and
the new commodity becomes available to every flow whose `resource_type` matches
one of its aliases.

### Aliases

Aliases are matched against the free-text resource name after lowercasing and
stripping non-alphanumerics, so `"Metric Tons (Mt)"`, `"metric tons"` and
`"MetricTons"` all collapse to the same key. They deliberately include
misspellings that occur in the survey data — the existing demo record says
`"Alumium"` — so historical entries match without editing the source data.

## Adding a manual commodity

Some things have no traded price. Give them `"valuation": "manual"` and a
`manualReason` explaining why, and the app will show that reason instead of a
calculated figure, prompting for a hand-entered value. The employment flow is
the worked example.

## What the engine will not do

`src/lib/valuation.ts` refuses rather than guessing, in every case where a
plausible-looking number would be wrong:

- a date outside the series range
- a month missing from the series
- a quantity unit it cannot convert to the price's unit
- a commodity marked manual
- a zero or negative quantity

A partly-covered year still returns an average, but flags itself as partial and
says how many months it used.

## Currency

Prices are used in their native currency; there is no FX conversion. The
aluminium series is USD, so aluminium flows are valued in USD regardless of the
currency recorded elsewhere on the flow. Converting between currencies properly
would need a dated FX series per pair, which is a separate piece of work.

## Precision

`prices.json` stores prices to 2 decimal places. The unrounded CSVs stay here
for audit. The rounding moves the demo aluminium valuation by about USD 650 on
USD 969 million — roughly 0.00007%.
