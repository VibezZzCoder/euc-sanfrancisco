"""Survey a local Full world into opening and Painted Ladies JSON inputs for pack-house-sidewalks.py."""
import argparse
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('url')
parser.add_argument('survey', type=Path)
parser.add_argument('painted', type=Path)
parser.add_argument('--layout', type=Path, help='Intermediate v3 SFB1 to survey instead of the loaded frontage layout')
args = parser.parse_args()
if urlsplit(args.url).hostname not in ('127.0.0.1', 'localhost', '::1'):
    parser.error('Use a loopback preview')
root = Path(__file__).resolve().parent.parent
study = Path(__file__).with_suffix('.js').read_text()


def instrument(route, file, anchor, replacement):
    source = (root/'js'/file).read_text()
    if source.count(anchor) != 1:
        raise RuntimeError(f'Survey capture point changed: {file}')
    route.fulfill(content_type='text/javascript', body=source.replace(anchor, replacement+anchor))


with sync_playwright() as pw, args.survey.open('w') as out:
    browser = pw.chromium.launch(headless=True, args=['--enable-unsafe-swiftshader'])
    page = browser.new_page()
    if args.layout:
        import gzip
        encoded = gzip.compress(args.layout.read_bytes(), mtime=0)
        page.route('**/data/region/house-fronts.bin.gz', lambda route: route.fulfill(
            content_type='application/octet-stream', body=encoded))
    page.route('**/js/region.js', lambda r: instrument(r, 'region.js', 'const buildingCount=buildings.length;',
        'window.frontageSurvey={buildings:buildings.slice(),houses:data.houses,streets:data.streets,cache:new Map(),sisters:(window.surveyStoops??=[])};'))
    page.route('**/js/landmarks.js', lambda r: instrument(r, 'landmarks.js', 'for(let i=0;i<7;i++){\n          const [x,z]=xy(-2.52',
        '(window.surveyStoops??=[]).push({points:[-1,-.5,0,.5,1].map(t=>toWorld(f,...xy(-2.675,door+.65*t)))});'))
    page.expose_function('writeRows', out.write)
    page.expose_function('writeSisters', args.painted.write_text)
    page.goto(args.url.rstrip('/')+'/?tier=full&webgpu=0', wait_until='domcontentloaded')
    page.wait_for_function('()=>window.__NYC_APP?.ready', timeout=180000)
    count = page.evaluate('''async()=>{
      await __NYC_APP.renderer.setAnimationLoop(null);
      const {streets,buildings}=frontageSurvey; streets.bindPublished(null);
      buildings.sort((a,b)=>Math.floor(a.x/64)-Math.floor(b.x/64)||Math.floor(a.z/64)-Math.floor(b.z/64));
      return buildings.length;
    }''')
    for start in range(0, count, 1000):
        page.evaluate(study, [start, start+1000])
    browser.close()
