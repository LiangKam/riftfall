import * as T from './three.module.js';
import {createLeviathan} from './leviathan.js';
import {islands} from './sea.js';

const V=(...a)=>new T.Vector3(...a), pi=Math.PI,tau=pi*2;
const glow=(hex,k)=>new T.MeshBasicMaterial({color:new T.Color(hex).multiplyScalar(k),fog:false});
const alloy=(color,metalness=.6)=>new T.MeshStandardMaterial({color,metalness,roughness:.35,side:T.DoubleSide});
const dark=alloy(0x293134),gold=alloy(0xa3805e),enamel=alloy(0x999c96,.32);
const plasma=glow(0xff531b,2.85),ice=glow(0xbcd0cf,1.35),pearl=glow(0xff804d,1.85);
const jewel=new T.OctahedronGeometry(1),orb=new T.IcosahedronGeometry(1,2);
const hoop=new T.TorusGeometry(1,.036,6,48),box=new T.BoxGeometry();
function mesh(p,g,m,x=0,y=0,z=0,w=1,h=w,d=w){
 const o=new T.Mesh(g,m);
 p.add(o);o.position.set(x,y,z);o.scale.set(w,h,d);return o;
}
function group(p,x=0,y=0,z=0){
 const obj=new T.Group();obj.position.set(x,y,z);p.add(obj);return obj;
}
// 五只掠翼共享几何和材质，单只仅上传躯干、翼根、腕翼、翼尖与尾翎的骨骼。
function kestrelSkin(mobile){
 const p=[],colors=[],bone=[],weight=[],indices=[];
 const tones=[0x20292d,0x415059,0x938c7c,0xaf693e,0x151c20].map(c=>new T.Color(c));
 function grid(n,m,sample){
  const first=p.length/3;
  for(let j=0;j<=m;j++)for(let i=0;i<=n;i++){
   const [x,y,z,tone,a,b=a,k=0]=sample(i/n,j/m);
   p.push(x,y,z);colors.push(...tones[tone].toArray());
   bone.push(a,b,0,0);weight.push(1-k,k,0,0);
   if(i<n&&j<m){
    const q=first+j*(n+1)+i;
    indices.push(q,q+1,q+n+1,q+1,q+n+2,q+n+1);
   }
  }
 }
 grid(mobile?12:20,14,(u,v)=>{
  const r=Math.sin(pi*v)**.65*(1.12-.41*v);
  return [.85*r*Math.cos(tau*u),.7*r*Math.sin(tau*u),1.56-3.63*v,
    v<.23?2:v>.65?0:Math.sin(pi*v*6)>.85?3:1,0];
 });
 for(const s of [-1,1]){
  // 成对护眶、前伸的触须与腹侧鳃片共享颈骨，近距离俯冲时有完整轮廓。
  grid(mobile?8:14,7,(u,v)=>{
   const arc=.26+2.65*u,thick=.14+.39*Math.sin(pi*u);
   return [s*(.37+.32*v)*Math.sin(arc),.057+(.31+thick*v*.49)*Math.cos(arc),
     1.55-.68*v+.12*Math.sin(v*pi),v<.25?3:v>.82?0:1,0];
  });
  grid(mobile?6:12,7,(u,v)=>{
   const r=.125*(1-u)+.008;
   return [s*(.48+.33*u+.19*Math.sin(pi*u)+r*Math.sin(tau*v)),
    -.21-.54*u*u+r*Math.cos(tau*v),1.04+.85*u, u>.8?2:0,0];
  });
  for(let j=0;j<3;j++)grid(6,3,(u,v)=>[s*(.65+.18*Math.sin(u*pi)-.04*j),
    .21-.63*u,.91-.21*j+.17*u-.14*v,v===0?3:v===1?4:2,0]);
  const root=s<0?1:4;
  const wing=(x,y,z,c)=>{
   const u=T.MathUtils.clamp((x-.87)/1.17,0,2);
   const i=Math.min(1,Math.floor(u));
   return [s*x,y,z,c,root+i,root+i+1,u-i];
  };
  for(const face of [-1,1]){
   grid(mobile?9:16,6,(u,v)=>{
    const x=.44+3.88*u,w=1-u;
    return wing(x,.45*Math.sin(pi*u)+.26*u+face*.35*w*Math.sin(pi*v),
      .95-2.24*u*u-2.17*v*w,v<.17?3:v<.4?2:0);
   });
   for(let j=0;j<6;j++)grid(mobile?4:7,3,(u,v)=>{
    const f=(j+.96*v)/6, x=.54+2.7*f+u*(.45+.62*f);
    const t=(x-.44)/3.88;
    return wing(x,.36*Math.sin(pi*t)+.21*t-.37*u*u+face*.17*Math.sin(pi*v)*(1-u),
      -.58-.67*f-u*(1.38-.18*f+.42*(1-v)),v===0?4:j%3?1:2);
   });
  }
  grid(6,3,(u,v)=>[s*(.12+.71*u+.52*v*(1-u)),.22*Math.sin(pi*v)+.16*u,
   -1.15-2.16*u+.5*v,v===0?3:0,0,7,u]);
 }
 const g=new T.BufferGeometry();
 g.setIndex(indices);
 for(const [key,values,width] of [['position',p,3],['color',colors,3],['skinWeight',weight,4]])
  g.setAttribute(key,new T.Float32BufferAttribute(values,width));
 g.setAttribute('skinIndex',new T.Uint16BufferAttribute(bone,4));
 g.computeVertexNormals();
 return g;
}

// 角膜高光覆盖放射状虹膜，俯冲前瞳孔收紧，受击时瞬闭。
const iris=new T.ShaderMaterial({
 vertexShader:`varying vec3 eye;void main(){
  eye=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
 }`,
 fragmentShader:`varying vec3 eye;void main(){
  float r=length(eye.xy),a=atan(eye.y,eye.x);
  float vein=.73+.15*sin(a*63.+r*6.)+.12*cos(a*95.-r*9.);
  float slit=length(eye.xy*vec2(3.85,1.26));
  vec3 c=mix(vec3(.008,.013,.014),vec3(3.55,.52,.058)*vein,smoothstep(.56,.7,slit));
  c*=1.-.9*smoothstep(.81,.97,r);
  c+=vec3(2.5,1.85,1.21)*exp(-320.*dot(eye.xy-vec2(-.26,.42),eye.xy-vec2(-.26,.42)));
  gl_FragColor=vec4(c,1.);
 }`
});
function kestrel(world,index,geometry,material){
 const body=group(world), bones=[];
 function joint(parent,x,y,z){
  const o=new T.Bone();o.position.set(x,y,z);parent.add(o);bones.push(o);return o;
 }
 const neck=joint(body,0,0,0);
 for(const s of [-1,1]){
  const base=joint(neck,s*.51,0,.04);
  const wrist=joint(base,s*1.41,.22,-.24);
  joint(wrist,s*1.15,.12,-.49);
 }
 const tail=joint(neck,0,0,-1.16);
 body.updateMatrixWorld(true);
 const suit=new T.SkinnedMesh(geometry,material);
 suit.bind(new T.Skeleton(bones),new T.Matrix4());
 suit.boundingSphere=new T.Sphere(V(0,0,-.7),5);
 body.add(suit);
 const eye=mesh(neck,orb,iris,0,.04,1.33,.475,.383,.37);
 mesh(neck,hoop,dark,0,.04,1.45,.50,.424,2.5);
 let stroke=index*2.37,fold=0,hit=0;
 return {body,index,anim(t,dt,dive,bank,damage){
   hit=Math.min(1,hit*Math.exp(-8*dt)+damage*.53);
   const glide=T.MathUtils.smoothstep(Math.sin(t*1.62+index*2.45),-.2,.71);
   fold=T.MathUtils.damp(fold,dive,10,dt);
   stroke=(stroke+dt*(5.9+index*.34-2.3*glide+2*hit))%tau;
   const amp=(1-.8*glide)*(1-fold);
   const blink=Math.pow(Math.max(0,Math.cos(t*1.51+index*1.82)),180);
   eye.scale.y=.395*(1-.86*Math.max(blink,hit)+.064*fold);
   neck.position.y=.12*amp*Math.cos(stroke)-.16*hit;
   neck.rotation.x=.055*Math.sin(stroke)+.18*hit;
   for(let k=0;k<2;k++){
    const s=k?1:-1, j=1+k*3;
    const phase=stroke+s*.18*bank;
    bones[j].rotation.set(.11*amp*Math.cos(phase),s*.48*fold,
      s*(.16+.57*amp*Math.sin(phase)-.23*fold)-.17*bank+.24*hit);
    bones[j+1].rotation.set(.16*amp*Math.cos(phase-.83),s*.37*fold,
      s*(.59*amp*Math.sin(phase-.99)-.22-.17*fold));
    bones[j+2].rotation.z=s*(.18+.47*amp*Math.sin(phase-1.74));
   }
   tail.rotation.set(.16*Math.cos(stroke-1.48)+.12*fold,-bank*.46,.10*Math.sin(.8*t+index));
 }};
}

// 三次 Hermite 段的切向量使用米/秒，保证不同持续时间的两段在接点上同速。
function segment(out,a,b,va,vb,f,seconds){
 const f2=f*f, h=f2*(3-2*f);
 return out.copy(a).multiplyScalar(1-h).addScaledVector(b,h)
  .addScaledVector(va,f*(1-f)*(1-f)*seconds).addScaledVector(vb,f2*(f-1)*seconds);
}

function patrol(out,i,t){
 const p=i*1.32+t*(.69+.018*i);
 return out.set(-26+(i-2)*6.35+Math.sin(p)*3.6,14+2.56*Math.cos(1.4*p)+i%2*2,
  -13+6*Math.sin(p*.89));
}

function swoop(i,start,player){
 const origin=patrol(V(),i,start), end=player.clone();
 const dir=end.clone().sub(origin).setY(0).normalize();
 const side=V(dir.z,0,-dir.x).multiplyScalar(i%2?1:-1);
 const velocity=t=>patrol(V(),i,t+.01).sub(patrol(V(),i,t-.01)).multiplyScalar(50);
 const at=(d,w,h)=>end.clone().addScaledVector(dir,d).addScaledVector(side,w).add(V(0,h,0));
 // 判定仍使用锁定时的玩家坐标；模型掠过肩侧，沿接近方向继续飞行后再拉起折返。
 const path=[
  [0,origin,velocity(start)],
  [.67,origin.clone().addScaledVector(dir,-1.2).add(V(0,2.3,0)),dir.clone().multiplyScalar(4)],
  [1.87,at(0,1.75,2.86),dir.clone().multiplyScalar(23).add(V(0,1.2,0))],
  [2.36,at(7,6,6.2),side.clone().multiplyScalar(16).add(V(0,9,0))],
  [2.89,at(-4,11,10.5),dir.clone().multiplyScalar(-30).add(V(0,1,0))],
  [3.52,patrol(V(),i,start+3.52),velocity(start+3.52)]
 ];
 return {start,end,path,hit:false};
}

function sampleFlight(out,i,t,dive){
 if(!dive || t<dive.start || t>dive.start+3.52)return patrol(out,i,t);
 const age=t-dive.start;
 let k=1;
 while(k<dive.path.length-1&&age>dive.path[k][0])k++;
 const [a,p,v]=dive.path[k-1], [b,q,w]=dive.path[k];
 return segment(out,p,q,v,w,(age-a)/(b-a),b-a);
}

// 时间、横移、高度、纵深、俯仰、航向、侧倾。跨周期镜像，但航向保持展开，避免跳转。
const run=[
 [0,0,29,-94,.11,0,0],
 [3.2,12,32,-88,.14,-.28,-.25],
 [6.6,-8,27,-96,.09,.13,.22],
 [8.5,-14,33,-99,.01,.26,.38],
 [9.6,-11,31,-88,.24,.29,.28],
 [11.12,1,24,-49,-.03,.43,-.16],
 [11.84,14,29,-35,-.36,1.39,-.67],
 [12.64,26,37,-48,-.16,2.98,-.78],
 [13.58,18,35,-81,.19,3.89,-.50],
 [14.36,5,30,-93,.19,5.61,-.22],
 [15,0,29,-94,.11,tau,0]
];
function course(out,t){
 let i=1;
 while(i<run.length-1 && t>run[i][0])i++;
 const a=run[i-1], b=run[i], prev=run[i-2], next=run[i+1];
 const h=b[0]-a[0],u=(t-a[0])/h;
 for(let k=1;k<=6;k++){
  const v=prev?(b[k]-prev[k])/(b[0]-prev[0]):0;
  const w=next?(next[k]-a[k])/(next[0]-a[0]):0;
  out[k]=a[k]+(b[k]-a[k])*u*u*(3-2*u)+h*u*(1-u)*((1-u)*v-u*w);
 }
}

export function createEncounters(world,rust,mobile=false){
 // 潮轮的叶片和轮毂以盐蚀钢板为基底，只保留四个热源辨认目标。
 const blade=alloy(0xd1c9b7,.53),oxide=alloy(0x936148,.39);
 for(const mat of [blade,oxide]){mat.map=rust;mat.roughness=.67}
 const boss=createLeviathan(mobile);world.add(boss.body);
 const hull=kestrelSkin(mobile);
 const skin=new T.MeshStandardMaterial({vertexColors:true,metalness:.59,roughness:.5,side:T.DoubleSide});
 const flock=[0,1,2,3,4].map(i=>kestrel(world,i,hull,skin));
 const smooth=T.MathUtils.smoothstep,pose=new Float32Array(7),vitals=[1,1,1];
 const guide=new T.Object3D(),ahead=V(),behind=V(),gaze=V(),lookout=V(-26,13,28),recovery=V(0,17,-76);
 let lastStage;
 const mill=group(world,26,18,-14),rim=group(mill),blades=[];
 const trim=new T.InstancedMesh(box,dark,96);
 const gleams=new T.InstancedMesh(box,gold,96);
 rim.add(trim,gleams);
 const stamp=new T.Object3D();
 for(let i=0;i<96;i++){
  const a=i*tau/96;
  stamp.rotation.set(0,0,a);
  for(const [obj,r,z,h,w] of [[trim,8.72,.52,.36,1.35],[gleams,8.7,1,.205,i%6?.47:1.93]]){
   stamp.position.set(Math.cos(a)*r,Math.sin(a)*r,z);
   stamp.scale.set(w,h,.47);stamp.updateMatrix();obj.setMatrixAt(i,stamp.matrix);
  }
 }
 for(const [radius,m,thickness] of [[9.27,oxide,15],[9.95,dark,32],[10.12,blade,5],[8,dark,7],[2.55,enamel,15],[1.9,blade,12]]){
  mesh(mill,hoop,m,0,0,0,radius,radius,thickness);
 }
 mesh(mill,orb,dark,0,0,-.3,2.5,2.5,1);
 mesh(mill,orb,blade,0,0,.77,1.28,1.28,.56);
 mesh(mill,hoop,dark,0,0,1.16,.74,.74,2.6);
 mesh(mill,orb,oxide,0,0,1.32,.65,.65,.32);
 for(let i=0;i<20;i++){
  const arm=group(rim);arm.rotation.z=i*tau/20;
  const vane=mesh(arm,box,i%5===0?oxide:blade,0,5.38,0,1.68,6.57,.19);
  vane.rotation.set(.065,.51,-.12);
   mesh(arm,box,dark,.64,5.46,.24,.12,6.65,.21).rotation.z=-.12;
  mesh(arm,box,dark,0,9.5,0,1.05,1.82,1.25);
  mesh(arm,box,oxide,0,9.5,.65,.27,1.64,.13);
  if(i%5===0){
   const cell=group(arm,0,6.62,1.26);blades.push(cell);
   mesh(cell,orb,dark,0,0,0,1.52,1.52,.66);
   mesh(cell,hoop,oxide,0,0,.45,1.34,1.34,4);
   mesh(cell,orb,plasma,0,0,.7,1.07,1.07,.73);
   mesh(cell,hoop,dark,0,0,1.31,.81,.81,1.62);
   mesh(cell,hoop,pearl,0,0,1.51,.55,.55,1.2);
   mesh(cell,jewel,dark,0,0,1.6,.32,.68,.32);
  }
 }
 for(const s of [-1,1]){
  mesh(mill,box,dark,s*9.72,-9,0,2.2,20,2.3).rotation.z=s*.045;
  mesh(mill,box,gold,s*9.72,-9,1.24,1.12,20,.23).rotation.z=s*.045;
 }
 // 扇叶和支撑只相对轮毂旋转，按材质合批。轮芯仍是独立节点，命中时可以单独脱落。
 const sets=new Map();
 for(const arm of [...rim.children]){
  if(!arm.isGroup)continue;
  arm.updateMatrix();
  for(const part of [...arm.children]){
   if(part.geometry!==box)continue;
   part.updateMatrix();
   if(!sets.has(part.material))sets.set(part.material,[]);
   sets.get(part.material).push(arm.matrix.clone().multiply(part.matrix));
   arm.remove(part);
  }
  if(!arm.children.length)rim.remove(arm);
 }
 for(const [mat,items] of sets){
  const combined=new T.InstancedMesh(box,mat,items.length);
  items.forEach((m,i)=>combined.setMatrixAt(i,m));rim.add(combined);
 }
 const gates=islands.map(({x,y,z},i)=>{
  const anchor=group(world,x,y+6.3,z);
  mesh(anchor,box,dark,0,-3.22,0,.17,6.44,.17);
  mesh(anchor,box,oxide,0,-.6,0,.45,1.48,.45);
  mesh(anchor,box,ice,0,.29,0,.32,.48,.32);
  return {anchor,i};
 });
 function enter(stage){
  if(stage==='flock')return flock.map(({body},i)=>({body,i,hp:3,previousHp:3,max:3,r:1.68,next:2+i*1.25}));
  if(stage==='mill')return blades.map((body,i)=>({body,i,hp:4,max:4,r:1.66}));
  if(stage==='boss')return boss.nodes.map((body,i)=>({body,i,hp:i===2?14:8,max:i===2?14:8,r:i===2?3:2.48}));
  return [];
 }
 function update(t,dt,stage,age,targets,links,player,attack,done=[],portrait=false){
  for(const {anchor,i} of gates){
   anchor.visible=links.includes(i);
   if(!anchor.visible)continue;
   anchor.position.y=islands[i].y+6.3;
  }
  const active=stage==='flock';
  for(const bird of flock){
   const {body,index:i}=bird,foe=targets[i];
   body.visible=active?!!foe?.hp:stage==='drop'||stage==='menu'||stage==='choose'&&!done.includes(1);
   if(!body.visible)continue;
   const u=active?age:t;
   if(active&&age>=foe.next&&!foe.dive){
    foe.dive=swoop(i,age,player);
    attack('mark',foe);
   }
   const flight=active?foe.dive:null;
   const elapsed=flight?age-flight.start:0;
   if(flight&&!flight.hit&&elapsed>=1.87){
    flight.hit=true;
    attack('ram',foe,flight.end);
   }
   const bankIn=smooth(elapsed,.26,.97)-smooth(elapsed,1.76,2.22);
   const bankOut=smooth(elapsed,1.86,2.38)-smooth(elapsed,2.83,3.5);
   const bank=(i%2?1:-1)*(.38*bankIn-.84*bankOut)+.19*Math.sin(.86*u+i);
   sampleFlight(body.position,i,u,flight);
   const forward=sampleFlight(ahead,i,u+.055,flight).sub(sampleFlight(behind,i,u-.055,flight));
   const weight=smooth(elapsed,.63,1.12)-smooth(elapsed,3.08,3.52);
   // 先看向锁定点，出弯后继续沿切线飞行，再缓慢转回巡航朝向。
   gaze.copy(active?player:lookout).sub(body.position).normalize();
   if(flight){
    const dist=body.position.distanceTo(player);
    body.position.y+=2.45*(1-smooth(dist,1.55,4.15));
    if(elapsed<1.12)gaze.copy(flight.end).sub(body.position).normalize();
    gaze.lerp(forward.normalize(),weight).normalize();
   }
   guide.position.copy(body.position);
   guide.lookAt(ahead.copy(body.position).add(gaze));
   guide.rotateZ(bank);
   if(lastStage!==stage)body.quaternion.copy(guide.quaternion);
   else {
    // 限制峰值转速，小角度则阻尼跟随，避免在折返末端突然锁定。
    const angle=body.quaternion.angleTo(guide.quaternion);
    const step=Math.min(dt*(flight?5.6:2.9),angle*(1-Math.exp(-dt*(flight?15:9))));
    body.quaternion.rotateTowards(guide.quaternion,step);
   }
   bird.anim(t,dt,bankIn,bank,active?Math.max(0,foe.previousHp-foe.hp):0);
   if(active)foe.previousHp=foe.hp;
   if(flight&&elapsed>=3.52){foe.dive=null;foe.next=age+3.7}
  }
  mill.visible=stage!=='exit'&&stage!=='orbit';
  rim.rotation.z+=dt*(stage==='mill'?.43:done.includes(2)?0:.13);

  blades.forEach((cell,i)=>cell.visible=stage==='mill'?targets[i].hp>0:!done.includes(2));
  const creature=boss.body;
  for(let i=0;i<3;i++)vitals[i]=stage==='boss'?targets[i].hp/targets[i].max:1;
  let charge=0,fall=0,dive=0,pull=0;
  creature.visible=true;
  if(stage==='menu'){
   creature.position.set((portrait?-6:8)+Math.sin(t*.44)*(portrait?4:8),(portrait?39:29)+Math.cos(t*.87)*3,(portrait?13:14)+Math.sin(t*.53)*7);
   creature.rotation.set(.14+.065*Math.sin(t*.58),-.3+.25*Math.sin(t*.41),-.29+.27*Math.sin(t*.68));
  }else if(stage==='drop'){
   dive=smooth(age,.42,1.8)-smooth(age,2.55,3.75);
   pull=smooth(age,2.5,3.3)-smooth(age,3.3,4.4);
   creature.position.set(17-12*age,28+age*3.7+2.6*dive,5+age*29);
   creature.rotation.set(.05-.19*pull,-.38+.13*Math.sin(age*1.08),.28*Math.sin(age*1.9));
  }else if(stage==='boss'){
   const cycle=age%15, side=Math.floor(age/15)%2===0?1:-1;
   course(pose,cycle);
   dive=smooth(cycle,8.65,10.76)-smooth(cycle,11.23,12.46);
   pull=smooth(cycle,11,11.87)-smooth(cycle,12.45,14.12);
   const drift=1-dive;
   creature.position.set(side*pose[1]+2.9*drift*Math.sin(age*.73),
    pose[2]+drift*(1.08*Math.sin(age*.94)+.79*Math.sin(age*1.56)),
    pose[3]+drift*2.2*Math.sin(age*.62));
   creature.rotation.set(pose[4]+.034*Math.sin(age*.78),
    (side===1?pose[5]:tau-pose[5])+.056*drift*Math.sin(age*.74),
    side*pose[6]+.058*Math.sin(age*1.23));
   charge=cycle>8.2?Math.sin(pi*T.MathUtils.clamp((cycle-8.2)/3.25,0,1)):Math.max(0,Math.sin(age*2.1-1));
  }else if(stage==='fall'||stage==='extract'||stage==='exit'||stage==='orbit'){
   vitals.fill(0);
   if(stage==='fall'){
    const f=smooth(age,0,3.8);
    const src=creature.userData.release;
    creature.position.copy(src.position).lerp(recovery,f);
    creature.position.y-=Math.sin(f*pi)*17;
    creature.position.x+=Math.sin(f*pi)*16;
    creature.rotation.set(src.pitch*(1-f),src.yaw*(1-f)+pi*f,src.bank*(1-f)+Math.sin(f*pi)*1.24);
    fall=Math.sin(f*pi)*.84;
    pull=smooth(age,2.1,3.13)-smooth(age,3.13,3.8);
   }else if(stage==='extract'){
    creature.position.set(0,17+1.1*Math.sin(age*1.5),-76);
    creature.rotation.set(0,pi,.05*Math.sin(age*1.2));
   }else{
    // 骑乘和撤离的根节点完全由 tide.js 驱动。
    dive=.52;
    pull=stage==='exit'?smooth(age,1.8,2.65)-smooth(age,3.3,4.9):0;
   }
  }else{
   const a=t*.26;
   creature.position.set(Math.sin(a)*32,31+7*Math.sin(a*2.2),-99+24*Math.cos(a));
   creature.rotation.set(.08,a+pi*.5,.45*Math.sin(a));
  }
  boss.update({time:t,delta:dt,health:vitals,charge,fallen:fall,mode:stage,dive,pull});
  lastStage=stage;
  creature.updateMatrixWorld(true);
  mill.updateMatrixWorld(true);
 }
 return {boss,gates,mill,flock,enter,update};
}
