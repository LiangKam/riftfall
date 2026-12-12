import {DefaultLoadingManager} from './three.module.js';
import {clips} from './clips.js';

// 只下载本站采样。离线版的 LoadingManager 会把它们映射到内置 Blob。
function fetchSound(name){
 return fetch(DefaultLoadingManager.resolveURL(name+'.mp3')).then(r=>{
  if(!r.ok)throw new Error(name+' '+r.status);
  return r.arrayBuffer();
 }).catch(()=>null);
}
const data=['undertow','squall','soundings'].map(fetchSound);
const sat=x=>Math.max(0,Math.min(1,x));
export function createSoundscape(){
 let ctx,master,room,music,rain,bed,fx,echo;
 let level=.6,musicLevel=.52,enabled=false,zone='',time=0,elapsed=0,foot=0;
 const pending=[],voices=new Set(),variants={};
 function gain(input,value){
  const node=ctx.createGain();node.gain.value=value;if(input)node.connect(input);return node;
 }
 const ramp=(param,to,delay=.1)=>param.setTargetAtTime(to,ctx.currentTime,delay);
 function loop(buffer,out){
  const s=ctx.createBufferSource();s.buffer=buffer;s.loop=true;s.connect(out);s.start();return s;
 }
 function start(){
  const Audio=window.AudioContext||window.webkitAudioContext;
  if(!Audio)return;
  if(ctx){ctx.resume().catch(()=>{});return}
  ctx=new Audio({latencyHint:'interactive'});
  master=gain(ctx.destination,level);
  const limit=ctx.createDynamicsCompressor();limit.threshold.value=-14;limit.knee.value=15;
  limit.ratio.value=4.5;limit.attack.value=.003;limit.release.value=.23;limit.connect(master);
  room=gain(limit,0);rain=gain(room,.35);music=gain(room,musicLevel);bed=gain(music,.34);
  // 两次各自衰减的早期反射，声音从对岸返回，避免持续反馈掩盖下一次命中。
  echo=gain(null,.19);
  for(const [t,side,hz] of [[.113,-.67,1840],[.251,.65,1030]]){
   const trail=ctx.createDelay(),eq=ctx.createBiquadFilter(),pan=ctx.createStereoPanner();
   trail.delayTime.value=t;eq.frequency.value=hz;pan.pan.value=side;
   echo.connect(trail).connect(eq).connect(pan).connect(room);
  }
  const decode=async(i,done)=>{
   const block=await data[i];if(!block)return;
   try{done(await ctx.decodeAudioData(block))}catch(e){console.warn('录音未能解码',i,e.message)}
  };
  decode(0,b=>{
   fx=b;
   if(enabled)for(const e of pending)if(ctx.currentTime-e.created<1.6)play(e.name,e.pan,e.gain);
   pending.length=0;
  });
  decode(1,b=>loop(b,rain));
  decode(2,b=>{loop(b,bed)});
 }
 function variation(key,count){
  let id=Math.floor(Math.random()*count);
  if(id===variants[key])id=(id+1)%count;
  variants[key]=id;return id;
 }
 function send(key,amount,side=0,speed=1,lag=0,toEcho=false){
  if(!fx||!level||voices.size>=32)return;
  const [offset,duration]=clips[key],src=ctx.createBufferSource(),panner=ctx.createStereoPanner();
  src.buffer=fx;src.playbackRate.value=speed;
  const amp=gain(panner,amount),at=ctx.currentTime+lag;
  if(Array.isArray(side)){
   panner.pan.setValueAtTime(side[0],at);
   panner.pan.linearRampToValueAtTime(side[1],at+duration/speed*.74);
  }else panner.pan.value=Math.max(-1,Math.min(1,side));
  src.connect(amp);
  panner.connect(enabled?room:master);
  if(toEcho)panner.connect(echo);
  src.start(at,offset,duration);
  voices.add(src);src.onended=()=>{voices.delete(src);src.disconnect();amp.disconnect();panner.disconnect()};
 }
 function play(name,pan=0,levelScale=1){
  if(!ctx||!level)return;
  if(!fx){if(pending.length<5)pending.push({name,pan,gain:levelScale,created:ctx.currentTime});return}
  const jitter=.91+Math.random()*.17;
  const hit=(id,val,rate=1,delay=0,trail=false)=>send(id,val*levelScale,pan,rate*jitter,delay,trail);
  switch(name){
   case 'step':
    pan=(++foot%2?.16:-.16);hit('boot'+[1,3,6,9][variation('walk',4)],.37);break;
   case 'land':hit('landing',.81,1,0,true);break;
   case 'fire':hit('cast'+variation('fire',3),.56,1,0,true);break;
   case 'impact':hit('hit'+variation('hit',3),.49,1,.042);break;
   case 'break':hit('shatter',.74,1,.025,true);break;
   case 'damage':hit('hurt',.96,.82);break;
   case 'ready':hit('guard',.31);break;
   case 'reflect':
    hit('parry',.87,1,0,true);send('rip',.36,[0,pan],1.84,.075);break;
   case 'warning':hit('rip',.38,.82,0,true);break;
   case 'enemy':hit('rip',.51,1.14);break;
   case 'tide':hit('breaker',.71,.94,.05,true);break;
   case 'roll':hit('thunder',.75,.94,0,true);break;
   case 'pass':send('gust',1.05,[pan,-pan],.77,0,true);hit('breaker',.68,.78,.32);break;
   case 'call':hit('voice'+variation('voice',2),.86,.92,0,true);
    // 低鸣期间让出配乐空间，随后自然恢复。
    music.gain.cancelScheduledValues(ctx.currentTime);
    ramp(music.gain,musicLevel*.38,.16);
    music.gain.setTargetAtTime(musicLevel,ctx.currentTime+2.86,.48);break;
   case 'dash':send('gust',.49,[pan,-pan],1.9);break;
   case 'glide':hit('cable',.72,1,0,true);send('gust',.68,[-.65,.42],.68,.11);break;
   case 'wave':hit('parry',.17,.64,.08,true);break;
   case 'gate':hit('rift',.97,1.03,0,true);break;
   case 'horizon':hit('arrival',.76,1,.05,true);hit('voice1',.21,1.32,.53,true);break;
   case 'win':hit('arrival',.35,1.5);hit('voice0',.22,1.33,.23);break;
   case 'lost':hit('hurt',.61,.6);hit('thunder',.43,.76);break;
  }
 }
 // 环境按海拔和战斗状态交叉淡化，切到星环后让海面声音留在天门另一侧。
 function update(dt,stage,height){
  if(!ctx||!enabled)return;
  time+=dt;elapsed-=dt;
  if(zone!==stage){
   zone=stage;
   if(stage==='drop')elapsed=.12;
   const weight={drop:.73,ride:.61,choose:.48,flock:.42,mill:.42,boss:.72,fall:.94,extract:.61,exit:.78,orbit:1};
   ramp(bed.gain,weight[stage]??.52,.65);
   ramp(rain.gain,stage==='orbit'?0:stage==='exit'?.21:stage==='boss'?.49:.37,.4);
  }
  if(elapsed<0&&stage!=='orbit'&&stage!=='exit'&&fx){
   const pan=Math.sin(time*.54)*.79;
   send('breaker',.13+.18*sat(1-height/35),pan,.68+Math.random()*.38);
   elapsed=2.1+Math.random()*1.25;
  }
 }
 function switchRoom(on){
  enabled=on;if(!ctx)return;
  ramp(room.gain,on?1:0,on?.19:.04);
  if(!on){
   pending.length=0;
   for(const src of voices)src.stop(ctx.currentTime+.13);
  }
 }
 return {start,play,update,room:switchRoom,
  volume(value){level=value;if(master)ramp(master.gain,value,.035)},
  music(value){musicLevel=value;if(music){music.gain.cancelScheduledValues(ctx.currentTime);ramp(music.gain,value,.06)}}
 };
}
