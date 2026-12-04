"""Trim path segments to the outside of foreign streets' full sidewalk envelopes."""
from pathlib import Path
import json
import math
import struct


def trim_routes(routes, path):
    data = Path(path).read_bytes()
    base = 8 + int.from_bytes(data[4:8], 'little')
    header = json.loads(data[8:base]); nodes = list(struct.iter_unpack('<ff', data[base:base+8*header['nodes']]))
    links = base+8*len(nodes); owned = {r['cnn'] for r in routes if r['cnn']}; roads = []
    for i in range(header['links']):
        a,b,cnn = struct.unpack_from('<HHI', data, links+24*i)
        if cnn in owned: continue
        x,z=nodes[a]; ex,ez=nodes[b]; length=math.hypot(ex-x,ez-z)
        if not length or max(x,ex)<-7050 or min(x,ex)>-4500 or max(z,ez)<1660 or min(z,ez)>2260: continue
        u,v=(ex-x)/length,(ez-z)/length
        left,right=struct.unpack_from('<HH',data,links+24*i+16); side=(right-left)*.005
        roads.append((cnn,(x+ex)/2-v*side,(z+ez)/2+u*side,u,v,length/2,(left+right)*.005))
    trimmed=[]
    for route in routes:
        parts=[]; radius=route['width']/2
        for a,b in zip(route['points'],route['points'][1:]):
            dx,dz=b[0]-a[0],b[1]-a[1]; length=math.hypot(dx,dz); gaps=[]
            for cnn,x,z,u,v,along,across in roads:
                if cnn in (4538101,4538201) and route['cnn']==7540000: continue
                lo,hi=0.,1.
                for ax,az,extent in [(u,v,along),(-v,u,across)]:
                    # Include round stroke end caps and sub-decimetre survey rounding.
                    extent+=radius+.22; start=(a[0]-x)*ax+(a[1]-z)*az; speed=dx*ax+dz*az
                    if abs(speed)<1e-8:
                        if abs(start)>extent: hi=-1;break
                    else:
                        t0,t1=sorted(((-extent-start)/speed,(extent-start)/speed));lo=max(lo,t0);hi=min(hi,t1)
                if hi>lo: gaps.append((lo,hi))
            begin=0
            for lo,hi in sorted(gaps)+[(1.,1.)]:
                if (lo-begin)*length>.03:
                    p=[a[0]+dx*begin,a[1]+dz*begin];q=[a[0]+dx*lo,a[1]+dz*lo]
                    if parts and math.dist(parts[-1][-1],p)<.001:parts[-1].append(q)
                    else:parts.append([p,q])
                begin=max(begin,hi)
        trimmed.extend(dict(route,points=[[round(x,3),round(z,3)] for x,z in pts]) for pts in parts)
    return trimmed
