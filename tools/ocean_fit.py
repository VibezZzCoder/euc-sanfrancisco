"""Linear-programme refit of the Pacific edge on the shared native 8 m grid.

Every limit is a linear inequality on triangle gradients, so the fit is one LP
(HiGHS through SciPy) solved a few times with cutting planes for the banks:

* carriageway: 10 % along the highway, 4 % across;
* paved walks (greenway, esplanade strip, southern promenade): 8 % along,
  3 % across, on every triangle any part of the walk touches;
* mouth aprons: carriageway limits on the arm axis, 3 % across, and the
  gradient may change by at most 3 points between neighbouring facets
  (4 at Point Lobos), including the facet pair across the seam;
* sand and banks: slope at most the original slope plus 15 points (an
  inscribed octagon of the circular limit, so it is conservative).

Vertices under any street arm outward of its seam never move; wet vertices
stay wet and dry vertices stay dry. The objective is the least total change
from the previous shelf (carriageway vertices weigh more). A soft slack on
every limit reports, by place, anything the fixed streets make impossible.
"""
import numpy as np
from scipy.optimize import linprog
from scipy import sparse

from ocean_regions import (Regions, window, triangles, gradients, classify, arm_frame, LEVEL, LOOKOUT_ALONG, MILL_LEVEL, MILL_PATH, SLAB, FALL, SLAB_CLEAR, SEAT_RUN, SEAT_DROP, ENVELOPE, FLIGHT_ENVELOPE, FLIGHT_HALF, FLIGHT_D, FLIGHT_MARGIN, STAIRS, envelopes, line_crossings, facet_weights,
                           WALK_ALONG, WALK_ACROSS, ROAD_ALONG, ROAD_ACROSS, BANK_EXTRA, CHANGE, CHANGE_LOBOS)
from ocean_site import STEP

MARGIN = .0015          # solve inside the limits by this much (0.15 points)
OCT = np.cos(np.pi/8)
DIRS8 = [(np.cos(a), np.sin(a)) for a in np.arange(4)*np.pi/4]


def neighbours(tri, kind, nj, ni, j0, i0):
    """Pairs of triangles sharing an edge, as indices into tri."""
    n = nj*ni
    idx = lambda j, i: (j-j0)*ni+(i-i0)
    jj, ii = tri[:n, 0, 0], tri[:n, 0, 1]
    pairs = [np.stack([np.arange(n), np.arange(n)+n], 1)]           # NW-SE same cell (diagonal)
    up = jj > j0
    pairs.append(np.stack([np.arange(n)[up], idx(jj[up]-1, ii[up])+n], 1))   # NW top edge / SE of cell above
    left = ii > i0
    pairs.append(np.stack([np.arange(n)[left], idx(jj[left], ii[left]-1)+n], 1))
    return np.concatenate(pairs)


class Fit:
    def __init__(self, site, header, H1):
        self.site, self.header, self.H1 = site, header, H1
        self.R = Regions(site, header)
        self.j0, self.j1, self.i0, self.i1 = window(site)
        self.tri, self.kind = triangles(self.j0, self.j1, self.i0, self.i1)
        self.cl = classify(site, self.R, self.tri)
        w = site.grid['w']
        self.vid = self.tri[..., 0]*w+self.tri[..., 1]
        self.pairs = neighbours(self.tri, self.kind, self.j1-self.j0, self.i1-self.i0, self.j0, self.i0)

    def free_vertices(self, moved, extra=()):
        cl = self.cl
        routes = cl['carriageway'] | cl['greenway'] | cl['armwalk'] | cl['connector'] | cl['esplanade'] | cl['slab'] | cl['promenade'] | cl['apron'] | cl['lookout'] | cl['mill_plaza'] | cl['mill_path'] | cl['cliff_house']
        free = set(np.unique(self.vid[routes]).tolist()) | set(moved.tolist()) | set(extra)
        fixed = set(np.unique(self.vid[cl['arm_outside'] | cl['kept_street']]).tolist())
        # Beyond the window's ring nothing moves.
        g = self.site.grid
        j, i = np.divmod(np.array(sorted(free - fixed), dtype=np.int64), g['w'])
        ok = (j > self.j0) & (j < self.j1) & (i > self.i0) & (i < self.i1)
        return np.sort(j[ok]*g['w']+i[ok])

    def _flight_point(self, x, z, f, wall, xe, col, flat, A_rows, A_cols, A_vals, ub, tags):
        """g(x,z) <= (1-f)*slab(wall line) + f*g(toe) - margin; slab = g(edge) - FALL*SLAB."""
        terms = {}
        for k, w in facet_weights(self.site, x, z):
            terms[k] = terms.get(k, 0.)+w
        for k, w in facet_weights(self.site, xe, z):
            terms[k] = terms.get(k, 0.)-(1-f)*w
        for k, w in facet_weights(self.site, wall-FLIGHT_D, z):
            terms[k] = terms.get(k, 0.)-f*w
        if not any(k in col for k in terms):
            return
        r = len(ub)
        rhs = -FLIGHT_MARGIN-(1-f)*FALL*SLAB
        for vk, ck in terms.items():
            if abs(ck) < 1e-12:
                continue
            if vk in col:
                A_rows.append(r); A_cols.append(col[vk]); A_vals.append(ck)
            else:
                rhs -= ck*flat[vk]
        ub.append(rhs); tags.append(('flight-envelope', (float(x), float(z))))

    def solve(self, moved, rounds=8, log=print):
        extra = set()
        for grow in range(6):
            H, over = self._solve(moved, extra, rounds, log)
            if not len(over):
                break
            # A bank the fit cannot bring inside its limit has a vertex that is not
            # free: free it if it lies on the beach side of the town (never a street).
            add = set()
            site = self.site
            for t in over:
                for v in self.vid[t].tolist():
                    j, i = divmod(v, site.grid['w'])
                    x, z = site.vertex_xz(j, i)
                    if x <= site.centre(z)+site.half(z)+24 and v not in self.fixed:
                        add.add(v)
            add -= set(self.free.tolist())
            log(f'grow {grow}: {len(add)} vertices freed')
            if not add:
                break
            extra |= add
        return H

    def _solve(self, moved, extra, rounds, log):
        site, H1 = self.site, self.H1
        free = self.free_vertices(moved, extra)
        self.fixed = set(np.unique(self.vid[self.cl['arm_outside'] | self.cl['kept_street']]).tolist())
        col = {v: k for k, v in enumerate(free.tolist())}
        nfree = len(free)
        flat = H1.ravel()
        cl, tri, kind, vid = self.cl, self.tri, self.kind, self.vid
        tx, tz = cl['axis']
        relevant = np.isin(vid, free).any(1)
        rows_route = np.where(relevant & (cl['carriageway'] | cl['greenway'] | cl['armwalk'] | cl['connector'] |
                                          cl['esplanade'] | cl['slab'] | cl['promenade'] | cl['apron'] |
                                          cl['lookout'] | cl['mill_plaza'] | cl['mill_path']))[0]
        native = site.native
        g0x, g0z = gradients(native, tri, kind)
        bank_limit = np.hypot(g0x, g0z)+BANK_EXTRA
        sign = np.where(kind == 0, 1., -1.)

        def grad_terms(t):
            """Coefficients of gx and gz over the three vertices of triangle t."""
            s = sign[t]/STEP
            v = vid[t]
            return v, (-s, s, 0.), (-s, 0., s)

        # Constraint builders: rows of (vertex list, coeff list, upper bound) meaning sum(c*h) <= ub.
        A_rows, A_cols, A_vals, ub, tags = [], [], [], [], []

        def add(t, dx, dz, limit, tag):
            v, cx, cz = grad_terms(t)
            coeff = [dx*cx[k]+dz*cz[k] for k in range(3)]
            for sgn in (1., -1.):
                r = len(ub)
                rhs = limit
                for vk, ck in zip(v, coeff):
                    if ck == 0:
                        continue
                    if vk in col:
                        A_rows.append(r); A_cols.append(col[vk]); A_vals.append(sgn*ck)
                    else:
                        rhs -= sgn*ck*flat[vk]
                ub.append(rhs); tags.append((tag, t))

        def add_change(t1, t2, dx, dz, limit, tag):
            v1, cx1, cz1 = grad_terms(t1)
            v2, cx2, cz2 = grad_terms(t2)
            terms = {}
            for v, cx, cz, s in ((v1, cx1, cz1, 1.), (v2, cx2, cz2, -1.)):
                for k in range(3):
                    terms[v[k]] = terms.get(v[k], 0.)+s*(dx*cx[k]+dz*cz[k])
            for sgn in (1., -1.):
                r = len(ub)
                rhs = limit
                for vk, ck in terms.items():
                    if abs(ck) < 1e-12:
                        continue
                    if vk in col:
                        A_rows.append(r); A_cols.append(col[vk]); A_vals.append(sgn*ck)
                    else:
                        rhs -= sgn*ck*flat[vk]
                ub.append(rhs); tags.append((tag, (t1, t2)))

        arms = self.R.arms
        cxs, czs = cl['centroid']
        for t in rows_route:
            a, b = tx[t], tz[t]
            if cl['carriageway'][t]:
                add(t, a, b, ROAD_ALONG-MARGIN, 'road-along')
                add(t, -b, a, ROAD_ACROSS-MARGIN, 'road-across')
            if cl['greenway'][t] or cl['esplanade'][t] or cl['promenade'][t]:
                add(t, a, b, WALK_ALONG-MARGIN, 'walk-along')
                add(t, -b, a, WALK_ACROSS-MARGIN, 'walk-across')
            if cl['lookout'][t]:
                # Its east edge is Point Lobos Avenue's surveyed sidewalk, falling about
                # 4 % north to south: level across, the avenue's fall along.
                add(t, 0., 1., LOOKOUT_ALONG-MARGIN, 'lookout-along')
                add(t, 1., 0., WALK_ACROSS-MARGIN, 'lookout-across')
            if cl['mill_plaza'][t]:
                for dx, dz in DIRS8:
                    add(t, dx, dz, MILL_LEVEL*OCT-MARGIN, 'level')
            if cl['mill_path'][t]:
                (ax, az), (bx, bz), _ = MILL_PATH
                L = np.hypot(bx-ax, bz-az)
                add(t, (bx-ax)/L, (bz-az)/L, WALK_ALONG-MARGIN, 'walk-along')
                add(t, -(bz-az)/L, (bx-ax)/L, WALK_ACROSS-MARGIN, 'walk-across')
            if cl['connector'][t]:
                arm = min(arms, key=lambda m: np.hypot(cxs[t]-m['seam'][0], czs[t]-m['seam'][1]))
                ux, uz = arm['inward']
                add(t, ux, uz, WALK_ALONG-MARGIN, 'walk-along')
                add(t, -uz, ux, WALK_ACROSS-MARGIN, 'walk-across')
            if cl['apron'][t] or cl['armwalk'][t]:
                arm = min(arms, key=lambda m: np.hypot(cxs[t]-m['seam'][0], czs[t]-m['seam'][1]))
                ux, uz = arm['inward']
                add(t, ux, uz, (WALK_ALONG if cl['armwalk'][t] else ROAD_ALONG)-MARGIN, 'apron-along')
                across = ROAD_ACROSS if arm['lobos'] and not cl['armwalk'][t] else WALK_ACROSS
                add(t, -uz, ux, across-MARGIN, 'apron-across')
        # Facet-gradient change across every shared edge touching an apron.
        ap = cl['apron']
        seam = cl['apron_seam']
        for t1, t2 in self.pairs:
            if not ((ap[t1] or ap[t2]) and seam[t1] and seam[t2]) or not (relevant[t1] or relevant[t2]):
                continue
            t = t1 if ap[t1] else t2
            arm = min(arms, key=lambda m: np.hypot(cxs[t]-m['seam'][0], czs[t]-m['seam'][1]))
            lim = (CHANGE_LOBOS if arm['lobos'] else CHANGE)-MARGIN
            ux, uz = arm['inward']
            add_change(t1, t2, ux, uz, lim, 'apron-change-along')
            add_change(t1, t2, -uz, ux, lim, 'apron-change-across')
        # Under the esplanade slab: every vertex of a triangle under it lies SLAB_CLEAR
        # below the slab, whose height is the ground at its inland edge falling FALL
        # toward the sea; across the edge itself the ground rises inland.
        g = site.grid
        under = np.unique(vid[cl['slab'] & relevant])
        for v in under.tolist():
            j, i = divmod(v, g['w'])
            xv, zv = site.vertex_xz(j, i)
            wall = float(self.R.wall(np.array(zv)))
            xe = wall+SLAB
            if xv > xe-1e-6:
                continue
            if xv < wall-SEAT_RUN:
                continue
            # Under the slab: FALL toward the sea, and never above the top tread at the wall
            # line (checked there by the line points below); behind the seat face: the
            # staircase level of the interval the vertex lies in.
            if xv >= wall:
                below = FALL*(xe-xv)+SLAB_CLEAR
            else:
                u = wall-xv
                if any(abs(zv-Z) < FLIGHT_HALF for Z in STAIRS):
                    f = [f for o, f in FLIGHT_ENVELOPE if o <= u+1e-9][-1]
                    self._flight_point(xv, zv, f, wall, xe, col, flat, A_rows, A_cols, A_vals, ub, tags)
                    continue
                below = FALL*SLAB+[d for o, d in ENVELOPE if o <= u+1e-9][-1]
            u, w_ = (xe-g['x0'])/STEP, (zv-g['z0'])/STEP
            ii, jj = int(np.floor(u)), int(np.floor(w_))
            a, b = u-ii, w_-jj
            k = jj*g['w']+ii
            corners = ([(k, 1-a-b), (k+1, a), (k+g['w'], b)] if a+b <= 1 else
                       [(k+g['w']+1, a+b-1), (k+g['w'], 1-a), (k+1, 1-b)])
            terms = {v: 1.}
            for kk, wk in corners:
                terms[kk] = terms.get(kk, 0.)-wk
            r = len(ub)
            rhs = -below
            for vk, ck in terms.items():
                if abs(ck) < 1e-12:
                    continue
                if vk in col:
                    A_rows.append(r); A_cols.append(col[vk]); A_vals.append(ck)
                else:
                    rhs -= ck*flat[vk]
            ub.append(rhs); tags.append(('under-slab', int(v)))
        # The staircase envelope at every point where its lines cross a facet edge.
        freeset = set(col)
        for offset, depth, z0, z1, kind in envelopes():
            lx, lz = line_crossings(site, self.R, offset, z0, z1)
            for xp, zp in zip(lx, lz):
                xe = float(self.R.wall(np.array(zp)))+SLAB
                if kind == 'flight':
                    self._flight_point(xp, zp, depth, xe-SLAB, xe, col, flat, A_rows, A_cols, A_vals, ub, tags)
                    continue
                terms = {}
                for kk, wk in facet_weights(site, xp, zp):
                    terms[kk] = terms.get(kk, 0.)+wk
                for kk, wk in facet_weights(site, xe, zp):
                    terms[kk] = terms.get(kk, 0.)-wk
                if not any(kk in freeset for kk in terms):
                    continue
                r = len(ub)
                rhs = -FALL*SLAB-depth
                for vk, ck in terms.items():
                    if abs(ck) < 1e-12:
                        continue
                    if vk in col:
                        A_rows.append(r); A_cols.append(col[vk]); A_vals.append(ck)
                    else:
                        rhs -= ck*flat[vk]
                ub.append(rhs); tags.append(('seat-envelope', (float(xp), float(zp))))
        for t in np.where(relevant & cl['slab_edge'])[0]:
            a_, b_ = tx[t], tz[t]
            # (-b, a) points out to sea: the ground must fall that way by 1 %.
            v, cx_, cz_ = grad_terms(t)
            coeff = [-b_*cx_[k]+a_*cz_[k] for k in range(3)]
            r = len(ub)
            rhs = -.01
            for vk, ck in zip(v, coeff):
                if ck == 0:
                    continue
                if vk in col:
                    A_rows.append(r); A_cols.append(col[vk]); A_vals.append(ck)
                else:
                    rhs -= ck*flat[vk]
            ub.append(rhs); tags.append(('edge-fall', int(t)))
        nroute = len(ub)
        bank_set = set()
        others = np.where(relevant & ~(cl['carriageway'] | cl['greenway'] | cl['armwalk'] | cl['connector'] | cl['esplanade'] |
                                       (cl['slab'] & ~cl['slab_exposed']) |
                                       cl['lookout'] | cl['mill_plaza'] | cl['mill_path'] | cl['cliff_house'] |
                                       cl['promenade'] | cl['apron']))[0]
        # Start with the banks already near or over their limit.
        g1x, g1z = gradients(H1, tri, kind)
        start = others[np.hypot(g1x[others], g1z[others]) > .7*bank_limit[others]]

        def add_bank(ts):
            for t in ts:
                if t in bank_set:
                    continue
                bank_set.add(t)
                # A slab triangle's exposed part beside the seats or a flight's toe: the
                # same cap, but yielding first where it meets the treads' envelope, the
                # under-slab clearance or a walk (cheaper slack below).
                tag = 'bank-exposed' if cl['slab_exposed'][t] else 'bank'
                for dx, dz in DIRS8:
                    add(t, dx, dz, bank_limit[t]*OCT-MARGIN, tag)

        add_bank(start.tolist())
        # Wet/dry: a vertex drawn as sea stays at or below its height; a dry one stays dry.
        lower = np.full(nfree, -np.inf)
        upper = np.full(nfree, np.inf)
        h1f = flat[free]
        # Sea is what the native survey has at sea level. The mask's two stale
        # inland water cells beside Lincoln were dug out as a pool by the
        # previous fit: they are beach sand now (no class changes in the mask).
        wet = (h1f <= site.water+.05) & (site.native.ravel()[free] <= site.water+.05)
        upper[wet] = h1f[wet]
        lower[~wet] = site.water+.12
        weight = np.ones(nfree)
        j, i = np.divmod(free, site.grid['w'])
        xv, zv = site.vertex_xz(j, i)
        weight[self.R.carriageway(xv, zv)] = 4.
        # Walks keep their surveyed shelf: the fit moves sand, not paths.
        walks = np.unique(vid[cl['greenway'] | cl['armwalk'] | cl['connector'] | cl['esplanade'] | cl['lookout'] | cl['mill_path']])
        weight[np.isin(free, walks)] = 20.

        result = None
        for rnd in range(rounds):
            m = len(ub)
            # Variables: h (nfree), e+ e- (nfree each), slack (m)
            A = sparse.coo_matrix((A_vals, (A_rows, A_cols)), shape=(m, nfree)).tocsr()
            I = sparse.identity(nfree, format='csr')
            # h - e+ + e- = h1  ->  as two inequalities is wasteful; use equality.
            Aeq = sparse.hstack([I, -I, I, sparse.csr_matrix((nfree, m))], format='csr')
            beq = h1f
            Aub = sparse.hstack([A, sparse.csr_matrix((m, 2*nfree)), -sparse.identity(m, format='csr')], format='csr')
            cost = np.array([20. if tags[k][0] == 'bank-exposed' else 500. for k in range(m)])
            c = np.concatenate([np.zeros(nfree), weight, weight, cost])
            bounds = np.concatenate([np.stack([lower, upper], 1),
                                     np.tile([0, np.inf], (2*nfree, 1)), np.tile([0, np.inf], (m, 1))])
            res = linprog(c, A_ub=Aub, b_ub=np.array(ub), A_eq=Aeq, b_eq=beq, bounds=bounds,
                          method='highs', options=dict(presolve=True))
            if res.status != 0:
                raise RuntimeError(res.message)
            result = res.x[:nfree]
            H = H1.copy()
            H.ravel()[free] = result
            gx, gz = gradients(H, tri, kind)
            over = others[np.hypot(gx[others], gz[others]) > bank_limit[others]-1e-4]
            new = [t for t in over.tolist() if t not in bank_set]
            slack = res.x[3*nfree:]
            log(f'round {rnd}: rows {m} (route {nroute}), free {nfree}, banks over {len(over)} new {len(new)}, '
                f'slack>1mm {(slack > 1e-3).sum()}, change max {np.abs(result-h1f).max():.3f} m')
            if not new:
                break
            # Widen: add the violators and their neighbours.
            add_bank(new)
        self.free, self.H = free, H
        self.slack = [(tags[k], slack[k]) for k in np.where(slack > 5e-4)[0]]
        over = [tags[k][1] for k in np.where(slack > 5e-4)[0] if tags[k][0] in ('bank', 'bank-exposed')]
        return H, np.unique(over).astype(int)
