// SF Spin-off: EUC Thrills — © 2026 VibezZzCoder — MIT. Build-time browser survey.
// Called in a frozen Full world by survey-house-sidewalks.py; never imported by the game.
async ([first, end]) => {
  const { buildings, houses, streets, cache, sisters } = window.frontageSurvey;
  const { fronts, entries } = houses;
  function surfaceTile(tx, tz) {
    const key = tx * 4096 + tz;
    if (cache.has(key)) return cache.get(key);
    const tile = streets.tile(tx, tz);
    if (!tile) return null;
    const bins = new Map();
    const parts = tile.geometry();
    // Part 1 is the walk; part 5 contains both flush tar joints and raised road paint.
    for (const positions of [parts[1], parts[5]]) {
      for (let i = 0; i < positions.length; i += 9) {
        const [x,y,z, ax,ay,az, bx,by,bz] = positions.slice(i,i+9);
        if (positions === parts[5] && Math.abs(y - tile.contactBase(x,z)) > .006) continue;
        const ux=ax-x, uz=az-z, vx=bx-x, vz=bz-z, determinant=ux*vz-uz*vx;
        if (Math.abs(determinant) < 1e-9) continue;
        const triangle = {x,y,z,ux,uz,vx,vz,determinant,uy:ay-y,vy:by-y};
        for (let a=Math.floor(Math.min(x,ax,bx)/4); a<=Math.floor(Math.max(x,ax,bx)/4); a++) {
          for (let b=Math.floor(Math.min(z,az,bz)/4); b<=Math.floor(Math.max(z,az,bz)/4); b++) {
            const cell=a*16384+b;
            if (!bins.has(cell)) bins.set(cell,[]);
            bins.get(cell).push(triangle);
          }
        }
      }
    }
    if (cache.size > 192) cache.delete(cache.keys().next().value);
    const result = {tile,bins};
    cache.set(key,result);
    return result;
  }
  function pavement(x,z,nx,nz) {
    // Keep the along-frontage station fixed. At a clipped wall boundary, probe
    // just outside the face before trying the more distant edge of its contact band.
    for (const step of [.002,.02,.12,.32]) {
      const X=x+nx*step, Z=z+nz*step;
      if (streets.coreOwns(X,Z)) return null;
      const surface=surfaceTile(Math.floor(X/64),Math.floor(Z/64));
      if (!surface) continue;
      for (const t of surface.bins.get(Math.floor(X/4)*16384+Math.floor(Z/4)) ?? []) {
        const dx=X-t.x, dz=Z-t.z;
        const u=(dx*t.vz-dz*t.vx)/t.determinant, v=(t.ux*dz-t.uz*dx)/t.determinant;
        if (u < -1e-7 || v < -1e-7 || u+v > 1.0000001) continue;
        return {x:X,z:Z,y:t.y+u*t.uy+v*t.vy};
      }
    }
    return null;
  }
  if (first===0) await writeSisters(JSON.stringify(sisters.map(row=>({
    ...row, stations:row.points.map(([x,z])=>pavement(x,z,0,0))
  }))));
  const output=[];
  for (const b of buildings.slice(first,end)) {
    const id=b.sourceOrdinal, row=id*houses.stride, primary=fronts.getUint8(row+2);
    const corner=fronts.getUint8(row+3), kind=fronts.getUint8(row+1), span=fronts.getUint16(row+14,true)*.01;
    const bottom=houses.wallBottom(b)+(houses.drops?.get(id)??0)*.02;
    const shape=houses.outlines.get(id), units=[];
    let low=Infinity, entry=fronts.getUint32(row+20,true);
    const turns=corner?[0,corner]:[0];
    for (const turn of [...turns,...[1,2,3].filter(t=>t!==corner)]) {
      const face=(primary+turn)%4, width=face%2?b.d:b.w, depth=face%2?b.w:b.d;
      const angle=b.rot+face*Math.PI/2, nx=Math.sin(angle), nz=Math.cos(angle);
      function at(along,forward) {
        const x=b.x+nz*along+nx*(depth/2+forward), z=b.z-nx*along+nz*(depth/2+forward);
        return pavement(x,z,nx,nz);
      }
      function foundation(point) { if (point) low=Math.min(low,point.y); }
      if (shape) {
        const [i,j]=[[2,3],[3,1],[1,0],[0,2]][turn];
        const W=primary%2?b.d:b.w, D=primary%2?b.w:b.d, A=b.rot+primary*Math.PI/2;
        for (let k=0;k<=8;k++) {
          const f=k/8, u=(shape[2*i]*(1-f)+shape[2*j]*f)*W/254;
          const v=(shape[2*i+1]*(1-f)+shape[2*j+1]*f)*D/254;
          foundation(pavement(b.x+Math.cos(A)*u+Math.sin(A)*v,b.z-Math.sin(A)*u+Math.cos(A)*v,nx,nz));
        }
      } else {
        const n=Math.max(4,Math.ceil(width));
        for (let k=0;k<=n;k++) foundation(at((k/n-.5)*width,0));
      }
      if (turn!==0 && turn!==corner) continue;
      const defaultSpan=kind===5?18:kind===3||kind===6?11.5:7.62;
      const n=Math.max(1,Math.round(width/((turn===0 && span)||defaultSpan))), unit=width/n;
      for (let lot=0;lot<n;lot++,entry++) {
        const k=4*entry;
        if (!(entries[k+1]&128)) continue;
        const mirror=entries[k+3]&128?-1:1, centre=(lot+.5)*unit-width/2;
        const door=bottom+((entries[k]+256*(entries[k+1]&31))-1024)*.02;
        const garage=bottom+((entries[k+2]+256*(entries[k+3]&31))-1024)*.02;
        const points={};
        for (const [name,dx,v,half,old] of [['sill',.3,0,.75,door],['garage',-.2,0,Math.min(1.5,.24*unit),garage],['foot',.3,.72,.75,door]]) {
          const stations=[-1,-.5,0,.5,1].map(t=>at(centre+mirror*dx*unit+t*half,v));
          if (!v) stations.forEach(foundation);
          if (stations.some(Boolean)) points[name]={stations,old};
        }
        if (Object.keys(points).length) units.push({entry,points});
      }
    }
    output.push(JSON.stringify({id,bottom,low,units}));
  }
  const text=output.join('\n')+'\n';
  for (let i=0;i<text.length;i+=48000) await writeRows(text.slice(i,i+48000));
}
