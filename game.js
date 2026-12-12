import * as THREE from './three.module.js';
import { createAudio } from './audio.js';
import { createGraphics } from './graphics.js';
import { buildHangar,covers } from './hangar.js';
import { createEmitter } from './emitter.js';
import { createDrone } from './drone.js';
import { bindTouch } from './touch.js';

const ui=id=>document.getElementById(id), vec=(...args)=>new THREE.Vector3(...args);
const mobile=document.documentElement.classList.contains('touch');
let touchMode=mobile;
const renderer=new THREE.WebGLRenderer({powerPreference:'high-performance'});
document.body.prepend(renderer.domElement);
renderer.shadowMap.enabled=true;
renderer.shadowMap.type=THREE.PCFSoftShadowMap;
renderer.toneMapping=THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure=1.1;
const world=new THREE.Scene(), camera=new THREE.PerspectiveCamera(70,1,.035,90);
world.add(camera);camera.rotation.order='YXZ';
const graphics=createGraphics(renderer,world,camera,mobile);
const hall=await buildHangar(world,renderer,graphics);
const emitter=createEmitter();
const {device,tip}=emitter;
camera.add(device);
const pool=Array.from({length:5},(_,index)=>createDrone(index===4));
const cube=new THREE.BoxGeometry();
function box(position,size,mat){
 const object=new THREE.Mesh(cube,mat);
 object.position.set(...position);object.scale.set(...size);world.add(object);
 return object;
}
const lit=color=>new THREE.MeshBasicMaterial({color:new THREE.Color(color).multiplyScalar(5)});
const white=lit(0xffeeaa),cyan=lit(0x24edff),hot=lit(0xff3c10);
const flash=new THREE.PointLight(0x47eeff,0,3);
tip.add(flash);
const glowCanvas=document.createElement('canvas');glowCanvas.width=glowCanvas.height=128;
const paint=glowCanvas.getContext('2d'),gradient=paint.createRadialGradient(64,64,0,64,64,64);
for(const [stop,color] of [[0,'#fff'],[.22,'#ffffff88'],[.55,'#ffffff24'],[1,'#ffffff00']])gradient.addColorStop(stop,color);
paint.fillStyle=gradient;paint.fillRect(0,0,128,128);
const haze=new THREE.CanvasTexture(glowCanvas);
function halo(parent,color,size){const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:haze,color,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}));sprite.scale.setScalar(size);parent.add(sprite);return sprite}

const pulse=halo(tip,0x55ffff,.48);
// 爆裂光、冲击环与碎片共用对象池，反复重开不会不断分配 GPU 材质。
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
const cores=[],effects=[],keys=new Set(),eye=vec(),aim=vec();
let zoom=0;
let state='intro',health=100,ammo=30,wave=0,score=0,cool=0,charge=0,kick=0,held=false,focus=false,vertical=0,clock=0,delay=0,notice=0,hit=0;
const audio=createAudio();
const clamp=THREE.MathUtils.clamp;
function readSetting(key,fallback){
 try{return localStorage.getItem('rf.'+key)??fallback}catch{return fallback}
}
function saveSetting(key,value){
 try{localStorage.setItem('rf.'+key,value)}catch{/* 部分隐私模式下存储不可用，当前局仍可继续。 */}
}
const scale=()=>Number(ui('quality').value);
function resize(){graphics.resize(scale())}
if(mobile)ui('quality').value='0.65';
for(const key of ['sens','quality','volume']){
 const control=ui(key);
 const value=readSetting(key,control.value);
 if(key!=='quality'||[...control.options].some(opt=>opt.value===value))control.value=value;
 const apply=()=>{
  if(key!=='quality')ui(key+'Value').textContent=control.value+'%';
  if(key==='volume')audio.volume(control.value/100);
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
const best=()=>Number(readSetting('best',0));
function record(){
 ui('record').textContent=best()?`最佳得分　${String(best()).padStart(5,'0')}`:'';
}
record();
let dashCD=0,dashTime=0,footstep=0,bonus=0,kill=0,shock=0,nearWall=0,combo=0,lastKill=-10;
const dashVector=vec(),local=vec(),direction=vec();
function jump(){if(camera.position.y<=1.651)vertical=6}
const touch=bindTouch({
 active:()=>state==='play'&&touchMode,
 pause:()=>stop('pause'),dash,jump,reload,
 focus:on=>{focus=on},
 fire(on,cancelled){
  held=on;
  if(on)queued=!charge;
  if(cancelled)queued=false;
 },
 look(dx,dy){
  // 依短边缩放手指滑动量，横竖屏使用相同的转身距离。
  const sensitivity=(focus?1.18:2.05)/Math.max(310,Math.min(innerWidth,innerHeight));
  rotate(dx,dy,sensitivity);
 }
});
function movement(){
 const {x,z}=touch.input;
 const value=vec(keys.has('KeyD')-keys.has('KeyA')+x,0,keys.has('KeyS')-keys.has('KeyW')+z);
 return value.clampLength(0,1);
}
const arrows=pool.map(()=>{
 const arrow=document.createElement('i');
 arrow.className='bearing';arrow.hidden=true;ui('hud').appendChild(arrow);
 return arrow;
});
function bearing(core){
 const pos=local.copy(core.body.position).applyMatrix4(camera.matrixWorldInverse);
 const limit=-pos.z*Math.tan(camera.fov*Math.PI/360);
 const arrow=core.arrow;
 const x=pos.x/camera.aspect,y=-pos.y;
 arrow.hidden=limit>0&&Math.abs(x)<limit*.97&&Math.abs(y)<limit*.97;
 if(!arrow.hidden){
  const angle=Math.atan2(y,pos.z<0?x:(x<0?-1:1)*Math.max(Math.abs(x),pos.z*.3));
  arrow.style.left=(50+Math.cos(angle)*44)+'%';
  arrow.style.top=(50+Math.sin(angle)*37)+'%';
  arrow.style.transform='translate(-50%,-50%) rotate('+angle+'rad)';
  arrow.classList.toggle('alert',!!core.target);
 }
 return pos.x/Math.max(1,pos.length());
}
function dash(){
 if(dashCD>0)return;
 dashVector.copy(movement());
 if(!dashVector.lengthSq())dashVector.set(camera.position.x>0?-1:1,0,0);
 dashVector.normalize().applyAxisAngle(vec(0,1,0),camera.rotation.y);
 dashTime=.16;dashCD=2.8;audio.play('dash');
}
function message(text,time=1.5){ui('msg').textContent=text;notice=time}
function spawn(){
 wave++;health=Math.min(100,health+25);ammo=30;charge=0;message(`第 ${wave} 波  /  ${wave+2} 个核心`);audio.play('wave');
 for(let index=0;index<wave+2;index++){

  const {body,update}=pool[index],elite=index===4;
  world.add(body);
  const lane=([[-5.6,0,5.6],[-7.4,-2.4,2.4,7.4],[-8,-3.7,3.7,8,0]])[wave-1][index];
  body.position.set(lane,elite?5:3.35,-5+index%2*3);
  const maxHP=elite?14:3;
  body.scale.setScalar(elite?1.45:1);
  cores.push({body,update,elite,lane,maxHP,travel:0,arrow:arrows[index],phase:index*2.3,hp:maxHP,timer:2.6+index*.86,target:null,impact:0});
 }
}
let cleared=0,shots=0,hits=0,sway=0,queued=false;
const room=new THREE.Box3(vec(-11.9,0,-16.3),vec(11.9,11,16.3));
const ray=new THREE.Ray(),point=vec(),sphere=new THREE.Sphere(vec(),.87);
function obstruction(origin,direction){
 ray.set(origin,direction);
 let nearest=ray.intersectBox(room,point)?origin.distanceTo(point):45;
 for(const cover of covers)if(ray.intersectBox(cover,point))nearest=Math.min(nearest,origin.distanceTo(point));
 return nearest;
}
function reset(){
 for(const core of cores)world.remove(core.body);
 for(const effect of effects)world.remove(effect.line);
 cores.length=effects.length=0;
 updateBursts(1);
 ui('red').style.opacity=0;
 for(const arrow of arrows)arrow.hidden=true;
 dashCD=dashTime=shock=kill=footstep=nearWall=combo=bonus=0;lastKill=-10;
 hit=cleared=hits=shots=zoom=clock=charge=0;
 camera.position.set(0,1.65,12);
 camera.rotation.set(touchMode?.126:.065,0,0);
 wave=score=delay=vertical=cool=kick=sway=0;
 health=100;
 spawn();
}
function stop(mode){
 audio.room(false);
 if(mode!=='pause'){
  audio.play(mode);
  if(score>best())saveSetting('best',score);
  record();
 }
 state=mode;held=queued=focus=false;keys.clear();
 touch.reset();
 if(document.pointerLockElement)document.exitPointerLock();
 ui('veil').style.display='flex';
 ui('hud').style.display='none';
 ui('red').style.opacity=0;
 ui('title').textContent=mode==='pause'?'行动暂停':mode==='win'?'区域已净化':'信号丢失';
 ui('brief').textContent=`第 ${wave} 波　清除 ${cleared} 个核心　得分 ${score}　命中率 ${Math.round(hits/Math.max(1,shots)*100)}%`;
 ui('go').textContent=mode==='pause'?'继续行动　→':'重新行动　→';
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
function reload(){if(!charge&&ammo<30){charge=1.25;audio.play('charge');message('正在充能…',1.25)}}
function beam(start,end,mat){
 const line=box(start.clone().lerp(end,.5).toArray(),[.021,.021,start.distanceTo(end)],mat);
 line.lookAt(end);effects.push({line,life:.068});
}
function sparks(end,total,mat){
 for(let index=0;index<total;index++){
  const line=box(end.toArray(),[.023,.023,.13],index%2?white:mat);
  const speed=vec(Math.random()-.5,Math.random()-.25,Math.random()-.5).multiplyScalar(11);
  line.lookAt(end.clone().add(speed));
  effects.push({line,life:.12+Math.random()*.35,speed});
 }
}
function fire(){
 ammo--;shots++;cool=.105;kick=1;audio.play('fire');
 camera.getWorldDirection(aim);eye.copy(camera.position);
 let distance=obstruction(eye,aim),victim;
 for(const core of cores){
  sphere.center.copy(core.body.position);sphere.radius=.87*core.body.scale.x;
  if(ray.intersectSphere(sphere,point)&&eye.distanceTo(point)<distance){distance=eye.distanceTo(point);victim=core}
 }
 const end=eye.clone().addScaledVector(aim,distance);
 beam(tip.getWorldPosition(vec()),end,cyan);
 if(victim){
  hits++;hit=.12;score+=10;audio.play('impact');victim.hp--;victim.impact=1;
  if(!victim.hp){
   world.remove(victim.body);cores.splice(cores.indexOf(victim),1);
   cleared++;victim.arrow.hidden=true;
   combo=clock-lastKill<2.5?combo+1:1;
   lastKill=clock;bonus=.8;kill=.17;
   const bounty=(victim.elite?400:100)+25*(combo-1);
   score+=bounty;
   ui('bonus').textContent='+'+bounty+(combo>1?'　'+combo+' 连击':'');
   audio.play('break');
   burst(victim.body.position,victim.elite);
   sparks(victim.body.position,26,hot);
   if(!cores.length){delay=2;message(wave===3?'区域安全':'区域清空　/　下一波即将抵达',2)}
  }else sparks(end,4,hot);
 }else sparks(end,4,cyan);
 if(!ammo&&cores.length)reload();
}
function move(delta){
 const motion=movement().applyAxisAngle(vec(0,1,0),camera.rotation.y);
 const speed=focus?3:(touch.input.sprint||keys.has('ShiftLeft')||keys.has('ShiftRight'))?8:5;
 motion.multiplyScalar(delta*speed);
 // 闪避也走普通碰撞，不会因为速度高而直接穿过掩体。
 if(dashTime>0)motion.copy(dashVector).multiplyScalar(21*Math.min(delta,dashTime));
 dashCD=Math.max(0,dashCD-delta);
 dashTime=Math.max(0,dashTime-delta);
 const position=camera.position;
 vertical-=17*delta;
 position.y=Math.max(1.65,position.y+vertical*delta);
 if(position.y===1.65){
  if(vertical<-3)audio.play('land');
  vertical=0;
 }
 const start=position.clone();
 for(const axis of ['x','z']){
  const previous=position[axis],bound=axis==='x'?11.05:15.42;
  position[axis]=clamp(previous+motion[axis],-bound,bound);
  if(covers.some(cover=>position.x>cover.min.x-.35&&position.x<cover.max.x+.35&&position.z>cover.min.z-.35&&position.z<cover.max.z+.35))position[axis]=previous;
 }
 const travel=start.distanceTo(position);
 if(!vertical&&!dashTime){
  footstep+=travel;
  if(footstep>1.83){audio.play('step');footstep=0}
 }
 sway=THREE.MathUtils.damp(sway,travel>.001&&!vertical?speed*.0018:0,12,delta);
 zoom=THREE.MathUtils.damp(zoom,Number(focus),16,delta);
 camera.rotation.z=THREE.MathUtils.damp(camera.rotation.z,dashTime?.034:shock*Math.sin(clock*46)*.022,15,delta);
 const cycle=Math.sin(charge*Math.PI/1.25);
 const space=obstruction(camera.position,camera.getWorldDirection(direction));
 nearWall=THREE.MathUtils.damp(nearWall,clamp((1.22-space)*1.24,0,1),18,delta);
 const bob=clock*6;
 const portrait=touchMode?clamp((1-camera.aspect)*1.85,0,1):0;
 device.position.set((.23-.104*portrait)*(1-zoom)+.005*zoom+Math.cos(bob)*sway,
  -.2+.05*zoom-kick*.012+Math.sin(bob*2)*sway+Math.sin(clock*1.9)*.0025-nearWall*.09,
  -.66+kick*.036+cycle*.065+nearWall*.12);
 device.rotation.x=kick*.063-cycle*.47-nearWall*.82;
 device.rotation.z=-cycle*.32+Math.cos(bob)*sway;
 camera.fov=70+28*portrait-(22+9*portrait)*zoom+dashTime*41+kick*.35;
 camera.updateProjectionMatrix();
 camera.updateMatrixWorld();
}
function updateHUD(){
 if(touchMode)touch.update(dashCD,charge);
 ui('hp').textContent=health;
 ui('life').style.width=health+'%';
 ui('hud').classList.toggle('critical',health<=25);
 ui('ammo').textContent=String(ammo).padStart(2,'0')+' / 30';
 ui('score').textContent=String(score).padStart(5,'0');
 ui('wave').textContent='0'+wave+' / 03';
 ui('dashLabel').textContent=dashCD>0?'闪避　'+dashCD.toFixed(1)+' s':'闪避就绪';
 ui('dash').dataset.cooling=String(dashCD>0);
 const boss=cores.find(core=>core.elite);
 ui('boss').hidden=!boss;
 if(boss){
  const percent=Math.ceil(100*boss.hp/boss.maxHP)+'%';
  ui('bossLife').style.width=percent;
  ui('integrity').textContent=percent;
 }
 ui('bonus').style.opacity=clamp(bonus*3,0,1);
 ui('cross').className=kill>0?'kill':hit>0?'hit':'';
 ui('cross').style.setProperty('--gap',7-zoom*2+sway*120+kick*6+'px');
 ui('red').style.opacity=shock;
}
function pilot(core,delta){
 const position=core.body.position;
 core.timer-=delta;
 const duration=core.elite?.82:1.03;
 if(!core.target){
  core.travel+=delta;
  const orbit=core.travel+core.phase;
  const lateral=1.12+wave*.13;
  // 各自保留横向航道，逼近后回旋。贴近玩家时提高飞行高度，避免穿过相机。
  position.x=THREE.MathUtils.damp(position.x,core.lane+Math.sin(orbit*1.08)*lateral,4,delta);
  const distance=Math.hypot(camera.position.x-position.x,camera.position.z-position.z);
  const rise=clamp(3.6-distance,0,2.1);
  const height=(core.elite?5.1:3.67)+.51*Math.sin(orbit*1.6)+rise;
  position.y=THREE.MathUtils.damp(position.y,height,6,delta);
  const depth=core.elite?-1.75:2.1+Math.sin(orbit*.85)*3.5;
  position.z=THREE.MathUtils.damp(position.z,depth,.46,delta);
  if(core.timer<duration){
   core.target=camera.position.clone();
   audio.play('warning',bearing(core));
  }
 }
 const pan=bearing(core);
 core.body.lookAt(camera.position);
 core.impact=Math.max(0,core.impact-delta*6);
 core.update({time:clock,delta,lock:core.target?clamp(1-core.timer/duration,0,1):0,hit:core.impact,hp:core.hp/core.maxHP});
 if(core.timer>0)return;
 const vector=core.target.clone().sub(position);
 const distance=vector.length();
 const limit=obstruction(position,vector.normalize());
 const end=position.clone().addScaledVector(vector,Math.min(limit,distance+.55));
 beam(position,end,hot);
 audio.play('enemy',pan);
 if(limit<distance)sparks(end,5,hot);
 else if(core.target.distanceTo(camera.position)<(core.elite?1.68:1.28)){
  health=Math.max(0,health-(core.elite?21:12));
  shock=.9;audio.play('damage',pan);
 }
 core.target=null;
 core.timer=core.elite?2.34:4.3-wave*.47+Math.random()*.68;
}
function combat(delta){
 clock+=delta;cool-=delta;notice-=delta;hit-=delta;kill-=delta;bonus-=delta;
 kick=Math.max(0,kick-delta*10);
 shock=Math.max(0,shock-delta*2.1);
 move(delta);
 if(notice<=0)ui('msg').textContent='';
 if(charge){
  charge=Math.max(0,charge-delta);
  if(!charge){ammo=30;audio.play('ready')}
 }
 if((held||queued)&&!charge&&cool<=0&&ammo){fire();queued=false}
 for(const core of cores)pilot(core,delta);
 // 最后一次清除时只放慢碎片和冲击波，镜头、输入与结算仍按真实时间推进。
 const fxStep=wave===3&&!cores.length&&delay>1.35?delta*.28:delta;
 for(let i=effects.length-1;i>=0;i--){
  const effect=effects[i];
  if(effect.speed){
   effect.speed.y-=fxStep*15;
   effect.line.position.addScaledVector(effect.speed,fxStep);
   if(effect.line.position.y<.03)effect.life=0;
   effect.line.scale.multiplyScalar(Math.exp(-2.5*fxStep));
  }
  if((effect.life-=effect.speed?fxStep:delta)<=0){world.remove(effect.line);effects.splice(i,1)}
 }
 updateBursts(fxStep);
 flash.intensity=kick*2.1;pulse.visible=kick>.45;
 emitter.update({time:clock,delta,charge,kick,ammo,focus:zoom});
 updateHUD();
 if(!health)stop('lost');
 else if(!cores.length&&(delay-=delta)<=0){
  if(wave===3)stop('win');else spawn();
 }
}
let previousTime=performance.now(),paintMenu=true;
function frame(now){
 const delta=Math.min(.06,(now-previousTime)/1000);previousTime=now;
 if(state==='play'||paintMenu){
  paintMenu=false;
  if(state==='intro'){
   camera.position.set(2,1.75,12);camera.lookAt(-1,2,-6);
   device.visible=false;
  }
  if(state==='play'){device.visible=true;combat(delta)}
  hall.update(clock,wave===3&&cores.length>0);graphics.draw(hall.ground,device,clock);
 }
 requestAnimationFrame(frame);
}
addEventListener('resize',()=>{resize();paintMenu=true});
addEventListener('keydown',event=>{
 if(state!=='play')return;
 keys.add(event.code);
 if(event.code==='KeyR')reload();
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
 if(!event.button){held=true;queued=!charge}
 if(event.button===2)focus=true;
};
addEventListener('mouseup',event=>{if(touchMode)return;if(!event.button)held=false;if(event.button===2)focus=false});
function rotate(dx,dy,base){
 const sens=base*Number(ui('sens').value)/100;
 camera.rotation.y-=dx*sens;
 camera.rotation.x=clamp(camera.rotation.x-dy*sens,-1.5,1.5);
}
addEventListener('mousemove',event=>{
 if(touchMode||state!=='play'||(!document.pointerLockElement&&!event.buttons))return;
 rotate(event.movementX,event.movementY,focus?.001:.002);
});
requestAnimationFrame(frame);
ui('go').disabled=false;ui('go').textContent='进入大厅　→';
