"""Compile pinned-source Logan files. Run 'pnpm geo -- INPUT_DIRECTORY'."""
import argparse
import csv
import hashlib
import io
import json
import re
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path
from zipfile import ZipFile

from osgeo import ogr

BOUNDS = (-71.090, 42.322, -70.938, 42.420)
CYCLE = "2026-11-26"
ROOT = Path(__file__).resolve().parents[2]


def read_faa(path):
    with ZipFile(path) as archive:
        def table(kind):
            text = archive.read(f"APT_{kind}.csv").decode("utf-8-sig", errors="replace")
            return [row for row in csv.DictReader(io.StringIO(text)) if row["ARPT_ID"] == "BOS"]

        base, = table("BASE")
        ends = table("RWY_END")
        runways = []
        for runway in table("RWY"):
            key = runway["RWY_ID"]
            if "/" not in key:
                continue
            points = []
            for end in sorted((row for row in ends if row["RWY_ID"] == key),
                              key=lambda row: row["RWY_END_ID"]):
                points.append({
                    "id": end["RWY_END_ID"].zfill(2),
                    "point": [float(end["LONG_DECIMAL"]), float(end["LAT_DECIMAL"])],
                    "displacedM": float(end["DISPLACED_THR_LEN"] or 0) * .3048,
                    "markings": end["RWY_MARKING_TYPE_CODE"],
                })
            runways.append({"ends": points, "widthM": float(runway["RWY_WIDTH"]) * .3048,
                            "lengthM": float(runway["RWY_LEN"]) * .3048,
                            "lit": bool(runway["RWY_LGT_CODE"].strip())})
        assert len(runways) == 6 and all(len(runway["ends"]) == 2 for runway in runways)
        return {"cycle": CYCLE, "origin": [float(base["LONG_DECIMAL"]), float(base["LAT_DECIMAL"])],
                "runways": runways}


def land_features(path):
    folder = path.parent / "land-polygons-split-4326"
    if not (folder / "land_polygons.shp").exists():
        with ZipFile(path) as archive:
            for suffix in ("shp", "shx", "dbf", "prj"):
                archive.extract(f"land-polygons-split-4326/land_polygons.{suffix}", path.parent)
    shp = str(folder / "land_polygons.shp")
    source = ogr.Open(shp)
    layer = source.GetLayer()
    layer.SetSpatialFilterRect(*BOUNDS)
    x, y, X, Y = BOUNDS
    clip = ogr.CreateGeometryFromWkt(f'POLYGON(({x} {y},{X} {y},{X} {Y},{x} {Y},{x} {y}))')
    for feature in layer:
        shape = feature.GetGeometryRef().Intersection(clip).SimplifyPreserveTopology(.000018)
        if shape.IsEmpty():
            continue
        geo = json.loads(shape.ExportToJson())
        if geo["type"] not in ("Polygon", "MultiPolygon"):
            continue
        polygons = [geo["coordinates"]] if geo["type"] == "Polygon" else geo["coordinates"]
        for index, rings in enumerate(polygons):
            yield {"layer": "land", "id": f'land/{feature.GetFID()}/{index}',
                   "coordinates": [[[round(x, 6), round(y, 6)] for x, y in ring] for ring in rings]}


def classify(tags, closed):
    aeroway = tags.get("aeroway")
    name = tags.get("name", "")
    if aeroway == "taxiway" and tags.get("area") != "yes":
        width = re.match(r"^\d+(\.\d+)?$", tags.get("width", ""))
        return "taxi", {"width": float(width[0]) if width else 17}
    if closed and aeroway == "apron":
        return "apron", {}
    if closed and aeroway == "terminal":
        letter = re.search(r"Terminal ([ABCE])\b", name or tags.get("ref", ""))
        return "terminal", {"name": "Terminal " + letter[1] if letter else name}
    if closed and (tags.get("tower:type") == "air_traffic_control" or "Control Tower" in name):
        return "tower", {"name": name}
    if closed and tags.get("building") and tags["building"] != "no":
        levels = tags.get("building:levels", "")
        height = tags.get("height", "").removesuffix(" m")
        meters = float(height) if height.replace(".", "", 1).isdigit() else int(levels)*3.5 if levels.isdigit() else 9
        return "building", {"height": min(max(meters, 4), 220)}
    if closed and (tags.get("leisure") in ("park", "pitch", "golf_course") or
                   tags.get("landuse") in ("grass", "meadow", "recreation_ground") or
                   tags.get("natural") in ("wood", "grassland")):
        return "park", {}
    road = tags.get("highway", "").removesuffix("_link")
    widths = {"motorway": 18, "trunk": 13, "primary": 11, "secondary": 9, "tertiary": 8,
              "residential": 6, "service": 4, "unclassified": 5}
    if road in widths and tags.get("tunnel") not in ("yes", "building_passage"):
        return "road", {"width": widths[road]}
    return None, {}


def osm_features(paths):
    ways = {}
    relations = {}
    for path in paths:
        document = ET.parse(path).getroot()
        nodes = {node.get("id"): (float(node.get("lon")), float(node.get("lat")))
                 for node in document.findall("node")}
        complete = {way.get("id"): [nd.get("ref") for nd in way.findall("nd")]
                    for way in document.findall("way")}
        for relation in document.findall("relation"):
            tags = {node.get("k"): node.get("v") for node in relation.findall("tag")}
            if tags.get("type") != "multipolygon" or tags.get("aeroway") not in ("terminal", "apron"):
                continue
            kind, props = classify(tags, True)
            members = [member for member in relation.findall("member") if member.get("type") == "way"]
            def rings_for(role):
                pending = [complete.get(member.get("ref"), []) for member in members
                           if (member.get("role") or "outer") == role]
                rings = []
                while pending:
                    ring = pending.pop()
                    if len(ring) < 2 or any(ref not in nodes for ref in ring):
                        return None
                    while ring[0] != ring[-1]:
                        for index, part in enumerate(pending):
                            if part and part[0] == ring[-1]:
                                ring = ring + pending.pop(index)[1:]
                                break
                            if part and part[-1] == ring[-1]:
                                ring = ring + pending.pop(index)[-2::-1]
                                break
                        else:
                            return None
                    if len(ring) < 4 or any(ref not in nodes for ref in ring):
                        return None
                    rings.append(ring)
                return rings
            outer_rings, inner = rings_for("outer"), rings_for("inner")
            if not outer_rings or inner is None:
                continue
            def point_inside(point, ring):
                x, y = nodes[point]
                inside = False
                for start, end in zip(ring, ring[1:]):
                    a, b = nodes[start]
                    c, d = nodes[end]
                    if (b > y) != (d > y) and x < (c-a)*(y-b)/(d-b) + a:
                        inside = not inside
                return inside
            for index, outer in enumerate(outer_rings):
                rings = [outer, *(hole for hole in inner if point_inside(hole[0], outer))]
                key = f'relation/{relation.get("id")}/{index}'
                relations[key] = {"layer": kind, "id": key,
                                  "coordinates": [[nodes[ref] for ref in ring] for ring in rings], **props}
        for way in document.findall("way"):
            refs = [nd.get("ref") for nd in way.findall("nd")]
            if len(refs) < 2 or any(ref not in nodes for ref in refs):
                continue
            tags = {node.get("k"): node.get("v") for node in way.findall("tag")}
            closed = refs[0] == refs[-1]
            kind, props = classify(tags, closed)
            if not kind:
                continue
            points = [nodes[ref] for ref in refs]
            if kind in ("terminal", "building", "park", "apron", "tower"):
                lon, lat = zip(*points)
                area = (max(lon)-min(lon)) * (max(lat)-min(lat)) * 9.1e9
                airport_detail = -71.025 < lon[0] < -70.982 and 42.345 < lat[0] < 42.382
                if kind == "building" and area < (105 if airport_detail else 340):
                    continue
            ways[int(way.get("id"))] = {"layer": kind, "id": "way/" + way.get("id"),
                                       "coordinates": [[list(point) for point in points]], **props}
    return [ways[key] for key in sorted(ways)] + [relations[key] for key in sorted(relations)]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    args = parser.parse_args()
    source = args.input
    faa_path = source / "aptcsv.zip"
    land_path = source / "land.zip"
    osm_paths = sorted(source.glob("*.osm"))
    assert osm_paths, "No OSM API extracts"
    features = list(land_features(land_path)) + osm_features(osm_paths)
    for name, content in [("logan-osm.json", features), ("logan-faa.json", read_faa(faa_path)),
                          ("manifest.json", {"faaCycle": CYCLE, "bounds": BOUNDS, "inputs": {
                              file.name: hashlib.file_digest(file.open("rb"), "sha256").hexdigest()
                              for file in [faa_path, land_path, *osm_paths]}})]:
        (ROOT / "assets" / name).write_text(json.dumps(content, separators=(",", ":")) + "\n")
    print(Counter(feature["layer"] for feature in features))
    print([(feature["id"], feature.get("name")) for feature in features
           if feature["layer"] in ("terminal", "tower")])


if __name__ == "__main__":
    main()
