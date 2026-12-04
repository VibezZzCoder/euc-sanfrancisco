(function () {
const city = window.NYC;
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });

// Directed bus corridors, one undirected centreline per physical rail. Match arrivals
// to departures by heading rather than way order (frequently reversed at a split).
function overheadRoutes(ways, rail = false) {
  const cells = new Map(), nodes = [], edges = [], unique = new Set();
  function node(x, z) {
    const col = Math.floor(x), row = Math.floor(z);
    for (let i = col - 1; i <= col + 1; i++) for (let j = row - 1; j <= row + 1; j++) {
      for (const p of cells.get(i + ':' + j) || []) if (Math.hypot(x - p.x, z - p.z) <= 0.55) return p;
    }
    const p = { x, z, id: nodes.length, arms: [] }, key = col + ':' + row;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(p); nodes.push(p);
    return p;
  }
  function edge(a, b, one) {
    const key = Math.min(a.id,b.id) + ':' + Math.max(a.id,b.id);
    if (a === b || unique.has(key)) return;
    unique.add(key);
    const len = distance(a,b);
    const ab = { at:a, dx:(b.x-a.x)/len, dz:(b.z-a.z)/len, one, forward:true };
    const ba = { at:b, dx:-ab.dx, dz:-ab.dz, one, forward:false };
    ab.back = ba; ba.back = ab;
    a.arms.push(ab); b.arms.push(ba); edges.push(ab);
  }
  for (const way of ways) {
    let prev;
    for (let i = 0; i < way.pts.length; i += 2) {
      const p = node(way.pts[i],way.pts[i+1]);
      if (prev) {
        if (way.oneway===-1) edge(p,prev,true);
        else edge(prev,p,!rail && !!way.oneway);
      }
      prev = p;
    }
  }
  // Bridge only unambiguous, same-tangent breaks, never a parallel track or
  // a crossing street. Keep the measured distances for the source-data audit.
  const ends = nodes.filter(n => n.arms.length === 1), repairs = [];
  for (const a of ends) {
    if (a.arms.length !== 1) continue;
    const arm = a.arms[0];
    const matches = ends.filter(b => {
      const d = distance(a,b);
      if (b.arms.length !== 1 || d < 0.55 || d > 16) return false;
      const other = b.arms[0], dx = (b.x-a.x)/d, dz = (b.z-a.z)/d;
      return arm.one === other.one && (!arm.one || arm.forward !== other.forward)
        && arm.dx*dx+arm.dz*dz < -0.96 && other.dx*dx+other.dz*dz > 0.96;
    });
    if (matches.length === 1) {
      const b = matches[0];
      if (arm.forward) edge(b,a,arm.one); else edge(a,b,arm.one);
      repairs.push(distance(a,b));
    }
  }
  for (const n of nodes) {
    const candidates = [];
    for (let i = 0; i < n.arms.length; i++) for (const b of n.arms.slice(i+1)) {
      const a = n.arms[i], dot = a.dx*b.dx + a.dz*b.dz;
      if (a.one === b.one && (!a.one || a.forward !== b.forward) && dot < 0.65) candidates.push({a,b,dot});
    }
    for (const {a,b} of candidates.sort((a,b)=>a.dot-b.dot)) {
      if (!a.next && !b.next) { a.next=b; b.next=a; }
    }
  }
  const runs = [];
  function walk(start) {
    if (start.used) return;
    const path = [start.at];
    let arm = start;
    while (arm && !arm.used) {
      arm.used = arm.back.used = true;
      path.push(arm.back.at); arm = arm.back.next;
    }
    if (start.one && !start.forward) path.reverse();
    runs.push({path, one:start.one, rail});
  }
  for (const n of nodes) for (const a of n.arms) if (!a.next) walk(a);
  for (const a of edges) walk(a);
  return {runs, repairs, junctions:nodes.filter(n=>n.arms.length>2).length};
}

// Round bends before taking lane normals. Preserve survey vertices on rails;
// a trolley shoe rides the physical track centre, not the joined road graph.
function overheadStations(run) {
  const path = run.path, curve = [path[0]];
  for (let i = 1; i < path.length-1; i++) {
    const a=path[i-1], b=path[i], c=path[i+1];
    const trim=Math.min(7,distance(a,b)*0.35,distance(b,c)*0.35);
    if (run.rail || trim < 0.5) { curve.push(b); continue; }
    const p=lerp(b,a,trim/distance(a,b)), q=lerp(b,c,trim/distance(b,c));
    curve.push(p,lerp(lerp(p,b,.5),lerp(b,q,.5),.5),q);
  }
  curve.push(path.at(-1));
  const points=[{...lerp(curve[0],curve[0],0), s:0}];
  let s=0;
  for (let i=1; i<curve.length; i++) {
    const a=curve[i-1], b=curve[i], length=distance(a,b);
    if (length<.001) continue;
    const steps=Math.ceil(length/4);
    for (let k=1;k<=steps;k++) points.push({...lerp(a,b,k/steps),s:s+length*k/steps});
    s+=length;
  }
  const loop=path[0]===path.at(-1);
  for (let i=0;i<points.length;i++) {
    const a=points[i-1] || (loop ? points.at(-2) : points[0]);
    const b=points[i+1] || (loop ? points[1] : points.at(-1));
    const length=distance(a,b)||1;
    points[i].dx=(b.x-a.x)/length; points[i].dz=(b.z-a.z)/length;
  }
  return points;
}
function trolleyWays(geo) {
  const ways = [...geo.trolley], graph = geo.roadGraph;
  // The trolley tag extractor excludes tunnels. The road survey retains
  // the 30 Stockton's bore; use its portals, snapped to the trolley survey.
  for (const [a,b,name,,,,inner,flags] of graph.links) {
    if (!(flags & 2) || graph.names[name] !== 'STOCKTON TUNL') continue;
    function portal(i) {
      const x=graph.nodes[i*2], z=graph.nodes[i*2+1];
      let best=[x,z], limit=8;
      for (const w of geo.trolley) for (const k of [0,w.pts.length-2]) {
        const d=Math.hypot(x-w.pts[k],z-w.pts[k+1]);
        if (d<limit) {limit=d; best=w.pts.slice(k,k+2);}
      }
      return best;
    }
    ways.push({pts:[...portal(a),...inner,...portal(b)]});
  }
  return ways;
}

// Route ends at the edge of the wire survey (tools/overhead/route-ends.json): remove each recorded chain from the
// clipped end back to its cut point, so the wire ends on its strain span at the junction instead of mid-block.
// Full chain segments are removed; the segment holding the cut keeps its far node and starts at the cut.
function trimRouteEnds(ways,trims) {
  if(!trims?.length) return ways;
  const near=(x,z,p)=>Math.hypot(x-p[0],z-p[1])<=.6;
  const drop=[],shorten=[];
  for(const t of trims){
    const c=t.chain;
    for(let i=0;i<c.length-2;i++) drop.push([c[i],c[i+1]]);
    shorten.push({from:c[c.length-2],cut:t.cut,beyond:t.beyond});
  }
  const out=[];let removed=0,shortened=0;
  for(const way of ways){
    let piece=[];
    const flush=()=>{if(piece.length>=4)out.push({...way,pts:piece});piece=[];};
    for(let i=0;i<way.pts.length;i+=2){
      const x=way.pts[i],z=way.pts[i+1];
      if(i){
        const px=way.pts[i-2],pz=way.pts[i-1];
        const same=([a,b])=>near(px,pz,a)&&near(x,z,b)||near(px,pz,b)&&near(x,z,a);
        if(drop.some(same)){removed++;flush();piece=[x,z];continue;}
        const s=shorten.find(s=>same([s.from,s.beyond]));
        if(s){
          shortened++;
          if(near(px,pz,s.from)){flush();piece=[...s.cut,x,z];}
          else{piece.push(...s.cut);flush();piece=[x,z];}
          continue;
        }
        piece.push(x,z);
      } else piece=[x,z];
    }
    flush();
  }
  if(shortened!==trims.length) throw Error(`Route-end trims: ${shortened} of ${trims.length} cut segments found (${removed} removed)`);
  return out;
}

// Follow the working shoe, including the rear overhang on F cars and the pitch
// between their two trucks. A chord through a tight bend misses the shoe.
function collectorRuns(routes,groundAt,grade) {
  const seen=new Set(), runs=[];
  function floor(x,z) {
    const g=groundAt(x,z), deck=grade.floorAt(x,z,g+12);
    return deck!=null && deck>g+.5 ? deck : g+(city.blockAt(x,z)?city.CURB_H:0);
  }
  for(const r of routes) {
    if(r.kind==='cablecar') continue;
    const identity=r.pts.join(','); if(seen.has(identity)) continue; seen.add(identity);
    const F=r.kind==='streetcar',half=(F?14.2:23)*.38;
    const lengths=[0], pts=r.pts;
    for(let i=2;i<pts.length;i+=2) lengths.push(lengths.at(-1)+Math.hypot(pts[i]-pts[i-2],pts[i+1]-pts[i-1]));
    function truck(d) {
      d=Math.max(0,Math.min(lengths.at(-1),d));let i=1;
      while(i<lengths.length-1 && lengths[i]<d) i++;
      const t=(d-lengths[i-1])/(lengths[i]-lengths[i-1]||1);
      return {x:pts[2*i-2]+(pts[2*i]-pts[2*i-2])*t,z:pts[2*i-1]+(pts[2*i+1]-pts[2*i-1])*t};
    }
    const path=[]; let arc=0;
    for(let d=0; ; d=Math.min(d+2,lengths.at(-1))) {
      const a=truck(d+half), b=truck(d-half), yf=floor(a.x,a.z), yr=floor(b.x,b.z);
      const heading=Math.atan2(a.x-b.x,a.z-b.z), pitch=-Math.atan2(yf-yr,half*2);
      const h=F?4.55+3*Math.sin(.345):5.595, l=F?-2.6-3*Math.cos(.345):0;
      const along=h*Math.sin(pitch)+l*Math.cos(pitch);
      const point={x:(a.x+b.x)/2+Math.sin(heading)*along,z:(a.z+b.z)/2+Math.cos(heading)*along,
        dx:Math.sin(heading),dz:Math.cos(heading),shoe:(yf+yr)/2+h*Math.cos(pitch)-l*Math.sin(pitch)};
      if(path.length) arc+=distance(path.at(-1),point);
      point.s=arc;path.push(point);if(d===lengths.at(-1)) break;
    }
    runs.push({path,rail:true});
  }
  return runs;
}

function buildOverhead({geo,nearestEdge,groundAt,onIsland,anchorAt,addPole,installPole,sidewalkAnchor,centralMast,wallAnchor=()=>null,verge=()=>false,segment,grade,deckLimit=()=>Infinity,clear=()=>true,signalHeight=()=>-Infinity,insulator=()=>{},routeEnds=[],extraRails=[]}) {
  // The raw `tram` layer includes the cable cars' tracks. Transit membership
  // distinguishes the F from those tracks and already breaks at subway portals.
  // extraRails: authored track outside the survey (the J Church through Dolores Park), wired like any rail.
  const transit=[...geo.transit,...extraRails];
  const bus=overheadRoutes(trimRouteEnds(trolleyWays(geo),routeEnds)), rail=overheadRoutes(transit.filter(t=>t.kind!=='cablecar'),true);
  const box=geo.box;
  const stats={runs:0, spans:0, kilometres:0, unsupported:0, newPoles:0, junctions:bus.junctions+rail.junctions,
    turns:0, resolutions:[], longestSpan:0, repairs:[...bus.repairs,...rail.repairs]};
  const approaches=[], through=new Map(), terminals=new Map(), degrees=new Map();
  const emit=segment; const knot=p=>[p.x,p.y,p.z].map(Math.fround).join(':');
  segment=(a,b,hardware)=>{emit(a,b,hardware);if(hardware){const x=knot(a),y=knot(b);for(const [u,v] of [[x,y],[y,x]]){if(!mechanical.has(u))mechanical.set(u,[]);mechanical.get(u).push(v);}}else for(const p of [a,b]){const k=knot(p);degrees.set(k,(degrees.get(k)||0)+1);}};
  stats.armLengths=[0,0,0,0,0,0];stats.longestArm=0;stats.longestTransverse=0;stats.gaps=[];
  const mechanical=new Map(),roots=new Set();
  const dividedJunctions=new Map();
  function divided(node){return Math.hypot(node.x+955,node.z+1494.3)<1 && node.arms?.length===3 && node.arms.filter(a=>a.one).length===2 &&
    node.arms.some(a=>a.one&&a.forward) && node.arms.some(a=>a.one&&!a.forward);}

  for (const run of [...bus.runs,...collectorRuns(transit,groundAt,grade)]) {
    const points=run.rail?run.path:overheadStations(run);
    if(!run.rail && points.length>8){
      if(divided(run.path[0]))while(points.length>2 && points[1].s<8)points.shift();
      if(divided(run.path.at(-1))){const limit=points.at(-1).s-8;while(points.length>2 && points.at(-2).s>limit)points.pop();}
    }
    if (points.length<2) continue;
    const offsets=run.rail ? [0] : run.one ? [1] : [1,-1];
    // Solve curb-lane offsets before emitting any contact or span. Rate-limit
    // both ways so an intersection never produces a sudden lateral step.
    for (const p of points) {
      p.inside=true; // retain the complete surveyed service, including the core-boundary approaches
      p.rx=-p.dz; p.rz=p.dx;
      p.near=nearestEdge(p.x,p.z,p.dx,p.dz,22) || nearestEdge(p.x,p.z,-p.dx,-p.dz,22);
      p.lanes=offsets.map(side=>{
        if (!side) return 0;
        const hit=nearestEdge(p.x,p.z,p.dx*side,p.dz*side,15);
        return side*Math.max(1.4,Math.min(8,hit ? Math.max(...hit.e.lanes)-hit.off : 3));
      });
    }
    for (const sign of [1,-1]) for (let i=sign===1?1:points.length-2;i>=0&&i<points.length;i+=sign) {
      const p=points[i], prev=points[i-sign], limit=distance(p,prev)*.15;
      p.lanes=p.lanes.map((o,j)=>Math.max(prev.lanes[j]-limit,Math.min(prev.lanes[j]+limit,o)));
    }
    for (const p of points) {
      const near=p.near, bore=near?.e.bore;
      const boreFloor=bore && city.boreY(bore,city.edgeArc(near.e,near.s));
      const floor=boreFloor ?? groundAt(p.x,p.z);
      p.roof=bore?.kind==='tunnel' ? grade.roofAt(p.x,p.z,floor) : Infinity;
      const deck=grade.floorAt(p.x,p.z,floor+12);
      const above=deck!=null && deck>floor+1;
      // Surface rail crossing a lift bridge follows the transit vehicle's floor.
      const railFloor=run.rail && above ? deck : floor;
      let contactHeight=railFloor+(run.rail && city.blockAt(p.x,p.z) ? city.CURB_H : 0)+5.6;
      if(!run.rail && !bore) for(const lane of p.lanes) {
        contactHeight=Math.max(contactHeight,signalHeight(p.x+p.rx*lane,p.z+p.rz*lane,p.dx,p.dz));
      }
      p.y=run.rail?p.shoe:Math.min(contactHeight,deckLimit(p.x,p.z,railFloor)-.48,
        p.roof-.35,!run.rail && above ? deck-.95 : Infinity);
      // A crossfall or a flared portal can put the curb lane under a lower
      // ceiling than the road centre. Use both conductors' actual positions.
      if (bore?.kind==='tunnel') for(const o of p.lanes) for(const d of [-.3,.3]) {
        const x=p.x+p.rx*(o+d),z=p.z+p.rz*(o+d);
        p.y=Math.min(p.y,grade.roofAt(x,z,floor)-.36);
      }
    }
    function support(p) {
      const railPoints=p.lanes.flatMap(o=>(run.rail?[0]:[-.3,.3]).map(delta=>
        ({x:p.x+p.rx*(o+delta),y:p.y,z:p.z+p.rz*(o+delta)})));
      const contacts=railPoints.sort((a,b)=>(a.x-b.x)*p.rx+(a.z-b.z)*p.rz);
      // A deck may slope, or end between the two trolley lanes. Each vertical
      // attachment needs its own overhead face at the wire's actual x/z.
      const ceilingTies=contacts.map(c=>{
        const floor=groundAt(c.x,c.z);
        const roof=Math.min(grade.roofAt(c.x,c.z,c.y-4),deckLimit(c.x,c.z,floor));
        return [c,{...c,y:roof-.015}];
      });
      if (ceilingTies.every(([c,r])=>r.y>c.y && r.y-c.y<4 && clear(c,r,true))) {
        for (const [c,r] of ceilingTies) {roots.add(knot(r));segment(c,r,true);}
        p.terminations=()=>ceilingTies;
        return true;
      }
      const anchors=[];
      const upper=contacts.map(c=>({...c,y:c.y+.26}));
      // Lift the cross-wire over local obstructions, keeping the contacts at
      // the collector elevation. Try each height before abandoning the site.
      let crossClear=false;
      for(const rise of [.26,.55,1,1.6]) {
        upper.forEach((c,i)=>{c.y=contacts[i].y+rise;});
        if(upper.every((c,i)=>(!i||clear(upper[i-1],c,true)) && clear(contacts[i],c,true))) {crossClear=true;break;}
      }
      if(!crossClear)return false;
      for (const side of [-1,1]) {
        let anchor=null;
        if(sidewalkAnchor){
          anchor=sidewalkAnchor(p,upper[side<0?0:upper.length-1],side);
          if(anchor && !anchors.includes(anchor)){
            if(side===1 && !anchors.length){upper.reverse();contacts.reverse();}
            anchors.push(anchor);
          }
          continue;
        }
        const half=Math.max(4,Math.min(18,p.near?.e.half || 7));
        for (const along of [0,5,-5,10,-10,16,-16]) {
          for (let off=Math.max(3,half-2);off<=half+12;off+=1) {
            const x=p.x+p.rx*side*off+p.dx*along,z=p.z+p.rz*side*off+p.dz*along;
            if (!onIsland(x,z,.4)) continue;
            const end=upper[side<0?0:upper.length-1];
            anchor=anchorAt(x,z,2.4);
            if(anchor && !clear(anchor,end,true)) anchor=null;
            if (!anchor) {
              const y=Math.max(groundAt(x,z)+city.CURB_H+6.6,p.y+1.2)-.16;
              if(!clear({x,y,z},end,true)) continue;
              anchor=addPole(x,z,p.y);
              if (anchor) stats.newPoles++;
            }
            if (anchor) break;
          }
          if (anchor) break;
        }
        if (anchor && !anchors.includes(anchor)) {
          if(side===1 && !anchors.length) {contacts.reverse();upper.reverse();}
          anchors.push(anchor);
        }
      }
      // On reservations there may be no sidewalk polygon. A centre mast
      // between the rails carries a short bracket; never fan a whole street
      // from one pole. Elsewhere search farther along the opposite sidewalk.
      const reach=a=>Math.max(...upper.map(c=>distance(c,a)));
      if(!sidewalkAnchor && anchors.length<2 && (!anchors.length || reach(anchors[0])>6)) {
        for(const side of [-1,1]) {
          const end=side<0?upper[0]:upper.at(-1);
          if(anchors.some(a=>side*((a.x-p.x)*p.rx+(a.z-p.z)*p.rz)>0)) continue;
          let found=wallAnchor(p,side,end);
          for(const along of [0,-3,3,-8,8,-14,14,-20,20,-25,25]) {
            if(found) break;
            for(const off of (run.rail?[2.15,2.6,3,3.6,4,4.8,5.5,6,9,14,20,26,32]:[5,8,12,16,20,24,28,32,38])) {
              const x=p.x+side*p.rx*off+p.dx*along,z=p.z+side*p.rz*off+p.dz*along;
              if(!city.blockAt(x,z)) continue;
              const y=Math.max(groundAt(x,z)+city.CURB_H+6.6,p.y+1.2)-.16;
              if(!clear({x,y,z},end,true)) continue;
              found=anchorAt(x,z,.8);
              if(found && !clear(found,end,true))found=null;
              found??=addPole(x,z,p.y);if(found) break;
            }
            if(found) break;
          }
          if(found && !anchors.includes(found)) anchors.push(found);
        }
      }
      const tooWide=anchors.length===2 && distance(anchors[0],anchors[1])>45;
      if(centralMast && (tooWide || anchors.length<2)){
        const centre=centralMast(p,upper);
        if(centre){anchors.splice(0,anchors.length,centre);}
      }
      if(anchors.length===2 && tooWide){
        if(reach(anchors[0])<=6)anchors.pop();
        else if(reach(anchors[1])<=6){anchors.shift();upper.reverse();contacts.reverse();}
        else return false;
      }
      if(!anchors.length || anchors.length===1 && reach(anchors[0])>6) return false;
      if(sidewalkAnchor)for(let i=0;i<anchors.length;i++){
        if(anchors[i].height!==undefined)stats.newPoles++;
        anchors[i]=installPole(anchors[i]);
      }
      if(anchors.length===2)stats.longestTransverse=Math.max(stats.longestTransverse,distance(...anchors));
      for(const anchor of anchors) roots.add(knot(anchor));
      if(anchors.length===1){const length=reach(anchors[0]);stats.longestArm=Math.max(stats.longestArm,length);stats.armLengths[Math.max(0,Math.ceil(length)-1)]++;}
      if(anchors.length===2 && (anchors[1].x-anchors[0].x)*(upper.at(-1).x-upper[0].x)+(anchors[1].z-anchors[0].z)*(upper.at(-1).z-upper[0].z)<0) anchors.reverse();
      const ends=[anchors[0],...upper,...anchors.slice(1)];
      p.terminations=()=>contacts.map((c,i)=>{
        const a=anchors[i<contacts.length/2?0:anchors.length-1];
        const upperEnd=ends[i+1], outer=ends[a===anchors[0]?1:contacts.length];
        const t=Math.min(.8,2.5/Math.max(.01,distance(a,outer)));
        const tie={...lerp(outer,a,t),y:outer.y+(a.y-outer.y)*t};
        return [c,clear(c,tie,true)?tie:upperEnd];
      });
      for (let i=1;i<ends.length;i++) segment(ends[i-1],ends[i],true);
      for (let i=0;i<contacts.length;i++) segment(contacts[i],ends[i+1],true);
      if (anchors.length===1) {
        const knee={...anchors[0],y:anchors[0].y-.7};
        if(clear(knee,ends[contacts.length],true)) segment(knee,ends[contacts.length],true);
      }
      return true;
    }
    let last=-1, insideStart=-1;
    function checkGap(a,b) {
      if(points[b].s-points[a].s>65)stats.gaps.push([run.rail,points[a].x,points[a].z,points[b].x,points[b].z,points[b].s-points[a].s]);
    }
    for (let i=0;i<points.length;i++) {
      const p=points[i];
      if (!p.inside) {
        if(insideStart>=0)checkGap(last<0?insideStart:last,i-1);
        insideStart=last=-1;continue;
      }
      if(insideStart<0)insideStart=i;
      const terminal=i===points.length-1 || !points[i+1].inside;
      if (last>=0 && !terminal && p.s-points[last].s<28) continue;
      if (!support(p)) {stats.unsupported++;continue;}
      if(last<0)checkGap(insideStart,i);
      for(const [end,tie] of p.terminations()) terminals.set(knot(end),[end,tie]);
      if(last>=0 && p.s-points[last].s>65) stats.gaps.push([run.rail,points[last].x,points[last].z,p.x,p.z,p.s-points[last].s]);
      if (last>=0 && p.s-points[last].s<=65) {
        const start=points[last].s, len=p.s-start;
        function contact(q,lane,d,lateral,lift) {
          const t=(q.s-start)/len, envelope=4*t*(1-t), offset=q.lanes[lane]+d+envelope*lateral;
          return {x:q.x+q.rx*offset,y:q.y+(lift-.11)*envelope,z:q.z+q.rz*offset};
        }
        function fit(lateral,lift) {
          const pieces=[];
          for (let k=last+1;k<=i;k++) for(let lane=0;lane<offsets.length;lane++) {
            for (const d of run.rail?[0]:[-.3,.3]) {
              const a=contact(points[k-1],lane,d,lateral,lift), b=contact(points[k],lane,d,lateral,lift);
              if(!clear(a,b,false)) return null;
              pieces.push([a,b]);
            }
          }
          return pieces;
        }
        // Where a single sag adjustment cannot avoid two different obstacles,
        // solve each pair together, one segment at a time. Edges must pass the
        // same 3-D clearance predicate and the two supported ends stay fixed.
        function localFit() {
          const pieces=[];
          for(let lane=0;lane<offsets.length;lane++) {
            const deltas=run.rail?[0]:[-.3,.3];
            let previous=[{side:0,dy:0,cost:0,contacts:deltas.map(d=>contact(points[last],lane,d,0,0))}];
            for(let k=last+1;k<=i;k++) {
              const states=[];
              for(const side of (k===i?[0]:run.rail?[0,.2,-.2,.35,-.35]:[0,.7,-.7,1.5,-1.5,2.5,-2.5,3.5,-3.5,4.5,-4.5,5.5,-5.5])) {
                for(const dy of (k===i?[0]:run.rail?[0,.18,-.18,.32,-.32]:[0,.4,-.4,.8,-.8,1.2,-1.2,1.6,-1.6,-2])) {
                  const q=points[k],ends=deltas.map(d=>{const c=contact(q,lane,d,0,0);return {x:c.x+q.rx*side,y:c.y+dy,z:c.z+q.rz*side};});
                  const ordered=previous.map(parent=>({parent,cost:parent.cost+Math.abs(side-parent.side)+Math.abs(dy-parent.dy)+.05*(Math.abs(side)+Math.abs(dy))})).sort((a,b)=>a.cost-b.cost);
                  const winner=ordered.find(({parent})=>ends.every((e,j)=>clear(parent.contacts[j],e,false)));
                  if(winner)states.push({...winner,contacts:ends,side,dy});
                }
              }
              if(!states.length)return null;
              previous=states;
            }
            for(let state=previous[0];state.parent;state=state.parent) state.contacts.forEach((end,j)=>pieces.push([state.parent.contacts[j],end]));
          }
          return pieces;
        }
        let lateral=0,lift=0, conductors=fit(0,0);
        if(!conductors) {
          // Keep the ends attached. On rail the shoe constrains lateral reach;
          // trolley poles have more side reach. Prefer a small vertical change.
          for(const side of (run.rail?[0,-.2,.2]:[0,-.65,.65,-1.4,1.4,-2.1,2.1,-3.2,3.2])) {
            for(const dy of (run.rail?[0,.25,-.25,.38]:[0,.35,-.35,.7,-.7,1.1,-1.1,1.6])) {
              conductors=fit(side,dy);
              if(conductors) {lateral=side;lift=dy;break;}
            }
            if(conductors) break;
          }
          if(!conductors) conductors=localFit();
          stats.resolutions.push({rail:run.rail,reason:conductors?undefined:clear.reason,from:[points[last].x,points[last].z],to:[p.x,p.z],
            method:conductors?'bridge':'section break',lateral,lift});
          if(!conductors) {
            // A wall crossing a few metres of track does not justify removing
            // an entire normal span. Work towards the wall from each side and
            // fit a strain station at the last clear, supportable route sample.
            function trim(from,to,step) {
              const pieces=[],limits=[];
              for(let j=from+step;j!==to;j+=step) {
                const a=points[j-step],b=points[j],next=[];
                for(let lane=0;lane<offsets.length;lane++)for(const delta of run.rail?[0]:[-.3,.3]){
                  const tip=q=>({x:q.x+q.rx*(q.lanes[lane]+delta),z:q.z+q.rz*(q.lanes[lane]+delta),y:q.y});
                  next.push([tip(a),tip(b)]);
                }
                if(!next.every(([a,b])=>clear(a,b,false)))break;
                pieces.push(...next);limits.push([j,pieces.length]);
              }
              for(const [j,length] of limits.reverse()) {
                const q=points[j];if(!support(q))continue;
                for(const [a,b] of pieces.slice(0,length))segment(a,b,false);
                for(const [end,tie] of q.terminations())terminals.set(knot(end),[end,tie]);
                const arc=Math.abs(q.s-points[from].s);
                stats.kilometres+=arc*offsets.length/1000;stats.spans++;
                return j;
              }
              return from;
            }
            const left=trim(last,i,1),right=trim(i,left,-1);
            const resolution=stats.resolutions.at(-1);
            resolution.from=[points[left].x,points[left].z];
            resolution.to=[points[right].x,points[right].z];
            for(const station of [points[left],points[right]]) for(const [end,tie] of station.terminations()) {
              if(distance(end,tie)>.001) segment(end,tie,true);
              insulator(end,tie);
            }
            last=i;continue;
          }
        }
        for(const [a,b] of conductors) segment(a,b,false);
        for(let k=last;k<=i;k++) {
          const t=(points[k].s-start)/len;
          points[k].drawY=points[k].y+(lift-.11)*4*t*(1-t);
          points[k].drawOffset=lateral*4*t*(1-t);
        }
        stats.longestSpan=Math.max(stats.longestSpan,len);
        stats.spans++;stats.kilometres+=len*offsets.length/1000;
      } else stats.runs++;
      last=i;
    }
    if(insideStart>=0)checkGap(last<0?insideStart:last,points.length-1);
    if (!run.rail) {
      let index=0;
      for (let i=0;i<run.path.length;i++) {
        const node=run.path[i];
        while (index+1<points.length && distance(points[index+1],node)<=distance(points[index],node)) index++;
        if (node.arms.length<3) continue;
        if (i===0 || i===run.path.length-1) {
          const p=i===0 ? points[0] : points.at(-1);
          if (p.drawY!==undefined){
            const arm={node,p,offsets,into:i===0?-1:1};
            if(divided(node)){
              if(!dividedJunctions.has(node))dividedJunctions.set(node,[]);
              dividedJunctions.get(node).push(arm);
            }else approaches.push(arm);
          }
        } else {
          if (!through.has(node)) through.set(node,[]);
          through.get(node).push({points,index,offsets});
        }
      }
    }
  }
  // At Columbus a two-way corridor splits into two one-way carriageways.
  // None is a through run at the graph vertex. Join the incoming pair only
  // to its outgoing pair, back from the intersection on both tangents.
  for(const arms of dividedJunctions.values()){
    const shared=arms.find(a=>a.offsets.length===2);if(!shared)continue;
    for(const one of arms.filter(a=>a.offsets.length===1)){
      const a=one.p,b=shared.p,sign=-one.into*shared.into;
      const j=shared.offsets.indexOf(sign);if(j<0)continue;
      for(const d of [-.3,.3]){
        const start={x:a.x+a.rx*(a.lanes[0]+d),z:a.z+a.rz*(a.lanes[0]+d),y:a.drawY};
        const end={x:b.x+b.rx*(b.lanes[j]+sign*d),z:b.z+b.rz*(b.lanes[j]+sign*d),y:b.drawY};
        const arm=distance(start,end)/3;
        const c={x:start.x+arm*one.into*a.dx,z:start.z+arm*one.into*a.dz};
        const e={x:end.x+arm*shared.into*b.dx,z:end.z+arm*shared.into*b.dz};
        const curve=[start];
        for(let k=1;k<12;k++){const t=k/12;
          curve.push({...lerp(lerp(lerp(start,c,t),lerp(c,e,t),t),lerp(lerp(c,e,t),lerp(e,end,t),t),t),y:start.y+t*(end.y-start.y)});
        }
        curve.push(end);
        if(curve.slice(1).every((q,k)=>clear(curve[k],q,false))) {
          for(let k=1;k<curve.length;k++)segment(curve[k-1],curve[k],false);
          const q=curve[6],tie=anchorAt(q.x,q.z,30),hanger={...q,y:q.y+.35};
          if(tie && clear(q,hanger,true) && clear(hanger,tie,true)){segment(q,hanger,true);segment(hanger,tie,true);}
        }
      }
    }
  }
  // A branch ending at a through corridor is a turnout, not a terminus.
  // Make a tangent-matched curve for each available travel direction. Both
  // ends use actual conductor vertices, including that span's sag.
  for (const {node,p,offsets,into} of approaches) for (let lane=0;lane<offsets.length;lane++) {
    let best=null, bestScore=-Infinity;
    const outgoing=offsets[lane]===into;
    for (const trunk of through.get(node)||[]) for (let j=0;j<trunk.offsets.length;j++) {
      const sign=trunk.offsets[j]*(outgoing?1:-1);
      let k=trunk.index;
      while (trunk.points[k+sign] && Math.abs(trunk.points[k].s-trunk.points[trunk.index].s)<9) k+=sign;
      const q=trunk.points[k], dot=into*sign*(p.dx*q.dx+p.dz*q.dz);
      if (q.drawY===undefined || distance(p,q)>23 || dot<-.65 || dot<=bestScore) continue;
      best={q,j,sign};bestScore=dot;
    }
    if (!best) continue;
    const {q,j,sign}=best;
    for (const delta of [-.3,.3]) {
      const offsetP=p.lanes[lane]+p.drawOffset+delta*offsets[lane],offsetQ=q.lanes[j]+q.drawOffset+delta*(outgoing?sign:-sign);
      const a={x:p.x+p.rx*offsetP,z:p.z+p.rz*offsetP}, b={x:q.x+q.rx*offsetQ,z:q.z+q.rz*offsetQ};
      const control=distance(a,b)*.43;
      const c={x:a.x+p.dx*into*control,z:a.z+p.dz*into*control};
      const d={x:b.x-q.dx*sign*control,z:b.z-q.dz*sign*control};
      let prev={...a,y:p.drawY};
      const pieces=[];
      for (let k=1;k<=12;k++) {
        const t=k/12;
        const u=lerp(lerp(a,c,t),lerp(c,d,t),t), v=lerp(lerp(c,d,t),lerp(d,b,t),t);
        const next={...lerp(u,v,t),y:p.drawY+(q.drawY-p.drawY)*t};
        pieces.push([prev,next,false]); prev=next;
        if(k===6) {
          const anchor=anchorAt(next.x,next.z,24);
          if(anchor) {
            const hanger={...next,y:next.y+.23};
            if(clear(hanger,anchor,true)) pieces.push([next,hanger,true],[hanger,anchor,true]);
          }
        }
      }
      if(pieces.every(([a,b,s])=>clear(a,b,s))) for(const [a,b,s] of pieces) segment(a,b,s);
    }
    stats.turns++;
  }
  for(const [k,count] of degrees) if(count===1 && terminals.has(k)) {
    const [end,tie]=terminals.get(k);segment(end,tie,true);insulator(end,tie);
  }
  const anchored=new Set(roots),queue=[...roots];
  for(let i=0;i<queue.length;i++) for(const next of mechanical.get(queue[i])||[])if(!anchored.has(next)){anchored.add(next);queue.push(next);}
  stats.freeEnds=[...degrees].filter(([k,n])=>n===1&&!anchored.has(k)).length;
  if(stats.gaps.length)throw Error('No overhead station within 65 m: '+JSON.stringify(stats.gaps));
  return stats;
}
Object.assign(city,{overheadRoutes,overheadStations,trolleyWays,trimRouteEnds,buildOverhead});
})();
