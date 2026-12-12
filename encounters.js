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
// 分叉长翼，前缘、飞羽和尾翎各有独立的弯折相位。
function kestrel(world,index){
 const body=group(world);
 mesh(body,orb,dark,0,0,0,.81,.61,1.54);
 mesh(body,jewel,gold,0,.34,.52,.78,.43,1.26);
 mesh(body,orb,plasma,0,.06,1.13,.56,.46,.48);
 mesh(body,hoop,pearl,0,.04,1.33,.6,.6,1.5);
 const wings=[];
 for(const s of [-1,1]){
  const wing=group(body,s*.6,0,.33);
  mesh(wing,jewel,enamel,s*1.05,0,-.22,1.55,.23,.87).rotation.y=s*.21;
  mesh(wing,jewel,plasma,s*1.02,.02,.36,1.18,.085,.16).rotation.y=s*.22;
  const tip=group(wing,2.18*s,0,-.45);
  for(let i=0;i<4;i++){
   const fin=mesh(tip,jewel,[gold,dark,enamel,dark][i],s*(.9-i*.26),0,-.81-i*.28,.34,.11,1.9-i*.18);
   fin.rotation.y=s*(-.91+i*.19);
  }
  mesh(body,jewel,plasma,s*.36,.05,-1.73,.14,.095,1.37).rotation.y=-s*.20;
  wings.push({wing,tip,s});
 }
 return {body,index,anim(t,dive){
   const phase=4.8*t+index*2.38;
   for(const {wing,tip,s} of wings){
    wing.rotation.z=s*(.1+.68*Math.sin(phase)*(1-dive)-dive*.36);
    tip.rotation.z=-s*(.46+.63*Math.sin(phase+.98)*(1-dive));
    tip.rotation.y=s*dive*.94;
   }
 }};
}
export function createEncounters(world,rust){
 // 潮轮的叶片和轮毂以盐蚀钢板为基底，只保留四个热源辨认目标。
 const blade=alloy(0xd1c9b7,.53),oxide=alloy(0x936148,.39);
 for(const mat of [blade,oxide]){mat.map=rust;mat.roughness=.67}
 const boss=createLeviathan();world.add(boss.body);
 const flock=[0,1,2,3,4].map(i=>kestrel(world,i));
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
 const gates=islands.map(({x,y,z},i)=>{
  const anchor=group(world,x,y+6.3,z);
  mesh(anchor,box,dark,0,-3.22,0,.17,6.44,.17);
  mesh(anchor,box,oxide,0,-.6,0,.45,1.48,.45);
  mesh(anchor,box,ice,0,.29,0,.32,.48,.32);
  return {anchor,i};
 });
 function enter(stage){
  if(stage==='flock')return flock.map(({body},i)=>({body,i,hp:3,max:3,r:1.68,next:2+i*1.25}));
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
   const p=i*1.32+u*.72;
   const cruise=V(-26+(i-2)*6.35+Math.sin(p)*3.6,14+2.56*Math.cos(1.4*p)+i%2*2,-13+6*Math.sin(p*.89));
   let plunge=0;
   if(active){
    if(age>=foe.next&&!foe.dive){
     foe.dive={origin:cruise.clone(),end:player.clone(),start:age};
     attack('mark',foe);
    }
    if(foe.dive){
     const {origin,end,start}=foe.dive,l=age-start;
     const progress=T.MathUtils.clamp((l-.67)/1.20,0,1);
     const back=T.MathUtils.clamp((l-1.87)/1.65,0,1);
     plunge=Math.sin(progress*pi*.5)*(1-back);
     if(l<1.87){
      cruise.copy(origin).lerp(end,progress*progress);
      cruise.y+=Math.sin(progress*pi)*2.6;
     }else{
      if(!foe.dive.hit){attack('ram',foe,end);foe.dive.hit=true}
      cruise.lerp(end,1-back);
      cruise.x+=Math.sin(back*pi)*(i%2?10:-10);
      cruise.y+=Math.sin(back*pi)*9;
      if(back>=1){foe.dive=null;foe.next=age+3.7}
     }
    }
   }
   body.position.copy(cruise);
   body.lookAt(active?player:V(-26,13,28));
   body.rotateZ(.23*Math.cos(p)+plunge*.75);
   bird.anim(t,plunge);
  }
  mill.visible=stage!=='exit'&&stage!=='orbit';
  rim.rotation.z+=dt*(stage==='mill'?.43:done.includes(2)?0:.13);

  blades.forEach((cell,i)=>cell.visible=stage==='mill'?targets[i].hp>0:!done.includes(2));
  const creature=boss.body;
  const vitals=stage==='boss'?targets.map(a=>a.hp/a.max):[1,1,1];
  let charge=0,fall=0;
  creature.visible=true;
  if(stage==='menu'){
   creature.position.set((portrait?-6:8)+Math.sin(t*.44)*(portrait?4:8),(portrait?39:29)+Math.cos(t*.87)*3,(portrait?13:14)+Math.sin(t*.53)*7);
   creature.rotation.set(.14,-.3,-.29+.27*Math.sin(t*.68));
  }else if(stage==='drop'){
   creature.position.set(17-12*age,28+age*3.7,5+age*29);
   creature.rotation.set(.05,-.38,.35*Math.sin(age*1.9));
  }else if(stage==='boss'){
   // 每轮先沿海面横切，再压低俯冲，掠过上方后大幅侧翻回到远端。
   const cycle=age%15;
   const side=Math.floor(age/15)%2===0?1:-1;
   const dive=T.MathUtils.smoothstep(cycle,8.65,11.75);
   const recovery=T.MathUtils.smoothstep(cycle,11.75,15);
   const pass=dive-recovery;
   const bank=vitals[0]-vitals[1];
   creature.position.set(side*(12*Math.sin(cycle*tau/15)+pass*10+recovery*(1-recovery)*69),
    29+3.3*Math.sin(age*1.12)-pass*9+recovery*(1-recovery)*49,
    -94+pass*55+6*Math.sin(cycle*tau/15));
   creature.rotation.set(.11-pass*.18,-side*(.36*Math.sin(cycle*tau/15)+recovery*tau),
    -.34*side*Math.cos(cycle*tau/15)+bank*.22+side*pass*1.05);
   charge=cycle>8.2?Math.sin(pi*T.MathUtils.clamp((cycle-8.2)/3.25,0,1)):Math.max(0,Math.sin(age*2.1-1));
  }else if(['fall','extract','exit','orbit'].includes(stage)){
   vitals.fill(0);
   if(stage==='fall'){
    const f=T.MathUtils.smoothstep(age,0,3.8);
    const src=creature.userData.release;
    creature.position.copy(src.position).lerp(V(0,17,-76),f);
    creature.position.y-=Math.sin(f*pi)*17;
    creature.position.x+=Math.sin(f*pi)*16;
    creature.rotation.set(src.pitch*(1-f),src.yaw*(1-f)+pi*f,src.bank*(1-f)+Math.sin(f*pi)*1.24);
    fall=Math.sin(f*pi)*.84;
   }else if(stage==='extract'){
    creature.position.set(0,17+1.1*Math.sin(age*1.5),-76);
    creature.rotation.set(0,pi,.05*Math.sin(age*1.2));
   }
  }else{
   const a=t*.26;
   creature.position.set(Math.sin(a)*32,31+7*Math.sin(a*2.2),-99+24*Math.cos(a));
   creature.rotation.set(.08,a+pi*.5,.45*Math.sin(a));
  }
  boss.update({time:t,delta:dt,health:vitals,charge,fallen:fall});
  creature.updateMatrixWorld(true);
  mill.updateMatrixWorld(true);
 }
 return {boss,gates,mill,flock,enter,update};
}
