"""Recover sidewalk strips where the curb line survey is open or missing.
Use consecutive same-blockface street fixtures as a conservative street edge,
then intersect the inward normal with the parcel frontage (or measured walk).
Only used in corridors with missing edges; never bridge an intersection.
"""
from collections import defaultdict
import json
import math

CORRIDORS = [(-915,-2240,-480,-2070), (365,1280,630,1530), (1020,1570,1200,2410),
             (-1165,995,-985,1240), (-2125,-1970,-1975,-1680), (130,395,255,525)]

def frontage_strips(raw,world):
    def local(x,z):
        return any(l<x<r and t<z<b for l,t,r,b in CORRIDORS)
    roads={}; widths={}
    for f in json.loads((raw/'sidewalks-city.geojson').read_text())['features']:
        p=f['properties'];line=[world(*q) for q in f['geometry']['coordinates']]
        if len(line)<2 or not any(local(*q) for q in line):continue
        cnn=int(p['cnn']);roads[cnn]=line
        if p.get('side')=='Both':widths[cnn]=max(0,float(p.get('sidewalk_f') or 0)*.3048)
    groups=defaultdict(set)
    for file in ['trees','parking-meters']:
        for f in json.loads((raw/(file+'-city.geojson')).read_text())['features']:
            p=f['properties'];g=f.get('geometry');
            if not g:continue
            q=tuple(world(*g['coordinates']))
            if not local(*q):continue
            if file=='trees':
                if not (p.get('siteinfo') or '').startswith('Sidewalk: Curb side'):continue
                cnn=int(p.get('cnn') or 0);face=p.get('roadwaydescription')
            else:
                if p.get('on_offstreet_type')!='ON':continue
                cnn=int(p.get('street_seg_ctrln_id') or 0);face=p.get('blockface_id')
            if cnn in roads and face:groups[cnn,face,file].add(q)
    parcels=defaultdict(list)
    with (raw/'parcels-city.geojson').open() as source:
        for line in source:
            if not line.startswith('{"type":"Feature",'):continue
            f=json.loads(line.rstrip().rstrip(','));g=f['geometry'];
            if not g:continue
            for poly in g['coordinates']:
                ring=[world(*q) for q in poly[0]]
                if not any(local(*q) for q in ring):continue
                for a,b in zip(ring,ring[1:]):
                    for ix in range(math.floor(min(a[0],b[0])/24),math.floor(max(a[0],b[0])/24)+1):
                        for iz in range(math.floor(min(a[1],b[1])/24),math.floor(max(a[1],b[1])/24)+1):parcels[ix,iz].append((a,b))
    strips=[]
    for (cnn,face,kind),pts in groups.items():
        line=roads[cnn]
        for a,b in zip(line,line[1:]):
            L=math.dist(a,b)
            if L<1:continue
            dx,dz=(b[0]-a[0])/L,(b[1]-a[1])/L
            for sign in [-1,1]:
                nx,nz=-sign*dz,sign*dx;row=[]
                for x,z in pts:
                    t=(x-a[0])*dx+(z-a[1])*dz;off=(x-a[0])*nx+(z-a[1])*nz
                    if -1<t<L+1 and 2<off<30:row.append((t,off,x,z))
                row.sort()
                for (t,o,x,z),(v,w,u,s) in zip(row,row[1:]):
                    if not 2<v-t<34 or abs(w-o)>min(2.5,(v-t)*.2):continue
                    mx,mz=(x+u)/2,(z+s)/2;width=widths.get(cnn,0)
                    # Townsend at Caltrain: the 2014 sidewalk inventory predates
                    # the completed 2020 sidewalk/loading-island reconstruction.
                    # Model a 2.4 m strip landward of the metered block face.
                    if cnn==12663000 and face=='684031':width=2.4
                    for ix in range(math.floor((mx-16)/24),math.floor((mx+16)/24)+1):
                        for iz in range(math.floor((mz-16)/24),math.floor((mz+16)/24)+1):
                            for h,k in parcels[ix,iz]:
                                ex,ez=k[0]-h[0],k[1]-h[1];det=nx*ez-nz*ex
                                if abs(det)<.92*math.hypot(ex,ez) or not det:continue
                                dep=((h[0]-mx)*ez-(h[1]-mz)*ex)/det
                                along=((h[0]-mx)*nz-(h[1]-mz)*nx)/det
                                if 0<=along<=1 and .5<dep<15:width=min(width or dep,dep)
                    if width<1.1:continue
                    depth=min(10,width)
                    strips.append({'kerb':[[round(xx,2),round(zz,2)] for xx,zz in [(x,z),(u,s),(u+nx*depth,s+nz*depth),(x+nx*depth,z+nz*depth)]]})
    # The curb survey also has long open runs without a tree inventory on
    # the opposite side. Match the street-facing edge of a parcel directly
    # to a parallel surveyed curb, with a mapped carriageway on its street
    # side. Both boundaries of this strip are measured.
    for f in json.loads((raw/'curbs-city.geojson').read_text())['features']:
        coords=f['geometry']['coordinates']
        if coords[0]==coords[-1]:continue
        points=[world(*q) for q in coords]
        for a,b in zip(points,points[1:]):
            L=math.dist(a,b)
            if L<.5 or not(local(*a) or local(*b)):continue
            dx=(b[0]-a[0])/L;dz=(b[1]-a[1])/L
            count=math.ceil(L/6)
            for j in range(count):
                x=a[0]+dx*L*(j+.5)/count;z=a[1]+dz*L*(j+.5)/count
                if not local(x,z):continue
                # Identify the public-road side using parallel centerlines.
                nearest=30;side=0
                for line in roads.values():
                    for h,k in zip(line,line[1:]):
                        ex=k[0]-h[0];ez=k[1]-h[1];ell=math.hypot(ex,ez)
                        if ell<1 or abs(ex*dx+ez*dz)<.94*ell:continue
                        t=((x-h[0])*ex+(z-h[1])*ez)/(ell*ell)
                        if not 0<t<1:continue
                        off=(x-h[0]-t*ex)*(-dz)+(z-h[1]-t*ez)*dx
                        if 2<abs(off)<nearest:nearest=abs(off);side=1 if off>0 else -1
                if not side:continue
                nx=-dz*side;nz=dx*side;depth=16
                for ix in range(math.floor((x-16)/24),math.floor((x+16)/24)+1):
                    for iz in range(math.floor((z-16)/24),math.floor((z+16)/24)+1):
                        for h,k in parcels[ix,iz]:
                            ex=k[0]-h[0];ez=k[1]-h[1];det=nx*ez-nz*ex
                            if not det or abs(det)<.95*math.hypot(ex,ez):continue
                            t=((h[0]-x)*nz-(h[1]-z)*nx)/det
                            d=((h[0]-x)*ez-(h[1]-z)*ex)/det
                            if 0<=t<=1 and .2<d<depth:depth=d
                if not 1.05<depth<15:continue
                wing=L*.5/count;strip=[[round(x+dx*u+nx*v,2),round(z+dz*u+nz*v,2)] for u,v in [(-wing,0),(wing,0),(wing,depth),(-wing,depth)]]
                strips.append({'kerb':strip})
    return strips
