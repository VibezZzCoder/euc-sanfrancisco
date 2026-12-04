"""Bake eastern Golden Gate Park planting from local records and authored clearings.
Requires Pillow and NumPy; run from any directory, with --check to verify committed bytes.
"""
import argparse
import gzip
import json
import math
from pathlib import Path
import random
import struct

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
REGION = ROOT / 'data/region'
RAW = ROOT / 'data/raw/datasf'
X0, Z0 = -7256, 1456
W, H = 704, 300
CELL = 4
# Clearings in world metres. These are landscape compositions, not surveyed edges.
# The conservatory axis and the Concourse are deliberately left open end-to-end.
OPEN = [(-5132, 1834, 142, 90), (-5800, 2010, 208, 185), (-5960, 2108, 86, 84),
        (-4760, 2140, 135, 60), (-4788, 2414, 158, 74), (-4950, 2210, 89, 78),
        (-5155, 2122, 85, 120), (-5470, 2110, 116, 55), (-5680, 2372, 152, 107),
        (-6250, 2360, 86, 85), (-6460, 2140, 92, 68), (-6250, 1715, 93, 47)]
PATHS = [[(-4573,1919),(-4748,2060),(-4790,2115),(-4870,2170),(-5005,2198),(-5070,2151),(-5160,2113),(-5260,2118),(-5410,2060),(-5640,1990)],
         [(-4850,1964),(-4820,2040),(-4788,2115)],
         [(-5681,1792),(-5650,1925),(-5640,1990),(-5730,1970),(-5900,2080)]]


def blob(path):
    data = path.read_bytes()
    n, = struct.unpack_from('<I', data, 4)
    return json.loads(data[8:8+n]), memoryview(data)[8+n:]


def screen(x,z):
    return ((x-X0)/CELL, (z-Z0)/CELL)


def features(name):
    # The city's raw snapshots have one GeoJSON feature per line.
    for line in (RAW / (name+'-city.geojson')).open():
        if line.startswith('{"type":"Feature",'):
            yield json.loads(line.rstrip().rstrip(','))


frame = json.loads((ROOT/'tools/frame.json').read_text()); phi = math.radians(frame['lat0'])
q = 1-6.69437999014e-3*math.sin(phi)**2
kx = math.pi/180*6378137*math.cos(phi)/math.sqrt(q)
kz = math.pi/180*6378137*(1-6.69437999014e-3)/q**1.5


def project(point):
    return screen((point[0]-frame['lon0'])*kx,(frame['lat0']-point[1])*kz)


def routes():
    lines = []
    for f in features('streets'):
        props = f['properties']; cnn = int(props['cnn'])
        if props['streetname'] != 'JOHN F KENNEDY DR' or not 7530101 <= cnn <= 7540000: continue
        points = [[round(X0+x*CELL,1),round(Z0+z*CELL,1)] for x,z in map(project,f['geometry']['coordinates'])]
        lines.append(dict(cnn=cnn, width=7 if cnn<7531000 else 12, points=points))
    # Paired garden walks meet the steps; the centre remains a planted panel.
    def garden(x,z):
        c,s=math.cos(-.103),math.sin(-.103)
        return [round(-5122.8+c*x-s*z,1),round(1787.7+s*x+c*z,1)]
    for side in [-1,1]:
        points=[garden(x*side,z) for x,z in [(0,122),(12,106),(9,77),(7,54),(0,49)]]
        lines.append(dict(cnn=0,formal=True,width=3.6,points=points))
    for path in PATHS:
        lines.append(dict(cnn=0,width=4,points=path))
    return lines


def clearances(lines):
    park = Image.new('L',(W,H)); pen = ImageDraw.Draw(park)
    for f in features('parks'):
        if not f['properties']['property_name'].startswith('Golden Gate Park - Section'): continue
        for rings in f['geometry']['coordinates']:
            for i,ring in enumerate(rings): pen.polygon([project(p) for p in ring],fill=255 if i==0 else 0)
    # Crossover curves southeast; avoid planting the Panhandle or the western park.
    pen.polygon([screen(x,z) for x,z in [(X0,Z0),(-7050,Z0),(-7050,1860),(-6830,1940),(-6640,2520),(-6630,2700),(X0,2700)]],fill=0)
    pen.rectangle([screen(-4540,Z0),(W,H)],fill=0)
    h,data=blob(REGION/'groundmask.bin'); raster=bytearray()
    for run, in struct.iter_unpack('<I',data): raster.extend(bytes([run&255])*(run>>8))
    for j in range(H):
        for i in range(W):
            k=(j+(Z0-h['originZ'])//4)*h['w']+i+(X0-h['originX'])//4
            if raster[k] not in (2,5): park.putpixel((i,j),0)
    plant=park.copy(); draw=ImageDraw.Draw(plant)
    verge=Image.new("L",(W,H),255); edge=ImageDraw.Draw(verge)
    owned={r['cnn'] for r in lines}
    for name in ['streets','curbs','sidewalks']:
        for f in features(name):
            geom=f['geometry'];segments=geom['coordinates'] if geom['type']=='MultiLineString' else [geom['coordinates']]
            for line in segments:
                pts=[project(p) for p in line];xs,zs=zip(*pts)
                if max(xs)<-4 or min(xs)>W+4 or max(zs)<-4 or min(zs)>H+4:continue
                # The sidewalk inventory is a centreline, not surveyed walk edges.
                width={'streets':6,'curbs':3,'sidewalks':7}[name]
                draw.line(pts,fill=0,width=width)
                # Existing independent sidewalks and non-park streets keep their clearance.
                if name=='sidewalks' or (name=='streets' and int(f['properties']['cnn']) not in owned):
                    edge.line(pts,fill=0,width=3 if name=='sidewalks' else width)
    for file in json.loads((REGION/'manifest.json').read_text())['buildings']['files']:
        h,data=blob(ROOT/file['url'])
        if not (X0-1250<h['originX']<X0+W*4+125 and Z0-1250<h['originZ']<Z0+H*4+125): continue
        for ix,iz,_,__,w,d,a in struct.iter_unpack('<7i',data):
            x,z=h['originX']+ix*.1,h['originZ']+iz*.1;angle=a*.0001
            c,s=math.cos(angle),math.sin(angle);u,v=w*.05+4,d*.05+4
            corners=[screen(x+c*dx+s*dz,z-s*dx+c*dz) for dx,dz in [(-u,-v),(-u,v),(u,v),(u,-v)]]
            for pen in (edge,draw): pen.polygon(corners,fill=0)
    for pts in PATHS:draw.line([screen(x,z) for x,z in pts],fill=0,width=4)
    for x,z,rx,rz in OPEN:draw.ellipse([screen(x-rx,z-rz),screen(x+rx,z+rz)],fill=0)
    # Existing trees and their physical trunks remain independently owned by region.js.
    _,data=blob(REGION/'trees.bin')
    for x,_,z,h in struct.iter_unpack('<4f',data):
        if X0<x<X0+W*4 and Z0<z<Z0+H*4: draw.ellipse([screen(x-6,z-6),screen(x+6,z+6)],fill=0)
    for route in lines:
        pts=[screen(*pt) for pt in route['points']]
        for pen in (edge,draw): pen.line(pts,fill=0,width=math.ceil((route['width']+2)/CELL))
    for x,z,rx,rz in OPEN: edge.ellipse([screen(x-rx,z-rz),screen(x+rx,z+rz)],fill=0)
    return park,plant.filter(ImageFilter.MinFilter(3)),verge


def bake():
    lines=routes();park, allowed, verge=clearances(lines);rng=random.Random(96591);trees=[];shade=Image.new('L',(W,H));p=ImageDraw.Draw(shade)
    for zbase in range(12,H*CELL-12,16):
        for xbase in range(12,W*CELL-12,16):
            x=xbase+rng.randrange(-6,7);z=zbase+rng.randrange(-6,7)
            if not allowed.getpixel((x//4,z//4)): continue
            wave=math.sin(x/73+.8*math.cos(z/65))+math.sin(z/54+x/84)
            if rng.random()>.73+.12*wave:continue
            species=rng.choices([0,1,2],weights=[5,3,2])[0];height=rng.randint(16,26)+(6 if species==2 else 0)
            seed=rng.randrange(256);trees.append((x,z,height,species,seed))
            r=height*.52;p.ellipse([(x-r)/4,(z-r)/4,(x+r)/4,(z+r)/4],fill=230)
    # Tall trees along the car-free drive arch over its edge. Reuse the same
    # admission mask as the belts so a planting never cuts into a walk or bed.
    assert all(allowed.getpixel((x//4,z//4)) for x,z,*_ in trees)
    existing={(round((x-X0)/5),round((z-Z0)/5)) for x,_,z,_ in struct.iter_unpack('<4f',blob(REGION/'trees.bin')[1])}
    occupied=existing|{(round(x/5),round(z/5)) for x,z,*_ in trees}
    for route in lines:
        pts=route['points']; station=0; next_tree=[3,8]
        for (ax,az),(bx,bz) in zip(pts,pts[1:]):
            dx,dz=bx-ax,bz-az; length=math.hypot(dx,dz)
            if length<.01: continue
            for lane,side in enumerate([-1,1]):
                while next_tree[lane]<station+length:
                    st=next_tree[lane]; t=(st-station)/length; next_tree[lane]+=rng.uniform(8,14)
                    for offset in [3,5,7,9,12]:
                        cross=(route['width']/2+offset)*side
                        x=round(ax+t*dx-dz/length*cross-X0); z=round(az+t*dz+dx/length*cross-Z0)
                        if not(0<=x<W*CELL and 0<=z<H*CELL and verge.getpixel((x//4,z//4))): continue
                        i,j=round(x/5),round(z/5)
                        if any((i+u,j+v) in occupied for u,v in [(0,0),(1,0),(-1,0),(0,1),(0,-1)]): continue
                        occupied.add((i,j)); species=(int((x+z*.45)/76)+lane)%3
                        height=rng.randint(24,32)+(4 if species==2 else 0)
                        trees.append((x,z,height,species,rng.randrange(256)))
                        p.ellipse([(x-15)/CELL,(z-15)/CELL,(x+15)/CELL,(z+15)/CELL],fill=232);break
            station+=length
    # Reserve sightlines at the five junctions where the outer street layer
    # flares beyond the centreline clearance. Check the actual rounded ribbon
    # elsewhere, particularly at the two forks near Stanyan.
    mouths=[(-6796,1999,52),(-6310,1960,9),(-5817,1807,9),(-4713,2017,9),(-4816,1958,9)]
    segments=[]
    for route in lines:
        for a,b in zip(route['points'],route['points'][1:]):
            dx,dz=b[0]-a[0],b[1]-a[1];length=math.hypot(dx,dz)
            segments.append((*a,dx/length,dz/length,length,route['width']/2))
    def clears_ribbons(tree):
        x,z,h,*_=tree;x+=X0;z+=Z0
        if any(math.hypot(x-cx,z-cz)<r for cx,cz,r in mouths): return False
        for ax,az,ux,uz,length,r in segments:
            t=max(0,min(length,(x-ax)*ux+(z-az)*uz))
            if math.hypot(x-ax-t*ux,z-az-t*uz)<r+.023*h+1: return False
        return True
    trees=[tree for tree in trees if clears_ribbons(tree)]
    assert len({(x,z) for x,z,*_ in trees})==len(trees)
    assert 1200<len(trees)<7000 and all(any(t[3]==s for t in trees) for s in range(3))
    shade=shade.filter(ImageFilter.GaussianBlur(1.5)).resize((W//2,H//2),Image.Resampling.BOX)
    park=park.resize(shade.size,Image.Resampling.BOX)
    tone=bytearray()
    for index,(a,b) in enumerate(zip(shade.tobytes(),park.tobytes())):
        x=index%shade.width;z=index//shade.width
        # Interwoven dry and moist patches, broad enough to survive the skyline view.
        patches=.5+.23*math.sin(x*.11+math.sin(z*.15))+.17*math.sin(z*.19-x*.13)+.1*math.cos(z*.43+x*.26)
        tone.append(round((18+41*patches+a*.76)*b/255))
    # Visitor circuit between the museums; the access roads and MLK remain streets.
    for f in features('streets'):
        cnn=int(f['properties']['cnn'])
        if cnn not in (4324002,4324003,4324004,12011000,12012000): continue
        pts=[[round(X0+x*CELL,1),round(Z0+z*CELL,1)] for x,z in map(project,f['geometry']['coordinates'])]
        lines.append(dict(cnn=cnn,width=7,visitor=True,points=pts))
    # Stanyan is a boundary street. Stop all three park strips at the inner
    # sidewalk edge; their two CNNs remain categorically replaced end-to-end.
    for route in lines:
        pts=route['points'];first=pts[0]
        if math.dist(first,(-4572.8,1919.4))>1:continue
        while len(pts)>1:
            x,z=pts[1];d=-4572.8+.162*(z-1919.4)-x
            if d<12:pts.pop(0);continue
            ax,az=pts[0];start=-4572.8+.162*(az-1919.4)-ax
            t=(12-start)/(d-start);pts[0]=[round(ax+(x-ax)*t,2),round(az+(z-az)*t,2)];break
    # Accessible side walk to the terrace, clear of the stair and flower beds.
    side=[[round(-5122.8+math.cos(-.103)*u-math.sin(-.103)*v,2),
           round(1787.7+math.sin(-.103)*u+math.cos(-.103)*v,2)]
          for u,v in [(-50,95),(-42,95),(-42,26),(-36.5,26)]]
    lines.append(dict(cnn=0,formal=True,width=3.2,points=side))
    from gg_park_grades import fit_grades
    from gg_park_right_of_way import trim_routes
    graph=REGION/'streets.bin'
    if not graph.exists(): graph=ROOT.parent/'wt-sf-streets/data/region/streets.bin'
    # Stop the meadow spurs at Bowling Green and Pelosi. The previous
    # continuous shortcut across the Hollow required a 5.75 m embankment.
    meadow=next(r for r in lines if r['points']==PATHS[0]); meadow['points']=PATHS[0][:6]+[(-5131,2126)]
    lines.append(dict(cnn=0,width=4,points=[(-5362,2080),*PATHS[0][-2:]]))
    branch=next(r for r in lines if r['points']==PATHS[2]); branch['points']=PATHS[2][:3]+[(-5673,1976),(-5690.57,1982.47),(-5705.21,1966.10)]
    lines=trim_routes(lines,graph)
    grades=fit_grades(ROOT,lines,blob)
    head=json.dumps(dict(format='sf-gg-woodland',version=1,x0=X0,z0=Z0,w=W//2,h=H//2,cell=8,count=len(trees),routes=lines,grades=grades),separators=(',',':')).encode()
    head+=b' '*((-len(head))%4);print(len(trees),'trees;',sum(t[-1]<96 for t in trees),'Light')
    return b'SFB1'+struct.pack('<I',len(head))+head+tone+b''.join(struct.pack('<HHBBB',*t) for t in trees)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--check',action='store_true');args=parser.parse_args()
    data=bake();path=ROOT/'data/patches/gg-woodland.bin'
    for target,payload in [(path,data),(path.with_suffix('.bin.gz'),gzip.compress(data,mtime=0))]:
        if args.check:
            if target.read_bytes()!=payload: raise SystemExit(f'Stale {target}')
        else: target.write_bytes(payload)
