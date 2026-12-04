"""Reproject the paired DataSF Upper Great Highway links. No network access."""
import argparse
import gzip
import json
import math
from pathlib import Path
import struct

ROOT = Path(__file__).resolve().parents[1]
frame = json.loads((ROOT / 'tools/frame.json').read_text())
lat = math.radians(frame['lat0'])
q = 1 - .00669437999014 * math.sin(lat)**2
kx = math.pi / 180 * 6378137 * math.cos(lat) / math.sqrt(q)
kz = math.pi / 180 * 6378137 * (1 - .00669437999014) / q**1.5
links = []
rim_road = []
with (ROOT / 'data/raw/datasf/streets-city.geojson').open() as source:
    for line in source:
        if '"streetname":"GREAT HWY"' not in line and '"cnn":"10544000"' not in line:
            continue
        feature = json.loads(line.strip().rstrip(','))
        cnn = int(feature['properties']['cnn'])
        if not 6431101 <= cnn <= 6436201 and cnn != 10544000:
            continue
        points = [[round((lon-frame['lon0'])*kx, 2), round((frame['lat0']-lat)*kz, 2)]
                  for lon, lat in feature['geometry']['coordinates']]
        if cnn == 10544000:
            rim_road = points
        else:
            links.append(dict(cnn=cnn, points=points))

assert len(links) == 12 and len(rim_road) > 2
head = json.dumps(dict(format='sf-ocean-highway', version=1, rimRoad=rim_road, links=sorted(links, key=lambda l:l['cnn'])),
                  separators=(',', ':')).encode()
head += b' ' * (-len(head) % 4)
data = b'SFB1' + struct.pack('<I', len(head)) + head
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--check', action='store_true')
check = parser.parse_args().check
for name, payload in [('ocean-highway.bin', data), ('ocean-highway.bin.gz', gzip.compress(data, mtime=0))]:
    path = ROOT / 'data/patches' / name
    if check:
        if path.read_bytes() != payload:
            raise SystemExit(f'Stale {path}')
    else:
        path.write_bytes(payload)
