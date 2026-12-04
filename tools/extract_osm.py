#!/usr/bin/env python3
"""从 OSM PBF 提取上海市中心的建筑轮廓与水域，投影到本地米制。"""
import json
import math
import os
import re
import time

import osmium

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PBF = os.path.join(ROOT, 'data', 'shanghai.osm.pbf')
OUT_B = os.path.join(ROOT, 'data', 'buildings.json')
OUT_W = os.path.join(ROOT, 'data', 'water.json')
LON0, LON1, LAT0, LAT1 = 121.44, 121.52, 31.21, 31.26
ORG_LON, ORG_LAT = (LON0 + LON1) / 2, (LAT0 + LAT1) / 2
KX = 111320.0 * math.cos(math.radians(ORG_LAT))
KY = 110574.0


def to_xy(lon, lat):
    return round((lon - ORG_LON) * KX, 1), round((lat - ORG_LAT) * KY, 1)


def parse_num(v):
    if not v:
        return None
    m = re.search(r'-?\d+(?:\.\d+)?', str(v))
    return float(m.group(0)) if m else None


def in_bbox(pts):
    lons = [p[0] for p in pts]
    lats = [p[1] for p in pts]
    return not (max(lons) < LON0 or min(lons) > LON1 or max(lats) < LAT0 or min(lats) > LAT1)


def is_water(tags):
    return (tags.get('natural') == 'water' or tags.get('waterway') == 'riverbank'
            or tags.get('landuse') in ('reservoir', 'basin')
            or tags.get('water') in ('river', 'canal', 'lake', 'pond', 'stream'))


def ring_points(ring):
    pts = []
    for p in ring:
        loc = p.location if hasattr(p, 'location') else p
        if hasattr(loc, 'valid') and not loc.valid():
            return None
        pts.append((loc.lon, loc.lat))
    return pts


def flat(pts):
    out = []
    for lon, lat in pts:
        x, y = to_xy(lon, lat)
        out.append(x)
        out.append(y)
    return out


def extract_buildings():
    out = []

    class H(osmium.SimpleHandler):
        def way(self, w):
            if 'building' not in w.tags or len(w.nodes) < 4:
                return
            pts = []
            for n in w.nodes:
                loc = n.location
                if not loc.valid():
                    return
                pts.append((loc.lon, loc.lat))
            if not in_bbox(pts):
                return
            out.append({'h': parse_num(w.tags.get('height')),
                        'lv': parse_num(w.tags.get('building:levels')),
                        'n': w.tags.get('name'), 'r': flat(pts)})

    H().apply_file(PBF, locations=True)
    return out


def extract_water():
    areas = []
    bits = osmium.osm.osm_entity_bits
    Area = osmium.osm.Area
    fp = osmium.FileProcessor(PBF, bits.ALL).with_locations().with_areas()
    for a in fp:
        if not isinstance(a, Area) or not is_water(a.tags):
            continue
        rings = []
        try:
            for oring in a.outer_rings():
                pts = ring_points(oring)
                if not pts or len(pts) < 4:
                    continue
                if in_bbox(pts):
                    rings.append({'kind': 'outer', 'r': flat(pts)})
                for iring in a.inner_rings(oring):
                    ip = ring_points(iring)
                    if ip and len(ip) >= 4 and in_bbox(ip):
                        rings.append({'kind': 'inner', 'r': flat(ip)})
        except Exception:
            continue
        if any(r['kind'] == 'outer' for r in rings):
            areas.append({'rings': rings})
    return areas


def main():
    t0 = time.time()
    buildings = extract_buildings()
    with open(OUT_B, 'w', encoding='utf-8') as f:
        json.dump({'origin': [ORG_LON, ORG_LAT], 'bbox': [LON0, LAT0, LON1, LAT1],
                   'buildings': buildings}, f, ensure_ascii=False)
    water = extract_water()
    with open(OUT_W, 'w', encoding='utf-8') as f:
        json.dump({'origin': [ORG_LON, ORG_LAT], 'bbox': [LON0, LAT0, LON1, LAT1],
                   'areas': water}, f, ensure_ascii=False)
    print('buildings=%d water_areas=%d elapsed=%.1fs' % (len(buildings), len(water), time.time() - t0))


if __name__ == '__main__':
    main()
