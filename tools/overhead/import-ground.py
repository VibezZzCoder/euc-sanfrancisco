"""Offline inputs: DataSF Curbs and Islands (emxt-b6yg) and existing curb ramps.
Pass a directory containing curbs-city.geojson and curb-ramps-city.geojson.
Only existing individual ramp coordinates and closed kerbs near electric service
are retained. No network access. World projection matches sf-geodata.js.
"""
import json
import math
import re
from pathlib import Path
import sys

out=Path(__file__).resolve().parent
raw=Path(sys.argv[1])
geo=json.JSONDecoder().raw_decode((out.parents[1]/'js/sf-geodata.js').read_text().split('window.NYC.GEO = ')[1])[0]
lon=geo['frame']['lon0'];lat=geo['frame']['lat0']
e=.00669437999014
phi=math.radians(lat);f=1-e*math.sin(phi)**2
kx=math.pi/180*6378137*math.cos(phi)/math.sqrt(f);ky=math.pi/180*6378137*(1-e)/f**1.5

def world(lng,ltt):return [round((lng-lon)*kx,2),round((lat-ltt)*ky,2)]

# EPSG:2227, California State Plane III (NAD83, US survey foot).
rad=math.radians;ecc=math.sqrt(e);m=lambda p:math.cos(p)/math.sqrt(1-e*math.sin(p)**2)
def t(p):return math.tan(math.pi/4-p/2)/((1-ecc*math.sin(p))/(1+ecc*math.sin(p)))**(ecc/2)
p1,p2=rad(37+4/60),rad(38+26/60);n=math.log(m(p1)/m(p2))/math.log(t(p1)/t(p2));F=m(p1)/(n*t(p1)**n);r0=6378137*F*t(rad(36.5))**n
def latlon(x,y):
 dx=x*1200/3937-2000000;dy=r0-(y*1200/3937-500000);tt=(math.hypot(dx,dy)/(6378137*F))**(1/n);p=math.pi/2-2*math.atan(tt)
 for _ in range(6):p=math.pi/2-2*math.atan(tt*((1-ecc*math.sin(p))/(1+ecc*math.sin(p)))**(ecc/2))
 return -120.5+math.degrees(math.atan2(dx,dy)/n),math.degrees(p)

# Snap filtering only reduces the offline file size; coordinates remain survey values.
near=set()
for route in geo['trolley']+geo['transit']:
    pts=route['pts']
    for i in range(2,len(pts),2):
        x,z,X,Z=pts[i-2:i+2];steps=max(1,math.ceil(math.hypot(X-x,Z-z)/25))
        for j in range(steps+1):
            a=math.floor((x+(X-x)*j/steps)/50);b=math.floor((z+(Z-z)*j/steps)/50)
            near.update((a+u,b+v) for u in range(-2,3) for v in range(-2,3))
def nearby(p):return (math.floor(p[0]/50),math.floor(p[1]/50)) in near
ramps=set()
for feature in json.loads((raw/'curb-ramps-city.geojson').read_text())['features']:
    p=feature['properties']
    if p.get('crexist')=='1' and p.get('xloc') and p.get('yloc'):
        pt=world(*latlon(float(p['xloc']),float(p['yloc'])))
        if nearby(pt):ramps.add(tuple(pt))
(out/'ramps.json').write_text(json.dumps(sorted(ramps),separators=(',',':'))+'\n')

def simplify(pts):
    ax,az=pts[0];bx,bz=pts[-1];dx=bx-ax;dz=bz-az;den=dx*dx+dz*dz or 1
    worst=.06;index=None
    for j,(x,z) in enumerate(pts[1:-1],1):
        t=min(1,max(0,((x-ax)*dx+(z-az)*dz)/den));d=math.hypot(x-ax-t*dx,z-az-t*dz)
        if d>worst:worst=d;index=j
    if index:return simplify(pts[:index+1])[:-1]+simplify(pts[index:])
    return [pts[0],pts[-1]]
rings=[];box=geo['box']
for feature in json.loads((raw/'curbs-city.geojson').read_text())['features']:
    coords=feature['geometry']['coordinates']
    if coords[0]!=coords[-1]:continue
    ring=[world(*p) for p in coords];
    if not any(nearby(p) for p in ring):continue
    rings.append(simplify(ring)[:-1])
(out/'outer-kerbs.json').write_text(json.dumps(rings,separators=(',',':'))+'\n')
# Open kerbs have no interior to fill. Register only a narrow strip BEHIND a
# surveyed face whose tangent agrees with a surveyed sidewalk street. Corners,
# alley mouths, ends without a parallel street, and unknown widths stay open.
from collections import defaultdict
streets=defaultdict(list)
curb_trees=defaultdict(list)
for f in json.loads((raw/'trees-city.geojson').read_text())['features']:
    if not f.get('geometry') or not (f['properties'].get('siteinfo') or '').startswith('Sidewalk: Curb side'):continue
    x,z=world(*f['geometry']['coordinates'])
    width=re.fullmatch(r'Width (\d+(?:\.\d+)?)ft',f['properties'].get('plotsize') or '')
    half_plot=min(.75,float(width[1])*.1524) if width else 0
    if nearby([x,z]):curb_trees[math.floor(x/20), math.floor(z/20)].append((x,z,half_plot))
for f in json.loads((raw/'sidewalks-city.geojson').read_text())['features']:
    p=f['properties'];coords=f['geometry']['coordinates']
    if f['geometry']['type']!='LineString' or p.get('side')!='Both':continue
    try:width=min(3.4,float(p['width_min'])*.3048)
    except (TypeError,ValueError):continue
    if width<1.7:continue
    pts=[world(*pt) for pt in coords];
    for a,b in zip(pts,pts[1:]):
        if not (nearby(a) or nearby(b)):continue
        for i in range(math.floor((min(a[0],b[0])-30)/50),math.floor((max(a[0],b[0])+30)/50)+1):
            for j in range(math.floor((min(a[1],b[1])-30)/50),math.floor((max(a[1],b[1])+30)/50)+1):streets[i,j].append((a,b,width))
for f in json.loads((raw/'curbs-city.geojson').read_text())['features']:
    pts=f['geometry']['coordinates'];
    if pts[0]==pts[-1]:continue
    pp=[world(*q) for q in pts];
    if not any(nearby(q) for q in pp):continue
    line=simplify(pp)
    for a,b in zip(line,line[1:]):
        dx=b[0]-a[0];dz=b[1]-a[1];L=math.hypot(dx,dz)
        if L<2:continue
        pieces=math.ceil(L/10);nx=-dz/L;nz=dx/L
        for k in range(pieces):
            t=(k+.5)/pieces;x=a[0]+t*dx;z=a[1]+t*dz;best=30;strip=None
            for u,v,width in streets[math.floor(x/50),math.floor(z/50)]:
                ex=v[0]-u[0];ez=v[1]-u[1];ell=math.hypot(ex,ez)
                if ell<1 or abs(ex*dx+ez*dz)<.92*ell*L:continue
                t=((x-u[0])*ex+(z-u[1])*ez)/(ell*ell)
                if not 0<=t<=1:continue
                ox=x-u[0]-ex*t;oz=z-u[1]-ez*t;distance=math.hypot(ox,oz)
                if 2.5<distance<best:
                    best=distance;sign=1 if ox*nx+oz*nz>0 else -1;strip=sign*width
            if strip is None:
                # A zero-width street record does not resolve a side. Two
                # street-tree cutouts can independently confirm it: require
                # them on the same side of this actual kerb, bracketing the
                # candidate, with at least 1.8 m of measured setback at each.
                samples={-1:[],1:[]}
                for i in range(math.floor((x-34)/20),math.floor((x+34)/20)+1):
                    for j in range(math.floor((z-34)/20),math.floor((z+34)/20)+1):
                        for tx,tz,half_plot in curb_trees[i,j]:
                            along=((tx-x)*dx+(tz-z)*dz)/L
                            across=(tx-x)*nx+(tz-z)*nz
                            if abs(along)<33 and .6<abs(across)<5 and abs(across)+half_plot>1:
                                samples[1 if across>0 else -1].append((along,abs(across)+half_plot))
                sides=[(side,min(w for _,w in group)) for side,group in samples.items()
                       if group and min(t for t,_ in group)<0<max(t for t,_ in group)]
                if len(sides)==1:strip=sides[0][0]*min(3.4,sides[0][1])
            if strip is not None:
                # Only the first edge of this strip is a surveyed kerb. Its
                # short ends and inferred rear edge are not additional kerbs.
                rings.append({'kerb':[[round(a[0]+j/pieces*dx+nx*s,2),round(a[1]+j/pieces*dz+nz*s,2)] for j,s in [(k,0),(k+1,0),(k+1,strip),(k,strip)]]})
(out/'outer-kerbs.json').write_text(json.dumps(rings,separators=(',',':'))+'\n')
from frontages import frontage_strips
rings.extend(frontage_strips(raw,world))
(out/'outer-kerbs.json').write_text(json.dumps(rings,separators=(',',':'))+'\n')
