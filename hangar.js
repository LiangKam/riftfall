import * as THREE from './three.module.js';
import { RGBELoader } from './RGBELoader.js';

const vec=(...args)=>new THREE.Vector3(...args);
const pi=Math.PI;
const layout=[
 [-5.7,5.1,3.5,2.25,2.55], [5.55,6.3,3.6,1.85,2.65],
 [-6.2,-7.8,3.65,1.88,2.3],[6,-8.35,3.25,2.3,2.4],
 [-9.35,-.9,2,1.5,3],[9.3,.25,2.1,1.7,2.65],
 [-.95,-2.45,3.15,1.29,1.8]
];
export const covers=layout.map(([x,z,w,h,d])=>new THREE.Box3(vec(x-w/2,0,z-d/2),vec(x+w/2,h,z+d/2)));

export async function buildHangar(world,renderer,graphics){
 const loader=new THREE.TextureLoader();
 const load=async(name,srgb=false)=>{
  const texture=await loader.loadAsync(name+'.jpg');
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  if(srgb)texture.colorSpace=THREE.SRGBColorSpace;
  texture.anisotropy=Math.min(graphics.mobile?2:8,renderer.capabilities.getMaxAnisotropy());
  return texture;
 };
 async function surface(name,suffix=''){
  const [map,normalMap,arm]=await Promise.all([load(name+suffix,true),load(name+'_nor_gl_1k'),load(name+'_arm_1k')]);
  return {map,normalMap,roughnessMap:arm,aoMap:arm,aoMapIntensity:.9};
 }
 const [floor,concrete,rust,metal,shutter,sky]=await Promise.all([
  surface('concrete_floor_02'),surface('concrete_wall_004'),surface('rusty_metal_02'),
  surface('metal_plate_02','_diff_1k'),surface('painted_metal_shutter','_diff_1k'),
  new RGBELoader().loadAsync('empty_warehouse_01_1k.hdr')
 ]);
 sky.mapping=THREE.EquirectangularReflectionMapping;
 world.environment=sky;
 world.environmentIntensity=.63;
 world.background=new THREE.Color(1.8,2.3,2.55);
 world.add(new THREE.HemisphereLight(0xb3ddff,0x574849,.47));
 const sun=new THREE.DirectionalLight(0xffcf8c,8.5);
 sun.position.set(-14.4,30,-21.9);
 sun.castShadow=true;
 sun.shadow.mapSize.setScalar(graphics.mobile?1536:3072);
 Object.assign(sun.shadow.camera,{left:-22,right:22,bottom:-23,top:23,near:.5,far:76});
 sun.shadow.bias=-.00011;
 sun.shadow.normalBias=.021;
 world.add(sun);
 const skyFill=new THREE.DirectionalLight(0x90d4ff,.75);
 skyFill.position.set(3,8,5);world.add(skyFill);
 // 承重结构与掩体静止，主光阴影只绘制一次。
 renderer.shadowMap.autoUpdate=false;
 renderer.shadowMap.needsUpdate=true;

 const pbr=(color,metalness,roughness,maps={})=>new THREE.MeshStandardMaterial({color,metalness,roughness,...maps});
 const glow=(color,intensity)=>new THREE.MeshBasicMaterial({color:new THREE.Color(color).multiplyScalar(intensity)});
 const wall=pbr(0x879193,.04,1,concrete), aged=pbr(0x949e9f,.5,.81,rust);
 const plate=pbr(0x657478,.6,.78,metal), orange=pbr(0xff8324,.34,.64,metal);
 const cladding=pbr(0x32424d,.48,.81,shutter);
 const beam=pbr(0x303c43,.71,.55), black=pbr(0x11181c,.42,.58), trim=pbr(0x89949a,.76,.38);
 const yellow=pbr(0xf0a12e,.3,.59), chalk=pbr(0xe4dfca,.12,.85);
 const ice=glow(0x73ebff,3.2), amber=glow(0xff561e,6), white=glow(0xcbf2ff,3.6);
 const walkway=glow(0xcbf2ff,3.6),alarm=new THREE.Color(0xff4310).multiplyScalar(5);
 const gateLight=new THREE.PointLight(0xff641b,24,9);
 gateLight.position.set(0,3.8,-14.4);world.add(gateLight);
 const batches=new Map();
 const cuboid=new THREE.BoxGeometry(),tube=new THREE.CylinderGeometry(1,1,1,16);
 const transform=new THREE.Object3D();
 // 按材质合并静态几何，同时保留米制 UV。管线、螺栓、百叶等不会逐件发起绘制。
 function form(geo,pos,size,mat,rot=[0,0,0],tile=3.5){
  if(!batches.has(mat))batches.set(mat,{vertices:[],normals:[],uv:[],indices:[]});
  const {vertices,normals,uv,indices}=batches.get(mat);
  const attrs=geo.attributes,offset=vertices.length/3;
  transform.position.set(...pos);transform.scale.set(...size);transform.rotation.set(...rot);transform.updateMatrix();
  const normalMatrix=new THREE.Matrix3().getNormalMatrix(transform.matrix);
  const point=vec();
  for(let i=0;i<attrs.position.count;i++){
   point.fromBufferAttribute(attrs.position,i).applyMatrix4(transform.matrix);vertices.push(point.x,point.y,point.z);
   point.fromBufferAttribute(attrs.normal,i).applyMatrix3(normalMatrix).normalize();normals.push(point.x,point.y,point.z);
   const face=Math.floor(i/8),base=geo===cuboid;
   uv.push(attrs.uv.getX(i)*(base?size[face===0?2:0]:Math.PI*size[0]*2)/tile,
     attrs.uv.getY(i)*size[base&&face===1?2:1]/tile);
  }
  for(const index of geo.index.array)indices.push(offset+index);
 }
 const box=(pos,size,mat,rot,tile)=>form(cuboid,pos,size,mat,rot,tile);
 const pipe=(pos,r,len,mat,axis='z')=>form(tube,pos,[r,len,r],mat,axis==='z'?[pi/2,0,0]:axis==='x'?[0,0,pi/2]:[0,0,0]);
 function commit(){
  for(const [mat,attrs] of batches){
   const geometry=new THREE.BufferGeometry();
   geometry.setAttribute('position',new THREE.Float32BufferAttribute(attrs.vertices,3));
   geometry.setAttribute('normal',new THREE.Float32BufferAttribute(attrs.normals,3));
   geometry.setAttribute('uv',new THREE.Float32BufferAttribute(attrs.uv,2));
   geometry.setIndex(attrs.indices);
   const object=new THREE.Mesh(geometry,mat);
   object.castShadow=object.receiveShadow=!mat.isMeshBasicMaterial;world.add(object);
  }
  batches.clear();
 }
 function mesh(geometry,mat,pos,rot=[0,0,0]){
  const item=new THREE.Mesh(geometry,mat);
  item.position.set(...pos);item.rotation.set(...rot);world.add(item);return item;
 }
 const canvas=(width,height)=>{const el=document.createElement('canvas');el.width=width;el.height=height;return el.getContext('2d')};
 let seed=747;
 const rand=()=>{seed=seed*16807%2147483647;return seed/2147483647};
 const signs=new Map();
 function stencil(text,pos,width,height,angle=0,color='#e1dfd6'){
  const key=text+color;
  if(!signs.has(key)){
   const ctx=canvas(1024,256);
   ctx.fillStyle=color;ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='900 226px Arial';
   ctx.translate(512,139);ctx.scale(985/ctx.measureText(text).width,1.32);ctx.fillText(text,0,0);
   ctx.resetTransform();ctx.globalCompositeOperation='destination-out';ctx.globalAlpha=.59;
   for(let i=0;i<4600;i++)ctx.fillRect(rand()*1024,rand()*256,1+rand()*5,rand()*4);
   const map=new THREE.CanvasTexture(ctx.canvas);map.colorSpace=THREE.SRGBColorSpace;
   signs.set(key,new THREE.MeshStandardMaterial({map,transparent:true,opacity:.87,depthWrite:false,roughness:.85}));
  }
  const decal=mesh(new THREE.PlaneGeometry(width,height),signs.get(key),pos,[0,angle,0]);decal.receiveShadow=true;
 }
 // 以俯视图烘焙接触阴影和磨损的车道漆，地面额外用反射相机与法线生成积水。
 const atlas=canvas(1560,2040);
 atlas.scale(60,60);atlas.translate(13,17);
 atlas.fillStyle='#ffffff';atlas.fillRect(-13,-17,26,34);
 for(const [x,z,w,h,d] of [...layout,[-12.5,0,1,10,34],[12.5,0,1,10,34],[0,-17,26,11,1],[0,17,26,11,1]]){
  for(const size of [68,24,6]){
   atlas.shadowBlur=size;atlas.shadowColor='#000e';atlas.fillStyle='#12171a';
   atlas.fillRect(x-w/2+.02,z-d/2+.02,w-.04,d-.04);
  }
 }
 atlas.shadowBlur=0;
 const wear=new THREE.CanvasTexture(atlas.canvas);
 const paint=canvas(1560,2040);paint.scale(60,60);paint.translate(13,17);
 for(const side of [-1,1]){
  paint.fillStyle='#d28e30';paint.fillRect(side*3.04,-16.5,.096,33);
  paint.fillStyle='#e6e4d8';paint.fillRect(side*2.83,-16.5,.026,33);
  for(let i=-16;i<17;i+=.72)paint.fillRect(side*3.04,i,side*(i%3<.5?.31:.14),.052);
  for(let i=-15;i<16;i+=5){
   paint.fillStyle='#d8963c';paint.fillRect(side*7.1,i,side*3.9,.076);
   paint.fillStyle='#bbbab4';paint.fillRect(side*7.25,i+.21,side*1.1,.043);
  }
 }
 for(let i=-15;i<16;i+=5){
  paint.fillStyle='#ede1ba';paint.font='900 .46px Arial';paint.fillText('S 07   //   '+String(i+16).padStart(2,'0'),-2.61,i);
  paint.fillRect(-2.63,i+.09,1.91,.037);
  paint.fillStyle='#e5a033';
  for(let j=0;j<12;j++)paint.fillRect(.8+j*.162,i,.092,.35);
 }
 paint.resetTransform();paint.globalCompositeOperation='destination-out';
 for(let i=0;i<81000;i++){paint.globalAlpha=rand();paint.fillRect(rand()*1560,rand()*2040,rand()*8,rand()*10)}
 const lane=new THREE.CanvasTexture(paint.canvas);lane.colorSpace=THREE.SRGBColorSpace;lane.anisotropy=8;
 const groundMat=pbr(0x849096,.09,.81,floor);
 groundMat.normalScale.set(.44,.44);
 const plane=new THREE.PlaneGeometry(26,34);
 const uv=plane.attributes.uv;
 for(let i=0;i<4;i++)uv.setXY(i,uv.getX(i)*26/5.5,uv.getY(i)*34/5.5);
 const reflection={value:1};
 groundMat.onBeforeCompile=shader=>{
  Object.assign(shader.uniforms,{reflection,mirrorImage:{value:graphics.mirror.texture},viewSize:{value:graphics.screen},wear:{value:wear},lanes:{value:lane}});
  shader.fragmentShader=`
  uniform sampler2D mirrorImage,wear,lanes;
  uniform vec2 viewSize;
  uniform float reflection;
  `+shader.fragmentShader.replace('#include <map_fragment>',`
   #include <map_fragment>
   vec2 chart=vMapUv*vec2(5.5/26.,5.5/34.);
   vec4 dye=texture2D(lanes,chart);
   diffuseColor.rgb=mix(diffuseColor.rgb,dye.rgb,dye.a*.76);
   float contact=texture2D(wear,chart).r;
   float water=1.-smoothstep(.14,.235,texture2D(map,vMapUv*.34+.31).r*.68+texture2D(map,vMapUv*.74).r*.32);
  `).replace('#include <opaque_fragment>',`
   vec2 screen=gl_FragCoord.xy/viewSize;
   vec2 bump=texture2D(normalMap,vMapUv).rg-.5;
   vec2 uvReflect=vec2(screen.x,1.-screen.y)+bump*mix(.076,.013,water);
   vec3 reflected=textureLod(mirrorImage,uvReflect,mix(2.4,.3,water)).rgb;
   float angle=1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.);
   float sheen=mix(.048,.45,water)*(.32+1.28*angle*angle)*reflection;
   outgoingLight=mix(outgoingLight*(1.-water*.34),min(reflected,vec3(6.)),sheen)*(.15+.85*contact);
   #include <opaque_fragment>
  `);
 };
 const ground=mesh(plane,groundMat,[0,0,0],[-pi/2,0,0]);ground.receiveShadow=true;

 const fans=[];
 function turbine(x,y,z,radius,angle){
  const hub=new THREE.Group();world.add(hub);hub.position.set(x,y,z);hub.rotation.y=angle;
  const piece=(geo,mat,depth)=>{
   const obj=new THREE.Mesh(geo,mat);obj.position.z=depth;hub.add(obj);return obj;
  };
  piece(new THREE.CircleGeometry(radius,64),black,0);
  const blades=piece(new THREE.BufferGeometry(),plate,.11);
  const verts=[];
  for(let i=0;i<14;i++){
   const theta=pi*i/7;
   const vertex=(r,offset,depth)=>[Math.cos(theta+offset)*radius*r,Math.sin(theta+offset)*radius*r,depth];
   const a=vertex(.14,0,0),b=vertex(.95,.22,.1),c=vertex(.95,.51,-.09),d=vertex(.14,.52,-.04);
   verts.push(...a,...b,...c,...c,...d,...a);
  }
  blades.geometry.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));blades.geometry.computeVertexNormals();
  fans.push(blades);
  piece(new THREE.CircleGeometry(radius*.19,32),beam,.22);
  for(const [r,thickness,mat] of [[1.025,.092,beam],[1.11,.018,trim],[.955,.016,amber],[.19,.032,trim],[.115,.014,black],[.81,.016,black],[.60,.016,black],[.37,.016,black]]){
   piece(new THREE.TorusGeometry(radius*r,thickness*radius,6,72),mat,.28);
  }
  for(let i=0;i<8;i++){
   const theta=i*pi/4;
   const strut=piece(new THREE.BoxGeometry(.079,radius*.84,.13),beam,.315);
   strut.rotation.z=theta;strut.position.x=-Math.sin(theta)*radius*.56;strut.position.y=Math.cos(theta)*radius*.56;
  }
 }
 function cable(start,end,sag,r=.038){
  const points=Array.from({length:13},(_,i)=>{
   const t=i/12,point=vec(...start).lerp(vec(...end),t);
   point.y-=Math.sin(pi*t)*sag;return point;
  });
  form(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),24,r,6,false),[0,0,0],[1,1,1],black);
 }
 function fence(x,y,z,len,axis){
  const along=axis==='x';
  for(const level of [.09,.55,1.04]){
   pipe([x,y+level,z],level===.09?.061:.033,len,level===1.04?yellow:beam,axis);
  }
  for(let i=-len/2;i<=len/2;i+=1.4)box([x+(along?i:0),y+.51,z+(along?0:i)],[.046,1.04,.046],beam);
 }
 // 货运隔离门、检修桥及冷却风机，远近视角均保留可辨认的区域号。
 for(const sign of [-1,1]){
  const yaw=sign===-1?0:pi;
  box([0,6.2,sign*17.3],[26,12.4,.9],wall);
  box([0,2.56,sign*16.74],[7.75,5.12,.26],cladding);
  box([0,5.26,sign*16.33],[9.4,.44,.94],aged);
  for(let i=0;i<34;i++)box([0,.1+i*.15,sign*16.59],[7.6,.021,.07],beam);
  for(const side of [-1,1]){
   box([side*4.08,2.58,sign*16.43],[.53,5.16,.78],plate);
   box([side*4.08,2.56,sign*16],[.3,5.12,.14],orange);
   box([side*3.75,2.4,sign*16.36],[.062,4.8,.12],amber);
   for(let i=0;i<10;i++)box([side*4.08,.25+i*.5,sign*15.92],[.3,.18,.025],black,[0,0,-side*.32]);
   box([side*2.06,4.9,sign*15.86],[3.2,.1,.23],white);
   box([side*8.5,4.9,sign*16.54],[6.6,9.8,.51],aged);
   box([side*8.5,2.75,sign*16.12],[5.95,4.25,.42],beam);
   for(let j=0;j<18;j++)box([side*8.5,.7+j*.23,sign*15.82],[5.74,.08,.33],plate,[.24,0,0]);
   turbine(side*8.42,7.95,sign*16.14,2.33,yaw);
   for(let i=0;i<3;i++)pipe([side*(4.79+i*.3),5.44,sign*16.18],.12,10.88,i===1?orange:beam,'y');
   for(const level of [1,3,6,8,10])box([side*5.1,level,sign*16],[1.15,.15,.26],trim);
   for(let j=0;j<4;j++){
    const x=side*(.6+j*1.01);
    box([x,9.46,sign*16.49],[.91,1.26,.22],j===2?plate:cladding);
    for(let k=0;k<7;k++)box([x,8.94+k*.16,sign*16.315],[.88,.045,.08],black);
   }
  }
  box([0,5.45,sign*15.57],[23,.18,1.7],beam);
  box([0,5.41,sign*14.7],[23,.24,.095],orange);
  fence(0,5.51,sign*14.81,22.4,'x');
  box([0,7.68,sign*16.5],[8.27,2.48,.36],wall);
  stencil(sign<0?'07':'04',[-2.44*sign*-1,7.66,sign*16.3],2.5,2.08,yaw);
  stencil('COOLING  //  BAY',[1* -sign,8.01,sign*16.3],3.64,.46,yaw);
  stencil('RESTRICTED ACCESS',[-sign,7.36,sign*16.3],3.6,.32,yaw,'#efa349');
  stencil('KEEP   CLEAR',[0,2.33,sign*16.51],3.96,.59,yaw);
  // 侧墙、步道、蒸汽管路
  box([sign*12.66,5.8,0],[.8,11.6,34],wall);
  box([sign*12.19,1.52,0],[.16,3.04,34],cladding);
  for(const height of [.24,2.98,3.2])box([sign*12.03,height,0],[.18,.11,34],height===2.98?orange:beam);
  for(let z=-15;z<=15;z+=5){
   box([sign*11.98,5.53,z],[.62,11.06,.82],wall);
   box([sign*11.62,4.37,z],[.14,8.74,.4],beam);
   box([sign*11.48,2.42,z],[.14,1.92,.29],black);
   box([sign*11.4,2.42,z],[.045,1.73,.125],ice);
   box([sign*10.72,4.13,z],[2.4,.18,.27],trim);
   box([sign*10.98,3.4,z],[1.8,.15,.18],beam,[0,0,-sign*.76]);
   box([sign*9.94,8.26,z],[4.54,.28,.31],beam,[0,0,-sign*.86]);
   if(z<15){
    const zc=z+2.5;
    box([sign*12.02,1.68,zc],[.27,2.46,3.4],aged);
    for(let j=0;j<13;j++)box([sign*11.85,.51+j*.188,zc],[.16,.12,3.33],beam);
    box([sign*10.18,4.105,zc],[.31,.126,3.04],black);
    box([sign*10.18,4.034,zc],[.24,.036,2.85],walkway);
    box([sign*11.98,8.7,zc],[.35,2.56,4.1],cladding);
    for(let j=0;j<9;j++)box([sign*11.77,8.7,zc-1.92+j*.48],[.08,2.52,.055],trim);
    if(z%10===0)stencil('BAY   07',[sign*11.76,8.74,zc],3,1.3,-sign*pi/2);
   }
  }
  box([sign*10.83,4.3,0],[2.34,.26,33],plate);
  box([sign*9.61,4.33,0],[.12,.31,33],beam);
  fence(sign*9.74,4.44,0,32,'z');
  for(let j=0;j<5;j++){
   const y=5+j*.51;
   pipe([sign*11.19,y,0],j===4?.32:.211,33,j===2?orange:plate);
   for(let z=-16;z<=16;z+=4)pipe([sign*11.19,y,z],j===4?.36:.247,.11,trim);
  }
  for(let q=0;q<3;q++)cable([sign*(8.2+q*.24),10,-15],[sign*(8.75+q*.26),9,5],2.5+q*.44,.058);
  box([sign*9.14,11.35,0],[7.43,.24,34.6],aged);
  for(let z=-15;z<=15;z+=5){
   box([sign*6.72,9.59,z],[4.26,.21,.52],black);
   box([sign*6.72,9.46,z],[3.97,.079,.23],white);
  }
  // 排水沟
  for(const x of [3.46,3.72])box([sign*x,.009,0],[.038,.017,33],trim);
  box([sign*3.59,.005,0],[.22,.01,33],black);
  for(let i=-16;i<16;i+=.1)box([sign*3.59,.014,i],[.22,.012,.032],beam);
 }
 for(let z=-15;z<=15;z+=5){
  for(const h of [9.83,11.17])box([0,h,z],[24.4,.19,.38],beam);
  for(let x=-12;x<12;x+=1.5)box([x+.75,10.5,z],[2.03,.134,.15],beam,[0,0,x%3===0?.73:-.73]);
  for(const side of [-1,1]){
   box([side*5.42,10.6,z],[.34,1.48,.56],plate);
   box([side*5.42,10.36,z],[.38,.19,.62],orange);
  }
 }
 for(let x=-5.4;x<5.5;x+=2.7)box([x,11.3,0],[.16,.29,34],beam);
 for(let i=0;i<3;i++)cable([-11,10,-10+i*.27],[10,10.1,-15+i*.27],2.15+i*.4,.045);
 cable([-10.5,9.7,4],[8.1,10.4,0],1.87);

 // 移动碰撞和遮挡射线都从上面的同一组实际包围盒构建。
 for(const [index,[x,z,w,h,d]] of layout.entries()){
  box([x,h*.5,z],[w-.15,h-.06,d-.14],index%2?plate:wall,undefined,2.1);
  for(const level of [.095,h-.085])box([x,level,z],[w,.17,d],beam);
  for(const side of [-1,1]){
   const front=z+side*(d*.5-.05);
   const pos=x+side*(w*.5-.075);
   box([pos,h*.5,z],[.1,h-.31,d*.82],cladding);
   box([pos,h-.3,z],[.12,.18,d*.8],orange);
   for(const sign of [-1,1]){
    const edge=x+sign*(w*.5-.15);
    box([edge,h*.5,front],[.235,h-.17,.1],aged);
    for(const level of [.24,h-.24]){
     box([edge,level,front],[.31,.22,.124],trim);
     pipe([edge,level,front+side*.066],.046,.024,black);
    }
   }
   box([x,h*.5-.03,front],[w-.66,h-.53,.07],plate,undefined,2.2);
   box([x,h-.33,front+side*.047],[w-.65,.175,.06],orange,undefined,1.6);
   box([x-.22*w*side,h-.32,front+side*.09],[w*.164,.068,.036],ice);
   for(let j=0;j<6;j++)box([x+w*.22*side,h*.23+j*.083,front+side*.05],[w*.177,.044,.045],black);
   stencil('0'+(index+1),[x-side*w*.178,h*.46,front+side*.045],w*.183,h*.32,side===1?0:pi);
   stencil('CRYO   //   HV',[x-side*w*.17,h*.24,front+side*.045],w*.213,h*.064,side===1?0:pi,'#efae5d');
   box([x,h-.011,z+side*d*.25],[w-.49,.036,.16],trim);
  }
 }
 commit();
 // 不透明网格之外的悬浮微尘，使用单个点云。
 const motes=new THREE.BufferGeometry();
 motes.setAttribute('position',new THREE.Float32BufferAttribute(Array.from({length:1650},()=>[(rand()-.5)*22,rand()*10,(rand()-.5)*30]).flat(),3));
 const dust=new THREE.Points(motes,new THREE.PointsMaterial({color:0xffdfaa,size:.012,transparent:true,opacity:.30,blending:THREE.AdditiveBlending,depthWrite:false}));
 world.add(dust);
 return {ground,update(time,emergency=false){
  const intensity=emergency?.74+.26*Math.sin(time*4):0;
  walkway.color.copy(white.color).lerp(alarm,intensity);
  gateLight.intensity=24+intensity*92;
  for(const [i,blade] of fans.entries())blade.rotation.z=time*(i%2?.66:-.78);
  dust.position.set(.55*Math.sin(time*.32),.45*Math.sin(time*.22),.44*Math.cos(time*.49));
  reflection.value=Number(graphics.reflect);
 }};
}
