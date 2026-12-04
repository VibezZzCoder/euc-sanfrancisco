"""Bake western Golden Gate Park (Crossover Drive to the Great Highway) from local records.

Inputs (no network): USGS 1 m bare earth through tools/dem-patch.mjs (lake surfaces are
hydro-flattened, so each lake is a level region of the survey), DataSF Recreation and Park
properties (park outline), the committed regional street graph, ground mask, native 8 m city
grid (data/light-terrain.bin, shared by both tiers) and Ocean Beach's corrections to it.
Authored: woodland belts, meadow openings and walks (landscape estimates, see provenance).

Output data/patches/gg-west.bin (+ .gz):
  header JSON: field origin/size, lakes (level, ring, kind), walks, sparse 8 m grid grades,
               keep-clear cells, arrivals, tree count;
  payload:     RGBA field, 4 m cells (R forest floor, G paving, B lake signed distance
               128+8*metres, A ground override), then 7 bytes per tree as the eastern woodland.
Run from anywhere: python3 tools/build-gg-west.py [--check]. Needs NumPy, SciPy and Pillow.
"""
import argparse
import gzip
import json
import math
from pathlib import Path
import struct
import subprocess
import sys
import tempfile

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage, sparse
from scipy.optimize import linprog

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT/'data/raw/datasf'
OUT = ROOT/'data/patches/gg-west.bin'
NODE = ROOT.parent/'.tools/node/bin/node'
# Field frame (4 m cells), the 2 m survey cut and the park's eastern limit (west of Crossover).
X0, Z0, W, H, CELL = -9616, 1696, 884, 280, 4
DEM_RECTS = [(-9616, 1696, -8016, 2816), (-8016, 1696, -6080, 2816)]
EAST = -6640          # west of Crossover Drive; Stow Lake (east of it) gets only its water and shore
# Ground is fitted and planted inside this window (the eastern package's ground starts at x -6900).
WINDOWS = [(-9478, 1846, -6900, 2740)]
FIT_ALONG, FIT_ACROSS = .10, .04       # carriageways
WALK_ALONG, WALK_ACROSS = .08, .03     # walks and promenades
MARGIN = .002
LAKE_MIN_AREA = 300                    # m2 of level survey; smaller flats are not drawn as water
LAKE_NAMES = [((-8114, 1957), 'Spreckels Lake', 'concrete'), ((-8891, 2022), 'North Lake', 'natural'), ((-8806, 2128), 'Middle Lake', 'natural'),
              ((-7398, 2473), 'Elk Glen Lake', 'natural'), ((-7019, 2016), 'Lloyd Lake', 'natural'),
              ((-8633, 2614), 'South Lake', 'natural'), ((-6486, 2133), 'Stow Lake', 'natural')]
RIM = .35          # Spreckels: concrete coping above the water
WATER = .03        # drawn water above the survey's flattened level
BASIN = 1.0        # submerged 8 m vertices sit this far under the water


def blob(path):
    data = path.read_bytes()
    n, = struct.unpack_from('<I', data, 4)
    return json.loads(data[8:8+n]), data, 8+n


def features(name):
    for line in (RAW/(name+'-city.geojson')).open():
        if line.startswith('{"type":"Feature",'):
            yield json.loads(line.rstrip().rstrip(','))


frame = json.loads((ROOT/'tools/frame.json').read_text()); phi = math.radians(frame['lat0'])
q = 1-6.69437999014e-3*math.sin(phi)**2
KX = math.pi/180*6378137*math.cos(phi)/math.sqrt(q)
KZ = math.pi/180*6378137*(1-6.69437999014e-3)/q**1.5


def project(p):
    return ((p[0]-frame['lon0'])*KX, (frame['lat0']-p[1])*KZ)


def inside_windows(x, z, pad=0):
    return any(a-pad <= x <= c+pad and b-pad <= z <= d+pad for a, b, c, d in WINDOWS)


# ---------------------------------------------------------------- survey and grids
def survey():
    """2 m bare earth mosaic over the field, through the shared patch cutter."""
    tiles = []
    with tempfile.TemporaryDirectory() as tmp:
        for rect in DEM_RECTS:
            out = Path(tmp)/f'dem{rect[0]}.bin'
            subprocess.run([str(NODE if NODE.exists() else 'node'), str(ROOT/'tools/dem-patch.mjs'), '--rect', ','.join(map(str, rect)),
                            '--cell', '2', '--out', str(out)], check=True, cwd=ROOT, stdout=subprocess.DEVNULL)
            h, data, off = blob(out)
            qv = np.frombuffer(data, dtype='<u2', offset=off, count=h['w']*h['h']).reshape(h['h'], h['w'])
            tiles.append(h['minH']+qv.astype(np.float64)*h['scale'])
    return np.concatenate([tiles[0][:, :-1], tiles[1]], axis=1)    # x0=-9616, z0=1696, 2 m


def city_grid():
    meta, data, off = blob(ROOT/'data/light-terrain.bin')
    g = meta['city']
    heights = np.frombuffer(data, dtype='<f4', offset=off, count=g['w']*g['h']).astype(np.float64).copy()
    # Ocean Beach's millimetre corrections (applied before this site at run time).
    oh, od, oo = blob(ROOT/'data/patches/ocean-ground.bin')
    ocean = set()
    for i in range(oh['count']):
        k, = struct.unpack_from('<I', od, oo+i*6); mm, = struct.unpack_from('<h', od, oo+i*6+4)
        heights[k] += mm/1000; ocean.add(k)
    return g, heights, ocean


def street_graph():
    h, data, off = blob(ROOT/'data/region/streets.bin')
    nodes = np.frombuffer(data, dtype='<f4', offset=off, count=h['nodes']*2).reshape(-1, 2)
    base = off+h['nodes']*8
    links = []
    for i in range(h['links']):
        k = base+i*24
        a, b = struct.unpack_from('<HH', data, k)
        cnn, = struct.unpack_from('<I', data, k+4); name, = struct.unpack_from('<H', data, k+8)
        cl, cr, left, right = (v/100 for v in struct.unpack_from('<HHHH', data, k+12))
        links.append(dict(i=i, a=tuple(map(float, nodes[a])), b=tuple(map(float, nodes[b])), na=a, nb=b, cnn=cnn,
                          name=h['names'][name], cl=cl, cr=cr, left=left, right=right))
    return links


def park_outline():
    rings = []
    for f in features('parks'):
        if not f['properties'].get('property_name', '').startswith('Golden Gate Park - Section'):
            continue
        g = f['geometry']
        for poly in (g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]):
            ring = [project(c) for c in poly[0]]
            if max(x for x, _ in ring) < X0 or min(x for x, _ in ring) > EAST:
                continue
            rings.append(ring)
    return rings


# ---------------------------------------------------------------- lakes
def lakes_from_survey(dem):
    found = []
    # Broad level regions (5x5 window within 3 cm), then small named ponds (3x3 within 1.5 cm).
    for size, tol, minimum in ((5, .03, LAKE_MIN_AREA), (3, .015, 600)):
      mx = ndimage.maximum_filter(dem, size); mn = ndimage.minimum_filter(dem, size)
      lab, n = ndimage.label((mx-mn) < tol)
      for i, sl in enumerate(ndimage.find_objects(lab), 1):
        m = lab[sl] == i
        if m.sum()*4 < minimum:
            continue
        ys, xs = np.nonzero(m)
        cx = -9616+(xs.mean()+sl[1].start)*2; cz = 1696+(ys.mean()+sl[0].start)*2
        name = min(LAKE_NAMES, key=lambda r: math.hypot(r[0][0]-cx, r[0][1]-cz))
        if math.hypot(name[0][0]-cx, name[0][1]-cz) > (270 if name[1] == 'Stow Lake' else 60):
            if size == 5:
                raise SystemExit(f'Unnamed level region at {cx:.0f},{cz:.0f}')
            continue
        full = np.zeros(dem.shape, bool); full[sl] = m
        same = next((f for f in found if f['name'] == name[1]), None)
        if same is not None:
            # Stow Lake's ring arrives in pieces at one level: join them.
            if size == 5 and abs(same['level']-float(np.median(dem[full]))) < .03:
                same['mask'] |= ndimage.binary_dilation(full, iterations=2) & (np.abs(dem-same['level']) < .03)
            continue
        # The window shrinks a level region by its half width; restore its edge, fill islands.
        full = ndimage.binary_dilation(full, iterations=size//2) & (np.abs(dem-np.median(dem[full])) < tol)
        closed = ndimage.binary_closing(full, iterations=2)
        # Fill reeds and specks, never an island (Strawberry Hill in Stow Lake stays dry).
        holes, nh = ndimage.label(ndimage.binary_fill_holes(closed) & ~closed)
        if nh:
            sizes = ndimage.sum(np.ones_like(holes), holes, range(1, nh+1))
            closed |= np.isin(holes, [i+1 for i, a in enumerate(sizes) if a*4 < 400])
        full = closed
        full = ndimage.binary_opening(full, iterations=1)
        found.append(dict(name=name[1], kind=name[2], level=round(float(np.median(dem[full])), 3), mask=full))
    found.sort(key=lambda l: l['name'])
    return found


def signed_field(lakes):
    """Signed distance (m, negative in water) to the nearest lake, on the 4 m field's cell centres."""
    wet = np.zeros(lakes[0]['mask'].shape, bool)
    for lake in lakes:
        wet |= lake['mask']
    d = ndimage.distance_transform_edt(~wet)*2-ndimage.distance_transform_edt(wet)*2
    d = ndimage.gaussian_filter(d, 1.2)
    # 2 m survey nodes at (x0+2i); the field's cell centres sit at x0+4i+2 = survey node 2i+1.
    return d[1:1+2*H:2, 1:1+2*W:2]


def encode_sdf(sd):
    return np.clip(np.round(128+np.clip(sd, -15.9, 15.9)*8), 0, 255).astype(np.uint8)


def decode_sdf(byte):
    return (byte.astype(np.float64)-128)/8


def contours(field):
    """Zero contours of the bilinear field on cell centres (marching squares), closed rings.
    Each crossing is computed once per grid edge, so neighbouring cells share it exactly."""
    f = field; ny, nx = f.shape
    def cross(i, j, horizontal):
        a = f[j, i]; b = f[j, i+1] if horizontal else f[j+1, i]
        t = a/(a-b)
        return (i+t, j) if horizontal else (i, j+t)
    adj = {}
    def link(p, q2):
        adj.setdefault(p, []).append(q2); adj.setdefault(q2, []).append(p)
    for j in range(ny-1):
        for i in range(nx-1):
            a, b, c, d = f[j, i] < 0, f[j, i+1] < 0, f[j+1, i+1] < 0, f[j+1, i] < 0
            edges = []
            if a != b: edges.append(('h', i, j))
            if b != c: edges.append(('v', i+1, j))
            if c != d: edges.append(('h', i, j+1))
            if d != a: edges.append(('v', i, j))
            if len(edges) == 2:
                link(*edges)
            elif len(edges) == 4:
                centre = (f[j, i]+f[j, i+1]+f[j+1, i+1]+f[j+1, i])/4 < 0
                if centre == a:
                    link(edges[0], edges[1]); link(edges[2], edges[3])
                else:
                    link(edges[0], edges[3]); link(edges[1], edges[2])
    rings, used = [], set()
    for start in adj:
        if start in used:
            continue
        ring = [start]; used.add(start); prev = None; cur = start
        while True:
            nxt = next((p for p in adj[cur] if p != prev and p not in used), None)
            if nxt is None:
                break
            ring.append(nxt); used.add(nxt); prev, cur = cur, nxt
        if len(ring) > 6:
            pts = [cross(i, j, kind == 'h') for kind, i, j in ring]
            rings.append([(X0+2+4*x, Z0+2+4*z) for x, z in pts])
    return rings


def simplify(ring, tol=.12):
    """Douglas-Peucker on a closed ring; keeps the bilinear contour within tol metres."""
    pts = np.array(ring + [ring[0]])
    far = int(np.argmax(np.hypot(*(pts-pts[0]).T)))    # split the closed ring at its farthest point
    keep = np.zeros(len(pts), bool); keep[0] = keep[-1] = keep[far] = True
    stack = [(0, far), (far, len(pts)-1)]
    while stack:
        a, b = stack.pop()
        if b <= a+1:
            continue
        p, q2 = pts[a], pts[b]; d = q2-p; L = math.hypot(*d) or 1
        r = pts[a+1:b]-p; dist = np.abs(d[0]*r[:, 1]-d[1]*r[:, 0])/L
        k = int(np.argmax(dist))
        if dist[k] > tol:
            keep[a+1+k] = True; stack += [(a, a+1+k), (a+1+k, b)]
    out = [tuple(round(float(v), 2) for v in p) for p in pts[keep][:-1]]
    area = sum(x0*z1-x1*z0 for (x0, z0), (x1, z1) in zip(out, out[1:]+out[:1]))/2
    return out if area > 0 else out[::-1]


def point_in(ring, x, z):
    hit = False
    for i in range(len(ring)):
        a, b = ring[i], ring[i-1]
        if (a[1] > z) != (b[1] > z) and x < a[0]+(b[0]-a[0])*(z-a[1])/(b[1]-a[1]):
            hit = not hit
    return hit


# ---------------------------------------------------------------- paths
def offset_ring(ring, d):
    """Offset a closed counter-clockwise (x east, z south) ring outward by d metres (mitred, capped)."""
    n = len(ring); out = []
    for i in range(n):
        p0, p1, p2 = np.array(ring[i-1]), np.array(ring[i]), np.array(ring[(i+1) % n])
        def normal(a, b):
            t = (b-a)/max(1e-9, np.linalg.norm(b-a)); return np.array([t[1], -t[0]])
        n1, n2 = normal(p0, p1), normal(p1, p2)
        m = n1+n2; m /= max(1e-9, np.linalg.norm(m)); s = 1/max(.5, float(m @ n1))
        out.append(tuple(p1+m*d*s))
    return out


def smooth_ring(ring, spacing=2.0, passes=3):
    """Resample a ring evenly and relax it (a walk does not follow every survey bump)."""
    pts = np.array(ring); closed = np.vstack([pts, pts[:1]])
    seg = np.hypot(*np.diff(closed, axis=0).T); s = np.concatenate([[0], np.cumsum(seg)])
    n = max(8, int(s[-1]/spacing)); t = np.linspace(0, s[-1], n, endpoint=False)
    res = np.stack([np.interp(t, s, closed[:, 0]), np.interp(t, s, closed[:, 1])], 1)
    for _ in range(passes):
        res = .5*res+.25*(np.roll(res, 1, 0)+np.roll(res, -1, 0))
    return [tuple(map(float, p)) for p in res]


def strip(points, width):
    """Polygon of a walk along a polyline (round-ish joins by mitres)."""
    pts = np.array(points, float); n = len(pts); left, right = [], []
    for i in range(n):
        a = pts[max(0, i-1)]; b = pts[min(n-1, i+1)]
        t = b-a; t /= max(1e-9, np.linalg.norm(t)); nrm = np.array([-t[1], t[0]])
        left.append(tuple(pts[i]+nrm*width/2)); right.append(tuple(pts[i]-nrm*width/2))
    return left+right[::-1]


# ---------------------------------------------------------------- triangles on the 8 m grid
class Grid:
    def __init__(self, g, heights):
        self.g = g; self.h = heights; self.w = g['w']; self.s = g['step']; self.x0 = g['x0']; self.z0 = g['z0']

    def index(self, i, j):
        return j*self.w+i

    def tris_in_box(self, x0, z0, x1, z1):
        i0 = int(math.floor((x0-self.x0)/self.s)); i1 = int(math.floor((x1-self.x0)/self.s))
        j0 = int(math.floor((z0-self.z0)/self.s)); j1 = int(math.floor((z1-self.z0)/self.s))
        for j in range(j0, j1+1):
            for i in range(i0, i1+1):
                k = self.index(i, j)
                yield (k, k+1, k+self.w)                     # NW: u+v <= 1
                yield (k+self.w+1, k+self.w, k+1)            # SE

    def xz(self, k):
        return self.x0+(k % self.w)*self.s, self.z0+(k//self.w)*self.s

    def at(self, x, z, heights=None):
        H_ = self.h if heights is None else heights
        gx = (x-self.x0)/self.s; gz = (z-self.z0)/self.s
        i = int(math.floor(gx)); j = int(math.floor(gz)); u = gx-i; v = gz-j; k = j*self.w+i
        if u+v <= 1:
            return H_[k]+(H_[k+1]-H_[k])*u+(H_[k+self.w]-H_[k])*v
        return H_[k+self.w+1]-(H_[k+self.w+1]-H_[k+self.w])*(1-u)-(H_[k+self.w+1]-H_[k+1])*(1-v)


def tri_gradient_rows(grid, tri):
    """(gx, gz) = rows @ heights of the triangle's vertices."""
    (ax, az), (bx, bz), (cx, cz) = (grid.xz(k) for k in tri)
    M = np.array([[bx-ax, bz-az], [cx-ax, cz-az]], float); Minv = np.linalg.inv(M)
    # g = Minv @ [hb-ha, hc-ha]
    rows = np.zeros((2, 3)); rows[:, 1] = Minv[:, 0]; rows[:, 2] = Minv[:, 1]; rows[:, 0] = -Minv[:, 0]-Minv[:, 1]
    return rows


def tri_polygon(grid, tri):
    return [grid.xz(k) for k in tri]


def clip_poly(poly, a, b, c):
    out = []
    for i in range(len(poly)):
        p, q2 = poly[i-1], poly[i]; dp = a*p[0]+b*p[1]+c; dq = a*q2[0]+b*q2[1]+c
        if (dp < 0) != (dq < 0):
            t = dp/(dp-dq); out.append((p[0]+(q2[0]-p[0])*t, p[1]+(q2[1]-p[1])*t))
        if dq >= 0:
            out.append(q2)
    return out


def touches(tri_xz, poly):
    """Convex triangle against a simple polygon: any overlap with positive area."""
    pa = abs(sum(x0*z1-x1*z0 for (x0, z0), (x1, z1) in zip(poly, poly[1:]+poly[:1])))
    region = tri_xz
    # Clip the triangle by each edge of the polygon is wrong for concave polygons; sample instead.
    xs = [p[0] for p in tri_xz]; zs = [p[1] for p in tri_xz]
    for u in np.linspace(.04, .96, 7):
        for v in np.linspace(.04, .96, 7):
            if u+v > .98:
                continue
            x = tri_xz[0][0]+(tri_xz[1][0]-tri_xz[0][0])*u+(tri_xz[2][0]-tri_xz[0][0])*v
            z = tri_xz[0][1]+(tri_xz[1][1]-tri_xz[0][1])*u+(tri_xz[2][1]-tri_xz[0][1])*v
            if point_in(poly, x, z):
                return True
    return any(point_in(poly, x, z) for x, z in tri_xz) or any(
        min(xs) <= px <= max(xs) and min(zs) <= pz <= max(zs) and point_in_tri(tri_xz, px, pz) for px, pz in poly)


def point_in_tri(t, x, z):
    (ax, az), (bx, bz), (cx, cz) = t
    d1 = (x-bx)*(az-bz)-(ax-bx)*(z-bz); d2 = (x-cx)*(bz-cz)-(bx-cx)*(z-cz); d3 = (x-ax)*(cz-az)-(cx-ax)*(z-az)
    return not ((d1 < 0 or d2 < 0 or d3 < 0) and (d1 > 0 or d2 > 0 or d3 > 0))


# ---------------------------------------------------------------- the plan
SERVICE_ONLY = [12993000, 12295000, 12998000]   # as js/sf-gg-west.js


def park_drives():
    """Shared with the game: js/sf-gg-west.js PARK_DRIVES and CAR_FREE."""
    text = (ROOT/'js/sf-gg-west.js').read_text()
    read = lambda name: {int(v) for v in text.split(f'export const {name} = [', 1)[1].split('];', 1)[0].replace('\n', ' ').split(',') if v.strip()}
    return read('PARK_DRIVES'), read('CAR_FREE')


def link_patched(links, drives):
    """Mirror js/sf-gg-west.js parkDriveSections: zero sidewalks except on the city-node segment."""
    city = set()
    for l in links:
        if l['cnn'] not in drives:
            city.update((l['na'], l['nb']))
    for l in links:
        l['cityEnd'] = l['na'] in city or l['nb'] in city
        if l['cnn'] in drives and not l['cityEnd']:
            l['left'], l['right'] = l['cl'], l['cr']
    return links


def link_poly(l, half_left, half_right, extend=0.):
    (ax, az), (bx, bz) = l['a'], l['b']; L = math.hypot(bx-ax, bz-az) or 1
    ux, uz = (bx-ax)/L, (bz-az)/L; nx, nz = -uz, ux       # positive side (-uz, ux), as the street layer
    ax -= ux*extend; az -= uz*extend; bx += ux*extend; bz += uz*extend
    return [(ax+nx*half_left, az+nz*half_left), (bx+nx*half_left, bz+nz*half_left),
            (bx-nx*half_right, bz-nz*half_right), (ax-nx*half_right, az-nz*half_right)]


# Openings in the woodland. Landscape estimates from the survey's flats and photos (provenance/gg-west.md).
MEADOWS = {
    'Speedway Meadow': [(-6945, 2042), (-7300, 2020), (-7300, 2228), (-7040, 2150), (-6945, 2118)],
    'Lindley Meadow': [(-7360, 2022), (-7600, 2008), (-7640, 2078), (-7400, 2118)],
    'Marx Meadow': [(-7905, 1918), (-7800, 1902), (-7730, 1925), (-7742, 1995), (-7835, 2012), (-7915, 1985)],
    'Bison Paddock': [(-8540, 2196), (-8380, 2158), (-8372, 2098), (-8528, 2104)],
    'stables': [(-7240, 2286), (-7120, 2286), (-7120, 2392), (-7240, 2392)],
    'casting pools': [(-8425, 2286), (-8288, 2286), (-8288, 2392), (-8425, 2392)],
    'Beach Chalet fields': [(-9497, 2158), (-9348, 2158), (-9348, 2412), (-9497, 2412)],
    'field south of the Chain of Lakes': [(-8822, 2438), (-8668, 2438), (-8668, 2526), (-8822, 2526)],
}
GOLF = [(-9300, 1985), (-9005, 1958), (-8990, 2150), (-9095, 2330), (-9300, 2398)]   # sparse specimen planting
WET = [((-7050, 2374), 26, 16), ((-7734, 2423), 18, 12)]                            # Mallard, Metson: wet meadow tint
# Stow Lake's two land necks onto Strawberry Hill (where the real bridges cross): kept clear of trunks.
NECKS = [[(-6370, 2095), (-6372, 2140), (-6400, 2180)], [(-6530, 2372), (-6529, 2300)]]
ISLAND = dict(cx=-6455, cz=2190, a=122, b=96, angle=0)   # Strawberry Hill (Stow Lake's island): wooded where the east has not planted
MURPHY = (-9392.0, 2633.0)                       # regional building ordinal 140208 (24 x 24 m), replaced by the mill
MURPHY_ORDINAL = 140208
# Path entrances from the city sidewalks (estimated: at avenue ends where the park edge opens; no allowed
# source maps park paths). Each walk runs from the back of the sidewalk to the nearest park drive.
ENTRANCES = [('FULTON ST', -7422.7, 'Fulton at 27th Ave'), ('FULTON ST', -7988.8, 'Fulton at 33rd Ave'),
             ('FULTON ST', -8743.4, 'Fulton at 41st Ave'), ('LINCOLN WAY', -6906.1, 'Lincoln at 22nd Ave'),
             ('LINCOLN WAY', -7661.2, 'Lincoln at 30th Ave'), ('LINCOLN WAY', -8039.0, 'Lincoln at 34th Ave'),
             ('LINCOLN WAY', -8416.5, 'Lincoln at 38th Ave')]


def dist_seg(p, a, b):
    (ax, az), (bx, bz) = a, b; L2 = (bx-ax)**2+(bz-az)**2 or 1
    t = max(0, min(1, ((p[0]-ax)*(bx-ax)+(p[1]-az)*(bz-az))/L2))
    return math.hypot(p[0]-ax-t*(bx-ax), p[1]-az-t*(bz-az))


def nearest_edge(p, links):
    """Nearest point on a park drive's carriageway edge (the drive has no sidewalk there)."""
    best = None
    for l in links:
        (ax, az), (bx, bz) = l['a'], l['b']; L = math.hypot(bx-ax, bz-az)
        if L < .5:
            continue
        ux, uz = (bx-ax)/L, (bz-az)/L; t = max(1, min(L-1, (p[0]-ax)*ux+(p[1]-az)*uz))
        px, pz = ax+ux*t, az+uz*t; dx, dz = p[0]-px, p[1]-pz; dl = math.hypot(dx, dz) or 1
        side = 1 if dx*(-uz)+dz*ux > 0 else -1
        half = l['cl'] if side > 0 else l['cr']
        d = dl-half
        if best is None or d < best[0]:
            best = (d, (px+dx/dl*half, pz+dz/dl*half), l)
    return best


# ---------------------------------------------------------------- grade fit
def fit(grid, h0, fixed, rows):
    """rows: (vertex ids, coefficient vector, limit). Minimise total change; limits soft (reported)."""
    free = sorted({k for ids, _, _ in rows for k in ids if k not in fixed})
    col = {k: i for i, k in enumerate(free)}; n = len(free); m = len(rows)
    r_i, c_i, v_i = [], [], []; b = np.zeros(2*m)
    for r, (ids, coef, limit) in enumerate(rows):
        const = 0.
        for k, c in zip(ids, coef):
            if k in col:
                r_i += [2*r, 2*r+1]; c_i += [col[k], col[k]]; v_i += [c, -c]
            const += c*h0[k]
        r_i += [2*r, 2*r+1]; c_i += [2*n+r, 2*n+r]; v_i += [-1, -1]
        b[2*r] = limit-MARGIN-const; b[2*r+1] = limit-MARGIN+const
    A = sparse.csr_matrix((v_i, (r_i, c_i)), shape=(2*m, 2*n+m))
    i = np.arange(n)
    T = sparse.csr_matrix((np.concatenate([np.ones(n), -np.ones(n), -np.ones(n), -np.ones(n)]),
                           (np.concatenate([2*i, 2*i, 2*i+1, 2*i+1]), np.concatenate([i, n+i, i, n+i]))), shape=(2*n, 2*n+m))
    c = np.concatenate([np.zeros(n), np.ones(n), np.full(m, 400.)])
    res = linprog(c, A_ub=sparse.vstack([A, T]).tocsr(), b_ub=np.concatenate([b, np.zeros(2*n)]),
                  bounds=[(-6, 6)]*n+[(0, None)]*n+[(0, None)]*m, method='highs')
    if res.status != 0:
        raise SystemExit('grade fit failed: '+res.message)
    out = h0.copy()
    for k, j in col.items():
        out[k] = h0[k]+res.x[j]
    return out, res.x[2*n:]


def directional(grid, tri, u, along, across):
    R = tri_gradient_rows(grid, tri); ux, uz = u
    return [(tri, R[0]*ux+R[1]*uz, along), (tri, -R[0]*uz+R[1]*ux, across)]


def octagon(grid, tri, radius):
    R = tri_gradient_rows(grid, tri)
    return [(tri, R[0]*math.cos(a)+R[1]*math.sin(a), radius*math.cos(math.pi/8)) for a in np.arange(4)*np.pi/4]


def bilinear(field, x, z):
    gx = (x-X0-2)/4; gz = (z-Z0-2)/4
    i = int(math.floor(gx)); j = int(math.floor(gz))
    if i < 0 or j < 0 or i >= W-1 or j >= H-1:
        return 99.
    u = gx-i; v = gz-j
    return (field[j, i]*(1-u)*(1-v)+field[j, i+1]*u*(1-v)+field[j+1, i]*(1-u)*v+field[j+1, i+1]*u*v)


def poisson(rng, accept, spacing, box):
    x0, z0, x1, z1 = box; cell = spacing/math.sqrt(2)
    nx, nz = int((x1-x0)/cell)+1, int((z1-z0)/cell)+1
    grid = -np.ones((nz, nx), int); pts = []
    for _ in range(int((x1-x0)*(z1-z0)/(spacing*spacing)*8)):
        x = x0+rng.random()*(x1-x0); z = z0+rng.random()*(z1-z0)
        if not accept(x, z):
            continue
        r = spacing*(.85+.3*rng.random())
        i, j = int((x-x0)/cell), int((z-z0)/cell); ok = True
        for jj in range(max(0, j-2), min(nz, j+3)):
            for ii in range(max(0, i-2), min(nx, i+3)):
                k = grid[jj, ii]
                if k >= 0 and math.hypot(pts[k][0]-x, pts[k][1]-z) < r:
                    ok = False; break
            if not ok:
                break
        if ok:
            grid[j, i] = len(pts); pts.append((x, z))
    return pts


class Raster:
    """2 m cells over the field: booleans drawn from polygons."""
    S = 2

    def __init__(self):
        self.w, self.h = W*CELL//self.S, H*CELL//self.S

    def draw(self, polys, value=255, base=None):
        img = Image.fromarray(base) if base is not None else Image.new('L', (self.w, self.h))
        d = ImageDraw.Draw(img)
        for p in polys:
            if len(p) >= 3:
                d.polygon([((x-X0)/self.S, (z-Z0)/self.S) for x, z in p], fill=value)
        return np.asarray(img).copy()

    def at(self, a, x, z):
        i = int((x-X0)/self.S); j = int((z-Z0)/self.S)
        return a[j, i] if 0 <= i < self.w and 0 <= j < self.h else 0


def lake_walk(lake, links, blocked, raster, offset=9.0, width=3.0):
    """A walk round a natural lake, kept in the runs clear of roads, buildings and the park edge;
    each open run ends on a park drive's carriageway edge (no sidewalks there)."""
    pts = smooth_ring(offset_ring(lake['ring'], offset), 2.0, 4)
    clear = [not raster.at(blocked, x, z) for x, z in pts]
    if all(clear):
        return [dict(points=pts, closed=True, width=width)]
    n = len(pts); start = clear.index(False); runs, cur = [], []
    for k in range(1, n+1):
        i = (start+k) % n
        if clear[i]:
            cur.append(pts[i])
        elif cur:
            runs.append(cur); cur = []
    if cur:
        runs.append(cur)
    out = []
    for run in runs:
        if len(run) < 10:
            continue
        ends = [nearest_edge(run[0], links), nearest_edge(run[-1], links)]
        if all(e and e[0] < 4.5 for e in ends):
            out.append(dict(points=[ends[0][1]]+run+[ends[1][1]], closed=False, width=width))
    return out


def ring_area(r):
    return sum(x0*z1-x1*z0 for (x0, z0), (x1, z1) in zip(r, r[1:]+r[:1]))/2


def polo_field(dem):
    """The Polo Field's floor: the level component of the survey round its centre, as an ellipse."""
    gy, gx = np.gradient(dem, 2)
    flat = np.hypot(gx, gy) < .02
    lab, _ = ndimage.label(flat)
    seed = lab[int((2280-1696)/2), int((-7990+9616)/2)]
    ys, xs = np.nonzero(lab == seed)
    pts = np.stack([-9616+xs*2., 1696+ys*2.], 1); c = pts.mean(0)
    w, v = np.linalg.eigh(np.cov((pts-c).T))
    # A filled ellipse has variance a^2/4 along its axis.
    b, a = 2*np.sqrt(w)
    ang = math.atan2(v[1, 1], v[0, 1])
    return dict(cx=round(float(c[0]), 2), cz=round(float(c[1]), 2), a=round(float(a), 2), b=round(float(b), 2),
                angle=round(ang, 4), level=round(float(np.median(dem[lab == seed])), 3))


def ellipse(p, s=1.0, n=96, da=0., db=0.):
    ca, sa = math.cos(p['angle']), math.sin(p['angle'])
    out = []
    for k in range(n):
        t = 2*math.pi*k/n; u = (p['a']*s+da)*math.cos(t); v = (p['b']*s+db)*math.sin(t)
        out.append((p['cx']+ca*u-sa*v, p['cz']+sa*u+ca*v))
    return out


def build():
    dem = survey()
    g, heights, ocean = city_grid(); grid = Grid(g, heights); h0 = heights.copy()
    eh, ed, eo = blob(ROOT/'data/patches/gg-woodland.bin')
    east_fixed = {k for k, _ in eh['grades']}
    east_trees = []
    off = eo+eh['w']*eh['h']
    for i in range(eh['count']):
        x, z = struct.unpack_from('<HH', ed, off+i*7)
        east_trees.append((eh['x0']+x, eh['z0']+z))
    drives, car_free = park_drives()
    links = [l for l in link_patched(street_graph(), drives)
             if max(l['a'][0], l['b'][0]) > X0-40 and min(l['a'][0], l['b'][0]) < X0+W*CELL+40
             and max(l['a'][1], l['b'][1]) > Z0-40 and min(l['a'][1], l['b'][1]) < Z0+H*CELL+40]
    park_links = [l for l in links if l['cnn'] in drives and not l['cityEnd']]
    car_links = [l for l in links if l['cnn'] in drives]
    city_links = [l for l in links if l['cnn'] not in drives or l['cityEnd']]
    park = park_outline()
    R2 = Raster()

    # Lakes: level regions of the survey; outer shore and islands.
    lakes = lakes_from_survey(dem)
    raw = signed_field(lakes); sdb = encode_sdf(raw); sd = decode_sdf(sdb)
    rings = [simplify(r) for r in contours(sd)]
    split = []
    for lake in lakes:
        ys, xs = np.nonzero(lake['mask']); bx0, bx1 = -9616+xs.min()*2-6, -9616+xs.max()*2+6
        bz0, bz1 = 1696+ys.min()*2-6, 1696+ys.max()*2+6
        del lake['mask']
        mine = [r for r in rings if all(bx0 <= x <= bx1 and bz0 <= z <= bz1 for x, z in r)]
        outers = [r for r in mine if not any(o is not r and point_in(o, *r[0]) for o in mine)]
        outers.sort(key=lambda r: -abs(ring_area(r)))
        # Stow Lake's water is cut in two at the island's land necks (where its bridges stand): two bodies.
        for n_, outer in enumerate(outers):
            part = dict(lake, name=lake['name']+('' if n_ == 0 else ' (east)' if len(outers) == 2 else f' {n_+1}'))
            part['ring'] = outer
            part['holes'] = [r for r in mine if r is not outer and abs(ring_area(r)) > 200 and point_in(outer, *r[0])]
            part['area'] = round(abs(ring_area(outer))-sum(abs(ring_area(r)) for r in part['holes']))
            xs_ = [p[0] for p in outer]; zs_ = [p[1] for p in outer]
            part['box'] = [round(min(xs_)-1, 2), round(min(zs_)-1, 2), round(max(xs_)+1, 2), round(max(zs_)+1, 2)]
            part['water'] = round(part['level']+WATER, 3)
            split.append(part)
    lakes = split

    # Ground under and round the water (every lake, Stow included): basins, shores at water + 0.1 m,
    # Spreckels' coping at water + RIM.
    fixed = set(ocean) | east_fixed; target = {}
    lake_at = lambda x, z: next((l for l in lakes if l['box'][0]-12 <= x <= l['box'][2]+12 and l['box'][1]-12 <= z <= l['box'][3]+12), None)
    i0 = int((X0-g['x0'])//8); i1 = int((X0+W*CELL-g['x0'])//8); j0 = int((Z0-g['z0'])//8); j1 = int((Z0+H*CELL-g['z0'])//8)
    wet = {}
    for j in range(j0, j1+1):
        for i in range(i0, i1+1):
            k = j*g['w']+i; x, z = grid.xz(k)
            if bilinear(sd, x, z) < 0:
                wet[k] = lake_at(x, z)
    if any(l is None for l in wet.values()):
        raise SystemExit('wet vertex outside every lake box')
    ring8 = (1, -1, g['w'], -g['w'], g['w']+1, g['w']-1, -g['w']+1, -g['w']-1)
    for k, lake in wet.items():
        edge = any((k+d) not in wet for d in ring8)
        concrete = lake['kind'] == 'concrete'
        target[k] = lake['level']+(RIM if concrete else .10) if edge else lake['level']-BASIN
        fixed.add(k)
        for d in ring8:
            if k+d not in wet and not concrete and heights[k+d] < lake['level']+.10:
                target[k+d] = lake['level']+.10; fixed.add(k+d)
    if east_fixed & set(target):
        raise SystemExit('a lake vertex is one of the eastern park\'s graded vertices')
    for k, y in target.items():
        heights[k] = y

    # Walks: Spreckels' rim and connectors, lakeside walks, path entrances from the city sidewalks.
    roads = R2.draw([link_poly(l, l['cl']+.5, l['cr']+.5, .5) for l in links])
    city_band = R2.draw([link_poly(l, l['left']+.6, l['right']+.6, .6) for l in city_links])
    buildings = []
    manifest = json.loads((ROOT/'data/region/manifest.json').read_text()); ordinal = 0
    for file in manifest['buildings']['files']:
        bh, bd, bo = blob(ROOT/file['url'])
        for ix, iz, y, hh, bw, bdp, ang in struct.iter_unpack('<7i', bd[bo:]):
            x, z = bh['originX']+ix*.1, bh['originZ']+iz*.1
            if X0 < x < X0+W*CELL and Z0 < z < Z0+H*CELL and ordinal != MURPHY_ORDINAL:
                ca, sa = math.cos(ang*1e-4), math.sin(ang*1e-4); hw, hd = bw*.05, bdp*.05
                buildings.append([(x+ca*u-sa*v, z+sa*u+ca*v) for u, v in ((-hw, -hd), (hw, -hd), (hw, hd), (-hw, hd))])
            ordinal += 1
    pad = lambda poly, m: [(x+(x-sum(p[0] for p in poly)/len(poly))/max(1e-6, math.hypot(x-sum(p[0] for p in poly)/len(poly), z-sum(p[1] for p in poly)/len(poly)))*m,
                            z+(z-sum(p[1] for p in poly)/len(poly))/max(1e-6, math.hypot(x-sum(p[0] for p in poly)/len(poly), z-sum(p[1] for p in poly)/len(poly)))*m) for x, z in poly]
    built = R2.draw([pad(b, 3) for b in buildings])
    inpark = R2.draw(park)
    blocked = np.maximum(np.maximum(roads, city_band), built); blocked[inpark == 0] = 255
    sp = next(l for l in lakes if l['name'] == 'Spreckels Lake')
    centre = smooth_ring(offset_ring(sp['ring'], 2.55), 2.0, 4)
    walks = [dict(id='spreckels-rim', width=4.0, closed=True, points=centre)]
    rim_at = lambda x, z: min(centre, key=lambda p: math.hypot(p[0]-x, p[1]-z))
    for name, (x, z) in [('spreckels-west', (-8236, 1960)), ('spreckels-south', (-8130, 2030)), ('spreckels-north', (-8060, 1912))]:
        a = rim_at(x, z); walks.append(dict(id=name, width=3.2, closed=False, points=[a, nearest_edge(a, park_links)[1]]))
    for lake in lakes:
        if lake['kind'] == 'natural' and not lake['name'].startswith('Stow Lake'):
            for k, w in enumerate(lake_walk(lake, park_links, blocked, R2)):
                walks.append(dict(id=f"{lake['name'].split()[0].lower()}-walk-{k}", **w))
    # Path entrances: at avenue ends on Fulton and Lincoln where the survey's park edge is gentle (a straight
    # walk from the back of the sidewalk to the nearest park drive within 9 % over every 8 m), at most three
    # a street, 400 m apart. Estimated places: no allowed source maps the park's paths.
    entrances, chosen = [], {'FULTON ST': [], 'LINCOLN WAY': []}
    ends = []
    for l in city_links:
        if l['name'] not in chosen:
            continue
        for node, (nx_, nz_) in ((l['na'], l['a']), (l['nb'], l['b'])):
            if -9400 < nx_ < -6700 and any(o['name'].endswith(' AVE') and node in (o['na'], o['nb']) for o in city_links):
                ends.append((l['name'], nx_, nz_, l))
    seen = set()
    cands = []
    for street, ax, az, seg in ends:
        if (street, round(ax)) in seen:
            continue
        seen.add((street, round(ax)))
        (sx, sz), (tx, tz) = seg['a'], seg['b']; L = math.hypot(tx-sx, tz-sz); ux, uz = (tx-sx)/L, (tz-sz)/L
        into = 1 if street == 'FULTON ST' else -1
        side = 1 if ux*into > 0 else -1          # the normal (-uz, ux)*side points into the park
        nx, nz = -uz*side, ux*side; back = seg['left'] if side > 0 else seg['right']
        # beside the avenue's mouth, 9 m along the street (off its crosswalk and kerb return)
        for off in (-9.5, 9.5):
            start = (ax+ux*off+nx*back, az+uz*off+nz*back)
            reach = nearest_edge((start[0]+nx*20, start[1]+nz*20), park_links)
            if not reach or math.hypot(reach[1][0]-start[0], reach[1][1]-start[1]) > 140:
                continue
            # the walk heads into the park: the drive's edge point lies ahead of the sidewalk, not along it
            if (reach[1][0]-start[0])*nx+(reach[1][1]-start[1])*nz < .6*math.hypot(reach[1][0]-start[0], reach[1][1]-start[1]):
                continue
            end = reach[1]; L2 = math.hypot(end[0]-start[0], end[1]-start[1])
            prof = [grid.at(start[0]+(end[0]-start[0])*t/L2, start[1]+(end[1]-start[1])*t/L2, h0) for t in np.arange(0, L2, 2)]
            steep = max((abs(prof[i+4]-prof[i])/8 for i in range(len(prof)-4)), default=1)
            # Not beside a drive mouth: the walk keeps 8 m clear of every drive's kerb (its corner sidewalk is kept)
            # until its last 30 %.
            clear = all((nearest_edge((start[0]+(end[0]-start[0])*t, start[1]+(end[1]-start[1])*t), park_links) or [99])[0] > 8 for t in np.linspace(0, .7, 8))
            clear = clear and inside_windows(*end)   # the eastern package's ground stays its own
            if clear and steep <= .09 and R2.at(inpark, start[0]+nx*6, start[1]+nz*6) and not any(R2.at(built, start[0]+(end[0]-start[0])*t, start[1]+(end[1]-start[1])*t) for t in np.linspace(.1, .9, 9)):
                cands.append((steep, street, ax, start, end, (nx, nz), seg, L2))
    for steep, street, ax, start, end, (nx, nz), seg, L2 in sorted(cands, key=lambda c: (c[0], c[7])):
        if len(chosen[street]) >= 3 or any(abs(ax-x) < 400 for x in chosen[street]):
            continue
        chosen[street].append(ax)
        avenue = min((o for o in city_links if o['name'].endswith(' AVE')), key=lambda o: min(abs(o['a'][0]-ax)+abs(o['a'][1]-start[1]), abs(o['b'][0]-ax)+abs(o['b'][1]-start[1])))['name']
        name = f"{street.split()[0].title()} at {avenue.split()[0].lower()} Ave"
        mid = (start[0]+nx*12, start[1]+nz*12)
        walks.append(dict(id='entrance-'+name.lower().replace(' ', '-'), width=3.2, closed=False, points=[start, mid, end],
                          entrance=dict(name=name, x=round(start[0], 2), z=round(start[1], 2), nx=round(nx, 5), nz=round(nz, 5), steep=round(steep, 4))))
        entrances.append(name)

    # Fit: carriageways 10 %/4 %, walks 8 %/3 %, bank cap round them; city bands, Ocean, the east fixed.
    # A walk whose limits the fixed ground makes far from possible (slack over 8 points) is dropped and the fit rerun;
    # smaller residuals stay and are named in the census.
    near_city = ndimage.binary_dilation(city_band > 0, iterations=6)       # 12 m: every triangle reaching a band
    base_fixed = set(fixed); base_heights = heights.copy(); dropped = []
    def triangles_touching(poly, box_pad=9):
        xs = [p[0] for p in poly]; zs = [p[1] for p in poly]
        for tri in grid.tris_in_box(min(xs)-box_pad, min(zs)-box_pad, max(xs)+box_pad, max(zs)+box_pad):
            if all(inside_windows(*grid.xz(k)) for k in tri) and touches(tri_polygon(grid, tri), poly):
                yield tri
    drive_kinds = {}
    for l in park_links:
        (ax, az), (bx, bz) = l['a'], l['b']; L = math.hypot(bx-ax, bz-az) or 1; u = ((bx-ax)/L, (bz-az)/L)
        for tri in triangles_touching(link_poly(l, l['cl']+.3, l['cr']+.3, .3)):
            drive_kinds.setdefault(tri, []).append(('drive', u, 'drive'))
    walk_kinds = {}
    for w in walks:
        mine = walk_kinds.setdefault(w['id'], {})
        if w['id'] == 'spreckels-rim':
            b = sp['box']
            for tri in grid.tris_in_box(b[0]-8, b[1]-8, b[2]+8, b[3]+8):
                t = tri_polygon(grid, tri)
                hits = [(t[0][0]+(t[1][0]-t[0][0])*p+(t[2][0]-t[0][0])*q, t[0][1]+(t[1][1]-t[0][1])*p+(t[2][1]-t[0][1])*q)
                        for p in np.linspace(0, 1, 6) for q in np.linspace(0, 1, 6) if p+q <= 1]
                hits = [(x, z) for x, z in hits if 0 <= bilinear(sd, x, z) <= w['width']+.55+.2]
                if not hits:
                    continue
                x, z = hits[len(hits)//2]; e = .5
                gx = (bilinear(sd, x+e, z)-bilinear(sd, x-e, z))/(2*e); gz = (bilinear(sd, x, z+e)-bilinear(sd, x, z-e))/(2*e)
                n = math.hypot(gx, gz) or 1
                mine.setdefault(tri, []).append(('walk', (-gz/n, gx/n), w['id']))
            continue
        pts = w['points']+(w['points'][:1] if w['closed'] else [])
        for a, b in zip(pts, pts[1:]):
            L = math.hypot(b[0]-a[0], b[1]-a[1]) or 1; u = ((b[0]-a[0])/L, (b[1]-a[1])/L)
            for tri in triangles_touching(strip([a, b], w['width']+.4)):
                mine.setdefault(tri, []).append(('walk', u, w['id']))
    def is_fixed(k):
        if k in fixed:
            return True
        x, z = grid.xz(k)
        return not inside_windows(x, z) or R2.at(near_city, x, z)
    for attempt in range(3):
        fixed = set(base_fixed); heights[:] = base_heights
        kinds = {t: list(v) for t, v in drive_kinds.items()}
        for w in walks:
            for t, v in walk_kinds[w['id']].items():
                kinds.setdefault(t, []).extend(v)
        rows, tags = [], []
        for tri, entries in kinds.items():
            for kind, u, tag in entries:
                new = directional(grid, tri, u, *((FIT_ALONG, FIT_ACROSS) if kind == 'drive' else (WALK_ALONG, WALK_ACROSS)))
                rows += new; tags += [tag]*len(new)
        free = {k for tri in kinds for k in tri if not is_fixed(k)}
        free |= {k+d for k in list(free) for d in (1, -1, g['w'], -g['w']) if not is_fixed(k+d)}
        fixed |= {k for tri in kinds for k in tri if k not in free}
        constrained = set(kinds)
        for k in list(free):
            for tl in (k, k-1, k-g['w'], k-g['w']-1):
                for tri in ((tl, tl+1, tl+g['w']), (tl+g['w']+1, tl+g['w'], tl+1)):
                    if tri in constrained:
                        continue
                    constrained.add(tri)
                    Rr = tri_gradient_rows(grid, tri); slope = float(np.hypot(*(Rr @ h0[list(tri)])))
                    new = octagon(grid, tri, slope+.15); rows += new; tags += ['bank']*len(new)
                    fixed |= {v for v in tri if v not in free}
        fitted, slack = fit(grid, heights, fixed, [(tuple(i), c, lim) for i, c, lim in rows])
        per = {}
        for t, s_ in zip(tags, slack):
            per[t] = max(per.get(t, 0), float(s_))
        bad = [w for w in walks if per.get(w['id'], 0) > .08 and not w['id'].startswith('spreckels')]
        if not bad:
            break
        dropped += [(w['id'], round(per[w['id']], 3)) for w in bad]
        walks = [w for w in walks if w not in bad]
        entrances = [e for e in entrances if any(w.get('entrance', {}).get('name') == e for w in walks)]
    worst = sorted(((round(float(s_), 4), tags[i], [round(v) for v in grid.xz(rows[i][0][0])]) for i, s_ in enumerate(slack) if s_ > 1e-3), reverse=True)[:12]
    heights[:] = fitted
    grades = [[int(k), round(float(heights[k]), 4)] for k in np.nonzero(np.abs(heights-h0) > .0005)[0]]

    # Landmarks.
    polo = polo_field(dem)
    paddock = MEADOWS['Bison Paddock']
    # Bollards where a car-free drive meets a car road (8 m in from the node, across the carriageway).
    node_cars = {}
    service = set(SERVICE_ONLY)
    for l in car_links + city_links:
        if l['cnn'] not in car_free and l['cnn'] not in service:
            for n_ in (l['na'], l['nb']):
                node_cars[n_] = True
    bollards = []
    for l in car_links:
        if l['cnn'] not in car_free:
            continue
        (ax, az), (bx, bz) = l['a'], l['b']; L = math.hypot(bx-ax, bz-az)
        if L < 6:
            continue
        ux, uz = (bx-ax)/L, (bz-az)/L; d = min(8, L/2)
        for node, (px, pz), sgn in ((l['na'], l['a'], 1), (l['nb'], l['b'], -1)):
            if node_cars.get(node):
                bollards.append([round(px+ux*sgn*d, 2), round(pz+uz*sgn*d, 2), round(ux, 5), round(uz, 5), round(l['cl'], 2)])

    # Woodland: belts wherever the park is not open, specimens round lakes, in meadows and on the golf course.
    rng = np.random.default_rng(20261129)
    walk_polys = [strip(w['points']+(w['points'][:1] if w['closed'] else []), w['width']) for w in walks]
    # Street boxes run past their nodes by their own clearance: two links meeting at an angle leave no corner gap.
    wide = lambda l: max(l['left'], l['right'], l['cl'], l['cr'])+3
    keep_off = np.maximum(np.maximum(R2.draw([link_poly(l, l['cl']+4, l['cr']+4, max(l['cl'], l['cr'])+4) for l in car_links]), R2.draw([pad(b, 4) for b in buildings])),
                          np.maximum(R2.draw([strip(w['points']+(w['points'][:1] if w['closed'] else []), w['width']+8) for w in walks]),
                                     R2.draw([link_poly(l, wide(l), wide(l), wide(l)) for l in city_links])))
    # The paddock's fence line (posts and chain link) stays clear on both sides.
    keep_off = np.maximum(keep_off, R2.draw([strip(MEADOWS['Bison Paddock']+MEADOWS['Bison Paddock'][:1], 6)]))
    keep_off = np.maximum(keep_off, R2.draw([strip(n_, 12) for n_ in NECKS]+[ellipse(dict(cx=p[0], cz=p[1], a=1, b=1, angle=0), 0, da=6, db=6) for n_ in NECKS for p in (n_[0], n_[-1])]))
    east_occ = np.zeros_like(keep_off)
    for x, z in east_trees:
        i, j = int((x-X0)/2), int((z-Z0)/2)
        if 0 <= i < R2.w and 0 <= j < R2.h:
            east_occ[j, i] = 1
    east_occ = ndimage.binary_dilation(east_occ, iterations=6)
    meadow = R2.draw(list(MEADOWS.values())+[ellipse(polo, 1.0, da=22, db=22)])
    golf = R2.draw([GOLF])
    mill_clear = R2.draw([ellipse(dict(cx=MURPHY[0], cz=MURPHY[1], a=1, b=1, angle=0), 0, da=62, db=62)])   # the mill's lawn (W03)
    island = R2.draw([ellipse(ISLAND)])
    # The Polo Field: field and track open, with a margin (W05); the belt stands round it.
    polo_clear = R2.draw([ellipse(polo, 1.0, da=7, db=7)])
    # Planting has its own coverage (ground ownership stays WINDOWS): the window, the slope between it and
    # Crossover Drive's west carriageway (no tree of either bake stood there), and Strawberry Hill. The eastern
    # bake's trees keep their 12 m (east_occ): no double forest.
    cross = sorted((p for l in city_links if l['name'] == 'CROSSOVER DR' for p in (l['a'], l['b']) if 1930 <= p[1] <= 2520), key=lambda p: p[1])
    def west_of_crossover(x, z):
        if not cross or z < cross[0][1] or z > cross[-1][1]:
            return False
        k = max(1, min(len(cross)-1, int(np.searchsorted([p[1] for p in cross], z))))
        (x0_, z0_), (x1_, z1_) = cross[k-1], cross[k]
        return x < (x0_ + (x1_-x0_)*(z-z0_)/max(z1_-z0_, 1e-6)) - 12
    def planted(x, z):
        return inside_windows(x, z) or R2.at(island, x, z) or (-6900 <= x < -6600 and west_of_crossover(x, z))
    def ok(x, z):
        return (planted(x, z) and R2.at(inpark, x, z) and not R2.at(keep_off, x, z) and not R2.at(east_occ, x, z)
                and not R2.at(mill_clear, x, z) and not R2.at(polo_clear, x, z) and math.hypot(x+9456.1, z-2028.3) > 70)
    trees = []
    box = (WINDOWS[0][0], WINDOWS[0][1], -6300, WINDOWS[0][3])    # planting's sampling box; ok() decides
    for x, z in poisson(rng, lambda x, z: ok(x, z) and bilinear(raw, x, z) > 17 and not R2.at(meadow, x, z) and not R2.at(golf, x, z), 9.4, box):
        r = rng.random(); s = 0 if r < .42 else 1 if r < .72 else 2
        trees.append((x, z, max(14, min(38, int(round([19, 21, 28][s]+rng.normal(0, 3.2))))), s, int(rng.integers(0, 256))))
    def specimen(x, z):
        if not ok(x, z):
            return False
        d = bilinear(raw, x, z)
        if 7.5 < d < 17:
            return rng.random() < .6
        if d >= 17 and R2.at(golf, x, z) and not R2.at(meadow, x, z):
            return rng.random() < .45
        if d >= 17 and R2.at(meadow, x, z):
            return rng.random() < .06 and not R2.at(R2.draw([paddock]), x, z)
        return False
    for x, z in poisson(rng, specimen, 20, box):
        s = 2 if rng.random() < .6 else 0
        trees.append((x, z, int(round(30+rng.normal(0, 3) if s == 2 else 21+rng.normal(0, 2))), s, int(rng.integers(0, 256))))

    # The ground field.
    def raster4(polys):
        img = Image.new('L', (W*4, H*4)); d = ImageDraw.Draw(img)
        for p in polys:
            d.polygon([((x-X0), (z-Z0)) for x, z in p], fill=255)
        return np.asarray(img.resize((W, H), Image.Resampling.BOX), np.uint8)
    override = raster4(park).astype(float)
    override *= raster4([link_poly(l, l['left']+.6, l['right']+.6, .6) for l in city_links]) < 128
    xs4 = X0+2+4*np.arange(W)
    override[:, xs4 > -6880] = 0
    mh, md, mo = blob(ROOT/'data/region/groundmask.bin')
    runs = np.frombuffer(md, dtype='<u4', offset=mo); classes = np.repeat((runs & 255).astype(np.uint8), (runs >> 8).astype(np.int64))
    mask = classes.reshape(mh['h'], mh['w'])
    mi0 = int((X0-mh['originX'])/4); mj0 = int((Z0-mh['originZ'])/4)
    override[mask[mj0:mj0+H, mi0:mi0+W] == mh['classes'].index('sand')] = 0
    override[east_occ[::2, ::2] > 0] = 0
    override[raw < .6] = 255           # every lake is cut by this field (Stow too)
    paving = raster4([link_poly(l, l['cl'], l['cr'], 0) for l in park_links]+walk_polys)
    floor = np.zeros((H, W))
    for x, z, hgt, s, seed in trees:
        i, j = int((x-X0)/CELL), int((z-Z0)/CELL)
        if 0 <= i < W and 0 <= j < H:
            floor[j, i] += hgt/20
    floor = np.clip(ndimage.gaussian_filter(floor, 2.2)*4.5, 0, 1)
    for (cx, cz), rx, rz in WET:
        jj, ii = np.mgrid[0:H, 0:W]
        e = ((X0+2+4*ii-cx)/rx)**2+((Z0+2+4*jj-cz)/rz)**2
        floor = np.maximum(floor, np.clip(1.2-e, 0, 1)*.42)
    field = np.stack([np.round(floor*255), paving, sdb, np.clip(override, 0, 255)], -1).astype(np.uint8)

    # Keep-clear (regional trees, kerb cars and poles give way): rows of 32 m cells away from every road,
    # every walk strip, every lake.
    roadish = ndimage.binary_dilation(np.maximum(roads, city_band) > 0, iterations=6)
    keep = []
    for z in range(1846, 2740, 32):
        x, run = WINDOWS[0][0], None
        while x < -6640:
            cx, cz = x+16, z+16
            okc = R2.at(inpark, cx, cz) and not roadish[int((z-Z0)/2):int((z+32-Z0)/2), int((x-X0)/2):int((x+32-X0)/2)].any()
            if okc and run is None:
                run = x
            if (not okc or x+32 >= -6640) and run is not None:
                end = x+32 if okc else x
                keep.append([[run, z], [end, z], [end, z+32], [run, z+32]]); run = None
            x += 32
    for x in range(ISLAND['cx']-ISLAND['a'], ISLAND['cx']+ISLAND['a'], 32):
        for z in range(ISLAND['cz']-ISLAND['b'], ISLAND['cz']+ISLAND['b'], 32):
            if R2.at(island, x+16, z+16) and bilinear(raw, x+16, z+16) > 8 and not roadish[int((z-Z0)/2):int((z+32-Z0)/2), int((x-X0)/2):int((x+32-X0)/2)].any():
                keep.append([[x, z], [x+32, z], [x+32, z+32], [x, z+32]])
    for w in walks:
        pts = w['points']+(w['points'][:1] if w['closed'] else [])
        for i in range(0, len(pts)-1, 6):
            keep.append([[round(x, 2), round(z, 2)] for x, z in strip(pts[i:i+7], w['width']+3)])
    for lake in lakes:
        keep.append([[round(x, 2), round(z, 2)] for x, z in offset_ring(lake['ring'], 6)])

    # Arrivals: 27 m of straight dry run-out, clear of trunks, solids and roads.
    trunks = np.zeros((R2.h, R2.w), bool)
    for x, z, *_ in trees+[(x, z) for x, z in east_trees]:
        i, j = int((x-X0)/2), int((z-Z0)/2)
        if 0 <= i < R2.w and 0 <= j < R2.h:
            trunks[j, i] = True
    trunks = ndimage.binary_dilation(trunks, iterations=1)
    def runout_ok(x, z, dx, dz, dry=1.2, roads_ok=False):
        L = math.hypot(dx, dz); dx, dz = dx/L, dz/L
        for t in np.arange(-1, 28.5, .5):
            px, pz = x+dx*t, z+dz*t
            if bilinear(raw, px, pz) < dry or R2.at(trunks, px, pz) or R2.at(built, px, pz) or (not roads_ok and R2.at(roads, px, pz)):
                return False
        return True
    arrivals = []
    pts = centre; n = len(pts); best = None
    for k in range(n):
        for step in (1, -1):
            run, j = 0., k
            while run < 30:
                nxt = (j+step) % n; run += math.hypot(pts[nxt][0]-pts[j][0], pts[nxt][1]-pts[j][1]); j = nxt
            dx, dz = pts[j][0]-pts[k][0], pts[j][1]-pts[k][1]; L = math.hypot(dx, dz)
            line = [bilinear(raw, pts[k][0]+dx/L*t, pts[k][1]+dz/L*t) for t in np.arange(0, 28, .5)]
            if min(line) < 1.2 or max(line) > 4.4 or not runout_ok(pts[k][0], pts[k][1], dx, dz, roads_ok=True):
                continue
            score = min(line)+(3 if pts[k][1] > np.mean([p[1] for p in pts]) and dx > 0 else 0)
            if best is None or score > best[0]:
                best = (score, k, j)
    _, k, j = best
    arrivals.append(dict(id='spreckels-lake', name='Spreckels Lake', x=round(pts[k][0], 2), z=round(pts[k][1], 2), look=[round(pts[j][0], 2), round(pts[j][1], 2)]))
    # Polo Field: on the track's north straight, along it.
    ca, sa = math.cos(polo['angle']), math.sin(polo['angle'])
    for t in np.linspace(-.6, .6, 13):
        u, v = polo['a']*t, -(polo['b']-4.5)*math.sqrt(1-t*t*.9)
        x, z = polo['cx']+ca*u-sa*v, polo['cz']+sa*u+ca*v
        if runout_ok(x, z, ca, sa, dry=3):
            arrivals.append(dict(id='polo-field', name='Polo Field', x=round(x, 2), z=round(z, 2), look=[round(x+ca*30, 2), round(z+sa*30, 2)])); break
    # Stow Lake: on the outer shore's lawn, along the water.
    stow = max((l for l in lakes if l['name'].startswith('Stow Lake')), key=lambda l: l['area']); sp_ring = smooth_ring(offset_ring(stow['ring'], 6), 2.0, 4)
    for k in range(0, len(sp_ring), 3):
        a, b = sp_ring[k], sp_ring[(k+14) % len(sp_ring)]
        if runout_ok(a[0], a[1], b[0]-a[0], b[1]-a[1], dry=2.5):
            arrivals.append(dict(id='stow-lake', name='Stow Lake', x=round(a[0], 2), z=round(a[1], 2), look=[round(b[0], 2), round(b[1], 2)])); break
    # Murphy Windmill: far enough out that the chase camera frames the whole mill (sails reach 42 m), facing it.
    for ang, dist in ((a_, d_) for d_ in (75, 70, 65, 60) for a_ in np.arange(0, 2*math.pi, math.pi/18)):
        x, z = MURPHY[0]+math.cos(ang)*dist, MURPHY[1]+math.sin(ang)*dist
        if ok(x, z) or R2.at(inpark, x, z):
            if runout_ok(x, z, MURPHY[0]-x, MURPHY[1]-z, dry=3) and not R2.at(roads, x, z):
                arrivals.append(dict(id='murphy-windmill', name='Murphy Windmill', x=round(x, 2), z=round(z, 2), look=list(MURPHY))); break

    rnd = lambda r: [[round(x, 2), round(z, 2)] for x, z in r]
    for lake in lakes:
        lake['ring'] = rnd(lake['ring']); lake['holes'] = [rnd(h) for h in lake['holes']]
    header = dict(format='sf-gg-west', version=2, x0=X0, z0=Z0, w=W, h=H, cell=CELL, windows=WINDOWS,
                  lakes=lakes, walks=[{k: (rnd(v) if k == 'points' else v) for k, v in w.items()} for w in walks],
                  coping=dict(lake='Spreckels Lake', width=.5, rim=RIM), grades=grades, keep=keep, arrivals=arrivals,
                  polo=polo, paddock=rnd(paddock), necks=[[list(p) for p in n_] for n_ in NECKS], murphy=dict(x=MURPHY[0], z=MURPHY[1], ordinal=MURPHY_ORDINAL),
                  bollards=bollards, count=len(trees), drives=sorted(drives), carFree=sorted(car_free))
    tree_bytes = b''.join(struct.pack('<HHBBB', int(round(x-X0)), int(round(z-Z0)), int(hgt), s, seed) for x, z, hgt, s, seed in trees)
    report = dict(lakes=[(l['name'], l['level'], l['area'], len(l['ring']), len(l['holes'])) for l in lakes], grades=len(grades),
                  rows=len(rows), free=len(free), slack=worst, dropped=dropped, trees=len(trees), keep=len(keep), walks=[(w['id'], len(w['points'])) for w in walks],
                  entrances=entrances, arrivals=arrivals, polo=polo, bollards=len(bollards))
    return header, field.tobytes()+tree_bytes, report


def write_sfb1(header, payload):
    head = json.dumps(header, separators=(',', ':')).encode()
    head += b' '*((4-len(head) % 4) % 4)
    return b'SFB1'+struct.pack('<I', len(head))+head+payload


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--check', action='store_true'); args = ap.parse_args()
    header, payload, report = build()
    data = write_sfb1(header, payload)
    packed = gzip.compress(data, 9, mtime=0)
    if args.check:
        ok = OUT.read_bytes() == data and Path(str(OUT)+'.gz').read_bytes() == packed
        print('gg-west', 'ok' if ok else 'DIFFERS'); sys.exit(0 if ok else 1)
    OUT.write_bytes(data); Path(str(OUT)+'.gz').write_bytes(packed)
    print(json.dumps(report, default=str)[:6000]); print(len(data), len(packed))


if __name__ == '__main__':
    main()
