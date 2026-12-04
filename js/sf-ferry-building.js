(function () {
// 039–040: the pale arcaded nave and open campanile. The mapped hall and
// shaft set the dimensions; mouldings, roof lights and dial time are estimates.
const N=window.NYC, T=N.THREE;
N.buildFerryBuilding=function(P,site,frame,{localRing,orientedBox,collide,std,mats}) {
    const hall=site.parts[0], outline=localRing(frame,hall.rings[0]);
    const box=orientedBox(outline.flat()), light=!!N.DATA?.lightTerrain;
    const flood=std(0xb9b6a9,.86),trim=std(0xd4cebc,.8),glass=std(0x424d4a,.46);
    if(N.cityUniforms) {
      const night=N.TSL.smoothstep(.48,1.38,N.cityUniforms.uInteriorGlow);
      // Night look (uLookPlaces is 0 in Current and by day): the hall's wash falls off between the bays (brightest
      // at the piers, where the up-lights stand), with height, and on the ends, back and roof; the tower above the
      // hall's eaves (clock, galleries) keeps today's wash.
      const {positionWorld:pw,normalWorld:nw,float,cos,max,mix,smoothstep}=N.TSL;
      const fx=pw.x.sub(frame.cx),fz=pw.z.sub(frame.cz);
      const lx=fx.mul(frame.cs).add(fz.mul(frame.sn)),lz=fz.mul(frame.cs).sub(fx.mul(frame.sn));
      const along=lx.sub(box.cx).mul(Math.cos(box.ang)).add(lz.sub(box.cz).mul(Math.sin(box.ang)));
      const pier=float(.5).sub(cos(along.mul(2*Math.PI/((box.len-8)/23))).mul(.5));
      const height=pw.y.sub(frame.y);
      const front=-Math.sin(box.ang)>0?1:-1, fvx=-Math.sin(box.ang)*front, fvz=Math.cos(box.ang)*front;
      const nlx=nw.x.mul(frame.cs).add(nw.z.mul(frame.sn)),nlz=nw.z.mul(frame.cs).sub(nw.x.mul(frame.sn));
      const facing=max(nlx.mul(fvx).add(nlz.mul(fvz)),0).mul(.65).add(.35).mul(float(1).sub(max(nw.y,0).mul(.8)));
      const bays=pier.mul(pier).mul(.75).add(.25).mul(float(1).sub(smoothstep(1,hall.h+2,height).mul(.55))).mul(facing).mul(.85);
      const wash=mix(float(1),mix(bays,float(1),smoothstep(hall.h+.5,hall.h+3,height)),N.cityUniforms.uLookPlaces);
      flood.emissiveNode=N.TSL.vec3(.31,.30,.27).mul(night).mul(wash);
      trim.emissiveNode=N.TSL.vec3(.44,.42,.38).mul(night).mul(wash);
      // ... and the pale stone takes less of the moon (it read evenly white from moonlight alone): the hall's
      // albedo drops to 45% at night in the look, so the wash pattern carries the picture. Day: exactly 1.
      const moon=mix(float(1),mix(float(.45),float(1),smoothstep(hall.h+.5,hall.h+3,height)),night.mul(N.cityUniforms.uLookPlaces));
      flood.colorNode=N.TSL.materialColor.mul(moon);
      trim.colorNode=N.TSL.materialColor.mul(moon);
      if(!light)glass.emissiveNode=N.TSL.vec3(.42,.22,.09).mul(night);
    }
    // Physical envelope and the walkable roof use the original hall outline.
    P.prism(flood,outline,0,hall.h);
    const ux=Math.cos(box.ang),uz=Math.sin(box.ang),ry=-box.ang;
    function xyz(u,y,v){return [box.cx+ux*u-uz*v,y,box.cz+uz*u+ux*v];}
    function facade(u,v,y,w,h,d,m){const [x,,z]=xyz(u,y,v);P.box(m,x,y,z,w,h,d,ry);}
    function crossings(u) {
      const vs=[];
      for(let i=0;i<outline.length;i++) {
        const [x,z]=outline[i],[X,Z]=outline[(i+1)%outline.length];
        const a=(x-box.cx)*ux+(z-box.cz)*uz,b=(X-box.cx)*ux+(Z-box.cz)*uz;
        if((u<a)===(u<b))continue;
        const t=(u-a)/(b-a);vs.push(-(x+t*(X-x)-box.cx)*uz+(z+t*(Z-z)-box.cz)*ux);
      }
      return [Math.min(...vs),Math.max(...vs)];
    }
    const unit=new T.BoxGeometry(1,1,1);
    function detail(m,x,y,z,w,h,d,angle=ry,tilt=0){P.add(m,unit,P.at(x,y,z,angle,w,h,d,tilt),null,false);}
    // Closed arch glazing in a recessed plane. Stone piers carry the
    // projecting archivolt; its curved soffit is visible from along the hall.
    function arch(x,z,angle,r,spring,depth,bottom,segments) {
      const shape=new T.Shape();shape.moveTo(-r,bottom);shape.lineTo(r,bottom);shape.lineTo(r,spring);
      shape.absarc(0,spring,r,0,Math.PI,false);shape.closePath();
      P.add(glass,new T.ShapeGeometry(shape,segments),P.at(x,0,z,angle),null,false);
      const band=new T.Shape();band.absarc(0,spring,r+.38,0,Math.PI,false);band.absarc(0,spring,r,Math.PI,0,true);band.closePath();
      P.add(trim,new T.ExtrudeGeometry(band,{depth,bevelEnabled:false,curveSegments:segments}),P.at(x,0,z,angle),null,false);
    }
    const step=(box.len-8)/23;
    for(let i=-11;i<=11;i++) {
      const u=i*step,ends=crossings(u),central=Math.abs(i)<=1,r=step*(central?.435:.365);
      for(const sign of [-1,1]) {
        const v=ends[sign<0?0:1],out=v+sign*.12,[x,,z]=xyz(u,0,out),angle=ry+(sign<0?Math.PI:0);
        const spring=central?6.9:5.6,depth=central?1.36:.8;
        arch(x,z,angle,r,spring,depth,.42,light?6:12);
        for(const side of [-1,1])facade(u+side*(r+.19),out+sign*depth/2,.34,.38,spring-.34,depth,trim);
        facade(u,out+sign*.12,.24,r*2+.8,.22,.45,trim);
        facade(u,out+sign*.16,3.55,r*2,.14,.16,mats.roofDark);
        facade(u,out+sign*.15,.5,.14,spring+r-.55,.18,mats.roofDark);
        const upper=central?11.6:10.4;
        for(const shift of [-.24,0,.24])facade(u+shift*step,out,upper,step*.18,2.55,.13,glass);
        facade(u,out+sign*.23,upper-.32,step*.77,.33,.53,trim);
        facade(u,out,14.6,step,.5,1.45,trim);
        facade(u,out,16.45,step,.24,.55,trim);
        for(let k=0;k<(light?2:5);k++)facade(u+step*((k+.5)/(light?2:5)-.5),out,15.15,.24,1.30,.30,trim);
      }
    }
    for(const side of [-1,1]) {
      const tilt=side*.20,depth=box.wid*.36;
      detail(mats.roofDark,...xyz(0,18.3,side*depth*.49),box.len-7,.4,depth,ry,tilt);
      for(let u=-box.len*.42;u<box.len*.45;u+=10)detail(glass,...xyz(u,19.45,side*depth*.2),8,.22,3,ry,tilt);
    }
    const s=orientedBox(localRing(frame,site.parts[1].rings[0]).flat()),a=s.ang,c=Math.cos(a),sn=Math.sin(a);
    const point=(u,y,v)=>[s.cx+c*u-sn*v,y,s.cz+sn*u+c*v];
    function towerBox(w,h,y,m){P.box(m,s.cx,y,s.cz,w,h,w,-a);}
    const width=s.len;
    towerBox(width,43.5,0,flood);
    const rim=(y,w)=>towerBox(w,.6,y,trim);
    for(const [h,w] of [[19,width+.7],[32,width+.8],[42.9,width+1.6]])rim(h,w);
    for(let face=0;face<4;face++) {
      const angle=-a+face*Math.PI/2,dx=Math.sin(angle),dz=Math.cos(angle);
      const at=(along,y,out)=>[s.cx+dx*out+dz*along,y,s.cz+dz*out-dx*along];
      const z=width/2+.04;
      for(const shift of [-.23,0,.23]) {
        const [x,,Z]=at(width*shift,0,z);arch(x,Z,angle,width*.086,29.6,.24,19.7,8);
        for(const side of [-1,1])detail(trim,...at(width*(shift+side*.092),25,z+.16),.17,10.4,.31,angle);
      }
      P.add(mats.roofDark,new T.CircleGeometry(3.62,40),P.at(...at(0,37.5,z+.09),angle),null,false);
      P.add(mats.lamp,new T.CircleGeometry(3.35,40),P.at(...at(0,37.5,z+.13),angle),null,false);
      for(let h=0;h<12;h++) {
        const th=h*Math.PI/6;P.add(mats.roofDark,unit,P.at(...at(2.91*Math.sin(th),37.5+2.91*Math.cos(th),z+.18),angle,.15,.53,.08,0,-th),null,false);
      }
      for(const [th,len] of [[-.96,1.84],[1.05,2.48]])P.add(mats.roofDark,unit,P.at(...at(Math.sin(th)*len/2,37.5+Math.cos(th)*len/2,z+.23),angle,.19,len,.08,0,-th),null,false);
    }
    // Open galleries: sky between the columns rather than painted black holes.
    for(const [y,h,w] of [[43.5,9.4,width*.81],[52.9,7.2,width*.64],[60.1,4.8,width*.47]]) {
      towerBox(w*.40,h,y,mats.roofDark);
      for(const i of [-1,0,1])for(const j of [-1,0,1])if(i||j){const [x,,z]=point(i*w*.43,y,j*w*.43);P.cyl(trim,x,y,z,.51,.38,h,light?6:10);}
      for(let face=0;face<4;face++) {
        const angle=-a+face*Math.PI/2,dx=Math.sin(angle),dz=Math.cos(angle),r=w*.215;
        for(const shift of [-r,r]) {
          const arch=new T.Shape();arch.absarc(0,0,r,0,Math.PI,false);arch.absarc(0,0,r-.36,Math.PI,0,true);arch.closePath();
          P.add(trim,new T.ExtrudeGeometry(arch,{depth:.38,bevelEnabled:false,curveSegments:light?4:8}),
            P.at(s.cx+dx*w*.43+dz*shift,y+h-r-.36,s.cz+dz*w*.43-dx*shift,angle),null,false);
        }
      }
      rim(y+h-.44,w+.9);
    }
    P.lathe(mats.copperGreen,[[3.6,0],[3.55,1.3],[3.1,2.8],[2,4.2],[.8,5]],s.cx,64.8,s.cz,light?12:24);
    P.cyl(trim,s.cx,69.8,s.cz,1.05,.68,2.8,10);P.cyl(mats.copperGreen,s.cx,72.6,s.cz,1.05,.12,1.9,12);
    P.cyl(mats.steelGrey,s.cx,74.5,s.cz,.11,.045,8.6,8);
    const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=64;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#303c40';ctx.font='bold 50px Georgia';ctx.textAlign='center';ctx.fillText('P O R T   O F   S A N   F R A N C I S C O',512,49);
    const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;
    const letters=new T.MeshStandardNodeMaterial({map,alphaTest:.38});
    const sign=-uz>0?1:-1, v=crossings(0)[sign<0?0:1];
    facade(0,v+sign*.78,14.45,39,1.8,.36,trim);
    P.add(letters,new T.PlaneGeometry(38,1.65),P.at(...xyz(0,15.35,v+sign*.98),ry+(sign<0?Math.PI:0)),null,false);
    collide(s.cx,s.cz,width,width,0,70,a);collide(box.cx,box.cz,box.len,box.wid,0,16.1,box.ang);
};
})();
