// SF Spin-off: EUC Thrills — © 2026 VibezZzCoder — MIT. Full world only.
// San Francisco's estimated neighbourhood architecture. The mapped OBBs remain authoritative for contact.
import {useHouseSidewalks} from './sf-house-street-config.js';
import {decodeHouseFronts} from './sf-house-data.js';
const LOT = 7.62;
export function lotCount(width, kind, measuredSpan=0) {
  return Math.max(1, Math.round(width / (measuredSpan || (kind === 5 ? 18 : kind === 3 || kind === 6 ? 11.5 : LOT))));
}
// Sample the two triangles used by the regional near terrain, not a bilinear patch.
export function entranceTerrain(grid,x,z){
  const u=Math.max(0,Math.min(grid.w-1.001,(x-grid.x0)/grid.step));
  const v=Math.max(0,Math.min(grid.h-1.001,(z-grid.z0)/grid.step));
  const i=Math.floor(u),j=Math.floor(v),a=u-i,b=v-j,k=j*grid.w+i,h=grid.heights;
  return a+b<=1?h[k]*(1-a-b)+h[k+1]*a+h[k+grid.w]*b:
    h[k+1]*(1-b)+h[k+grid.w]*(1-a)+h[k+grid.w+1]*(a+b-1);
}
// Street-facing corners of the bottom riser and the short drive apron, in metres.
export function entranceEnds(unit,mirror,px,pz,nx,nz,ground,back=false){
  const sign=mirror?-1:1;
  function end(centre,side,half,depth){
    const along=sign*centre*unit+side*half;
    return ground(px+nz*along+nx*depth,pz-nx*along+nz*depth);
  }
  const garageHalf=Math.min(1.5,unit*.24);
  return [end(.3,-1,.75,back?0:.72),end(.3,1,.75,back?0:.72),
    end(-.2,-1,garageHalf,back?0:.24),end(-.2,1,garageHalf,back?0:.24)];
}
const palettes = [
  [0xa0b8ac,0xe7d8b7,0xbba1ac,0x87a6ba,0xc19279,0xa2a6bb,0xe1c78e,0xc4cabb],
  [0xdad6bf,0xc5d0be,0xd2bf9e,0xd0c3ae,0xaabfc9,0xe1d5c2,0xc0c8ae,0xd4b3a5],
  [0xe2d4b5,0xdbbfa4,0xe6d9c0,0xe1ccb9,0xdac6a1,0xebd8b9,0xe1c5b7,0xd4c7ad],
  [0xcab39b,0xc4bbb0,0xb4b9ae,0xdcd3bd,0xb39c86,0xd9c8af,0xaebcc1,0xc2bcbb],
  [0xa9b9aa,0xc9ad98,0x8eafbc,0xe0c994,0xbf9b8c,0xc6b8ab,0xaab9c1,0xbcb399],
  [0xb6b9b5,0xaaa5a0,0xbaaa95,0x9aa8ad,0xb3ada1,0x90a2a2,0xbca795,0xc1bcb4],
  [0xc1b7a6,0xb99d91,0xcac4b5,0xaeab9d,0xbfac9b,0xa39280,0xc2bfb6,0xb4a79f]
];
export async function loadHouseCity(fetchBin, loadRegion, exclude=[]) {
  const [region,packed,atlas,quads] = await Promise.all([loadRegion(fetchBin,exclude),fetchBin('data/region/house-fronts.bin'),fetchBin('data/region/house-atlas.bin'),fetchBin('data/region/house-quads.bin')]);
  const fronts=decodeHouseFronts(packed);
  const stride=fronts.header.stride;
  if(fronts.header.count!==region.manifest.buildings.stats.boxes || stride!==24 || fronts.buf.byteLength-fronts.offset<=fronts.header.count*stride || atlas.header.width!==1024 || atlas.buf.byteLength-atlas.offset!==1024*1024*4) throw Error('Invalid regional house kit');
  if(quads.header.stride!==12||quads.buf.byteLength-quads.offset!==quads.header.count*12)throw Error('Invalid regional outlines');
  const outlines=new Map(),records=new DataView(quads.buf,quads.offset);
  for(let i=0;i<quads.header.count;i++){
    const offset=i*12,id=records.getUint32(offset,true);
    if(id>=fronts.header.count||outlines.has(id))throw Error('Invalid regional outline ordinal');
    outlines.set(id,new Int8Array(quads.buf,quads.offset+offset+4,8));
  }
  const entries=new Uint8Array(fronts.buf,fronts.offset+fronts.header.count*stride);
  region.houses={paintedStoops:fronts.header.paintedStoops,profile:useHouseSidewalks?fronts.profile:null,drops:fronts.drops,grid:region.city,entries,stride,fronts:new DataView(fronts.buf,fronts.offset),outlines,pixels:new Uint8Array(atlas.buf,atlas.offset),build:buildHouses,wallBottom,registerOutline};
  return region;
}

function quadCorners(b,face,outline){
  const w=face%2?b.d:b.w,d=face%2?b.w:b.d,rot=b.rot+face*Math.PI/2,c=Math.cos(rot),s=Math.sin(rot);
  return [0,1,2,3].map(i=>{
    const u=(i%2-.5)*w,v=((i>>1)-.5)*d;
    const du=outline[i*2]/254*w-u,dv=outline[i*2+1]/254*d-v;
    const dx=Math.round((du*c+dv*s)*100),dz=Math.round((-du*s+dv*c)*100);
    return {x:b.x+c*u+s*v+dx*.01,z:b.z-s*u+c*v+dz*.01,dx,dz};
  });
}
function wallBottom(b){
  const off=b.sourceOrdinal*this.stride;
  let low=b.y;
  for(let i=0;i<4;i++)low=Math.min(low,b.y+1+this.fronts.getInt16(off+4+2*i,true)*.1);
  return low-.3-(this.drops?.get(b.sourceOrdinal)??0)*.02;
}
function registerOutline(ride,b,bottom=this.wallBottom(b)){
  const id=b.sourceOrdinal;
  const outline=this.outlines.get(id);
  if(!outline)return false;
  const corners=quadCorners(b,this.fronts.getUint8(id*this.stride+2),outline);
  ride?.addRegionalPrism([corners[0],corners[1],corners[3],corners[2]],bottom,b.y+b.h,{support:false});
  return true;
}

// Trace only the inset doorway, in metres behind the contact plane. Parallel treads
// alternate with vertical risers; at grazing angles the portal jamb hides the interior.
function recessedEntry(T, colour, local, height, unit, kind, distance, front, paint){
  const {Fn,If,vec3,float,select,clamp,abs,min,max,mix,fract,step,smoothstep}=T;
  return Fn(()=>{
    const out=colour.toVar(),width=unit.mul(.23),x=local.sub(.68).mul(unit);
    If(front.and(kind.lessThan(4)).and(distance.lessThan(75)).and(x.greaterThan(0)).and(x.lessThan(width))
      .and(height.greaterThanEqual(0)).and(height.lessThan(2.32)),()=>{
      const view=T.positionWorld.sub(T.cameraPosition),n=T.normalWorldGeometry;
      const depth=max(.02,view.dot(n).negate());
      const dx=view.x.mul(n.z).sub(view.z.mul(n.x)).div(depth),dy=view.y.div(depth);
      const wood=kind.equal(0).or(kind.equal(3)),run=select(wood,.25,.22),rise=select(wood,.16,.085);
      const back=run.mul(3),backX=x.add(dx.mul(back)),backY=height.add(dy.mul(back));
      const door=mix(vec3(.026,.019,.015),paint.mul(.24),step(.22,backX.div(width)));
      // The 1.9 cm bars fall below a pixel near 32 m: their pattern fades to its mean coverage (no derivative in a branch)
      const gate=mix(step(.83,fract(backX.mul(9))),float(.17),smoothstep(20,35,distance)).mul(smoothstep(.40,.50,backY)).mul(float(1).sub(smoothstep(1.92,2,backY)));
      out.assign(mix(door,vec3(.012,.018,.019),select(wood,0,gate)));
      const tauSide=select(dx.greaterThan(0),width.sub(x),x).div(max(abs(dx),.001));
      const tauHead=float(2.32).sub(height).div(max(dy,.001));
      const limit=min(back,min(tauSide,tauHead));
      If(limit.lessThan(back),()=>{out.assign(paint.mul(mix(.14,.38,float(1).sub(limit.div(back)))));});
      for(let i=2;i>=0;i--){
        const z=run.mul(i),top=rise.mul(i+1),riserY=height.add(dy.mul(z));
        const treadDepth=height.sub(top).div(max(dy.negate(),.001));
        If(dy.lessThan(0).and(treadDepth.greaterThanEqual(z)).and(treadDepth.lessThan(z.add(run))).and(treadDepth.lessThan(limit)),
          ()=>{out.assign(vec3(.37,.32,.26).mul(mix(.54,1,clamp(float(1).sub(treadDepth.div(back)),0,1))));});
        If(z.lessThan(limit).and(riserY.greaterThanEqual(rise.mul(i))).and(riserY.lessThan(top)),
          ()=>{out.assign(mix(vec3(.105,.084,.067),vec3(.32,.30,.25),step(top.sub(.022),riserY)));});
      }
    });
    return mix(out,colour,smoothstep(52,75,distance));
  })();
}

function facade(city, atlas, relief, entries, profiles) {
  const {THREE,TSL}=city;
  const {attribute,varying,positionGeometry:p,normalGeometry:n,vec2,vec3,float,mix,select,fract,floor,abs,min,max,clamp,step,smoothstep,fwidth,dFdx,dFdy,texture,cameraPosition,positionWorld}=TSL;
  const mat=new THREE.MeshStandardNodeMaterial({roughness:.84}); mat.name=relief?'Regional bay windows and cornices':'Regional street walls';
  const flat=(key,name)=>varying(attribute(key,'vec4'),name).setInterpolation('flat');
  const info=flat('bInfo','vRegionInfo'), tint=flat('bTint','vRegionTint'), ground=flat('bGround','vRegionGround');
  const kind=tint.w.mod(8),corner=floor(tint.w.div(8)).mod(4);
  const faceX=abs(n.x).greaterThan(.5),roof=relief?float(0):step(.5,n.y);
  const u=relief?p.x.add(.5):select(faceX,p.z.negate().mul(n.x),p.x.mul(select(n.z.lessThan(0),-1,1))).add(.5);
  const width=relief?info.x:select(faceX,info.z,info.x);
  const sideLots=max(1,floor(width.div(select(kind.equal(5),18,select(kind.equal(3).or(kind.equal(6)),11.5,LOT))).add(.5)));
  const lots=relief?float(1):select(faceX,sideLots,max(1,floor(info.w.div(1024))));
  const across=clamp(u,0,.999999).mul(relief?1:lots), lot=floor(across),axisLocal=fract(across);
  // Integer portion of the red channel addresses this record's packed primary/secondary unit range.
  const index=floor(tint.r).add(lot).add(select(faceX,floor(info.w.div(1024)),0));
  const entry=relief?null:texture(entries,vec2(index.mod(1024).add(.5).div(1024),floor(index.div(1024)).add(.5).div(entries.image.height))).level(0).mul(255).round();
  const mirror=relief?float(0):step(128,entry.a), local=mix(axisLocal,float(1).sub(axisLocal),mirror);
  const seed=info.w.mod(1024).add(lot).mod(1024), dice=fract(seed.mul(.61803399)),variant=floor(fract(seed.mul(.38197)).mul(4));
  // One level threshold per lot: a long wall on a hill has stepped doors and horizontal sills.
  const centre=lot.add(.5).div(lots);
  const gx=select(faceX,p.x.add(.5),select(n.z.lessThan(0),float(1).sub(centre),centre));
  const gz=select(faceX,select(n.x.greaterThan(0),float(1).sub(centre),centre),p.z.add(.5));
  const wallGrade=mix(mix(ground.x,ground.y,gx),mix(ground.z,ground.w,gx),gz);
  const streetFace=n.z.greaterThan(.5).or(n.x.greaterThan(.5).and(corner.equal(1))).or(n.x.lessThan(-.5).and(corner.equal(3)));
  const open=relief?float(1):streetFace.and(entry.g.greaterThanEqual(128));
  const part=relief?attribute('housePart','vec3'):null;
  let baseHeight=relief?select(part.z.equal(2),ground.z,ground.x):select(open,select(local.lessThan(.64),entry.b.add(entry.a.mod(32).mul(256)),entry.r.add(entry.g.mod(32).mul(256))).sub(1024).mul(.02),wallGrade);
  let fittedOpening;
  if(!relief && profiles){
    // Five stations across each opening, in the same left-to-right order as its physical facade.
    const garageBand=local.lessThan(.64),unit=width.div(lots);
    const centre=select(garageBand,.30,.80);
    const half=select(garageBand,min(1.5,unit.mul(.24)),.75);
    const station=clamp(axisLocal.sub(mix(centre,float(1).sub(centre),mirror)).mul(unit).div(half).add(1).mul(2),0,4);
    const correction=k=>{
      const slot=k.add(select(garageBand,5,0));
      const texel=index.mul(8).add(floor(slot.div(2)));
      const packed=texture(profiles,vec2(texel.mod(1024).add(.5).div(1024),floor(texel.div(1024)).add(.5).div(profiles.image.height))).level(0).mul(255).round();
      const pair=select(slot.mod(2).lessThan(1),packed.rg,packed.ba),word=pair.x.add(pair.y.mul(256));
      return vec2(select(word.equal(0),0,word.sub(32768).div(80)),step(1,word));
    };
    const k=floor(station),delta=mix(correction(k),correction(min(4,k.add(1))),fract(station));
    const inOpening=abs(axisLocal.sub(mix(centre,float(1).sub(centre),mirror))).mul(unit).lessThanEqual(half);
    const carriageDoor=kind.equal(1).or(kind.equal(2)).or(kind.equal(5)).or(
      kind.equal(0).or(kind.equal(3)).and(variant.mod(2).equal(1)));
    fittedOpening=open.and(inOpening).and(delta.y.greaterThan(.999)).and(garageBand.not().or(carriageDoor));
    // Fade the local grade adjustment before it reaches an upper-floor window.
    const groundFloor=float(1).sub(smoothstep(2.4,3.2,p.y.mul(info.y).sub(baseHeight.add(delta.x))));
    baseHeight=baseHeight.add(select(fittedOpening,delta.x.mul(groundFloor),0));
  }
  const free=max(info.y.sub(baseHeight),1.5),floors=max(1,floor(free.div(3.15).add(.5)));
  const firstStorey=max(2.4,free.div(max(2,floors)));
  const y=relief?select(part.z.greaterThan(.5),baseHeight.add(firstStorey.mul(p.y)),
    p.y.mul(info.y).add(clamp(float(.975).sub(p.y).div(.515),0,1).mul(baseHeight.add(firstStorey).sub(info.y.mul(.46))))):p.y.mul(info.y);
  const floorCoord=max(0,y.sub(baseHeight)).div(free).mul(floors).min(floors.sub(.0001));
  const upper=step(1,floorCoord),cellId=vec2(lot,floor(floorCoord));
  const side=relief?float(0):select(open,0,1);
  const row=select(side.greaterThan(.5),6,select(kind.equal(6),select(upper.greaterThan(.5),6,7),kind));
  // Map real-width entrance bands onto their atlas bands; keep the upper windows unchanged.
  const unitWidth=width.div(lots),garageHalf=min(.24,float(1.5).div(unitWidth));
  const garageEnd=select(kind.equal(0).or(kind.equal(3)),64/128,79/128);
  const garageUV=clamp(mix(float(6/128),garageEnd,local.sub(.3).div(garageHalf).add(1).mul(.5)),.005,.635);
  const doorUV=clamp(local.sub(.8).mul(unitWidth).div(1.5).mul(.26).add(.80),.645,.995);
  const openingUV=select(local.lessThan(.64),garageUV,doorUV);
  const baseUV=select(kind.lessThan(4).and(open),openingUV,local);
  const cellUV=vec2(mix(baseUV,axisLocal,upper),float(1).sub(fract(floorCoord)));
  const label=relief?variant:floor(entry.g.div(32)).mod(4).add(floor(entry.a.div(32)).mod(2).mul(4));
  const shopGround=kind.equal(4).and(side.lessThan(.5)).and(upper.lessThan(.5));
  const extraLabel=shopGround.and(label.greaterThanEqual(4));
  const column=select(shopGround,label.mod(4),variant.add(upper.mul(4)));
  const coord=vec2(select(extraLabel,label.mod(4).add(4),select(row.equal(7),0,column)),select(extraLabel,7,row)).add(cellUV.mul(126/128).add(1/128)).div(8);
  // Differentiate the unwrapped coordinates: a floor or lot boundary is not a 128-texel screen gradient.
  const continuous=vec2(across,floorCoord.negate()).mul(126/1024);
  let mask=texture(atlas,coord).grad(dFdx(continuous),dFdy(continuous)).toVar();
  if(!relief){
    // Beyond a fitted opening the atlas coordinate clamps. Do not stretch its jamb, rail
    // or tread texel across the residual wall of a wide lot (or let a glass texel emit).
    const doorBand=abs(local.sub(.8)).mul(unitWidth).lessThanEqual(.89);
    const garageBand=abs(local.sub(.3)).lessThanEqual(garageHalf.mul(1.06));
    const infill=kind.lessThan(4).and(open).and(upper.lessThan(.5)).and(doorBand.or(garageBand).not());
    mask=select(infill,TSL.vec4(.81,0,0,0),mask);
    const signBand=shopGround.and(floor(entry.a.div(64)).mod(2).equal(0)).and(cellUV.y.greaterThan(.06)).and(cellUV.y.lessThan(.27));
    mask=select(signBand,TSL.vec4(.65,.12,0,0),mask);
  }
  // A single measured mass can span several painted lots. Use the same paint choice on
  // each projection and its underlying wall; keep the original family colour in the mix.
  const swatch=seed.add(floor(seed.div(24))).mod(6);
  const accent=select(swatch.equal(0),vec3(.73,.72,.66),select(swatch.equal(1),vec3(.165,.20,.054),
    select(swatch.equal(2),vec3(.043,.095,.13),select(swatch.equal(3),vec3(.57,.39,.18),
    select(swatch.equal(4),vec3(.28,.092,.059),vec3(.055,.19,.17))))));
  const body=mix(accent,vec3(fract(tint.r),tint.g,tint.b),select(kind.equal(4),.38,.15)).mul(dice.mul(.18).add(.84));
  const trim=mix(vec3(.83,.77,.62),vec3(.47,.51,.45),step(.84,dice));
  const distance=cameraPosition.distance(positionWorld);
  const room=city.apartmentInteriorBehind(mask.b.mul(float(1).sub(roof)).mul(float(1).sub(step(75,distance))),local.mul(LOT),floorCoord.mul(3.1),cellUV,vec2(seed,cellId.y),float(LOT),float(3.1),seed,float(.6),float(.36),vec2(fwidth(across),fwidth(floorCoord)));
  const glass=mix(vec3(.012,.023,.034),room.rgb,float(1).sub(smoothstep(30,75,distance)).mul(.115));
  let colour=body.mul(mask.r).add(trim.mul(mask.g)).add(glass.mul(mask.b)).add(mix(vec3(.57,.54,.50),vec3(.40,.123,.065),step(.5,upper).mul(step(.5,kind)).mul(float(1).sub(step(2.5,kind)))).mul(mask.a));
  colour=mix(vec3(.20,.185,.17),colour,smoothstep(-.12,.06,y.sub(baseHeight)));
  // Draw a threshold return all the way down to the fitted datum. The artwork has
  // a few pixels of masonry below its panels; stretching that margin leaves the
  // apparent bottom noticeably high even when the encoded plane is correct.
  if(fittedOpening){
    const above=y.sub(baseHeight),seal=above.greaterThanEqual(0).and(above.lessThan(.055));
    colour=mix(colour,vec3(.10,.095,.088),select(fittedOpening.and(seal),.9,0));
  }
  const cap=smoothstep(-.03,.03,y.sub(info.y.sub(.22)));
  colour=mix(colour,trim,cap.mul(.86));
  const aboveGrade=y.sub(baseHeight),front=side.lessThan(.5).and(roof.lessThan(.5));
  const baySpan=smoothstep(.035,.08,local).mul(float(1).sub(smoothstep(.61,.67,local)));
  const underBay=baySpan.mul(smoothstep(.69,1,floorCoord)).mul(float(1).sub(step(1,floorCoord)));
  const underCornice=float(1).sub(smoothstep(.18,.60,info.y.sub(y)));
  const foot=float(1).sub(smoothstep(.03,.23,aboveGrade));
  const underAwning=select(kind.equal(4),smoothstep(.53,.92,floorCoord).mul(float(1).sub(step(1,floorCoord))),0);
  const bayReturn=step(.617,local).mul(float(1).sub(smoothstep(.618,.69,local))).mul(step(1,floorCoord));
  const occlusion=max(max(underBay.mul(.43),underCornice.mul(.38)),max(max(foot.mul(.52),underAwning.mul(.53)),bayReturn.mul(.40)));
  colour=colour.mul(float(1).sub(occlusion.mul(select(front,1,.45))));
  if(!relief)colour=recessedEntry(TSL,colour,openingUV,aboveGrade,float(1.5/.26),kind,distance,front,body);
  // Roof membrane is divided at the same party walls as the front. Raised curb and a skylight
  // remain visible on the simplified roof even when there's no relief geometry.
  const rx=p.x.add(.5).mul(lots), rz=p.z.add(.5), edge=min(fract(rx),float(1).sub(fract(rx))).mul(info.x.div(lots));
  const rim=min(edge,min(rz,float(1).sub(rz)).mul(info.z));
  const roofSeed=fract(info.w.mod(1024).add(floor(rx)).mul(.618));
  const tar=mix(vec3(.15,.155,.15),vec3(.37,.36,.33),roofSeed);
  const sky=max(abs(fract(rx).sub(.47)).mul(info.x.div(lots)).div(.78),abs(rz.sub(.64)).mul(info.z).div(1.05));
  let roofCol=mix(trim.mul(.66),tar,smoothstep(.13,.25,rim));
  roofCol=mix(roofCol,vec3(.20,.30,.32),float(1).sub(smoothstep(.74,1,sky)));
  mat.colorNode=mix(colour,roofCol,roof);
  mat.roughnessNode=mix(float(.86),float(.31),mask.b.mul(float(1).sub(roof)));
  const lit=mix(step(.62,fract(seed.add(floor(floorCoord).mul(11)).add(floor(local.mul(3)).mul(1.72)).mul(.7548777))),
    float(.38),smoothstep(.35,1,max(fwidth(across).mul(3),fwidth(floorCoord))));
  mat.emissiveNode=vec3(1,.69,.41).mul(mask.b).mul(lit).mul(smoothstep(.48,1.55,city.cityUniforms.uInteriorGlow)).mul(.80).mul(float(1).sub(roof));
  if(relief){
    const site=attribute('bSite','vec4'),centre=site.xyz;
    const strength=float(1).sub(smoothstep(85,125,cameraPosition.distance(centre)));
    const rise=part.x,finish=varying(part.y,'vHouseFinish').setInterpolation('flat');
    // Upper bays vary from about 70 to 98 cm deep. Entrance and garage doors stay on the contact wall.
    // Three applies the instance matrix before positionNode. Keep the transformed position
    // and only add the metre-scale change along this frontage's rotated street normal.
    const axis=vec2(TSL.sin(site.w),TSL.cos(site.w));
    const shopStyle=floor(tint.w.div(4096));
    const canopyDepth=select(shopStyle.equal(0),1.10,select(shopStyle.equal(1),.75,select(shopStyle.equal(2),.22,.55)));
    const projection=select(part.z.equal(0).and(p.y.lessThan(.98)),select(kind.equal(3).and(dice.lessThan(.60)),.15,dice.mul(.55).add(.76)),
      select(part.y.equal(5),canopyDepth.mul(dice.mul(.45).add(.80)),1));
    const shift=p.z.mul(projection.mul(strength).sub(1)).add(mix(-.045,.013,strength));
    const peak=floor(tint.w.div(32)).mod(128).mul(.1);
    const roofScale=select(peak.greaterThan(0),clamp(peak.div(1.68),.55,1.5),1);
    // A multi-lot box has one surveyed median roof. Let its uphill parapets
    // stair-step without lifting the soffits off the roof or lowering that median.
    const roofRise=rise.mul(roofScale.mul(dice.mul(1.15).add(.58)).add(ground.y));
    // Move each complete entry or garage surround as a rigid piece on mirrored lots.
    // This preserves winding (a negative instance scale would invert culling).
    const outer=attribute('bEnds','vec4'),inner=attribute('bBackEnds','vec4');
    const doorPart=part.z.equal(1).and(part.y.notEqual(5));
    const apron=part.z.equal(2),right=step(0,p.x.sub(select(apron,-.20,.26)));
    const halfGarage=min(1.5,info.x.mul(.24));
    const centreSign=float(1).sub(ground.w.mod(2).mul(2));
    const doorX=centreSign.mul(.3).mul(info.x).add(p.x.sub(.26).mul(1.5/.26));
    const garageX=centreSign.mul(-.2).mul(info.x).add(mix(halfGarage.negate(),halfGarage,right));
    const along=select(apron,garageX,select(doorPart,doorX,p.x.mul(info.x))).sub(p.x.mul(info.x));
    const edges=mix(inner,outer,clamp(p.z.div(select(apron,.24,.72)),0,1));
    const top=max(max(outer.x,outer.y),max(inner.x,inner.y)).add(.14);
    // Two descending treads; side skirts and the front riser extend into the street at both ends.
    const tread=part.z.equal(3),treadX=doorX.sub(p.x.mul(info.x));
    // The lower riser's five vertices follow its five sampled walk elevations.
    const fittedFoot=ground.w.mod(4).greaterThanEqual(2),fittedSill=ground.w.mod(8).greaterThanEqual(4);
    const fittedGarage=ground.w.greaterThanEqual(8);
    const legacyTread=select(p.y.lessThan(0),mix(edges.x,edges.y,clamp(p.x.sub(.13).div(.26),0,1)).sub(.08),top.sub(p.y));
    const toe=attribute('bToe','vec4'),station=clamp(p.x.sub(.13).mul(4/.26),0,4).round();
    const toeY=select(station.lessThan(2),select(station.lessThan(1),toe.x,toe.y),
      select(station.lessThan(4),select(station.lessThan(3),toe.z,toe.w),outer.y));
    const fittedTread=select(p.y.lessThan(0),toeY,inner.x.max(inner.y).max(toeY).add(.14).sub(p.y));
    const treadY=select(fittedFoot,fittedTread,legacyTread);
    const apronY=mix(edges.z,edges.w,right).add(.024);
    const sill=mix(inner.x,inner.y,clamp(p.x.sub(.13).div(.26),0,1));
    const doorY=select(doorPart,y.add(select(fittedSill,sill.sub(firstStorey.mul(.025)),top).sub(ground.x)),y);
    const lift=select(apron,apronY,select(tread,treadY,doorY)).sub(p.y.mul(info.y));
    const lateral=select(tread,treadX,along);
    // With a fitted garage the street layer is the driveway. Collapse the old apron
    // to its back edge rather than placing a coplanar rectangle over that pavement.
    const fittedContact=tread.and(fittedFoot).or(doorPart.and(fittedSill));
    const depthShift=select(apron.and(fittedGarage),p.z.negate(),select(fittedContact,0,shift));
    const fadeDown=select(fittedContact,0,float(1).sub(strength).mul(.06));
    mat.positionNode=TSL.positionLocal.add(vec3(depthShift.mul(axis.x).add(lateral.mul(axis.y)),roofRise.mul(strength).add(lift).sub(fadeDown),depthShift.mul(axis.y).sub(lateral.mul(axis.x))));
    const slate=mix(tar.mul(.70),vec3(.32,.115,.061),select(kind.equal(2),1,0));
    const awning=mix(select(shopStyle.equal(0),vec3(.36,.105,.043),select(shopStyle.equal(1),vec3(.035,.14,.22),
      select(shopStyle.equal(2),vec3(.46,.42,.30),vec3(.037,.16,.115)))),body,select(swatch.lessThan(3),.12,.40));
    const capColour=select(finish.equal(1),trim,select(finish.equal(2),slate,select(finish.equal(3),body,
      select(finish.equal(5),awning,select(finish.equal(6),body.mul(.16),vec3(.22,.32,.34))))));
    mat.colorNode=select(finish.greaterThan(0),capColour,mat.colorNode);
    mat.emissiveNode=mat.emissiveNode.mul(float(1).sub(step(.5,finish)));
  }else{
    const back=attribute('bQuadBack','vec4'),front=attribute('bQuadFront','vec4');
    const pair=select(p.z.lessThan(0),back,front);
    const delta=select(p.x.lessThan(0),pair.xy,pair.zw);
    const strength=float(1).sub(smoothstep(200,360,cameraPosition.distance(TSL.positionLocal)));
    mat.positionNode=TSL.positionLocal.add(vec3(delta.x,0,delta.y).mul(.01).mul(strength));
  }
  return mat;
}

// One reusable street-width unit. Relief above the base, with inward-sloping window cheeks and
// a narrow projecting cornice. Peak lots carry a pitched cap proud of the flat party wall.
function frontGeometry(THREE, peak, shop){
  const pos=[],norm=[],parts=[],idx=[];
  function quad(a,b,c,d,normal,vertical=[0,0,0,0],surface=0,ground=0){
    const i=pos.length/3;
    for(const [j,p] of [a,b,c,d].entries()){pos.push(...p);norm.push(...normal);parts.push(vertical[j],surface,ground);}
    idx.push(i,i+1,i+2,i,i+2,i+3);
  }
  // Paint the garage/stoop on the main contact wall. Only its threshold cap and
  // doorway lintel project at a rider's height, by at most eight centimetres.
  quad([-.45,0,.24],[.05,0,.24],[.05,0,0],[-.45,0,0],[0,1,0],[0,0,0,0],1,2);
  for(const [back,front,drop] of [[0,.40,0],[.40,.72,.10]]){
    const l=.13,r=.39;
    // Split across the tread: its visible front edge follows five stations even
    // where a return changes slope between the two jambs.
    const pieces=front>.7?4:1;
    for(let i=0;i<pieces;i++){
      const a=l+(r-l)*i/pieces,b=l+(r-l)*(i+1)/pieces;
      quad([a,drop,front],[b,drop,front],[b,drop,back],[a,drop,back],[0,1,0],undefined,1,3);
      quad([a,-1,front],[b,-1,front],[b,drop,front],[a,drop,front],[0,0,1],undefined,6,3);
    }
    quad([l,-1,back],[l,-1,front],[l,drop,front],[l,drop,back],[-1,0,0],undefined,6,3);
    quad([r,-1,front],[r,-1,back],[r,drop,back],[r,drop,front],[1,0,0],undefined,6,3);
  }
  quad([.075,.84,.08],[.423,.84,.08],[.423,.89,0],[.075,.89,0],[0,0,1],[0,0,0,0],1,1);
  // Recess the entry behind a shallow portal: the door remains on the contact
  // plane. Side cheeks and a dark soffit put real returns beside and above it.
  for(const [x,X,side] of [[.085,.135,1],[.397,.436,-1]]){
    quad([x,.025,.165],[X,.025,.165],[X,.86,.165],[x,.86,.165],[0,0,1],[0,0,0,0],3,1);
    const jamb=side===1?X:x;
    quad([jamb,.025,side===1?.165:0],[jamb,.025,side===1?0:.165],
      [jamb,.86,side===1?0:.165],[jamb,.86,side===1?.165:0],[side,0,0],[0,0,0,0],6,1);
  }
  quad([.085,.86,.165],[.436,.86,.165],[.436,.93,.165],[.085,.93,.165],[0,0,1],[0,0,0,0],1,1);
  quad([.085,.86,0],[.436,.86,0],[.436,.86,.165],[.085,.86,.165],[0,-1,0],[0,0,0,0],6,1);
  if(shop){
    quad([-.48,.92,1.08],[.43,.92,1.08],[.43,1.10,.015],[-.48,1.10,.015],[0,.91,.42],[0,0,0,0],5,1);
    quad([-.48,.855,1.08],[.43,.855,1.08],[.43,.92,1.08],[-.48,.92,1.08],[0,0,1],[0,0,0,0],5,1);
  }
  const bay=[[-.454,0],[-.35,.80],[.012,.80],[.117,0]];
  for(let i=1;i<bay.length;i++){
    const [a,z]=bay[i-1],[b,Z]=bay[i];
    const len=Math.hypot(b-a,Z-z),normal=[-(Z-z)/len,0,(b-a)/len];
    quad([a,.46,z],[b,.46,Z],[b,.975,Z],[a,.975,z],normal);
    quad([a,.46,0],[b,.46,0],[b,.46,Z],[a,.46,z],[0,-1,0],[0,0,0,0],6);
    quad([a,.975,z],[b,.975,Z],[b,.975,0],[a,.975,0],[0,1,0]);
  }
  quad([-.5,.969,.09],[.5,.969,.09],[.5,1,.22],[-.5,1,.22],[0,0,1]);
  quad([-.5,1,.22],[.5,1,.22],[.5,1,-.32],[-.5,1,-.32],[0,1,0],[.04,.04,.04,.04],1);
  if(!peak){
    // Stepped parapet, mitred coping and a return behind each party wall. The
    // taller centre and independent lot heights break the silhouette from below.
    const profile=[[-.496,.18],[-.38,.18],[-.38,.82],[.17,.82],[.17,.30],[.493,.30]];
    for(let i=1;i<profile.length;i++){
      const [a,ya]=profile[i-1],[b,yb]=profile[i];
      if(a!==b)quad([a,1,.08],[b,1,.08],[b,1,.08],[a,1,.08],[0,0,1],[.008,.008,yb,ya],3);
      quad([a,1,.115],[b,1,.115],[b,1,-.30],[a,1,-.30],[0,1,0],[ya,yb,yb,ya],1);
    }
    for(const [x,side,h] of [[-.496,-1,.18],[.493,1,.30]]){
      const z1=side<0?.08:-1.05,z2=side<0?-1.05:.08;
      quad([x,1,z1],[x,1,z2],[x,1,z2],[x,1,z1],[side,0,0],[.01,.01,h,h],3);
    }
  }
  if(peak){
    quad([-.48,1,0],[.48,1,0],[0,1,0],[0,1,0],[0,0,1],[.07,.07,1.65,1.65],3);
    for(const [a,b,ya,yb] of [[-.49,0,.08,1.68],[0,.49,1.68,.08]])quad([a,1,.08],[b,1,.08],[b,1,-3.5],[a,1,-3.5],[0,1,0],[ya,yb,yb,ya],2);
  }
  // A roof lantern and its metal upstand behind the street parapet, within a typical single lot.
  // Heights in metres are independent of storey count; all five surfaces flatten towards the roof at distance.
  if(!peak){
    const corners=[[-.10,-2.2],[.09,-2.2],[.09,-3.3],[-.10,-3.3]];
    for(let i=0;i<4;i++){
      const a=corners[i],b=corners[(i+1)%4],A=[a[0],1,a[1]],B=[b[0],1,b[1]];
      quad(A,B,B,A,[[0,0,1],[1,0,0],[0,0,-1],[-1,0,0]][i],[.015,.015,.22,.22],1);
    }
    quad(...corners.map(([x,z])=>[x,1,z]),[0,1,0],[.24,.24,.36,.36],4);
  }
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(norm,3));g.setAttribute('housePart',new THREE.Float32BufferAttribute(parts,3));g.setIndex(idx);return g;
}

function buildHouses(buildings, inputs, group, box) {
  const city=window.NYC,{THREE}=city;
  const atlas=new THREE.DataTexture(inputs.pixels,1024,1024);atlas.generateMipmaps=true;
  atlas.minFilter=THREE.LinearMipmapLinearFilter;atlas.magFilter=THREE.LinearFilter;atlas.anisotropy=4;atlas.needsUpdate=true;
  const dataHeight=Math.ceil(inputs.entries.length/4096), bytes=new Uint8Array(dataHeight*4096);
  bytes.set(inputs.entries);
  const entries=new THREE.DataTexture(bytes,1024,dataHeight);
  entries.needsUpdate=true;
  const profile=inputs.profile;
  const profiles=profile?new THREE.DataTexture(profile,1024,profile.length/4096):null;
  if(profiles)profiles.needsUpdate=true;
  const material=facade(city,atlas,false,entries,profiles), detailMaterial=facade(city,atlas,true,entries,null);
  const colours=palettes.map(row=>row.map(hex=>new THREE.Color(hex)));
  const cells=new Map(),chunks=[],cellSize=960;
  for(let i=0;i<buildings.length;i++){
    const b=buildings[i],key=Math.floor(b.x/cellSize)+','+Math.floor(b.z/cellSize);
    if(!cells.has(key))cells.set(key,[]);cells.get(key).push(i);
  }
  const mat=new THREE.Matrix4(),p=new THREE.Vector3(),q=new THREE.Quaternion(),s=new THREE.Vector3(),up=new THREE.Vector3(0,1,0);
  function attach(g,n,near){
    const names=near?['bInfo','bTint','bGround','bSite','bEnds','bBackEnds','bToe']:['bInfo','bTint','bGround'];
    if(near){
      // One instance stream: the WebGPU minimum is eight vertex buffers including the matrix.
      // Stream usage, not dynamic: update() flags each rewrite (needsUpdate + an update range), while three.js uploads a
      // dynamic-usage attribute in full on every render that uses it, rewritten or not (~0.5 MB a frame for the three
      // pools near Twin Peaks, 2026-12-01).
      const stride=4*names.length,stream=new THREE.InstancedInterleavedBuffer(new Float32Array(n*stride),stride);
      stream.setUsage(THREE.StreamDrawUsage);
      names.forEach((name,i)=>g.setAttribute(name,new THREE.InterleavedBufferAttribute(stream,4,i*4)));
    }else{
      for(const name of names)g.setAttribute(name,new THREE.InstancedBufferAttribute(new Float32Array(n*4),4));
    }
    if(!near)for(const key of ['bQuadBack','bQuadFront'])g.setAttribute(key,new THREE.InstancedBufferAttribute(new Int16Array(n*4),4));
  }
  const data=inputs.fronts;
  for(const [key,ids] of cells){
    const g=new THREE.BufferGeometry();g.setAttribute('position',box.attributes.position);g.setAttribute('normal',box.attributes.normal);g.setIndex(box.index);attach(g,ids.length,false);
    const m=new THREE.InstancedMesh(g,material,ids.length),{bInfo,bTint,bGround}=g.attributes;
    for(let j=0;j<ids.length;j++){
      const b=buildings[ids[j]],id=b.sourceOrdinal,off=id*inputs.stride,kind=data.getUint8(off+1),face=data.getUint8(off+2),corner=data.getUint8(off+3);
      const w=face%2?b.d:b.w,d=face%2?b.w:b.d,rot=b.rot+face*Math.PI/2;
      const base=b.y+1,corners=[0,1,2,3].map(n=>base+data.getInt16(off+4+n*2,true)*.1);
      const bottom=inputs.wallBottom(b),height=b.y+b.h-bottom;
      q.setFromAxisAngle(up,rot);mat.compose(p.set(b.x,bottom,b.z),q,s.set(w,height,d));m.setMatrixAt(j,mat);
      // Entries remain relative to the original foundation. Keep the painted openings at
      // their surveyed world elevations if this one shell needs deeper footings.
      const drop=inputs.drops?.get(id)??0;
      if(drop){
        const begin=data.getUint32(off+20,true),nextRow=off+inputs.stride;
        const rowsBytes=data.byteLength-inputs.entries.byteLength;
        const end=nextRow<rowsBytes?data.getUint32(nextRow+20,true):inputs.entries.length/4;
        for(let i=begin*4;i<end*4;i+=2){const value=bytes[i]+(bytes[i+1]&31)*256+drop;
          bytes[i]=value&255;bytes[i+1]=(bytes[i+1]&224)|(value>>8);}
      }
      const hash=data.getUint16(off+18,true);
      const span=data.getUint16(off+14,true)*.01,peak=Math.min(64,data.getUint16(off+16,true));
      const district=data.getUint8(off),shopStyle=district===19?0:district===3?1:district===22?2:district===28?3:district%4;
      const colour=colours[kind][kind===4?(shopStyle*2+hash%2):(hash>>>8)%8];
      bInfo.setXYZW(j,w,height,d,hash%977+1024*lotCount(w,kind,span));bTint.setXYZW(j,data.getUint32(off+20,true)+colour.r,colour.g,colour.b,kind+8*corner+32*peak+4096*(kind===4?shopStyle:0));
      bGround.setXYZW(j,...corners.map(y=>y-bottom));
      if(inputs.outlines.has(id)){
        const v=quadCorners(b,face,inputs.outlines.get(id));
        g.attributes.bQuadBack.setXYZW(j,v[0].dx,v[0].dz,v[1].dx,v[1].dz);
        g.attributes.bQuadFront.setXYZW(j,v[2].dx,v[2].dz,v[3].dx,v[3].dz);
      }
    }
    m.name='SFRegionBuildings:'+key;m.computeBoundingSphere();m.computeBoundingBox();
    // A whole flat neighbourhood fits very loosely in its sphere, particularly below
    // a hilltop camera. Use its immutable box to reject cells beyond the frustum.
    m.boundingBox.expandByScalar(.25);
    const worldBox=new THREE.Box3(),sphereTest=m.intersectsFrustum;
    m.intersectsFrustum=function(frustum){
      return sphereTest.call(this,frustum) && (!frustum.intersectsBox ||
        frustum.intersectsBox(worldBox.copy(this.boundingBox).applyMatrix4(this.matrixWorld)));
    };
    if(chunks.length)m.userData.sharesPipelineWith=chunks[0];chunks.push(m);group.add(m);
  }
  cells.clear();
  const capacity=1536;
  function pool(peak,shop=false){
    const g=frontGeometry(THREE,peak,shop);attach(g,capacity,true);const m=new THREE.InstancedMesh(g,detailMaterial,capacity);
    m.name=shop?'Regional shop awnings':peak?'Regional front gables':'Regional stacked bays';m.userData.dynamicInstances=true;m.frustumCulled=false;m.instanceMatrix.setUsage(THREE.StreamDrawUsage);m.count=0;group.add(m);return m;
  }
  const pools=[pool(false),pool(true),pool(false,true)];
  let targetX=Infinity,targetY=Infinity,targetZ=Infinity,job=null;
  // Published near instances keep drawing until we have found every nearby front. A new map arrival supersedes
  // any pending search. Sample immutable far buffers; no detached scene nodes or visited-district cache.
  function* select(x,y,z){
    const selected=[[],[],[]];
    for(const chunk of chunks){const c=chunk.boundingSphere;if(Math.hypot(x-c.center.x,z-c.center.z)>c.radius+190)continue;
      const matrices=chunk.instanceMatrix.array,{bInfo,bTint,bGround}=chunk.geometry.attributes;
      for(let i=0;i<chunk.count;i++){
        if(!(i%128))yield;
        const o=i*16,cx=matrices[o+12],bottom=matrices[o+13],cz=matrices[o+14],w=bInfo.getX(i),h=bInfo.getY(i),d=bInfo.getZ(i),kind=bTint.getW(i)%8;
        if(kind>=5 || Math.abs(cx-x)>180+(w+d)/2 || Math.abs(cz-z)>180+(w+d)/2)continue;
        const taper=chunk.geometry.attributes.bQuadFront;
        if(taper.getX(i)||taper.getY(i)||taper.getZ(i)||taper.getW(i))continue;
        const mainCount=Math.floor(bInfo.getW(i)/1024),corner=Math.floor(bTint.getW(i)/8)%4;
        const mainX=matrices[o+8]/d,mainZ=matrices[o+10]/d,start=Math.floor(bTint.getX(i));
        for(const secondary of (corner?[false,true]:[false])){
          const turn=corner===1?1:-1,nx=secondary?turn*mainZ:mainX,nz=secondary?-turn*mainX:mainZ;
          const width=secondary?d:w,depth=secondary?w:d,count=secondary?lotCount(width,kind):mainCount,unit=width/count;
          for(let lot=0;lot<count;lot++){
            const row=4*(start+(secondary?mainCount:0)+lot);
            if(!(bytes[row+1]&128))continue;
            const offset=(lot+.5)*unit-width/2,px=cx+nz*offset+nx*depth/2,pz=cz-nx*offset+nz*depth/2;
            const seed=(bInfo.getW(i)%1024+lot)%1024,grade=(bytes[row]+256*(bytes[row+1]&31)-1024)*.02;
            if(Math.hypot(px-x,bottom+grade-y,pz-z)>140 || h-grade<4 || unit<3.8)continue;
            const peak=Number((kind===0 && seed%3===0 || kind===1 && seed%6===0) && depth>5);
            selected[kind===4?2:peak].push({entry:row/4,px,pz,bottom,unit,h,angle:Math.atan2(nx,nz),seed,grade,garage:(bytes[row+2]+256*(bytes[row+3]&31)-1024)*.02,mirror:bytes[row+3]>>7,chunk,i});
          }
        }
      }
    }
    return selected;
  }
  const ground=(x,z)=>entranceTerrain(inputs.grid,x,z);
  function update(camera){
    if(Math.hypot(camera.x-targetX,camera.y-targetY,camera.z-targetZ)>20){
      targetX=camera.x;targetY=camera.y;targetZ=camera.z;
      job=select(targetX,targetY,targetZ);
    }
    if(!job)return;
    const start=performance.now();let result;
    do {result=job.next();} while(!result.done && performance.now()-start<1.8);
    if(!result.done)return;job=null;
    for(let k=0;k<pools.length;k++){
      const m=pools[k],a=m.geometry.attributes,rows=result.value[k];
      if(rows.length>capacity)rows.sort((a,b)=>(a.px-targetX)**2+(a.pz-targetZ)**2-(b.px-targetX)**2-(b.pz-targetZ)**2);
      m.count=Math.min(rows.length,capacity);
      for(let j=0;j<m.count;j++){
        const {entry,px,pz,bottom,unit,h,angle,seed,grade,garage,mirror,chunk,i}=rows[j],source=chunk.geometry.attributes;
        m.setMatrixAt(j,mat.compose(p.set(px,bottom,pz),q.setFromAxisAngle(up,angle),s.set(unit,h,1)));
        const lowEnd=Math.min(source.bGround.getZ(i),source.bGround.getW(i));
        const roofStep=Math.min(1.3,Math.floor(Math.max(0,grade-lowEnd)/.28)*.25);
        const ends=entranceEnds(unit,mirror,px,pz,Math.sin(angle),Math.cos(angle),ground);
        const backs=entranceEnds(unit,mirror,px,pz,Math.sin(angle),Math.cos(angle),ground,true);
        let fit=0;const toes=[ends[0],0,0,0,ends[1]];
        if(profile){
          const word=i=>profile[entry*32+2*i]+256*profile[entry*32+2*i+1];
          const at=(code,datum)=>bottom+datum+(code-32768)/80;
          if([10,11,12,13,14].some(i=>word(i))){
            fit+=2;
            for(let k=0;k<5;k++)toes[k]=word(10+k)?at(word(10+k),grade):ends[0]+(ends[1]-ends[0])*k/4-.08;
            ends[1]=toes[4];
          }
          if(word(0)||word(1)||word(2)||word(3)||word(4)){
            fit+=4;
            if(word(0))backs[0]=at(word(0),grade);
            if(word(4))backs[1]=at(word(4),grade);
          }
          if(word(5)||word(6)||word(7)||word(8)||word(9))fit+=8;
        }
        a.bToe.setXYZW(j,toes[0]-bottom,toes[1]-bottom,toes[2]-bottom,toes[3]-bottom);
        a.bBackEnds.setXYZW(j,...backs.map(y=>y-bottom));
        a.bEnds.setXYZW(j,...ends.map(y=>y-bottom));
        a.bSite.setXYZW(j,px,bottom+grade,pz,angle);a.bInfo.setXYZW(j,unit,h,1,seed);a.bGround.setXYZW(j,grade,roofStep,garage,mirror+fit);a.bTint.setXYZW(j,source.bTint.getX(i),source.bTint.getY(i),source.bTint.getZ(i),source.bTint.getW(i));
      }
      for(const attr of [m.instanceMatrix,a.bInfo.data]){
        attr.clearUpdateRanges();if(m.count){attr.addUpdateRange(0,m.count*(attr.stride??attr.itemSize));attr.needsUpdate=true;}
      }
    }
  }
  return {chunks,update,dispose:()=>{atlas.dispose();entries.dispose();profiles?.dispose();}};
}
