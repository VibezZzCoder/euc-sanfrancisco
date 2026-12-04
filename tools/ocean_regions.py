"""Surface classes of the Pacific edge on the native 8 m triangles.

Each triangle is classified by points sampled over its interior and edges; a
triangle that carries several surfaces gets every limit that applies to them.
The same definitions drive the runtime drawing (js/sf-ocean.js) and the fit.
"""
import numpy as np

from ocean_site import STEP

# Barycentric sample pattern: vertices, edge points and interior points.
_B = np.array([(a/6, b/6) for a in range(7) for b in range(7-a)])

WALK_ALONG, WALK_ACROSS = .08, .03
ROAD_ALONG, ROAD_ACROSS = .10, .04
BANK_EXTRA = .15
CHANGE = .03            # apron facet-gradient change, points per metre / 100
CHANGE_LOBOS = .04

ESPLANADE = (1430, 2560)
# The Cliff House lookout: a level paved plaza on the terrace between Point Lobos Avenue's
# west sidewalk (outer edge x -9836.2) and the Cliff House's east front.
LOOKOUT = (-9852.0, -9840.0, 1112.0, 1136.0)
LEVEL = .025
LOOKOUT_ALONG = .06
# The Dutch Windmill: a paved plaza on its north half and the arrival path from the north.
MILL = (-9456.1, 2028.3)
MILL_PLAZA = (6.6, 9.0)
MILL_LEVEL = .06   # the mill stands in a hollow at the foot of a lawn rising 12 % east
MILL_PATH = ((-9463.0, 1957.0), (-9458.6, 2019.4), 1.6)
# Under the Cliff House and its lower floors: covered by the building (no bank limit).
CLIFF_HOUSE = (-9884.0, -9852.0, 1092.0, 1134.0)
# Streets that stay on the survey near these: Point Lobos Avenue by the Cliff House (half
# outer width 10.7 m) and the windmill's access road (7.2 m).
KEEP_STREETS = ((((-9822.6, 1135.17), (-9825.43, 1121.93), (-9825.84, 1113.5), (-9824.3, 1104.56),
                  (-9821.55, 1097.79), (-9814.79, 1089.43)), 10.9),
                ((((-9464.5, 2073.3), (-9454.0, 2052.4), (-9458.9, 2045.5), (-9463.0, 2033.8))), 8.5))
GREEN_IN, GREEN_OUT = 2.0, 5.9   # greenway paving east of the carriageway edge
# A single crossing's seam lies one native cell (8 m) beyond the greenway, so no
# triangle carrying the greenway shares a vertex with the fixed street.
SEAM_EAST = 14.0
GREEN_NORTH = 1345.0
CROSS_GAP, CROSS_WIDTH = .4, 3.
# The esplanade's coping is a slab from the wall line to SLAB m inland, falling FALL toward
# the sea; its inland edge is flush with the ground, which lies under it everywhere else.
SLAB, FALL, SLAB_CLEAR = 12.0, .005, .015
# Behind the seat face: the ground lies under the line from the wall top down SEAT_DROP
# over SEAT_RUN seaward (the seats' and the flights' own slope).
SEAT_RUN, SEAT_DROP = 4.11, 1.4
# The seats' staircase (parapet .31 m, five seats of .76 m by .28 m): (offset seaward of
# the wall line, depth below the slab's wall-line level that the ground must keep from
# there to the next line). Flights (risers of at least .155 m over 4.11 m) sit above it.
ENVELOPE = [(0.0, .19), (.31, .31), (1.07, .59), (1.83, .87), (2.59, 1.15), (3.35, 1.43), (4.11, 1.43)]
# A flight: FLIGHT_N risers over FLIGHT_D m to the sand, each at least SEAT_DROP/FLIGHT_N
# (deeper if the sand at the toe is lower). Its envelope: below the next tread.
# Drifted sand may lie over the two lowest seats (as it does along the real wall): at
# their lines the ground may rise to the third seat's level. Flights' treads stay clear.
SEAT_BURY = .87
FLIGHT_D, FLIGHT_N, FLIGHT_HALF = 4.11, 9, 4.0
# Line k (offset FLIGHT_D*k/FLIGHT_N) bounds tread k+1: the ground lies below the share
# (k+1)/FLIGHT_N of the way from the slab's wall-line level down to the sand at the toe
# (by FLIGHT_MARGIN); the sand at the toe lies SEAT_DROP+.03 below the slab at least.
FLIGHT_MARGIN = .008
FLIGHT_ENVELOPE = [(FLIGHT_D*k/FLIGHT_N, (k+1)/FLIGHT_N) for k in range(FLIGHT_N)]   # highway crossing band beside a single street's right kerb line
STAIRS = (1515, 1750, 1929, 2030, 2350)


def window(site, x0=-10104, x1=-9040, z0=1072, z1=6000):
    g = site.grid
    i0, i1 = int((x0-g['x0'])//STEP), int((x1-g['x0'])//STEP)
    j0, j1 = int((z0-g['z0'])//STEP), int((z1-g['z0'])//STEP)
    return j0, j1, i0, i1


def arms(header):
    out = []
    for index, m in enumerate(header['mouths']):
        for a in m.get('arms') or [m]:
            out.append(dict(a, mouth=index, split=bool(m.get('arms')), lobos=index == 0))
    return out


def arm_frame(arm, x, z):
    (cx, cz), (ux, uz) = arm['seam'], arm['inward']
    t = (x-cx)*ux+(z-cz)*uz
    s = -(x-cx)*uz+(z-cz)*ux
    return t, s


class Regions:
    """Membership tests over arrays of world points."""

    def __init__(self, site, header):
        self.site = site
        self.arms = arms(header)
        self.z_first, self.z_last = site.rz[0], site.rz[-1]

    def in_rows(self, z):
        return (z >= self.z_first) & (z <= self.z_last)

    def arm_zone(self, x, z, before=-2., after=None, pad=2.):
        hit = np.zeros(np.shape(x), bool)
        for a in self.arms:
            t, s = arm_frame(a, x, z)
            end = after if after is not None else (a['length']+4)
            hit |= (t >= before) & (t <= end) & (s >= -a['left']-pad) & (s <= a['right']+pad)
        return hit

    def carriageway(self, x, z):
        c, h = self.site.centre(z), self.site.half(z)
        return self.in_rows(z) & (np.abs(x-c) <= h)

    def crossing_gap(self, x, z):
        """Where the greenway is a street crossing: a single arm's carriageway,
        the whole width of a street-drawn (split) arm."""
        hit = np.zeros(np.shape(x), bool)
        for a in self.arms:
            t, s = arm_frame(a, x, z)
            if a.get('single'):
                l, r = a['curb']
                hit |= (t >= -2) & (t <= a['length']+4) & (s >= -l-.3) & (s <= r+.3)
            else:
                # A street-drawn junction: its whole fixed section and its apron.
                hit |= (t >= -66) & (t <= a['length']+4) & (s >= -a['left']-3) & (s <= a['right']+3)
        return hit

    def greenway(self, x, z):
        c, h = self.site.centre(z), self.site.half(z)
        # North of GREEN_NORTH the highway climbs to the Point Lobos crossing, where
        # the greenway ends at the crossing's apron.
        return (z >= GREEN_NORTH) & self.in_rows(z) & (x >= c+h+GREEN_IN) & (x <= c+h+5.9) & ~self.crossing_gap(x, z)

    def armwalk(self, x, z):
        """A single arm's sidewalks, continued on site ground to the greenway."""
        hit = np.zeros(np.shape(x), bool)
        for a in self.arms:
            if not a.get('single'):
                continue
            t, s = arm_frame(a, x, z)
            cl, cr = a['curb']
            c, h = self.site.centre(z), self.site.half(z)
            hit |= (t >= 0) & (x >= c+h+GREEN_IN) & (((s >= -a['left']) & (s <= -cl)) | ((s >= cr) & (s <= a['right'])))
        return hit

    def connector(self, x, z):
        """Paved walk from each single crossing's west end to the esplanade top."""
        hit = np.zeros(np.shape(x), bool)
        c, h = self.site.centre(z), self.site.half(z)
        w = self.wall(z)
        for a in self.arms:
            if not a.get('single'):
                continue
            t, s = arm_frame(a, x, z)
            s0 = a['curb'][1]+CROSS_GAP
            hit |= (s >= s0) & (s <= s0+CROSS_WIDTH) & (x >= w+SLAB) & (x <= c-h)
        return hit

    def wall(self, z):
        return self.site.centre(z)-self.site.half(z)-38

    def esplanade(self, x, z):
        """The walk that meets the slab's inland edge."""
        w = self.wall(z)
        return (z > ESPLANADE[0]) & (z < ESPLANADE[1]) & (x >= w+SLAB) & (x <= w+SLAB+4)

    def slab(self, x, z):
        w = self.wall(z)
        return (z > ESPLANADE[0]-1) & (z < ESPLANADE[1]+1) & (x >= w-SEAT_RUN-.3) & (x <= w+SLAB)

    def slab_edge(self, x, z):
        """Per triangle (rows of samples): the slab's inland edge line passes through it."""
        f = x-self.wall(z)-SLAB
        inside = (z > ESPLANADE[0]) & (z < ESPLANADE[1])
        return (inside & (f <= 0)).any(1, keepdims=True) & (inside & (f >= 0)).any(1, keepdims=True)

    def promenade(self, x, z):
        """Retired: the first round's painted strip on the sand south of the
        esplanade. The closed carriageways are the promenade (Sunset Dunes) and
        the inland greenway is the real path."""
        return np.zeros(np.shape(x), bool)

    def lookout(self, x, z):
        x0, x1, z0, z1 = LOOKOUT
        e = .05   # strictly inside: a triangle that only touches the border is not plaza
        return (x > x0+e) & (x < x1-e) & (z > z0+e) & (z < z1-e)

    def mill_plaza(self, x, z):
        # The north half-ring exactly as drawn and registered: 14 chord sectors, angles 0..π,
        # point = (mill x + r cos a, mill z - r sin a) (js/sf-ocean-plan.js millRingPoint).
        import shapely
        from shapely.geometry import Polygon
        if not hasattr(self, '_ring'):
            pt = lambda r, a: (MILL[0]+np.cos(a)*r, MILL[1]-np.sin(a)*r)
            n = 14
            self._ring = Polygon([pt(MILL_PLAZA[1], np.pi*i/n) for i in range(n+1)] + [pt(MILL_PLAZA[0], np.pi*i/n) for i in range(n, -1, -1)])
        return shapely.contains_xy(self._ring, x, z)

    def mill_path(self, x, z):
        (ax, az), (bx, bz), half = MILL_PATH
        dx, dz = bx-ax, bz-az
        t = ((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz)
        d = np.abs((x-ax)*dz-(z-az)*dx)/np.hypot(dx, dz)
        return (t >= 0) & (t <= 1) & (d <= half)

    def cliff_house(self, x, z):
        x0, x1, z0, z1 = CLIFF_HOUSE
        return (x >= x0) & (x <= x1) & (z >= z0) & (z <= z1)

    def kept_street(self, x, z):
        hit = np.zeros(np.shape(x), bool)
        for line, r in KEEP_STREETS:
            for (ax, az), (bx, bz) in zip(line[:-1], line[1:]):
                dx, dz = bx-ax, bz-az
                t = np.clip(((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz), 0, 1)
                hit |= np.hypot(x-ax-t*dx, z-az-t*dz) <= r
        return hit

    def apron(self, x, z):
        return self.arm_zone(x, z, before=0., after=None, pad=0.)

    def arm_outside(self, x, z, reach=40.):
        """Street-owned surface outward of each seam: never refitted."""
        hit = np.zeros(np.shape(x), bool)
        for a in self.arms:
            t, s = arm_frame(a, x, z)
            back = 64. if a['split'] else reach
            hit |= (t < 0) & (t >= -back) & (s >= -a['left']-.05) & (s <= a['right']+.05)
        return hit


def triangles(j0, j1, i0, i1):
    """Vertex (j, i) triples and gradient stencils for every triangle in the window.

    NW: (j,i) (j,i+1) (j+1,i): gx=(h[j,i+1]-h[j,i])/8, gz=(h[j+1,i]-h[j,i])/8.
    SE: (j+1,i+1) (j+1,i) (j,i+1): gx=(h[j+1,i+1]-h[j+1,i])/8, gz=(h[j+1,i+1]-h[j,i+1])/8.
    """
    jj, ii = np.meshgrid(np.arange(j0, j1), np.arange(i0, i1), indexing='ij')
    jj, ii = jj.ravel(), ii.ravel()
    nw = np.stack([np.stack([jj, ii], 1), np.stack([jj, ii+1], 1), np.stack([jj+1, ii], 1)], 1)
    se = np.stack([np.stack([jj+1, ii+1], 1), np.stack([jj+1, ii], 1), np.stack([jj, ii+1], 1)], 1)
    tri = np.concatenate([nw, se])          # (n, 3, 2)
    kind = np.concatenate([np.zeros(len(jj), int), np.ones(len(jj), int)])
    # gx = (h[p1]-h[p0])/8 for NW; (h[p0]-h[p1])/8 for SE. gz = (h[p2]-h[p0])/8 NW; (h[p0]-h[p2])/8 SE.
    return tri, kind


def gradients(H, tri, kind):
    h = H[tri[..., 0], tri[..., 1]]
    sign = np.where(kind == 0, 1., -1.)
    gx = sign*(h[:, 1]-h[:, 0])/STEP
    gz = sign*(h[:, 2]-h[:, 0])/STEP
    return gx, gz


def sample_points(site, tri):
    x0, z0 = site.vertex_xz(tri[..., 0], tri[..., 1])
    # p = v0 + a*(v1-v0) + b*(v2-v0)
    a, b = _B[:, 0], _B[:, 1]
    x = x0[:, :1]+a*(x0[:, 1:2]-x0[:, :1])+b*(x0[:, 2:3]-x0[:, :1])
    z = z0[:, :1]+a*(z0[:, 1:2]-z0[:, :1])+b*(z0[:, 2:3]-z0[:, :1])
    return x, z


def slab_footprint(site, regions):
    """The drawn slab and seats exactly (shapely polygon): from the wall's first to its
    last station (the highway rows inside ESPLANADE, js/sf-ocean-esplanade.js), SLAB
    inland of the wall line to SEAT_RUN seaward of it."""
    from shapely.geometry import Polygon
    rz = site.rz[(site.rz > ESPLANADE[0]) & (site.rz < ESPLANADE[1])]
    z0, z1 = float(rz.min()), float(rz.max())
    zs = np.unique(np.concatenate([rz, np.arange(z0, z1, .5), [z1]]))
    w = regions.wall(zs)
    ring = [(float(a)+SLAB, float(b)) for a, b in zip(w, zs)]+[(float(a)-SEAT_RUN, float(b)) for a, b in zip(w[::-1], zs[::-1])]
    return Polygon(ring), (z0, z1)


def exposed_area(site, regions, tri, mask):
    """Per triangle in mask: its area outside the slab footprint (m², exact clipping)."""
    from shapely.geometry import Polygon
    foot, _ = slab_footprint(site, regions)
    from shapely.geometry import box
    foot = foot.union(box(CLIFF_HOUSE[0], CLIFF_HOUSE[2], CLIFF_HOUSE[1], CLIFF_HOUSE[3]))
    x0, z0 = site.vertex_xz(tri[..., 0], tri[..., 1])
    out = np.zeros(len(tri))
    for t in np.where(mask)[0]:
        poly = Polygon(list(zip(x0[t].tolist(), z0[t].tolist())))
        out[t] = poly.difference(foot).area
    return out


def classify(site, regions, tri):
    x, z = sample_points(site, tri)
    out = {}
    for name in ['carriageway', 'greenway', 'armwalk', 'connector', 'esplanade', 'slab', 'slab_edge', 'promenade', 'apron', 'arm_outside', 'lookout', 'mill_plaza', 'mill_path', 'kept_street', 'cliff_house']:
        out[name] = getattr(regions, name)(x, z).any(1)
    # A slab triangle with any part outside the drawn slab and seats is a bank there:
    # its (planar) slope is capped like any bank's. Only wholly covered ones are exempt.
    out['slab_exposed'] = out['slab'] & (exposed_area(site, regions, tri, out['slab']) > 1e-4)
    cx, cz = x.mean(1), z.mean(1)
    out['centroid'] = (cx, cz)
    # Facets inside an arm's width from 8 m outward of its seam to its apron end:
    # the pairs whose facet-gradient change is limited.
    out['apron_seam'] = regions.arm_zone(x, z, before=-8., after=None, pad=0.).any(1)
    # Axis of the local route for along/across limits.
    tx, tz = site.tangent(cz)
    out['axis'] = (tx, tz)
    return out


def line_crossings(site, regions, offset, z0=None, z1=None):
    """Points where the line x = wall(z) - offset crosses a native facet edge, plus the
    highway rows, over the esplanade (or z0..z1): (x, z) arrays."""
    lo, hi = (ESPLANADE if z0 is None else (z0, z1))
    zs = site.rz[(site.rz > lo) & (site.rz < hi)]
    zs = np.unique(np.concatenate([[lo+1e-6] if z0 is not None else [], zs, [hi-1e-6] if z0 is not None else []]))
    g = site.grid
    xs_out, zs_out = [], []
    for za, zb in zip(zs[:-1], zs[1:]):
        xa, xb = float(regions.wall(np.array(za)))-offset, float(regions.wall(np.array(zb)))-offset
        ts = [0.]
        for f in (lambda x, z: (x-g['x0'])/STEP, lambda x, z: (z-g['z0'])/STEP,
                  lambda x, z: (x-g['x0'])/STEP+(z-g['z0'])/STEP):
            f0, f1 = f(xa, za), f(xb, zb)
            lo, hi = min(f0, f1), max(f0, f1)
            for k in range(int(np.ceil(lo)), int(np.floor(hi))+1):
                t = (k-f0)/(f1-f0) if f1 != f0 else 0
                if 0 < t < 1:
                    ts.append(t)
        for t in sorted(ts):
            xs_out.append(xa+(xb-xa)*t); zs_out.append(za+(zb-za)*t)
    xs_out.append(xa+0.); zs_out.append(zb+0.)
    xs_out[-1] = float(regions.wall(np.array(zs[-1])))-offset
    return np.array(xs_out), np.array(zs_out)


def facet_weights(site, x, z):
    """Vertex ids and weights of the facet interpolation at (x, z)."""
    g = site.grid
    u, v = (x-g['x0'])/STEP, (z-g['z0'])/STEP
    i, j = int(np.floor(u)), int(np.floor(v))
    a, b = u-i, v-j
    k = j*g['w']+i
    if a+b <= 1:
        return [(k, 1-a-b), (k+1, a), (k+g['w'], b)]
    return [(k+g['w']+1, a+b-1), (k+g['w'], 1-a), (k+1, 1-b)]


def envelopes():
    """(offset, depth, z0, z1, kind): the seats' lines outside the flights, the flights' lines."""
    out = []
    edges = [ESPLANADE[0]]
    for Z in STAIRS:
        edges += [Z-FLIGHT_HALF, Z+FLIGHT_HALF]
    edges.append(ESPLANADE[1])
    for a, b in zip(edges[0::2], edges[1::2]):
        # (only the bays' seats; a flight's toe line below keeps its full depth)
        out += [(o, min(d, SEAT_BURY) if o >= 2.5 else d, a, b, 'seats') for o, d in ENVELOPE]
    for Z in STAIRS:
        out += [(o, f, Z-FLIGHT_HALF, Z+FLIGHT_HALF, 'flight') for o, f in FLIGHT_ENVELOPE]
        out.append((FLIGHT_D, SEAT_DROP+.03, Z-FLIGHT_HALF, Z+FLIGHT_HALF, 'seats'))
    return out
