"""Seed stage of tools/build-ocean-ground.py: the survey shelf on the native 8 m grid.

Inputs: the committed city heights, land/water mask, surveyed links and B23
profile. Only changed vertex indices and millimetre corrections are shipped.
"""
import argparse
import gzip
import json
import math
from pathlib import Path
import struct

import numpy as np
from ocean_aprons import fit_mouths
from ocean_shelf_controls import apply_controls

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'data'


def read_bin(name):
    buf = (DATA / name).read_bytes()
    end = 8 + int.from_bytes(buf[4:8], 'little')
    return json.loads(buf[8:end]), memoryview(buf)[end:]


def smooth(t):
    t = np.clip(t, 0, 1)
    return t*t*(3-2*t)


def profile():
    header, buf = read_bin('patches/ocean-profile.bin')
    heights = np.frombuffer(buf, '<i2') * .01
    # A triangular 18 m window suppresses individual drains and lane crowns.
    kernel = np.array([1, 2, 3, 4, 5, 4, 3, 2, 1]) / 25
    z = header['firstZ'] + np.arange(len(heights))*header['spacing']
    return z, np.convolve(np.pad(heights, 4, mode='edge'), kernel, mode='valid')


def bake():
    h, buf = read_bin('light-terrain.bin')
    grid = h['city']
    native = np.frombuffer(buf, '<f4', count=grid['w']*grid['h']).reshape(grid['h'], grid['w'])
    header, _ = read_bin('patches/ocean-highway.bin')
    links = header['links']
    lines = [np.array([p for link in links[k::2] for p in link['points']]) for k in [0, 1]]
    junctions = np.array([ln['points'][0] for ln in links[::2]] + [links[-1]['points'][-1]])
    z_profile, y_profile = profile()
    west, east, north, south = -10048, -9088, 1296, 5944
    xx, zz = np.meshgrid(np.arange(west, east+1, 8), np.arange(north, south+1, 8))
    j, i = (zz-grid['z0'])//8, (xx-grid['x0'])//8
    old = native[j, i].astype(float)
    road_e, road_w = [np.interp(zz, line[:, 1], line[:, 0]) for line in lines]
    edge = np.minimum(road_e, road_w)-4.5
    inland = np.maximum(road_e, road_w)+4.5
    centre = .5*(road_e+road_w)
    survey = np.interp(zz, z_profile, y_profile)
    # Grade the northern promenade and both carriageways together. On the
    # dune reach only the actual carriageways and inland multi-use path sit
    # on the shelf. Preserve the coastal dune crest outside that envelope.
    wall = edge-38
    north_wall = smooth((zz-1392)/40)*smooth((2600-zz)/40)
    shelf_edge = edge-9-32*north_wall
    shelf = survey + .003*(xx-centre)
    west_weight = smooth((xx-shelf_edge+32)/24)
    east_weight = smooth((inland+32-xx)/16)
    reach = smooth((zz-junctions[0, 1]+24)/24)*smooth((junctions[-1, 1]+24-zz)/24)
    target = old + (shelf-old)*west_weight*east_weight
    # Locate the *existing mapped* shore at every row, not a fixed setback
    # from the road. No land/water cell is reclassified.
    m, buf = read_bin('region/groundmask.bin')
    runs = np.frombuffer(buf, '<u4')
    run_end = np.cumsum(runs >> 8)
    water_class = m['classes'].index('water')
    def water(x,z):
        k = (z-m['originZ'])//m['cell']*m['w'] + (x-m['originX'])//m['cell']
        return (runs[np.searchsorted(run_end,k,side='right')] & 255) == water_class
    shoreline = []
    for z, road in zip(zz[:,0], edge[:,0]):
        xp = np.arange(math.floor(road)-420, math.floor(road), 1)
        wet = xp[water(xp,z)]
        if not len(wet):
            raise ValueError(f'Missing Pacific water near {road}, {z}')
        shoreline.append(wet[-1]+.5)
    shore = np.array(shoreline)[:,None]
    # The limited northern beach rises to the foot of the five seats. Farther
    # south retain the measured dune and taper out the beach fit at its toe.
    toe = (wall-4)*north_wall + (edge-90)*(1-north_wall)
    toe_floor = np.array([np.interp(x,row,base) for x,row,base in zip(toe[:,0],xx,old)])[:,None]
    toe_y = (shelf[:,0:1]+.003*(wall-xx[:,0:1])-1.45)*north_wall + toe_floor*(1-north_wall)
    toe = np.maximum(shore+12,toe)
    beach = h['waterLevel'] + (toe_y-h['waterLevel'])*(xx-shore)/(toe-shore)
    beach = np.maximum(h['waterLevel']-.4,beach)
    beach_weight = smooth((toe+8-xx)/12) * smooth((xx-shore+16)/8)
    target += beach_weight*(beach-target)
    # Fixed streets retain their native vertices across the whole mouth.
    # Fine apron fields can subsequently overlap these shared boundary cells.
    for x,z in junctions:
        distance = np.hypot(xx-x,zz-z)
        reach *= smooth((distance-24)/24)
    # Do not lower any wet vertex on the city side of the mask or raise a
    # mapped water cell above the water plane.
    wet = water(xx,zz)
    target = np.where(wet,np.minimum(old,target),target)
    corrections = np.rint((target-old)*reach*1000).astype(np.int32)
    mask = corrections != 0
    records = np.rec.fromarrays([(j*grid['w']+i)[mask],corrections[mask]],dtype=[('index','<u4'),('mm','<i2')])
    assert np.all(records['mm'] == corrections[mask])
    coarse=native.copy()
    coarse.ravel()[records['index']]+=records['mm']*.001
    fields=fit_mouths(grid,native,coarse,links,z_profile,y_profile,read_bin('region/streets.bin'),smooth)
    header = json.dumps({'format':'sf-ocean-ground','version':2,'step':8,'count':len(records),
                         'mouths':[f for f,_ in fields]},
                        separators=(',',':')).encode()
    header += b' '*(-len(header)%4)
    seed = b'SFB1'+struct.pack('<I',len(header))+header+records.tobytes()+b''.join(a.tobytes() for _,a in fields)
    return apply_controls(seed, grid, links, read_bin('region/streets.bin'))


if __name__ == '__main__':
    # This is the seed stage only. The shipped payload is made by the fit.
    raise SystemExit('Run python3 tools/build-ocean-ground.py [--check]')
