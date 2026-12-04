"""Fit only the 8 m DEM triangles touched by visitor paving. Both tiers share this lattice."""
import json
import math
import struct
import numpy as np


def fit_grades(root, routes, blob):
    meta, data = blob(root/'data/light-terrain.bin')
    grid = meta['city']; stride = grid['w']; step = grid['step']
    dem = np.frombuffer(data, dtype='<f4', count=stride*grid['h'])
    rows = {}; vertices = set()

    def segment(a,b,width):
        dx,dz=b[0]-a[0],b[1]-a[1]; length=math.hypot(dx,dz)
        if not length: return
        ux,uz=dx/length,dz/length
        # A triangle's farthest corner is < 8.44 m from its centroid. A modest
        # pad includes edge and end triangles (also the interpolation at joins).
        reach=width/2+8.5
        imin=math.floor((min(a[0],b[0])-reach-grid['x0'])/step)
        imax=math.ceil((max(a[0],b[0])+reach-grid['x0'])/step)
        jmin=math.floor((min(a[1],b[1])-reach-grid['z0'])/step)
        jmax=math.ceil((max(a[1],b[1])+reach-grid['z0'])/step)
        for j in range(jmin,jmax+1):
            for i in range(imin,imax+1):
                k=j*stride+i
                for upper in [False,True]:
                    delta=2/3 if upper else 1/3
                    x=grid['x0']+(i+delta)*step;z=grid['z0']+(j+delta)*step
                    t=max(0,min(length,(x-a[0])*ux+(z-a[1])*uz))
                    if math.hypot(x-a[0]-t*ux,z-a[1]-t*uz)>reach:continue
                    ids=(k+stride+1,k+stride,k+1) if upper else (k,k+1,k+stride)
                    # Use the actual triangle against the swept strip. Applying
                    # a whole extra cell of constraints forces the walk to match
                    # unrelated, protected building thresholds on its uphill side.
                    triangle=[(grid['x0']+k%stride*step-a[0],grid['z0']+k//stride*step-a[1]) for k in ids]
                    side=[-uz*vx+ux*vz for vx,vz in triangle];along=[ux*vx+uz*vz for vx,vz in triangle]
                    if min(side)>width/2+.3 or max(side)<-width/2-.3 or min(along)>length+.3 or max(along)<-.3:continue
                    vertices.update(ids)
                    for nx,nz,limit in [(ux,uz,.070),(-uz,ux,.023)]:
                        key=(*ids,round(nx,6),round(nz,6),limit)
                        rows[key]=((-nx-nz,nx,nz),limit*step)

    for route in routes:
        for a,b in zip(route['points'],route['points'][1:]):segment(a,b,route['width'])
    def park(u,v):return [-5856+.74595*u+.666*v,2090-.666*u+.74595*v]
    # The oval floor, side entrances and forecourts, including the axes of
    # both sets of stairs. Keep the planted banks on the outside of the oval.
    for u in range(5,238,4):
        w=88*math.sqrt(max(0,1-((u-119)/119)**2));segment(park(u-2,0),park(u+2,0),w)
    segment(park(119,-96),park(119,97),52)
    def garden(x,z):return [-5122.8+math.cos(-.103)*x-math.sin(-.103)*z,1787.7+math.sin(-.103)*x+math.cos(-.103)*z]
    segment(garden(-50,95),garden(50,95),2.3)

    ids=np.array(sorted(vertices)); original=dem[ids].astype(float); heights=original.copy()
    ix=np.searchsorted(ids,np.array([k[:3] for k in rows]))
    # Keep every node influencing the Stanyan sidewalk/carriageway and all
    # ground east of it untouched. The far side of the park is outside this fit.
    x=grid['x0']+step*(ids%stride);z=grid['z0']+step*(ids//stride)
    fixed=x> -4572.8+.162*(z-1919.4)-23
    # Keep the interpolation triangle under every neighbouring building, with
    # its threshold margin. The Academy and bandshell replace their footprints.
    region=root/'data/region';manifest=json.loads((region/'manifest.json').read_text())
    footprints=[]
    ordinal=0
    for file in manifest['buildings']['files']:
        header,data=blob(root/file['url'])
        for ix0,iz0,_,__,w,d,angle in struct.iter_unpack('<7i',data):
            cx=header['originX']+ix0*.1;cz=header['originZ']+iz0*.1;ordinal+=1
            if not (-7020<cx<-4400 and 1540<cz<2400) or ordinal-1 in (85625,85647,85648,86278,86283):continue
            ca,sa=math.cos(angle*.0001),math.sin(angle*.0001)
            footprints.append((cx,cz,ca,sa,w*.05+11.315,d*.05+11.315))
            fixed|=(abs((x-cx)*ca-(z-cz)*sa)<w*.05+10)&(abs((x-cx)*sa+(z-cz)*ca)<d*.05+10)
    normals=np.array([v[0] for v in rows.values()]);limits=np.array([v[1] for v in rows.values()]);active=normals*(~fixed[ix]);norm=(active**2).sum(axis=1)
    keep=norm>0;ix=ix[keep];normals=normals[keep];active=active[keep];limits=limits[keep];norm=norm[keep]
    counts=np.maximum(1,np.bincount(ix.ravel(),minlength=len(ids)))
    for _ in range(5600):
        proj=(normals*heights[ix]).sum(axis=1);above=proj-np.clip(proj,-limits,limits)
        if np.max(np.abs(above))<.002:break
        update=active*(-above/norm)[:,None]
        heights+=2*np.bincount(ix.ravel(),weights=update.ravel(),minlength=len(ids))/counts
    # Keep real cut and fill small even where a meadow spur meets a hillside.
    # Taper the residual around the graded footprint, never into protected land.
    # The formal, previously verified Concourse depression and two museum
    # approaches keep their elevations. No path now crosses the Hollow.
    meadow=(x>-5340)&(x< -5150)&(z>2050)
    heights[meadow]=original[meadow]+np.clip(heights[meadow]-original[meadow],-.58,.58)
    collar={int(k):float(y-o) for k,y,o in zip(ids,heights,original)}
    rim=set(collar)
    for factor in (.64,.32,.10):
        neighbours={int(k+d) for k in rim for d in (1,-1,stride,-stride)}-collar.keys()
        additions={k:factor*np.mean([collar[k+d] for d in (1,-1,stride,-stride) if k+d in collar]) for k in neighbours}
        for k in neighbours:
            xx=grid['x0']+step*(k%stride);zz=grid['z0']+step*(k//stride)
            if any(abs((xx-cx)*ca-(zz-cz)*sa)<ww and abs((xx-cx)*sa+(zz-cz)*ca)<dd for cx,cz,ca,sa,ww,dd in footprints):additions[k]=0
            if xx>-4572.8+.162*(zz-1919.4)-35:additions[k]=0
        collar.update(additions);rim=neighbours
    # Preserve the fitted vertices. For a collar triangle that straddles an
    # original 35% bank, extend the taper through its unmodified corner.
    for _ in range(12):
        edited={k for k,v in collar.items() if abs(v)>.001}
        additions={}
        for k in edited:
            for tl in (k,k-1,k-stride,k-stride-1):
                for tri in [(tl,tl+1,tl+stride),(tl+stride+1,tl+stride,tl+1)]:
                    if all(i in edited for i in tri):continue
                    a,b,c=(float(dem[i]) for i in tri)
                    orig=math.hypot(b-a,c-a)/step
                    da,db,dc=(collar.get(i,0) if i in edited else 0 for i in tri)
                    slope=math.hypot(b+db-a-da,c+dc-a-da)/step
                    if slope>orig+.1499 or orig<=.35 and slope>.34999:
                        for i in tri:
                            if i not in edited:additions[i]=np.mean([collar[k] for k in tri if k in edited])*.65
        if not additions:break
        collar.update(additions)
    return [[k,round(float(dem[k])+v,4)] for k,v in sorted(collar.items()) if abs(v)>.001]
