// MIT © 2026 VibezZzCoder. Twin Peaks Boulevard, traced from the committed DataSF
// road chords. See NOTICE.md and provenance/. The closed eastern branches are
// absent from those chords; they follow the clear paved benches in the B23
// USGS 1 m hillshade, cross-checked against the DataSF curb/centreline overlay.
import { grading } from './sf-twin-peaks-grading.js';
import { streets, curbs } from './sf-twin-peaks-lines.js';
const northGate=streets[12770000][0], saddle=streets[12771000][0], southGate=streets[12773000][0];
const northTop = [-3992,3928], southTop = [-4024,4120];
export const routes = [
  ['north approach', 7.4, streets[12768000]],
  ['north west', 7.4, streets[12770000]],
  ['south west', 7.4, streets[12771000]],
  ['south approach', 7.4, [...streets[12773000].slice(0,19),[-3909,4334]]],
  ['north east', 6.5, [northGate,[-3966,3857],[-3949,3876],[-3938,3898],[-3933,3916],[-3935,3928],[-3944,3942],[-3965,3967],[-3985,3989],[-4001,4007],saddle]],
  ['south east', 6.5, [saddle,[-4000,4038],[-3986,4057],[-3970,4079],[-3962,4097],[-3961,4115],[-3967,4134],[-3984,4157],[-4005,4187],[-4018,4203],[-4031,4211],[-4053,4210],[-4085,4203],southGate]],
  ['lookout', 7, [...streets[3996000]].reverse()],
  ['north trail', 2.8, [saddle,[-4008,4007],[-3998,3990],[-3996,3976],[-4002,3961],[-4006,3952],[-3999,3941],northTop,[-3986,3916],[-3977,3902],[-3979,3889],[-3968,3875],[-3968,3862],northGate]],
  ['south trail', 2.8, [saddle,[-4013,4038],[-4001,4052],[-4002,4064],[-4013,4077],[-4015,4088],[-4008,4098],[-4019,4110],southTop,[-4036,4133],[-4043,4151],[-4058,4164],[-4062,4180],[-4070,4201]]]
];

// Public promenade follows the city-facing kerb. The inner kerb encloses a raised service island.
export const terrace = curbs[5636].slice(10,31).reverse();
// DataSF leaves openings in the inner kerb. Connect those ends at the access aisles.
export const lot = [...curbs[5638],...curbs[5637]];
// Twin Peaks Reservoir's open basins on the local 4 m water mask. Summit
// Reservoir (covered, on Palo Alto Avenue) is a different installation.
export const reservoir = Array.from({length:49},(_,i)=>{
  const a=i*2*Math.PI/48;
  return [-4094+54*Math.cos(a)+4*Math.sin(a),3602+42*Math.sin(a)-4*Math.cos(a)];
});
export const towerPath=[[-3984,3742],[-4003,3738],[-4020,3721],[-4034,3705],
  [-4041,3684],[-4065,3667],[-4103,3653],[-4139,3644],[-4170,3650],[-4185,3645]];
export function inside(poly, x, z) {
  let hit = false;
  for (let i=0,j=poly.length-1; i<poly.length; j=i++) {
    const a=poly[i], b=poly[j];
    if ((a[1]>z)!==(b[1]>z) && x<(b[0]-a[0])*(z-a[1])/(b[1]-a[1])+a[0]) hit=!hit;
  }
  return hit;
}
export function height(field,x,z) {
  const step=field.step, nx=field.nx??field.w, fx=(x-field.x0)/step, fz=(z-field.z0)/step;
  const i=Math.min(nx-2, Math.floor(fx)), j=Math.min((field.nz??field.h)-2, Math.floor(fz));
  const u=fx-i,v=fz-j,k=i+j*nx,h=field.heights??field.h;
  return u+v<=1 ? h[k]+(h[k+1]-h[k])*u+(h[k+nx]-h[k])*v
    : h[k+nx+1]+(h[k+nx]-h[k+nx+1])*(1-u)+(h[k+1]-h[k+nx+1])*(1-v);
}
const ease = t => (t=Math.max(0,Math.min(1,t)),t*t*(3-2*t));
// Two corner cuts keep straight road chords straight and tangents continuous
// through each switchback without moving the shared tee at either end.
export function roundLine(points) {
  for(let k=0;k<2;k++) {
    const q=[points[0]];
    for(let i=1;i<points.length;i++) {
      const a=points[i-1],b=points[i];
      for(const t of [.25,.75]) q.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);
    }
    q.push(points.at(-1)); points=q;
  }
  return points;
}
export function buildPeakField(land, measured) {
  // The 8 m tier cannot resolve the two eastern benches. Keep its previous
  // graded corridors clear of the summit trail approaches.
  const lightEast={
    'north east':[northGate,[-3958,3854],[-3948,3876],[-3935,3896],[-3930,3914],[-3932,3936],[-3944,3956],[-3960,3977],[-3984,3997],saddle],
    'south east':[saddle,[-3982,4034],[-3971,4053],[-3966,4073],[-3960,4098],[-3958,4130],[-3967,4154],[-3981,4172],[-4006,4188],[-4036,4198],[-4070,4201],southGate]
  };
  const lines=routes.map(([name,width,points])=>({name,width,points:roundLine(measured?points:(lightEast[name]??points)),trail:name.endsWith('trail')}));
  if (measured) {
    // Preserve the measured road cuts and summit profiles. Registration, mesh,
    // material mask and fixture seating must all use these very same samples.
    const field=measured;
    // Match the actual surrounding 8 m triangles in a 16 m perimeter collar.
    // The boulevard and both trailheads are well inside this band.
    for(let j=0;j<field.nz;j++)for(let i=0;i<field.nx;i++){
      const edge=Math.min(i,j,field.nx-1-i,field.nz-1-j)*field.step;
      if(edge>=16)continue;
      const k=i+j*field.nx,regional=height(land,field.x0+i*field.step,field.z0+j*field.step);
      field.h[k]=regional+(field.h[k]-regional)*ease(edge/16);
    }
    // Only the paved overlook is engineered. The millimetre survey table
    // specifies finished elevations, so rebuilding a field is idempotent.
    if(field.x0===-4416 && field.z0===3504 && field.step===2){
      for(const [x,z,mm] of grading)field.h[(x-field.x0)/2+(z-field.z0)/2*field.nx]=mm/1000;
    }
    return {field,lines};
  }
  const p={x0:-4224,z0:3520,step:4,nx:113,nz:233,rect:true,twinPeaks:true};
  p.h=new Float32Array(p.nx*p.nz);
  const influence=new Float32Array(p.h.length), target=new Float32Array(p.h.length);
  for(let j=0;j<p.nz;j++) for(let i=0;i<p.nx;i++) p.h[j*p.nx+i]=height(land,p.x0+i*p.step,p.z0+j*p.step);
  const standY=height(land,-3944,3770);
  const gateY=height(land,...northGate);
  function bench(x,z) {
    const blend=ease((z-3740)/(northGate[1]-3740));
    return (standY+(x+3944)*.009+(z-3770)*.012)*(1-blend)+gateY*blend;
  }
  function stamp(a,b,half,ya,yb,join,road=true,parking=false) {
    const dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
    if(len<.01)return;
    const reach=half+12, fromX=Math.max(0,Math.floor((Math.min(a[0],b[0])-reach-p.x0)/p.step)),
      toX=Math.min(p.nx-1,Math.ceil((Math.max(a[0],b[0])+reach-p.x0)/p.step));
    const fromZ=Math.max(0,Math.floor((Math.min(a[1],b[1])-reach-p.z0)/p.step)),
      toZ=Math.min(p.nz-1,Math.ceil((Math.max(a[1],b[1])+reach-p.z0)/p.step));
    for(let j=fromZ;j<=toZ;j++)for(let i=fromX;i<=toX;i++){
      const vx=p.x0+i*p.step-a[0],vz=p.z0+j*p.step-a[1],t=Math.max(0,Math.min(1,(vx*dx+vz*dz)/(len*len)));
      const distance=Math.hypot(vx-t*dx,vz-t*dz);
      const x=p.x0+i*p.step,z=p.z0+j*p.step;
      const fade=join?ease((Math.hypot(x-join[0],z-join[1])-10)/24):1;
      const weight=ease((reach-distance)/8),w=weight*fade,k=j*p.nx+i;
      // The strongest influence wins; inside adjoining segments choose the closest
      // projected centreline rather than the previous segment's flat end cap.
      const score=weight*(1-Math.min(distance,reach)*.001)*(road?1:.96);
      if(score<=influence[k])continue;
      const level=parking?bench(x,z):ya+(yb-ya)*t-Math.min(distance,half)*.015;
      influence[k]=score;target[k]=p.h[k]+w*(level-p.h[k]);
    }
  }
  for(const l of lines) {
    const ends=l.name.endsWith('approach'),join=l.name==='north approach'?l.points[0]:l.points.at(-1);
    const grade=(x,z)=>{
      const original=height(land,x,z);
      if(l.name==='lookout')return bench(x,z);
      return original;
    };
    const lengths=[0];
    for(let i=1;i<l.points.length;i++)lengths.push(lengths[i-1]+Math.hypot(l.points[i][0]-l.points[i-1][0],l.points[i][1]-l.points[i-1][1]));
    const first=height(land,...l.points[0]),last=height(land,...l.points.at(-1));
    function datum(i) {
      if(l.trail){
        const original=grade(...l.points[i]),remaining=lengths.at(-1)-lengths[i];
        // Near their shared junction the path and boulevard need the same
        // datum across BOTH corridors, including the strip between them.
        const fromStart=ease(lengths[i]/23),fromEnd=ease(remaining/36);
        const end=l.name==='south trail'?height(land,...southGate):last;
        return original+(first-original)*(1-fromStart)+(end-original)*(1-fromEnd);
      }
      if(l.name.endsWith('east')||l.name.endsWith('west'))return first+(last-first)*lengths[i]/lengths.at(-1);
      return grade(...l.points[i]);
    }
    for(let i=1;i<l.points.length;i++){
      const a=l.points[i-1],b=l.points[i];
      const apron=l.name==='lookout'?4:0;
      stamp(a,b,l.width/2+apron,datum(i-1),datum(i),ends?join:null,!l.trail,apron>0);
    }
  }
  for(let i=1;i<terrace.length;i++)stamp(terrace[i-1],terrace[i],5,0,0,null,true,true);
  for(let j=0;j<p.nz;j++)for(let i=0;i<p.nx;i++){
    const k=j*p.nx+i,x=p.x0+i*p.step,z=p.z0+j*p.step;
    if(influence[k])p.h[k]=target[k];
    for(const [cx,cz] of [northTop,southTop]){
      const w=ease((11-Math.hypot(cx-x,cz-z))/6);
      if(w)p.h[k]+=(height(land,cx,cz)-p.h[k])*w;
    }
  }
  return {field:p,lines};
}
