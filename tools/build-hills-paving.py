"""Paving, court and playground surfaces of Alamo Square and Dolores Park as hole-free plan polygons.

Requires Shapely 2. Reads js/sf-hills-plan.js, writes data/patches/hills-paving.bin (+ .gz). Every class is
disjoint from the others (higher priority wins), so one vertex-colour mesh can draw them all without overlap.
The game clips each polygon into the drawn terrain triangles of its tier (js/sf-hills-paving.js), so the
surfaces lie in the terrain planes. `--check` rebuilds in memory and compares with the committed file.

Format: SFB1, JSON header {format:'sf-hills-paving', version:1, classes:[...], parts:[[site, class, count]...]},
then Float32 x,z pairs, ring after ring (exterior rings, counter-clockwise in x/z, no holes).
"""
import gzip
import json
import math
import struct
import sys
from pathlib import Path

from shapely import affinity
from shapely.geometry import LinearRing, LineString, MultiPolygon, Point, Polygon, box
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'data/patches/hills-paving.bin'
SITES = ['alamo', 'north', 'south']
CLASSES = ['asphalt', 'asphaltEdge', 'concrete', 'concreteEdge', 'tennis', 'tennisSurround', 'line',
           'basketball', 'key', 'rubberBlue', 'rubberGreen', 'rubberRed', 'sand', 'playApron', 'courtApron']
WALK, EDGE = 1.5, 1.8
TILE = 24.0


def plan():
    src = (ROOT / 'js/sf-hills-plan.js').read_text()
    return json.loads(src.split('hillsPlan = ')[1].split(';')[0])


def walks(site):
    line = lambda w: LinearRing(w[:-1]) if w[0] == w[-1] else LineString(w)
    core = unary_union([line(w).buffer(WALK, cap_style='flat', join_style='round', quad_segs=4)
                        for w in site['walks']] + [Point(x, z).buffer(r, quad_segs=8) for x, z, r in site.get('bays', [])])
    full = unary_union([line(w).buffer(EDGE, cap_style='flat', join_style='round', quad_segs=4)
                        for w in site['walks']] + [Point(x, z).buffer(r + .3, quad_segs=8) for x, z, r in site.get('bays', [])])
    return core, full


def rect(x, z, w, d):
    return box(x - w / 2, z - d / 2, x + w / 2, z + d / 2)


def stroke(geom, width):
    return geom.buffer(width / 2, cap_style='flat', join_style='mitre')


def tennis(x, z, axis_long='z'):
    """One court of doubles lines centred at x, z, long axis along z (metres, ITF dimensions)."""
    hl, hw, hs, sv = 23.77 / 2, 10.97 / 2, 8.23 / 2, 6.40
    lines = [LineString([(x - hw, z - hl), (x + hw, z - hl), (x + hw, z + hl), (x - hw, z + hl), (x - hw, z - hl)]),
             LineString([(x - hs, z - hl), (x - hs, z + hl)]), LineString([(x + hs, z - hl), (x + hs, z + hl)]),
             LineString([(x - hs, z - sv), (x + hs, z - sv)]), LineString([(x - hs, z + sv), (x + hs, z + sv)]),
             LineString([(x, z - sv), (x, z + sv)]),
             LineString([(x, z - hl), (x, z - hl + .15)]), LineString([(x, z + hl), (x, z + hl - .15)])]
    return rect(x, z, 10.97 + .1, 23.77 + .1), unary_union([stroke(l, .07) for l in lines])


def basketball(x, z, w, d):
    """Compact outdoor court: boundary, centre line and circle, keys, free-throw circles, three-point arcs."""
    hw, hd = w / 2 - 1, d / 2 - 1
    lines = [LineString([(x - hw, z - hd), (x + hw, z - hd), (x + hw, z + hd), (x - hw, z + hd), (x - hw, z - hd)]),
             LineString([(x - hw, z), (x + hw, z)]), Point(x, z).buffer(1.8, quad_segs=12).exterior]
    keys = []
    for s in (-1, 1):
        base = z + s * hd
        ft = base - s * 5.8
        k = box(x - 2.45, min(base, ft), x + 2.45, max(base, ft))
        keys.append(k)
        lines.append(k.exterior)
        lines.append(Point(x, ft).buffer(1.8, quad_segs=12).exterior)
        rim = base - s * 1.575
        r = min(6.75, hw - .3)
        arc = [(x + r * math.cos(a), rim - s * r * math.sin(a)) for a in [i * math.pi / 32 for i in range(33)]]
        lines.append(LineString([(arc[0][0], base)] + arc + [(arc[-1][0], base)]))
    return (rect(x, z, 2 * hw + .1, 2 * hd + .1), unary_union(keys), unary_union([stroke(l, .07) for l in lines]))


def playground(x, z, w, d):
    """Concrete apron round coloured rubber fields and a sand ring (photo playground-aerial)."""
    inner = rect(x, z, w - 3, d - 3)
    blobs = [('rubberBlue', Point(x - w * .18, z + d * .12).buffer(d * .30, quad_segs=10)),
             ('rubberRed', Point(x + w * .05, z - d * .10).buffer(d * .26, quad_segs=10)),
             ('rubberGreen', Point(x + w * .27, z + d * .16).buffer(d * .22, quad_segs=10))]
    sand = Point(x - w * .30, z - d * .22).buffer(min(w, d) * .16, quad_segs=10)
    out = [('sand', sand.intersection(inner))]
    used = sand
    for cls, g in blobs:
        g = g.intersection(inner).difference(used)
        out.append((cls, g))
        used = used.union(g)
    out.append(('rubberGreen', inner.difference(used).buffer(-.6).buffer(.6).intersection(inner)))
    return rect(x, z, w, d), out


def site_classes(site):
    layers = []  # (class, geometry) in priority order, highest first
    for k in site.get('courtKinds', []):
        x, z, w, d = k['x'], k['z'], k['w'], k['d']
        if k['kind'] in ('tennis', 'tennis2'):
            centres = [x] if k['kind'] == 'tennis' else [x - (10.97 + 2.5) / 2, x + (10.97 + 2.5) / 2]
            courts = [tennis(c, z) for c in centres]
            layers.append(('line', unary_union([l for _, l in courts])))
            layers.append(('tennis', unary_union([s for s, _ in courts])))
            layers.append(('tennisSurround', rect(x, z, w, d)))
        else:
            surface, keys, lines = basketball(x, z, w, d)
            layers.append(('line', lines))
            layers.append(('key', keys))
            layers.append(('basketball', rect(x, z, w, d)))
    for x, z, w, d in site.get('courts', []):
        layers.append(('courtApron', rect(x, z, w, d)))
    if 'play' in site:
        shelf, fields = playground(*site['play'])
        layers.extend(fields)
        layers.append(('playApron', shelf))
    core, full = walks(site)
    concrete = site is not PLAN['alamo']
    layers.append(('concrete' if concrete else 'asphalt', core))
    layers.append(('concreteEdge' if concrete else 'asphaltEdge', full))
    out, taken = [], Polygon()
    for cls, geom in layers:
        geom = geom.buffer(0).difference(taken)
        if not geom.is_empty and geom.area > 1e-4:
            out.append((cls, geom))
        taken = taken.union(geom)
    return out


def pieces(geom):
    """Hole-free polygons no larger than one TILE cell, exterior counter-clockwise (x right, z down)."""
    x0, z0, x1, z1 = geom.bounds
    result = []
    for i in range(math.floor(x0 / TILE), math.floor(x1 / TILE) + 1):
        for j in range(math.floor(z0 / TILE), math.floor(z1 / TILE) + 1):
            part = geom.intersection(box(i * TILE, j * TILE, (i + 1) * TILE, (j + 1) * TILE))
            stack = list(part.geoms) if hasattr(part, 'geoms') else [part]
            while stack:
                p = stack.pop()
                if p.geom_type != 'Polygon' or p.area < 1e-4:
                    if hasattr(p, 'geoms'):
                        stack.extend(p.geoms)
                    continue
                if p.interiors:
                    cx = p.interiors[0].centroid.x
                    bx0, bz0, bx1, bz1 = p.bounds
                    for half in (box(bx0 - 1, bz0 - 1, cx, bz1 + 1), box(cx, bz0 - 1, bx1 + 1, bz1 + 1)):
                        q = p.intersection(half)
                        stack.extend(q.geoms if hasattr(q, 'geoms') else [q])
                    continue
                ring = [(round(x, 3), round(z, 3)) for x, z in p.exterior.coords[:-1]]
                if Polygon(ring).area < 1e-4:
                    continue
                if Polygon(ring).exterior.is_ccw:
                    ring.reverse()
                result.append(ring)
    return result


def build():
    parts, coords = [], []
    for name in SITES:
        for cls, geom in site_classes(PLAN[name]):
            for ring in pieces(geom):
                parts.append([name, CLASSES.index(cls), len(ring)])
                for x, z in ring:
                    coords.append(struct.pack('<ff', x, z))
    header = json.dumps({'format': 'sf-hills-paving', 'version': 1, 'classes': CLASSES, 'parts': parts},
                        separators=(',', ':')).encode()
    header += b' ' * ((-len(header)) % 4)
    return b'SFB1' + struct.pack('<I', len(header)) + header + b''.join(coords)


PLAN = plan()

if __name__ == '__main__':
    raw = build()
    if '--check' in sys.argv:
        ok = OUT.read_bytes() == raw and gzip.decompress(OUT.with_suffix('.bin.gz').read_bytes()) == raw
        print('hills-paving', 'current' if ok else 'STALE')
        sys.exit(0 if ok else 1)
    OUT.write_bytes(raw)
    OUT.with_suffix('.bin.gz').write_bytes(gzip.compress(raw, mtime=0))
    n = len(json.loads(raw[8:8 + struct.unpack_from('<I', raw, 4)[0]])['parts'])
    print(f'{OUT.name}: {n} polygons, {len(raw)} bytes')
