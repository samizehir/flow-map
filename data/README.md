# Source data

`survey_0.csv` is the ArcGIS Survey123 CSV export: the full 63-column schema with
human-readable headers, two demo records, and **no geometry**.

## The missing shapefile

The polyline geometry lives in a separate Survey123 shapefile export
(`shapeflow.zip`), which was not available when this project was built. Until it
is dropped in, `scripts/convert_to_geojson.py` falls back to the hand-derived
stand-in lines in `scripts/placeholder_geometry.json`.

To switch to the real geometry:

1. Unzip `shapeflow.zip` into `data/shapeflow/` so that
   `data/shapeflow/shapeflow.shp` exists alongside its `.dbf` and `.shx` siblings.
2. `pip install -r scripts/requirements.txt`
3. `python scripts/convert_to_geojson.py`

The script prefers the shapefile whenever it is present. Nothing else in the app
changes — it only ever reads `public/flows.geojson`.

## How the two exports are joined

Both exports contain the same records in the same order, so they are joined on
record index. The script cross-checks each result against the `Shape__Length`
column, which ArcGIS records in decimal degrees for a WGS 84 layer, and prints
the drift so a mis-ordered or wrong-CRS export is obvious immediately.
