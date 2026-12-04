"""Bake mapped street surfaces from the committed SF snapshot (Pillow, NumPy and Shapely 2)."""
import argparse
import gzip
import json
import math
import struct
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from shapely import STRtree, union_all
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import split, substring

ROOT = Path(__file__).resolve().parents[1]


def geography():
    source = (ROOT / 'js/sf-geodata.js').read_text()
    return json.JSONDecoder().raw_decode(source.split('window.NYC.GEO = ', 1)[1])[0]


def read_bin(name):
    raw = (ROOT / 'data' / name).read_bytes()
    size, = struct.unpack_from('<I', raw, 4)
    return json.loads(raw[8:8+size]), raw[8+size:]


def rings(shape):
    if shape.is_empty:
        return []
    if shape.geom_type == 'Polygon':
        return [shape]
    return [part for part in shape.geoms if part.geom_type == 'Polygon']


def flat_ring(part):
    return [round(v, 2) for p in part.exterior.coords[:-1] for v in p]


def projectors():
    frame = json.loads((ROOT/'tools/frame.json').read_text())
    lat = math.radians(frame['lat0'])
    den = 1-.00669437999014*math.sin(lat)**2
    kx = math.radians(6378137*math.cos(lat)/math.sqrt(den))
    ky = math.radians(6378137*(1-.00669437999014)/den**1.5)
    return lambda p: ((p[0]-frame['lon0'])*kx,(frame['lat0']-p[1])*ky)


def building_outlines(include_masses=False):
    h, payload = read_bin('buildings-core.bin')
    floats = np.frombuffer(payload, dtype='<f4')
    verts = floats[h['tableFloats']:h['tableFloats']+h['vertexFloats']].reshape(-1,2)
    rows=floats[:h['tableFloats']].reshape(h['count'], -1)
    outlines=[Polygon(verts[int(r[3]):int(r[3]+r[4])]).buffer(0) for r in rows]
    if include_masses:
        masses=floats[h['tableFloats']+h['vertexFloats']:].reshape(-1,4)
        for row in rows:
            cs,sn=math.cos(row[5]),math.sin(row[5])
            for x,z,w,d in masses[int(row[6]):int(row[6]+row[7])]:
                outlines.append(Polygon([(x+i*w*cs+j*d*sn,z-i*w*sn+j*d*cs)
                                         for i,j in ((-.5,-.5),(-.5,.5),(.5,.5),(.5,-.5))]))
    return outlines


def bake(raw_dir):
    geo = geography()
    header, data = read_bin('groundmask-core.bin')
    w, h = header['w'], header['h']
    x0, z0 = header['originX'], header['originZ']
    classes = np.frombuffer(data, dtype=np.uint8).reshape(h, w)
    # Keep the original 1 m sampling. Rasterise at cell centres, not corners.
    def stamp(image, shape, value):
        draw = ImageDraw.Draw(image)
        for part in rings(shape):
            draw.polygon([(x-x0-.5, z-z0-.5) for x, z in part.exterior.coords], fill=value)

    roads = Image.new('L', (w, h))
    road_edges = Image.new('L', (w, h))
    shoulders = Image.new('L', (w, h))
    bay_roads, bay_verges = [], []
    graph = geo['roadGraph']
    nodes = np.array(graph['nodes']).reshape(-1, 2)
    buildings = building_outlines()
    building_index = STRtree(buildings)
    project = projectors()
    sidewalk_lines = []
    for feature in json.loads((raw_dir/'sidewalks-city.geojson').read_text())['features']:
        if float(feature['properties'].get('width_min') or 0)>0:
            sidewalk_lines.append(LineString([project(x) for x in feature['geometry']['coordinates']]))
    mapped_walk = STRtree(sidewalk_lines)
    unsurveyed_edges = []
    pinched = []
    street_nodes = {node for link in graph['links'] if not link[7] & 15 for node in link[:2]}
    for index, (a, b, name, width, _, _, inner, flags, *_) in enumerate(graph['links']):
        if flags & 5 == 5 and (a in street_nodes or b in street_nodes):
            # At a surface-street join the ramp slab and its parapets reach
            # wheel height. Keep the walking band beside that last span.
            ramp = LineString([nodes[a], *np.reshape(inner, (-1, 2)), nodes[b]])
            for node, start, end in [(a, 0, 28), (b, max(0, ramp.length-28), ramp.length)]:
                if node in street_nodes:
                    bay_roads.append(substring(ramp, start, end).buffer(width/2 + 1.1))
        if flags & 15:  # Do not pave over a tunnel, freeway or pedestrian way.
            continue
        line = LineString([nodes[a], *np.array(inner).reshape(-1, 2), nodes[b]])
        if not flags & 48 and width < 14 and line.length >= 12:
            # A nominal width can be a fallback. Inspect the inner half only:
            # a corner projection alone is not a pinched through lane.
            middle = substring(line,.25,.75,normalized=True)
            if buildings[building_index.nearest(middle)].distance(middle) < 2.7:
                pinched.append(index)
        corridor = line.buffer(width / 2, quad_segs=2)
        mission_bay = line.centroid.y > 1600 and line.centroid.x > 500
        # Named campus access roads, including Fifth, have no public traffic
        # lanes. Their existing asphalt still needs a discernible walking edge.
        if flags & 16 and not (mission_bay and graph['names'][name] and width >= 6):
            continue
        stamp(roads, corridor, 1)
        if not flags & 16 and line.length>=5:
            middle=line.interpolate(.5,normalized=True)
            if sidewalk_lines[mapped_walk.nearest(middle)].distance(middle)>5:
                unsurveyed_edges.append(corridor)
        stamp(road_edges, line.buffer(width/2+1.5, quad_segs=2), 1)
        # The newer Mission Bay streets run beyond the vintage curb-island survey.
        # Continue a flush walking verge there without inventing raised slabs.
        if mission_bay and width >= 6:
            verge = line.buffer(width/2+2.4, quad_segs=2)
            stamp(shoulders, verge, 1)
            bay_verges.append(verge)
        if line.bounds[2] > 475 and line.bounds[3] > 1575:
            bay_roads.append(corridor)

    islands = Image.new('L', (w, h))
    bay_islands = []
    lawns = {}
    frontage = STRtree(unsurveyed_edges)
    park_mask=Image.new('L',(w,h))
    for i, (flat, _, park, name, _, _, kind) in enumerate(geo['blocks']):
        island = Polygon(np.array(flat).reshape(-1, 2)).buffer(0)
        stamp(islands, island, 1)
        if island.bounds[2] > 475 and island.bounds[3] > 1575:
            bay_islands.append(island)
        if park <= .5 or kind == 'island' or name == 'Union Square':
            continue
        stamp(park_mask,island,1)
        if 'Pioneer Park' in name: continue
        sides=list(island.minimum_rotated_rectangle.exterior.coords)
        inset=min(2.4,min(math.dist(a,b) for a,b in zip(sides,sides[1:]))/3)
        edges=[unsurveyed_edges[j] for j in frontage.query(island.boundary.buffer(1.2))]
        if not edges: continue
        facing=island.boundary.intersection(union_all(edges).buffer(1.2))
        if facing.is_empty: continue
        lawn=island.difference(facing.buffer(inset))
        if lawn.area>=island.area/3:
            lawns[i]=[flat_ring(poly) for poly in rings(lawn)]

    road = np.asarray(roads).astype(bool)
    off_island = np.asarray(islands) == 0
    paint = np.full((h, w), 255, dtype=np.uint8)
    # The mask is 1 m while the drawn curb is a continuous outline. Extend the
    # road class below the lip rather than leaving unpainted lawn texels on it.
    paint[(classes == 2) & (np.asarray(road_edges) != 0) & (np.asarray(park_mask)==0)] = 0
    paint[(classes == 0) & ~road & off_island & (np.asarray(shoulders) != 0)] = 1
    runs = []
    for j in np.flatnonzero(np.any(paint != 255, axis=1)):
        row = paint[j]
        bounds = np.r_[0, np.flatnonzero(row[1:] != row[:-1])+1, w]
        for a, b in zip(bounds, bounds[1:]):
            if row[a] != 255:
                runs.extend((int(j*w+a), int(b-a), int(row[a])))
    print(f'{np.sum(paint==0)} asphalt cells, {np.sum(paint==1)} sidewalk cells; {len(lawns)} park islands')
    print(f'{len(pinched)} narrow road links constrained by mapped building faces')
    # Give the missing curb inventory a visible edge. Union before subtracting
    # the roadways so a slab cannot block an intersecting street.
    bounds = geo['box']
    domain = box(bounds['x0'],bounds['z0'],bounds['x1'],bounds['z1'])
    verges = union_all(bay_verges).intersection(domain).difference(union_all(bay_roads + bay_islands)).simplify(.12)
    masses=building_outlines(include_masses=True)
    # The arena replaces the generic building masses. Its ground-floor glass
    # drum, not the roof overhang, sets the edge of the public walking space.
    arena = geo['landmarks']['Chase Center']
    centre = np.array([arena['x'], arena['z']])
    glass = centre + .97 * (np.reshape(arena['ring'], (-1, 2)) - centre)
    masses.append(Polygon(glass).buffer(.3))
    # Let the mapped street trees stand in openings rather than pouring
    # sidewalk through their trunks. Limit the operation to this paving.
    trees = [Point(x,z) for x,z,_,_ in np.reshape(geo['trees'],(-1,4))]
    island_index=STRtree(bay_islands)
    def on_island(point):
        return len(island_index.query(point, predicate='within')) > 0
    for j in STRtree(trees).query(verges.buffer(3.5), predicate='intersects'):
        point=trees[j]
        # Match the street tree writer's half-metre search and 0.4 m inset.
        # Only its final planted centre needs a pit.
        if not on_island(point):
            for radius in (.5,1,1.5,2):
                for angle in range(8):
                    ux,uz=math.cos(angle*math.pi/4),math.sin(angle*math.pi/4)
                    near=Point(point.x+ux*radius,point.y+uz*radius)
                    inset=Point(near.x+.4*ux,near.y+.4*uz)
                    if on_island(near) and on_island(inset):
                        point=inset
                        break
                else:
                    continue
                break
            else:
                continue
        masses.append(point.buffer(.9, quad_segs=4))
    # Include bodies just outside the outline: the tyre can approach a kerb
    # from the road. Preserve normal building-side pavement away from that edge.
    nearby = STRtree(masses).query(verges.buffer(.34))
    bodies = union_all([masses[j] for j in nearby])
    road_side = union_all(bay_roads).boundary.buffer(.45)
    obstacles = bodies.buffer(.035).union(bodies.buffer(.34).intersection(road_side))
    verges=verges.difference(obstacles)
    ramps=sorted({project(f['geometry']['coordinates']) for f in json.loads((raw_dir/'curb-ramps-city.geojson').read_text())['features']
                  if f['properties'].get('crexist')=='1'})
    ramp_index=STRtree([Point(p) for p in ramps])
    walks = []
    boundaries = []
    curb_ramps = []
    todo = rings(verges)
    while todo:
        part = todo.pop()
        if part.area < 1:
            continue
        if part.interiors:
            hole = Polygon(part.interiors[0]).representative_point()
            cut = LineString([(hole.x,part.bounds[1]-1),(hole.x,part.bounds[3]+1)])
            todo.extend(rings(split(part,cut)))
        else:
            flat=flat_ring(part)
            # Rounding can collapse the narrow join between two tree pits.
            # Keep the original boundary and edge order rather than dropping
            # a whole city block or shifting the curb-wall edge indices.
            if not Polygon(np.reshape(flat,(-1,2))).is_valid:
                flat = [v for xy in part.exterior.coords[:-1] for v in xy]
            walks.append(flat)
            curb_ramps.append([round(c,2) for j in sorted(ramp_index.query(part.buffer(3),predicate='intersects')) for c in ramps[j]])
    # Discarded slivers don't own walls. Look for a neighbouring emitted
    # polygon across the edge, allowing only the rounding of a centimetre grid.
    emitted = [Polygon(np.reshape(flat, (-1, 2))) for flat in walks]
    index = STRtree(emitted)
    for i, poly in enumerate(emitted):
        coords = list(poly.exterior.coords)
        exterior = []
        for k, (a, b) in enumerate(zip(coords, coords[1:])):
            middle = Point((a[0]+b[0])/2, (a[1]+b[1])/2)
            if not any(j != i for j in index.query(middle, predicate='dwithin', distance=.008)):
                exterior.append(k)
        boundaries.append(exterior)
    print(f'{len(walks)} Mission Bay sidewalk outlines')
    return {'format':'sf-street-surfaces', 'version':1, 'lawns':lawns, 'runs':runs, 'pinched':pinched,
            'verges':walks, 'boundaries':boundaries,'ramps':curb_ramps}


def meter_sites(path):
    geo = geography()
    frame = json.loads((ROOT/'tools/frame.json').read_text())
    lat = math.radians(frame['lat0'])
    e2 = 6.69437999014e-3
    den = 1-e2*math.sin(lat)**2
    kx = math.radians(6378137*math.cos(lat)/math.sqrt(den))
    ky = math.radians(6378137*(1-e2)/den**1.5)
    graph = geo['roadGraph']
    nodes = np.array(graph['nodes']).reshape(-1, 2)
    roads, info = [], []
    for a, b, name, width, lanes, direction, inner, flags, *_ in graph['links']:
        if flags & 63 or width < (5.8 if direction else 8.5):
            continue
        roads.append(LineString([nodes[a], *np.array(inner).reshape(-1, 2), nodes[b]]))
        info.append((graph['names'][name], width))
    road_index = STRtree(roads)
    islands = [Polygon(np.array(b[0]).reshape(-1, 2)).buffer(0)
               for b in geo['blocks'] if b[-1] != 'island']
    curb_index = STRtree(islands)
    footprints=building_outlines(include_masses=True)
    blockers=STRtree(footprints)
    project=projectors()
    ramp_points={project(f['geometry']['coordinates']) for f in json.loads((path.parent/'curb-ramps-city.geojson').read_text())['features']
                 if f['properties'].get('crexist')=='1'}
    ramp_index=STRtree([Point(p) for p in ramp_points])
    # Snap inventory trees using the street tree builder's radial search.
    tree_points=[]
    all_curbs=STRtree([Polygon(np.reshape(b[0],(-1,2))).buffer(0) for b in geo['blocks']])
    def on_curb(x,z):
        return len(all_curbs.query(Point(x,z),predicate='within'))>0
    for tx,tz,_,_ in np.reshape(geo['trees'],(-1,4)):
        tree_points.append(Point(tx,tz))
        if not on_curb(tx,tz):
            for r in (.5,1,1.5,2):
                found=False
                for k in range(8):
                    dx,dz=math.cos(k*math.pi/4),math.sin(k*math.pi/4)
                    if on_curb(tx+dx*r,tz+dz*r) and on_curb(tx+dx*(r+.4),tz+dz*(r+.4)):
                        tree_points.append(Point(tx+dx*(r+.4),tz+dz*(r+.4)))
                        found=True
                        break
                if found: break
    tree_index=STRtree(tree_points)
    sites = set()
    for f in json.loads(path.read_text())['features']:
        p = f['properties']
        if (p['on_offstreet_type'], p['active_meter_flag'], p['meter_type']) != ('ON', 'M', 'SS'):
            continue
        lon, lat = f['geometry']['coordinates']
        spot = Point((lon-frame['lon0'])*kx, (frame['lat0']-lat)*ky)
        matches = [i for i in road_index.query(spot.buffer(26))
                   if info[i][0] == p['street_name'] and roads[i].distance(spot) < info[i][1]/2 + 3]
        if not matches:
            continue
        road = roads[min(matches, key=lambda i: roads[i].distance(spot))]
        s = road.project(spot)
        if min(s, road.length-s) < 12:
            continue
        shoulder = road.interpolate(s)
        dx, dz = spot.x-shoulder.x, spot.y-shoulder.y
        norm = math.hypot(dx, dz)
        if norm < 3.5:
            continue
        # The inventory point can sit in the parking space. Step outward only
        # to an actual curb lip and require a clear 2 m parking strip beside it.
        nearby = [islands[i] for i in curb_index.query(spot.buffer(3))]
        for offset in [0, .4, .8, 1.2, 1.6, 2, 2.4]:
            x, z = spot.x+offset*dx/norm, spot.y+offset*dz/norm
            inside, roadward = Point(x, z), Point(x-1.3*dx/norm, z-1.3*dz/norm)
            if not any(island.contains(inside.buffer(.22)) for island in nearby):
                continue
            if any(island.contains(roadward) for island in nearby):
                break
            sites.add((round(x*10), round(z*10), round(math.degrees(math.atan2(-dx, -dz)))))
            break
    # Keep representative real posts in dense banks. This bounds the geometry
    # and registered bodies without putting meters on the street opposite.
    kept = []
    cells = {}
    for x, z, angle in sorted(sites):
        yaw=math.radians(angle)
        for slide in (0,.5,-.5,1,-1,1.5,-1.5):
            xx,zz=round(x+10*slide*math.cos(yaw)),round(z-10*slide*math.sin(yaw))
            p=Point(xx/10,zz/10)
            if (not on_curb(p.x,p.y) or blockers.query(p.buffer(.27),predicate='intersects').size
                    or tree_index.query(p.buffer(.70),predicate='intersects').size
                    or ramp_index.query(p.buffer(1.6),predicate='intersects').size):
                continue
            x,z=xx,zz
            break
        else:
            continue
        cell = x//100, z//100
        if any((x-a)**2+(z-b)**2 < 100**2
               for i in range(cell[0]-1, cell[0]+2) for j in range(cell[1]-1, cell[1]+2)
               for a, b in cells.get((i,j), ())):
            continue
        kept.append((x,z,angle))
        cells.setdefault(cell, []).append((x,z))
    print(f'{len(kept)} of {len(sites)} active on-street single-space meter sites at 10 m spacing')
    return b''.join(struct.pack('<hhh', *site) for site in kept)


def write_bin(name, header, payload=b'', check=False):
    text = json.dumps(header, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    raw = b'SFB1' + struct.pack('<I', len(text)) + text + payload
    path = ROOT / 'data' / (name + '.bin')
    packed = path.with_suffix('.bin.gz')
    if check:
        if path.read_bytes() != raw or gzip.decompress(packed.read_bytes()) != raw:
            raise ValueError(f'Stale {name} data')
    else:
        path.write_bytes(raw)
        packed.write_bytes(gzip.compress(raw, mtime=0))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    parser.add_argument('--meters', type=Path, default=ROOT/'data/raw/datasf/parking-meters-city.geojson')
    args = parser.parse_args()
    write_bin('street-surfaces', bake(args.meters.parent), meter_sites(args.meters), check=args.check)
