import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {execFileSync} from 'node:child_process';
import {baked} from './helpers/overhead-data.mjs';

const city={blockAt:()=>null,CURB_H:.15};
const context=vm.createContext({window:{NYC:city}});
for(const file of ['js/sf-geodata','tools/overhead/solve','js/sf-overhead']) {
  vm.runInContext(readFileSync(new URL(`../${file}.js`,import.meta.url),'utf8'),context);
}

test('a reversed two-way and a split one-way continue through their mapped junctions',()=>{
  const {runs}=city.overheadRoutes([{pts:[0,0,0,20]},{pts:[0,40,0,20]},
    {pts:[0,20,20,20],oneway:1},{pts:[40,20,20,20],oneway:-1}]);
  assert.equal(runs.length,2);
  const one=runs.find(r=>r.one);
  assert.equal(one.path[0].x,0);
  assert.equal(one.path.at(-1).x,40);
  for(const r of runs) {
    const stations=city.overheadStations(r);
    for(let i=1;i<stations.length;i++) assert.ok(stations[i].s-stations[i-1].s<=9.001);
  }
});

test('Stockton portals bridge the tunnel omitted by the overhead tag extractor',()=>{
  const ways=city.trolleyWays(city.GEO);
  assert.equal(ways.length,city.GEO.trolley.length+1);
  const [ax,az,bx,bz]=ways.at(-1).pts;
  assert.ok(Math.hypot(ax-bx,az-bz)>400);
  for(const [x,z] of [[ax,az],[bx,bz]]) {
    assert.ok(city.GEO.trolley.some(w=>[0,w.pts.length-2].some(k=>w.pts[k]===x&&w.pts[k+1]===z)));
  }
});

test('all mapped corridors: contact ends tied to hardware and supported at bounded intervals',()=>{
  // Flat, unobstructed continuous kerbs isolate the topology and suspension
  // solver from the separately checked native city clearance/anchor search.
  const ends=new Map(), ties=new Set(), poles=new Set();
  const key=p=>`${p.x.toFixed(4)},${p.y.toFixed(4)},${p.z.toFixed(4)}`;
  const stats=city.buildOverhead({geo:city.GEO,nearestEdge:()=>null,groundAt:()=>0,
    onIsland:()=>true,anchorAt:()=>null,addPole(x,z){const a={x,y:7,z};poles.add(key(a));return a;},
    grade:{floorAt:()=>null,roofAt:()=>Infinity},segment(a,b,support) {
      for(const p of [a,b]) {
        assert.ok(Number.isFinite(p.x+p.y+p.z));
        if (support) ties.add(key(p));
        else {
          assert.ok(p.y>=4.55+3*Math.sin(.345)-.111 && p.y<=5.61);
          ends.set(key(p),(ends.get(key(p))||0)+1);
        }
      }
    }});
  assert.ok(stats.kilometres>65);
  assert.ok(stats.turns>0 && stats.longestSpan<=65);
  assert.equal(stats.unsupported,0);
  assert.ok(poles.size>1000);
  for (const [end,count] of ends) if (count===1) assert.ok(ties.has(end),`free conductor end ${end}`);
  console.log(JSON.stringify({stats,uniquePoles:poles.size,peakRSSKiB:process.resourceUsage().maxRSS}));
});

test('committed bake: every single-ended contact reaches a suspension point; input stamp checked when accepting a bake',t=>{
  const fingerprint=execFileSync('python3',[new URL('../tools/build-overhead.py',import.meta.url).pathname,'--fingerprint'],{encoding:'utf8'}).trim();
  for(const tier of ['full','light']) {
    const bin=baked(tier), {positions,directions}=city.readOverhead(bin,tier==='light');
    // See tests/overhead-acceptance.test.mjs: freshness is the release gate, not a working-branch failure.
    if(bin.header.inputs!==fingerprint) {
      if(process.env.SF_OVERHEAD_STAGE || process.env.SF_OVERHEAD_STRICT==='1') assert.fail(`stale ${tier} overhead; rebuild with tools/bake-checked-overhead.sh`);
      t.diagnostic(`${tier}: bake stamp is older than the current sources. Re-bake before release.`);
    }
    assert.ok(bin.header.stats.spans>2200 && bin.header.stats.longestSpan<=65);
    if(tier==='light') continue;
    const counts=new Map(),ties=new Set();
    for(let i=0;i<positions.length;i+=3) {
      const key=`${positions[i]},${positions[i+1]},${positions[i+2]}`;
      if(directions[Math.floor(i/6)*4+3]===55) ties.add(key);
      else counts.set(key,(counts.get(key)||0)+1);
    }
    for(const [key,count] of counts) if(count===1) assert.ok(ties.has(key),`untied baked endpoint ${key}`);
  }
});
