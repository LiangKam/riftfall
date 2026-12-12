import {buildCoast,detailMaps} from './coast.js';
import {createOffshore} from './offshore.js';
import {buildDecks} from './decks.js';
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
 // 网页首屏仅等待小纹理。电脑进入菜单后后台换上高精度资源，慢网也可以先玩。
 const stream=!gfx.mobile&&location.protocol!=='file:';
 const compact=gfx.mobile||stream;
 const upgrades=[];
 const tex=async(file,color=false)=>{
  const t=await loader.loadAsync(file+(compact?'-small.webp':'.jpg'));
  t.wrapS=t.wrapT=T.RepeatWrapping;t.anisotropy=gfx.mobile?2:6;
  if(stream)upgrades.push([file,t]);
  if(color)t.colorSpace=T.SRGBColorSpace;
  return t;
 };
 const [sky,map,normalMap,roughnessMap,rust,stone,stoneNormal,loadedDetail,coast]=await Promise.all([
  new RGBELoader().loadAsync(compact?'overcast_soil_puresky_1k.hdr':'overcast_soil_puresky_2k.hdr'),tex('rock_face_03_diff_1k',true),
  tex('rock_face_03_nor_gl_1k'),tex('rock_face_03_arm_1k'),tex('rusty_metal_02',true),
  tex('concrete_floor_02',true),tex('concrete_floor_02_nor_gl_1k'),compact?null:detailMaps(),buildCoast(world,gfx.mobile,stream)
 ]);
 const rock={map,normalMap,roughnessMap};
 const detail=stream?{map:map.clone(),normalMap:normalMap.clone(),roughnessMap:roughnessMap.clone()}:loadedDetail;
 sky.mapping=T.EquirectangularReflectionMapping;
 sky.wrapS=T.RepeatWrapping;
 scene.environment=sky;scene.environmentIntensity=.54;
 scene.fog=new T.FogExp2(0x86949a,.0062);
 const sun=new T.DirectionalLight(0xffe3c5,2.7);
 sun.position.set(-87,65,-110);sun.castShadow=true;
 sun.shadow.mapSize.setScalar(gfx.mobile?1024:3072);
 Object.assign(sun.shadow.camera,{left:-85,right:85,top:80,bottom:-80,near:1,far:270});
 sun.shadow.bias=-.00024;sun.shadow.normalBias=.052;scene.add(sun);
 renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=true;
 scene.add(new T.HemisphereLight(0xc1d3de,0x535559,.92));
 const fill=new T.DirectionalLight(0xc0d5e1,.62);fill.position.set(5,14,32);scene.add(fill);
 const uniforms={sky:{value:sky},time:{value:0},flash:{value:0},mirror:{value:gfx.mirror.texture},res:{value:gfx.screen},
   useMirror:{value:0},storm:{value:0},wave:{value:0},orbit:{value:0},noiseMap:{value:stoneNormal}};
 const atmosphere=`
  uniform float time,storm,wave,flash;
  uniform sampler2D sky;
  varying vec3 pos;
  vec3 skyColor(vec3 ray){
   vec2 uv=vec2(atan(ray.z,ray.x)*.15915494+.715+time*.0007,asin(clamp(ray.y,-1.,1.))*.31831+.5);
   uv.y=clamp(uv.y+.013,.503,.998);
   vec3 cloud=texture2D(sky,uv).rgb;
   float source=max(dot(ray,normalize(vec3(-.55,.17,-1.))),0.);
   float altitude=smoothstep(.04,.54,ray.y);
   cloud=pow(max(cloud,vec3(.01)),vec3(1.48))*mix(vec3(.65,.78,.86),vec3(.16,.21,.28),altitude);
   cloud+=vec3(1.,.82,.59)*(pow(source,24.)*.79+pow(source,700.)*1.2);
   cloud*=mix(vec3(1.),vec3(.48,.56,.64),storm);
   return min(cloud+flash*vec3(.51,.68,.8)*pow(max(0.,dot(ray,normalize(vec3(.6,.3,-1.)))),6.),vec3(18.));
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
 dome.frustumCulled=false;dome.renderOrder=990;scene.add(dome);
 // 近处有真实几何起伏，远处用多层移动法线与平面反射保留高光。
 // 把水面网格密度集中在主航道，海平线附近的起伏交给法线。
 const oceanMesh=new T.PlaneGeometry(580,580,gfx.mobile?104:260,gfx.mobile?104:260).rotateX(-pi/2);
 const waterVertices=oceanMesh.attributes.position;
 const focus=t=>t*(.32+.68*(t/290)**2);
 for(let j=0;j<waterVertices.count;j++)waterVertices.setXYZ(j,focus(waterVertices.getX(j)),0,focus(waterVertices.getZ(j)));
 const water=new T.Mesh(oceanMesh,
  new T.ShaderMaterial({uniforms,
   vertexShader:`varying vec3 pos;uniform float time,wave;
    void main(){
     pos=position;
     pos.y+=.56*sin(pos.x*.27+pos.z*.24+time*1.78)+.38*cos(pos.z*.53-time*2.);
     pos.y+=.21*sin(pos.x*.65-pos.z*.34+time*2.44);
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
     float a=.27*p.x+.24*p.y+time*1.78,b=p.y*.53-time*2.,c=p.x*.65-p.y*.34+time*2.44;
     vec2 slope=vec2(.151,.134)*cos(a)+vec2(0.,-.201)*sin(b)+vec2(.137,-.071)*cos(c);
     slope+=.048*vec2(cos(p.x*3.2+p.y+time*3.4),sin(p.y*4.3-p.x+time*3.8));
     vec3 n=normalize(vec3(-slope.x+noise.x*.88,1.,-slope.y+noise.y*.96));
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
     float swell=.56*sin(a)+.38*cos(b)+.21*sin(c);
     float crest=smoothstep(.67,1.13,swell+noise.y*2.2);
     vec3 sea=mix(vec3(.006,.033,.043),vec3(.028,.133,.137),smoothstep(-.6,1.35,swell));
     vec3 color=mix(sea,refl,.13+.65*pow(edge,3.))+sun*vec3(1.27,1.02,.84);
     float foam=clamp(crest+froth*1.3,0.,1.);
     color+=foam*vec3(.52,.61,.63)*smoothstep(-.15,.27,noise.x+noise.y);
     color=mix(color,vec3(.28,.33,.37),smoothstep(35.,280.,dist)*.85);
     gl_FragColor=vec4(color,1.);
    }`
  }));
 world.add(water);
 const cliffs=createArchipelago(world,{...rock,detail},gfx.mobile);
 const pbr=(color,metalness=.35,roughness=.59,extra={})=>new T.MeshStandardMaterial({color,metalness,roughness,...extra});
 // 雨丝按世界坐标循环，转头时雨线仍保持风向，离相机太近的雨滴渐隐。
 const count=gfx.mobile?580:2450, streaks=new Float32Array(count*6), rainGeom=new T.BufferGeometry();
 for(let i=0;i<count;i++){
  for(let j=0;j<3;j++)streaks[i*6+j]=streaks[i*6+j+3]=Math.random()*26;
 }
 rainGeom.setAttribute('position',new T.BufferAttribute(streaks,3));
 const rain=new T.LineSegments(rainGeom,new T.ShaderMaterial({
  uniforms,transparent:true,depthWrite:false,
  vertexShader:`uniform float time,storm;varying float visibility;
   void main(){
    vec3 fall=vec3(4.1,-15.6,1.4);
    vec3 p=mod(position+time*fall-cameraPosition+13.,26.)-13.;
    float k=float(gl_VertexID%2),r=length(p);
    vec4 view=viewMatrix*vec4(p+cameraPosition+fall*(.021+.013*fract(position.x))*k,1.);
    visibility=(1.-smoothstep(7.,13.,r))*smoothstep(.65,3.,r)*(.035+.15*k+.05*storm);
    gl_Position=projectionMatrix*view;
   }`,
  fragmentShader:`varying float visibility;
   void main(){gl_FragColor=vec4(.61,.69,.75,visibility);}`
 }));
 rain.renderOrder=6;rain.frustumCulled=false;world.add(rain);
 const seam=pbr(0x172127,.28,.52),lava=pbr(0x777677,.1,.84,rock);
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
 const arch=new T.Group();world.add(arch);
 arch.position.set(0,61,-181);arch.rotation.set(.13,-.26,-.22);
 // 远处的天门由风暴眼和尘埃构成，避免把同一个金属圆环重复铺满视野。
 const vortex=add(arch,new T.CircleGeometry(93,112),new T.ShaderMaterial({
  uniforms,side:T.DoubleSide,transparent:true,depthWrite:false,
  vertexShader:`varying vec2 v;void main(){v=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:`varying vec2 v;uniform sampler2D sky;uniform float time,storm,wave;
   float billow(vec2 uv){
    return texture2D(sky,vec2(uv.x,.68+.155*sin(uv.y))).g;
   }
   void main(){
    float r=length(v),a=atan(v.y,v.x);
    float t=time*.013;
    vec2 q=vec2(a*.159155-.42*r+t,r*15.+a*2.+t*5.);
    float whorl=billow(q),frost=billow(q*vec2(3.,2.));
    float f=whorl*.72+frost*.28;
    float dist=r-.319-.008*sin(3.*a+t*7.)-.015*(f-1.);
    float crescent=.52-.46*cos(a-.34);
    float edge=exp(-abs(dist)*71.)+.24*exp(-abs(dist)*11.);
    vec3 cloud=vec3(.13,.154,.17)*pow(max(.0,f),1.65)*smoothstep(-.028,.18,dist);
    vec3 shaft=mix(vec3(2.4,1.85,1.06),vec3(2.7,.57,.19),storm);
    vec3 color=mix(vec3(.008,.014,.021),cloud,smoothstep(-.012,.012,dist));
    color+=edge*crescent*shaft*(1.+.35*f);
    color+=pow(max(0.,1.-abs(v.y-.107*sin(v.x*3.))*.9),200.)*shaft*smoothstep(.27,.38,abs(v.x))*.63;
    color+=wave*vec3(.43,.64,.71);
    gl_FragColor=vec4(color,1.-smoothstep(.38,.96,r+f*.075));
   }`
 }),0,0,-3);
 const wreckage=new T.Group();arch.add(wreckage);
 const debris=new T.InstancedMesh(new T.DodecahedronGeometry(1,0),lava,290);
 for(let i=0;i<debris.count;i++){
  const a=random()*tau,r=32+random()**2*50,s=.075+random()**5*1.63;
  stamp.position.set(Math.cos(a)*r,Math.sin(a)*r,(random()-.5)*39+10);
  stamp.scale.set(s,s*(.38+random()),s*1.7);stamp.rotation.set(random()*4,a,random()*5);
  stamp.updateMatrix();debris.setMatrixAt(i,stamp.matrix);
 }
 wreckage.add(debris);
 const facility=createOffshore(world,islands,gfx.mobile);
 const {wet}=buildDecks(world,islands,gfx,{stone,stoneNormal,rust,mirror:uniforms.mirror,res:uniforms.res,clock:uniforms.time},box);
 // 小群海鸟提供远近参照。
 const birds=new T.InstancedMesh(new T.ConeGeometry(.15,1.15,3),seam,64);world.add(birds);
 commit();
 function update(time,storm,wave,orbit=0,pos,flash=0){
  uniforms.flash.value=flash;
  uniforms.orbit.value=orbit;
  world.visible=orbit<=0;
  sun.intensity=orbit>0?2.7:2.45-storm*1.38;
  fill.intensity=orbit>0?.22:.62+flash*1.06;
  scene.environmentIntensity=orbit>0?.19:.62;
  if(orbit>0)return;
  uniforms.time.value=time;uniforms.storm.value=storm;uniforms.wave.value=wave;
  const deck=islands.find(d=>Math.hypot(pos.x-d.x,pos.z-d.z)<d.r+.3&&pos.y>=d.y&&pos.y-d.y<5);
  wet.value=gfx.reflect&&deck?deck.y:-99;
  water.userData.height=deck?deck.y:0;
  uniforms.useMirror.value=Number(gfx.reflect&&!deck);
  facility.update(time);cliffs.update(time);coast.update(pos);
  arch.rotation.z=-.24+Math.sin(time*.075)*.043;

  wreckage.rotation.z=-time*.017;wreckage.scale.setScalar(1+wave*.33);
  vortex.position.z=-3+wave*4;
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
 async function enrich(){
  if(!stream)return;
  // 单项增强失败时继续保留已渲染的低分辨率版本。替换时保持原材质和 UV 不变。
  function refresh(base,fine){
   base.dispose();base.source=fine.source;base.needsUpdate=true;
  }
  await Promise.allSettled([
   coast.enrich(),
   detailMaps().then(full=>{for(const key of Object.keys(detail))refresh(detail[key],full[key])}),
   new RGBELoader().loadAsync('overcast_soil_puresky_2k.hdr').then(full=>{
    full.mapping=T.EquirectangularReflectionMapping;full.wrapS=T.RepeatWrapping;
    scene.environment=uniforms.sky.value=full;sky.dispose();
   }),
   ...upgrades.map(async([file,base])=>refresh(base,await loader.loadAsync(file+'.jpg')))
  ]);
 }
 return {water,update,arch,rust,enrich};
}
