"""Constrain the actual triangular apron, rather than just its centreline."""
import math

import numpy as np
from scipy.optimize import linprog
from scipy.sparse import coo_matrix


def fit_twist(f, y, original, street, north=False):
    ux,uz=f['inward']
    cx,cz=f['seam']
    w=f['w']
    step=f['step']
    left,right=f['left'],f['right']
    length=f['length']
    initial=y.ravel()
    def point(t,s):
        return cx+ux*t-uz*s,cz+uz*t+ux*s
    def triangle(x,z):
        fx,fz=(x-f['x0'])/step,(z-f['z0'])/step
        i,j=math.floor(fx),math.floor(fz)
        u,v=fx-i,fz-j
        k=j*w+i
        if u+v<=1:
            return [(k,1-u-v),(k+1,u),(k+w,v)]
        return [(k+w+1,u+v-1),(k+w,1-u),(k+1,1-v)]
    def sample(t,s):
        return triangle(*point(t,s))
    # Restrict the sparse optimisation to the apron and the first metre of
    # its landing. Minimise deviations from the Hermite proposal elsewhere.
    lat=np.linspace(-left,right,math.ceil((left+right)*4)+1)
    long=np.arange(-1,length+2.01,.25)
    xx,zz=point(0,lat)
    h=street(xx,zz)
    dx=(street(xx+.001,zz)-street(xx-.001,zz))/.002
    dz=(street(xx,zz+.001)-street(xx,zz-.001))/.002
    grade=max(np.hypot(dx,dz))
    rows=[];rhs=[];ids={}
    def add(terms,lo,hi):
        data={}
        for k,a in terms:
            if not a:continue
            idx=ids.setdefault(k,len(ids))
            data[idx]=data.get(idx,0)+a
        rows.append(data);rhs.append(hi)
        rows.append({k:-v for k,v in data.items()});rhs.append(-lo)
    for s in lat:
        st=[sample(float(t),s) for t in long]
        px,pz=point(0,s)
        base=street(px,pz)
        add(st[4],base-.0088,base+.0088)
        for i in range(4,len(long)-4):
            terms=st[i-4]+[(k,-2*v) for k,v in st[i]]+st[i+4]
            if long[i-4]<0:
                before=street(*point(long[i-4],s))
                add([(k,-2*v) for k,v in st[i]]+st[i+4],-.0283-before,.0283-before)
            else:
                add(terms,-.0283,.0283)
    # Check the full transverse seam, including triangle crossings between
    # nominal lane stations; reserve 0.5 mm for the stored corrections.
    for s in np.linspace(-left,right,1+math.ceil((left+right)*64)):
        base=street(*point(0,s))
        add(sample(0,s),base-.009,base+.009)
    # Bound the two components of each complete facet gradient.
    tris={}
    for t in np.arange(-.01,length+1.1,.125):
        for s in np.linspace(-left-.05,right+.05,len(lat)*3):
            x,z=point(t,s)
            tri=tuple(k for k,v in triangle(x,z))
            tris[tri]=max(t,tris.get(tri,0))
    for tri,t in tris.items():
        k,a,b=tri
        sign=(1 if a==k+1 else -1)/step
        # Upper triangle order is SE, SW, NE.
        for gx,gz,cap in [(ux,uz,max(abs(dx*ux+dz*uz))),(-uz,ux,max(abs(dz*ux-dx*uz)))]:
            add([(k,-sign*(gx+gz)),(a,sign*gx),(b,sign*gz)],-cap,cap)
        if t>=length:
            # Relative to the surveyed highway direction near each mouth.
            u,v=f['axis']
            for gx,gz,lim in [(u,v,.08 if north else .03),(-v,u,.02)]:
                add([(k,-sign*(gx+gz)),(a,sign*gx),(b,sign*gz)],-lim+.00025,lim-.00025)
    def solve():
        constraints=list(rows);limits=list(rhs)
        n=len(ids)
        bounds=[(None,None)]*n
        for k,i in ids.items():
            z=f['z0']+step*(k//w)
            x=f['x0']+step*(k%w)
            t=(x-cx)*ux+(z-cz)*uz
            if t<=-2:
                bounds[i]=(original.ravel()[k],original.ravel()[k])
            else: bounds[i]=(initial[k]-.55,initial[k]+.55)
        ii=[];jj=[];vv=[]
        for r,row in enumerate(constraints):
            for c,v in row.items():
                ii.append(r);jj.append(c);vv.append(v)
        # Solve in residual millimetres. Overlapping paths yield redundant
        # constraints, so add only locally worst violations at each solve.
        from scipy.sparse import eye,hstack,vstack,csr_matrix
        matrix=coo_matrix((vv,(ii,jj)),shape=(len(constraints),n)).tocsr()
        centre=np.zeros(n)
        for k,i in ids.items():centre[i]=initial[k]
        limit=(np.asarray(limits)-matrix@centre)*1000
        bounds=[((lo-c)*1000,(hi-c)*1000) for (lo,hi),c in zip(bounds,centre)]
        basis=eye(n,format='csr'); deviations=vstack([hstack([basis,-basis]),hstack([-basis,-basis])])
        chosen=np.zeros(len(limit),dtype=bool)
        residual=np.zeros(n)
        for iteration in range(100):
            excess=matrix@residual-limit
            if np.max(excess)<1e-4:break
            for pos in range(0,len(limit),16):
                part=excess[pos:pos+16]
                if part.max()>1e-5:chosen[pos+part.argmax()]=True
            selected=matrix[chosen]
            inequalities=vstack([hstack([selected,csr_matrix(selected.shape)]),deviations],format='csr')
            result=linprog(np.r_[np.zeros(n),np.ones(n)],A_ub=inequalities,
                b_ub=np.r_[limit[chosen],np.zeros(2*n)],bounds=bounds+[(0,None)]*n,
                method='highs-ds',options={'time_limit':60})
            if not result.success:raise ValueError(f"Apron {f['cnn']}: {result.message}")
            residual=result.x[:n]
        else:raise ValueError('Pacific apron constraint generation failed')
        field=y.copy()
        for k,i in ids.items():
            field.ravel()[k]=centre[i]+residual[i]/1000
        return field

    # Add the worst sub-station bends on each wheel line. Bound the first metre
    # against the fixed street itself; it does not use the site's extrapolation.
    t,s=np.meshgrid(np.arange(0,length+1.001,.05),np.linspace(-left,right,1+round((left+right)*32)))
    def read(field,t,s):
        x,z=point(t,s);u=(x-f['x0'])/step;v=(z-f['z0'])/step
        i=u.astype(int);j=v.astype(int);u-=i;v-=j
        return np.where(u+v<=1,field[j,i]*(1-u-v)+field[j,i+1]*u+field[j+1,i]*v,
                        field[j+1,i+1]*(u+v-1)+field[j+1,i]*(1-u)+field[j,i+1]*(1-v))
    for attempt in range(80):
        field=solve()
        before=np.where(t<1,street(*point(t-1,s)),read(field,t-1,s))
        aft=read(field,t+1,s)-2*read(field,t,s)
        fixed_kink=abs(before+aft)
        terrain_kink=abs(read(field,t-1,s)+aft)
        kink=np.maximum(fixed_kink,terrain_kink)
        print(f"apron cut pass {attempt}: {np.max(kink):.5f}",flush=True)
        if np.max(kink)<.0288: return field
        for j0 in range(0,len(s),3):
            for i0 in range(0,t.shape[1],5):
                patch=kink[j0:j0+3,i0:i0+5]
                if np.max(patch)<.0286:continue
                dj,di=np.unravel_index(np.argmax(patch),patch.shape)
                j,i=j0+dj,i0+di
                v=t[j,i];side=s[j,i]
                terms=[(k,-2*a) for k,a in sample(v,side)]+sample(v+1,side)
                floor=0
                if v>=1 or terrain_kink[j,i]>fixed_kink[j,i]: terms+=sample(v-1,side)
                else: floor=street(*point(v-1,side))
                add(terms,-.0281-floor,.0281-floor)
    raise ValueError('Point Lobos substation fit did not converge')
