import * as THREE from './three.module.js';

const V = (x,y,z) => new THREE.Vector3(x,y,z);
const pi = Math.PI;
const paint = 0xbe781e, yellow = 0xe6a336, steel = 0x445059, dark = 0x202b32;
const cable = 0x141c20, zinc = 0x879397, ivory = 0xc5c5b8, rust = 0x76442c;
const glass = 0x122934, oxide = 0x943b24, rubber = 0x101518;

// 线性颜色中的盐渍、漆面磨损和纵向锈痕。固定种子，不消耗游戏的随机数。
function patina() {
  let seed = 923;
  const rand = () => (seed = (Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
  const n=256, data=new Uint8Array(n*n*4);
  for(let i=0;i<data.length;i+=4) {
    const v=196+rand()*55;
    data[i]=v; data[i+1]=v; data[i+2]=v; data[i+3]=255;
  }
  for(let i=0;i<850;i++) {
    const x=rand()*n, y=rand()*n, h=2+rand()**4*106, w=1+rand()*4;
    for(let j=0;j<h;j++) for(let k=0;k<w;k++){
      const p=(((y-j)&255)*n+((x+k+rand()*1.6)&255))*4;
      const a=(1-j/h)*(.12+rand()*.68);
      data[p]*=1-a*.36; data[p+1]*=1-a*.86; data[p+2]*=1-a;
    }
  }
  const t=new THREE.DataTexture(data,n,n);
  t.wrapS=t.wrapT=THREE.RepeatWrapping;
  t.generateMipmaps=true;
  t.minFilter=THREE.LinearMipmapLinearFilter;
  t.magFilter=THREE.LinearFilter;
  t.needsUpdate=true;
  return t;
}

export function createOffshore(world,islands,mobile=false) {
  const [,west,east,north]=islands;
  const skin=new THREE.MeshStandardMaterial({
    vertexColors:true, map:patina(), roughness:.74, metalness:.36
  });
  const cube=new THREE.BoxGeometry(), tube=new THREE.CylinderGeometry(1,1,1,mobile?7:10);
  const tire=new THREE.TorusGeometry(1,.28,5,mobile?10:16);
  const up=V(0,1,0), p=V(0,0,0), normal=V(0,0,0), tint=new THREE.Color();
  const stamp=new THREE.Object3D(), normals=new THREE.Matrix3();
  // 按相同运动的部件烘成索引网格，格构钢梁、栏杆、滑轮不单独绘制。
  function batch(name) {
    const positions=[], colors=[], ns=[], uv=[], indices=[];
    function part(g,color,x,y,z,w,h,d,rot) {
      stamp.position.set(x,y,z);
      stamp.scale.set(w,h,d);
      if(rot?.isQuaternion) stamp.quaternion.copy(rot);
      else stamp.rotation.set(...(rot||[0,0,0]));
      stamp.updateMatrix();
      normals.getNormalMatrix(stamp.matrix);
      const base=positions.length/3;
      tint.setHex(color);
      for(let i=0;i<g.attributes.position.count;i++) {
        p.fromBufferAttribute(g.attributes.position,i).applyMatrix4(stamp.matrix);
        normal.fromBufferAttribute(g.attributes.normal,i).applyMatrix3(normals).normalize();
        positions.push(p.x,p.y,p.z);
        ns.push(normal.x,normal.y,normal.z);
        const shade=normal.y < -.45 ? .56 : .97;
        colors.push(tint.r*shade,tint.g*shade,tint.b*shade);
        const u=abs(normal.x)>.7?p.z:p.x, v=abs(normal.y)>.7?p.z:p.y;
        uv.push(u/3.6+.11*v/10,v/4.2);
      }
      for(const idx of g.index.array) indices.push(base+idx);
    }
    function box(color,...args) {part(cube,color,...args)}
    function rod(color,a,b,r,square=false) {
      const axis=V(b[0]-a[0],b[1]-a[1],b[2]-a[2]);
      const len=axis.length();
      const q=new THREE.Quaternion().setFromUnitVectors(up,axis.normalize());
      part(square?cube:tube,color,(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2,r,len,r,q);
    }
    function path(color,r,points) {
      for(let i=1;i<points.length;i++) rod(color,points[i-1],points[i],r);
    }
    function wheel(color,x,y,z,r,depth) {
      part(tube,color,x,y,z,r,depth,r,[pi/2,0,0]);
    }
    function rail(x,y,z,dx,dz,color=yellow) {
      const count=Math.ceil(Math.hypot(dx,dz)/1.75);
      for(let i=0;i<=count;i++) box(color,x+dx*i/count,y+.52,z+dz*i/count,.055,1.04,.055);
      for(const h of [.53,1.04]) rod(color,[x,y+h,z],[x+dx,y+h,z+dz],.052,true);
      box(steel,x+dx/2,y+.07,z+dz/2,abs(dx)+.08,.14,abs(dz)+.08);
    }
    function ladder(x,y,z,h) {
      for(const s of [-1,1]) box(yellow,x+s*.28,y+h*.5+.45,z,.058,h+.9,.075);
      for(let t=.2;t<h;t+=.31) box(zinc,x,y+t,z,.57,.045,.054);
      for(let t=.26;t<h;t+=2) box(dark,x,y+t,z-.14,.68,.09,.3);
    }
    function finish(x,y,z) {
      const g=new THREE.BufferGeometry();
      for(const [key,arr,size] of [['position',positions,3],['normal',ns,3],['color',colors,3],['uv',uv,2]])
        g.setAttribute(key,new THREE.Float32BufferAttribute(arr,size));
      g.setIndex(indices);
      const mesh=new THREE.Mesh(g,skin);
      mesh.name=name; mesh.position.set(x,y,z);
      mesh.castShadow=mesh.receiveShadow=true;
      world.add(mesh);
      return mesh;
    }
    return {part,box,rod,path,wheel,rail,ladder,finish};
  }
  const {abs}=Math;
  // 两座外海构筑物共用的导管架，潮差区保留锈带和抱箍。
  function jacket(b,w,d,h) {
    for(const s of [-1,1]) for(const t of [-1,1]){
      const x=s*w*.41,z=t*d*.41;
      b.rod(steel,[x,-4,z],[x,h,z],.55);
      b.rod(rust,[x,-.3,z],[x,2.1,z],.57);
      for(const y of [2.1,h-1.6]) b.rod(dark,[x,y,z],[x,y+.29,z],.68);
      b.rod(steel,[x,1.55,z],[-x,h-1,z],.19);
      b.rod(steel,[x,1.55,z],[x,h-1,-z],.19);
      b.box(dark,x,h-.83,0,.46,1.2,d);
    }
    b.box(dark,0,h-.59,0,w,1.02,d);
    b.box(steel,0,h-.12,0,w+.14,.24,d+.14);
    for(const s of [-1,1]){
      b.rail(-w/2,h,s*d/2,w,0);
      b.rail(s*w/2,h,-d/2,0,d);
    }
  }

  function buildCrane() {
    const x=west.x-west.r-9, z=west.z+25, deck=west.y+2;
    const b=batch('Offshore / derrick');
    const {box,rod,wheel}=b;
    jacket(b,10,10,deck);
    rod(steel,[0,deck,0],[0,deck+9,0],2.12);
    for(const h of [0,.53,6.8,7.5,8.3]) rod(h<7?dark:paint,[0,deck+h,0],[0,deck+h+.36,0],2.45);
    b.ladder(-.6,deck,2.28,8);
    box(dark,-1,deck+9,0,10,1.25,5.9);
    box(paint,-1,deck+9.6,0,10,.33,6.1);
    const y=deck+10;
    b.rail(-6,y-.24,3,6.6,0);
    b.rail(-6,y-.24,-3,10,0);
    // 配重、检修百叶与偏置司机室。
    box(paint,-3.1,y+1.51,0,5.25,3.5,4.4);
    for(let i=0;i<3;i++) box(steel,-6.17,y+.38+i*.93,0,1.16,.86,4.62);
    for(let i=0;i<9;i++) box(dark,-4.68+i*.26,y+1.8,2.24,.16,1.47,.12);
    box(steel,-3.12,y+3.32,0,5.44,.19,4.53);
    box(paint,2.27,y+.53,2.78,2.93,1.54,1.89);
    box(glass,2.27,y+2.1,2.78,2.91,1.59,1.88);
    for(const dx of [-1.46,0,1.46]) box(paint,2.27+dx,y+2.13,3.73,.1,1.72,.12);
    box(steel,2.27,y+3.02,2.78,3.24,.22,2.24);
    for(const s of [-1,1]){
      rod(paint,[-4.8,y+3,s*1.8],[-1,y+14,s*1.13],.43,true);
      rod(paint,[2.1,y,s*1.6],[-1,y+14,s*1.13],.48,true);
      rod(dark,[-1,y+13.75,s*1.13],[24,y+22,s*.81],.076);
      rod(cable,[-1,y+13.75,s*1.13],[16,y+14.75,s*.97],.052);
      rod(cable,[-5.8,y+2.96,s*1.31],[-1,y+13.75,s*1.13],.075);
      wheel(dark,-1,y+13.87,s*1.16,.62,.27);
      wheel(zinc,-1,y+13.87,s*1.34,.24,.15);
    }
    rod(steel,[-1,y+13.8,-1.3],[-1,y+13.8,1.3],.28);
    // 四弦变截面桁架，腹杆在每个节点相交。
    const node=(i,s,t)=>{
      const f=i/10, r=1.52-.78*f;
      return [3+21*f-s*r*.66,y+1.1+20.9*f+s*r*.74,t*r];
    };
    for(const s of [-1,1]) for(const t of [-1,1]) {
      rod(paint,node(0,s,t),node(10,s,t),.28,true);
      for(let i=0;i<10;i++){
        const sign=i%2 ? -1:1;
        if(s===sign) rod(yellow,node(i,s,t),node(i+1,-s,t),.15,true);
        if(t===sign && !mobile) rod(paint,node(i,s,t),node(i+1,s,-t),.14,true);
        if(s===1) rod(paint,node(i,s,t),node(i,-s,t),.13,true);
      }
    }
    box(paint,3,y+1.1,0,3.15,2.86,3.35,[0,0,.78]);
    wheel(steel,3,y+1.1,0,.64,3.65);
    for(const s of [-1,1]){
      wheel(dark,24,y+22,s*.73,.91,.46);
      wheel(yellow,24,y+22,s*.99,.65,.12);
      wheel(steel,24,y+22,s*1.1,.22,.16);
    }
    b.finish(x,0,z);
    // 缆绳和滑轮组一起绕臂端小幅摆动，吊具不脱离支点。
    const hook=batch('Offshore / hoist');
    for(const s of [-1,1]) {
      hook.rod(cable,[s*.82,0,.71],[s*.45,-13,.33],.048);
      hook.rod(cable,[s*.82,0,-.71],[s*.45,-13,-.33],.048);
    }
    hook.wheel(dark,0,-13,0,.63,1.02);
    hook.box(yellow,0,-13.55,0,1.47,1.5,.97);
    for(let i=-1;i<=1;i++) hook.box(cable,i*.42,-13.56,.5,.23,1.23,.041,[0,0,-.43]);
    hook.path(dark,.16,[[0,-14,0],[0,-14.77,0],[-.43,-15.16,0],[-.36,-15.65,0],[.06,-15.88,0],[.52,-15.66,0],[.6,-15.21,0]]);
    return hook.finish(x+24,y+22,z);
  }

  function buildLab() {
    const x=east.x+east.r+12, z=east.z-6, h=east.y+1;
    const b=batch('Offshore / survey station');
    const {box,rod}=b;
    jacket(b,17,15,h);
    // 标准舱体错层叠放，朝平台的一侧有连续窗带和维修走道。
    for(let level=0;level<2;level++) {
      const y=h+level*3.35, dx=level?1:0, dz=level?-1:0;
      box(level?ivory:steel,dx,y+1.6,dz,13.5,3.2,9.4);
      box(dark,dx,y+3.22,dz,13.86,.24,9.74);
      box(level?paint:rust,dx,y+.16,dz,13.64,.27,9.55);
      for(let i=-5;i<=5;i++) {
        if(i%3!==0) {
          box(dark,dx+i*1.09,y+1.86,dz+4.73,.94,1.32,.11);
          box(glass,dx+i*1.09,y+1.88,dz+4.80,.76,1.10,.05);
        }
        if(!mobile) box(zinc,dx+i*1.09+.55,y+1.65,dz+4.71,.052,2.84,.08);
      }
      for(let i=-3;i<=3;i++) {
        box(dark,dx-6.79,y+1.92,dz+i*1.14,.12,1.15,.94);
        box(glass,dx-6.86,y+1.92,dz+i*1.14,.04,.98,.79);
      }
    }
    box(steel,-6.85,h+3.3,0,2.38,.2,11);
    b.rail(-8,h+3.4,-5.4,0,10.8);
    b.rail(-8,h+3.4,5.4,15.5,0);
    box(steel,0,h+3.3,4.65,16,.2,1.64);
    b.ladder(1.17,h,5.74,3.4);
    b.ladder(1.17,h+3.4,4.01,3.25);
    for(const i of [-1,1]){
      box(zinc,4+i*1.25,h+7.39,0,2.29,1.48,3.45);
      for(let k=0;k<6;k++) box(dark,4+i*1.25,h+6.94+k*.18,1.75,1.88,.10,.09);
    }
    // 外露回水管，卡箍与支架沿走向布置。
    for(let i=0;i<3;i++){
      const dx=4+i*.83, dz=6+i*.51;
      b.path(i===1?oxide:zinc,.205,[[dx,h+2,4.6],[dx,h+2,dz-.4],[dx,h+1.62,dz],[dx,h+.82,dz],
        [dx,h+.44,dz+.42],[dx,h+.44,8.4],[dx,h,8.83],[dx,-3,8.83]]);
      for(let y=1;y<h;y+=2.75) rod(dark,[dx,y,8.83],[dx,y+.16,8.83],.27);
    }
    for(let y=1;y<h;y+=2.75) box(steel,4.8,y,8.15,2.9,.17,1.45);
    // 收分式天线塔，平台上方保留转动净空。
    const top=h+25;
    const foot=(j,s,t)=>[-2.8+s*(1.55-j*.13),h+6.7+j*1.8,-1+t*(1.55-j*.13)];
    for(const s of [-1,1])for(const t of [-1,1]){
      rod(steel,foot(0,s,t),foot(10,s,t),.165);
      for(let j=0;j<10;j++){
        const col=j===7||j===8?oxide:zinc;
        rod(col,foot(j,s,t),foot(j+1,-s,t),.087,true);
        if(!mobile) rod(col,foot(j,s,t),foot(j+1,s,-t),.081,true);
      }
    }
    box(dark,-2.8,top-.17,-1,3.3,.42,3.3);
    b.rail(-4.38,top,.54,3.16,0);
    b.ladder(-2.8,h+6.7,.75,18.3);
    rod(zinc,[-2.8,top,-1],[-2.8,top+1.48,-1],.43);
    for(const dx of [3.2,5.2]) {
      rod(dark,[dx,h+6.6,-3],[dx,h+14,-3],.088);
      rod(ivory,[dx,h+14,-3],[dx,h+19+dx,-3],.049);
      box(oxide,dx,h+11,-3,.18,.89,.18);
    }
    b.finish(x,0,z);
    const radar=batch('Offshore / radar');
    radar.box(ivory,0,0,0,7.3,.61,.45);
    radar.box(steel,0,-.37,0,4.4,.15,.38);
    radar.box(dark,0,-.48,0,.94,.73,.82);
    return radar.finish(x-2.8,top+1.89,z-1);
  }

  function buildTender(){
    const b=batch('Offshore / service vessel');
    const {box,rod}=b;
    // 按横剖面放样出收窄的艏部、外飘舷侧和水线下的船底。
    const hull=new THREE.BufferGeometry(), pos=[], idx=[];
    const sections=[[-11,2.5,1.84],[-7,3.1,2],[5,3,2.22],[9,2,2.98],[12,.085,3.65]];
    for(const [x,w,h] of sections) pos.push(x,h,-w,x,h,w,x,-2.4,w*.62,x,-2.4,-w*.62);
    for(let i=0;i<16;i++){
      const j=i%4===3?i-3:i+1;
      idx.push(i,j,i+4,j,j+4,i+4);
    }
    idx.push(0,3,2,0,2,1,16,17,18,16,18,19);
    hull.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
    hull.setIndex(idx); hull.computeVertexNormals();
    b.part(hull,oxide,0,0,0,1,1,1);
    box(dark,-2,2.07,0,17,.34,6.18);
    box(ivory,3,3.52,0,6,2.9,5.28);
    box(steel,3,5,0,7,.32,6);
    box(glass,3,5.88,0,5.5,1.6,4.9);
    box(ivory,3,6.76,0,6.2,.26,5.48);
    for(const s of [-1,1]){
      b.rail(-10,2.23,s*2.95,15,0,zinc);
      for(let i=0;i<=5;i++) box(ivory,.25+i*1.1,5.88,s*2.47,.11,1.71,.1);
      for(let i=-9;i<6;i+=3) b.part(tire,rubber,i,1.51,s*3.18,.51,.51,.51);
      rod(cable,[2,10,0],[-5,2.19,s*2.5],.034);
    }
    box(steel,-6,3.26,0,5,2.08,2.8);
    for(let i=-8;i<=-4;i++) box(zinc,i,3.3,1.42,.065,1.97,.06);
    rod(ivory,[2,6.8,0],[2,11.82,0],.11);
    box(dark,2,9.6,0,3.6,.16,.24);
    box(paint,-.58,5.17,-1.9,.97,3.6,1.24);
    const boat=b.finish(north.x-north.r-23,0,north.z+12);
    boat.castShadow=false;
    return boat;
  }

  const hook=buildCrane(), radar=buildLab(), boat=buildTender();
  hook.castShadow=radar.castShadow=false;
  cube.dispose(); tube.dispose(); tire.dispose();
  return {update(time) {
    hook.rotation.z=.041*Math.sin(time*.86)+.019*Math.sin(time*1.4);
    radar.rotation.y=time*.64;
    boat.position.y=-.32+.28*Math.sin(time*.93);
    boat.rotation.set(-.13+.043*Math.sin(time*1.23),-.54,.024*Math.cos(time*.83),'YXZ');
  }};
}
