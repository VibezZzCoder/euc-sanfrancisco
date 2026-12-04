"""Capture the sealed outer street-site registry of the built Full world for the outer street-life bake.

    capped.sh 10 gpu_slot.sh timeout 300s .venv/bin/python tools/capture-outer-sites.py      # capture (Chromium)
    python3 tools/capture-outer-sites.py --check                                              # stamp only, no browser

Sites register themselves from about a dozen modules (Presidio, Ocean Beach, Golden Gate Park, the Palace, the Golden
Gate, Twin Peaks, the postcard parks, the hills furniture, street decks...) that need the constructed world, so the
registry is read from the game itself rather than rebuilt in Node. The page is served from this checkout through
request interception (no server, no network). Recorded per registration: id, rings with their height ranges, ends,
replaced street CNNs; the street decks when the street layer has them (id, outline, lifted links); the map arrivals
(SF_DESTINATIONS and toolbar stops: x, z, heading). Output: provenance/outer-sites.json.gz, stamped with a hash of
the inputs (every script, the shipped binary data and index.html, minus the outer bakes' own outputs). --check fails
when the stamp no longer matches: capture again.
"""
import argparse
import gzip
import hashlib
import json
import mimetypes
import sys
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'provenance/outer-sites.json.gz'
ORIGIN = 'http://127.0.0.1:8339'
# Outputs of the bakes that read this capture (and of the bakes after them): never inputs.
DOWNSTREAM = {'lamps.bin', 'parking-outer.bin', 'outer-paths.bin', 'outer-traffic.bin', 'sf-outer-parking.js'}


def fingerprint():
    files = [p for pattern in ('js/**/*.js', 'data/**/*.bin', 'data/**/*.bin.gz', 'index.html', 'vendor/MANIFEST.json')
             for p in ROOT.glob(pattern) if p.is_file() and 'raw' not in p.relative_to(ROOT).parts
             and p.name.removesuffix('.gz') not in DOWNSTREAM and not p.name.startswith(('overhead-', 'parking-core'))]
    files.append(Path(__file__).resolve())
    h = hashlib.sha256()
    for p in sorted(files):
        h.update(p.relative_to(ROOT).as_posix().encode() + b'\0' + hashlib.sha256(p.read_bytes()).digest())
    return h.hexdigest()


HOOK = b"""
  function registerStreetSite(spec){
    const r=v=>Math.round(v*1000)/1000;
    const {id,polygon,polygons=polygon?[polygon]:[],minY,maxY,ends=[],replacesCNNs=[]}=spec;
    (window.__siteCapture??=[]).push({id,
      rings:polygons.map(e=>{const ring=Array.isArray(e)?e:e.ring,lo=e.minY??minY,hi=e.maxY??maxY;
        return {ring:ring.map(([x,z])=>[r(x),r(z)]),...(lo!==undefined?{minY:r(lo),maxY:r(hi)}:{})};}),
      ends:ends.map(({x,z,width,heading})=>({x:r(x),z:r(z),width:r(width),heading:r(heading)})),
      replacesCNNs:[...replacesCNNs]});
    return registerStreetSiteOriginal(spec);
  }
  function registerStreetSiteOriginal("""


def capture():
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=['--enable-unsafe-webgpu', '--enable-features=Vulkan,WebGPU', '--use-angle=vulkan', '--ignore-gpu-blocklist'])
        try:
            page = browser.new_page(service_workers='block')
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)[:300]))

            def serve(route):
                url = urlsplit(route.request.url); p = (ROOT / url.path.lstrip('/')).resolve()
                if url.netloc != ORIGIN.split('//')[1] or not p.is_relative_to(ROOT) or not p.is_file():
                    route.abort(); return
                body = p.read_bytes()
                if p.name == 'sf-street-sites.js':
                    anchor = b'  function registerStreetSite({'
                    assert body.count(anchor) == 1, 'registerStreetSite anchor'
                    body = body.replace(anchor, HOOK + b'{', 1)
                route.fulfill(body=body, content_type=mimetypes.guess_type(p)[0] or 'application/octet-stream')
            page.route('**/*', serve)
            page.add_init_script('navigator.getGamepads=()=>[];')
            page.goto(ORIGIN + '/index.html?tier=full&webgpu=1&cop=0', wait_until='domcontentloaded')
            page.wait_for_function('()=>window.__NYC_APP?.ready || !document.querySelector("#startup-error").hidden', timeout=240000)
            if not page.evaluate('()=>!!window.__NYC_APP?.ready'):
                raise RuntimeError(page.locator('#startup-detail').text_content())
            data = page.evaluate('''()=>{const n=window.NYC,r=v=>Math.round(v*1000)/1000,streets=n.DATA?.fullRegion?.streets;
              const arrivals=[],seen=new Set();
              for(const [id,p] of [...(n.SF_DESTINATIONS||[]).map(d=>{try{return [d.id,d.arrival]}catch{return [d.id,null]}}),
                  ...Object.entries(n.TELEPORT_LOCATIONS||{})]){
                if(!p||![p.x,p.z,p.heading].every(Number.isFinite))continue;
                const key=r(p.x)+','+r(p.z);if(seen.has(key))continue;seen.add(key);
                arrivals.push({id,x:r(p.x),z:r(p.z),heading:r(p.heading)});
              }
              // a ring may be [[x,z]..], a flat [x,z,..] (typed) array or {ring}
              const pairs=v=>{v=v?.ring??v;if(!v)return [];const a=Array.from(v);
                if(Array.isArray(a[0])||a[0]?.length===2&&typeof a[0]!=='number')return a.map(([x,z])=>[r(x),r(z)]);
                if(typeof a[0]==='object'&&a[0]&&'x' in a[0])return a.map(p=>[r(p.x),r(p.z)]);
                const out=[];for(let i=0;i+1<a.length;i+=2)out.push([r(a[i]),r(a[i+1])]);return out;};
              const decks=(streets?.decks||[]).map(d=>({id:d.id,ring:pairs(d.ring),
                fills:Array.from(d.fills||[]).map(pairs),edges:Array.from(d.edges||[]).map(e=>typeof e==='number'?e:e?.id??e?.link??null)}));
              return {sites:window.__siteCapture||[],decks,arrivals,sealed:!!streets}}''')
            if not data['sealed'] or not data['sites']:
                raise RuntimeError('no outer street layer or no registered site in the capture')
            data['errors'] = errors
            return data
        finally:
            browser.close()


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--check', action='store_true')
    a = ap.parse_args()
    stamp = fingerprint()
    if a.check:
        if not OUT.exists():
            sys.exit('Missing provenance/outer-sites.json.gz: capture it')
        stored = json.loads(gzip.decompress(OUT.read_bytes()))
        if stored.get('inputs') != stamp:
            sys.exit('Stale outer site capture: inputs changed; capture again (tools/capture-outer-sites.py)')
        print(json.dumps({'check': True, 'sites': len(stored['sites']), 'decks': len(stored['decks']), 'arrivals': len(stored['arrivals'])}))
        return
    data = capture()
    data = {'format': 'sf-outer-sites', 'version': 1, 'inputs': stamp, **data}
    OUT.write_bytes(gzip.compress(json.dumps(data, separators=(',', ':')).encode(), mtime=0))
    print(json.dumps({'sites': len(data['sites']), 'rings': sum(len(s['rings']) for s in data['sites']),
                      'decks': len(data['decks']), 'arrivals': len(data['arrivals']), 'errors': len(data['errors']), 'bytes': OUT.stat().st_size}))


if __name__ == '__main__':
    main()
