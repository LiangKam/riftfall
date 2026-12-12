import * as T from './three.module.js';

// 甲板的漆层、铆接板缝与检修区标记共用一张贴图，湿区另取混凝土的纹理。
function paintDeck(id, mobile){
 const c=document.createElement('canvas'),size=mobile?768:1536;
 c.width=c.height=size;
 const g=c.getContext('2d');g.scale(size/1200,size/1200);
 g.fillStyle='#69706d';g.fillRect(0,0,1200,1200);
 const amber='#e1a443',chalk='#e0ded0';
 function paint(color,x,y,w,h){g.fillStyle=color;g.fillRect(x,y,w,h)}
 let seed=id+92;
 function rand(){seed=seed*16807%2147483647;return seed/2147483647}
 for(let i=0;i<=1200;i+=100){
  for(let j=0;j<=1200;j+=200){
   paint('rgba(0,0,0,'+(.035+rand()*.13)+')',i,j,100,200);
   paint('#303735',i,j,1.5,200);paint('#323838',i,j,100,1.5);
   paint('#858885',i+1.5,j,1,200);
   for(const a of [4,96])for(const b of [5,100,195]){
    paint('#373b3b',i+a,j+b,2.5,2.5);paint('#bcb7a5',i+a,j+b,1,1);
   }
  }
 }
 g.translate(600,600);
 for(const sign of [-1,1]){
  paint(chalk,sign*202,-525,5,1050);
  paint(amber,sign*226,-506,8,1012);
  for(let i=0;i<11;i++)paint(chalk,sign*204,-450+i*86,sign*15,4);
  for(let i=0;i<7;i++)paint(amber,sign*276,-393+i*130,4,56);
 }
 g.textAlign='center';g.fillStyle=chalk;g.font='900 188px Arial';
 g.fillText('0'+(id+1),0,29);
 for(const x of [-105,-45,18,73])paint('#5c605b',x,-108,4,150);
 g.font='bold 25px monospace';g.fillText(['LANDING  ZONE','INTAKE  WEST','INTAKE  EAST','RELAY  NORTH'][id],0,74);
 paint(amber,-4,-510,8,190);
 for(const s of [-1,1]){g.save();g.translate(0,-510);g.rotate(.58*s);paint(amber,-4,0,8,50);g.restore()}
 for(let k=0;k<96;k++){
  g.rotate(Math.PI/48);
  paint(k%2?'#303138':amber,-18,552,37,26);
  if(k%4===0)paint(chalk,-2,524,4,23);
 }
 for(let i=0;i<4600;i++){
  const x=1200*(rand()-.5),y=1200*(rand()-.5),w=rand()**4*5;
  paint('rgba(47,43,36,.4)',x,y,1+w,.7+rand()*w);
 }
 for(let i=0;i<110;i++){
  g.save();g.translate(1150*(rand()-.5),1150*(rand()-.5));g.rotate(rand()*.5);
  for(let j=0;j<5;j++)paint('rgba(30,34,32,.18)',rand()*15,rand()*27,1.4,rand()*100);
  g.restore();
 }
 const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;
 return t;
}
export function buildDecks(world,islands,gfx,tex,box){
 const {stone,stoneNormal,rust,mirror,res,clock}=tex;
 const wet={value:-99},dark=new T.Color(0x222728);
 const tile=stone.clone(),normal=stoneNormal.clone();
 for(const m of [tile,normal])m.repeat.set(5,5);
 const deckMirror={value:null};
 const shaderUniforms={wet,deckMirror,viewport:res,clock,wearMap:{value:tile},grainMap:{value:normal}};
 const pbr=(color,metalness=.43,roughness=.55,map=null)=>new T.MeshStandardMaterial({color,metalness,roughness,map});
 const rustPaint=pbr(0xa88c73,.45,.67,rust),charcoal=pbr(dark),zinc=pbr(0x88918d,.7,.46);
 const paint=pbr(0xc07329,.4,.5),rubber=pbr(0x131514,.05,.78),white=pbr(0xb1b3a9),red=pbr(0x903e23);
 const beacon=new T.MeshBasicMaterial({color:new T.Color(4.9,1.1,.21)});
 for(const [i,{x,y,z,r}] of islands.entries()){
  const floor=new T.MeshStandardMaterial({map:paintDeck(i,gfx.mobile),metalness:.31,roughness:.46,normalMap:normal,normalScale:new T.Vector2(.55,.55)});
  floor.onBeforeCompile=shader=>{
   Object.assign(shader.uniforms,shaderUniforms);
   shader.fragmentShader=`uniform sampler2D wearMap,grainMap,deckMirror;
    uniform float wet,clock;
    uniform vec2 viewport;
   `+shader.fragmentShader.replace('#include <map_fragment>',`
    #include <map_fragment>
    vec2 q=vMapUv*5.;
    vec3 grime=texture2D(wearMap,q).rgb;
    float water=smoothstep(.19,.41,texture2D(wearMap,q*.52).r+.085*sin(q.y*4.+sin(q.x*2.)));
    diffuseColor.rgb*=mix(.4,1.32,smoothstep(.085,.47,grime.r))*(1.-.44*water);
   `).replace('#include <roughnessmap_fragment>',`
    #include <roughnessmap_fragment>
    roughnessFactor=mix(.69,.17,water);
   `).replace('#include <opaque_fragment>',`
    if(abs(wet-(cameraPosition.y-(vec4(vViewPosition,0.)*viewMatrix).y))<.17){
     vec2 uv=gl_FragCoord.xy/viewport;
     vec2 noise=texture2D(grainMap,q).rg-.5;
     noise+=.18*(texture2D(grainMap,q*1.95+clock*vec2(.07,-.12)).rg-.5);
     vec3 reflected=textureLod(deckMirror,clamp(vec2(uv.x,1.-uv.y)+noise*vec2(.07,.23),.002,.998),1.15).rgb;
     float fresnel=pow(1.-abs(dot(normal,normalize(vViewPosition))),3.);
     outgoingLight=mix(outgoingLight,reflected,(.062+.51*fresnel)*(.21+water*.79));
    }
    #include <opaque_fragment>
   `);
  };
  const deck=new T.Mesh(new T.CircleGeometry(r,96).rotateX(-Math.PI/2),floor);
  deck.onBeforeRender=(renderer)=>{deckMirror.value=renderer.getRenderTarget()===gfx.mirror?null:mirror.value};
  deck.position.set(x,y,z);deck.receiveShadow=true;world.add(deck);
  const skirt=new T.Mesh(new T.CylinderGeometry(r,r-.26,1.52,64,1,true),rustPaint);
  skirt.position.set(x,y-.78,z);skirt.castShadow=true;world.add(skirt);
  const segment=Math.PI*2/48;
  for(let j=0;j<48;j++){
   const a=j*segment;
   function bar(mat,rad,h,width,height,depth,angle=a,lean=0){
    box(world,mat,x+rad*Math.sin(angle),y+h,z+rad*Math.cos(angle),width,height,depth,0,angle,lean);
   }
   bar(charcoal,r,-.14,r*segment+.08,.23,.27);
   bar(j%3?rustPaint:charcoal,r-.08,-1.4,r*segment+.09,.34,.28);
   bar(j%4?white:paint,r-.05,-.028,r*segment,.062,.19);
   if(j%4===0){
    const height=y+2.5;
    bar(rustPaint,r-1.27,-height/2-.78,1.34,height,1.34);
    bar(charcoal,r-1.25,-2.15,1.76,1.2,1.76);
    bar(charcoal,r-1.27,-y+.33,1.55,2.2,1.58);
    bar(red,r-1.27,-y+1.87,1.48,.45,1.48);
    const span=2*(r-1.27)*Math.sin(2*segment);
    for(const s of [-1,1]){
     const length=Math.hypot(span,y-1.25);
     bar(rustPaint,(r-1.27)*Math.cos(2*segment),-y*.5-.96,length,.39,.33,a+segment*2,s*Math.atan2(y-1.25,span));
    }
    bar(rubber,r+.25,-1.38,.46,2.4,.47);
   }
   // 出入口留空；栏杆仅放在玩家可达边界外侧。
   if(j%12<8 && j%12>2){
    bar(j%3?zinc:paint,r-.12,.55,.059,1.10,.059);
    if(j%12!==7)for(const h of [.54,1.055])bar(h>.6?paint:zinc,r-.12,h,r*segment+.015,.049,.058,a+segment*.5);
   }
   if(j%12===3||j%12===7){
    bar(charcoal,r-.12,.69,.155,1.42,.155);
    bar(beacon,r-.12,1.42,.119,.16,.119);
    bar(charcoal,r-.12,1.52,.16,.05,.16);
   }
   if((j+i*4)%24===6){
    bar(charcoal,r+.08,-2.51,1.58,3.55,.32);
    for(let k=0;k<9;k++)bar(paint,r+.35,-.29-k*.415,.8,.048,.065);
    for(const s of [-1,1])bar(zinc,r+.36,-1.29,.076,4.76,.084,a+s*.415/r);
   }
  }
 }
 return {wet};
}
