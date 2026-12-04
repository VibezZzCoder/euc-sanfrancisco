"""Apply surveyed shelf grade adjustments, then preserve the split street sections."""
import hashlib
import json
import struct
from pathlib import Path

import numpy as np

from ocean_split_arms import arm_sections, fixed_section_weight

RECORD = np.dtype([('index','<u4'),('mm','<i2')])
CONTROL = Path(__file__).resolve().parents[1] / 'provenance/landmarks/ocean-shelf-controls.npz'


def apply_controls(seed, grid, highway, streets):
    offset = 8 + int.from_bytes(seed[4:8], 'little')
    header = json.loads(seed[8:offset])
    records = np.frombuffer(seed, RECORD, header['count'], offset)
    offset += records.nbytes
    with np.load(CONTROL, allow_pickle=False) as control:
        if hashlib.sha256(seed).hexdigest() != control['seed'].item():
            raise ValueError('Pacific survey seed changed: refit the shelf controls')
        keys = np.union1d(records['index'], control['index'])
        mm = np.zeros(len(keys), dtype=np.int32)
        mm[np.searchsorted(keys, records['index'])] = records['mm']
        mm[np.searchsorted(keys, control['index'])] += control['delta']
        x = grid['x0'] + grid['step']*(keys%grid['w']).astype(float)
        z = grid['z0'] + grid['step']*(keys//grid['w']).astype(float)
        fields = []
        for i, mouth in enumerate(header['mouths']):
            count = mouth['w']*mouth['h']
            base = np.frombuffer(seed, '<i2', count, offset)
            offset += base.nbytes
            if i < 5:
                field = base.astype(np.int32) + control[str(mouth['cnn'])]
                if np.abs(field).max() > 32767:
                    raise ValueError('Pacific apron adjustment exceeds its storage')
                fields.append(field.astype('<i2').tobytes())
                continue
            if i == 5:
                pin = highway[10]['points'][0]
                cnns = [8387102, 8387201]
            else:
                pin = highway[-1]['points'][-1]
                cnns = [6437101, 6437201, 11964101, 11964202]
            arms = mouth['arms'] = arm_sections(streets, pin, cnns)
            mm = np.rint(mm*(1-fixed_section_weight(x,z,arms))).astype(np.int32)
            fields.append(bytes(base.nbytes))
    active = mm != 0
    result = np.rec.fromarrays([keys[active], mm[active]], dtype=RECORD)
    header['count'] = len(result)
    text = json.dumps(header, separators=(',',':')).encode()
    text += b' '*(-len(text)%4)
    return b'SFB1'+struct.pack('<I',len(text))+text+result.tobytes()+b''.join(fields)
