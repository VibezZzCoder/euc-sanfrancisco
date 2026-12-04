"""Use the production run deduplication, sampling and truck transforms in the offline world."""
from pathlib import Path
source=(Path(__file__).resolve().parents[2]/'js/sf-transit.js').read_text()

def between(start,end):
    return source[source.index(start):source.index(end,source.index(start))]

print('function visitTransitPoses(visit){ const {blockAt,CURB_H}=window.NYC;')
print(between('const CABLE_SPEED','// Two-tone'))
print(between('  const T = window.NYC.Terrain;', '  // Vehicles:'))
print('const p={},q={};')
print(between('  function place(v)', '  function update(dt)'))
print('for(const run of runs){const v={K:KINDS[run.kind],run};for(v.s=0;v.s<=run.len;v.s+=1){place(v);visit(v,run.kind);}}}')
