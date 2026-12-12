import * as T from './three.module.js';
import {RGBELoader} from './RGBELoader.js';
import {createArchipelago} from './archipelago.js';

export const islands=[
 {x:0,z:46,y:6,r:12,name:'望潮台'},
 {x:-26,z:6,y:8,r:13,name:'风巢'},
 {x:26,z:3,y:10,r:13,name:'潮汐轮'},
 {x:0,z:-51,y:12,r:18,name:'天门'}
];
const pi=Math.PI,tau=2*pi,V=(...a)=>new T.Vector3(...a);
const glow=(hex,power)=>new T.MeshBasicMaterial({color:new T.Color(hex).multiplyScalar(power),fog:false});
export async function buildSea(scene,renderer,gfx){
 const world=new T.Group();scene.add(world);
 const loader=new T.TextureLoader();
 const tex=async(file,color=false)=>{
  const t=await loader.loadAsync(file+'.jpg');
  t.wrapS=t.wrapT=T.RepeatWrapping;t.anisotropy=gfx.mobile?2:6;
  if(color)t.colorSpace=T.SRGBColorSpace;
  return t;
 };
 const [sky,map,normalMap,roughnessMap,rust,stone,stoneNormal]=await Promise.all([
  new RGBELoader().loadAsync('industrial_sunset_puresky_2k.hdr'),tex('rock_face_03_diff_1k',true),
  tex('rock_face_03_nor_gl_1k'),tex('rock_face_03_arm_1k'),tex('rusty_metal_02',true),
  tex('concrete_floor_02',true),tex('concrete_floor_02_nor_gl_1k')
 ]);
 const rock={map,normalMap,roughnessMap};
 sky.mapping=T.EquirectangularReflectionMapping;
 sky.wrapS=T.RepeatWrapping;
 scene.environment=sky;scene.environmentIntensity=.54;
 scene.fog=new T.FogExp2(0x92b5c3,.00425);
 const sun=new T.DirectionalLight(0xffd49a,4.6);
 sun.position.set(-87,65,-110);sun.castShadow=true;
 sun.shadow.mapSize.setScalar(gfx.mobile?1536:3072);
 Object.assign(sun.shadow.camera,{left:-85,right:85,top:80,bottom:-80,near:1,far:270});
 sun.shadow.bias=-.00024;sun.shadow.normalBias=.052;scene.add(sun);
 renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=true;
 scene.add(new T.HemisphereLight(0xd8f6ff,0x577c81,1.27));
 const fill=new T.DirectionalLight(0x92ddff,1.22);fill.position.set(5,14,32);scene.add(fill);
 const uniforms={sky:{value:sky},time:{value:0},mirror:{value:gfx.mirror.texture},res:{value:gfx.screen},
   useMirror:{value:0},storm:{value:0},wave:{value:0},orbit:{value:0},noiseMap:{value:stoneNormal}};
 const atmosphere=`
  uniform float time,storm,wave;
  uniform sampler2D sky;
  varying vec3 pos;
  vec3 skyColor(vec3 ray){
   vec2 uv=vec2(atan(ray.z,ray.x)*.15915494+.922,asin(clamp(ray.y,-1.,1.))*.31831+.5);
   uv.y-=.029*(1.-smoothstep(.55,1.,uv.y));
   vec3 cloud=texture2D(sky,uv).rgb*.67;
   vec3 sunset=vec3(1.,.61,.29);
   float sun=max(dot(ray,normalize(vec3(-.48,.18,-1.))),.0);
   cloud*=mix(vec3(1.14,.91,.80),vec3(.72,.95,1.21),smoothstep(.06,.57,ray.y));
   cloud+=sunset*(pow(sun,72.)*.65+pow(sun,1700.)*4.);
   cloud=mix(cloud,cloud*vec3(.38,.43,.63)+vec3(.075,.012,.05),storm*.85);
   return min(cloud,vec3(18.));
  }`;
 // 射线与球体、倾斜环面求交。轨道天光使用和海面同一张 HDR 的云层。
 const space=`
  uniform float orbit;
  float hash21(vec2 p){
   vec3 v=fract(p.xyx*vec3(.1031,.1030,.0973));
   v+=dot(v,v.yzx+33.33);
   return fract((v.x+v.y)*v.z);
  }
  vec3 orbitalSky(vec3 d){
   vec3 sunDir=normalize(vec3(-.085,.24,-1.));
   float nearSun=max(dot(d,sunDir),0.);
   vec3 warm=vec3(1.,.47,.175);
   vec2 uv=d.xy/(1.24-d.z);
   vec3 field=vec3(.002,.005,.022);
   float band=abs(d.y-.35*d.x-.13);
   vec3 dust=texture2D(sky,vec2(.3+uv.x,.65+uv.y*.45)).rgb;
   field+=exp(-band*5.)*vec3(.16,.075,.27)*dust;
   for(int i=0;i<2;i++){
    vec2 p=uv*(i==0?89.:281.);
    float s=hash21(floor(p));
    vec2 offset=fract(p)-.2-.6*vec2(fract(s*27.),fract(s*63.));
    float st=exp(-dot(offset,offset)*(i==0?182.:38.))*step(.953,s);
    field+=st*mix(warm,vec3(.52,.74,1.),s*20.-19.)*(i==0?4.:1.6);
   }
   field+=warm*(pow(nearSun,16.)*.32+pow(nearSun,320.)*1.65+pow(nearSun,7000.)*16.);
   vec3 center=vec3(.57,-.18,-1.);
   float R=.605;
   float along=dot(center,d);
   float disc=along*along-dot(center,center)+R*R;
   float hit=1000.;
   if(along>0.){
    field+=exp(-abs(disc)*31.)*vec3(.065,.46,1.2)*(.27+nearSun);
    if(disc>0.){
     hit=along-sqrt(disc);
     vec3 n=(d*hit-center)/R;
     float facing=clamp(dot(-n,d),0.,1.);
     float exposure=dot(n,normalize(vec3(-.8,.56,-.51)));
     float day=smoothstep(-.28,.82,exposure);
     vec2 st=vec2(atan(n.z,n.x)*.31831+orbit*.005,asin(clamp(n.y,-1.,1.))*.26+.73);
     float gas=texture2D(sky,vec2(st.x,clamp(st.y,.54,.96))).g;
     float cloud=texture2D(sky,vec2(st.x*3.,.74+.21*sin(st.y*24.))).g;
     float storm=smoothstep(.15,.95,gas*.89+.25*cloud);
     vec3 surface=mix(vec3(.012,.069,.21),vec3(.91,.89,.84),storm);
     field=vec3(.003,.009,.028)+surface*(day*day+.014);
     field+=pow(1.-facing,3.)*vec3(.17,.67,1.45)*(.11+day*2.);
    }
   }
   vec3 axis=normalize(vec3(-.36,1.,.12));
   float denom=dot(d,axis);
   if(abs(denom)>.001){
    float dist=dot(center,axis)/denom;
    float r=length(d*dist-center);
    if(dist>0.&&dist<hit&&r>.735&&r<1.29){
     float strands=.67+.11*sin(752.*r)+.11*sin(191.*r)+.09*cos(45.*r);
     strands*=smoothstep(.735,.81,r)*(1.-smoothstep(1.16,1.29,r));
     strands*=smoothstep(.009,.016,abs(r-1.09))*smoothstep(.004,.009,abs(r-.93));
     field=mix(field,vec3(.85,.56,.34)*(1.15-.65*d.x),strands);
    }
   }
   return field;
  }`;
 const dome=new T.Mesh(new T.SphereGeometry(690,48,28),new T.ShaderMaterial({
  uniforms,side:T.BackSide,depthWrite:false,
  vertexShader:`varying vec3 pos;void main(){pos=position;gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.);}`,
  fragmentShader:atmosphere+space+`void main(){
   vec3 ray=normalize(pos);
   gl_FragColor=vec4(orbit>0.?orbitalSky(ray):skyColor(ray),1.);
  }`
 }));
 dome.frustumCulled=false;dome.renderOrder=-100;scene.add(dome);
 // 近处有真实几何起伏，远处用多层移动法线与平面反射保留高光。
 const water=new T.Mesh(new T.PlaneGeometry(1050,1050,gfx.mobile?132:262,gfx.mobile?132:262).rotateX(-pi/2),
  new T.ShaderMaterial({uniforms,
   vertexShader:`varying vec3 pos;uniform float time,wave;
    void main(){
     pos=position;
     pos.y+=.24*sin(pos.x*.22+pos.z*.26+time)+.22*cos(pos.z*.34-time*1.35);
     pos.y+=wave*2.*sin(.14*pos.z+time*2.);
     gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
    }`,
   fragmentShader:atmosphere+`
    uniform sampler2D noiseMap,mirror;
    uniform vec2 res;
    uniform float useMirror;
    void main(){
     vec3 delta=pos-cameraPosition;
     float dist=length(delta);
     vec3 dir=delta/dist;
     vec2 p=pos.xz;
     vec2 noise=texture2D(noiseMap,p*vec2(.032,.086)+time*vec2(.009,.023)).rg-.5;
     noise+=texture2D(noiseMap,p.yx*vec2(.15,.05)-time*.021).gr-.5;
     noise+=.64*(texture2D(noiseMap,p*.37+time*vec2(.036,.06)).rg-.5);
     vec2 chop=vec2(.048*cos(dot(p,vec2(.22,.26))+time),-.062*sin(.34*p.y-time*1.35));
     vec3 n=normalize(vec3(chop.x+noise.x*.68,1.,chop.y+noise.y*.78));
     vec3 ray=reflect(dir,n);
     vec2 uv=gl_FragCoord.xy/res;
     vec3 refl=skyColor(ray);
     if(useMirror>.5){
      vec2 coord=vec2(uv.x,1.-uv.y)+n.xz*.31;
      vec3 scene=textureLod(mirror,clamp(coord,.002,.998),1.12).rgb;
      refl=mix(scene,refl,.22);
     }
     float edge=1.-clamp(dot(-dir,n),.0,1.);
     float sun=pow(max(0.,dot(ray,normalize(vec3(-.48,.18,-1.)))),380.);
     float froth=0.;
     for(int i=0;i<4;i++){
      vec3 disk=i==0?vec3(0,46,12):i==1?vec3(-26,6,13):i==2?vec3(26,3,13):vec3(0,-51,18);
      float d=length(p-disk.xy)-disk.z;
      froth+=1.-smoothstep(-2.,4.,d+1.2*sin(time+d*1.4));
     }
     vec3 sea=mix(vec3(.006,.074,.10),vec3(.016,.29,.29),.50+.28*sin(p.x*.15+p.y*.12)+.22*sin(p.y*.34));
     vec3 color=mix(sea,refl,.16+.7*pow(edge,3.))+sun*vec3(2.6,1.65,.7);
     color+=froth*vec3(.52,.85,.82)*smoothstep(-.21,.32,noise.x+noise.y);
     color=mix(color,vec3(.34,.47,.54),smoothstep(56.,410.,dist)*.7);
     gl_FragColor=vec4(color,1.);
    }`
  }));
 world.add(water);
 const cliffs=createArchipelago(world,rock,gfx.mobile);
 const pbr=(color,metalness=.35,roughness=.59,extra={})=>new T.MeshStandardMaterial({color,metalness,roughness,...extra});
 const ivory=pbr(0xf6e8c8,.32,.56),bronze=pbr(0xb77439,.66,.36),slate=pbr(0x273543,.56,.4),
  seam=pbr(0x0b1822,.36,.51), worn=pbr(0xb99d82,.46,.66,{map:rust}),coral=pbr(0xc54418),
  lava=pbr(0x73898b,.04,.97,rock),turquoise=glow(0x44efff,3.8),gold=glow(0xff7932,4);
 const add=(parent,geo,material,x,y,z)=>{
  const o=new T.Mesh(geo,material);o.position.set(x,y,z);parent.add(o);return o;
 };
 let seed=9531;const random=()=>{seed=seed*16807%2147483647;return seed/2147483647};
 const boxGeo=new T.BoxGeometry(),batches=new Map(),stamp=new T.Object3D();
 // 石阶、遗迹嵌片和星门碎块共用实例，动态结构使用各自的父节点。
 function box(root,mat,x,y,z,w,h,d,rx=0,ry=0,rz=0){
  let group=batches.get(root);
  if(!group)batches.set(root,group=new Map());
  if(!group.has(mat))group.set(mat,[]);
  stamp.position.set(x,y,z);stamp.scale.set(w,h,d);stamp.rotation.set(rx,ry,rz);stamp.updateMatrix();
  group.get(mat).push(stamp.matrix.clone());
 }
 function commit(){
  for(const [root,mats] of batches)for(const [mat,items] of mats){
   const mesh=new T.InstancedMesh(boxGeo,mat,items.length);
   items.forEach((m,i)=>mesh.setMatrixAt(i,m));
   mesh.castShadow=mesh.receiveShadow=root===world&&!mat.isMeshBasicMaterial;
   root.add(mesh);
  }
  batches.clear();
 }
 function ring(root,r,t,mat,x,y,z,horizontal=false){
  const o=add(root,new T.TorusGeometry(r,t,6,96),mat,x,y,z);
  if(horizontal)o.rotation.x=-pi/2;
  return o;
 }
 const arch=new T.Group();world.add(arch);
 arch.position.set(0,61,-181);arch.rotation.set(.13,-.26,-.22);
 const arcs=[new T.Group(),new T.Group(),new T.Group()];arch.add(...arcs);
 for(const [k,r] of [50,56,62].entries()){
  const group=arcs[k];
  ring(group,r,.46,k===0?turquoise:bronze,0,0,0);
  ring(group,r+.92,.23,k===1?gold:ivory,0,0,-1);
  for(let i=0;i<96;i++){
   const a=i*tau/96;
   if(k===2&&(i%12>8||i<8))continue;
   const split=random()>.87?3:0;
   const fragment=(rad,z,w,h,d,mat)=>box(group,mat,Math.cos(a)*rad,Math.sin(a)*rad,z,w,h,d,0,0,a);
   fragment(r+split,-2,k===2?5:3.6,r*.061,6,k===1?slate:ivory);
   fragment(r+split,1.35,1.6,r*.047,1,i%5?bronze:gold);
   if(i%6===0){
    fragment(r+split+1,3.5,6.4,1.62,6,seam);
    fragment(r+split,6.6,5.6,.47,1,k===0?turquoise:gold);
   }
  }
 }
 // 裂隙是一张有深度的旋转吸积盘，两个视角看到的潮汐纹理会持续变化。
 const vortex=add(arch,new T.CircleGeometry(50,96),new T.ShaderMaterial({
  uniforms,side:T.DoubleSide,transparent:false,depthWrite:true,
  vertexShader:`varying vec2 v;void main(){v=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:`varying vec2 v;uniform sampler2D noiseMap;uniform float time,storm,wave;
   void main(){
    float r=length(v);
    float a=atan(v.y,v.x);
    vec2 uv=vec2(a*.95493-r*3.+time*.12,r*1.32-time*.044);
    float n=texture2D(noiseMap,uv).r+.35*texture2D(noiseMap,uv*2.).g;
    float shade=smoothstep(.25,.99,r)*(.245+n+.22*sin(160.*r+24.*n+time*1.6+sin(6.*a)*1.7));
    vec3 tint=mix(vec3(.005,.41,.83),vec3(1.6,.19,.04),storm);
    vec3 color=vec3(.004,.012,.031)+tint*pow(shade,4.);
    float horizon=.47+.005*sin(a*7.+time*1.9);
    color+=tint*.009/(.003+abs(r-horizon))*smoothstep(.35,.68,n);
    color*=smoothstep(horizon-.04,horizon+.004,r)+.06; color+=vec3(.016,.023,.04);
    color+=pow(max(0.,1.-abs(v.y-.09*sin(5.*v.x))*4.),12.)*vec3(1.8,.64,.19)*smoothstep(.35,.5,abs(v.x));
    gl_FragColor=vec4(color+wave*vec3(.3,1.2,1.4),.94);
   }`
 }),0,0,-3);
 const wreckage=new T.Group();arch.add(wreckage);
 for(let i=0;i<410;i++){
  const a=random()*tau,r=63+random()**2*60,s=.08+random()**4*3;
  box(wreckage,i%5===0?bronze:slate,Math.cos(a)*r,Math.sin(a)*r,(random()-.5)*65,s,s*(.5+random()),s*2,random()*5,a,random()*5);
 }

 const cloth=[],lights=[],grass=[];
 const deckMap=stone.clone(),deckBump=stoneNormal.clone();
 for(const t of [deckMap,deckBump])t.repeat.set(5,5);
 const decking=pbr(0xe1d1b7,.14,.66,{map:deckMap,normalMap:deckBump});
 const darkDeck=pbr(0x677479,.17,.75,{map:deckMap,normalMap:deckBump});
 const redFlag=new T.MeshStandardMaterial({color:0xf34b11,side:T.DoubleSide,roughness:.73});
 const sail=new T.PlaneGeometry(2.1,7.5,6,22);sail.translate(0,-3.75,0);
 function flag(x,y,z,height,angle){
  const h=new T.Group();h.position.set(x,y,z);h.rotation.y=angle;world.add(h);
  box(world,slate,x,y+height/2,z,.17,height,.17);
  box(h,bronze,.9,height,0,3,.14,.24);
  const shade=add(h,sail.clone(),redFlag,1.12,height,0);
  shade.scale.y=height/9;cloth.push(shade);
 }
 const launchers=[];
 for(const [index,site] of islands.entries()){
  const {x,y,z,r}=site;
  for(const [level,radius,scale,mat] of [[-y*.5-1.5,r*.88,y+1,worn],[-2.65,r-.22,2.4,worn],[-1.52,r,1.28,slate],[-.61,r+.1,.65,bronze],[-.19,r,.38,decking]]){
   const o=add(world,new T.CylinderGeometry(radius,radius*.984,scale,64),mat,x,y+level,z);
   o.castShadow=o.receiveShadow=true;
  }
  const hub=add(world,new T.CylinderGeometry(r*.54,r*.54,.12,64),darkDeck,x,y-.05,z);
  hub.receiveShadow=true;
  for(const [factor,thickness,mat] of [[.54,.061,bronze],[.58,.023,turquoise],[.60,.032,slate],[.14,.056,ivory],[.94,.064,bronze],[.99,.035,turquoise]]){
   ring(world,r*factor,thickness,mat,x,y+.019,z,true);
  }
  for(let i=0;i<48;i++){
   const a=i*tau/48;
   const piece=(angle,radius,y0,width,height,depth,mat,lean=0)=>{
    box(world,mat,x+radius*Math.sin(angle),y+y0,z+radius*Math.cos(angle),width,height,depth,0,angle,lean);
   };
   piece(a,r*.77,.012,.035,.026,r*.33,seam);
   piece(a,r*.625,.02,i%3?.045:.16,.03,.45,bronze);
   piece(a,r-.22,-1.16,1.27,1.44,1.3,i%3===0?bronze:ivory);
   piece(a,r+.49,-1.12,.7,.155,.07,i%4?slate:turquoise);
   if(i%4===0){
    piece(a,r+.35,-2.35,.62,5.12,.57,slate);
    piece(a,r+.34,.38,.7,.64,.7,ivory);
    piece(a,r+.34,.72,.52,.1,.5,gold);
   }
   if(Math.cos(a)>.52||Math.abs(Math.sin(a))>.92){
    const height=-1.7+random()**2*1.45;
    if(i%3===0)piece(a,r+.4,(height-y)*.5,1.86,height+y+1,1.9,random()>.55?lava:worn,(random()-.5)*.19);
    if(i%11===0&&i!==0)flag(x+(r+1)*Math.sin(a),y,z+(r+1)*Math.cos(a),8+random()*4,a*.38);
    const tufts=gfx.mobile?30:61;
    for(let j=0;j<tufts;j++){
     const angle=a+random()*.13,radius=r-.15-random()**2*2.95;
     const gx=x+Math.sin(angle)*radius,gz=z+Math.cos(angle)*radius;
     const ht=.18+random()*.88,w=.035+random()*.063;
     grass.push(gx-w,y,gz,gx+w,y,gz+.02,gx+.27+random()*.18,y+ht,gz+random()*.15);
    }
   }
  }
  const station=new T.Group();station.position.set(x,y,z);world.add(station);launchers.push(station);
  const disk=ring(station,r*.73,.07,turquoise,0,.048,0,true);lights.push(disk);
  if(index===0||index===3){
   for(const side of [-1,1]){
    const px=x+side*(r-.12),pz=z-1.5;
    box(world,slate,px,y+3.65,pz,1.8,8.8,2,0,0,-side*.2);
    box(world,ivory,px+side*.1,y+3.55,pz,1.5,10,1.6,0,0,-side*.2);
    box(world,bronze,px-.67*side,y+3.82,pz+1.03,.24,8.9,.16,0,0,-side*.2);
    box(world,gold,px-.84*side,y+3.25,pz+1.15,.068,6,.1,0,0,-side*.2);
    flag(px+side*1.4,y,pz+.38,10.5,side*.26);
   }
  }
 }
 const grassGeo=new T.BufferGeometry();
 grassGeo.setAttribute('position',new T.Float32BufferAttribute(grass,3));
 const colors=[];
 for(let i=0;i<grass.length;i+=9){
  const c=random();
  colors.push(.03,.067,.021,.08,.083,.02,.32+c*.64,.38+c*.19,.068);
 }
 grassGeo.setAttribute('color',new T.Float32BufferAttribute(colors,3));grassGeo.computeVertexNormals();
 const grasses=new T.MeshBasicMaterial({side:T.DoubleSide,vertexColors:true});
 grasses.onBeforeCompile=shader=>{
  shader.uniforms.wind=uniforms.time;
  shader.vertexShader='uniform float wind;\n'+shader.vertexShader.replace('#include <begin_vertex>',
   '#include <begin_vertex>\n transformed.x+=color.r*.22*sin(wind*2.3+position.x*.95+position.z*.62);');
 };
 add(world,grassGeo,grasses,0,0,0);
 // 海中露出的断桥与被风拉弯的长幡。
 for(const [a,b] of [[0,1],[0,2],[1,2],[1,3],[2,3]]){
  const p=islands[a],q=islands[b];
  for(let i=0;i<6;i++){
   const f=.32+i*.072,x=p.x+(q.x-p.x)*f,z=p.z+(q.z-p.z)*f;
   const y=1+random()*3.4;
   box(world,worn,x,y/2,z,2.5,y,2.5,0,i,.12);
   box(world,slate,x,y,z,3.1,.7,3.1,0,i,.12);
   if(i===2||i===4)box(world,turquoise,x,y+.53,z,.55,.44,.55);
  }
 }
 // 小群海鸟提供远近参照。
 const birds=new T.InstancedMesh(new T.ConeGeometry(.15,1.15,3),seam,64);world.add(birds);
 commit();
 function update(time,storm,wave,orbit=0){
  uniforms.orbit.value=orbit;
  world.visible=orbit<=0;
  sun.intensity=orbit>0?2.7:4.6-storm*2;
  fill.intensity=orbit>0?.22:1.22;
  scene.environmentIntensity=orbit>0?.19:.54;
  if(orbit>0)return;
  uniforms.time.value=time;uniforms.storm.value=storm;uniforms.wave.value=wave;
  uniforms.useMirror.value=Number(gfx.reflect);
  cliffs.update(time);
  arch.rotation.z=-.24+Math.sin(time*.075)*.043;
  arcs.forEach((o,i)=>o.rotation.z=time*[.026,-.037,.022][i]);
  wreckage.rotation.z=-time*.017;wreckage.scale.setScalar(1+wave*.33);
  vortex.position.z=-3+wave*4;
  for(const [i,mesh] of cloth.entries()){
   const pos=mesh.geometry.attributes.position;
   for(let j=0;j<pos.count;j++){
    const y=sail.attributes.position.getY(j),x=sail.attributes.position.getX(j),f=-y/7.5;
    pos.setX(j,x+f*(2.48+.56*Math.sin(time*2.8+i+y*.9)));
    pos.setY(j,y*.86+f*.26*Math.sin(i+time*3+x+y*.84));
    pos.setZ(j,f*(1.19+.64*Math.sin(i+time*3.6+y*1.2+x)));
   }
   pos.needsUpdate=true;mesh.geometry.computeVertexNormals();
  }
  for(let i=0;i<32;i++){
   const t=time*.083+i*.044+(i>15?pi:0),z=-72+25*Math.sin(t*1.9)+Math.sin(i*16)*6;
   const x=66*Math.cos(t)+Math.sin(i*35)*4,y=24+9*Math.cos(t*4.1)+Math.cos(i*76)*3;
   for(const s of [-1,1]){
    const flap=.42*Math.sin(time*4.2+i*1.5)+.23;
    stamp.position.set(x+.39*s,y+.38*Math.sin(flap),z);stamp.scale.set(.75,1,1);
    stamp.rotation.set(.03,0,s*(pi/2+flap));stamp.updateMatrix();
    birds.setMatrixAt(i*2+(s+1)/2,stamp.matrix);
   }
  }
  birds.instanceMatrix.needsUpdate=true;
 }
 return {water,update,arch,lights};
}
