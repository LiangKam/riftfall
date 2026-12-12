// 每根手指按落点确定职能，移出按钮后仍由原来的指针控制。
export function bindTouch(actions){
 const deck=document.getElementById('touchDeck');
 const thumb=document.getElementById('thumb');
 const stick=document.getElementById('stick');
 const focus=deck.querySelector('[data-pad="focus"]');
 const dash=deck.querySelector('[data-pad="dash"]');
 const reload=deck.querySelector('[data-pad="reload"]');
 const label=document.getElementById('coolLabel');
 const pointers=new Map();
 const input={x:0,z:0,sprint:false};
 function clearStick(){
  input.x=input.z=0;input.sprint=false;
  thumb.style.transform='';
  stick.classList.remove('running');
  stick.style.left=stick.style.top=stick.style.bottom='';
 }
 function moveStick(touch,x,y){
  const dx=x-touch.x,dy=y-touch.y;
  const length=Math.hypot(dx,dy);
  const normalized=Math.min(1,length/touch.radius);
  const speed=Math.max(0,(normalized-.10)/.90)/Math.max(.01,length);
  input.x=dx*speed;input.z=dy*speed;
  input.sprint=normalized>.93;
  const travel=normalized*touch.radius/Math.max(.01,length);
  thumb.style.transform='translate('+dx*travel+'px,'+dy*travel+'px)';
  stick.classList.toggle('running',input.sprint);
 }
 function release(id,cancelled){
  const touch=pointers.get(id);
  if(!touch)return;
  pointers.delete(id);
  touch.button?.classList.remove('pressed');
  if(touch.role==='move')clearStick();
  if(touch.role==='fire')actions.fire(false,cancelled);
  if(deck.hasPointerCapture(id))deck.releasePointerCapture(id);
 }
 function reset(){
  for(const id of pointers.keys())release(id,true);
  focus.setAttribute('aria-pressed','false');
  actions.focus(false);
  clearStick();
 }
 deck.addEventListener('pointerdown',event=>{
  if(!actions.active())return;
  event.preventDefault();
  const button=event.target.closest('[data-pad]');
  const {clientX:x,clientY:y,pointerId:id}=event;
  const role=button?.dataset.pad || (x<innerWidth*.41 && y>innerHeight*.33?'move':'look');
  if(role==='pause'){actions.pause();return}
  if([...pointers.values()].some(t=>t.role===role))return;
  const touch={role,x,y,button};
  pointers.set(id,touch);
  deck.setPointerCapture(id);
  button?.classList.add('pressed');
  if(role==='move'){
   const rect=stick.getBoundingClientRect();
   touch.radius=rect.width*.34;
   if(button===stick){
    touch.x=rect.left+rect.width*.5;touch.y=rect.top+rect.height*.5;
   }else{
    stick.style.bottom='auto';
    stick.style.left=(x-rect.width*.5)+'px';
    stick.style.top=(y-rect.height*.5)+'px';
   }
   moveStick(touch,x,y);
  }else if(role==='fire')actions.fire(true);
  else if(role==='focus'){
   const next=focus.getAttribute('aria-pressed')!=='true';
   focus.setAttribute('aria-pressed',String(next));
   actions.focus(next);
  }else if(role!=='look')actions[role]();
 });
 deck.addEventListener('pointermove',event=>{
  const touch=pointers.get(event.pointerId);
  if(!touch)return;
  const {clientX:x,clientY:y}=event;
  if(touch.role==='move')moveStick(touch,x,y);
  if(touch.role==='look'||touch.role==='fire'){
   actions.look(x-touch.x,y-touch.y);
   touch.x=x;touch.y=y;
  }
 });
 for(const type of ['pointerup','pointercancel','lostpointercapture']){
  deck.addEventListener(type,event=>release(event.pointerId,type!=='pointerup'));
 }
 let last='';
 function update(cooldown,charge){
  const text=cooldown>0?cooldown.toFixed(1)+'s':'闪避';
  if(text!==last){
   last=label.textContent=text;
   dash.classList.toggle('cooling',cooldown>0);
  }
  reload.classList.toggle('cooling',charge>0);
 }
 return {input,reset,update};
}
