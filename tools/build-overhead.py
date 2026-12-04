#!/usr/bin/env python3
"""Bake from this checkout, with an isolated Chromium construction world and no network.
Run with the project Playwright Python, inside capped.sh 10 gpu_slot.sh.
--check verifies both input stamps and gzip companions without starting a browser.
"""
import argparse
import base64
import gzip
import hashlib
import json
import mimetypes
from pathlib import Path
import struct
import subprocess
import sys
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
COMPILER = ROOT / 'tools/overhead'
ORIGIN = 'http://127.0.0.1:8323'


def inputs():
    # Bootstrap runs classic scripts and ES modules; hash them all, including new
    # modules added by integration. The loader reads raw data with gzip fallback.
    paths = [p for pattern in ('js/*.js','tools/overhead/*','data/**/*',
             'vendor/MANIFEST.json','index.html') for p in ROOT.glob(pattern) if p.is_file() and not p.name.startswith('overhead-')]
    paths.append(Path(__file__).resolve())
    paths.append(ROOT/'provenance/core-parking-world.json.gz') # its arrival run-outs are mast-free zones
    h = hashlib.sha256()
    for path in sorted(paths):
        h.update(path.relative_to(ROOT).as_posix().encode()+b'\0'+hashlib.sha256(path.read_bytes()).digest())
    return h.hexdigest()


def fit_source(source, shared_zones=None):
    start = source.index('    const n=window.NYC, light=',source.index('function finishOverhead('))
    end = source.index('\n  }\n',start)
    helpers = (COMPILER/'mesh.js').read_text() + (COMPILER/'wood.js').read_text() + (COMPILER/'pack.js').read_text() + (COMPILER/'reference-buffers.js').read_text().replace('=city;', '=n;')
    helpers += (COMPILER/'sites.js').read_text() + subprocess.check_output([sys.executable, COMPILER/'poses.py'],text=True)
    tables = 'const rampSites='+ (COMPILER/'ramps.json').read_text().strip()+';const outerKerbs='+(COMPILER/'outer-kerbs.json').read_text().strip()+';\n'
    plan = (ROOT/'js/sf-hills-plan.js').read_text()
    j = plan.index('export const jChurch = ')+len('export const jChurch = ')
    tables += 'const jChurchRail='+plan[j:plan.index(';',j)]+';\n'
    runouts = json.loads(gzip.decompress((ROOT/'provenance/core-parking-world.json.gz').read_bytes())).get('runouts', [])
    tables += 'const parkingRunouts='+json.dumps(runouts,separators=(',',':'))+';\n'
    tables += 'const routeEnds='+(COMPILER/'route-ends.json').read_text().strip()+';\n'
    if shared_zones is not None: tables += 'const sharedZones='+json.dumps(shared_zones,separators=(',',':'))+';\n'
    return source[:start]+tables + (COMPILER/'fit.js').read_text() + helpers + source[end:]


def bake(engine,tier,source_hash,shared_zones=None):
    browser = engine.launch(args=['--enable-unsafe-webgpu','--enable-features=Vulkan,WebGPU',
                                  '--use-angle=vulkan','--ignore-gpu-blocklist'])
    try:
        page = browser.new_page(service_workers='block')
        def serve(route):
            url = urlsplit(route.request.url)
            path = (ROOT/url.path.lstrip('/')).resolve()
            if url.netloc!='127.0.0.1:8323' or not path.is_relative_to(ROOT) or not path.is_file():
                route.abort(); return
            body = path.read_bytes()
            if path.name=='sf-embarcadero.js':
                body=body.replace(b'sites.push({x,z,y:pavedHeight',b'sites.push({overheadPalm:true,x,z,y:pavedHeight')
            if path.name=='trees.js':
                body=body.replace(b'dummy.updateMatrix(); dummy.matrix.toArray(mats, i * 16);',
                    b'dummy.updateMatrix();(window.bakeTrees??=[]).push({palm:t.overheadPalm,geo:geos[sp][variant][0],matrix:dummy.matrix.clone()});dummy.matrix.toArray(mats,i*16);')
            if path.name=='sf-overhead.js': body=(COMPILER/'solve.js').read_bytes()
            if path.name=='sf-street-details.js': body=fit_source(body.decode(),shared_zones).encode()
            if path.name=='data-loader.js': body=body.replace(b'fetchBin(`data/overhead-${window.NYC.worldTier}.bin`)',b'null')
            if path.name=='main.js': body=body.replace(b'applyParkingLanePlan(roadNetwork,',b'city.overheadParking=bytes;applyParkingLanePlan(roadNetwork,').replace(b'streetDetails.finishOverhead(gradeSeparation);', b'city.Terrain.patchesEnabled=true;streetDetails.finishOverhead(gradeSeparation);').replace(b'delete streetDetails.finishOverhead;',b'return; // offline bake complete')
            route.fulfill(body=body,content_type=mimetypes.guess_type(path)[0] or 'application/octet-stream')
        page.route('**/*',serve)
        page.goto(f'{ORIGIN}/index.html?tier={tier}',wait_until='domcontentloaded')
        page.wait_for_function('()=>window.__overheadBake || !document.querySelector("#startup-error").hidden',timeout=180000)
        if not page.evaluate('()=>!!window.__overheadBake'): raise RuntimeError(page.locator('#startup-detail').text_content())
        meta=page.evaluate('''async()=>{const {arrays,digests,stats}=await __overheadBake;return {digests,stats,
            fields:Object.entries(arrays).map(([name,a])=>[name,a.length,a.byteLength])}}''')
        layout,body={},bytearray()
        for name,length,nbytes in meta['fields']:
            layout[name]={'length':length,'offset':len(body)}
            for offset in range(0,nbytes,32768):
                chunk=page.evaluate('''async ([k,i])=>{const a=(await __overheadBake).arrays[k];
                    const b=new Uint8Array(a.buffer,a.byteOffset+i,Math.min(a.byteLength-i,32768));
                    return btoa(String.fromCharCode(...b))}''',[name,offset])
                body.extend(base64.b64decode(chunk))
        header={'format':'sf-overhead','version':1,'tier':tier,'inputs':source_hash,'layout':layout,
                'reference':meta['digests'],'stats':meta['stats']}
        text=json.dumps(header,separators=(',',':')).encode(); text+=b' '*(-len(text)%8)
        return b'SFB1'+struct.pack('<I',len(text))+text+body
    finally:
        browser.close()


def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--check',action='store_true')
    parser.add_argument('--fingerprint',action='store_true',help='Print committed-input hash without running Chromium')
    parser.add_argument('--output-dir',type=Path,help='Stage all four files for the acceptance test')
    args=parser.parse_args()
    fingerprint=inputs(); outputs={}
    if args.fingerprint:
        print(fingerprint); return
    if args.check:
        for tier in ('full','light'):
            path=(args.output_dir or ROOT/'data')/f'overhead-{tier}.bin'
            data=path.read_bytes()
            header=json.loads(data[8:8+int.from_bytes(data[4:8],'little')])
            if (data[:4]!=b'SFB1' or header['tier']!=tier or header['inputs']!=fingerprint
                    or gzip.decompress(path.with_suffix('.bin.gz').read_bytes())!=data):
                raise SystemExit(f'Stale bake: {path.name}')
        return
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        zones=None
        for tier in ('full','light'):
            raw=bake(pw.chromium,tier,fingerprint,zones)
            if zones is None: zones=json.loads(raw[8:8+int.from_bytes(raw[4:8],'little')])['stats']['zones']
            path=(args.output_dir or ROOT/'data')/f'overhead-{tier}.bin';outputs[path]=raw;outputs[path.with_suffix('.bin.gz')]=gzip.compress(raw,mtime=0)
    for path,data in outputs.items():
        path.write_bytes(data)
        print(path.name,len(data),hashlib.sha256(data).hexdigest())

if __name__=='__main__': main()
