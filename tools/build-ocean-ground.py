"""Bake data/patches/ocean-ground.bin (format sf-ocean-ground, version 3).

1. Seed: tools/fit-ocean-ground.py (the survey shelf, beach and author controls
   of the first round) gives target heights on the native 8 m grid.
2. Mouths: the four single crossings (Balboa, Cabrillo, Fulton, JFK) move their
   seam east to the outer edge of the inland greenway, so the greenway crosses
   each street on site ground, and they own the street's whole outer width
   (sidewalks included). Lincoln and Sloat stay street-drawn junctions.
3. Fit: tools/ocean_fit.py, one linear programme over the shared grid with the
   carriageway, walk, apron and bank limits as constraints.

The payload is the millimetre corrections to native vertices only; there are no
fine apron fields any more (both tiers draw and ride the same 8 m triangles).
Usage: python3 tools/build-ocean-ground.py [--check] [--report FILE]
"""
import argparse
import gzip
import importlib.util
import json
import struct
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from ocean_site import Site, read_bin, DATA  # noqa: E402
from ocean_fit import Fit  # noqa: E402
from ocean_regions import SEAM_EAST  # noqa: E402

RECORD = np.dtype([('index', '<u4'), ('mm', '<i2')])


def seed():
    spec = importlib.util.spec_from_file_location('fit_ocean_ground', HERE/'fit-ocean-ground.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    payload = module.bake()
    end = 8+int.from_bytes(payload[4:8], 'little')
    header = json.loads(payload[8:end])
    records = np.frombuffer(payload, RECORD, header['count'], end)
    return header, records


def outer_widths(cnn, pin):
    h, raw = read_bin('region/streets.bin')
    nodes = np.frombuffer(raw, '<f4', count=2*h['nodes']).astype(float).reshape(-1, 2)
    for i in range(h['links']):
        o = 8*h['nodes']+24*i
        a, b, code = struct.unpack_from('<HHI', raw, o)
        if code != cnn:
            continue
        for near, reverse in ((a, True), (b, False)):
            if np.linalg.norm(nodes[near]-pin) < .05:
                left, right = np.array(struct.unpack_from('<HH', raw, o+16))*.01
                return (right, left) if reverse else (left, right)
    raise ValueError(f'No terminal chord for {cnn}')


def mouths(site, header):
    """Version-3 mouth records: seam, inward, outer half widths, apron length."""
    out = []
    pins = [link['points'][0] for link in site.links[::2]]+[site.links[-1]['points'][-1]]
    for index, m in enumerate(header['mouths']):
        if m.get('arms'):
            out.append(dict(cnn=m['cnn'], seam=m['seam'], inward=m['inward'], left=m['left'],
                            right=m['right'], length=m['length'], arms=m['arms']))
            continue
        spec = dict(cnn=m['cnn'], seam=m['seam'], inward=m['inward'], left=m['left'], right=m['right'],
                    length=m['length'])
        if 1 <= index <= 4:
            (cx, cz), (ux, uz) = m['seam'], m['inward']
            # Curb widths of the old record; outer (sidewalk) widths from the graph.
            # The graph's sides are seen looking outward along the terminal chord;
            # the record's s axis looks inward, so the sides swap.
            ol, orr = outer_widths(m['cnn'], np.array(pins[index]))
            left, right = max(orr, m['left']), max(ol, m['right'])

            def east_gap(d):
                worst = -1e9
                for s in (-left, 0., right):
                    x, z = cx-d*ux-s*uz, cz-d*uz+s*ux
                    worst = max(worst, site.centre(z)+site.half(z)+SEAM_EAST-x)
                return worst
            d0, d1 = 0., 40.
            for _ in range(60):
                mid = (d0+d1)/2
                d0, d1 = (mid, d1) if east_gap(mid) > 0 else (d0, mid)
            d = round(d1+.5, 2)
            spec.update(seam=[cx-d*ux, cz-d*uz], left=round(left, 2), right=round(right, 2),
                        curb=[m['left'], m['right']], length=round(m['length']+d, 2), single=True)
        out.append(spec)
    return out


def bake(log=print):
    site = Site()
    old, records = seed()
    header = dict(old, mouths=mouths(site, old))
    H1 = site.native.copy()
    H1.ravel()[records['index']] += records['mm']*.001
    # Street-owned ground and the town east of the site (beyond the single seams'
    # line) return to the untouched survey: the first shelf feathered 32 m inland
    # under the crossing streets and the corner houses.
    g = site.grid
    j, i = np.divmod(records['index'].astype(np.int64), g['w'])
    x, z = site.vertex_xz(j, i)
    town = x > site.centre(z)+site.half(z)+SEAM_EAST
    H1.ravel()[records['index'][town]] = site.native.ravel()[records['index'][town]]
    fit = Fit(site, header, H1)
    street = np.unique(fit.vid[fit.cl['arm_outside']])
    H1.ravel()[street] = site.native.ravel()[street]
    H = fit.solve(records['index'], log=log)
    delta = np.rint((H-site.native)*1000).astype(np.int64)
    flat = delta.ravel()
    index = np.flatnonzero(flat)
    if np.abs(flat[index]).max() > 32767:
        raise ValueError('Pacific shelf correction overflows int16')
    out = np.zeros(len(index), RECORD)
    out['index'], out['mm'] = index, flat[index]
    meta = {'format': 'sf-ocean-ground', 'version': 3, 'step': 8, 'count': len(out), 'mouths': header['mouths']}
    text = json.dumps(meta, separators=(',', ':')).encode()
    text += b' '*(-len(text) % 4)
    return b'SFB1'+struct.pack('<I', len(text))+text+out.tobytes(), fit


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    parser.add_argument('--report')
    args = parser.parse_args()
    payload, fit = bake()
    if args.report:
        cx, cz = fit.cl['centroid']
        rows = []
        for (tag, t), v in sorted(fit.slack, key=lambda q: -q[1]):
            if tag in ('seat-envelope', 'flight-envelope'):
                x, z = t
            elif tag == 'under-slab':
                j, i = divmod(int(t), fit.site.grid['w'])
                x, z = fit.site.vertex_xz(j, i)
            else:
                k = t if np.ndim(t) == 0 else t[0]
                x, z = cx[k], cz[k]
            rows.append(dict(limit=tag, over=round(float(v), 4), x=round(float(x), 2), z=round(float(z), 2)))
        Path(args.report).write_text(json.dumps(rows, indent=1))
    for suffix, data in (('', payload), ('.gz', gzip.compress(payload, mtime=0))):
        path = DATA/('patches/ocean-ground.bin'+suffix)
        if args.check:
            if path.read_bytes() != data:
                raise SystemExit(f'Stale {path}')
        else:
            path.write_bytes(data)
    print('ok' if args.check else f'wrote {len(payload)} bytes')


if __name__ == '__main__':
    main()
