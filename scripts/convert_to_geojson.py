#!/usr/bin/env python3
"""
Flow Map - data pipeline (Stage 1)

Joins the Survey123 CSV export (full 63-column schema, human-readable headers,
no geometry) with the Survey123 shapefile export (polyline geometry, field names
truncated to 10 characters) and writes a single GeoJSON FeatureCollection to
public/flows.geojson.

The two exports contain records in the same order and are joined on record index.

Geometry sources, in priority order:
  1. The shapefile named by --shapefile, if it exists and pyshp is installed.
  2. scripts/placeholder_geometry.json - hand-derived stand-in lines, used only
     when no shapefile is available. See the "_readme" key in that file.

Usage:
    python scripts/convert_to_geojson.py
    python scripts/convert_to_geojson.py --shapefile data/shapeflow/shapeflow.shp
    python scripts/convert_to_geojson.py --csv data/survey_0.csv --out public/flows.geojson

Requires: pyshp (only when reading a real shapefile) - see scripts/requirements.txt
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import re
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent

DEFAULT_CSV = REPO_ROOT / "data" / "survey_0.csv"
DEFAULT_SHAPEFILE = REPO_ROOT / "data" / "shapeflow" / "shapeflow.shp"
DEFAULT_PLACEHOLDER = REPO_ROOT / "scripts" / "placeholder_geometry.json"
DEFAULT_OUT = REPO_ROOT / "public" / "flows.geojson"


# ---------------------------------------------------------------------------
# Field mapping
# ---------------------------------------------------------------------------
# Keys are the CSV column headers with surrounding whitespace stripped and
# internal whitespace runs collapsed to a single space. The real export has
# stray trailing and doubled spaces in many headers ("Percentage Ownership 2  % ")
# so every lookup goes through normalise_header() rather than matching literally.

FIELD_MAP = {
    "What is the nature of this flow?": "nature_of_flow",
    "Other - What is the nature of this flow?": "nature_of_flow_other",
    "Resource in flow?": "resource_in_flow",
    "What is the Resource in Flow?": "resource_type",
    "Other - What is the Resource in Flow?": "resource_type_other",
    "Qualitative details about the Resource in Flow:": "qualitative_details",
    "What is the estimated quantiative value of this flow?": "quantitative_value",
    "What is the unit of measurement for the Quantitative Value?": "quantitative_unit",
    "Other - What is the unit of measurement for the Quantitative Value?": "quantitative_unit_other",
    "What is the estimated period of time this Quantitative Value occured over?": "quantitative_period",
    "What is the unit of estimated period?": "quantitative_period_unit",
    "Other - What is the unit of estimated period?": "quantitative_period_unit_other",
    "References and calculations for the Quantiative Value:": "quantitative_refs",
    "What is the estimated financial value of this flow?": "financial_value",
    "What is the currency for the above financial value?": "financial_currency",
    "Other - What is the currency for the above financial value?": "financial_currency_other",
    "References and calculations for Financial Value:": "financial_refs",
    "Origin of Flow:": "origin",
    "References for Origin of Flow:": "origin_refs",
    "Destination of Flow:": "destination",
    "References for Destination of of Flow:": "destination_refs",
    "Percentage Ownership %": "ownership_pct_1",
    "Ownership Entity 2": "ownership_entity_2",
    "Percentage Ownership 2 %": "ownership_pct_2",
    "Ownership Entity 3": "ownership_entity_3",
    "Percentage Ownership 3 %": "ownership_pct_3",
    "Resource Destination 1": "resource_dest_1",
    "Destination 1 %": "resource_dest_pct_1",
    "Resource Destination 2": "resource_dest_2",
    "Destination 2 %": "resource_dest_pct_2",
    "Resource Destination 3": "resource_dest_3",
    "Destination 3 %": "resource_dest_pct_3",
    "What is the Method of Mobility of the flow:": "mobility_method",
    "Entities enabling the mobility of the flow:": "mobility_entities",
    "What is the estimated financial value of the Method of Mobility?": "mobility_financial_value",
    "What is the currency for the above Method of Mobility?": "mobility_currency",
    "Other - What is the currency for the above Method of Mobility?": "mobility_currency_other",
    "References and calculations for Method of Mobility:": "mobility_refs",
    "Estimated start date of Method of Mobility contracts?": "mobility_contract_start",
    "Estimated end date of Method of Mobility contracts?": "mobility_contract_end",
    "Entities enabling the Construction, Procurement and Engineering (CPE)?": "cpe_entities",
    "What is the estimated financial value of the Construction, Procurement and Engineering (CPE) contracts?": "cpe_financial_value",
    "What is the currency for the above Construction, Procurement and Engineering (CPE) contracts?": "cpe_currency",
    "Other - What is the currency for the above Construction, Procurement and Engineering (CPE) contracts?": "cpe_currency_other",
    "Estimated start date of CPE contracts?": "cpe_contract_start",
    "Estimated end date of CPE contracts?": "cpe_contract_end",
    "References for Construction, Procurement and Engineering (CPE)?": "cpe_refs",
    "Estimated start date of resources flowing from this origin?": "origin_start_date",
    "Estimated end date of resources flowing from this origin?": "origin_end_date",
    "Estimated start date of resources flowing to this destination?": "destination_start_date",
    "Estimated end date of resources flowing to this destination?": "destination_end_date",
    "Potential conflicts of interest:": "conflicts_of_interest",
    "Controversies associated with this flow and or how it was established:": "controversies",
    "References for these controversies:": "controversy_refs",
    "Extra information:": "extra_info",
    "Date of Submission": "date_of_submission",
    "Creator": "submitted_by",
    "CreationDate": "submitted_date",
}

# Dropped from properties entirely. GlobalID is still read, to use as the
# stable GeoJSON Feature id.
SKIP_COLUMNS = {"ObjectID", "GlobalID", "Shape__Length", "EditDate", "Editor"}

# Emitted as JSON numbers rather than strings when the value parses cleanly.
NUMERIC_KEYS = {
    "quantitative_value",
    "quantitative_period",
    "financial_value",
    "mobility_financial_value",
    "cpe_financial_value",
    "ownership_pct_1",
    "ownership_pct_2",
    "ownership_pct_3",
    "resource_dest_pct_1",
    "resource_dest_pct_2",
    "resource_dest_pct_3",
}


def normalise_header(header: str) -> str:
    """Strip surrounding whitespace and collapse internal whitespace runs."""
    return re.sub(r"\s+", " ", (header or "").replace("﻿", "")).strip()


def snake_case(header: str) -> str:
    """Fallback property key for a CSV column that is not in FIELD_MAP."""
    key = normalise_header(header).lower()
    key = re.sub(r"[^a-z0-9]+", "_", key)
    return re.sub(r"_+", "_", key).strip("_") or "unnamed_column"


def coerce(key: str, raw: str):
    """Trim, convert blanks to None, and parse the known numeric fields."""
    if raw is None:
        return None
    value = raw.strip()
    if value == "":
        return None
    if key in NUMERIC_KEYS:
        candidate = value.replace(",", "").replace("%", "").strip()
        try:
            number = float(candidate)
        except ValueError:
            return value  # keep the raw text; the UI renders it verbatim
        if math.isfinite(number):
            return int(number) if number.is_integer() else number
        return value
    return value


# ---------------------------------------------------------------------------
# Geometry
# ---------------------------------------------------------------------------

def read_shapefile_geometries(shp_path: Path):
    """Return a list of GeoJSON geometry dicts, one per shapefile record."""
    try:
        import shapefile  # pyshp
    except ImportError:
        print(
            "  ! {0} exists but pyshp is not installed.\n"
            "    Install it with:  pip install -r scripts/requirements.txt".format(shp_path),
            file=sys.stderr,
        )
        return None

    reader = shapefile.Reader(str(shp_path))
    geometries = []
    for shape in reader.shapes():
        geometry = shape.__geo_interface__  # already [lon, lat] per the spec
        if geometry["type"] == "MultiLineString" and len(geometry["coordinates"]) == 1:
            geometry = {"type": "LineString", "coordinates": geometry["coordinates"][0]}
        geometries.append(_round_geometry(geometry))
    reader.close()
    return geometries


def read_placeholder_geometries(path: Path):
    with path.open(encoding="utf-8") as handle:
        payload = json.load(handle)
    return [_round_geometry(entry["geometry"]) for entry in payload["records"]]


def _round_geometry(geometry: dict) -> dict:
    """Round coordinates to 6dp (~0.1 m) to keep the output file small."""

    def walk(node):
        if isinstance(node, (list, tuple)):
            if node and isinstance(node[0], (int, float)):
                return [round(float(c), 6) for c in node]
            return [walk(child) for child in node]
        return node

    return {"type": geometry["type"], "coordinates": walk(geometry["coordinates"])}


def planar_length(geometry: dict) -> float:
    """Length in decimal degrees, matching how ArcGIS fills Shape__Length for a
    WGS 84 layer. Used only to sanity-check geometry against the CSV."""
    lines = (
        [geometry["coordinates"]]
        if geometry["type"] == "LineString"
        else geometry["coordinates"]
    )
    total = 0.0
    for line in lines:
        for (x1, y1), (x2, y2) in zip(line, line[1:]):
            total += math.hypot(x2 - x1, y2 - y1)
    return total


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def build(csv_path: Path, shp_path: Path, placeholder_path: Path, out_path: Path) -> int:
    if not csv_path.exists():
        print("ERROR: CSV not found: {0}".format(csv_path), file=sys.stderr)
        return 1

    with csv_path.open(encoding="utf-8-sig", newline="") as handle:
        rows = list(csv.DictReader(handle))

    if not rows:
        print("ERROR: {0} contains no data rows.".format(csv_path), file=sys.stderr)
        return 1

    print("CSV        : {0}  ({1} records, {2} columns)".format(
        csv_path, len(rows), len(rows[0])))

    # --- geometry -----------------------------------------------------------
    geometries = None
    if shp_path.exists():
        geometries = read_shapefile_geometries(shp_path)
        if geometries is not None:
            print("Geometry   : {0}  ({1} shapes)  [REAL]".format(shp_path, len(geometries)))
    if geometries is None:
        geometries = read_placeholder_geometries(placeholder_path)
        print("Geometry   : {0}  ({1} shapes)  [PLACEHOLDER]".format(
            placeholder_path, len(geometries)))
        print("             No shapefile found. Drop the Survey123 shapefile export at")
        print("             data/shapeflow/shapeflow.shp and re-run for real polylines.")

    if len(geometries) != len(rows):
        print(
            "ERROR: record count mismatch - {0} CSV rows vs {1} geometries. "
            "The two exports must be in the same order.".format(len(rows), len(geometries)),
            file=sys.stderr,
        )
        return 1

    # --- header mapping -----------------------------------------------------
    headers = list(rows[0].keys())
    normalised = {header: normalise_header(header) for header in headers}
    unmapped = [
        header
        for header in headers
        if normalised[header] not in SKIP_COLUMNS and normalised[header] not in FIELD_MAP
    ]
    if unmapped:
        print("\n  ! Columns not present in the documented field mapping.")
        print("    They have been included using a snake_case key - review and add")
        print("    them to FIELD_MAP in this script if the generated key is wrong:")
        for header in unmapped:
            print("      - {0!r}  ->  {1!r}".format(normalised[header], snake_case(header)))
        print()

    # --- features -----------------------------------------------------------
    features = []
    for index, row in enumerate(rows):
        properties = {}
        for header, raw in row.items():
            name = normalised[header]
            if name in SKIP_COLUMNS:
                continue
            key = FIELD_MAP.get(name) or snake_case(header)
            properties[key] = coerce(key, raw)

        feature_id = (row.get("GlobalID") or "").strip() or "flow-{0}".format(index)
        features.append(
            {
                "type": "Feature",
                "id": feature_id,
                "geometry": geometries[index],
                "properties": properties,
            }
        )

        # Sanity check the geometry against the length ArcGIS recorded.
        recorded = (row.get("Shape__Length") or "").strip()
        if recorded:
            try:
                expected = float(recorded)
            except ValueError:
                continue
            actual = planar_length(geometries[index])
            drift = abs(actual - expected) / expected * 100 if expected else 0.0
            flag = "" if drift < 10 else "   <-- check this geometry"
            print("  record {0}: Shape__Length {1:.4f} deg vs geometry {2:.4f} deg "
                  "({3:.1f}% drift){4}".format(index + 1, expected, actual, drift, flag))

    collection = {"type": "FeatureCollection", "features": features}

    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open("w", encoding="utf-8", newline="\n") as handle:
        json.dump(collection, handle, ensure_ascii=False, indent=2)
        handle.write("\n")

    print("\nWrote      : {0}".format(out_path))
    print("             {0} features, {1} properties each".format(
        len(features), len(features[0]["properties"])))
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Build public/flows.geojson from the Survey123 CSV and shapefile exports."
    )
    parser.add_argument("--csv", type=Path, default=DEFAULT_CSV)
    parser.add_argument("--shapefile", type=Path, default=DEFAULT_SHAPEFILE)
    parser.add_argument("--placeholder", type=Path, default=DEFAULT_PLACEHOLDER)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    args = parser.parse_args()
    return build(args.csv, args.shapefile, args.placeholder, args.out)


if __name__ == "__main__":
    raise SystemExit(main())
