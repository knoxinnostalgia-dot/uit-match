import { useEffect, useMemo } from 'react';
import {
  BufferGeometry, CatmullRomCurve3, Color, DataTexture, Float32BufferAttribute, Group, LinearFilter,
  Mesh, SphereGeometry, TubeGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// A new parametric sculpt for the private preview. No sampled model or textures.
type Point = [number, number, number];
const { sin, cos, sqrt, PI } = Math;
function surface(v: number, angle: number) {
  const r = sqrt(Math.max(0, 1 - v*v)) * (1 + .32*v);
  const cleft = .042 * Math.exp(-95 * (cos(angle) - .16 + v * .16) ** 2);
  const d = r * (1 - cleft + .02 * sin(3*angle + 2*v) + .009 * cos(7*angle + 4*v));
  return new Vector3(.73*d*cos(angle)-.22*v, .765*v-.188, .54*d*sin(angle));
}

function sculpt() {
  const scene = new Group();
  const flesh: BufferGeometry[] = [], vessels: BufferGeometry[] = [], veins: BufferGeometry[] = [];
  function shade(g: BufferGeometry, tone: string, to = flesh) {
    const p = g.getAttribute('position');
    const colors = [];
    const base = new Color(tone);
    for (let i=0; i<p.count; i++) {
      const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
      const t= .86 + .08*sin(11*x + 3*y) + .065*cos(17*y + 7*z) + .025*sin(40*z - 26*x);
      colors.push(base.r*t,base.g*t,base.b*t);
    }
    g.setAttribute('color',new Float32BufferAttribute(colors,3));
    to.push(g);
  }
  const main = new SphereGeometry(1,112,80);
  const pos = main.getAttribute('position');
  for(let i=0;i<pos.count;i++) {
    const p=surface(pos.getY(i),Math.atan2(pos.getZ(i),pos.getX(i)));
    pos.setXYZ(i,p.x,p.y,p.z);
  }
  main.computeVertexNormals();
  shade(main,'#fff1e3');
  for (const side of [-1,1]) {
    const lobe = new SphereGeometry(1,38,20);
    lobe.scale(.26,.215,.25).rotateZ(side*.4).translate(side*.402-.115,.295,.11);
    shade(lobe,side<0?'#d39aaa':'#ffcfad');
  }

  function tube(points: Point[], size: number, target=flesh, tone='#ffccbc', taper=false) {
    const path = new CatmullRomCurve3(points.map(([x,y,z])=>new Vector3(x,y,z)));
    const segments = Math.max(12, points.length*(taper?1:6));
    const sides = taper?7:24;
    const g = new TubeGeometry(path,segments,size,sides,false);
    const v=g.getAttribute('position');
    for (let j=0;j<=segments;j++) {
      const t=j/segments;
      const center=path.getPointAt(t);
      const width = taper ? 1-.94*t : 1+.06*sin(t*PI*2)+.09*Math.exp(-((t-.965)**2)/.0014);
      for(let i=j*(sides+1);i<(j+1)*(sides+1);i++) {
        const p=new Vector3().fromBufferAttribute(v,i).sub(center).multiplyScalar(width).add(center);
        v.setXYZ(i,p.x,p.y,p.z);
      }
    }
    shade(g,tone,target);
    if (!taper) {
      // Dark inner well just behind each cut rim.
      const end=path.getPointAt(1).addScaledVector(path.getTangentAt(1),-size*.4);
      const cap=new SphereGeometry(size*.985,24,12);
      cap.translate(end.x,end.y,end.z);
      shade(cap,'#420e30');
    }
  }
  tube([[-.24,.21,.02],[-.205,.51,.12],[-.09,.732,.067],[.185,.736,-.038],[.35,.53,-.16],[.31,.09,-.3]],.14);
  tube([[-.075,.704,.08],[-.085,.862,.073],[-.14,1,.094]],.061);
  tube([[.065,.72,.015],[.083,.888,-.05],[.112,.98,-.075]],.051);
  tube([[.17,.68,-.03],[.266,.823,-.09],[.35,.9,-.073]],.061);
  tube([[-.495,.255,.014],[-.51,.544,-.015],[-.55,.764,.05],[-.652,.926,.203]],.126,flesh,'#d292af');
  tube([[-.2,.17,.32],[-.073,.393,.377],[.183,.525,.33],[.456,.562,.243],[.678,.466,.18]],.118);
  tube([[.3,.24,-.061],[.52,.322,-.08],[.687,.292,-.06]],.078);
  tube([[-.35,.31,-.05],[-.61,.42,-.09],[-.75,.388,-.05]],.067);

  // Vessel paths follow the curved walls and split into finer side branches.
  function artery(v0:number, v1:number, a0:number, a1:number, width:number, vein=false) {
    const points:Point[]=[];
    for(let i=0;i<=27;i++){
      const u=i/27;
      const p=surface(v0+(v1-v0)*u,a0+(a1-a0)*u+.032*sin(18*u)*sin(PI*u));
      points.push([p.x,p.y,p.z]);
    }
    tube(points,width,vein?veins:vessels,vein?'#e4cee5':'#ffe5ca',true);
  }
  artery(.63,-.98,1.48,1.19,.023);
  artery(.59,-.8,1.527,1.267,.011,true);
  artery(.58,.06,1.45,3.28,.016);
  artery(.68,.22,1.37,-.43,.019);
  for(let i=0;i<7;i++){
    const v=.44-i*.187;
    const a=1.48-.29*(.63-v)/1.61;
    const sign=i%2===0?1:-1;
    artery(v,Math.max(-.95,v-.4),a,a+sign*1.26,.012-i*.0009);
    artery(v-.09,Math.max(-.96,v-.5),a+.27*sign,a+.61*sign,.006,true);
  }
  for(const [name,list] of [['Ventricle',flesh],['Coronaries',vessels],['Veins',veins]] as const) {
    const mesh=new Mesh(mergeGeometries(list));
    mesh.name=name;
    scene.add(mesh);
    for(const g of list)g.dispose();
  }
  const data=new Uint8Array(256*256*4);
  for(let i=0;i<data.length;i+=4) {
    const u=((i/4)%256)/256*2*PI, v=Math.floor(i/1024)/256*2*PI;
    const grain=143 + 25*sin(5*u+3*sin(4*v))+17*cos(12*v+4*sin(u*7))+11*sin(55*u+17*v+5*cos(7*v))+8*sin(67*u-72*v);
    data.set([grain,grain,grain,255],i);
  }
  const tissue=new DataTexture(data,256,256);
  tissue.magFilter=tissue.minFilter=LinearFilter;
  tissue.needsUpdate=true;
  return {scene,tissue};
}
export function useHeartSource() {
  const model=useMemo(sculpt,[]);
  useEffect(()=>()=> {
    model.tissue.dispose();
    model.scene.traverse(m=>{if(m instanceof Mesh){m.geometry.dispose();m.material.dispose();}});
  },[model]);
  return model;
}
