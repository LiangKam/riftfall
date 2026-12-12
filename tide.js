import * as THREE from './three.module.js';
import {createGraphics} from './graphics.js';
import {createSoundscape} from './soundscape.js';
import {bindTouch} from './touch.js';
import {buildSea,islands} from './sea.js';
import {createGauntlets} from './gauntlets.js';
import {createEncounters} from './encounters.js';

const ui=id=>document.getElementById(id), vec=(...args)=>new THREE.Vector3(...args);
const mobile=document.documentElement.classList.contains('touch');
let touchMode=mobile;
const renderer=new THREE.WebGLRenderer({powerPreference:'high-performance'});
document.body.prepend(renderer.domElement);
renderer.shadowMap.enabled=true;
renderer.shadowMap.type=THREE.PCFSoftShadowMap;
renderer.toneMapping=THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure=1.02;
const world=new THREE.Scene(), camera=new THREE.PerspectiveCamera(70,1,.04,950);
world.add(camera);camera.rotation.order='YXZ';

const graphics=createGraphics(renderer,world,camera,mobile,true);
THREE.DefaultLoadingManager.onProgress=(_,done,total)=>{
 if(ui('go').disabled)ui('go').textContent='载入海峡　'+Math.round(100*done/total)+'%';
};
const sea=await buildSea(world,renderer,graphics);
THREE.DefaultLoadingManager.onProgress=undefined;
const rig=createGauntlets(camera);
const cast=createEncounters(world,sea.rust,mobile);
// 爆裂碎屑和发射轨迹共用两组实例缓冲，战斗中不为每个火花创建绘制调用。
const cube=new THREE.BoxGeometry();
function pool(geometry,size){
 const batch=new THREE.InstancedMesh(geometry,new THREE.MeshBasicMaterial(),size);
 batch.frustumCulled=false;batch.count=0;
 batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
 batch.setColorAt(0,new THREE.Color());
 batch.instanceColor.setUsage(THREE.DynamicDrawUsage);world.add(batch);
 const spare=[];
 return {batch,take(mat){
  const line=spare.pop()||new THREE.Object3D();
  line.userData.color=mat.color;line.userData.free=spare;
  return line;
 }};
}
const flashes=pool(cube,180);
const lit=color=>new THREE.MeshBasicMaterial({color:new THREE.Color(color).multiplyScalar(5)});
const white=lit(0xffb787),cyan=lit(0x84b9c8),hot=lit(0xf64915);

const glowCanvas=document.createElement('canvas');glowCanvas.width=glowCanvas.height=128;
const paint=glowCanvas.getContext('2d'),gradient=paint.createRadialGradient(64,64,0,64,64,64);
for(const [stop,color] of [[0,'#fff'],[.22,'#ffffff88'],[.55,'#ffffff24'],[1,'#ffffff00']])gradient.addColorStop(stop,color);
paint.fillStyle=gradient;paint.fillRect(0,0,128,128);
const haze=new THREE.CanvasTexture(glowCanvas);
function halo(parent,color,size){const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:haze,color,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}));sprite.scale.setScalar(size);parent.add(sprite);return sprite}


const blastLight=new THREE.PointLight(0xff6c21,0,8);
world.add(blastLight);
const ringShape=new THREE.RingGeometry(.965,1,64);
const blastPool=Array.from({length:4},()=>{
 const glow=halo(world,0xff7d34,1);
 glow.material.color.multiplyScalar(6);
 const ring=new THREE.Mesh(ringShape,new THREE.MeshBasicMaterial({
  color:new THREE.Color(2.8,.65,.18),transparent:true,depthWrite:false,blending:THREE.AdditiveBlending
 }));
 world.add(ring);glow.visible=ring.visible=false;
 return {glow,ring,age:1,scale:1};
});
function burst(position,elite){
 const fx=blastPool.reduce((a,b)=>a.age>b.age?a:b);
 fx.age=0;fx.scale=elite?1.6:1;
 fx.glow.position.copy(position);
 fx.ring.position.copy(position);
 fx.ring.quaternion.copy(camera.quaternion);
 blastLight.position.copy(position);
}
function updateBursts(delta){
 blastLight.intensity=0;
 for(const fx of blastPool){
  fx.age+=delta;
  const t=fx.age/.45;
  fx.glow.visible=fx.ring.visible=t<1;
  if(t>=1)continue;
  fx.glow.scale.setScalar((2.5+4*Math.sqrt(t))*fx.scale);
  fx.ring.scale.setScalar((.48+1.8*Math.sqrt(t))*fx.scale);
  fx.glow.material.opacity=Math.pow(1-t,4);
  fx.ring.material.opacity=.85*Math.pow(1-t,3);
  blastLight.intensity=Math.max(blastLight.intensity,42*fx.glow.material.opacity*fx.scale);
 }
}

const effects=[],keys=new Set(),aim=vec(),dashVector=vec(),up=vec(0,1,0);
const pi=Math.PI, pos=camera.position,rot=camera.rotation;
const smooth=(t)=>THREE.MathUtils.smoothstep(t,0,1);
let state='intro',stage='menu',age=0,clock=0,menuTime=0,storm=0,surge=0;
let targets=[],links=[],site=0,done=[],ride=null,waypoint=null,checkpoint=null;
let health=100,score=0,vertical=0,guard=0,guardCD=0,dashCD=0,dashTime=0,shock=0;
let held=false,queued=false,cool=0,hand=0,hits=0,shots=0,notice=0,alertTime=0,bonus=0,hit=0,kill=0;
let run=0,stepCycle=0,impact=0,flash=0;
let nextBolt=0,nextWave=0,volley=0,footstep=0,retaliations=0;
const isCombat=()=>['flock','mill','boss','exit'].includes(stage);
const walking=()=>isCombat()||stage==='choose'||stage==='extract';
const getPos=o=>o.getWorldPosition(vec());
const audio=createSoundscape();
const clamp=THREE.MathUtils.clamp;
function readSetting(key,fallback){
 try{return localStorage.getItem('rf.'+key)??fallback}catch{return fallback}
}
function saveSetting(key,value){
 try{localStorage.setItem('rf.'+key,value)}catch{/* 部分隐私模式下存储不可用，当前局仍可继续。 */}
}
const scale=()=>Number(ui('quality').value);
const steps=[.65,.58,.51,.45];
let level=0,windowTime=0,frames=0,stable=0;
function resize(){graphics.resize(mobile&&scale()===.65?steps[level]:scale())}
// 只在触控自动档根据持续帧耗时调节分辨率，高档位始终尊重玩家指定的画质。
function adapt(dt){
 if(!mobile||state!=='play'||scale()!==.65||dt>=.15)return;
 windowTime+=dt;frames++;
 if(windowTime<1.8)return;
 const fps=frames/windowTime,prior=level;
 windowTime=frames=0;
 stable=fps>55?stable+1:0;
 if(fps<42)level=Math.min(steps.length-1,level+1);
 else if(stable>=4)level=Math.max(0,level-1);
 if(level!==prior){resize();stable=0}
}
if(mobile)ui('quality').value='0.65';
for(const key of ['sens','quality','volume','music']){
 const control=ui(key);
 const value=readSetting(key,control.value);
 if(key!=='quality'||[...control.options].some(opt=>opt.value===value))control.value=value;
 const apply=()=>{
  if(key!=='quality')ui(key+'Value').textContent=control.value+'%';
  if(key==='volume')audio.volume(control.value/100);
  if(key==='music')audio.music(control.value/100);
  if(key==='quality')resize();
 };
 control.oninput=()=>{apply();saveSetting(key,control.value)};
 apply();
}
ui('settings').onclick=()=>ui('preferences').showModal();
ui('dismiss').onclick=()=>ui('preferences').close();
if(!document.fullscreenEnabled)ui('fullscreen').style.display='none';
ui('fullscreen').onclick=async()=>{
 try{
  if(document.fullscreenElement)await document.exitFullscreen();
  else await document.documentElement.requestFullscreen();
 }catch{ui('fullscreen').title='浏览器暂不支持全屏'}
};
const best=()=>Number(readSetting('tideBest',0));
function record(){
 ui('record').textContent=best()?`最佳得分　${String(best()).padStart(5,'0')}`:'';
}
record();

function jump(){if(stage!=='exit'&&walking()&&pos.y<=islands[site].y+1.67){vertical=8.6;audio.play('step')}}
function defend(){
 if(!isCombat()||guardCD>0)return;
 guard=.85;guardCD=2.15;audio.play('ready');
}
const touch=bindTouch({
 active:()=>state==='play'&&touchMode,
 pause:()=>stop('pause'),dash,jump,reload:grapple,
 focus:enabled=>{if(enabled&&state==='play'&&isCombat())defend()},
 fire(on,cancelled){
  held=on;
  if(on)queued=true;
  if(cancelled)queued=false;
 },
 look(dx,dy){
  // 依短边缩放手指滑动量，横竖屏使用相同的转身距离。
  const sensitivity=1.94/Math.max(310,Math.min(innerWidth,innerHeight));
  rotate(dx,dy,sensitivity);
 }
});
function movement(){
 const {x,z}=touch.input;
 const value=vec(keys.has('KeyD')-keys.has('KeyA')+x,0,keys.has('KeyS')-keys.has('KeyW')+z);
 return value.clampLength(0,1);
}

function dash(){
 if(!walking()||dashCD>0)return;
 dashVector.copy(movement());
 if(!dashVector.lengthSq())dashVector.set(camera.position.x>islands[site].x?-1:1,0,0);
 dashVector.normalize().applyAxisAngle(vec(0,1,0),camera.rotation.y);
 dashTime=.16;dashCD=1.5;audio.play('dash');
}
function message(text,time=1.5){ui('msg').textContent=text;notice=time}

function sparks(end,total,mat){
 for(let index=0;index<total;index++){
  const line=flashes.take(index%2?white:mat);line.position.copy(end);line.scale.set(.023,.023,.13);
  const speed=vec(Math.random()-.5,Math.random()-.25,Math.random()-.5).multiplyScalar(11);
  line.lookAt(end.clone().add(speed));
  effects.push({line,life:.12+Math.random()*.35,speed});
 }
}

function warn(text,duration=1.2){ui('alert').textContent=text;alertTime=duration}
function targetPosition(target){return getPos(target.body)}
function available(){return targets.filter(t=>t.hp>0)}
function damage(amount){
 if(shock>.4||dashTime>0||!isCombat())return;
 shock=1;health=Math.max(0,health-amount);audio.play('damage');
}
function soundAt(name,point){
 const diff=point.clone().sub(pos),distance=diff.length();
 // 只取水平投影，近处的俯冲路径不会因为抬头而翻转左右声道。
 const side=(diff.x*Math.cos(rot.y)-diff.z*Math.sin(rot.y))/Math.max(1,Math.hypot(diff.x,diff.z));
 audio.play(name,side*.89,THREE.MathUtils.clamp(1.22-distance*.012,.5,1.1));
}
function strike(t,power,reflect=false){
 if(!t?.hp)return;
 const point=targetPosition(t);
 const dealt=Math.min(t.hp,power);
 t.hp-=dealt;score+=dealt*15;hit=.135;
 sparks(point,t.hp?5:18,reflect?cyan:hot);soundAt(reflect?'reflect':'impact',point);
 if(!t.hp){
  if(t.shard)t.body.visible=false;
  kill=.23;score+=120;
  burst(point,stage==='boss');
  soundAt('break',point);
 }
 if(reflect){
  score+=80;health=Math.min(100,health+8);retaliations++;
  message('完美反弹　 +80',.84);
 }
 bonus=.64;ui('bonus').textContent=reflect?'反弹 ✧':t.hp?'+'+dealt*15:'击破  +120';
}
// 连续星流沿左右掌心的曲线发射，瞄准容差按目标角尺寸计算。
const ribbon=new THREE.CylinderGeometry(1,1,1,5).rotateX(pi/2);
const streaks=pool(ribbon,96);
function thread(a,b,mat,width=.026,life=.083){
 const line=streaks.take(mat);
 line.position.copy(a).lerp(b,.5);line.scale.set(width,width,a.distanceTo(b));
 line.lookAt(b);effects.push({line,life});
}
function arc(a,b,mat){
 const control=a.clone().lerp(b,.27);
 control.y+=Math.min(2,a.distanceTo(b)*.067);
 control.x+=(hand?1:-1)*Math.min(.75,a.distanceTo(b)*.025);
 let prev=a;
 for(let i=1;i<=7;i++){
  const t=i/7;
  const p=a.clone().lerp(control,t).lerp(control.clone().lerp(b,t),t);
  thread(prev,p,mat,.009+.038*t);prev=p;
 }
}
function fire(){
 if(stage==='choose'||stage==='extract'){
  if(waypoint&&waypoint.dot>.945)grapple();
  return;
 }
 if(!isCombat())return;
 shots++;cool=.174;audio.play('fire',hand?.32:-.32);
 const start=rig.cast(hand);hand=1-hand;
 camera.getWorldDirection(aim);
 let best=null,edge=Infinity;
 for(const t of available()){
  const d=targetPosition(t).sub(pos),range=d.length();
  const forward=d.dot(aim);
  if(forward<0)continue;
  const error=Math.sqrt(Math.max(0,d.lengthSq()-forward**2));
  const accuracy=error/(t.r+range*(touchMode?.038:.013));
  if(accuracy<1&&accuracy<edge){best=t;edge=accuracy}
 }
 const dest=best?targetPosition(best):pos.clone().addScaledVector(aim,96);
 arc(start,dest,hand?cyan:hot);
 if(best){hits++;strike(best,1)}
}
const shotsIn=[],waves=[];
const pulseGeo=new THREE.IcosahedronGeometry(.39,1);
const waveShape=new THREE.TorusGeometry(1,.018,6,88);
function attack(type,foe,location){
 if(type==='ram'){
  if(guard>0){strike(foe,4,true);return}
  if(location.distanceTo(pos)<2.6)damage(17);
 }else if(type==='mark'){
  warn('折翼俯冲　·　侧移或反弹',1.6);soundAt('warning',targetPosition(foe));
 }else if(type==='orb'){
  const origin=targetPosition(foe);
  const sprite=halo(world,0xff5714,3.6);
  const ball=new THREE.Mesh(pulseGeo,hot);world.add(ball);
  ball.position.copy(origin);sprite.position.copy(origin);
  const dest=pos.clone(),speed=dest.distanceTo(origin)/1.68;
  shotsIn.push({foe,ball,sprite,dest,speed});
  warn('追光弹　·　接近时反弹',1.3);soundAt('enemy',origin);
 }else if(type==='wave'){
  const ring=new THREE.Mesh(waveShape,hot);world.add(ring);
  ring.rotation.x=-pi/2;
  const info=islands[site];
  ring.position.set(info.x,info.y+.47,info.z-(site===3?23:16));
  waves.push({ring,radius:.1,touched:false,foe});
  warn('震潮　·　越过橙色波纹',1.6);audio.play('tide');
 }
}
function clearFX(){
 for(const effect of effects)effect.line.userData.free.push(effect.line);
 flashes.batch.count=streaks.batch.count=0;
 clearIncoming();effects.length=0;updateBursts(1);
}
function clearIncoming(){
 for(const {ball,sprite} of shotsIn){world.remove(ball,sprite);sprite.material.dispose()}
 for(const {ring} of waves)world.remove(ring);
 shotsIn.length=waves.length=0;
}
function incoming(dt){
 if(stage==='mill'||stage==='boss'){
  const boss=stage==='boss';
  const live=available();
  if(live.length&&age>=nextWave){
   attack('wave',live[0]);
   // 第二道浪与巨鳐最低点同步，此后每十五秒重复一轮。
   nextWave+=boss?(nextWave%15<5?6.7:8.3):4.15;
  }
  if(live.length&&age>=nextBolt){
   attack('orb',live[volley++%live.length]);
   nextBolt+=boss?2.8:5.5;
  }
  if(boss&&age%15>8.3&&age%15<10.6)warn('巨鳐俯冲　·　准备跳跃',.36);
  if(boss&&age%15>=9.1&&age%15-dt<9.1)audio.play('call');
 }
 for(let i=shotsIn.length-1;i>=0;i--){
  const {foe,ball,sprite,dest,speed}=shotsIn[i];
  const step=dt*speed,distance=ball.position.distanceTo(dest);
  ball.position.lerp(dest,Math.min(1,step/Math.max(.01,distance)));sprite.position.copy(ball.position);
  if(distance>step+1.48)continue;
  if(guard>0&&pos.distanceTo(dest)<5.8){
   const target=foe.hp?foe:available()[0];
   if(target){arc(ball.position,targetPosition(target),cyan);strike(target,5,true)}
  }else if(pos.distanceTo(dest)<2.8)damage(17);
  world.remove(ball,sprite);sprite.material.dispose();shotsIn.splice(i,1);
 }
 for(let i=waves.length-1;i>=0;i--){
  const wave=waves[i],center=wave.ring.position;
  wave.radius+=dt*10.75;wave.ring.scale.set(wave.radius,wave.radius,10);
  if(!wave.touched&&Math.hypot(center.x-pos.x,center.z-pos.z)<wave.radius+.53){
   wave.touched=true;
   if(guard>0)strike(wave.foe.hp?wave.foe:available()[0],3,true);
   else if(pos.y-islands[site].y<2.28)damage(16);
  }
  if(wave.radius>46){world.remove(wave.ring);waves.splice(i,1)}
 }
}

const route=['drop','flock','mill','boss'];
const names={drop:'空降',choose:'牵引',ride:'滑翔',flock:'风巢',mill:'潮汐轮',boss:'天门',fall:'逆潮',extract:'共鸣',exit:'穿越',orbit:'星环'};
function transition(next){
 stage=next;age=0;links=[];waypoint=null;alertTime=notice=0;
 ui('msg').textContent=ui('alert').textContent='';
 held=queued=false;
 if(next==='choose'){
  links=[1,2].filter(i=>!done.includes(i));if(!links.length)links=[3];
  message(done.length?'潮塔同步　·　生命恢复':'选择你的第一座潮塔',1.55);
 }else if(next==='extract'){
  links=[4];message('它在等你　·　牵引上背',2);
 }
}
function land(index,retry=false){
 site=index;const s=islands[site];pos.set(s.x,s.y+1.65,s.z+(site?4:3.5));
 rot.set(site===3?.25:site?.24:.13,0,0);
 vertical=dashCD=dashTime=guard=guardCD=shock=cool=0;
 health=retry?100:Math.min(100,health+35);
 impact=retry?0:1;
 transition(site?route[site]:'choose');
 targets=cast.enter(stage);
 if(site){
  checkpoint={site,score,shots,hits,retaliations};
  nextBolt=stage==='boss'?1:3.5;nextWave=stage==='boss'?2.2:1.5;volley=0;
  message(site===1?'风巢　/　击落五只掠翼':site===2?'潮汐轮　/　击碎四枚轮芯':'天门　/　摧毁三枚控制眼',1.8);
 }
 audio.play('land');audio.play('wave');
}
function reset(){
 clearFX();health=100;clock=0;stage='menu';storm=surge=0;
 for(const shard of shards)shard.visible=false;
 vertical=dashCD=dashTime=guard=guardCD=shock=cool=hit=kill=bonus=footstep=0;
 if(state==='lost'&&checkpoint){
  const retry=checkpoint;
  ({score,shots,hits,retaliations}=retry);land(retry.site,true);
  if(retry.flight){transition('extract');targets=[];rot.set(.33,0,0)}
 }else{
  checkpoint=null;hits=shots=retaliations=score=0;done=[];site=0;
  pos.set(0,34,105);rot.set(-.18,0,0);
  transition('drop');audio.play('call');
 }
}
function grapple(){
 if(!waypoint||!['extract','choose'].includes(stage))return;
 const index=waypoint.index;
 const end=index===4?vec(0,61,-181):vec(islands[index].x,islands[index].y+1.65,islands[index].z+4);
 ride={index,origin:pos.clone(),end,hook:waypoint.pos.clone(),pitch:rot.x,yaw:rot.y,duration:index===4?3.4:2.75};
 transition(index===4?'exit':'ride');
 if(index===4){
  targets=[];ride.drift=0;ride.duration=13.1;audio.play('call');
  checkpoint={score,shots,hits,retaliations,site:3,flight:true};
  health=100;
  message('共鸣成功　·　击碎迎面碎星',2.3);
 }
 vertical=0;audio.play('glide');
}
// 骑乘时视角在巨鳐背部随俯仰移动，玩家控制横向航线和瞄准。
const shardShape=new THREE.OctahedronGeometry(1);
const shards=Array.from({length:6},()=>{
 const body=new THREE.Group();world.add(body);body.visible=false;
 const crystal=new THREE.Mesh(shardShape,hot);
 crystal.scale.set(1.38,2.45,1.38);body.add(crystal);
 for(let i=0;i<6;i++){
  const rock=new THREE.Mesh(shardShape,white),angle=i*Math.PI/3;
  rock.position.set(1.72*Math.cos(angle),1.72*Math.sin(angle),0);
  rock.scale.set(.28,.47,.24);body.add(rock);
 }
 return body;
});
function skyRide(dt){
 const f=clamp((age-1.8)/12.2,0,1),mount=smooth(age/1.8),angle=f*pi;
 const beast=cast.boss.body;
 const steering=movement().x;
 ride.drift=clamp(ride.drift+steering*dt*16,-11,11);
 const x=(ride.drift+Math.sin(3*angle)*9)*Math.sin(angle);
 beast.position.set(x,17+44*smooth(f)+Math.sin(2*angle)*5,-76-140*(.45*f+.55*f*f));
 beast.rotation.set(Math.sin(angle)*.29,pi,-.23*Math.sin(3*angle)-steering*.17);
 pos.copy(ride.origin).lerp(beast.position.clone().add(vec(0,11,19)),mount);
 pos.y+=Math.sin(pi*mount)*10;
 if(age<1.8){
  rot.x=ride.pitch*(1-mount)-.31*mount;
  rot.y=ride.yaw*(1-mount);
  thread(getPos(rig.arms[0].orb),beast.position,cyan,.04,.046);
 }else if(age<2.65)rot.x=THREE.MathUtils.damp(rot.x,.025,5,dt);
 rot.z=beast.rotation.z*.55;
 const n=targets.length;
 if(n<shards.length&&age>2.5+n*1.45){
  const body=shards[n];body.visible=true;
  const start=pos.clone().add(vec((n%2?1:-1)*(5+n),2+(n%3)*2,-47));
  targets.push({body,hp:2,max:2,r:2.6,shard:true,start,born:age,lock:pos.clone()});
  soundAt('warning',start);
 }
 for(const t of available()){
  const u=clamp((age-t.born)/2.12,0,1);
  t.body.position.copy(t.start).lerp(vec(t.lock.x,pos.y,pos.z),u);
  t.body.rotation.set(age,age*2,age*1.5);
  if(u>=.945){
   if(guard>0)strike(t,2,true);
   else{if(Math.abs(pos.x-t.lock.x)<4)damage(13);t.hp=0;t.body.visible=false}
  }
 }
 if(age>12){
  if(age-dt<=12)audio.play('gate');
  rot.y=THREE.MathUtils.damp(Math.atan2(Math.sin(rot.y),Math.cos(rot.y)),0,5,dt);
  rot.x=THREE.MathUtils.damp(rot.x,.05,5,dt);
 }
 if(age>=ride.duration){
  ride.entry=beast.position.clone();ride.bank=beast.rotation.z;
  transition('orbit');targets=[];score+=1000;audio.play('horizon');
 }
}
// 越过天门后镜头从背部缓慢拉远，让玩家看见刚救下的巨鳐展开双翼。
function orbitFlight(){
 const f=smooth(age/4.4),beast=cast.boss.body;
 beast.position.copy(ride.entry);beast.position.z-=age*22;
 beast.position.x+=f*9;beast.position.y+=f*3;
 beast.rotation.set(.065+f*.06,pi-f*.33,ride.bank*(1-f)-f*.27);
 pos.copy(beast.position).add(vec(-8*f,11-5*f,19+31*f));
 rot.set(.05-f*.025,-f*.03,beast.rotation.z*(1-f)*.55);
 if(age>=4.4)stop('win');
}
function fly(dt){
 if(stage==='exit'){skyRide(dt);return}
 if(stage==='orbit'){orbitFlight();return}
 if(stage==='drop'){
  const f=clamp(age/5,0,1);
  pos.set(3*Math.sin(pi*f),7.65+26.35*(1-smooth(f)),49.5+55.5*(1-f)**1.34);
  rot.x=-.145+.275*smooth(f)-.22*Math.sin(f*pi);
  rot.y=.062*Math.sin(f*tau);rot.z=.065*Math.sin(f*tau);
  if(f>=1)land(0);
 }else{
  const f=clamp(age/ride.duration,0,1),blend=smooth(f);
  pos.copy(ride.origin).lerp(ride.end,blend);
  pos.y+=Math.sin(f*pi)*14;
  const steer=movement();
  pos.x+=Math.sin(f*pi)*steer.x*6;
  const dir=ride.hook.clone().sub(pos);
  const yaw=Math.atan2(-dir.x,-dir.z);
  const wrap=(angle)=>Math.atan2(Math.sin(angle),Math.cos(angle));
  rot.y=(ride.yaw+wrap(yaw-ride.yaw)*smooth(f*4));
  rot.y=wrap(rot.y)*(1-smooth((f-.52)*2.16));
  const pitch=.18-.53*Math.sin(pi*f);
  rot.x=THREE.MathUtils.lerp(ride.pitch,pitch,smooth(f*4));
  rot.z=Math.sin(f*tau)*.14;
  if(f>=1)land(ride.index);
 }
}
const tau=2*pi;
function move(dt){
 const airborne=['drop','ride','exit','orbit'].includes(stage);
 const flightTime=stage==='drop'?5:ride?.duration||1;
 let sway=.003*Math.sin(clock*2);
 if(airborne){fly(dt);run=0}
 else{
  const s=islands[site],offset=movement().applyAxisAngle(up,rot.y);
  const sprint=touch.input.sprint||keys.has('ShiftLeft')||keys.has('ShiftRight');
  run=THREE.MathUtils.damp(run,sprint&&offset.lengthSq()>.34?1:0,7,dt);
  const motion=offset.multiplyScalar(dt*(sprint?9.3:5.85));
  if(dashTime>0)motion.copy(dashVector).multiplyScalar(dt*27);
  pos.add(motion);
  const dx=pos.x-s.x,dz=pos.z-s.z,len=Math.hypot(dx,dz);
  if(len>s.r-1.15){
   pos.x=s.x+(s.r-1.15)*dx/len;pos.z=s.z+(s.r-1.15)*dz/len;
  }
  vertical-=20*dt;pos.y+=vertical*dt;
  if(pos.y<=s.y+1.65){
   if(vertical<-4){impact=.56;audio.play('land')}
   pos.y=s.y+1.65;vertical=0;
   footstep+=motion.length();
   if(footstep>1.84){footstep=0;audio.play('step')}
   stepCycle+=motion.length()*1.7;
   sway+=Math.sin(stepCycle*2)*.009*clamp(motion.length()/dt*.15,0,1);
  }
  rot.z=THREE.MathUtils.damp(rot.z,shock*.046*Math.sin(clock*54)+dashTime*.29,18,dt);
 }
 const portrait=clamp((1-camera.aspect)*1.9,0,1);
 impact=Math.max(0,impact-dt*2.45);
 camera.fov=72+run*5+portrait*30+dashTime*48+(stage==='orbit'?-10*smooth(age/4.4):airborne?Math.sin(pi*clamp(age/flightTime,0,1))*17:0);
 camera.updateProjectionMatrix();camera.updateMatrixWorld();
 rig.device.position.y=-.065*run-.072*Math.sin(impact*pi);
 rig.device.rotation.z=.017*run*Math.sin(stepCycle);
 rig.update(clock,dt,Math.min(1,guard*3),airborne?1:0,sway,camera.aspect);
 if(stage==='ride'&&age<1.99)thread(getPos(rig.arms[0].orb),ride.hook,cyan,.026,.044);
}
const pins=Array.from({length:6},()=>{
 const el=document.createElement('div');el.className='pin';el.innerHTML='<i></i><span></span>';
 ui('nav').appendChild(el);return el;
});
let pin=0;
function mark(p,text='',hot=false,selected=false){
 const el=pins[pin++],v=p.clone().applyMatrix4(camera.matrixWorldInverse);
 const projected=p.clone().project(camera);
 const margin=text?Math.min(.34,154/innerWidth):.058;
 const edge=v.z>=0||Math.abs(projected.x)>1-margin||Math.abs(projected.y)>.78;
 const a=Math.atan2(-v.y,v.z<0?v.x:Math.sign(v.x||1)*Math.max(Math.abs(v.x),v.z));
 const x=edge?Math.cos(a)*(1-margin):projected.x,y=edge?-Math.sin(a)*.58:projected.y;
 el.hidden=false;el.className='pin'+(hot?' hot':'')+(selected?' chosen':'')+(edge?' out':'');
 el.style.left=(50+50*x)+'%';el.style.top=(50-50*y)+'%';
 el.firstChild.style.transform='rotate('+(edge?a:.785)+'rad)';
 el.lastChild.textContent=text;
 el.lastChild.style.display=text?'block':'none';
}
function navigate(){
 pin=0;waypoint=null;
 camera.getWorldDirection(aim);
 const options=links.map(index=>{
  const point=index===4?cast.boss.body.position.clone().add(vec(0,7,4)):getPos(cast.gates[index].anchor);
  const delta=point.clone().sub(pos);
  return {index,pos:point,distance:Math.round(delta.length()),dot:delta.normalize().dot(aim)};
 });
 for(const link of options)if(!waypoint||waypoint.dot<link.dot)waypoint=link;
 for(const link of options)mark(link.pos,(link.index===4?'骑乘':islands[link.index].name)+' · '+link.distance+' m',false,link===waypoint);
 if(isCombat()){
  for(const foe of available()){
   const p=targetPosition(foe);
   if(p.clone().sub(pos).normalize().dot(aim)<.62)mark(p,'',true);
  }
 }
 for(let i=pin;i<pins.length;i++)pins[i].hidden=true;
}
const protect=ui('touchDeck').querySelector('[data-pad=focus]');
const pull=ui('touchDeck').querySelector('[data-pad=reload]');
function hud(){
 ui('hud').classList.toggle('orbit',stage==='orbit');
 ui('hud').classList.toggle('drop',stage==='drop');
 if(stage==='drop')ui('location').style.opacity=smooth(age/.56)*(1-smooth((age-4.2)/.7));
 ui('hp').textContent=health;ui('life').style.width=health+'%';
 ui('score').textContent=String(score).padStart(5,'0');
 ui('wave').textContent=names[stage]+(stage==='exit'?'':isCombat()?' / '+available().length:'  '+done.length+'/2');
 ui('hud').classList.toggle('guard',guard>0);ui('hud').classList.toggle('critical',health<26);
 ui('ammo').textContent=guard>0?'反弹中':guardCD>0?'反弹 '+guardCD.toFixed(1):'反弹就绪';
 ui('ammo').style.setProperty('--power',(100-guardCD*100/2.15)+'%');
 ui('dashLabel').textContent=dashCD?'闪避 '+dashCD.toFixed(1)+' s':'闪避就绪';
 ui('dash').dataset.cooling=String(dashCD>0);
 ui('boss').hidden=stage!=='boss';
 if(stage==='boss'){
  const life=Math.ceil(targets.reduce((s,t)=>s+t.hp,0)*100/30)+'%';
  ui('bossLife').style.width=life;ui('integrity').textContent=life;
 }
 ui('cross').className=kill>0?'kill':hit>0?'hit':'';
 ui('cross').style.opacity=walking()?1:0;
 ui('bonus').style.opacity=clamp(bonus*3,0,1);
 ui('red').style.opacity=shock*.9;
 const action=touchMode?'点牵引':'按 E',parry=touchMode?'点反弹':'右键反弹';
 const hints={
  drop:'随气流滑翔至望潮台',choose:links.length===2?'转向选岛　·　'+action+' 跨海':action+' 前往'+islands[links[0]]?.name,
  ride:'左右移动调整滑翔',flock:'击落掠翼　·　俯冲时'+parry,
  mill:'瞄准橙色轮芯　·　跳跃躲避震潮',boss:'击破三眼　·　'+parry+' 回复生命',
  fall:'巨鳐已挣脱控制',extract:action+' 骑上巨鳐',exit:'左右滑翔　·　击碎迎面碎星'
 };
 ui('hint').textContent=hints[stage]||'';
 if(touchMode){
  touch.update(dashCD,0);pull.classList.toggle('ready',!!waypoint);
  protect.setAttribute('aria-pressed',String(guard>0));
  protect.classList.toggle('cooling',guardCD>0&&!guard);
 }
}

function stop(mode){
 audio.room(false);
 if(mode!=='pause'){
  audio.play(mode);
  if(score>best())saveSetting('tideBest',score);
  record();
 }
 state=mode;held=queued=false;keys.clear();touch.reset();
 if(document.pointerLockElement)document.exitPointerLock();
 ui('veil').style.display='flex';ui('hud').style.display='none';ui('red').style.opacity=0;
 ui('title').textContent=mode==='pause'?'潮汐暂停':mode==='win'?'穿越成功':'潮汐吞没';
 ui('brief').textContent=`${names[stage]}　·　${score} 分　·　${retaliations} 次反弹　·　命中 ${Math.round(hits*100/Math.max(1,shots))}%`;
 ui('go').textContent=mode==='pause'?'继续行动　→':mode==='lost'?'当前岛重试　→':'再次跃下　→';
}
function start(event){
 if(state==='play')return;
 if(event?.pointerType==='touch'||event?.pointerType==='pen')touchMode=true;
 else if(event?.pointerType==='mouse'&&matchMedia('(pointer: fine)').matches)touchMode=false;
 document.documentElement.classList.toggle('touch',touchMode);
 audio.start();audio.room(true);
 if(state!=='pause')reset();
 state='play';
 ui('veil').style.display='none';ui('hud').style.display='block';
 lockCursor();
}
function lockCursor(){
 if(touchMode||document.pointerLockElement)return;
 const fallback=()=>{if(state==='play')message('按住鼠标拖动瞄准　/　单击重新捕获',2)};
 if(!renderer.domElement.requestPointerLock){fallback();return}
 try{renderer.domElement.requestPointerLock()?.catch(fallback)}catch{fallback()}
}
ui('go').onclick=start;
document.addEventListener('pointerlockchange',()=>{if(!touchMode&&!document.pointerLockElement&&state==='play')stop('pause')});

function update(dt){
 clock+=dt;age+=dt;audio.update(dt,stage,pos.y);
 // 光先到达，隔着海峡的滚雷稍后传来。俯冲掠过头顶时另有近处的风压声。
 const phase=clock%17.7;
 flash=stage==='orbit'||stage==='exit'?0:Math.exp(-Math.pow((phase-6.45)/.255,2));
 if(phase>=7.6&&phase-dt<7.6&&stage!=='exit'&&stage!=='orbit')audio.play('roll',.47);
 if((stage==='drop'&&age>=2.16&&age-dt<2.16)||(stage==='boss'&&age%15>=11.12&&age%15-dt<11.12))audio.play('pass',stage==='drop'?.74:-.8);
 dashCD=Math.max(0,dashCD-dt);dashTime=Math.max(0,dashTime-dt);
 shock=Math.max(0,shock-dt*1.93);guard=Math.max(0,guard-dt);guardCD=Math.max(0,guardCD-dt);
 cool-=dt;hit-=dt;kill-=dt;bonus-=dt;
 if((notice-=dt)<=0)ui('msg').textContent='';
 if((alertTime-=dt)<=0)ui('alert').textContent='';
 move(dt);
 if(state!=='play')return;
 cast.update(clock,dt,stage,age,targets,links,pos,attack,done);
 navigate();
 if((held||queued)&&cool<=0){fire();queued=false}
 if(isCombat()){
  incoming(dt);
  if(!health){stop('lost');return}
  if(stage!=='exit'&&!available().length){
   const final=stage==='boss';clearIncoming();
   score+=500;if(!final)done.push(site);
   health=Math.min(health+30,100);
   guard=guardCD=0;
   transition(final?'fall':'choose');
   camera.rotation.y=0;
   audio.play(final?'call':'wave');
   if(final){
    const beast=cast.boss.body;
    beast.userData.release={position:beast.position.clone(),pitch:beast.rotation.x,yaw:beast.rotation.y,bank:beast.rotation.z};
    rot.x=.21;message('控制解除　·　巨鳐重获自由',2.4)
   }
   else{
    const next=islands[links[0]];
    rot.y=Math.atan2(pos.x-next.x,pos.z-next.z);rot.x=.12;
   }
  }
 }
 if(stage==='fall'){
  if(age<2.7&&Math.floor(age*6)!==Math.floor((age-dt)*6)){
   const p=cast.boss.body.position.clone().add(vec(Math.random()*20-10,Math.random()*4,0));
   burst(p,true);sparks(p,17,hot);
  }
  if(age>3.8){transition('extract');rot.set(.33,0,0)}
 }
 if(stage==='boss')storm=Math.min(1,storm+dt*.22);
 else storm=Math.max(0,storm-dt*.38);
 surge=stage==='fall'?Math.sin(pi*age/3.8):stage==='exit'?smooth((age-11.2)/2.5):0;
 flashes.batch.count=streaks.batch.count=0;
 for(let i=effects.length-1;i>=0;i--){
  const fx=effects[i];fx.life-=dt;
  if(fx.speed){
   fx.speed.y-=dt*13;fx.line.position.addScaledVector(fx.speed,dt);
   fx.line.scale.multiplyScalar(Math.exp(-dt));
  }
  if(fx.life<=0){fx.line.userData.free.push(fx.line);effects.splice(i,1);continue}
  const batch=fx.speed?flashes.batch:streaks.batch;
  if(batch.count>=batch.instanceMatrix.count)continue;
  fx.line.updateMatrix();batch.setMatrixAt(batch.count,fx.line.matrix);
  batch.setColorAt(batch.count++,fx.line.userData.color);
 }
 for(const {batch} of [flashes,streaks])if(batch.count){batch.instanceMatrix.needsUpdate=true;batch.instanceColor.needsUpdate=true}
 updateBursts(dt);hud();
}
let previousTime=performance.now(),paintMenu=true;
function frame(now){
 adapt((now-previousTime)/1000);
 const dt=clamp((now-previousTime)/1000,.0001,.075);previousTime=now;
 if(state==='intro'||state==='play'||paintMenu){
  paintMenu=false;rig.device.visible=state==='play';
  if(state==='intro'){
   menuTime+=dt;
   const portrait=camera.aspect<1;
   camera.fov=portrait?75:59;
   pos.set(-8+Math.cos(menuTime*.17)*4,29+Math.sin(menuTime*.24)*2,portrait?103:91);
   camera.lookAt(portrait?0:-28,portrait?12:23,-29);
   camera.updateProjectionMatrix();cast.update(menuTime,dt,'menu',0,[],[],pos,attack,[],portrait);
  }else if(state==='play')update(dt);
  const orbit=stage==='orbit';
  if(orbit)rig.device.visible=false;
  const warp=orbit?1-smooth(age/1.25):stage==='exit'?smooth((age-11.9)/1.2):0;
  sea.update(state==='intro'?menuTime:clock,storm,surge,orbit?age+.001:0,pos,flash);
  graphics.draw(sea.water,rig.device,clock,warp);
 }
 requestAnimationFrame(frame);
}
addEventListener('resize',()=>{resize();paintMenu=true});
addEventListener('keydown',event=>{
 if(state!=='play')return;
 keys.add(event.code);
 if(event.code==='KeyE'&&!event.repeat)grapple();
 if(event.code==='KeyQ'&&!event.repeat)dash();
 if(event.code==='Escape')stop('pause');
 if(event.code==='Space')jump();
});
addEventListener('keyup',event=>keys.delete(event.code));
addEventListener('blur',()=>{if(state==='play')stop('pause')});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&state==='play')stop('pause')});
matchMedia('(orientation: portrait)').addEventListener('change',()=>{if(touchMode)touch.reset()});
addEventListener('contextmenu',event=>event.preventDefault());
renderer.domElement.onmousedown=event=>{
 if(state!=='play'||touchMode)return;
 lockCursor();
 if(!event.button){held=true;queued=true}
 if(event.button===2)defend();
};
addEventListener('mouseup',event=>{if(touchMode)return;if(!event.button)held=false;});
function rotate(dx,dy,base){
 if(!walking())return;
 const sens=base*Number(ui('sens').value)/100;
 camera.rotation.y-=dx*sens;
 camera.rotation.x=clamp(camera.rotation.x-dy*sens,-1.5,1.5);
}
addEventListener('mousemove',event=>{
 if(touchMode||state!=='play'||(!document.pointerLockElement&&!event.buttons))return;
 rotate(event.movementX,event.movementY,.002);
});

requestAnimationFrame(frame);
ui('go').disabled=false;ui('go').textContent='跃入海峡　→';
sea.enrich();
