"""Shared reading of the Pacific edge inputs (native 8 m grid, highway, mouths).

Used by tools/build-ocean-ground.py (the fit) and its census. No downloads.
"""
import json
import math
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'data'
STEP = 8.0
UNPINCH = 22.0


def read_bin(name):
    buf = (DATA / name).read_bytes()
    end = 8 + int.from_bytes(buf[4:8], 'little')
    return json.loads(buf[8:end]), memoryview(buf)[end:]


def native_grid():
    h, buf = read_bin('light-terrain.bin')
    g = h['city']
    heights = np.frombuffer(buf, '<f4', count=g['w']*g['h']).reshape(g['h'], g['w']).astype(np.float64)
    return g, heights, h['waterLevel']


def highway_rows(links):
    """The runtime's rows (js/sf-ocean.js highwayRows): centre x, half width, z."""
    def at_z(pts, z):
        for i, p in enumerate(pts):
            if p[1] >= z:
                if i == 0:
                    return pts[0][0]
                (x0, z0), (x1, z1) = pts[i-1], pts[i]
                return x0+(x1-x0)*(z-z0)/(z1-z0)
        return pts[-1][0]
    rows = []
    for i in range(0, len(links), 2):
        a, b = links[i]['points'], links[i+1]['points']
        start, end = a[0][1], a[-1][1]
        count = math.ceil((end-start)/4)
        for k in range(1 if i else 0, count+1):
            z = start+(end-start)*k/count
            east, west = at_z(a, z), at_z(b, z)
            rows.append([z, east, west])
    rows = np.array(rows)
    # DataSF joins both carriageways in one node at every junction. Through the
    # four single crossings (Balboa, Cabrillo, Fulton, JFK) the carriageways keep
    # their alignment: replace +-UNPINCH m by the straight chord between the two
    # sides. Lincoln and Sloat are street-drawn junctions; both ends converge.
    raw = rows.copy()
    for k in range(2, len(links)-2, 2):
        zn = links[k]['points'][0][1]
        if not 1400 < zn < 2400:
            continue
        za, zb = zn-UNPINCH, zn+UNPINCH
        for col in (1, 2):
            va, vb = np.interp(za, raw[:, 0], raw[:, col]), np.interp(zb, raw[:, 0], raw[:, col])
            m = (raw[:, 0] > za) & (raw[:, 0] < zb)
            rows[m, col] = va+(vb-va)*(raw[m, 0]-za)/(zb-za)
    east, west = rows[:, 1], rows[:, 2]
    return np.stack([rows[:, 0], (east+west)/2, np.abs(east-west)/2+4.5, east, west], 1)


class Site:
    def __init__(self):
        self.grid, self.native, self.water = native_grid()
        hw, _ = read_bin('patches/ocean-highway.bin')
        self.links = hw['links']
        self.rim = np.array(hw['rimRoad'])
        self.rows = highway_rows(self.links)
        self.rz = self.rows[:, 0]
        m, buf = read_bin('region/groundmask.bin')
        self.mask_header = m
        runs = np.frombuffer(buf, '<u4')
        self.run_end = np.cumsum(runs >> 8)
        self.runs = runs
        self.water_class = m['classes'].index('water')

    # --- highway geometry by z -------------------------------------------
    def centre(self, z):
        return np.interp(z, self.rz, self.rows[:, 1])

    def half(self, z):
        return np.interp(z, self.rz, self.rows[:, 2])

    def tangent(self, z):
        """Unit (x, z) direction of the highway at z (southward)."""
        dz = 2.0
        dx = self.centre(z+dz)-self.centre(z-dz)
        n = np.hypot(dx, 2*dz)
        return dx/n, 2*dz/n

    def wet(self, x, z):
        m = self.mask_header
        k = ((np.floor((z-m['originZ'])/m['cell'])*m['w'] + np.floor((x-m['originX'])/m['cell']))).astype(np.int64)
        return (self.runs[np.searchsorted(self.run_end, k, side='right')] & 255) == self.water_class

    # --- grid -------------------------------------------------------------
    def vertex_xz(self, j, i):
        return self.grid['x0']+STEP*i, self.grid['z0']+STEP*j

    def facet(self, H, x, z):
        g = self.grid
        u = (x-g['x0'])/STEP
        v = (z-g['z0'])/STEP
        i = np.floor(u).astype(int)
        j = np.floor(v).astype(int)
        a, b = u-i, v-j
        return np.where(a+b <= 1,
                        H[j, i]+(H[j, i+1]-H[j, i])*a+(H[j+1, i]-H[j, i])*b,
                        H[j+1, i+1]+(H[j+1, i]-H[j+1, i+1])*(1-a)+(H[j, i+1]-H[j+1, i+1])*(1-b))


def read_shelf(name='patches/ocean-ground.bin'):
    header, buf = read_bin(name)
    rec = np.frombuffer(buf, np.dtype([('index', '<u4'), ('mm', '<i2')]), header['count'])
    return header, rec
