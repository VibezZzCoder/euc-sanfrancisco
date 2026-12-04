"""Fit accessible paving to existing survey facets without overlaying terrain.

Requires NumPy, SciPy and Shapely. Each walk's buffered width, including its
round ends, constrains every facet it touches. The collar limit is imposed on
the resulting gradient, not on the height difference between two surveys.
"""
import gzip
import json
import math
import struct
import sys
from pathlib import Path

import numpy as np
from scipy.optimize import linprog
from scipy.sparse import coo_matrix
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[1]
source = (ROOT / 'js/sf-hills-plan.js').read_text()
plan = json.loads(source.split('hillsPlan = ')[1].split(';')[0])


def grid(name, dtype):
    raw = (ROOT / 'data' / name).read_bytes()
    size = struct.unpack_from('<I', raw, 4)[0]
    return json.loads(raw[8:8 + size]), np.frombuffer(raw, dtype, offset=8 + size)


header, coarse = grid('light-terrain.bin', '<f4')
city = header['city']
alamo, fine = grid('region/streets-alamo.bin', '<u2')


def native(x, z, full):
    """The same anti-diagonal and edge blend as streetElevation in the game."""
    i, dx = divmod(x - city['x0'], 8)
    j, dz = divmod(z - city['z0'], 8)
    u, v = dx / 8, dz / 8
    w = city['w']
    k = i + j * w
    if u + v <= 1:
        y = coarse[k] + (coarse[k+1] - coarse[k])*u + (coarse[k+w] - coarse[k])*v
    else:
        opposite = coarse[k+w+1]
        y = opposite - (opposite - coarse[k+w])*(1-u) - (opposite - coarse[k+1])*(1-v)
    if full:
        i = (x - alamo['originX']) // 4
        j = (z - alamo['originZ']) // 4
        margin = min(i, j, alamo['w']-1-i, alamo['h']-1-j)
        blend = max(0, min(1, margin/4))
        if blend:
            local = alamo['minH'] + fine[i+j*alamo['w']] * alamo['scale']
            y += (local-y) * blend*blend*(3-2*blend)
    return float(y)


def paving(site):
    for path in site['walks']:
        for a, b in zip(path, path[1:]):
            line = LineString([a, b])
            dx, dz = (b[0] - a[0])/line.length, (b[1] - a[1])/line.length
            yield line.buffer(1.82), [(dx, dz, .079), (-dz, dx, .029)]
    for x, z, r in site.get('bays', []):
        yield Point(x, z).buffer(r + .3), [(1, 0, .029), (0, 1, .029)]
    rectangles = list(site['courts'])
    if 'play' in site:
        rectangles.append(site['play'])
    for x, z, w, d in rectangles:
        yield box(x-w/2, z-d/2, x+w/2, z+d/2), [(1, 0, 0), (0, 1, 0)]


def fit(name, site, full):
    step = 4 if full else 8
    ring = unary_union([Polygon(site['ring'])] + [Polygon(a) for a in site.get('aprons', [])])
    paths = list(paving(site))
    x0, z0, x1, z1 = ring.bounds
    ox, oz = (alamo['originX'], alamo['originZ']) if full else (city['x0'], city['z0'])
    xs = range(ox+step*math.floor((x0-ox)/step)-step, math.ceil(x1)+2*step, step)
    zs = range(oz+step*math.floor((z0-oz)/step)-step, math.ceil(z1)+2*step, step)
    points = [(x,z) for z in zs for x in xs]
    n, width = len(points), len(xs)
    survey = np.array([native(x,z,full) for x,z in points])

    # Unknowns: signed change at each vertex, its absolute magnitude, then
    # the absolute difference between changes on neighbouring vertices. The
    # objective spends earth only where the paving constraints require it.
    costs = [0]*n + [1]*n
    bounds = [(None,None) if ring.contains(box(x-step,z-step,x+step,z+step)) else (0,0)
              for x,z in points] + [(0,None)]*n
    rows, cols, values, rhs = [], [], [], []

    def constrain(ids, weights, maximum):
        rows.extend([len(rhs)]*len(ids))
        cols.extend(ids)
        values.extend(weights)
        rhs.append(maximum)

    for i in range(n):
        for sign in [-1,1]:
            constrain([i,n+i], [sign,-1], 0)
    directions = [(math.cos(j*math.pi/8), math.sin(j*math.pi/8)) for j in range(16)]
    for j in range(len(zs)-1):
        for i in range(width-1):
            k = i + j*width
            for ids in [[k,k+1,k+width], [k+width+1,k+width,k+1]]:
                if all(bounds[t] == (0,0) for t in ids):
                    continue
                poly = Polygon([points[t] for t in ids])
                factor = (1 if ids[0] == k else -1)/step

                def weights(dx, dz):
                    return np.array([-dx-dz, dx, dz])*factor

                original = math.hypot(weights(1,0)@survey[ids], weights(0,1)@survey[ids])
                # Inscribed 16-gon: even the corner between two tested
                # directions stays under the circular slope limit. A collar
                # may be 8 points steeper than the hill; a penalised slack per
                # facet allows up to 15 where the earthwork has no room.
                bound = (original+.079)*math.cos(math.pi/16)
                slack = len(costs)
                costs.append(4000)
                bounds.append((0, .07*math.cos(math.pi/16)))
                for dx, dz in directions:
                    v = weights(dx,dz)
                    constrain(ids+[slack],list(v)+[-1],bound-v@survey[ids])
                # A facet that shares a vertex with untouched ground near a
                # street cannot always meet the paving limits: there they are
                # soft (a heavily penalised slack), elsewhere hard.
                edge = any(bounds[t] == (0,0) for t in ids)
                for shape, limits in paths:
                    if shape.intersects(poly):
                        extra, coef = [], []
                        if edge:
                            extra = [len(costs)]
                            coef = [-1]
                            costs.append(20000)
                            bounds.append((0, None))
                        for dx, dz, limit in limits:
                            v = weights(dx,dz)
                            base = v@survey[ids]
                            constrain(ids+extra,list(v)+coef,limit-base)
                            constrain(ids+extra,list(-v)+coef,limit+base)
            for neighbour in [k+1,k+width]:
                t = len(costs)
                costs.append(1.7)
                bounds.append((0,None))
                for sign in [-1,1]:
                    constrain([k,neighbour,t],[sign,-sign,-1],0)

    matrix = coo_matrix((values,(rows,cols)), shape=(len(rhs),len(costs))).tocsr()
    result = linprog(costs,A_ub=matrix,b_ub=rhs,bounds=bounds,method='highs')
    if not result.success:
        raise ValueError(f'{name}: {result.message}')
    return [(x,z,round(survey[k]+result.x[k],4)) for k,(x,z) in enumerate(points)
            if abs(result.x[k]) > .00005]


if __name__ == '__main__':
    edits = [fit(name,plan[name],False) for name in ['alamo','north','south']]
    edits.append(fit('alamoFull',plan['alamo'],True))
    header = json.dumps({'format':'sf-hills-fit','counts':[len(rows) for rows in edits]}).encode()
    header += b' '*((-len(header)) % 4)
    payload = b''.join(struct.pack('<hhf',x,z,y) for rows in edits for x,z,y in rows)
    raw = b'SFB1'+struct.pack('<I',len(header))+header+payload
    path = ROOT / 'data/patches/hills-fit.bin'
    if '--check' in sys.argv:
        ok = path.read_bytes() == raw and gzip.decompress(path.with_suffix('.bin.gz').read_bytes()) == raw
        print('hills-fit', 'current' if ok else 'STALE')
        sys.exit(0 if ok else 1)
    path.write_bytes(raw)
    path.with_suffix('.bin.gz').write_bytes(gzip.compress(raw,mtime=0))
