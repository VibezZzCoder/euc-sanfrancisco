// Substituted into finishOverhead by the offline bake only; uses the fitted city and local furniture matrices.
    const n=window.NYC, light=n.worldTier==='light';
    // Construction-only indices, discarded along with this callback after grade
    // fitting. Share masts rather than placing a pole beside an existing one.
    const anchors=new Map(), obstacles=new Map(), decks=new Map(), size=20;
    const key=(x,z)=>x*100000+z;
    function insert(grid,x0,z0,x1,z1,value) {
      for(let i=Math.floor(x0/size);i<=Math.floor(x1/size);i++)
        for(let j=Math.floor(z0/size);j<=Math.floor(z1/size);j++) {
          const k=key(i,j);
          if (!grid.has(k)) grid.set(k,[]);
          grid.get(k).push(value);
        }
    }
    function anchor(x,y,z) {
      const a={x,y,z}; insert(anchors,x,z,x,z,a); return a;
    }
    // floorAt handles the street bridges and tunnel, not the multilayer
    // freeway. Index its final solved support planes during construction only.
    for(const top of n.ride?.tops || []) if(top.source==='grade:freeway') {
      const xs=top.poly.map(p=>p.x), zs=top.poly.map(p=>p.z);
      insert(decks,Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs),top);
    }
    function deckLimit(x,z,ground) {
      let limit=Infinity;
      for(const top of decks.get(key(Math.floor(x/size),Math.floor(z/size))) || []) {
        if(!n.WorldCollision.inside({x,z},top.poly)) continue;
        const p=top.plane, y=p ? p.y+(x-p.x)*p.dx+(z-p.z)*p.dz : top.top;
        if (y>ground+4.8) limit=Math.min(limit,y-1.4);
      }
      return limit;
    }
    // Market's triple-globe standards (fix round): their side globes stand 0.55 m along the street from the shaft at
    // the old anchor height, so a span ending on the shaft is anchored below the arms (base + 7.15 m), and every globe
    // is air no span may pass through (radius plus 0.15 m all round).
    const globeTops=new Map();
    for(const m of mats.marketGlobes) {
      const e=m.elements;
      globeTops.set(`${Math.round(e[12]*10)},${Math.round(e[14]*10)}`,e[13]);
    }
    for(const m of [...mats.lampPole,...mats.pole]) {
      const e=m.elements;
      if(e[5]<2) continue;
      const market=globeTops.has(`${Math.round(e[12]*10)},${Math.round(e[14]*10)}`);
      anchor(e[12],e[13]+e[5]/2-(market?.85:.25),e[14]);
    }
    for(const c of [...sceneObstacles,...sidewalkScenes.map(s=>s.bounds),...buildingColliders.flatMap(c=>c.parts || [c])]) {
      if ([c.minX,c.minZ,c.maxX,c.maxZ].every(Number.isFinite))
        insert(obstacles,c.minX-.3,c.minZ-.3,c.maxX+.3,c.maxZ+.3,c);
    }
    const air=new Map(), signalsNear=new Map();
    for(const m of mats.marketGlobes) {
      const e=m.elements, r=Math.hypot(e[0],e[2]), h=e[5];
      insert(air,e[12]-r-.15,e[14]-r-.15,e[12]+r+.15,e[14]+r+.15,{x:e[12],z:e[14],r:r+.15,low:e[13]-h-.15,high:e[13]+h+.15});
    }
    for(const m of mats.head) {
      const e=m.elements, x=e[12],y=e[13],z=e[14];
      const head={x,y,z,r:.38,low:y-.7,high:y+1.05};
      insert(air,x-.38,z-.38,x+.38,z+.38,head);
      insert(signalsNear,x-10,z-10,x+10,z+10,head);
    }
    for(const tree of sites) {
      const {x,y,z,scale}=tree,r=.18*scale;
      insert(air,x-r,z-r,x+r,z+r,{x,z,r,low:y,high:y+6*scale});
    }
    function signalHeight(x,z,dx,dz) {
      let height=-Infinity;
      for(const h of signalsNear.get(key(Math.floor(x/size),Math.floor(z/size))) || []) {
        const along=(h.x-x)*dx+(h.z-z)*dz, across=(h.x-x)*dz-(h.z-z)*dx;
        if(Math.abs(along)<=9.5 && Math.abs(across)<1.4) height=Math.max(height,h.high+.28);
      }
      return height;
    }
    function anchorAt(x,z,radius) {
      let best=null;
      for(let i=Math.floor((x-radius)/size);i<=Math.floor((x+radius)/size);i++)
        for(let j=Math.floor((z-radius)/size);j<=Math.floor((z+radius)/size);j++)
          for(const a of anchors.get(key(i,j)) || []) {
            const d=Math.hypot(a.x-x,a.z-z);
            if (d<radius) {radius=d; best=a;}
          }
      return best;
    }
    // Wall studs that end a span: each gets a strain insulator at the wall after the solve (the eye-bolt drawn as
    // hardware, not a wire stopping on bare masonry).
    const wallStuds=new Map();
    function wallAnchor(p,side,end,reach=42) {
      const y=p.y+1.1;
      for(const along of [0,3,-3,8,-8,16,-16,28,-28]) {
        const dx=p.rx*side+p.dx*along/25,dz=p.rz*side+p.dz*along/25;
        for(let d=3;d<reach;d+=.4) {
          const x=p.x+dx*d,z=p.z+dz*d;
          const contacts=obstacles.get(key(Math.floor(x/size),Math.floor(z/size)))||[];
          const wall=contacts.find(c=>!c.rideIgnore && (c.obb||c.polygon) && y>c.minY+.1 && y<c.maxY-.1 && n.WorldCollision.inside({x,z},n.WorldCollision.colliderShape(c).points));
          if(!wall)continue;
          let a=d-.4,b=d;
          for(let i=0;i<8;i++){const m=(a+b)/2;if(n.WorldCollision.inside({x:p.x+dx*m,z:p.z+dz*m},n.WorldCollision.colliderShape(wall).points))b=m;else a=m;}
          const stud={x:p.x+dx*(a-.07),y,z:p.z+dz*(a-.07)};
          if(clear(stud,end,true)){wallStuds.set([stud.x,stud.y,stud.z].map(Math.fround).join(':'),stud);return stud;}
          break;
        }
      }
      return null;
    }
    function verge(x,z) {
      const e=nearestEdge(x,z,0,0,35);
      return !e || e.d>e.e.half+.65;
    }
    const hitsLandmark=landmarkIntersector(scene,window.bakeTrees||[]);
    // The J Church through Dolores Park (js/sf-hills-plan.js jChurch, drawn by sf-hills-furniture.js): one track,
    // wired over the park right of way only (z 3066-3390), masts on the park side 3.2 m east of the track, none
    // beside the north stop (east side, z 3068-3094) or across 19th Street (z 3212-3228).
    const jRail=(()=>{
      // clip the surveyed polyline to the right of way by interpolation (its vertices are up to 92 m apart)
      const pts=[];
      for(let i=1;i<jChurchRail.length;i++){
        const [ax,az]=jChurchRail[i-1],[bx,bz]=jChurchRail[i],at=z=>[ax+(bx-ax)*(z-az)/(bz-az),z];
        const z0=Math.max(az,3066),z1=Math.min(bz,3390);if(z0>z1)continue;
        if(!pts.length)pts.push(at(z0));
        const [px,pz]=pts.at(-1),[qx,qz]=at(z1),steps=Math.max(1,Math.ceil(Math.hypot(qx-px,qz-pz)/2));
        for(let k=1;k<=steps;k++)pts.push([px+(qx-px)*k/steps,pz+(qz-pz)*k/steps]);
      }
      const offset=(o,keep)=>{const out=[];for(let i=0;i<pts.length;i++){const a=pts[Math.max(0,i-1)],b=pts[Math.min(pts.length-1,i+1)],L=Math.hypot(b[0]-a[0],b[1]-a[1]);
        if(keep(pts[i][1]))out.push([pts[i][0]-(b[1]-a[1])/L*o,pts[i][1]+(b[0]-a[0])/L*o]);}return out;};
      const r2=v=>Math.round(v*100)/100;
      const strips=[];
      // east (park) side, and west (towards Church Street's back of walk) clear of the south stop (z 3362-3386)
      for(const [z0,z1,side] of [[3096,3212,-1],[3228,3388,-1],[3070,3212,1],[3228,3358,1]]){
        const inner=offset(side*2.2,z=>z>=z0&&z<=z1),outerSide=offset(side*6,z=>z>=z0&&z<=z1);
        const thin=list=>list.filter((_,k)=>k%3===0||k===list.length-1).map(p=>p.map(r2)); // 6 m vertices
        if(inner.length>1)strips.push({kind:'j-church-reservation',ring:[...thin(inner),...thin(outerSide).reverse()]});
      }
      const envelope=[];
      for(let i=5;i<pts.length+4;i+=5){const [ax,az]=pts[i-5],[bx,bz]=pts[Math.min(i,pts.length-1)],L=Math.hypot(bx-ax,bz-az);
        if(L>.1)envelope.push({kind:'rail',x:r2((ax+bx)/2),z:r2((az+bz)/2),dx:r2((bx-ax)/L),dz:r2((bz-az)/L),halfLength:r2(L/2+.3),halfWidth:1.55});}
      return {run:{name:'J Church (Dolores Park)',kind:'lightrail',pts:pts.flat()},strips,envelope};
    })();
    // Mast-free zones. Light reuses the Full bake's list (sharedZones, injected by tools/build-overhead.py), so both
    // tiers place the same masts; the street-site registry exists on Full only.
    const zones=typeof sharedZones!=='undefined'?sharedZones:(()=>{
      const rects=[...jRail.envelope],seen=[];
      // A named map arrival keeps its 25 m run-out (the corridors of the parking bake's capture, which sees arrivals
      // published after construction, then any arrival it did not cover; 2 m either side here).
      for(const [x,z,h] of parkingRunouts){seen.push([x,z]);rects.push({kind:'runout',x,z,dx:+Math.sin(h).toFixed(4),dz:+Math.cos(h).toFixed(4),halfLength:14.5,halfWidth:2});}
      for(const p of [...(n.SF_DESTINATIONS||[]).map(d=>{try{return d.arrival}catch{return null}}),...Object.values(n.TELEPORT_LOCATIONS||{})]){
        if(!p||![p.x,p.z,p.heading].every(Number.isFinite))continue;
        const s=Math.sin(p.heading),c=Math.cos(p.heading),x=+(p.x+s*12.5).toFixed(2),z=+(p.z+c*12.5).toFixed(2);
        if(seen.some(q=>Math.hypot(q[0]-x,q[1]-z)<.05))continue;seen.push([x,z]);
        rects.push({kind:'runout',x,z,dx:+s.toFixed(4),dz:+c.toFixed(4),halfLength:14.5,halfWidth:2});
      }
      // Kerb keep-clear spans of the sites ([x, z, heading along the kerb, half width, half length]).
      for(const [x,z,yaw,hw,hl] of n.parkingKeepClear||[])rects.push({kind:'keep-clear',x:+x.toFixed(2),z:+z.toFixed(2),dx:+Math.sin(yaw).toFixed(4),dz:+Math.cos(yaw).toFixed(4),halfLength:+hl.toFixed(2),halfWidth:+(hw+.5).toFixed(2)});
      // The ballpark's King Street front, gatehouse and plaza: no mast on the sidewalk in front of the gates.
      n.SFBallpark?.reserveParking({reserve:(x,z,yaw,hw,hl)=>rects.push({kind:'gate',x:+x.toFixed(2),z:+z.toFixed(2),dx:+Math.sin(yaw).toFixed(4),dz:+Math.cos(yaw).toFixed(4),halfLength:+hl.toFixed(2),halfWidth:+(hw+5).toFixed(2)})});
      const rings=[];
      const registry=n.DATA?.fullRegion?.streets?.registry;
      if(registry)for(const m of registry.local([-3400,-2900,1800,3600]).masks)rings.push({kind:'site',ring:m.ring.map(([x,z])=>[+x.toFixed(2),+z.toFixed(2)])});
      return {rects,rings,grounds:jRail.strips};
    })();
    const forbidden=poleSites(n,network,rampSites,visitTransitPoses,outerKerbs,buildingColliders,zones);
    function poleCandidate(x,z,contactY,rise=0) {
      if(forbidden(x,z).size) return null;
      const base=groundAt(x,z)+(n.blockAt(x,z)?CURB_H:0), height=Math.max(6.6,contactY-base+1.2)+rise;
      if(hitsLandmark({x,y:base+.25,z},{x,y:base+height,z},.095))return null;
      if (height>10 || base>contactY-2) return null;
      for(const c of obstacles.get(key(Math.floor(x/size),Math.floor(z/size))) || []) {
        if(x>c.minX-.3 && x<c.maxX+.3 && z>c.minZ-.3 && z<c.maxZ+.3 &&
          (c.minY??-Infinity)<base+height && (c.maxY??Infinity)>base+.1 && !c.rideIgnore &&
          (!(c.obb||c.polygon) || n.WorldCollision.contact(n.WorldCollision.circleShape({x,z},.28),c))) return null;
      }
      return {x,y:base+height-.16,z,base,height};
    }
    function installPole(p) {
      if(p.height===undefined)return p;
      const {x,z,base,height}=p;
      push(mats.trolleyPole,x,base+height/2,z,0,.095,height,.095);
      footprints.push({minX:x-.18,maxX:x+.18,minZ:z-.18,maxZ:z+.18});
      return anchor(x,p.y,z);
    }
    function centralMast(p,upper){
      const radius=q=>Math.max(...upper.map(c=>Math.hypot(c.x-q.x,c.z-q.z)));
      const near=forbidden.near(p.x,p.z,12).filter(q=>radius(q)<=6).sort((a,b)=>radius(a)-radius(b));
      for(const q of near){
        const a=anchorAt(q.x,q.z,.8) || poleCandidate(q.x,q.z,p.y);
        if(a && radius(a)<=6 && upper.every(c=>clear(a,c,true)))return a;
      }
      return null;
    }
    function sidewalkAnchor(p,end,side) {
      const candidates=forbidden.near(end.x,end.z,45).filter(q=>
        side*((q.x-p.x)*p.rx+(q.z-p.z)*p.rz)>0);
      function cost(q){const along=(q.x-end.x)*p.dx+(q.z-end.z)*p.dz;
        return Math.hypot(q.x-end.x,q.z-end.z)+Math.abs(along)*.4;}
      candidates.sort((a,b)=>cost(a)-cost(b));
      for(const q of candidates){
        const existing=anchorAt(q.x,q.z,1.3);
        if(existing && clear(existing,end,true))return existing;
        if(forbidden(q.x,q.z).size)continue;
        const base=groundAt(q.x,q.z)+(n.blockAt(q.x,q.z)?CURB_H:0);
        const y=Math.max(base+6.6,p.y+1.2)-.16;
        if(!clear({x:q.x,y,z:q.z},end,true))continue;
        const mast=poleCandidate(q.x,q.z,p.y);if(mast)return mast;
      }
      const wall=wallAnchor(p,side,end);
      if(wall)return wall;
      // Open wharf and reservation blocks have long gaps in recorded kerbs.
      // Look for an existing lamp or wall on the far side before treating a
      // missing sidewalk ring as a missing span.
      const nearby=[];
      for(let i=Math.floor((end.x-80)/size);i<=Math.floor((end.x+80)/size);i++)
        for(let j=Math.floor((end.z-80)/size);j<=Math.floor((end.z+80)/size);j++)
          for(const a of anchors.get(key(i,j))||[]) {
            const lateral=side*((a.x-p.x)*p.rx+(a.z-p.z)*p.rz);
            const along=(a.x-p.x)*p.dx+(a.z-p.z)*p.dz;
            if(lateral>0 && Math.abs(along)<30 && Math.hypot(a.x-end.x,a.z-end.z)<80)nearby.push(a);
          }
      nearby.sort((a,b)=>cost(a)-cost(b));
      const fixed=nearby.find(a=>clear(a,end,true)) || wallAnchor(p,side,end,80);
      if(fixed)return fixed;
      const far=forbidden.near(end.x,end.z,105).filter(q=>
        side*((q.x-p.x)*p.rx+(q.z-p.z)*p.rz)>0);
      far.sort((a,b)=>cost(a)-cost(b));
      for(const q of far)for(const rise of [0,1.5,3]){
        const mast=poleCandidate(q.x,q.z,p.y,rise);
        if(mast && clear(mast,end,true))return mast;
      }
      return null;
    }
    const hitsWood=woodIntersector(window.bakeTrees || []);
    function blocked(reason) {clear.reason=reason;return false;}
    // Clip the complete cable to the five half-spaces of each deck triangle's
    // extrusion. Sampling alone misses short penetrations near a slab corner.
    function intersectsSlab(a,b) {
      const seen=new Set();
      for(let i=Math.floor(Math.min(a.x,b.x)/size);i<=Math.floor(Math.max(a.x,b.x)/size);i++)
        for(let j=Math.floor(Math.min(a.z,b.z)/size);j<=Math.floor(Math.max(a.z,b.z)/size);j++)
          for(const top of decks.get(key(i,j))||[]){
            if(seen.has(top))continue;
            seen.add(top);
            let enter=0,exit=1;
            function clip(u,v) {
              if(u<0 && v<0){exit=-1;return;}
              if(u<0)enter=Math.max(enter,u/(u-v));
              if(v<0)exit=Math.min(exit,u/(u-v));
            }
            const [p,q,r]=top.poly;
            const sign=Math.sign((q.x-p.x)*(r.z-p.z)-(q.z-p.z)*(r.x-p.x));
            if(!sign)continue;
            for(let k=0;k<top.poly.length && enter<=exit;k++){
              const u=top.poly[k],v=top.poly[(k+1)%top.poly.length];
              const side=w=>sign*((v.x-u.x)*(w.z-u.z)-(v.z-u.z)*(w.x-u.x));
              clip(side(a),side(b));
            }
            if(enter>exit)continue;
            const f=top.plane;
            const depth=w=>(f?f.y+(w.x-f.x)*f.dx+(w.z-f.z)*f.dz:top.top)-w.y;
            const da=depth(a),db=depth(b);
            clip(da+.005,db+.005);clip(1.405-da,1.405-db);
            if(enter<=exit)return true;
          }
      return false;
    }
    function clear(a,b,support) {
      if(hitsLandmark(a,b))return blocked(hitsLandmark.object || 'landmark mesh');
      if(intersectsSlab(a,b))return blocked('freeway deck');
      if(hitsWood(a,b)) return blocked('tree limb');
      const steps=Math.max(1,Math.ceil(Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)/.20));
      for(let i=0;i<=steps;i++) {
        const t=i/steps,x=a.x+(b.x-a.x)*t,y=a.y+(b.y-a.y)*t,z=a.z+(b.z-a.z)*t;
        const floor=grade.floorAt(x,z,y-3) ?? groundAt(x,z);
        if(y<floor+3.22 || (!support && (y+.09>grade.roofAt(x,z,y-4) || y+.1>deckLimit(x,z,floor)))) return blocked('road or overhead deck clearance');
        const cell=key(Math.floor(x/size),Math.floor(z/size));
        for(const top of decks.get(cell)||[]) if(n.WorldCollision.inside({x,z},top.poly)) {
          const plane=top.plane, deck=plane?plane.y+(x-plane.x)*plane.dx+(z-plane.z)*plane.dz:top.top;
          if(y>deck-1.405 && y<deck+.03) return blocked('freeway deck');
        }
        for(const p of air.get(cell) || []) {
          if(y>=p.low && y<=p.high && Math.hypot(x-p.x,z-p.z)<p.r) return blocked(p.high-p.low<2?'signal assembly':'tree trunk');
        }
        for(const c of obstacles.get(cell) || []) {
          if (c.rideIgnore || !(c.obb || c.polygon || c.buildingId!=null) || y<(c.minY??-Infinity)-.06 || y>(c.maxY??Infinity)+.06
            || x<c.minX-.05 || x>c.maxX+.05 || z<c.minZ-.05 || z>c.maxZ+.05) continue;
          if(n.WorldCollision.contact(n.WorldCollision.circleShape({x,z},.05),c)) return blocked('building wall');
        }
      }
      return true;
    }
    const sectionFittings=[];
    function insulatorFitting(a,b) {
      const dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z, length=Math.hypot(dx,dy,dz);
      if(length<.02) return;
      dummy.position.set(a.x+.52*dx,a.y+.52*dy,a.z+.52*dz);
      dummy.rotation.set(Math.atan2(Math.hypot(dx,dz),dy),Math.atan2(dx,dz),0,'YXZ');
      dummy.scale.set(1,Math.min(1,length/.6),1);
      dummy.updateMatrix();
      sectionFittings.push(dummy.matrix.clone());
    }
    const stats=n.buildOverhead({geo:n.GEO,nearestEdge,groundAt,onIsland,anchorAt,installPole,wallAnchor,sidewalkAnchor,centralMast,verge,grade,deckLimit,clear,signalHeight,
      routeEnds:routeEnds.trims,extraRails:[jRail.run],
      insulator:insulatorFitting,
      segment(a,b,support) {
        mats.wire.push(a.x,a.y,a.z,b.x,b.y,b.z);
        if (!light) mats.wire.push(+support);
      }});
    {
      const stride=light?6:7,done=new Set();let rosettes=0;
      const fittingAt=(a,b)=>{const L=Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z);if(L<.05)return;const t=Math.min(1,.7/L);
        insulatorFitting(a,{x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z+(b.z-a.z)*t});rosettes++;};
      for(let i=0;i<mats.wire.length;i+=stride){
        const a={x:mats.wire[i],y:mats.wire[i+1],z:mats.wire[i+2]},b={x:mats.wire[i+3],y:mats.wire[i+4],z:mats.wire[i+5]};
        for(const [u,v] of [[a,b],[b,a]]){const k=[u.x,u.y,u.z].map(Math.fround).join(':');
          if(wallStuds.has(k)&&!done.has(k)){done.add(k);fittingAt(u,v);}}
      }
      stats.wallStuds=wallStuds.size;stats.wallFittings=rosettes;
    }
    // Check every final segment, including junctions and strain terminations,
    // after the same Float32 rounding used by the installed wire buffers.
    const scan={masts:0,segments:0,mastHits:0,segmentHits:0};
    for(const m of mats.trolleyPole){const e=m.elements,x=e[12],z=e[14],base=e[13]-e[5]/2;
      scan.masts++;if(hitsLandmark({x,y:base+.25,z},{x,y:base+e[5],z},.095))scan.mastHits++;
    }
    for(let i=0;i<mats.wire.length;i+=light?6:7){
      const point=j=>({x:Math.fround(mats.wire[j]),y:Math.fround(mats.wire[j+1]),z:Math.fround(mats.wire[j+2])});
      scan.segments++;if(hitsLandmark(point(i),point(i+3)))scan.segmentHits++;
    }
    stats.landmarkScan=scan;stats.zones=zones;
    const geometry=referenceGeometry(mats.wire,light);
    window.__overheadBake=packOverhead(mats.wire,mats.trolleyPole,sectionFittings,geometry,stats,light);
