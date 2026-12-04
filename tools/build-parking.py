"""Rebuild final Full parking against an isolated local Chromium construction world.
Use the workspace venv, capped.sh 10 and gpu_slot.sh; --check performs the same solve.
"""
import inspect
import argparse
import gzip
import hashlib
import json
import mimetypes
import os
from pathlib import Path
import struct
import subprocess
import tempfile
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
RAW=Path(os.getenv('GEO_RAW',ROOT/'data/raw')).resolve()
ORIGIN='http://127.0.0.1:8331'
# The outer bakes' outputs (outer street life, paths, traffic) do not reach the core bays this capture fits; leaving
# them out of the stamp keeps the bake order free of loops (they are re-stamped after this bake's inputs change).
DOWNSTREAM={'lamps.bin','parking-outer.bin','outer-paths.bin','outer-traffic.bin'}

def fingerprint(world_only=False):
    digest=hashlib.sha256()
    files=[p for pattern in ['js/**/*.js','data/**/*.bin','data/**/*.bin.gz','tools/*parking*','tools/geo-base.mjs','tools/frame.json','index.html','vendor/MANIFEST.json'] for p in ROOT.glob(pattern) if p.is_file() and p.name not in ('parking-core.bin','parking-core.bin.gz') and not p.name.startswith('overhead-') and p.name.removesuffix('.gz') not in DOWNSTREAM and 'raw' not in p.relative_to(ROOT).parts]
    if world_only:
        files=[p for p in files if not p.is_relative_to(ROOT/'tools')]
        digest.update(inspect.getsource(capture_world).encode())
        digest.update((ROOT/'tools/parking-clearance.js').read_bytes())
    named=[(str(p.relative_to(ROOT)),p) for p in files]+[(n,RAW/'datasf'/f'{n}-city.geojson') for n in ('streets','curb-ramps','parking-meters','parking-regulations')]
    for name,p in sorted(named):
        with p.open('rb') as f:digest.update(name.encode()+b'\0'+hashlib.file_digest(f,'sha256').digest())
    return digest.hexdigest()

def capture_world(staging):
    access=(ROOT/'tools/parking-clearance.js').read_bytes()
    candidate=(staging/'candidates.bin').read_bytes(); zipped=gzip.compress(candidate,mtime=0)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(args=['--enable-unsafe-webgpu','--enable-features=Vulkan,WebGPU','--use-angle=vulkan','--ignore-gpu-blocklist'])
        page=browser.new_page(service_workers='block'); page.on('pageerror',lambda e:print(e,flush=True))
        def serve(route):
            url=urlsplit(route.request.url);p=(ROOT/url.path.lstrip('/')).resolve()
            if url.netloc!='127.0.0.1:8331' or not p.is_relative_to(ROOT):route.abort();return
            if p.name=='parking-core.bin.gz':body=zipped
            elif not p.is_file():route.abort();return
            else:body=p.read_bytes()
            if p.name=='sf-street-details.js':
                body=body.replace(b'  const treeField =', b'  const treeStart=bakeAccess.mark();\n  const treeField =')
                body=body.replace(b'  if (treeField)',b"  bakeAccess.since('tree',treeStart);\n  if (treeField)")
                body=body.replace(b'    if (!list.length) return null;',b'    const start=bakeAccess.mark();if (!list.length) return null;')
                body=body.replace(b'    run?.close();',b'    run?.close();bakeAccess.since(name,start);')
            if p.name=='road-paint.js':
                body=body.replace(b'    prior.push(corners);',b"    bakeAccess.add('crossing',corners.map(([x,z])=>({x,z})));prior.push(corners);")
            if p.name=='sf-ground.js':
                body=body.replace(b'    if (length < .2) return;',b"    if (length < .2) return;for(const [x,z] of [[ax,az],[bx,bz]])bakeAccess.add('stair',window.NYC.RideGeometry.boxPoly({x,z},{x:2,z:2},0));")
            if p.name=='data-loader.js':
                body=body.replace(b'fetchBin(`data/overhead-${window.NYC.worldTier}.bin`)',b'null')
            if p.name=='main.js':
                # Parking is upstream of the overhead fit: that fit reserves every final open-door envelope.
                body=body.replace(b'streetDetails.finishOverhead(gradeSeparation);',b'')
                body=access+b'\n'+body
                body=body.replace(b'  const cityGrid = city.buildSFGround(',b'  window.bakeAccess=createParkingClearance(city);\n  const cityGrid = city.buildSFGround(')
                anchor=b'    roadNetwork = city.buildRoadNetwork(cityGrid.sidewalks, [...cityGrid.footprints, ...allColliders.filter(c => !c.obb && !c.skipRoadNetwork)]);'
                assert anchor in body
                body=body.replace(anchor,b"""    const obstacles=[...cityGrid.footprints,...allColliders.filter(c=>!c.obb&&!c.skipRoadNetwork)];
    window.bakeObstacles=obstacles.map(({minX,minZ,maxX,maxZ})=>({minX,minZ,maxX,maxZ}));
    roadNetwork=city.buildRoadNetwork(cityGrid.sidewalks,obstacles);""")
                body=body.replace(b'reserveStreetAccess(providers[0], roadNetwork, scene);',b'window.bakeSites=providers[0];reserveStreetAccess(providers[0], {edges:[]}, scene);')
                body=body.replace(b'  controllerManager.eucSampler.parkedVehicles = parked;',b"""  window.fitIds=[];
  for(const flat of city.DATA.curbVerges){const ring=[];for(let i=0;i<flat.length;i+=2)ring.push({x:flat[i],z:flat[i+1]});bakeAccess.add('band',ring)}
  // A named map arrival keeps a clear 25 m run-out ahead of the wheel (2 m behind to 27 m ahead, 1.5 m either
  // side of its line before the car's own half width): every destination and toolbar stop inside the core.
  window.runouts=[];
  for(const p of [...(city.SF_DESTINATIONS||[]).map(d=>d.arrival),...Object.values(city.TELEPORT_LOCATIONS||{})]){
    if(!p||![p.x,p.z,p.heading].every(Number.isFinite))continue;
    const box=city.GEO.box;if(p.x<box.x0-40||p.x>box.x1+40||p.z<box.z0-40||p.z>box.z1+40)continue;
    const s=Math.sin(p.heading),c=Math.cos(p.heading),x=+(p.x+s*12.5).toFixed(2),z=+(p.z+c*12.5).toFixed(2);
    if(runouts.some(r=>Math.hypot(r[0]-x,r[1]-z)<.05))continue;
    runouts.push([x,z,+p.heading.toFixed(4)]);bakeSites.reserve(x,z,+p.heading.toFixed(4),1.5,14.5);
  }
  if(!runouts.length)throw Error('Missing parking clearance geometry: arrival run-outs');
  for(const kind of ['tree','SignalPoles','LampPoles','ParkingMeterHeads','crossing','stair','band'])if(!bakeAccess.counts[kind])throw Error('Missing parking clearance geometry: '+kind);
  bakeSites.visit(0,0,6000,null,(id,x,y,z,h,p,r)=>{if(bakeAccess.conflicts(x,y,z,h,p,r))return;const it=window.checkParkPose(x,y,z,h,p,r);let t;do{t=it.next()}while(!t.done);if(t.value)fitIds.push(id)});
  window.bakeDone=true;return;""")
            if p.name=='sf-parked.js':body=body.replace(b'  return {\n    bindSampler',b'  window.checkParkPose=checkPose;return {\n    bindSampler')
            route.fulfill(body=body,content_type=mimetypes.guess_type(p)[0] or 'application/octet-stream')
        page.route('**/*',serve);page.goto(ORIGIN+'/index.html?tier=full',wait_until='domcontentloaded')
        page.wait_for_function('()=>!!window.bakeDone || !document.querySelector("#startup-error").hidden',timeout=200000)
        if not page.evaluate('()=>!!window.bakeDone'):raise RuntimeError(page.locator('#startup-error').inner_text())
        snapshot={}
        for name,key in [('obstacles','bakeObstacles'),('fitIds','fitIds'),('runouts','runouts')]:
            rows=[]
            for i in range(0,page.evaluate('()=>window.'+key+'.length'),512):rows+=page.evaluate('i=>window.'+key+'.slice(i,i+512)',i)
            snapshot[name]=rows
        audit=os.getenv('PARKING_AUDIT')
        if audit:
            raw=Path(audit).read_bytes(); off=8+struct.unpack_from('<I',raw,4)[0]
            poses=[[x/10,y/100,z/10,h/10000,p/10000,r/10000] for x,z,y,h,p,r,*_ in struct.iter_unpack('<hhhhhhHBB',raw[off:])]
            causes=[]
            for i in range(0,len(poses),512):
                causes.extend(page.evaluate('poses=>poses.map(p=>bakeAccess.conflicts(...p))',poses[i:i+512]))
            Path(audit+'.causes.json').write_text(json.dumps(causes))
        browser.close();return snapshot

def outputs(staging,source_hash):
    candidate=(staging/'candidates.bin').read_bytes();result=json.loads((staging/'solution.json').read_text());plan,ledger,ids=result['plan'],result['ledger'],result['ids']
    offset=8+struct.unpack_from('<I',candidate,4)[0];h=json.loads(candidate[8:offset]);h.update(count=len(ids),candidates=h['count'],lanePlan=plan,inputs=source_hash);text=json.dumps(h,separators=(',',':')).encode()
    raw=b'SFB1'+struct.pack('<I',len(text))+text+b''.join(candidate[offset+16*i:offset+16*i+16] for i in ids)
    links=json.loads((staging/'links.json').read_text()); source=struct.pack('<'+'h'*len(ids),*(links[i] for i in ids))
    return {ROOT/'provenance/core-parking-links.bin':source, ROOT/'data/parking-core.bin':raw, ROOT/'data/parking-core.bin.gz':gzip.compress(raw,mtime=0), ROOT/'provenance/core-parking-lanes.json':('[\n'+',\n'.join(json.dumps(row,separators=(',',':')) for row in ledger)+'\n]\n').encode()}

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--check',action='store_true');args=parser.parse_args()
    with tempfile.TemporaryDirectory(dir='/tmp/opencode') as tmp:
        staging=Path(tmp);tool=[os.getenv('NODE','node'),ROOT/'tools/build-parking.mjs'];env={**os.environ,'GEO_RAW':str(RAW),'PARKING_STAGE':tmp}
        subprocess.run(tool,check=True,env=env);key=fingerprint();snapshot=ROOT/'provenance/core-parking-world.json.gz';cached=None
        if snapshot.exists():cached=json.loads(gzip.decompress(snapshot.read_bytes()))
        world_key=hashlib.sha256((fingerprint(True)+hashlib.sha256((staging/'candidates.bin').read_bytes()).hexdigest()).encode()).hexdigest()
        if not cached or cached.get('worldInputs')!=world_key:
            if args.check:raise ValueError('World inputs changed; regenerate parking before --check')
            cached=capture_world(staging);cached['worldInputs']=world_key
        packed=json.dumps(cached,separators=(',',':')).encode();(staging/'world.json').write_bytes(packed)
        subprocess.run([*tool,'--solve'],check=True,env=env);artifacts=outputs(staging,key);artifacts[snapshot]=gzip.compress(packed,mtime=0)
        for p,b in artifacts.items():
            if args.check:
                if p.read_bytes()!=b:raise ValueError('Stale parking bake: '+str(p))
            else:p.write_bytes(b)
        if args.check:
            subprocess.run([tool[0],'--test',ROOT/'tests/parking-access.test.mjs'],env=env,check=True)
if __name__=='__main__':main()
