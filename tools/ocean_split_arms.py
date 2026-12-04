"""Keep the six surveyed Lincoln / Sloat entry sections, sidewalks included."""
import struct

import numpy as np


def arm_sections(streets, pin, cnns):
    header, raw = streets
    nodes = np.frombuffer(raw, '<f4', count=2*header['nodes']).reshape(-1, 2).astype(float)
    arms = []
    for i in range(header['links']):
        offset = 8*len(nodes) + 24*i
        a, b, cnn = struct.unpack_from('<HHI', raw, offset)
        if cnn not in cnns:
            continue
        left, right = np.array(struct.unpack_from('<HH', raw, offset+16))*.01
        for near, far in ((a,b),(b,a)):
            if np.linalg.norm(nodes[near]-pin) > .05:
                continue
            direction = nodes[near]-nodes[far]
            direction /= np.linalg.norm(direction)
            if far == b:
                left, right = right, left
            arms.append(dict(cnn=cnn, seam=nodes[far].tolist(), inward=direction.tolist(),
                             left=left, right=right, length=12))
    if sorted(arm['cnn'] for arm in arms) != sorted(cnns):
        raise ValueError('Missing or duplicated terminal street chord')
    return sorted(arms, key=lambda arm: arm['cnn'])


def fixed_section_weight(x, z, arms):
    """Native vertices under the entire cross-section, with a smooth inland join."""
    weight = np.zeros_like(x, dtype=float)
    for arm in arms:
        cx, cz = arm['seam']; ux, uz = arm['inward']
        t = (x-cx)*ux + (z-cz)*uz
        side = (z-cz)*ux - (x-cx)*uz
        # One native cell diagonal guarantees every triangle crossing the seam
        # has its original vertices. The rectangles overlap in the junction fan.
        distance = np.maximum.reduce([t-12, -64-t, -arm['left']-side, side-arm['right']])
        u = np.clip((distance-12)/12, 0, 1)
        weight = np.maximum(weight, 1-u*u*(3-2*u))
    return weight
