import * as THREE from './three.module.js';

const vertexShader = `
 varying vec2 tex;
 void main(){tex=uv;gl_Position=vec4(position.xy,0.,1.);}
`;

// 在半浮点缓冲里保留光源亮度，最后一次性完成曝光和色彩空间转换。
export function createGraphics(renderer, world, camera, mobile=false, ocean=false) {
 const lean=ocean&&mobile;
 const gl=renderer.getContext();
 const hdr=!!gl.getExtension('EXT_color_buffer_float');
 const type=hdr ? THREE.HalfFloatType : THREE.UnsignedByteType;
 const target=(depthBuffer=false)=>new THREE.WebGLRenderTarget(4,4,{type,depthBuffer});
 const scene=target(true), mirror=target(true);
 scene.depthTexture=new THREE.DepthTexture(4,4,THREE.UnsignedIntType);
 scene.samples=hdr&&!mobile?4:0;
 mirror.texture.generateMipmaps=true;
 mirror.texture.minFilter=THREE.LinearMipMapLinearFilter;
 const reflected=new THREE.PerspectiveCamera();
 reflected.matrixAutoUpdate=false;
 const flip=new THREE.Matrix4().makeScale(1,-1,1);
 const raised=new THREE.Matrix4();
 const plane=new THREE.Plane(new THREE.Vector3(0,1,0),0);
 const screen=new THREE.Vector2();
 const quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2));
 quad.frustumCulled=false;
 const ortho=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
 const uniforms={frame:{value:scene.texture},depthMap:{value:scene.depthTexture},invProjection:{value:camera.projectionMatrixInverse},
  pose:{value:camera.matrixWorld},resolution:{value:screen},time:{value:0},warp:{value:0},isHdr:{value:hdr?1:0}};
 const blurLevels=(lean?[3,9]:[2,4,8,16,32]).map((factor,index)=>{
  const buffer=target();
  uniforms['blur'+index]={value:buffer.texture};
  return {factor,buffer};
 });
 const down=new THREE.ShaderMaterial({vertexShader,depthTest:false,depthWrite:false,
  uniforms:{source:{value:null},offset:{value:new THREE.Vector2()},cut:{value:1}},
  fragmentShader:`
   varying vec2 tex;
   uniform sampler2D source;
   uniform vec2 offset;
   uniform float cut;
   vec3 sampleColor(vec2 uv){
    vec3 c=texture2D(source,uv).rgb;
    return min(vec3(10.),max(vec3(0.),c-cut));
   }
   void main(){
    vec2 offset2=vec2(offset.x,-offset.y);
    vec3 c=sampleColor(tex-offset)+sampleColor(tex+offset)+sampleColor(tex-offset2)+sampleColor(tex+offset2);
    gl_FragColor=vec4(c*.25,1.);
   }`});
 const finish=new THREE.ShaderMaterial({vertexShader,uniforms,depthTest:false,depthWrite:false,
  defines:{LEAN:lean?1:0,AO_STEPS:mobile?5:10,LIGHT_STEPS:mobile?12:24,OPEN_SEA:ocean?1:0},
  fragmentShader:`
   varying vec2 tex;
   uniform sampler2D frame,depthMap,blur0,blur1,blur2,blur3,blur4;
   uniform mat4 pose,invProjection;
   uniform vec2 resolution;
   uniform float time,isHdr,warp;
   float rand(vec2 p){return fract(52.982*fract(dot(p,vec2(.06711056,.00583715))));}
   vec3 unproject(vec2 uv){
    vec4 v=invProjection*vec4(2.*uv-1.,2.*texture2D(depthMap,uv).x-1.,1.);
    return v.xyz/v.w;
   }
   // 视空间内做小范围接触遮蔽，半径随镜头距离缩放，避免近景护臂边缘出现大块黑晕。
   float occlusion(vec3 p,float jitter){
    vec3 surface=cross(dFdx(p),dFdy(p));
    vec3 normal=surface*inversesqrt(max(dot(surface,surface),1.e-16));
    float radius=clamp(-p.z*.048,.024,.52);
    float sum=0.;
    vec2 dir=vec2(cos(jitter*6.28),sin(jitter*6.28));
    vec2 stepSize=(.42*radius/-p.z)/vec2(invProjection[0][0],invProjection[1][1]);
    for(int i=0;i<AO_STEPS;i++){
     dir=mat2(-.7374,.6755,-.6755,-.7374)*dir;
     vec2 uv=tex+dir*stepSize*(.12+.87*float(i)/float(AO_STEPS));
     vec3 toSample=unproject(uv)-p;
     float len=max(.0001,length(toSample));
     sum+=max(0.,dot(normal,toSample)/len-.075)*max(0.,1.-len/radius);
    }
    return 1.-min(.5,sum*1.45/float(AO_STEPS));
   }
   // 沿观察射线采样天窗透光区域，光柱由真实场景深度截断。
   float lightShafts(vec3 start,vec3 ray,float distanceToScene,float dither){
    float scattering=0.;
    float stride=min(distanceToScene,33.)/float(LIGHT_STEPS);
    vec3 stepVector=ray*stride;
    vec3 p=start+stepVector*dither;
    for(int i=0;i<LIGHT_STEPS;i++){
     float rise=11.3-p.y;
     vec2 skylight=p.xz-vec2(.48,.73)*rise;
     float boundary=min(5.48-abs(skylight.x),16.5-abs(skylight.y));
     float window=min(abs(mod(skylight.x+1.35,2.7)-1.35)-.10,abs(mod(skylight.y+2.5,5.)-2.5)-.35);
     float glass=smoothstep(-.16,.22,min(boundary,window))*smoothstep(0.,1.,rise);
     glass*=.20+.80*smoothstep(.5,1.2,abs(skylight.x+1.7))*smoothstep(-8.,-6.,skylight.y);
     scattering+=glass;
     p+=stepVector;
    }
    return scattering*stride;
   }
   void main(){
    vec2 ndc=2.*tex-1.;
    vec3 view=unproject(tex);
    vec3 delta=mat3(pose)*view;
    float dist=length(delta);
    vec3 dir=normalize(delta);
    float noise=rand(gl_FragCoord.xy);
    vec3 c=texture2D(frame,tex).rgb;
    #if LEAN == 0
    c*=occlusion(view,noise);
    #endif
    #if OPEN_SEA == 0
    float haze=1.-exp(-min(dist,50.)*.0085);
    c=mix(c,vec3(.105,.233,.30),haze);
    if(dist>1.25){
      float light=lightShafts(pose[3].xyz,dir,dist,noise);
      float scatter=.0038+.021*pow(max(0.,dot(dir,normalize(vec3(-.48,1.,-.73)))),4.);
      c+=vec3(1.,.76,.45)*light*scatter;
    }
    #else
    float forward=pow(max(dot(dir,normalize(vec3(-.48,.18,-1.))),0.),18.);
    float haze=(1.-exp(-min(dist,220.)*.003))*smoothstep(1.,3.,dist);
    c+=vec3(1.,.82,.65)*forward*haze*.24;
    if(warp>0.){
     vec2 ray=ndc*vec2(resolution.x/resolution.y,1.);
     float radius=length(ray);
     float lane=floor(atan(ray.y,ray.x)*89.);
     float streak=pow(fract(radius*.6+rand(vec2(lane,19.))-time*1.8),7.);
     c+=warp*(vec3(.19,.76,1.)*radius*streak*2.6+vec3(1.6,2.4,2.8)*pow(warp,3.));
    }
    #endif
    #if LEAN == 1
    vec3 glow=.18*texture2D(blur0,tex).rgb+.32*texture2D(blur1,tex).rgb;
    #else
    vec3 glow=.075*texture2D(blur0,tex).rgb+.09*texture2D(blur1,tex).rgb+.12*texture2D(blur2,tex).rgb+
      .19*texture2D(blur3,tex).rgb+.22*texture2D(blur4,tex).rgb;
    #endif
    c+=glow*mix(.64,.70,isHdr)*(OPEN_SEA==1?.39:1.);
    c*=1.-.23*dot(ndc,ndc);
    c=max(vec3(.001),c*vec3(.962,1.01,1.06)-vec3(.010,.008,.006));
    gl_FragColor=vec4(c,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    gl_FragColor.rgb+=(rand(gl_FragCoord.xy+fract(time)*113.)-.5)*.021;
   }`});
 let reflect=true;
 function resize(scale=1){
  // 移动端 DPR 改变时画布像素尺寸可能反过来撑开视口，布局尺寸始终交给 CSS。
  const width=document.documentElement.clientWidth,height=document.documentElement.clientHeight;
  const longest=Math.max(width,height);
  const ratio=mobile?Math.min(devicePixelRatio,1.75,1500/longest)*scale:
   Math.min(devicePixelRatio,1.6,2048/width)*scale;
  renderer.setDrawingBufferSize(width,height,ratio);
  renderer.getDrawingBufferSize(screen);
  camera.aspect=width/height;
  camera.updateProjectionMatrix();
  scene.setSize(screen.x,screen.y);
  if(!lean||scale>.9)mirror.setSize(Math.ceil(screen.x*.44),Math.ceil(screen.y*.44));
  for(const {factor,buffer} of blurLevels)buffer.setSize(Math.ceil(screen.x/factor),Math.ceil(screen.y/factor));
  reflect=scale>.7&&(!ocean||!mobile||scale>.9);
 }
 function draw(ground,device,time,warp=0) {
  camera.updateMatrixWorld();
  uniforms.time.value=time;
  uniforms.warp.value=warp;
  if(reflect&&ground.parent.visible){
   // 上下翻转两次，保持右手坐标系。镜头和倒影使用同一投影矩阵。
   const height=ground.userData.height||0;
   // 以玩家脚下的湿甲板为镜面，切走桥下结构，避免倒影穿过地板。
   raised.copy(flip);raised.elements[13]=2*height;
   reflected.matrix.copy(raised).multiply(camera.matrixWorld).multiply(flip);
   const clipping=renderer.clippingPlanes;
   if(ocean){plane.constant=-height-.04;renderer.clippingPlanes=[plane]}
   reflected.projectionMatrix.copy(camera.projectionMatrix);
   reflected.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
   reflected.matrixWorldNeedsUpdate=true;
   ground.visible=false;
   const visible=device.visible;device.visible=false;
   renderer.setRenderTarget(mirror);
   renderer.render(world,reflected);
   ground.visible=true;device.visible=visible;renderer.clippingPlanes=clipping;
  }
  renderer.setRenderTarget(scene);renderer.render(world,camera);
  let source=scene;
  quad.material=down;
  for(const {buffer} of blurLevels){
   down.uniforms.source.value=source.texture;
   down.uniforms.cut.value=source===scene?(hdr?.92:.72):0;
   down.uniforms.offset.value.set(.85/source.width,.85/source.height);
   renderer.setRenderTarget(buffer);renderer.render(quad,ortho);
   source=buffer;
  }
  quad.material=finish;
  renderer.setRenderTarget(null);renderer.render(quad,ortho);
 }
 resize();
 return {draw,resize,mirror,screen,mobile,get reflect(){return reflect}};
}
