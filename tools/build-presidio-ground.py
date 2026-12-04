"""Bake 4 m promenade shelf tiles against the native regional triangle surface.

Inputs: the west and east SFB1 cuts from tools/dem-patch.mjs (see provenance).
Gzip is lossless; --check verifies the package without writing it.
"""
import argparse
import gzip
import hashlib
import json
import math
from pathlib import Path
import re
import struct

import numpy as np
from scipy.ndimage import gaussian_filter1d

ROOT = Path(__file__).resolve().parents[1]
CELL = 4


def binary(path):
    raw = path.read_bytes()
    assert raw[:4] == b'SFB1'
    n, = struct.unpack_from('<I', raw, 4)
    return json.loads(raw[8:8+n]), raw[8+n:]


def sample(array, u, v):
    i = np.clip(np.floor(u).astype(int), 0, array.shape[1]-2)
    j = np.clip(np.floor(v).astype(int), 0, array.shape[0]-2)
    a, b = np.clip(u-i, 0, 1), np.clip(v-j, 0, 1)
    nw, ne, sw, se = array[j,i], array[j,i+1], array[j+1,i], array[j+1,i+1]
    return np.where(a+b<=1, nw+(ne-nw)*a+(sw-nw)*b, se+(sw-se)*(1-a)+(ne-se)*(1-b))


def bake(inputs):
    src = (ROOT/'js/sf-presidio.js').read_text()
    points = np.array(json.loads(re.search(r'crissyWalk = (\[[^;]+\]);', src)[1]))
    delta = np.diff(points, axis=0)
    lengths = np.linalg.norm(delta, axis=1)
    stations = np.r_[0, np.cumsum(lengths)]
    ticks = np.linspace(0, stations[-1], math.ceil(stations[-1])+1)
    line = np.stack([np.interp(ticks, stations, values) for values in points.T],axis=1)
    dem = np.full(len(line), np.nan)
    for file in inputs:
        head, buf = binary(file)
        elevations = np.frombuffer(buf, '<u2').astype(float).reshape(head['h'],head['w'])*head['scale']+head['minH']
        u,v = ((line-[head['originX'],head['originZ']])/head['cell']).T
        valid = (u>=0)&(v>=0)&(u<=head['w']-1)&(v<=head['h']-1)
        dem[valid] = sample(elevations,u[valid],v[valid])
    if not np.isfinite(dem).all(): raise ValueError('USGS cuts do not cover the route')
    # Low-pass the measured bench, not the marsh ditch or individual dune crests.
    profile = gaussian_filter1d(np.maximum(1.8,dem), 27, mode='nearest')
    h, raw = binary(ROOT/'data/light-terrain.bin'); grid=h['city']
    base=np.frombuffer(raw, '<f4', count=grid['w']*grid['h']).reshape(grid['h'],grid['w'])
    def earth(x,z):return sample(base,(x-grid['x0'])/8,(z-grid['z0'])/8)
    for p,s in [(points[0],ticks),(points[-1],ticks[-1]-ticks)]:
        taper=np.clip((s-14)/55,0,1)
        profile=profile*taper+earth(*p)*(1-taper)
    street_head, street_raw=binary(ROOT/'data/region/streets.bin')
    nodes=np.frombuffer(street_raw,'<f4',count=street_head['nodes']*2).reshape(-1,2)
    road_segments=[]
    for index in range(street_head['links']):
        a,b,_,_,_,_,_,_,left,right,*_=struct.unpack_from('<HHIHbBHHHHBBBB',street_raw,street_head['nodes']*8+index*24)
        if -6350<nodes[a,0]<-3900 and -2440<nodes[a,1]<-1550:
            road_segments.append((nodes[a],nodes[b],max(left,right)/100))
    tiles=[]; data=bytearray()
    for west in range(int(points[:,0].min()//64)*64-64,int(points[:,0].max()//64+2)*64,64):
        active=line[(line[:,0]>=west-60)&(line[:,0]<=west+124)]
        if not len(active):continue
        north=int((active[:,1].min()-60)//32)*32
        south=math.ceil((active[:,1].max()+60)/32)*32
        x,z=np.meshgrid(np.arange(west,west+65,CELL),np.arange(north,south+1,CELL)); base_y=earth(x,z)
        dist=np.full(x.shape,np.inf);station=np.zeros(x.shape)
        for k,(a,vec,span) in enumerate(zip(points,delta,lengths)):
            t=np.clip(((x-a[0])*vec[0]+(z-a[1])*vec[1])/(span*span),0,1)
            d=np.hypot(x-a[0]-t*vec[0],z-a[1]-t*vec[1]); closer=d<dist
            station[closer]=stations[k]+span*t[closer];dist=np.minimum(dist,d)
        bench=np.interp(station,ticks,profile)
        # Extra diagonal protects even a triangle just grazing the painted verge.
        shoulder=3.5+CELL*math.sqrt(2)
        bank=np.clip(1-(dist-shoulder)/np.clip(12+10*np.abs(bench-base_y),20,48),0,1)
        # Bound the *difference* from the native terrain beside protected
        # streets. A straight 1:10 bank reaches zero at the first protected
        # facet, independently of how large the unbounded cut would be.
        clearance=np.full(x.shape,np.inf)
        for a,b,half in road_segments:
            if max(a[0],b[0])+72<west or min(a[0],b[0])-72>west+64: continue
            vec=b-a;length=np.linalg.norm(vec)
            if not length:continue
            t=np.clip(((x-a[0])*vec[0]+(z-a[1])*vec[1])/length**2,0,1)
            d=np.hypot(x-a[0]-vec[0]*t,z-a[1]-vec[1]*t)-half
            clearance=np.minimum(clearance,d)
        allowance=np.maximum(0,clearance-CELL*math.sqrt(2))*.095
        # The west bluff is too narrow for an earthen collar. A retained
        # walk spans it; leave the bluff and Marine Drive's inland bank alone.
        allowance=np.minimum(allowance,.09*np.maximum(0,x+6104))
        # Open the inlet under the timber bridge, leaving its natural floor.
        allowance=np.minimum(allowance,.095*np.maximum(0,np.abs(x+4578)-12))
        change=np.clip((bench-base_y)*bank,-allowance,allowance)
        mm=np.rint(change*1000).astype('<i2')
        if not np.any(mm):continue
        tiles.append([west,north,17,len(x)])
        data.extend(mm.tobytes())
    post_tiles,post_data,report=fit_post(earth,road_links())
    tiles+=post_tiles;data.extend(post_data)
    if REPORT is not None: REPORT.update(report)
    header={'format':'sf-presidio-shelf','version':1,'cell':CELL,'tiles':tiles,
            'sourceSha256':[hashlib.sha256(p.read_bytes()).hexdigest() for p in inputs]}
    header=json.dumps(header,separators=(',',':')).encode();header+=b' '*(-len(header)%4)
    return b'SFB1'+struct.pack('<I',len(header))+header+data


REPORT=None


def road_links():
    """Public street links near the Main Post: centreline ends, left/right walk half widths."""
    head, raw = binary(ROOT/'data/region/streets.bin')
    nodes = np.frombuffer(raw, '<f4', count=head['nodes']*2).reshape(-1, 2)
    links = []
    for i in range(head['links']):
        k = head['nodes']*8+i*24
        a, b = struct.unpack_from('<HH', raw, k)
        left, right = struct.unpack_from('<HH', raw, k+16)
        if raw[k+22] & 8: continue  # footways are flush strips, not kerbed walks
        pa, pb = nodes[a].astype(float), nodes[b].astype(float)
        if -5300 < pa[0] < -4600 and -1700 < pa[1] < -900:
            links.append((pa, pb, left/100, right/100))
    return links


def literal(src, name):
    return json.loads(re.search(name+r' = (\[[^;]+\]);', src)[1])


def fit_post(earth, links):
    """Main Post walks: fit the four-metre ground so that every triangle under a
    walk is at most 7.4% along and 2.7% across it. Vertices within a metre of a
    street's sidewalk (every vertex of a cell it reaches) and the patch rim keep their native height; the
    rest of the change spreads smoothly (harmonic) and fades out 30 m away."""
    src = (ROOT/'js/sf-presidio-paths.js').read_text()
    paths = literal(src, 'export const postPaths')
    # Stair spurs: from each porch stair (u = PORCH_FRONT) to the barracks walk.
    yaw = float(re.search(r'BARRACKS_YAW = ([-.0-9]+)', src)[1])
    walk_u = float(re.search(r'WALK_U = ([-.0-9]+)', src)[1])
    stair_v = json.loads(re.search(r'STAIR_V = (\[[^\]]+\])', src)[1])
    c, s_ = math.cos(yaw), math.sin(yaw)
    for bx, bz, _ in literal(src, 'export const barracks'):
        for v in stair_v:
            ends = [[bx+c*u+s_*v, bz-s_*u+c*v] for u in (19.2, walk_u)]
            paths.append(['spur', 1.2, ends, 0, 0])
    paths = [p for p in paths]
    x0, z0, nx, nz = -5120, -1496, 81, 90
    xs, zs = np.meshgrid(x0+CELL*np.arange(nx), z0+CELL*np.arange(nz))
    base = earth(xs, zs)
    def outer_at(qx, qz):
        out = np.full(qx.shape, np.inf)
        for a, b, left, right in links:
            d = b-a; length = np.hypot(*d); ux, uz = d/length
            rx, rz = qx-a[0], qz-a[1]
            t = np.clip(rx*ux+rz*uz, 0, length); side = rz*ux-rx*uz
            out = np.minimum(out, np.hypot(rx-ux*t, rz-uz*t)-np.where(side < 0, left, right))
        return out
    outer = outer_at(xs, zs)
    # A vertex of any cell the street's sidewalk reaches keeps its native height:
    # the street draws its sidewalk as this ground plus its lift, so a moved
    # vertex would tilt the street's own sidewalk (it did: 6% at the south
    # diagonal's end). The cell is sampled every 0.5 m (within 0.3 m counts).
    fine = np.arange(0, CELL+1e-9, .5)
    touch = np.zeros((nz-1, nx-1), bool)
    for fy in fine:
        for fx in fine:
            touch |= outer_at(xs[:-1, :-1]+fx, zs[:-1, :-1]+fy) <= .3
    fixed = outer <= .3
    fixed[:-1, :-1] |= touch; fixed[1:, :-1] |= touch; fixed[:-1, 1:] |= touch; fixed[1:, 1:] |= touch
    fixed[0, :] = fixed[-1, :] = fixed[:, 0] = fixed[:, -1] = True
    # Triangles as the sampler splits a cell: (i,j),(i+1,j),(i,j+1) and (i+1,j+1),(i,j+1),(i+1,j).
    tris = []
    for j in range(nz-1):
        for i in range(nx-1):
            k = j*nx+i
            tris.append((k, k+1, k+nx)); tris.append((k+nx+1, k+nx, k+1))
    tris = np.array(tris)
    px, pz = xs.ravel(), zs.ravel()
    cx, cz = px[tris].mean(1), pz[tris].mean(1)
    constraints = []   # (triangle, direction ux, uz, along limit, across limit)
    band = np.full(px.shape, np.inf)
    for name, half, line, start_street, end_street in paths:
        line = np.array(line, float)
        best = np.full(cx.shape, np.inf); dirs = np.zeros((len(cx), 2)); station = np.zeros(cx.shape)
        total = np.r_[0, np.cumsum(np.hypot(*np.diff(line, axis=0).T))]
        for (a, b), s0 in zip(zip(line, line[1:]), total):
            d = b-a; length = np.hypot(*d); u = d/length
            t = np.clip((cx-a[0])*u[0]+(cz-a[1])*u[1], 0, length)
            dist = np.hypot(cx-a[0]-u[0]*t, cz-a[1]-u[1]*t)
            closer = dist < best; best[closer] = dist[closer]; dirs[closer] = u; station[closer] = s0+t[closer]
            tv = np.clip((px-a[0])*u[0]+(pz-a[1])*u[1], 0, length)
            band = np.minimum(band, np.hypot(px-a[0]-u[0]*tv, pz-a[1]-u[1]*tv)-half)
        # The last four metres before a street carry a ramp drawn over them
        # (up to 3.75% for the sidewalk's lift): keep the ground there and in
        # the next four metres at 4% along or less.
        # Triangles touching fixed ground lie under a ramp or the street: their
        # gradient is not free, and pushing them only disturbs their neighbours.
        live = (best <= half+2.9) & ~fixed.ravel()[tris].any(1)
        near = ((station < 10) & bool(start_street)) | ((station > total[-1]-10) & bool(end_street))
        for t in np.nonzero(live)[0]: constraints.append((t, dirs[t][0], dirs[t][1], .05 if near[t] else .072, name))
    delta = np.zeros(px.shape)
    free = ~fixed.ravel()
    far = band > 30
    free &= ~far
    corners = np.stack([px, pz], 1)
    # Neighbour lists for the harmonic spread outside the walks.
    in_band = band <= 2.9+1.5
    relax = np.nonzero(free & ~in_band)[0]
    nbr = np.stack([relax-1, relax+1, relax-nx, relax+nx], 1)
    for _ in range(3000):
        for t, ux, uz, limit, _n in constraints:
            v = tris[t]; P = corners[v]; h = base[np.unravel_index(v, base.shape)]+delta[v]
            e1, e2 = P[1]-P[0], P[2]-P[0]; det = e1[0]*e2[1]-e1[1]*e2[0]
            gx = ((h[1]-h[0])*e2[1]-(h[2]-h[0])*e1[1])/det
            gz = (e1[0]*(h[2]-h[0])-e2[0]*(h[1]-h[0]))/det
            along, across = gx*ux+gz*uz, gz*ux-gx*uz
            fix_a = along-np.clip(along, -limit, limit); fix_c = across-np.clip(across, -.023, .023)
            if not fix_a and not fix_c: continue
            cgx, cgz = fix_a*ux-fix_c*uz, fix_a*uz+fix_c*ux
            movable = free[v]
            if not movable.any(): continue
            anchor = P[~movable].mean(0) if (~movable).any() else P.mean(0)
            delta[v[movable]] -= (P[movable]-anchor)@np.array([cgx, cgz])
        delta[relax] = delta[nbr].mean(1)
    H = base.ravel()+delta
    # Report: worst along/across under the walks and the worst bank increase.
    report = {'postAlong': 0, 'postAcross': 0, 'postBankIncrease': 0, 'postMaxChange': float(np.abs(delta).max())}
    per = {}
    for t, ux, uz, _, nm in constraints:
        v = tris[t]; P = corners[v]; h = H[v]
        e1, e2 = P[1]-P[0], P[2]-P[0]; det = e1[0]*e2[1]-e1[1]*e2[0]
        gx = ((h[1]-h[0])*e2[1]-(h[2]-h[0])*e1[1])/det; gz = (e1[0]*(h[2]-h[0])-e2[0]*(h[1]-h[0]))/det
        report['postAlong'] = max(report['postAlong'], abs(gx*ux+gz*uz))
        report['postAcross'] = max(report['postAcross'], abs(gz*ux-gx*uz))
        per[nm] = max(per.get(nm, 0), abs(gz*ux-gx*uz))
    report['perPath'] = {k: round(v*100, 2) for k, v in per.items()}
    for t in tris:
        P = corners[t]
        for h in (base.ravel()[t], H[t]):
            pass
        e1, e2 = P[1]-P[0], P[2]-P[0]; det = e1[0]*e2[1]-e1[1]*e2[0]
        slopes = []
        for h in (base.ravel()[t], H[t]):
            gx = ((h[1]-h[0])*e2[1]-(h[2]-h[0])*e1[1])/det; gz = (e1[0]*(h[2]-h[0])-e2[0]*(h[1]-h[0]))/det
            slopes.append(np.hypot(gx, gz))
        report['postBankIncrease'] = max(report['postBankIncrease'], slopes[1]-slopes[0])
    mm = np.rint(delta*1000).astype('<i2').reshape(nz, nx)
    tiles, data = [], bytearray()
    for c0 in range(0, nx-1, 16):
        # Keep only the rows that change, plus one unchanged row each side:
        # outside them the native grid is the same surface.
        part = mm[:, c0:c0+17]; rows = np.nonzero(np.abs(part).max(1))[0]
        if not len(rows): continue
        # Rows on the native 8 m grid lines, so that a native cell is either
        # wholly inside a tile or wholly outside it.
        r0, r1 = max(0, rows[0]-1), min(nz-1, rows[-1]+1)
        r0 -= r0 % 2; r1 += r1 % 2; r1 = min(nz-1, r1)
        tiles.append([x0+CELL*c0, z0+CELL*int(r0), 17, int(r1-r0+1)])
        data.extend(np.ascontiguousarray(part[r0:r1+1]).tobytes())
    return tiles, data, report


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('inputs',type=Path,nargs=2);parser.add_argument('--check',action='store_true')
    parser.add_argument('--report',action='store_true')
    args=parser.parse_args()
    if args.report: REPORT={}
    data=bake(args.inputs)
    if args.report: print(json.dumps(REPORT))
    dest=ROOT/'data/patches/presidio-shelf.bin'; zipped=dest.with_suffix('.bin.gz')
    if args.check:
        assert dest.read_bytes()==data and gzip.decompress(zipped.read_bytes())==data
    else:
        dest.write_bytes(data); zipped.write_bytes(gzip.compress(data,compresslevel=9,mtime=0))
    print(f'{dest.name}: {len(data)} bytes; gzip {zipped.stat().st_size} bytes')
