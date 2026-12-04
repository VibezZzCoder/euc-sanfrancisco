"""Whole-site grade census of the Pacific edge, from the committed payload.

Every native triangle in the site window is classified (tools/ocean_regions.py)
and measured against every limit that applies to what it carries. Both tiers
draw and ride these same triangles (the paving is clipped into them), so one
census covers Full and Light terrain; street-drawn kerbs at Lincoln and Sloat
and the esplanade mesh are checked in the browser (see the package report).

Usage: python3 tools/ocean_census.py [payload] [--json FILE]
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from ocean_site import Site, read_shelf  # noqa: E402
from ocean_regions import (Regions, window, triangles, gradients, classify, LEVEL, LOOKOUT_ALONG, MILL_LEVEL, MILL_PATH, SLAB, FALL, SLAB_CLEAR, SEAT_RUN, SEAT_DROP, ENVELOPE, envelopes, line_crossings, FLIGHT_D, FLIGHT_MARGIN,  # noqa: E402
                           WALK_ALONG, WALK_ACROSS, ROAD_ALONG, ROAD_ACROSS, BANK_EXTRA, CHANGE, CHANGE_LOBOS)
from ocean_fit import neighbours  # noqa: E402

TOL = 5e-5   # millimetre rounding of the payload


def census(name='patches/ocean-ground.bin'):
    site = Site()
    header, rec = read_shelf(name)
    H = site.native.copy()
    H.ravel()[rec['index']] += rec['mm']*.001
    R = Regions(site, header)
    j0, j1, i0, i1 = window(site)
    tri, kind = triangles(j0, j1, i0, i1)
    cl = classify(site, R, tri)
    gx, gz = gradients(H, tri, kind)
    g0x, g0z = gradients(site.native, tri, kind)
    tx, tz = cl['axis']
    cx, cz = cl['centroid']
    vid = tri[..., 0]*site.grid['w']+tri[..., 1]
    moved = np.isin(vid, rec['index']).any(1)
    # Facets whose three vertices belong to a fixed street (never refitted, unmoved):
    # the surveyed street itself where it crosses a seam. Listed, not counted.
    street = np.unique(vid[cl['arm_outside']])
    fixed = np.isin(vid, street).all(1) & ~moved
    out = {}

    exceptions = []

    def report(label, mask, along, across, la, lc):
        over = mask & ((along > la+TOL) | (across > lc+TOL))
        for k in np.where(over & fixed)[0]:
            exceptions.append(dict(surface=label, x=round(float(cx[k]), 2), z=round(float(cz[k]), 2),
                                   along=round(float(along[k]*100), 2), across=round(float(across[k]*100), 2)))
        bad = over & ~fixed
        worst = np.where(bad)[0][np.argsort(-np.maximum(along[bad]-la, across[bad]-lc))][:12]
        out[label] = dict(triangles=int(mask.sum()), over=int(bad.sum()),
                          max_along=round(float(along[mask].max()*100), 2) if mask.any() else None,
                          max_across=round(float(across[mask].max()*100), 2) if mask.any() else None,
                          worst=[dict(x=round(float(cx[k]), 2), z=round(float(cz[k]), 2),
                                      along=round(float(along[k]*100), 2), across=round(float(across[k]*100), 2))
                                 for k in worst])

    along = np.abs(gx*tx+gz*tz)
    across = np.abs(-gx*tz+gz*tx)
    report('carriageway', cl['carriageway'], along, across, ROAD_ALONG, ROAD_ACROSS)
    for name in ('greenway', 'esplanade', 'promenade'):
        report(name, cl[name], along, across, WALK_ALONG, WALK_ACROSS)
    slope = np.hypot(gx, gz)
    report('Cliff House lookout plaza (6 % along the avenue, 3 % across)', cl['lookout'], np.abs(gz), np.abs(gx), LOOKOUT_ALONG, WALK_ACROSS)
    for name, label, lim in (('mill_plaza', 'windmill ring walk (6 % any way)', MILL_LEVEL),):
        m = cl[name]
        bad = m & (slope > lim+TOL)
        out[label] = dict(triangles=int(m.sum()), over=int(bad.sum()),
                          max_slope=round(float(slope[m].max()*100), 2) if m.any() else None)
    # The ring walk clipped exactly against its drawn outline (area-weighted).
    from shapely.geometry import Polygon
    R.mill_plaza(np.zeros(1), np.zeros(1))
    xv0, zv0 = site.vertex_xz(tri[..., 0], tri[..., 1])
    rows_ = []
    for k in np.where(cl['mill_plaza'])[0]:
        a = Polygon(list(zip(xv0[k].tolist(), zv0[k].tolist()))).intersection(R._ring).area
        if a > 1e-4:
            rows_.append(dict(x=round(float(cx[k]), 2), z=round(float(cz[k]), 2), area_m2=round(a, 2), slope=round(float(slope[k]*100), 2)))
    out['windmill ring walk, exact clipping'] = dict(triangles=len(rows_), drawn_m2=round(sum(r['area_m2'] for r in rows_), 1),
        over_6=[r for r in rows_ if r['slope'] > MILL_LEVEL*100+TOL*100])
    (ax, az), (bx, bz), _ = MILL_PATH
    L = np.hypot(bx-ax, bz-az)
    report('windmill arrival path', cl['mill_path'], np.abs(gx*(bx-ax)/L+gz*(bz-az)/L), np.abs(-gx*(bz-az)/L+gz*(bx-ax)/L),
           WALK_ALONG, WALK_ACROSS)
    # Arms: along / across the arm's axis.
    a_al, a_ac = np.zeros_like(gx), np.zeros_like(gx)
    near = np.full(len(gx), -1)
    for k, arm in enumerate(R.arms):
        d = np.hypot(cx-arm['seam'][0], cz-arm['seam'][1])
        if k == 0:
            best = d
            near[:] = 0
        else:
            take = d < best
            best = np.where(take, d, best)
            near[take] = k
    for k, arm in enumerate(R.arms):
        m = near == k
        ux, uz = arm['inward']
        a_al[m] = np.abs(gx[m]*ux+gz[m]*uz)
        a_ac[m] = np.abs(-gx[m]*uz+gz[m]*ux)
    lobos = np.array([R.arms[k]['lobos'] for k in near])
    report('arm sidewalks on site ground', cl['armwalk'], a_al, a_ac, WALK_ALONG, WALK_ACROSS)
    report('crossing connectors to the esplanade', cl['connector'], a_al, a_ac, WALK_ALONG, WALK_ACROSS)
    apron = cl['apron'] & ~cl['armwalk']
    report('mouth aprons (not Point Lobos)', apron & ~lobos, a_al, a_ac, ROAD_ALONG, WALK_ACROSS)
    report('Point Lobos apron', apron & lobos, a_al, a_ac, ROAD_ALONG, ROAD_ACROSS)
    # Facet-gradient change between neighbours inside each arm's width.
    pairs = neighbours(tri, kind, j1-j0, i1-i0, j0, i0)
    keep = (cl['apron'][pairs[:, 0]] | cl['apron'][pairs[:, 1]]) & cl['apron_seam'][pairs[:, 0]] & cl['apron_seam'][pairs[:, 1]]
    p = pairs[keep]
    arm_of = near[np.where(cl['apron'][p[:, 0]], p[:, 0], p[:, 1])]
    ux = np.array([R.arms[k]['inward'][0] for k in arm_of])
    uz = np.array([R.arms[k]['inward'][1] for k in arm_of])
    dgx, dgz = gx[p[:, 0]]-gx[p[:, 1]], gz[p[:, 0]]-gz[p[:, 1]]
    change = np.maximum(np.abs(dgx*ux+dgz*uz), np.abs(-dgx*uz+dgz*ux))
    limit = np.array([CHANGE_LOBOS if R.arms[k]['lobos'] else CHANGE for k in arm_of])
    street_pair = fixed[p[:, 0]] & fixed[p[:, 1]]
    for k in np.where((change > limit+TOL) & street_pair)[0]:
        exceptions.append(dict(surface='facet change between two fixed street facets', x=round(float(cx[p[k, 0]]), 2),
                               z=round(float(cz[p[k, 0]]), 2), change=round(float(change[k]*100), 2)))
    bad = (change > limit+TOL) & ~street_pair
    out['apron facet-gradient change'] = dict(
        pairs=int(len(p)), over=int(bad.sum()), max_points_per_metre=round(float(change.max()*100), 2),
        worst=[dict(x=round(float(cx[a]), 2), z=round(float(cz[a]), 2), cnn=R.arms[arm_of[k]]['cnn'],
                    change=round(float(change[k]*100), 2)) for k, a in
               [(k, p[k, 0]) for k in np.where(bad)[0][np.argsort(-change[bad])][:12]]])
    # Banks: every moved triangle outside a route with its own limit; a slab triangle
    # counts unless it lies wholly under the drawn slab and seats (exact clipping).
    routes = cl['carriageway'] | cl['greenway'] | cl['armwalk'] | cl['connector'] | cl['esplanade'] | (cl['slab'] & ~cl['slab_exposed']) | cl['lookout'] | cl['mill_plaza'] | cl['mill_path'] | cl['cliff_house'] | cl['promenade'] | cl['apron']
    bank = moved & ~routes
    slope, s0 = np.hypot(gx, gz), np.hypot(g0x, g0z)
    over = bank & (slope > s0+BANK_EXTRA+TOL)
    worst = np.where(over)[0][np.argsort(-(slope-s0)[over])][:12]
    out['sand and banks (moved triangles)'] = dict(
        triangles=int(bank.sum()), over=int(over.sum()),
        max_points_over_allowance=round(float(((slope-s0-BANK_EXTRA)[bank]).max()*100), 2),
        worst=[dict(x=round(float(cx[k]), 2), z=round(float(cz[k]), 2), slope=round(float(slope[k]*100), 2),
                    original=round(float(s0[k]*100), 2)) for k in worst])
    from ocean_regions import exposed_area
    ex = cl['slab_exposed'] & moved
    area = exposed_area(site, R, tri, ex)
    bad = ex & (slope > s0+BANK_EXTRA+TOL)
    out['exposed parts of slab triangles (exact clipping, bank cap)'] = dict(
        triangles=int(ex.sum()), exposed_m2=round(float(area.sum()), 1), over=int(bad.sum()),
        over_m2=round(float(area[bad].sum()), 2),
        max_points_over_allowance=round(float(((slope-s0-BANK_EXTRA)[ex]).max()*100), 2) if ex.any() else None)
    # The critic's criterion (part 1 recheck): every moved triangle, the exact part of it
    # outside the drawn slab and seats, against the bank cap, whatever surface it is.
    steep = moved & (slope > s0+BANK_EXTRA+TOL)
    sarea = exposed_area(site, R, tri, steep)
    hit = steep & (sarea > 1e-4)
    out['every moved triangle: exposed part over the bank cap (exact clipping)'] = dict(
        triangles=int(hit.sum()), exposed_m2=round(float(sarea[hit].sum()), 2),
        list=[dict(x=round(float(cx[k]), 2), z=round(float(cz[k]), 2), exposed_m2=round(float(sarea[k]), 2),
                   points_over_original=round(float((slope[k]-s0[k])*100), 2),
                   surface=next((n for n in ('carriageway', 'greenway', 'armwalk', 'connector', 'esplanade', 'apron') if cl[n][k]), 'sand'))
              for k in np.where(hit)[0][np.argsort(-(slope-s0)[hit])]])
    # The esplanade slab: ground under it, and the ground falling seaward across its edge.
    j_, i_ = np.divmod(np.unique(vid[cl['slab']]), site.grid['w'])
    xv, zv = site.vertex_xz(j_, i_)
    xe = R.wall(zv)+SLAB
    wl = xe-SLAB
    m = (xv <= xe) & (xv >= wl)
    edge = site.facet(H, xe[m], zv[m])
    line = edge-FALL*(xe[m]-xv[m])
    gap = line-H[j_[m], i_[m]]
    bad = gap < 0
    out['ground under the esplanade slab (vertices)'] = dict(vertices=int(m.sum()), above=int(bad.sum()),
        least_clearance_mm=round(float(gap.min()*1000), 1),
        worst=[dict(x=round(float(a), 2), z=round(float(b), 2), clearance_mm=round(float(c*1000), 1))
               for a, b, c in sorted(zip(xv[m][bad], zv[m][bad], gap[bad]), key=lambda q: q[2])[:12]])
    worst_env, env_points, env_over = [], 0, 0
    for offset, depth, z0, z1, kind in envelopes():
        lx, lz = line_crossings(site, R, offset, z0, z1)
        slab = site.facet(H, R.wall(lz)+SLAB, lz)-FALL*SLAB
        level = slab-depth if kind == 'seats' else (1-depth)*slab+depth*site.facet(H, R.wall(lz)-FLIGHT_D, lz)-FLIGHT_MARGIN
        gap = level-site.facet(H, lx, lz)
        env_points += len(lx)
        env_over += int((gap < -.001).sum())   # payload heights are whole millimetres
        for k in np.argsort(gap)[:3]:
            worst_env.append(dict(kind=kind, offset=round(offset, 2), x=round(float(lx[k]), 2), z=round(float(lz[k]), 2), clearance_mm=round(float(gap[k]*1000), 1)))
    out['ground under the seats and flights (staircase envelope at facet crossings)'] = dict(
        points=env_points, above=env_over, worst=sorted(worst_env, key=lambda q: q['clearance_mm'])[:8])
    fall = -(gx*(-tz)+gz*tx)
    e = cl['slab_edge']
    out['ground across the slab edge (rises inland)'] = dict(triangles=int(e.sum()), under_1_percent=int((e & (fall < .01-TOL)).sum()),
        least_percent=round(float(fall[e].min()*100), 2) if e.any() else None)
    out['fixed street facets over a limit (not refitted; listed)'] = dict(count=len(exceptions), worst=exceptions)
    out['payload'] = dict(records=int(len(rec)), version=header['version'])
    return out


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('payload', nargs='?', default='patches/ocean-ground.bin')
    ap.add_argument('--json')
    a = ap.parse_args()
    result = census(a.payload)
    text = json.dumps(result, indent=1)
    if a.json:
        Path(a.json).write_text(text)
    for k, v in result.items():
        print(k, {q: w for q, w in v.items() if q != 'worst'})
