// Keep-clear ground for the city's outer street life (Full): no kerb car and no
// lamp pole where a Presidio walk meets a street, in the Yacht Road run-out or in
// front of the Mason Street hangar aprons. The runtime drops every baked car and
// pole whose position lies in a registered street site; these masks carry a height
// range no ground reaches, so street drawing, support and paint are not cut.
// They are registered after the street-tree pass (applyStreetTreeEdits, main.js) on
// purpose and do not act on trees: they exist for kerb cars and lamp poles only.
// tests/presidio.test.mjs pins that no regional tree stands inside them.
import {postPaths} from './sf-presidio-paths.js';
import {measureWalk} from './sf-presidio-crossings.js';

export const KEEP_CLEAR_Y=[-1000,-999];
// past a walk end: 1 m back into the walk, 11 m out across sidewalk, parking lane
// and the near traffic lane; 5 m either side of the walk along the kerb
const BACK=1,OUT=11,SIDE=5;
// The Mason Street apron fronts carried to the street (hangars 1 and 2, 81823 and 81827).
const APRONS=[[[-5706.5,-1644.5],[-5680,-1644.5],[-5680,-1634.5],[-5706.5,-1634.5]],
  [[-5632.5,-1635.5],[-5602.5,-1635.5],[-5602.5,-1618.7],[-5632.5,-1618.7]]];

function mouth(points,atEnd,half){
  const route=measureWalk(points),s=atEnd?route.length:0,[x,z]=route.at(s),[px,pz]=route.at(atEnd?s-.5:s+.5);
  const L=Math.hypot(x-px,z-pz),ux=(x-px)/L,uz=(z-pz)/L,nx=-uz,nz=ux,w=half+SIDE;
  return [[x-ux*BACK+nx*w,z-uz*BACK+nz*w],[x+ux*OUT+nx*w,z+uz*OUT+nz*w],
    [x+ux*OUT-nx*w,z+uz*OUT-nz*w],[x-ux*BACK-nx*w,z-uz*BACK-nz*w]];
}

// crissyWalk and postWalks come from their own modules (sf-presidio.js, sf-presidio-approach.js).
export function keepClearPolygons(crissyWalk,postWalks){
  const out=[];
  for(const [,half,points,a,b] of postPaths){if(a)out.push(mouth(points,false,half));if(b)out.push(mouth(points,true,half));}
  // Halleck: the first walk ends and the second starts at the Old Mason crossing
  out.push(mouth(postWalks[0],true,2.08),mouth(postWalks[1],false,2.08));
  // the promenade's two street ends (Marine Drive mouth, Yacht Road run-out)
  out.push(mouth(crissyWalk,false,2.95),mouth(crissyWalk,true,2.95));
  return [...out,...APRONS];
}

