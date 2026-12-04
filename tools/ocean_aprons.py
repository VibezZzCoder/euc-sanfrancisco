"""One-metre local ground fields at the seven Great Highway junctions."""
import math
import struct

import numpy as np
from ocean_twist import fit_twist


def facet(field, grid, x, z):
    u=(x-grid['x0'])/8
    v=(z-grid['z0'])/8
    i=np.floor(u).astype(int)
    j=np.floor(v).astype(int)
    a,b=u-i,v-j
    return np.where(a+b<=1,
        field[j,i]+(field[j,i+1]-field[j,i])*a+(field[j+1,i]-field[j,i])*b,
        field[j+1,i+1]+(field[j+1,i]-field[j+1,i+1])*(1-a)+(field[j,i+1]-field[j+1,i+1])*(1-b))


def fit_mouths(grid, native, coarse, links, stations, profile, street_file, smooth):
    h,buf=street_file
    nodes=np.frombuffer(buf,'<f4',count=2*h['nodes']).astype(float).reshape(-1,2)
    links_start=8*h['nodes']
    end_stations=[link['points'][0] for link in links[::2]]+[links[-1]['points'][-1]]
    axes=[np.array([p for link in links[i::2] for p in link['points']]) for i in range(2)]
    # Final old-street chord at the top of the bluff; straight crossing streets
    # feed from the east. At the split Lincoln and Sloat intersections leave
    # the street-owned fan intact and join its common edge.
    cnns=[10544000,2694000,3516000,5956000,7549000,8387102,6437101]
    fields=[]
    for index,(pin,cnn) in enumerate(zip(end_stations,cnns)):
        edges=[]
        for i in range(h['links']):
            o=links_start+i*24
            a,b,code=struct.unpack_from('<HHI',buf,o)
            if code!=cnn:
                continue
            for start,end,reverse in [(a,b,True),(b,a,False)]:
                if np.linalg.norm(nodes[start]-pin)<.05:
                    left,right=np.array(struct.unpack_from('<HH',buf,o+12))*.01
                    edges.append((nodes[start],nodes[start]-nodes[end],
                                  right if reverse else left,left if reverse else right))
        if len(edges)!=1:
            raise ValueError(f'Expected terminal street segment for {cnn}')
        centre,direction,left,right=edges[0]
        direction=direction/np.linalg.norm(direction)
        if index==5:
            direction=np.array([-1.,0.])
            left,right=19,19
        if index==6:
            direction=np.array([-.098,-1.])
            direction/=np.linalg.norm(direction)
            left,right=11,11
        normal=np.array([-direction[1],direction[0]])
        # Between the end junctions the seam is on the eastern edge of the
        # Upper Highway carriageway, not through the middle of its median.
        seam=centre.copy()
        if index not in [0,6]:
            seam-=direction*5
        if index==6:
            seam+=direction*20
        cx,cz=seam
        x0=math.floor((cx-40)/8)*8
        z0=math.floor((cz-40)/8)*8
        z1=z0+88
        if index:
            z0=max(z0,8*round((pin[1]+end_stations[index-1][1])/16))
        if index<len(end_stations)-1:
            z1=min(z1,8*round((pin[1]+end_stations[index+1][1])/16))
        step=.5 if index==0 else 1
        x1=x0+88
        if index==0:
            x0,z0=8*math.floor((cx-16)/8),8*math.floor((cz-16)/8)
            x1,z1=x0+48,z0+48
        width,height=int((x1-x0)/step)+1,int((z1-z0)/step)+1
        x,z=np.meshgrid(x0+step*np.arange(width),z0+step*np.arange(height))
        t=(x-cx)*direction[0]+(z-cz)*direction[1]
        s=(x-cx)*normal[0]+(z-cz)*normal[1]
        start_x=cx+s*normal[0]
        start_z=cz+s*normal[1]
        original=lambda xx,zz:facet(native,grid,xx,zz)
        def road(xx,zz):
            c=sum(np.interp(zz,axis[:,1],axis[:,0]) for axis in axes)*.5
            return np.interp(zz,stations,profile)+.003*(xx-c)
        length=12
        seam_y=original(start_x,start_z)
        slope=seam_y-original(start_x-direction[0],start_z-direction[1])
        end_x=start_x+length*direction[0]
        end_z=start_z+length*direction[1]
        delta=original(cx,cz)-road(cx,cz)
        # Correct the local survey datum only near the existing street.
        end_y=road(end_x,end_z)+delta
        end_slope=road(end_x+direction[0],end_z+direction[1])-road(end_x,end_z)
        u=np.clip(t/length,0,1)
        blend=smooth(u)
        apron=(1-blend)*seam_y+blend*end_y+length*u*(1-u)*((1-u)*slope-u*end_slope)
        target=road(x,z)+delta*(1-smooth((t-length)/28))*(1-smooth((abs(s)-max(left,right))/32))
        opening=1-smooth(np.maximum(-left-s,s-right)/12)
        apron=np.where(t<0,original(x,z),np.where(t<=length,apron,target))
        y=target+opening*(apron-target)
        # Away from an opening, do not replace the foot of the bluff or town.
        east=np.maximum(*[np.interp(z,a[:,1],a[:,0]) for a in axes])+4.5
        west=np.minimum(*[np.interp(z,a[:,1],a[:,0]) for a in axes])-4.5
        shelf_weight=smooth((east+19-x)/12)*smooth((x-west+26)/16)
        if index==0:
            shelf_weight*=smooth((t+3)/3)
        elif index==6:
            shelf_weight*=smooth((t+3)/3)
        seam_weight=opening*smooth((t+2)/2)*smooth((length+8-t)/8)
        weight=np.maximum(shelf_weight,seam_weight)
        outer=facet(coarse,grid,x,z)
        feather=smooth(np.minimum.reduce([x-x0,z-z0,x1-x,z1-z])/12)
        weight*=feather
        y=outer+(y-outer)*weight
        # Original regional facets at the seam and on the foreign street side.
        keep=feather*opening*(1-smooth(np.maximum(t,0)/1))
        y+=keep*(original(x,z)-y)
        spec=dict(cnn=cnn,x0=x0,z0=z0,w=width,h=height,step=step,seam=seam.tolist(),
                  inward=direction.tolist(),left=left,right=right,length=length)
        if index==0:
            axis=axes[0][1]-axes[0][0]
            spec['axis']=(axis/np.linalg.norm(axis)).tolist()
            y=fit_twist(spec,y,original(x,z),original,north=True)
            spec['heightUnit']=.00025
        mm=np.rint((y-outer)/spec.get('heightUnit',.001))
        if np.max(abs(mm))>=32767:
            raise ValueError('Apron correction overflows int16')
        fields.append((spec,mm.astype('<i2')))
    return fields
