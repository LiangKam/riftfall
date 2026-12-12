// 只在玩家首次点击后创建音频图。海峡的回音比大厅更远，风声随呼吸起伏。
export function createAudio(ocean=false){
 let ctx,master,inlet,noise,ambient,level=.6;
 function start(){
  if(!window.AudioContext)return;
  if(ctx){ctx.resume();return}
  ctx=new AudioContext();
  master=ctx.createGain();master.gain.value=level;
  inlet=ctx.createGain();
  const comp=ctx.createDynamicsCompressor();
  comp.threshold.value=-14;comp.ratio.value=5;
  inlet.connect(comp).connect(master).connect(ctx.destination);
  const echo=ctx.createDelay(),feedback=ctx.createGain(),damp=ctx.createBiquadFilter();
  echo.delayTime.value=ocean?.31:.137;feedback.gain.value=ocean?.16:.22;damp.frequency.value=2100;
  inlet.connect(echo).connect(damp).connect(feedback);
  feedback.connect(comp);feedback.connect(echo);
  noise=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate);
  const samples=noise.getChannelData(0);
  for(let i=0;i<samples.length;i++)samples[i]=2*Math.random()-1;
  ambient=ctx.createGain();ambient.gain.value=0;ambient.connect(inlet);
  const airflow=ctx.createBufferSource(),lowpass=ctx.createBiquadFilter();
  lowpass.frequency.value=270;airflow.buffer=noise;airflow.loop=true;
  airflow.connect(lowpass).connect(ambient);airflow.start();
  if(ocean){
   lowpass.frequency.value=655;
   const swell=ctx.createOscillator(),depth=ctx.createGain();
   swell.frequency.value=.143;depth.gain.value=350;
   swell.connect(depth).connect(lowpass.frequency);swell.start();
  }
  // 雨点和远处浪声各自变化，保留巨鳐低鸣的频段。
  if(ocean)for(const side of [-1,1]){
   const src=ctx.createBufferSource(),tone=ctx.createBiquadFilter(),pan=ctx.createStereoPanner(),mix=ctx.createGain();
   src.buffer=noise;src.loop=true;src.playbackRate.value=1.1+.13*side;
   tone.type='bandpass';tone.frequency.value=3580+side*770;tone.Q.value=.57;
   mix.gain.value=.096;pan.pan.value=side*.73;
   src.connect(tone).connect(mix).connect(pan).connect(ambient);src.start(0,side>0?.24:.78);
  }
  for(const pitch of ocean?[55,82.45,110.2,164.8]:[38,57.25,76.4]){
   const oscillator=ctx.createOscillator(),amp=ctx.createGain();
   oscillator.frequency.value=pitch;amp.gain.value=.08;
   oscillator.connect(amp).connect(ambient);oscillator.start();
  }
 }
 function voice(freq,end,duration,volume,type,pan=0,delay=0){
  if(!ctx||!level)return;
  const now=ctx.currentTime+delay;
  const env=ctx.createGain(),stereo=ctx.createStereoPanner();
  stereo.pan.value=Math.min(1,Math.max(-1,pan));
  env.connect(stereo).connect(inlet);
  env.gain.setValueAtTime(0,now);
  env.gain.linearRampToValueAtTime(volume,now+.004);
  env.gain.exponentialRampToValueAtTime(.00008,now+duration);
  let src,control;
  if(type==='noise'){
   src=ctx.createBufferSource();src.buffer=noise;
   const filter=ctx.createBiquadFilter();filter.type='bandpass';filter.Q.value=.68;
   control=filter.frequency;src.connect(filter).connect(env);
  }else{
   src=ctx.createOscillator();src.type=type;control=src.frequency;src.connect(env);
  }
  control.setValueAtTime(freq,now);control.exponentialRampToValueAtTime(end,now+duration);
  src.start(now);src.stop(now+duration+.01);
 }
 function play(event,pan=0){
  const pitch=.95+.10*Math.random();
  const sound=(a,b,t,v,wave='sine',lag=0)=>voice(a*pitch,b*pitch,t,v,wave,pan,lag);
  switch(event){
   case 'fire':
    if(ocean){
     sound(249,61,.24,.35);sound(2920,418,.19,.22,'noise');
     sound(pan>0?986:659,191,.21,.14,'triangle');
    }else{
     sound(176,40,.21,.55);sound(4750,280,.15,.36,'noise');sound(740,88,.095,.17,'triangle');
    }
    break;
   case 'roll':
    sound(170,38,1.8,.63,'noise');sound(85,34,2.3,.17);
    sound(220,53,1.73,.36,'noise',.37);sound(91,47,1.48,.41,'noise',.85);break;
   case 'pass':
    sound(1850,92,1.24,.46,'noise');sound(141,37,1.15,.27);
    sound(712,130,1.08,.25,'noise',.14);break;
   case 'call':
    for(const h of [1,2,3,4]){
     voice(62*h,104*h,1.35,.18/h,'sine',-.36);
     voice(104*h,52*h,2.86,.23/h,'sine',.28,.75);
    }
    sound(585,119,1.91,.26,'noise');break;
   case 'glide':
    sound(152,635,2,.45,'noise');sound(2025,191,1.74,.32,'noise',.46);
    sound(165,660,1.76,.073,'sine');break;
   case 'gate':
    sound(148,3300,1.55,.6,'noise');sound(165,1360,1.38,.18);break;
   case 'horizon':
    [55,110,164.81,220,277.18,329.63,493.88].forEach((note,i)=>{
     voice(note,note,4.8,.135,'sine',(i%2?1:-1)*.53,.15*i);
    });
    sound(1650,64,1.86,.67,'noise');break;
   case 'impact':
    sound(1510,840,.065,.12);sound(8100,2360,.09,.09,'noise');break;
   case 'break':
    sound(126,28,.66,.48);sound(2340,115,.74,.49,'noise');sound(960,1790,.19,.11,'sine',.055);break;
   case 'warning':
    sound(680,712,.13,.085);sound(880,890,.14,.08,'triangle',.13);break;
   case 'enemy':
    sound(535,47,.23,.14,'triangle');sound(3860,420,.28,.13,'noise');break;
   case 'damage':
    sound(126,38,.39,.48,'triangle');sound(840,71,.32,.48,'noise');break;
   case 'step':
    if(ocean){sound(2250,420,.138,.127,'noise');sound(342,286,.16,.029,'sine',.036)}
    sound(111,53,.1,.15);sound(850,161,.17,.095,'noise');break;
   case 'land':
    sound(134,43,.22,.25);sound(1050,81,.26,.16,'noise');break;
   case 'dash':
    sound(380,1260,.38,.25,'noise');sound(210,48,.36,.18);break;
   case 'charge':
    sound(150,870,1.2,.11,'triangle');sound(1620,6110,1.15,.15,'noise');sound(1130,135,.17,.14,'noise',.7);break;
   case 'ready':
    sound(540,1050,.14,.10);sound(7810,990,.09,.16,'noise');break;
   case 'wave':
    sound(220,220,.44,.085);sound(330,330,.46,.09,'sine',.12);break;
   case 'win':
    [220,330,440,554,660].forEach((note,i)=>sound(note,note,1.3,.13,'triangle',i*.105));break;
   case 'lost':
    sound(122,28,1.5,.3,'triangle');sound(70,30,1.5,.3);break;
  }
 }
 return {start,play,
  room(on){if(ambient)ambient.gain.setTargetAtTime(on?.21:0,ctx.currentTime,.24)},
  volume(value){level=value;if(master)master.gain.setTargetAtTime(level,ctx.currentTime,.02)}
 };
}
