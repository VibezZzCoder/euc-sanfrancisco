"""Pack native street survey NDJSON and an original v3 frontage file into v4 (no third-party dependencies)."""
import argparse
import gzip
import hashlib
import json
import math
from pathlib import Path
import struct


def columns(data, width):
    return b''.join(data[i::width] for i in range(width))


def pack(original, survey, painted):
    offset = 8 + int.from_bytes(original[4:8], 'little')
    header = json.loads(original[8:offset])
    if header['version'] != 3:
        raise ValueError('Expected the unfitted v3 authoring bake')
    n = header['count']
    rows = bytearray(original[offset:offset+24*n])
    entries = original[offset+24*n:]
    previous = 0
    for pos in range(20, len(rows), 24):
        index, = struct.unpack_from('<I', rows, pos)
        struct.pack_into('<I', rows, pos, index-previous)
        previous = index
    units = len(entries)//4
    bits = bytearray((units+7)//8)
    profiles = {}
    drops = []
    visited = set()
    if len(entries) % 4:
        raise ValueError('Incomplete original unit record')
    for line in survey:
        r = json.loads(line)
        if not 0 <= r['id'] < n or r['id'] in visited:
            raise ValueError(f"Duplicate source ordinal {r['id']}")
        visited.add(r['id'])
        if r['low'] is not None and r['bottom'] > r['low']:
            # Whole two-centimetre ticks keep the original GPU entry datums exactly representable.
            drops.append([r['id'], math.ceil((r['bottom']-r['low']+.001)*50)])
        for unit in r['units']:
            profile = [0]*16
            for name, section in unit['points'].items():
                start = {'sill':0, 'garage':5, 'foot':10}[name]
                # 1.25 cm quantisation upwards, with 1 mm clearance against float32 rounding.
                heights = [math.ceil((s['y']-section['old']+.001)*80) if s else 0 for s in section['stations']]
                for j, q in enumerate(heights):
                    # The first station is absolute, the second is a slope and the
                    # remaining three are changes of slope. Linear walks compress well.
                    if j == 0:
                        delta = q
                    elif j == 1:
                        delta = q-heights[j-1]
                    else:
                        delta = q-2*heights[j-1]+heights[j-2]
                    profile[start+j] = delta
                    if section['stations'][j]:
                        profile[15] |= 1 << (start+j)
            index = unit['entry']
            if not 0 <= index < units or index in profiles:
                raise ValueError(f'Invalid opening index {index}')
            bits[index//8] |= 1 << (index%8)
            profiles[index] = struct.pack('<16h', *profile)
    if len(visited) != 161475:
        raise ValueError(f'Incomplete native survey: {len(visited)} surviving buildings')
    # Key the seven authored stoops by the centre of the first riser in world space.
    # A moved model must be surveyed again instead of inheriting a neighbour's fit.
    sisters = []
    for row in painted:
        x, z = row['points'][2]
        if len(row['stations']) != 5 or not all(row['stations']):
            raise ValueError('Painted Ladies stoop no longer meets a fitted walk')
        sisters.append([round(x, 3), round(z, 3), *[round(p['y'], 4) for p in row['stations']]])
    if len(sisters) != 7:
        raise ValueError('Incomplete Painted Ladies survey')
    meta = dict(header, version=4, paintedStoops=sisters, units=units, active=len(profiles), drops=sorted(drops),
                basePayloadSHA256=hashlib.sha256(original[offset:]).hexdigest())
    text = json.dumps(meta, separators=(',', ':')).encode()
    text += b' '*(-len(text)%8)
    profile_bytes = b''.join(profiles[i] for i in sorted(profiles))
    return b''.join([b'SFB1', struct.pack('<I', len(text)), text, columns(rows,24), columns(entries,4), bits, columns(profile_bytes,32)])


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ['original','survey','painted','output']:
        parser.add_argument(arg, type=Path)
    args = parser.parse_args()
    with args.survey.open() as stream:
        payload = pack(args.original.read_bytes(), stream, json.loads(args.painted.read_text()))
    compressed = gzip.compress(payload, compresslevel=9, mtime=0)
    if len(compressed) > 2618217*1.05:
        raise ValueError(f'Frontage download exceeds budget: {len(compressed)} bytes')
    args.output.write_bytes(payload)
    args.output.with_suffix('.bin.gz').write_bytes(compressed)
    print(f'{len(payload)} raw bytes; {len(compressed)} gzip bytes')
