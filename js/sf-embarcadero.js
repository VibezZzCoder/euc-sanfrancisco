(function () {
// The source table IDs are stable in the committed DataSF core. Street front
// ranges are inclusive edge indices in those rings; they are not rectangles
// placed at OSM label pins. Two of the footprints wrap around separate sheds.
const N = window.NYC, T = N.THREE, K = N.SFWaterfrontKit;
const buildings = new Map([
  // ID, street edge range, portal edge, number (empty = secondary shed).
  [5630, [6, 11, 8, '28']], [5592, [9, 1, 1, '26']], [5964, [5, 5, 5, '24']],
  [5628, null], [5801, [0,10,0,'3']], [7034, null], [7347, [2, 10, 2, '5']], [5604, [7, 17, 7, '9']],
  [5574, [16, 20, 16, '15']], [5576, [6, 22, 14, '19']],
  [5643, [8,12,12,'27']], [5585, null], [6339, [0,11,8,'31']], [5594, [8, 11, 10, '29']],
  [5610, [5, 5, -1, '']], [7564, [1, 7, 7, '33']], [7877, [2, 26, -1, '']],
  [5670, null], [5684, null], [5768, null], [6652, [0, 4, 2, '35']]
]);
// The main Ferry-to-Broadway bulkhead, the Exploratorium and the Pier 19/23
// pair each share one continuous source record across multiple entrances.
// These five mapped walls sit immediately behind the public walk. Keep their
// door recesses; reduce exterior relief only, including the matching bodies.
const tightFronts=new Set([5604,5574,5576,6339,5594]);
const additionalPortals = new Map([[5801,new Map([[5,'1½'],[8,'1']])],
  [5574,new Map([[3,'17']])],[5576,new Map([[6,'23']])]]);

const stone = 0xc3ae8b, chalk = 0xd2c4ad, baseStone = 0x80786a;
const steel = 0x53615d, glazing = 0x425855, recess = 0x303b38;

function label(parent, frame, text, centre, y, width, height, offset) {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 40;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#343b36'; ctx.font = 'bold 30px Georgia, serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.shadowColor='#bcb29f';ctx.shadowOffsetY=1.5;
  ctx.fillText(`PIER ${text}`, 128, 21);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  const material = new T.MeshStandardNodeMaterial({ map, alphaTest:.4, roughness: .91 });
  material.emissiveNode = N.TSL.texture(map).a.mul(N.TSL.vec3(.66,.49,.30))
    .mul(N.TSL.smoothstep(.5,1.45,N.cityUniforms.uInteriorGlow));
  const mesh = new T.Mesh(new T.PlaneGeometry(width, height), material);
  mesh.rotation.y = frame.angle;
  mesh.userData.detailDistance = 260;
  mesh.position.set(...frame.at(centre, y, offset));
  mesh.name = `Pier ${text} inscription`;
  parent.add(mesh);
}

function shutters(batch, f, left, right, ground, eave, wing) {
  const width = right - left, count = Math.max(1, Math.round(width / (wing ? 4.7 : 9.8)));
  const span = width / count, h = eave - ground;
  for (let i = 0; i < count; i++) {
    const x = left + span * (i + .5), half = span * (wing ? .29 : .33);
    if (!wing && count>3 && i%4===2) {
      // Cargo side: loading canopy, braced apron and a narrow staff door
      // between the larger glazed work bays (water-side context, 046).
      K.beam(batch,f,x-half,x+half,ground+2.65,ground+2.82,-.12,.92,steel);
      K.panel(batch,f,x-.55,x+.55,ground,ground+2.1,.045,0x55645e);
      for(const u of [x-half+.3,x+half-.3])
        K.beam(batch,f,u-.065,u+.065,ground+2.24,ground+2.65,0,.5,baseStone);
      continue;
    }
    K.panel(batch, f, x - half, x + half, ground, ground + h * .48, .034, recess);
    K.panel(batch, f, x - half + .12, x + half - .12, ground, ground + h * .44, .042,
      wing ? 0x6e7970 : 0x85918b);
    for (let j = 1; !N.DATA.lightTerrain && j < 6; j++) {
      const y = ground + h * .43 * j / 6;
      K.panel(batch, f, x - half + .13, x + half - .13, y, y + .044, .055, steel);
    }
    const bay = Math.floor(x + f.at(0,0)[0]);
    const occupied = wing ? bay % 3 !== 0 : bay % 9 === 0;
    K.panel(batch, f, x - half, x + half, ground + h * .61, ground + h * .84, .042, glazing,
      occupied ? 50 + Math.abs(bay % 4) * 15 : 3);
    K.panel(batch, f, x - .065, x + .065, ground + h * .61, ground + h * .84, .055, chalk);
    K.panel(batch, f, x - half, x + half, ground + h * .72, ground + h * .72 + .065, .055, chalk);
    if (wing) K.beam(batch, f, x - half - .12, x + half + .12, ground + h * .6,
      ground + h * .61, -.05, .18, baseStone);
  }
}

// Alternate uses, rather than repeating a shutter and a four-light window.
// Restored piers show bronze shop glazing and deep transoms (042); freight
// wings have fewer, wider doors. The wall remains closed behind each bay.
function wingBays(batch,f,left,right,g,eave,number) {
  const shops=['1','1½','3','5','15','17'].includes(number), h=eave-g;
  const count=Math.max(1,Math.round((right-left)/(shops?6.8:9.2))),w=(right-left)/count;
  if(w<1)return;
  for(let i=0;i<count;i++) {
    const u=left+w*(i+.5),half=w*(shops?.41:.36),open=i%3===1||number==='33';
    const top=g+h*(shops?.62:open?.66:.51);
    const face=shops?.58:open?.96:.39;
    // Keep the backing at the mapped building line; the forward masonry
    // between bays and the soffit make the opening read from a moving rider.
    for(const [lo,hi] of [[u-w/2,u-half],[u+half,u+w/2]])
      K.beam(batch,f,lo,hi,g-.18,top,-.045,face,stone,N.RideGeometry);
    K.beam(batch,f,u-w/2,u+w/2,top+.32,g+h*.745,-.03,face,stone);
    K.panel(batch,f,u-half,u+half,g+.12,top,.045,shops?0x425956:open?0x292d29:0x76766a,shops?28:1);
    for(const x of [u-half,u+half])K.beam(batch,f,x-.16,x+.16,g,top+.26,-.09,.48,baseStone,N.RideGeometry);
    K.beam(batch,f,u-half-.17,u+half+.17,top,top+.31,-.08,.51,chalk);
    if(shops) {
      for(const t of [-.43,0,.43])K.beam(batch,f,u+t*half-.05,u+t*half+.05,g+.15,top,.06,.16,steel);
      K.panel(batch,f,u-half,u+half,g+h*.39,g+h*.39+.12,.17,baseStone);
    } else if(open) {
      K.panel(batch,f,u-half+.28,u+half-.36,g+.2,top-.52,.06,0x383c37);
      K.beam(batch,f,u-half,u+half,top-.48,top,-.04,.34,steel);
    } else for(let j=1;j<6;j++)K.panel(batch,f,u-half,u+half,g+(top-g)*j/6,g+(top-g)*j/6+.045,.08,steel);
    const lights=shops?3:2;
    for(let j=0;j<lights;j++) {
      const x=u+half*1.65*((j+.5)/lights-.5),r=half*.61/lights;
      K.panel(batch,f,x-r,x+r,g+h*.76,eave-.63,.045,glazing,18);
      K.beam(batch,f,x-r-.07,x+r+.07,g+h*.76-.11,g+h*.76,.02,.32,chalk);
      for(const edge of [x-r,x+r])K.beam(batch,f,edge-.075,edge+.075,g+h*.76,eave-.56,.02,.29,baseStone);
    }
  }
}

// The slab and roofs retain the surveyed outer ring. At an entrance the wall
// turns inward to a closed door; the horizontal body follows that same notch.
function entrance(f, ground, eave, number) {
  // 043: the restored north wharves have stepped shoulders. 058: a full
  // glazed pedestrian screen at 15. The working doors are estimates.
  const passenger=number==='35', restored=['1','1½','3','5'].includes(number);
  const museum=number==='15', cargo=number==='33';
  const square=['26','17','31','33'].includes(number);
  const cambered=['24','19','23'].includes(number);
  const h=eave-ground,mid=f.length/2;
  const width=Math.min(f.length-.52,h*(passenger?2.15:museum?1.88:restored?1.68:cargo?2.12:1.54));
  const radius=width*(cargo?.40:passenger?.36:museum?.35:.33);
  return {mid,width,radius,ground,eave,number,passenger,square,cambered,restored,museum,cargo,
    spring:ground+h*(square?.70:museum?.50:cambered?.56:.41),
    rise:h*(square?0:museum?.56:cambered?.20:.48),depth:museum?2.6:passenger?2.25:cargo?2.15:1.75};
}
// Short staffs keep the cloth close to the silhouette at rider eye height.
// Reversed faces share the shed batch and make the ensign visible from the bay.
function flag(batch,f,u,roof,out) {
  const tip=roof+1.55;
  K.beam(batch,f,u-.055,u+.055,roof-.76,tip+.05,out-.06,out+.06,steel);
  const point=(x,y)=>f.at(u+x,tip+y-.13*x,out+.08*x);
  function cloth(left,right,bottom,top,tint,panel) {
    const face=[point(left,bottom),point(right,bottom),point(right,top),point(left,top)];
    if(panel)for(const p of face){p[0]-=f.dz*.026;p[2]+=f.dx*.026;}
    batch.quad(...face,tint);batch.quad(...face.reverse(),tint);
  }
  for(let i=0;i<7;i++)cloth(.055,2.48,-(i+1)*.18,-i*.18,i%2?0xf2e9d8:0xb34f46,false);
  cloth(.055,1.08,-.69,0,0x354d73,true);
}
function portal(batch,parent,f,p) {
  const {mid,width,radius:r,ground:g,eave,spring,rise,depth,number,square,passenger}=p;
  const left=mid-r,right=mid+r, x0=mid-width/2,x1=mid+width/2;
  const top=eave+(passenger?2.4:square?.9:1.65);
  const projection=p.museum?1.20:passenger?1.05:p.cargo?.72:.86;
  const A=(x,y,z)=>f.at(x,y,z+projection);
  const B=(l,r,b,t,back,front,tint)=>K.beam(batch,f,l,r,b,t,back+projection,front+projection,tint);
  for(const [l,r1] of [[x0,left],[right,x1]]) {
    K.beam(batch,f,l,r1,g-1,top,-.15,projection+.12,stone,N.RideGeometry);
    B(l-.09,r1+.09,top-.34,top+.12,-.48,.26,chalk);
    B(l,r1,g-.12,g+.6,-.32,.22,baseStone);
  }
  K.panel(batch,f,left,right,g-1,spring+rise+.1,-depth,recess,12);
  if(!p.museum)K.panel(batch,f,left+.12,right-.12,g+.1,spring-.08,-depth+.04,0x61736e,12);
  // A small glazed leaf against the full loading-door scale.
  const door=left+.3;
  if(!p.museum)B(door,door+1.05,g,g+2.15,-depth+.05,-depth+.14,steel);
  if(!p.museum)K.panel(batch,f,door+.1,door+.95,g+.88,g+1.99,-depth+.16,glazing,58);
  for (const x of [left,right]) {
    const facing=x===left?1:-1;
    const jamb=[A(x,g-1,-depth-projection),A(x,g-1,.12),A(x,spring,.12),A(x,spring,-depth-projection)];
    if(facing===1)jamb.reverse();
    batch.quad(...jamb,baseStone,13);
    // The warm pool is the back of an actual projecting lantern.
    const u=x-facing*.36;
    // Soft light below each lantern, tied to its jamb rather than a world
    // coordinate. Fan vertex intensities fade into the masonry at its edges.
    const centre=A(u,g+2.30,.128);
    const extent=Math.min(.34,(x1-x0-2*r)*.22);
    for(let j=0;j<12;j++) {
      const pool=k=>A(u+extent*Math.cos(k*Math.PI/6),g+2.3+1.35*Math.sin(k*Math.PI/6),.128);
      batch.triangle(centre,pool(j),pool(j+1),stone,[48,3,3]);
    }
    B(u-.19,u+.19,g+2.36,g+2.91,.13,.42,steel);
    K.panel(batch,f,u-.14,u+.14,g+2.41,g+2.84,.43+projection,0xf3dfb3,188);
  }
  const count=square?1:24;
  for(let i=0;i<count;i++) {
    const at=(k,z)=>{
      const a=Math.PI*k/count;
      return A(mid+r*Math.cos(a),spring+rise*Math.sin(a),z);
    };
    const l=at(i+1,.12),h=at(i,.12);
    batch.quad(l,h,A(mid+r*Math.cos(Math.PI*i/count),top,.12),
      A(mid+r*Math.cos(Math.PI*(i+1)/count),top,.12),stone,2);
    // Face into the opening: the rider sees the underside of the arch.
    batch.quad(h,l,at(i+1,-depth-projection),at(i,-depth-projection),baseStone,15);
    if(!square) {
      const ring=(k,d,out)=>{const a=Math.PI*k/count;return A(mid+(r+d)*Math.cos(a),spring+(rise+d)*Math.sin(a),out);};
      const breadth=passenger?.89:p.museum?.61:.53;
      const gap=.039;
      for(const [inner,outer,out,tint] of [[0,.12,.29,baseStone],[.12,.20,.43,chalk],[.20,breadth,.24,stone],[breadth,breadth+.11,.37,chalk]]) {
        const k=i+gap,end=i+1-gap;
        batch.quad(ring(k,inner,out),ring(k,outer,out),ring(end,outer,out),ring(end,inner,out),tint);
        batch.quad(ring(k,inner,.12),ring(k,inner,out),ring(end,inner,out),ring(end,inner,.12),baseStone);
      }
      batch.triangle(A(mid,spring,-depth-projection+.03),at(i,-depth-projection+.03),at(i+1,-depth-projection+.03),p.museum?0x597979:glazing,36);
    }
  }
  if(p.museum) {
    // Two pairs of full-height pedestrian leaves, fixed sidelights and a
    // glazed clerestory all in the same recessed bronze frame (058).
    K.panel(batch,f,left+.10,right-.10,g+.08,spring,-depth+.06,0x506f70,31);
    const w=Math.min(1.12,r/2.4);
    for(let col=-2;col<=2;col++) {
      const u=mid+col*w;
      K.beam(batch,f,u-.054,u+.054,g+.06,g+2.83,-depth+.09,-depth+.22,0x353f3b);
      if(col<2)K.beam(batch,f,u+.18,u+w-.18,g+.98,g+1.05,-depth+.21,-depth+.31,0xb19e77);
    }
    K.beam(batch,f,left,right,g+2.7,g+2.86,-depth+.1,-depth+.24,steel);
    for(const u of [x0+.38,x1-.38]) {
      B(u-.34,u+.34,spring-.8,top+.22,.18,.93,baseStone);
      K.panel(batch,f,u-.28,u+.28,spring-.72,top+.1,projection+.95,0x2f4946);
    }
  }
  for(let j=1;j<8;j++) {
    const u=left+2*r*j/8,h=spring+rise*Math.sqrt(1-((u-mid)/r)**2);
    B(u-.055,u+.055,square?g+.15:spring-.05,h+.02,-depth-projection+.05,-depth-projection+.15,steel);
  }
  B(left,right,spring-.14,spring+.06,-depth-projection+.07,-depth-projection+.19,steel);
  B(x0-.18,x1+.18,top,top+.21,-.55,.28,chalk);
  for(const x of [x0+.19,x1-.19]) {
    B(x-.20,x+.20,g+.58,top-.25,.10,.40,stone);
    for(let y=g+.78;y<top-.32;y+=.61)B(x-.24,x+.24,y,y+.16,.39,.45,chalk);
  }
  B(x0-.28,x1+.28,top-.24,top-.04,-projection,.57,baseStone);
  B(x0-.41,x1+.41,top-.04,top+.21,-projection,.71,chalk);
  if(p.restored || square) {
    const setback=p.restored?width*.16:width*.075;
    B(x0+setback,x1-setback,top+.21,top+(p.cargo?.55:1.18),-.59,.22,stone);
    B(x0+setback-.16,x1-setback+.16,top+(p.cargo?.55:1.18),top+(p.cargo?.73:1.4),-.66,.42,chalk);
  } else if(!p.cambered) {
    for(const out of [-.57,.23]) {
      const pts=[A(x0,top+.21,out),A(x1,top+.21,out),A(mid,top+(passenger?1.38:p.museum?2.45:1.72),out)];
      if(out<0)pts.reverse();batch.triangle(...pts,stone);
    }
    for(const x of [x0,x1]) batch.quad(A(x,top+.21,.23),A(x,top+.21,-.57),A(mid,top+(passenger?1.38:p.museum?2.45:1.72),-.57),A(mid,top+(passenger?1.38:p.museum?2.45:1.72),.23),chalk);
  }
  if(passenger) {
    for(const y of [spring+.32*rise,spring+.62*rise]) {
      const half=r*Math.sqrt(1-((y-spring)/rise)**2);
      B(mid-half,mid+half,y-.07,y+.07,-depth-projection+.05,-depth-projection+.16,steel);
    }
  }
  flag(batch,f,mid,top+(p.museum?2.45:p.restored?1.40:passenger?1.38:1.05),projection-.1);
  label(parent,f,number,mid,passenger?top+.50:top-.62,Math.min(width*.72,8),.88,projection+(passenger?.25:.18));
  if(x0>2.4) {
    wingBays(batch,f,0,x0,g,eave,number);wingBays(batch,f,x1,f.length,g,eave,number);
  }
}

// Split source roof triangles at each slope break. Clipping each triangle,
// rather than filling an oriented box, keeps every inlet in a comb-shaped pier.
function clip(poly, station, value, sign) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const da = sign * (station(a) - value), db = sign * (station(b) - value);
    if (da >= 0) out.push(a);
    if (da * db < 0) {
      const t = da / (da - db);
      out.push({ x: a.x + t * (b.x - a.x), z: a.z + t * (b.z - a.z) });
    }
  }
  return out;
}

function shed(parent, material, id, pts, base, roof, colliders, bounds) {
  const batch = K.batch({facadeLighting:true}), front = buildings.get(id);
  const frames = pts.map((p, i) => K.edge(p, pts[(i + 1) % pts.length]));
  const long = frames.reduce((a, f) => f && (!a || f.length > a.length) ? f : a, null);
  const across = p => -long.dz * p.x + long.dx * p.z;
  const offsets = pts.map(across), start = Math.min(...offsets), width = Math.max(...offsets) - start;
  const half = width / (2 * Math.max(1, Math.round(width / 34)));
  const station = p => (across(p) - start) / half;
  const rise = Math.min(2.15, half * .14), eave = roof - rise / 2;
  const height = p => eave + rise * (1 - Math.abs(1 - station(p) % 2));
  const roofPoint = p => [p.x, height(p), p.z];
  const support = [];
  const triangles = T.ShapeUtils.triangulateShape(pts.map(p => new T.Vector2(p.x, -p.z)), []);
  for (const tri of triangles) {
    const poly = tri.map(i => pts[i]), stations = poly.map(station);
    for (let k = Math.floor(Math.min(...stations)); k < Math.ceil(Math.max(...stations)); k++) {
      const section = clip(clip(poly, station, k, 1), station, k + 1, -1);
      for (let j = 1; j + 1 < section.length; j++) {
        const a = roofPoint(section[0]), b = roofPoint(section[j]), c = roofPoint(section[j + 1]);
        batch.triangle(a, b, c, k % 2 ? 0x8f9891 : 0x9ea49b);
        support.push(...a, ...b, ...c);
      }
    }
  }
  N.RideGeometry?.addTriangles(new Float32Array(support), null, 'pavement', { layered: true });
  if (long.length > 70 && !N.DATA.lightTerrain) {
    // Glazed roof lights in short runs on the seaward sheds. Clip them by
    // both the source roof and its slope instead of extending over a cutout.
    const along = p => (long.dx*p.x + long.dz*p.z) / 21;
    for (const tri of triangles) {
      const poly=tri.map(i=>pts[i]), acrossValues=poly.map(station);
      for (let k=0; k<Math.max(...acrossValues); k+=2) {
        const strip=clip(clip(poly,station,k+.51,1),station,k+.65,-1);
        if (strip.length<3) continue;
        const ends=strip.map(along);
        for (let j=Math.floor(Math.min(...ends)); j<Math.ceil(Math.max(...ends)); j++) {
          const light=clip(clip(strip,along,j+.12,1),along,j+.73,-1);
          const pt=p=>[p.x,height(p)+.035,p.z];
          for (let c=1;c+1<light.length;c++) batch.triangle(pt(light[0]),pt(light[c]),pt(light[c+1]),0x647c7d);
        }
      }
    }
  }
  N.RideGeometry?.addPrism(pts, base - 1, base);
  // All these records originally used rectangular masses. Those were excluded
  // from the road graph; the exact new concave outline is for people and EUCs.
  // Pier 5: cut a public through-bay across the narrow restored wing.
  const passage=id===7347?frames[10]:null;
  const along=p=>passage.dx*(p.x-pts[10].x)+passage.dz*(p.z-pts[10].z);
  const opening=passage?[passage.length*.52-2.2,passage.length*.52+2.2]:null;
  const mouths=[[],[]], lintel=base+4.9;
  const outline=[];
  frames.forEach((f, i) => {
    if (!f) return;
    const a = pts[i], b = pts[(i + 1) % pts.length], t0 = station(a), t1 = station(b);
    const wing = front && (front[0] <= front[1] ? i >= front[0] && i <= front[1] : i >= front[0] || i <= front[1]);
    const [x,,z] = f.at(f.length/2,0,.2);
    const ground=Math.min(eave-3.8,Math.max(base,N.Terrain.groundAt(x,z)));
    const number=additionalPortals.get(id)?.get(i) || (front && i===front[2]?front[3]:null);
    const port=number && number!=='27'?entrance(f,ground,eave,number):null;
    const cuts=[0,1];outline.push(a);
    if(port) {
      const l=port.mid-port.radius,r=port.mid+port.radius;
      cuts.push(l/f.length,r/f.length);
      for(const [u,d] of [[l,0],[l,-port.depth],[r,-port.depth],[r,0]]) {
        const [x,,z]=f.at(u,0,d);outline.push({x,z});
      }
    }
    for (let k = Math.floor(Math.min(t0, t1)) + 1; k < Math.max(t0, t1); k++) cuts.push((k - t0) / (t1 - t0));
    const exits=[];
    if(passage)for(const [j,u] of opening.entries()) {
      const t=(u-along(a))/(along(b)-along(a));
      if(t>0 && t<1){cuts.push(t);exits.push(t*f.length);mouths[j].push(f.at(t*f.length,0));}
    }
    cuts.sort((x, y) => x - y);
    for (let j = 1; j < cuts.length; j++) {
      const lo = cuts[j - 1] * f.length, hi = cuts[j] * f.length;
      const atRoof = u => { const [x,,z] = f.at(u, 0); return [x, height({ x, z }), z]; };
      if(port && Math.abs((lo+hi)/2-port.mid)<port.radius)continue;
      const midPoint=f.at((hi+lo)/2,0);
      const stationInWing=passage?along({x:midPoint[0],z:midPoint[2]}):0;
      const bottom=passage && stationInWing>opening[0] && stationInWing<opening[1]?lintel:base-1;
      batch.quad(f.at(lo, bottom), f.at(hi, bottom), atRoof(hi), atRoof(lo), wing ? stone : 0xb8bcb1,
        wing ? 255 : 0);
    }
    if (!wing && f.length>8 && N.Terrain.groundAt(x,z)<base+1) {
      K.panel(batch,f,0,f.length,N.Terrain.waterLevel-.35,base-.08,.015,0x766e5f);
      K.beam(batch,f,0,f.length,base-.40,base-.12,-.1,.11,0x504f47);
    }
    if(exits.length===2) {
      exits.sort((a,b)=>a-b);
      wingBays(batch,f,0,exits[0],ground,eave,'5');
      wingBays(batch,f,exits[1],f.length,ground,eave,'5');
      K.beam(batch,f,exits[0]-.2,exits[1]+.2,lintel,lintel+.38,-.15,.48,chalk);
      return;
    }
    if (f.length < 2.6) return;
    const face=tightFronts.has(id) && (wing || port)?{...f,
      at:(u,y,v=0)=>f.at(u,y,v>0?v*.16:v),limitedProjection:true}:f;
    if(wing && !port)K.beam(batch,face,0,f.length,ground-.22,ground+.62,-.08,.12,baseStone,N.RideGeometry);
    if (wing && !port) K.beam(batch,face,0,f.length,eave-.25,eave+.16,-.2,.28,chalk);
    if (number==='27') {
      const bays=6,w=f.length/bays;
      for(let j=0;j<bays;j++) {
        K.panel(batch,f,j*w+.16,(j+1)*w-.16,ground+.18,eave-.72,.044,glazing,j%3===0?38:4);
        K.beam(batch,face,j*w,j*w+.15,ground,eave-.66,-.03,.17,steel);
        K.panel(batch,f,j*w+.16,(j+1)*w-.16,ground+2.4,ground+2.51,.06,chalk);
      }
      K.beam(batch,face,0,f.length,ground+2.95,ground+3.14,-.18,.93,steel);
      K.beam(batch,face,0,f.length,eave-.75,eave+.35,-.3,.3,stone);
      flag(batch,f,f.length*.77,eave+.35,-.1);
      label(parent,f,number,f.length/2,eave-.2,5,.8,.31);
    } else if (number) portal(batch,parent,face,port);
    else if(wing)wingBays(batch,face,0,f.length,ground,eave,front[3]);
    else shutters(batch, f, 0, f.length, ground, eave, false);
  });
  const body=(polygon,minY,maxY)=>colliders.push({...bounds,minY,maxY,polygon,buildingId:id,skipRoadNetwork:true});
  if(passage) {
    body(clip(outline,along,opening[0],-1),base,lintel);
    body(clip(outline,along,opening[1],1),base,lintel);
    body(outline,lintel,eave);
    const low=[],high=[];
    for(const [j,pair] of mouths.entries()) {
      const [a,b]=pair, bottom=p=>[p[0],base,p[2]],top=p=>[p[0],lintel,p[2]];
      const face=[bottom(a),bottom(b),top(b),top(a)];
      batch.quad(...(j===0?face:face.reverse()),baseStone);
      low.push(bottom(a),bottom(b));high.push(top(a),top(b));
    }
    batch.quad(low[0],low[2],low[3],low[1],baseStone);
    batch.quad(high[0],high[1],high[3],high[2],baseStone);
  } else body(outline,base,eave);
  batch.finish(parent, material, `Embarcadero transit shed ${id}`);
}

function material(facadeLighting = true) {
  const mat = new T.MeshStandardNodeMaterial({ vertexColors: true, roughness: .84 });
  if (facadeLighting) {
    const {attribute,smoothstep,vec3,mix} = N.TSL;
    const glow = attribute('facadeNight','float');
    mat.emissiveNode = vec3(1,.69,.40).mul(mix(glow,.018,N.TSL.step(.99,glow)))
      .mul(smoothstep(.5,1.45,N.cityUniforms.uInteriorGlow));
  }
  return mat;
}

// Traced building 5958 is the entire Pier 7 boardwalk, not a shed. The other
// two are the roofs of the E and B gangways. The deck builder owns these sites.
const deckBuildings = new Set([5958, 9324, 9498, 15475]);

// Centre x, edge of the clockwise float ring, fraction along that edge and
// measured run landward. A pier's name alone is not a dry shore connection.
const landings = new Map([
  [981, [3,.5,50]], [951, [3,.5,50]], [922,[3,.5,52]], [772,[3,.65,37]],
  [830, [2,.65,40]], [888,[5,.25,19]], [668,[4,.4,14]], [690,[1,.5,8]],
  [712, [0,.5,6]], [661,[0,.5,6]], [-188,[1,.5,17]], [577,[28,.5,8]]
]);
const groundAt = (x,z) => N.Terrain.groundAt(x,z) + (N.blockAt(x,z) ? N.CURB_H : 0);

// Level slab: the vertex-only maximum misses old ground inside concave rings.
function deckHeight(p) {
  const ring=p.ring,xs=ring.map(q=>q.x),zs=ring.map(q=>q.z);
  const minX=Math.min(...xs),maxX=Math.max(...xs),minZ=Math.min(...zs),maxZ=Math.max(...zs);
  let high=Math.max(...ring.map(q=>groundAt(q.x,q.z)));
  const inside=(x,z)=>{
    let inRing=false;
    for(let i=0,j=ring.length-1;i<ring.length;j=i++) {
      const a=ring[i],b=ring[j];
      if((a.z>z)!==(b.z>z)&&x<(b.x-a.x)*(z-a.z)/(b.z-a.z)+a.x)inRing=!inRing;
    }
    return inRing;
  };
  for(let x=minX;x<=maxX;x+=.5) for(let z=minZ;z<=maxZ;z+=.5) {
    if(inside(x,z))high=Math.max(high,groundAt(x,z));
  }
  const key=Math.round(p.cx),[i,fraction,run]=landings.get(key);
  const f=K.edge(ring[i],ring[(i+1)%ring.length]);
  const width=key===577?f.length:Math.min(4.2,f.length*.44);
  // The slab must meet the grade-limited profile. Resetting just the first
  // row to the old slab height leaves a steep lip on the short fingers.
  const {bank}=K.landingProfile(f,fraction,run,width,groundAt);
  return Math.max(N.Terrain.waterLevel+.94,high+.15,bank[0]);
}

function pierResources() {
  const mat = material(false), light = material(false);
  light.emissiveNode = N.TSL.vec3(1,.71,.36).mul(N.TSL.smoothstep(.7,1.45,N.cityUniforms.uInteriorGlow)).mul(2.1);
  return { mat, light };
}

// A moored launch sits just outside the deck; all working-deck access stays
// on the landward side. The hull uses the same ring for drawing and contact.
function mooredLaunch(batch,frame,water,ride) {
  const mid=frame.length/2, pts=[[-8,2.6],[-7,5.6],[4.8,5.6],[8.6,4.3],[6.7,2.5]];
  const hull=pts.map(([u,v])=>frame.at(mid+u,water+1.0,v));
  const keel=pts.map(([u,v])=>frame.at(mid+.87*u,water-.4,4+(v-4)*.6));
  for(let i=0;i<hull.length;i++) {
    const j=(i+1)%hull.length;
    batch.quad(keel[j],keel[i],hull[i],hull[j],0x29414b);
    if(i>0&&j)batch.triangle(hull[0],hull[i],hull[j],0x9e9180);
  }
  const ring=hull.map(([x,,z])=>({x,z}));
  ride?.addPrism(ring,water-.4,water+1);
  ride?.addTop(ring,water+1,'pavement',{layered:true,shore:true});
  K.beam(batch,frame,mid-4,mid+3.2,water+1,water+2.18,2.9,5.25,chalk,ride);
  K.beam(batch,frame,mid-3.8,mid+3,water+2.18,water+2.83,3,5.17,glazing,ride);
  K.beam(batch,frame,mid-4.1,mid+3.4,water+2.83,water+3.01,2.83,5.34,stone,ride);
}

const boardMaterial=K.boardMaterial;

function dressPier(group, resources, p, top) {
  const key = Math.round(p.cx), [entry,fraction,run] = landings.get(key);
  const wood = key === 577, terminal = p.name.startsWith('Ferry Building Gate') && run > 25;
  const batch = K.batch(), glass = K.batch(), ride = N.RideGeometry;
  const full = !N.DATA.lightTerrain;
  p.ring.forEach((a,i) => {
    const f = K.edge(a,p.ring[(i+1)%p.ring.length]);
    if (!f) return;
    K.deckEdge(batch,f,top,N.Terrain.waterLevel,full,wood);
    if(full && i===0 && (key===981 || key===922 || key===951))
      mooredLaunch(batch,f,N.Terrain.waterLevel,ride);
    if (i === entry) {
      K.gangway(batch,f,fraction,run,wood ? f.length : Math.min(4.2, f.length*.44),top,terminal,groundAt,key===772);
    } else if (wood && i < 26) {
      K.railing(batch,f,top,0,f.length,-.10,ride);
      if (f.length > 40) {
        const n=Math.round(f.length / 19);
        for (let j=0;j<n;j++) {
          const u=f.length*(j+.5)/n;
          K.lamp(batch,glass,f,u,top,-.46,ride,2.0);
          K.bench(batch,f,u+3.1,top,-.38,ride);
        }
      }
    } else if (!wood && f.length > 8) {
      // Low painted rubbing strake, broken at the boarding side.
      K.beam(batch,f,.1,f.length-.1,top-.09,top+.045,-.21,-.025,0xcab166,ride);
      if (!full || f.length <= 16) return;
      // Two small cast mooring horns on a steel foot, clear of the gangway.
      const u=f.length*.57;
      K.beam(batch,f,u-.37,u+.37,top,top+.08,-.74,-.23,steel,ride);
      K.beam(batch,f,u-.13,u+.13,top+.08,top+.36,-.62,-.34,recess,ride);
      K.beam(batch,f,u-.39,u+.39,top+.36,top+.48,-.64,-.32,recess,ride);
    }
  });
  batch.finish(group,resources.mat,`${p.name} edge and landing`);
  glass.finish(group,resources.light,`${p.name} lantern glazing`);
}

// Long straight reaches in the baked hydro-flattened outline. Break at the
// ferry/gangway landings and street ends rather than fencing across a pier.
const seawalls = [
  [[1182,-182],[1158,-238]], [[1164,-260],[916,-520]],
  [[921,-540],[892,-571]], [[679,-835],[654,-870]],
  [[547,-1023],[498,-1102],[486,-1112]],
  [[460,-1134],[444,-1155],[437,-1191],[398,-1224]],
  [[345,-1296],[336,-1317]], [[228,-1462],[212,-1493]],
  [[221,-1564],[194,-1599]],
  [[-73,-1930],[-114,-1970]], [[-177,-1989],[-224,-2021]],
  [[-296,-2019],[-333,-2042]]
];
// Stations along the existing 2 m quay sections occupied by a surveyed
// building ring. Public access past these intervals uses the boulevard.
const workingBerths=[[],[],[],[],[[0,8],[14,20],[24,32],[40,48]],
  [[25,29],[31,47]],[],[],[[0,23]],[],[[21,29]],[[0,22]]];

// Centre of the landward walk, fitted to the bay-side carriageway and the
// core building rings with a 2.9 m lateral clearance. A turn in the road
// graph is not necessarily a turn in the sidewalk (notably at Pier 33).
const boulevard = [
  [1280,172.8], [1280.3,167.2], [1279.6,163.4], [1277,157.5], [1276.9,154.5], [1277.7,152.5],
  [1279.9,140.5], [1274.9,64], [1271.1,52.4], [1270,50.5], [1269.4,47.4], [1270.6,43.2], [1270.9,35.2],
  [1264.4,5], [1261.7,-0.3], [1260.3,-2], [1259.4,-4.9], [1258.6,-15], [1251.8,-35.7], [1245.2,-46],
  [1243.6,-47.5], [1242.3,-50.3], [1242.3,-52.6], [1239.7,-64.5], [1229,-85.8], [1222.4,-93.5],
  [1220.6,-94.8], [1219,-97.3], [1218.8,-99.5], [1216.2,-107], [1211.9,-113.4], [1207.5,-117.3],
  [1203.7,-119.4], [1201.3,-122.1], [1200.6,-124.2], [1194.2,-134.7], [1142.3,-186.7], [1140.5,-187.8],
  [1087.5,-241.5], [1057.8,-283.9], [1024.1,-364.7], [1012.8,-388.5], [1005,-398], [1003.2,-399.4],
  [1001.4,-402.2], [1000.5,-408.5], [999.1,-412.1], [994.7,-418.1], [988.1,-428.5], [985.3,-431.1],
  [979.8,-434.3], [977.8,-436.7], [977.3,-438.9], [971.8,-449.8], [964.1,-458.8], [866.8,-564.1],
  [784.1,-660.8], [670.6,-813.2], [600.7,-910], [506.7,-1038.1], [414.8,-1169.9], [412.1,-1174.2],
  [407.7,-1180.2], [403.1,-1188.3], [399.2,-1193.3], [398.5,-1195.2], [374.4,-1229.3], [372.8,-1230.6],
  [364.8,-1242], [363.2,-1243.3], [357.5,-1251.4], [352.9,-1257.9], [351.4,-1261.8], [312.4,-1317],
  [310.8,-1318.3], [308.5,-1321.5], [307.8,-1323.5], [303.2,-1329.9], [300.1,-1332.6], [290.9,-1345.6],
  [289.4,-1349.4], [270.8,-1375.9], [181.4,-1500.7], [179.9,-1502.1], [176.4,-1506.9], [175.6,-1508.8],
  [38.8,-1700], [10.9,-1736.3], [1.3,-1743.9], [-0.6,-1744.9], [-3.1,-1747.3], [-3.9,-1749.4],
  [-10.8,-1759.6], [-18.3,-1766.3], [-25.5,-1770.2], [-34.4,-1778.2], [-39,-1785.1], [-76.1,-1818.5],
  [-77.9,-1819.5], [-95.8,-1835.5], [-96.9,-1837.2], [-105.7,-1845.1], [-109.4,-1847], [-113.1,-1851.7],
  [-180.9,-1913.3], [-184.5,-1915.3], [-188.3,-1920.1], [-195.6,-1926.8], [-199.3,-1928.7],
  [-211.6,-1935.9], [-214.1,-1937.7], [-215.1,-1939.7], [-223.2,-1948.9], [-290.3,-1995.5],
  [-292.3,-1996.3], [-295.5,-1998.5], [-297.5,-1999.3], [-302.4,-2002.7], [-304.3,-2003.4],
  [-314.1,-2010.2], [-319.9,-2012.4], [-322.5,-2013.9], [-323.7,-2015.7], [-329.6,-2021.1],
  [-386.3,-2051.6], // Pier 35: shared section, not a capped end or an overlapping slab.
  [-430,-2079],[-443,-2083],[-453,-2085],[-473,-2094],[-595,-2163],[-623,-2173],
  [-654,-2176],[-664,-2178],[-668,-2180],[-668,-2190.35]
];

// Clip a short tangent either side of the three surveyed kinks, then use
// a quadratic arc between them. Adjacent sections meet on the angle bisector.
function walkAlignment() {
  const points=[];
  for(let i=0;i<boulevard.length;i++) {
    const p=boulevard[i];
    if(![-214.1,1219,977.8].includes(p[0])) {points.push(p);continue;}
    const toward=q=>{const len=Math.hypot(q[0]-p[0],q[1]-p[1]);const t=Math.min(.4,1.5/len);return p.map((v,j)=>v+(q[j]-v)*t);};
    const a=toward(boulevard[i-1]),b=toward(boulevard[i+1]);
    for(let k=0;k<=4;k++){const t=k/4;points.push(p.map((v,j)=>(1-t)**2*a[j]+2*t*(1-t)*v+t*t*b[j]));}
  }
  return points;
}
const walkPath=walkAlignment();

function streetWalk(parent,resources,obstacles,nearLanding) {
  const ride=N.RideGeometry,full=!N.DATA.lightTerrain;
  let batch=K.batch({facadeLighting:true}),glass=K.batch(),surface=[],previous=null,station=0,distance=0;
  const walkMaterial=full?material(true):resources.mat;
  let nextStandard=12,travel=0;
  // Boot time (2026-12-01): every segment's filter below scanned all the city's building colliders. A box test
  // against the 64 m cells along the walk keeps, in their order, exactly the obstacles some segment's filter could
  // admit (each segment's box lies inside its cells), so each segment's list is unchanged.
  const CELL=64,cells=new Set();
  for(let i=1;i<walkPath.length;i++){const [ax,az]=walkPath[i-1],[bx,bz]=walkPath[i];
    for(let x=Math.floor((Math.min(ax,bx)-6)/CELL);x<=Math.floor((Math.max(ax,bx)+6)/CELL);x++)
      for(let z=Math.floor((Math.min(az,bz)-6)/CELL);z<=Math.floor((Math.max(az,bz)+6)/CELL);z++)cells.add(x*100003+z);}
  const along=obstacles.filter(o=>{
    if(!(Number.isFinite(o.minX)&&Number.isFinite(o.maxX)&&Number.isFinite(o.minZ)&&Number.isFinite(o.maxZ)))return true;
    for(let x=Math.floor(o.minX/CELL);x<=Math.floor(o.maxX/CELL);x++)for(let z=Math.floor(o.minZ/CELL);z<=Math.floor(o.maxZ/CELL);z++)
      if(cells.has(x*100003+z))return true;
    return false;});
  for(let i=1;i<walkPath.length;i++) {
    const [ax,az]=walkPath[i-1],[bx,bz]=walkPath[i];
    const f=K.edge({x:ax,z:az},{x:bx,z:bz}), divisions=Math.ceil(f.length/1.25);
    const local=along.filter(o=>o.minX<Math.max(ax,bx)+6 && o.maxX>Math.min(ax,bx)-6 &&
      o.minZ<Math.max(az,bz)+6 && o.maxZ>Math.min(az,bz)-6);
    for(let j=i===1?0:1;j<=divisions;j++,station++) {
      const u=f.length*j/divisions;
      const section=[-2.15,-1.90,0,2.15].map(v=>{
        const pt=f.at(u,0,v);
        // Only the inserted arc stations need a mitre. Tiny reversing
        // segments elsewhere in the mapped alignment must keep their old edges.
        if(j===divisions && i+1<walkPath.length && !boulevard.includes(walkPath[i])) {
          const [nx,nz]=walkPath[i+1],len=Math.hypot(nx-bx,nz-bz),dx=(nx-bx)/len,dz=(nz-bz)/len;
          const denom=1+f.dx*dx+f.dz*dz;
          pt[0]=bx-v*(f.dz+dz)/denom;pt[2]=bz+v*(f.dx+dx)/denom;
        }
        const taper=i===1?Math.min(1,u/2.4):1;
        const base=groundAt(pt[0],pt[2])+.004;
        const height=pavedHeight(pt[0],pt[2]);
        pt[1]=taper===1?height:base+(height-base)*taper;
        if(i===walkPath.length-1 && N.SFPier39){
          // The final span meets the south edge of the 5.30 m perimeter walk.
          // All four corners land at its height, without extending beneath it.
          const t=j/divisions;
          pt[1]+=(N.SFPier39.platform-pt[1])*t;
        }
        return pt;
      });
      if(previous) {
        for(let c=0;c<3;c++) {
          const a=previous[c],b=previous[c+1],d=section[c],e=section[c+1];
          batch.quad(a,b,e,d,c===0?0xd0c7ae:station%6===0?0xbab1a2:0xbfb7a9,3);
          surface.push(...a,...b,...e,...a,...e,...d);
        }
      }
      const pos=section[3];
      if(travel+u>=nextStandard && !nearLanding(pos) && !local.some(o=>
        o.minX<pos[0]+2.6 && o.maxX>pos[0]-2.6 && o.minZ<pos[2]+2.6 && o.maxZ>pos[2]-2.6)) {
        // Three pieces per standard; the warm pool sits on the walk side.
        const h=pos[1];
        const [px,,pz]=f.at(u,h,0);
        K.poolAt(px,h,pz,3);
        // Clearance includes the adjacent paving cells on the outside of a bend.
        K.beam(batch,f,u-.10,u+.10,h-.05,h+6,2.91,3.11,steel,ride);
        K.beam(batch,f,u-.63,u+.63,h+5.97,h+6.14,2.82,3.20,steel);
        K.beam(full?glass:batch,f,u-.48,u+.48,h+5.79,h+5.97,2.77,3.24,0xffdd9a);
        nextStandard=travel+u+29;
      }
      previous=section;
    }
    distance+=f.length;travel+=f.length;
    if(distance>180 || i===walkPath.length-1) {
      ride?.addTriangles(new Float32Array(surface),null,'pavement',{layered:true});
      batch.finish(parent,walkMaterial,'Embarcadero boulevard paving');
      glass.finish(parent,resources.light,'Boulevard lantern glazing');
      distance=0;batch=K.batch({facadeLighting:true});glass=K.batch();surface=[];
    }
  }
}

// Account for the old 15 cm kerb and its triangulated top even when a
// paving quad straddles the edge of a block. Only used at construction.
function pavedHeight(x,z) {
  return Math.max(groundAt(x,z),groundAt(x+1,z),groundAt(x-1,z),groundAt(x,z+1),groundAt(x,z-1))+.08;
}

function plazaFrame() {
  return K.edge({x:647.7,z:-796.4},{x:738.8,z:-672.7});
}

function plazaPalms(sites) {
  const f=plazaFrame(), island=N.blockAt(704,-720);
  if(!island)return;
  // Leave the Market axis open. Stagger paired avenues on the wings of
  // the court and continue the waterside row along the platform's back.
  for(const v of [9,16,23])for(let u=9;u<=182;u+=8) {
    if(u>76 && u<101)continue;
    const along=u+(v===16?2:0), [x,,z]=f.at(along,0,v);
    if(N.blockAt(x,z)!==island || N.blockAt(x-1,z)!==island ||
      sites.some(s=>Math.abs(s.x-x)<3 && Math.abs(s.z-z)<3))continue;
    sites.push({x,z,y:pavedHeight(x,z),species:4,tier:1,
      scale:1.08+.12*Math.cos(along),yaw:along*2.4});
  }
}

function plazaArrival(parent,resources) {
  // The two mapped tram centre lines pass diagonally
  // through the mapped median. The platform is on the plaza side of both.
  const f=plazaFrame();
  const batch=K.batch(),glass=K.batch(),surface=[],ride=N.RideGeometry;
  const median=N.blockAt(704,-720);
  const at=(u,v,lift)=>{
    const p=f.at(u,0,v);p[1]=pavedHeight(p[0],p[2])+lift-.033;return p;
  };
  const tile=(a,b,c,d,tint)=>{
    batch.quad(a,b,c,d,tint);surface.push(...a,...b,...c,...a,...c,...d);
  };
  if(median)for(let u=4;u<146;u+=2)for(let v=3.2;v<29;v+=2) {
    const pts=[[u,v],[u,v+2],[u+2,v+2],[u+2,v]].map(([x,z])=>at(x,z,.036));
    if(pts.every(p=>N.blockAt(p[0],p[2])===median))
      tile(...pts,(u%12===4||v===3.2)?0x704c41:0x81786d);
  }
  const level=at(86,4,.20)[1];
  for(let u=66;u<100;u++) {
    const h=t=>Math.min(1,(t-66)/3,(100-t)/3)*.19+.045;
    for(const [v,w,tint] of [[2.9,3.18,0xc9ad60],[3.18,5.6,0xa8a294]])
      tile(at(u,v,h(u)),at(u,w,h(u)),at(u+1,w,h(u+1)),at(u+1,v,h(u+1)),tint);
  }
  for(const u of [79,87,95])K.beam(batch,f,u-.09,u+.09,level-.22,level+2.85,5.18,5.36,steel,ride);
  K.beam(batch,f,78.5,95.5,level+2.85,level+3.03,3.1,5.68,0x52665d,ride);
  K.beam(batch,f,79,95,level+.82,level+.93,5.18,5.36,steel,ride);
  if(!N.DATA.lightTerrain)for(const u of [63,104])K.lamp(batch,glass,f,u,at(u,7,.04)[1],7,ride);
  const lanterns=N.DATA.lightTerrain?batch:glass;
  for(const u of [76,102]) {
    const v=20,y=at(u,v,.04)[1];
    const block=(r,b,t,colour,target=batch)=>K.beam(target,f,u-r,u+r,y+b,y+t,v-r,v+r,colour,ride);
    block(.83,0,.55,0x615d55);
    block(.62,.55,1.55,0x827c6e);
    block(.43,1.55,9.2,0xd2c8a6,lanterns);
    for(const h of [1.55,3.5,5.5,7.5,9.2])block(.48,h,h+.13,0x524e45);
    block(.56,9.33,9.6,0x777466);
  }
  for(const u of [32,60,119,140]) {
    const v=12.5,y=at(u,v,.04)[1];
    K.beam(batch,f,u-.12,u+.12,y-.05,y+5.8,v-.12,v+.12,steel,ride);
    K.beam(batch,f,u-.85,u+.85,y+5.7,y+5.86,v-.10,v+.10,steel);
    for(const side of [-.72,.72])K.beam(lanterns,f,u+side-.19,u+side+.19,y+5.86,y+6.4,v-.2,v+.2,0xffecd0);
    K.bench(batch,f,u+2.7,y,v,ride);
  }
  for(const u of [53,126]) {
    const v=19,y=at(u,v,.04)[1];
    K.beam(batch,f,u-1.4,u+1.4,y-.05,y+1.04,v-1,v+1,0x585342,ride);
    K.beam(batch,f,u-1.25,u+1.25,y+1.04,y+2.25,v-.92,v+.92,0x334d46,ride);
    K.beam(batch,f,u-1.65,u+1.65,y+2.25,y+2.48,v-1.18,v+1.18,0x585146,ride);
  }
  ride?.addTriangles(new Float32Array(surface),null,'pavement',{layered:true});
  batch.finish(parent,resources.mat,'Harry Bridges Plaza and Ferry stop');
  glass.finish(parent,resources.light,'Ferry stop lantern glazing');
}

// The baked land mask stair-steps along the working berths. Join the bank
// to continuous quay faces along the outer fingers; leave their inlets open.
const quayLines=[
  [[227,-1523.3],[396.49,-1642.74],[376.83,-1670.86],[229,-1566.6]],
  [[190,-1622.3],[334.61,-1729.67],[321.14,-1748.48],[313.84,-1757.74],[159.63,-1642.68]],
  [[99,-1645],[146,-2045],[145,-2064],[103,-2103],[94,-2100],[-63,-1927]]
];
function workingQuays(parent,resources) {
  const ride=N.RideGeometry;
  for(const line of quayLines) {
    const frames=line.slice(1).map(([x,z],i)=>K.edge({x:line[i][0],z:line[i][1]},{x,z}));
    const normals=line.map((p,i)=>{
      const a=frames[Math.max(0,i-1)],b=frames[Math.min(i,frames.length-1)];
      const d=1+a.dx*b.dx+a.dz*b.dz;
      return [-(a.dz+b.dz)/d,(a.dx+b.dx)/d];
    });
    const batch=K.batch(),surface=[];
    let prev=null;
    frames.forEach((f,i)=>{
      const n=Math.ceil(f.length/2);
      for(let j=i?1:0;j<=n;j++) {
        const t=j/n,[cx,,cz]=f.at(t*f.length,0);
        const at=off=>[cx+off*(normals[i][0]*(1-t)+normals[i+1][0]*t),0,
          cz+off*(normals[i][1]*(1-t)+normals[i+1][1]*t)];
        const inside=at(.45),outside=at(8);
        let top=pavedHeight(inside[0],inside[2]);
        for(let off=-3;off<=8;off++) {
          const p=at(off);top=Math.max(top,pavedHeight(p[0],p[2]));
        }
        // One narrow grounded sill per cross-section. Keep the top dry even
        // where the hydro-flattened bank falls below the nominal bay surface.
        top=Math.max(top,N.Terrain.waterLevel+.55);
        inside[1]=outside[1]=top+.07;
        if(prev) {
          batch.quad(prev.inside,prev.outside,outside,inside,0xa39987);
          surface.push(...prev.inside,...prev.outside,...outside,...prev.inside,...outside,...inside);
          const face=K.edge(prev.outside,outside),low=N.Terrain.waterLevel-.45;
          batch.quad([prev.outside[0],low,prev.outside[2]],[outside[0],low,outside[2]],
            outside,prev.outside,0x736956);
          ride?.addPrism([prev.inside,prev.outside,outside,inside].map(([x,,z])=>({x,z})),low,
            Math.min(top,prev.outside[1]-.07)-.02);
          if(face)K.panel(batch,face,0,face.length,top-.66,top-.38,.055,0x514b40);
          if(face && j%(N.DATA.lightTerrain?12:6)===1)
            K.beam(batch,face,.05,.45,low,top-.22,-.12,.13,0x494337);
        }
        prev={inside,outside};
      }
    });
    ride?.addTriangles(new Float32Array(surface),null,'pavement',{layered:true,shore:true});
    batch.finish(parent,resources.mat,'Working berth timber quay');
  }
}

// Only stand furniture in a verified, unoccupied shore strip. Ground-level
// building outlines, original street furniture and trunk reservations all
// participate. The working bounds list is discarded after construction.
function promenade(parent, obstacles) {
  const resources=pierResources(), collision=N.WorldCollision, ride=N.RideGeometry;
  const full=!N.DATA.lightTerrain;
  const approaches = [];
  for (const pier of N.WATERFRONT_PIERS) {
    const landing = landings.get(Math.round(pier.cx));
    if (!landing) continue;
    const [i,fraction,run] = landing;
    const frame = K.edge(pier.ring[i],pier.ring[(i+1)%pier.ring.length]);
    const along = frame.length*fraction;
    const half = pier.name === 'Pier 7' ? frame.length/2 : Math.min(2.1,frame.length*.22);
    approaches.push({origin:frame.at(along,0),frame,half,run});
  }
  const nearLanding = ([x,,z]) => approaches.some(({origin,frame,half,run}) => {
    const dx=x-origin[0], dz=z-origin[2];
    const out=-frame.dz*dx+frame.dx*dz;
    return Math.abs(frame.dx*dx+frame.dz*dz)<half+3 && out>-3 && out<run+4;
  });
  streetWalk(parent,resources,obstacles,nearLanding);
  plazaArrival(parent,resources);
  workingQuays(parent,resources);
  for (const [pathIndex,path] of seawalls.entries()) {
    const batch=K.batch(), glass=K.batch(), surface=[];
    const paving=K.deckPaving(), tops=paving ? K.batch() : batch; // walking top in concrete flags (Full)
    const xs=path.map(p=>p[0]), zs=path.map(p=>p[1]);
    const local=obstacles.filter(o=>o.minX<Math.max(...xs)+14 && o.maxX>Math.min(...xs)-14 &&
      o.minZ<Math.max(...zs)+14 && o.maxZ>Math.min(...zs)-14);
    const clear=(p,r) => !local.some(o => (o.minY??-Infinity)<p[1]+2 && (o.maxY??Infinity)>p[1]-.1 &&
      o.minX<=p[0]+r && o.maxX>=p[0]-r && o.minZ<=p[2]+r && o.maxZ>=p[2]-r &&
      collision.contact(collision.circleShape({x:p[0],z:p[2]},r),o));
    let step=0;
    const points=path.map(([x,z])=>({x,z})), frames=points.slice(1).map((p,i)=>K.edge(points[i],p));
    // Unit-normal bisector with mitre correction; both spans use identical
    // boundary points and heights at a corner, including the inner pavement.
    const offsets=points.map((p,i)=>{
      const a=frames[Math.max(0,i-1)],b=frames[Math.min(i,frames.length-1)];
      const scale=1/(1+a.dx*b.dx+a.dz*b.dz);
      return {x:-(a.dz+b.dz)*scale,z:(a.dx+b.dx)*scale};
    });
    let prev=null,station=-1;
    frames.forEach((f,i)=>{
      const segments=Math.ceil(f.length/2);
      for (let j=0;j<=segments;j++) {
        if (i>0 && j===0) continue;
        station++;
        if(workingBerths[pathIndex].some(([a,b])=>station>=a && station<=b)){
          prev=null;
          continue;
        }
        const t=j/segments;
        const at=(out)=>{
          const [x,,z]=f.at(t*f.length,0);
          return [x+out*((1-t)*offsets[i].x+t*offsets[i+1].x),0,z+out*((1-t)*offsets[i].z+t*offsets[i+1].z)];
        };
        const inner=at(-9), edge=at(.15), coping=at(-.48);
        inner[1]=pavedHeight(inner[0],inner[2]);
        let crown=inner[1];
        for(let out=-8;out<=0;out++) {
          const p=at(out);
          crown=Math.max(crown,pavedHeight(p[0],p[2]));
        }
        edge[1]=coping[1]=crown+.06;
        inner[1]=Math.max(inner[1],crown-.02);
        if (inner[1]<1.35 || nearLanding(edge) || nearLanding(inner) || !clear(inner,.55)) {
          prev=null;
          continue;
        }
        if (prev) {
          tops.quad(prev.inner,prev.coping,coping,inner,0xb8afa1);
          tops.quad(prev.coping,prev.edge,edge,coping,step%3===0?0xc7c3b8:0xbeb9ae);
          batch.quad([prev.edge[0],N.Terrain.waterLevel-.3,prev.edge[2]],
            [edge[0],N.Terrain.waterLevel-.3,edge[2]],edge,prev.edge,0x807e74);
          // Along is X and outward is Z in the edge frame: +Z cross +X is up.
          surface.push(...prev.inner,...prev.coping,...coping,...prev.inner,...coping,...inner,
            ...prev.coping,...prev.edge,...edge,...prev.coping,...edge,...coping);
          const face=[prev.coping,prev.edge,edge,coping].map(p=>({x:p[0],z:p[2]}));
          ride?.addPrism(face,N.Terrain.waterLevel-.3,Math.min(edge[1],prev.edge[1])-.02);
          const rf=K.edge({x:prev.edge[0],z:prev.edge[2]},{x:edge[0],z:edge[2]});
          const level=(prev.edge[1]+edge[1])/2;
          if (Math.abs(prev.edge[1]-edge[1])<.25) {
            for (const h of [.51,1.03]) K.beam(batch,rf,0,rf.length,level+h,level+h+.075,-.16,-.08,steel,ride);
            K.beam(batch,rf,0,.09,prev.edge[1]-.03,level+1.1,-.18,-.06,steel,ride);
          }
          const furniture=at(-1.6);
          furniture[1]=level;
          if (full && step%13===4 && clear(furniture,2.3)) {
            K.lamp(batch,glass,rf,.5,level,-1.1,ride);
          } else if (full && step%13===7 && clear(furniture,2.3)) {
            K.bench(batch,rf,rf.length/2,level,-1.05,ride);
          }
        }
        prev={inner,coping,edge}; step++;
      }
    });
    ride?.addTriangles(new Float32Array(surface),null,'pavement',{layered:true,shore:true});
    batch.finish(parent,resources.mat,'Herb Caen Way seawall');
    if (paving) tops.finish(parent,paving,'Herb Caen Way seawall walk');
    glass.finish(parent,resources.light,'Embarcadero lantern glazing');
  }
}

N.SFEmbarcadero = { buildings, deckBuildings, deckHeight, shed, material, landings, pierResources, dressPier, boardMaterial, promenade, plazaPalms, plazaFrame };
})();
