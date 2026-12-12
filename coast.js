import * as T from './three.module.js';

// 按相机距离选用离线简化的网格。手机不请求近景大网格或 2K 纹理。
async function loadMesh(name){
 const bytes=await new T.FileLoader().setResponseType('arraybuffer').loadAsync(name+'.rfm');
 const [count,total]=new Uint32Array(bytes,0,2);
 if(!count||48+count*14+total*2!==bytes.byteLength)throw Error('Bad coast mesh '+name);
 const bounds=new Float32Array(bytes,8,10);
 const xyz=new Uint16Array(bytes,48,3*count),ns=new Int8Array(bytes,48+6*count,4*count),st=new Uint16Array(bytes,48+10*count,2*count);
 const p=new Float32Array(3*count),n=new Int8Array(3*count),uv=new Float32Array(2*count);
 for(let j=0;j<count;j++){
  for(let k=0;k<3;k++){
   p[j*3+k]=(xyz[3*j+k]/65535-(k===1?0:.5))*bounds[5+k];
   n[j*3+k]=ns[4*j+k];
  }
  uv[j*2]=bounds[3]+bounds[8]*st[j*2]/65535;
  uv[j*2+1]=bounds[4]+bounds[9]*st[j*2+1]/65535;
 }
 const geo=new T.BufferGeometry();
 geo.setAttribute('position',new T.BufferAttribute(p,3));
 geo.setAttribute('normal',new T.BufferAttribute(n,3,true));
 geo.setAttribute('uv',new T.BufferAttribute(uv,2));
 geo.setIndex(new T.BufferAttribute(new Uint16Array(bytes,48+14*count,total),1));
 geo.computeBoundingSphere();
 return {geo,size:bounds.slice(5,8)};
}
async function maps(prefix,mobile,tile=false){
 const loader=new T.TextureLoader();
 const [map,normalMap,roughnessMap]=await Promise.all(['diff','nor_gl','arm'].map(async k=>{
  const t=await loader.loadAsync(prefix+'-'+k+'.webp');
  t.flipY=tile;
  t.wrapS=t.wrapT=T.RepeatWrapping;
  t.anisotropy=mobile?2:5;
  if(k==='diff')t.colorSpace=T.SRGBColorSpace;
  return t;
 }));
 return {map,normalMap,roughnessMap};
}
export function detailMaps(){return maps('stone-near',false,true)}
async function scan(kind,mobile,stream){
 const [far,near,tex]=await Promise.all([
  loadMesh(kind+'-far'),mobile||stream?null:loadMesh(kind+'-near'),maps(kind+(mobile||stream?'-far':'-near'),mobile)
 ]);
 const mat=new T.MeshStandardMaterial({
  ...tex,color:kind==='reef'?0xb7c4c2:0xbfc6ca,roughness:.88,metalness:0,
  normalScale:new T.Vector2(1.06,1.06),aoMap:tex.roughnessMap,aoMapIntensity:.78
 });
 // 浪溅带与岩石表面使用同一世界海拔，低处更湿、更暗。
 mat.onBeforeCompile=shader=>{
  shader.vertexShader='varying vec3 shore;\n'+shader.vertexShader.replace('#include <begin_vertex>',
   '#include <begin_vertex>\n shore=(modelMatrix*vec4(position,1.)).xyz;');
  shader.fragmentShader='varying vec3 shore;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
   #include <map_fragment>
   float wet=1.-smoothstep(.47,2.68,shore.y+.23*sin(shore.x*1.8)+.24*sin(shore.z*1.45));
   diffuseColor.rgb*=mix(vec3(.88,.93,.97),vec3(.28,.37,.39),wet);
  `).replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\n roughnessFactor=mix(roughnessFactor,.23,wet);');
 };
 const model={far,near,mat};
 model.enrich=async()=>{
  const [dense,full]=await Promise.all([loadMesh(kind+'-near'),maps(kind+'-near',false)]);
  model.near=dense;
  Object.assign(mat,full,{aoMap:full.roughnessMap});
  for(const t of Object.values(tex))t.dispose();
 };
 return model;
}
export async function buildCoast(world,mobile,stream){
 const [reef,bluff]=await Promise.all([scan('reef',mobile,stream),scan('bluff',mobile,stream)]);
 const pieces=[];
 function put(model,x,y,z,w,h,d,turn,lean=0){
  const {geo,size}=model.far;
  const obj=new T.Mesh(geo,model.mat);
  obj.position.set(x,y,z);obj.scale.set(w/size[0],h/size[1],d/size[2]);
  obj.rotation.set(0,turn,lean,'YXZ');
  obj.receiveShadow=!mobile;
  world.add(obj);pieces.push({obj,model,detail:false,reach:w>32?77:45});
 }
 // 航线左右的沿岸断层。保留望潮台和两岛间的滑翔净空。
 put(bluff,-52,-2.1,48,68,25,21,1.38,-.047);
 put(bluff,59,-2.7,43,61,20,27,-1.32,.074);
 put(bluff,58,-2,-44,49,15,19,-1.12,.056);
 put(bluff,-61,-3,-46,57,16,24,.62,.025);
 const outcrops=[
  [-24,-2.7,66,24,9,18,.38,.08],[31,-2.5,68,34,12,26,2.49,-.075],
  [-14.4,-1.26,37.5,14,5.2,12,.9,.18],[17,-1.43,49,17,5.7,13,2.73,-.094],
  [-34,-3.7,26,19,10.5,18,1.86,.11],[31,-2.52,22,18,6.7,15,-1.76,.12],
  [-1.8,-1.3,1,11,4,9,.32,.12],[-35,-2.8,-16,22,8,19,-2.14,.08],
  [33,-1.95,-28,23,7,21,2.54,.055],[20,-2,-63,22,8,17,2.25,-.12],
  [-21,-1.86,-60,23,9,16,.63,.07]
 ];
 for(const row of outcrops)put(reef,...row);
 return {enrich:()=>Promise.allSettled([reef.enrich(),bluff.enrich()]),update(pos){
  for(const part of pieces){
   const {obj,model,reach}=part;
   const d=pos.distanceToSquared(obj.position);
   obj.visible=d<(mobile?115:172)**2;
   if(!obj.visible||!model.near)continue;
   const use=d<(reach+(part.detail?5:0))**2;
   if(part.detail!==use){obj.geometry=(use?model.near:model.far).geo;part.detail=use}
  }
 }};
}
