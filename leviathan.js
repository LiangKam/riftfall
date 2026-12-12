import * as THREE from './three.module.js';

const PI = Math.PI, TAU = PI * 2;
const { sin, cos, pow, abs, min, max } = Math;
const V = (x,y,z) => new THREE.Vector3(x,y,z);
const mix = THREE.MathUtils.lerp;
const sat = n => THREE.MathUtils.clamp(n,0,1);
const tint = (hex, gain=1) => new THREE.Color(hex).multiplyScalar(gain);

// 每个批次只建一次索引曲面。接缝处独立法线，曲面内部共用顶点。
function batch() {
  const pos=[], colors=[], uv=[], indices=[], bones=[], weights=[];
  function sheet(n,m,point,paint,rig,loop=false) {
    const base=pos.length/3, stride=loop ? n : n+1;
    for(let j=0;j<=m;j++) for(let i=0;i<stride;i++) {
      const u=i/n, v=j/m, p=point(u,v);
      const c=typeof paint==='function' ? paint(u,v) : paint;
      pos.push(p.x,p.y,p.z);
      colors.push(c.r,c.g,c.b);
      uv.push((p.x+.38*p.y)/4,(p.z+.69*p.y)/4);
      if(rig!==undefined) {
        const w=typeof rig==='function' ? rig(p,u,v) : rig;
        if(typeof w==='number') {
          bones.push(w,0,0,0);
          weights.push(1,0,0,0);
        } else if(w.length===6) {
          // 翼展与翼弦各自插值，让后缘相对前缘产生延迟和弯曲。
          const [a,b,c,d,t,f]=w;
          bones.push(a,b,c,d);
          weights.push((1-t)*(1-f),t*(1-f),(1-t)*f,t*f);
        } else {
          bones.push(w[0],w[1],0,0);
          weights.push(1-w[2],w[2],0,0);
        }
      }
      if(j<m && i<n) {
        const a=base+j*stride+i, b=i+1===stride ? a-i : a+1;
        indices.push(a,b,a+stride,b,b+stride,a+stride);
      }
    }
  }
  function build() {
    const g=new THREE.BufferGeometry();
    g.setIndex(indices);
    g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
    g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    if(bones.length) {
      g.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(bones,4));
      g.setAttribute('skinWeight',new THREE.Float32BufferAttribute(weights,4));
    }
    g.computeVertexNormals();
    pos.length=colors.length=uv.length=indices.length=bones.length=weights.length=0;
    return g;
  }
  return {sheet,build,get count(){return pos.length/3;}};
}

// 椭圆截面沿流线平行传输，避免尾端和触须发生截面翻转。
function sweep(out,rig,path,rx,ry,paint,n=12,m=8,up=V(0,1,0)) {
  const centers=[], side=[], normal=[];
  for(let i=0;i<=n;i++) centers.push(path(i/n));
  for(let i=0;i<=n;i++) {
    const d=centers[min(n,i+1)].clone().sub(centers[max(i-1,0)]).normalize();
    const a=d.clone().cross(up).normalize();
    up=a.clone().cross(d).normalize();
    side.push(a);
    normal.push(up);
  }
  out.sheet(m,n,(u,v)=>{
    const i=Math.round(v*n);
    const a=typeof rx==='function' ? rx(v) : rx;
    const b=typeof ry==='function' ? ry(v) : ry;
    return centers[i].clone().addScaledVector(side[i],a*cos(TAU*u)).addScaledVector(normal[i],b*sin(TAU*u));
  },paint,rig,true);
}

function enamel() {
  // 金属表面有细密拉丝和不均匀的粗糙度，不取用场景资源。
  const size=256, data=new Uint8Array(size*size*4);
  let seed=41;
  const noise=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296;
  for(let y=0;y<size;y++) {
    const grain=noise()*23;
    for(let x=0;x<size;x++) {
      const k=(y*size+x)*4;
      data[k]=90+130*noise();
      data[k+1]=133+grain+noise()*64+22*sin(x*TAU/64+y*TAU/128);
      data[k+2]=223+31*noise();
      data[k+3]=255;
    }
  }
  const map=new THREE.DataTexture(data,size,size);
  map.wrapS=map.wrapT=THREE.RepeatWrapping;
  map.generateMipmaps=true;
  map.minFilter=THREE.LinearMipmapLinearFilter;
  map.magFilter=THREE.LinearFilter;
  map.needsUpdate=true;
  return new THREE.MeshStandardMaterial({
    color:0xffffff, vertexColors:true, side:THREE.DoubleSide,
    roughnessMap:map, metalnessMap:map, roughness:.56, metalness:.77,
    envMapIntensity:1.25, emissive:0x060a0e
  });
}

export function createLeviathan(mobile=false) {
  const body=new THREE.Group(), nodes=[];
  body.name='Leviathan';
  const skin=batch(), veins=batch(), plumes=batch();
  const armor=tint(0x26303d), ink=tint(0x0b121b), black=tint(0x060a11);
  const steel=tint(0x8695a1), bronze=tint(0x735749), gold=tint(0xb1a18a);
  const shell=tint(0x445564), shadow=tint(0x16212c);
  const blue=tint(0x76b2b9,.89), ice=tint(0xaccfd6,1.65), fire=tint(0xe58950,1.8);
  const shade=(c,t)=>c.clone().multiplyScalar(t);
  const blend=(a,b,t)=>a.clone().lerp(b,t);
  const joints=[], rest=[];
  // 所有曲面、挂点使用同一套米制绑定坐标，body 的世界变换完全留给调用方。
  function joint(parent,x,y,z,name) {
    const j=new THREE.Bone(), id=joints.length, p=V(x,y,z);
    j.name=name;
    if(parent===null) body.add(j);
    else joints[parent].add(j);
    j.position.copy(p);
    if(parent!==null) j.position.sub(rest[parent]);
    rest.push(p);
    joints.push(j);
    return id;
  }
  const clampedIndex=(x,end)=>THREE.MathUtils.clamp(x,-1,end);
  const spine=joint(null,0,0,0,'Mantle');
  const chest=joint(spine,0,0,0,'Gills');
  const line=(out,rig,path,r,color,n=12,m=5)=>{
    if(mobile) { n=Math.max(3,Math.round(n*.62)); m=Math.min(4,m); }
    // 远处不足两像素的光纤只需三棱截面，粗壮的金属梁保留圆弧。
    const fine=typeof r==='number' && r<=.085;
    sweep(out,rig,path,r,r,color,fine ? Math.max(3,Math.round(n*.78)) : n,fine?3:m);
  };
  // 弧形盔甲包边，u 为长度，v 为宽度，外缘向下折返。
  function panel(rig,surface,base,n,m,trim=false) {
    const lip=[0,.028,.095,.50,.905,.972,1];
    const relief=[-.075,.016,.067,.105,.067,.016,-.075];
    const sample=(u,v)=>{
      const a=v*6, b=min(5,Math.floor(a));
      const edge=mix(lip[b],lip[b+1],a-b);
      const h=mix(relief[b],relief[b+1],a-b);
      const cap=min(1,u*n,(1-u)*n);
      return surface(u,edge,h-.085*(1-cap));
    };
    skin.sheet(mobile?max(3,Math.ceil(n*.64)):n,mobile?4:m,sample,(u,v)=>{
      const light=.56+.43*sin(PI*v)+.17*sin(PI*u);
      if(v===0 || v===1) return shade(ink,.65);
      if(v<.19 && trim) return gold;
      if(v>.8) return blend(base,steel,.25);
      return shade(base,light);
    },rig);
  }
  // 环带的局部 XY 平面可任意倾斜；径向、轴向的倒角分别采样。
  function hoop(out,rig,frame,r,w,h,mat,from=0,to=TAU,n=48) {
    const rings=[[-1,-1],[1,-1],[1,.5],[.65,1],[-.65,1],[-1,.6],[-1,-1]];
    out.sheet(mobile?max(10,Math.round(.65*n)):n,6,(u,v)=>{
      const a=mix(from,to,u), [dr,dz]=rings[Math.round(v*6)];
      return frame(cos(a)*(r+dr*w),sin(a)*(r+dr*w),dz*h);
    },(u,v)=>v===.5 || v===4/6 ? mat : shade(mat,v<=.25?.48:.78),rig,to-from===TAU);
  }
  function arc(out,rig,frame,r,w,depth,c,a=0,b=TAU,n=44) {
    out.sheet(mobile?max(2,Math.round(.65*n)):n,1,(u,v)=>{
      const t=mix(a,b,u), R=r+w*(v-.5);
      return frame(R*cos(t),R*sin(t),depth);
    },c,rig,b-a===TAU);
  }

  // 躯干呈前宽后窄的水滴形，背甲和腹甲之间留出金属肋骨。
  function hull(t,angle,lift=0) {
    const z=10.3-24.8*t, bulge=pow(max(.0001,sin(PI*pow(t,.77))),.56);
    const w=(8.75-5.7*t)*bulge, h=(4.55-2.65*t)*bulge;
    return V((w+lift)*sin(angle),.28+.5*sin(t*PI)+(h+lift)*cos(angle),z);
  }
  skin.sheet(mobile?16:32,mobile?14:26,(u,t)=>hull(t,TAU*u),ink,chest,true);
  const fins=[], wings=[];
  for(const s of [-1,1]) {
    for(let i=0;i<10;i++) {
      const t0=i*.086+.045;
      const stave=(u,v,h)=>hull(t0+.079*v+(.047+.045*(1-t0))*sin(u*PI*.68),
        s*(.04+3.04*u),h+.088);
      panel(chest,stave,i%3===1 ? shell : armor,10,6,i%3===0);
      line(skin,chest,u=>stave(.05+.92*u,.04,.14),.052,i%3===0?gold:steel,11);
      if(i<8) {
        line(veins,chest,u=>stave(.63+u*.29,.11,.16),.047,blue,7,4);
        line(skin,chest,u=>stave(.65+u*.30,.65,.18),.105,black,6);
      }
    }
    const ridge=t=>hull(.028+t*.89,.22*s,.24);
    sweep(skin,spine,ridge,t=>.08+.42*sin(PI*t),.21,bronze,22);
    line(veins,spine,t=>ridge(t).add(V(0,.2,0)),.058,blue,22);
    // 翼面连续蒙皮。每一段有独立的滚转和扭转，相邻关节之间插值。
    const chain=[];
    for(let j=0;j<11;j++) chain.push(joint(j?chain[j-1]:spine,s*(4+j*2.25),0,0,'Fin '+s+' / '+j));
    const fringe=chain.map((bone,j)=>joint(bone,rest[bone].x,0,0,'Web '+s+' / '+j));
    const bind=p=>{
      const x=clampedIndex((abs(p.x)-4)/2.25-.5,chain.length-1);
      const i=Math.floor(x);
      const k=min(i+1,chain.length-1);
      const f=THREE.MathUtils.smoothstep(-p.z,-.6,6.6);
      return [i<0?spine:chain[i],chain[k],i<0?spine:fringe[i],fringe[k],x-i,f];
    };
    const socket=joint(chain[3],s*12.16,-1.23,6.68,'Orb carrier '+s);
    wings.push({s,chain,fringe,socket});
    // q 从圆润的前缘走向薄后缘。翼梢向后卷，留出裂隙状的羽片剪影。
    function foil(t,q,side,offset=0) {
      const x=3.35+24.65*t;
      const nose=8.27-6.61*t-3.86*t*t+4.68*pow(t,5)+.95*sin(PI*t);
      const back=-5.90-6.35*pow(1-t,3)-1.79*sin(PI*t)+8.38*pow(t,5);
      const chord=(1-cos(PI*q))*.5;
      const height=(2.46-1.08*t)*pow(max(0,1-t),.55)*sin(PI*q)*(1.26-.75*chord);
      const camber=.28+.9*sin(PI*t)-1.62*chord*(1-t)+.85*pow(t,3);
      return V(s*x,camber+side*(height+offset),mix(nose,back,chord));
    }
    for(const side of [-1,1]) {
      skin.sheet(mobile?19:40,mobile?7:14,(u,v)=>foil(u,v,side),shadow,bind);
      for(let i=0;i<8;i++) {
        const a=i/8, b=(i+1)/8;
        const leading=(u,v,h)=>{
          const t=mix(a+.002,b-.002,u);
          return foil(t,.017+v*(.31-.12*t)+.034*(1-u),side,(.136+h)*(1-.79*t));
        };
        panel(bind,leading,i%3===1?shell:armor,5,6,true);
        line(skin,bind,u=>leading(u,.92,.142),.042,gold,5,4);
        if(side<0 || i%2===0) line(veins,bind,u=>leading(.1+.78*u,.78,.19),.044,blue,5,4);
      }
      for(let j=0;j<11;j++) {
        const start=j*.087;
        const feather=(u,v,h)=>{
          const t=start+.087*(.02+.95*v)+.097*u*(1-start);
          const q=.275-.085*t+.68*u;
          const p=foil(t,q,side,(.118+h)*(.99-.56*t));
          p.z-=pow(u,3)*(1.37+.97*sin(PI*t))*(1-.64*v)*min(1,(1-t)*4);
          p.y-=pow(u,3)*.46;
          return p;
        };
        panel(bind,feather,j%3===0? shell : armor,7,6,j%3===0);
        // 甲片两侧交错的散热窗，俯冲掠过时从腹面和背面都能看见。
        if(side<0 && j<10 && (!mobile || j%2===0)) {
          const slot=(u,v)=>feather(.35+.33*u+.094*v,.37+.30*v,.207);
          skin.sheet(4,2,slot,(u,v)=>v===1 ? steel : black,bind);
          for(let k=0;k<4;k++) {
            const g=(u,v)=>feather(.364+.077*k+.079*u+.034*v,.402+.242*u,.22);
            (k===0 ? veins : skin).sheet(2,1,g,k===0?blue:bronze,bind);
          }
        }
        line(skin,bind,u=>feather(u,.045,.13),.044,j%2?steel:bronze,8,4);
        line(veins,bind,u=>feather(.16+u*.65,.13,.147),j%3===0?.049:.028,
          j%3===0 ? blue : shade(blue,.48),7,4);
      }
      // 顺翼展延伸的长弧，打破等距分片的节奏。
      const spar=u=>foil(.015+.975*u,.236-.079*u,side,.32-.21*u);
      sweep(skin,bind,spar,t=>.24-.17*t,t=>.16-.12*t,gold,28,6);
      line(veins,bind,u=>foil(.18+.78*u,.26-.083*u,side,.31-.23*u),.056,blue,22,5);
      if(!mobile) for(let j=0;j<7;j++) {
        const t0=.061+.124*j;
        const duct=(u,v)=>foil(t0+.096*u,.115+.044*v-.029*u,side,.279-.108*t0);
        skin.sheet(4,2,duct,(u,v)=>v===.5 ? ink : steel,bind);
        veins.sheet(4,1,(u,v)=>foil(t0+.016+.058*u,.128+.016*v-.018*u,side,.3-.11*t0),blue,bind);
      }
    }
    sweep(skin,bind,u=>foil(u,.006,1),t=>.38-.32*t,t=>.54-.49*t,bronze,30,8);
    line(skin,bind,u=>foil(u,.008,1).add(V(0,0,.35-.29*u)),t=>.13-.09*t,gold,30);
    // 后缘的薄鳍膜跨越各片硬甲，筋条隆起，膜面在筋间内凹。
    const web=(u,v)=>{
      const t=.028+.915*u, rib=sin(PI*11*u)**2;
      const p=foil(t,.78+.22*v,1);
      const taper=sin(PI*u)**.61;
      p.z-=v*v*taper*(3.55-1.03*rib+.3*sin(17*u));
      p.y+=v*taper*(.62*pow(v,2)-.48*rib)-.38*v;
      return p;
    };
    skin.sheet(mobile?33:88,mobile?4:9,web,(u,v)=>{
      const vein=pow(abs(cos(PI*11*u)),6);
      return blend(shadow,steel,.055+.24*vein+.12*v);
    },bind);
    for(let k=1;k<11;k++){
      line(skin,bind,v=>web(k/11,v),v=>.086-.067*v,k%3?armor:bronze,8,4);
    }
    if(!mobile) line(skin,bind,u=>web(u,1),.041,steel,72,3);
    const spur=t=>foil(.77+.23*t,.04,1,.12).add(V(0,.54*t*t,.09*t));
    sweep(skin,bind,spur,t=>.29*(1-t)+.02,t=>.39*(1-t)+.02,gold,10);
  }

  // 额鳍像两只卷起的角，下方另有会随游动开合的短鳃瓣。
  for(const s of [-1,1]) {
    const id=joint(spine,s*4,0,5.6,'Cephalic fin '+s);
    fins.push(id);
    const flow=t=>V(s*(3.67+1.73*sin(t*PI*.94)+.72*t*t),
      1.08+.74*sin(TAU*t)-4.46*t,5.29+8.94*t-.52*t*t);
    const breadth=t=>1.67*pow(1-t,.69)+.035;
    const height=t=>1.42*pow(1-t,.63)+.04;
    sweep(skin,id,flow,breadth,height,shadow,12,9);
    for(let j=0;j<6;j++) {
      const horn=(u,v,h)=>{
        const t=(j+.965*u)/6, a=TAU*v+.56*t, p=flow(t);
        const r=(.22+h)*(1-t);
        p.x+=s*cos(a)*(breadth(t)+r);
        p.y+=sin(a)*(height(t)+r);
        p.z+=.4*cos(a)*(1-t);
        return p;
      };
      skin.sheet(4,10,(u,v)=>horn(u,v,.13*sin(PI*u)),(u,v)=>
        u===1 ? gold : u===0?black : v<.55?shell:shadow,id);
      line(skin,id,v=>horn(.87,v,.22),.071*(1-j*.1),j%2 ? steel : gold,12,4);
    }
    line(skin,id,t=>flow(t).add(V(-s*breadth(t),-.05,0)),t=>.15*(1-t)+.027,gold,16);
    line(veins,id,t=>flow(t).add(V(0,-height(t)-.18*(1-t),.08)),.071,blue,18);
    sweep(skin,id,t=>flow(.82+.18*t),t=>.54*(1-t)+.017,t=>.48*(1-t)+.017,gold,9,8);
    // 向下延伸的感光须随额鳍摆动。基部嵌入节状甲，末端收成一条光丝。
    const feel=t=>V(s*(4.48+.46*t+2.38*t*t), -1.60-6.78*t+.20*sin(TAU*t),9.15+2.78*sin(t*PI*1.18));
    sweep(skin,id,feel,t=>.56*(1-t)+.024,t=>.35*(1-t)+.02,armor,14,6);
    line(skin,id,t=>feel(t).add(V(s*.43*(1-t),0,.24*(1-t))),t=>.14*(1-t)+.016,gold,13,4);
    line(veins,id,t=>feel(t).add(V(0,-.08*(1-t),.39*(1-t))),t=>.09*(1-t)+.022,blue,13,4);
    for(let j=0;j<4;j++) {
      const a=V(s*(2.79+.73*j),-1.84-.25*j,7.96-1.09*j);
      const gill=t=>a.clone().add(V(s*(1.5*t+.38*sin(t*PI)),-1.06*sin(PI*t)-.38*t,-2.47*t));
      sweep(skin,id,gill,t=>.17+.5*sin(PI*t),.31,shell,7,6);
      line(veins,id,t=>gill(.08+.76*t).add(V(0,-.283,.13)),.062,ice,7);
    }
    const brow=t=>V(s*(.24+5.41*t),2.49-.72*t+.46*sin(PI*t),9.34-1.64*t);
    const temple=(u,v,h)=>{
      const p=brow(u);
      return p.add(V(s*.47*v,1.36*v-.47+.36*sin(u*PI)+h,1.13-2.62*v+h));
    };
    panel(spine,temple,armor,10,6,true);
    sweep(skin,spine,brow,t=>1.06-.51*t,t=>.59+.35*sin(PI*t),armor,12,9);
    line(skin,spine,t=>brow(t).add(V(0,.17,.98-.45*t)),.109,gold);
    for(let i=0;i<3;i++) {
      const p=brow(.56+.115*i).add(V(0,-.24-.22*i,1.27-.042*i));
      const path=t=>p.clone().add(V(s*.40*t,-.11*t,-.09*t));
      line(skin,spine,path,.26,black,3,8);
      line(veins,spine,t=>path(t).add(V(0,-.11,.22)),.138,ice,3,8);
    }
  }

  // 两翼节点随刚性关节运动；眼球、光圈和命中球共用同一个局部中心。
  const center=joint(spine,0,-.83,10.79,'Crown eye');
  const eyes=[];
  for(const [i,carrier] of [wings[0].socket,wings[1].socket,center].entries()) {
    const main=i===2, s=main?0:wings[i].s, R=main?2.22:1.9;
    const node=new THREE.Group();
    node.name=['Left eye','Right eye','Crown eye'][i];
    node.rotation.set(.405,-s*.335,0,'YXZ');
    joints[carrier].add(node);
    nodes.push(node);
    const disk=(x,y,z)=>V(x*R,y*R,z*R).applyQuaternion(node.quaternion).add(rest[carrier]);
    const flat=(x,y,z)=>V(x,y,z);
    const casing=(u,v)=>{
      const a=u*TAU, r=1.23+.23*sin(PI*v)-.36*v;
      return disk(cos(a)*r,sin(a)*r,.03-1.31*v);
    };
    skin.sheet(mobile?22:36,mobile?4:6,casing,(u,v)=>v<.32?shadow:ink,carrier,true);
    hoop(skin,carrier,disk,1.13,.20,.21,shell,0,TAU,32);
    hoop(skin,carrier,disk,1,.084,.232,gold,0,TAU,36);
    hoop(skin,carrier,disk,.89,.05,.20,ink,0,TAU,32);
    arc(skin,carrier,disk,.465,.94,.026,black);
    for(let j=0;j<12;j++) {
      const a=TAU*j/12;
      arc(skin,carrier,disk,1.19,.178,.218,j%3?bronze:gold,a+.027,a+.42,5);
      arc(skin,carrier,disk,1.18,.084,.221,ink,a+.084,a+.366,4);
      arc(skin,carrier,disk,1.31,.095,.129,j%3?steel:gold,a+.046,a+.40,4);
      arc(skin,carrier,disk,.68,.43,.033,shadow,a+.02,a+.48,5);
    }
    // 冷却后的空眼窝仍可见，损坏只熄灭对应的能量层。
    // 斜插的钛合金锁片嵌入眼座，侧视也能读出外环的厚度。
    const locks=main?8:6;
    for(let j=0;j<locks;j++) {
      const a=TAU*j/locks+PI/locks;
      const scale=(u,v,h=0)=>{
        const theta=a+.25*(u-.5)+.09*v;
        const r=1.29+.11*sin(PI*v)-.17*v+h;
        return disk(r*cos(theta),r*sin(theta),.123-.86*v);
      };
      skin.sheet(4,4,(u,v)=>scale(u,v,.026*sin(u*PI)),(u,v)=>u===0?gold:v===0?steel:armor,carrier);
      skin.sheet(1,3,(u,v)=>scale(.36+.28*u,.13+.63*v,.034),bronze,carrier);
    }
    const lens=batch();
    const hot=tint(0xff1e03,1.84), rim=tint(0xff5905,3.12), white=tint(0xffb272,4.15);
    lens.sheet(mobile?(main?40:28):(main?72:48),10,(u,v)=>{
      const a=u*TAU, r=.004+.859*v;
      return V(r*cos(a),r*sin(a),.12+.41*(1-r*r));
    },(u,v)=>{
      const iris=.62+.32*sin(154*u+v*2.1)+.10*sin(310*u-v*3.4);
      if(main) {
        if(v<.29) return white;
        if(v<.73) return shade(rim,iris*1.6);
        return v>.91 ? shade(hot,.8) : shade(hot,.41*iris);
      }
      if(v<.20) return white;
      if(v<.32) return hot;
      if(v<.53) return shade(hot,.031);
      if(v<.67) return shade(rim,iris);
      return v>.90 ? rim : shade(hot,.09*iris);
    },undefined,true);
    const pupilStart=lens.count;
    if(main) {
      // 梭形瞳孔前覆一层高光，保留虹膜中间的暗部，避免辉光将整眼烧白。
      lens.sheet(8,20,(u,v)=>{
        const x=(u*2-1)*.203*pow(sin(PI*v),.83), y=(v-.5)*1.34;
        return V(x,y,.55-.41*(x*x+y*y));
      },(u,v)=>u<.12 || u>.88 ? hot : shade(black,.38));
      lens.sheet(14,3,(u,v)=>V(-.17+.075*v*cos(TAU*u),.22+.09*v*sin(TAU*u),.548),white,undefined,true);
    }
    const pupilEnd=lens.count;
    arc(lens,undefined,flat,.938,.041,.244,rim);
    for(let j=0;j<12;j++) {
      const a=j*PI/6;
      arc(lens,undefined,flat,1.17,.042,.236,j%3 ? rim : white,a+.10,a+.34,4);
      arc(lens,undefined,flat,.762,.039,.338,white,a+.12,a+.45,4);
    }
    const mat=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide});
    const lensGeo=lens.build();
    if(main) {
      // 单个形态目标只改变瞳孔宽度，蓄力时收缩，眼窝和命中点保持不动。
      const position=lensGeo.getAttribute('position'), narrow=position.clone();
      for(let j=pupilStart;j<pupilEnd;j++) {
        const x=position.getX(j);
        narrow.setXYZ(j,x*.34,position.getY(j),position.getZ(j)+.36*x*x);
      }
      lensGeo.morphAttributes.position=[narrow];
    }
    const iris=new THREE.Mesh(lensGeo,mat);
    iris.name='Iris';
    iris.scale.setScalar(R);
    node.add(iris);
    eyes.push({iris,mat,R});
  }

  const intact=[1,1,1];
  // 背脊是连在皮肤上的鳍片，沿躯干逐段收窄。
  for(let i=0;i<9;i++){
    const z=4-i*1.45,h=2.6+Math.sin(i*.38)*1.6;
    sweep(skin,spine,t=>V(0,1.35+h*t,z-2.7*t*t),t=>.56*(1-t)+.035,t=>1.15*(1-t)+.05,shadow,8,7,V(0,0,1));
  }
  const tail=[];
  for(let i=0;i<14;i++) tail.push(joint(i?tail[i-1]:spine,0,0,-10.3-i*2.15,'Spine '+i));
  const lash=p=>{
    const v=clampedIndex((-p.z-10.3)/2.15-.5,tail.length-1), index=Math.floor(v);
    return [index<0?spine:tail[index],tail[min(index+1,tail.length-1)],v-index];
  };
  const whip=t=>V(0,.5+.5*sin(PI*t),-10-29*t);
  const thick=t=>1.72*pow(1-t,3)+.14;
  sweep(skin,lash,whip,thick,t=>thick(t)*.83,shadow,mobile?28:48,mobile?6:10);
  for(let i=0;i<19;i++) {
    const wrap=(u,v)=>{
      const a=u*TAU,t=(i+.91*v)/19, r=thick(t)*1.13+.074*sin(PI*v);
      return whip(t).add(V(r*cos(a),.88*r*sin(a),-.6*(1-t)*sin(a)));
    };
    skin.sheet(mobile?7:10,mobile?2:4,wrap,(u,v)=>v===0?gold:v===1?ink:armor,lash,true);
  }
  const trails=[];
  for(const s of [-1,1]) {
    const silk=(u,v)=>{
      const w=sin(PI*u), x=.34+2.77*w+1.54*u+.67*sin(u*PI*3);
      const d=(v-.5)*(.12+1.38*w);
      return V(s*(x+d*cos(6*u)),.24+1.06*sin(7*u)+d*sin(6*u),-14-27*u);
    };
    skin.sheet(mobile?24:44,4,silk,(u,v)=>v===0 || v===1?gold:armor,lash);
    line(veins,lash,t=>silk(t,.5),t=>.018+.073*sin(PI*t),blue,37,5);
    line(veins,lash,t=>whip(t).add(V(s*thick(t)*.84,-thick(t)*.73,0)),.047,ice,32,4);
    // 尾端的薄纱和翼后离子流使用渐隐加色；不在场景内创建灯光或粒子对象。
    plumes.sheet(mobile?20:38,4,(u,v)=>silk(u,.5).add(V(s*(v-.5)*2.88,.35,-3*u)),
      (u,v)=>shade(blue,.24*sin(v*PI)*sin(u*PI)),lash);
    for(const [x,y,z,r,length] of [[4.92,-.45,-5.89,1.02,14],[7.26,-.17,-5.31,.59,9]]) {
      const jet=joint(spine,x*s,y,z,'Slipstream');
      const nozzle=(a,b,d)=>V(s*x+a*r,y+b*r,z+d*r);
      hoop(skin,spine,nozzle,1,.27,.88,shell,0,TAU,18);
      hoop(skin,spine,(a,b,c)=>nozzle(a,b,c-.85),1.02,.1,.15,gold,0,TAU,18);
      arc(veins,spine,nozzle,.53,1.05,-1.01,ice,0,TAU,20);
      plumes.sheet(mobile?6:10,mobile?6:12,(u,v)=>{
        const a=TAU*u, w=(1-v)*(.72+.15*sin(PI*v*5))+.12;
        return V(s*(x+.12*length*v)+w*r*cos(a),y+w*r*sin(a)-1.55*v,z-r-length*v);
      },(u,v)=>shade(blue,pow(1-v,3)*(.42+.36*cos(TAU*3*u))),jet,true);
      trails.push(jet);
    }
  }

  body.updateMatrixWorld(true);
  const skeleton=new THREE.Skeleton(joints);
  const glow=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide});
  const mist=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide,
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,forceSinglePass:true});
  for(const [source,mat,name] of [[skin,enamel(),'Carapace'],[veins,glow,'Bioluminescence'],[plumes,mist,'Trails']]) {
    const mesh=new THREE.SkinnedMesh(source.build(),mat);
    mesh.name=name;
    mesh.bind(skeleton,new THREE.Matrix4());
    // 保守包围球覆盖振翅和尾鞭的完整范围，避免逐帧遍历蒙皮顶点。
    mesh.boundingSphere=new THREE.Sphere(V(0,0,-7),47);
    body.add(mesh);
  }

  // 角速度、受创和拍翼包络按秒积分。尾部逐节跟随前一节的方向，避免整条尾巴同时转弯。
  const damp=THREE.MathUtils.damp;
  const lastHP=[1,1,1], recoil=[0,0,0], trauma=[0,0,0];
  const wakeYaw=new Float32Array(tail.length), wakePitch=new Float32Array(tail.length);
  let clock=0, phase=1.43, effort=.52, turn=0, surge=0, yaw=0, pitch=0;
  let previousTime, previousMode;
  function update({time,delta=0,health=intact,charge=0,fallen=0,mode='',dive=0,pull=0}={}) {
    const dt=min(.1,max(0,delta));
    clock=Number.isFinite(time)?time:clock+dt;
    const t=clock, danger=sat(charge), fall=sat(fallen), alive=1-fall;
    const cut=previousMode!==mode || previousTime===undefined || abs(t-previousTime)>.45;
    previousMode=mode; previousTime=t;
    const yawDelta=body.rotation.y-yaw;
    const yawRate=cut||!dt?0:Math.atan2(sin(yawDelta),cos(yawDelta))/dt;
    const pitchRate=cut||!dt?0:(body.rotation.x-pitch)/dt;
    yaw=body.rotation.y;
    pitch=body.rotation.x;
    turn=damp(turn,THREE.MathUtils.clamp(yawRate,-1.6,1.6),5,dt);
    for(let i=0;i<3;i++){
      const h=sat(health[i]??1), loss=lastHP[i]-h;
      if(cut || loss<0) {recoil[i]=0;trauma[i]=0;}
      if(!cut && loss>0){
        recoil[i]=min(1.45,recoil[i]+.35+loss*3.5+(h===0?.55:0));
        trauma[i]=min(1,trauma[i]+.27+loss);
      }
      recoil[i]*=Math.exp(-8.2*dt);
      trauma[i]*=Math.exp(-2.75*dt);
      lastHP[i]=h;
    }
    const imbalance=lastHP[0]-lastHP[1];
    const lurch=recoil[1]-recoil[0];
    const breath=sin(1.64*t+.43*sin(.62*t));
    const glide=THREE.MathUtils.smoothstep(sin(t*1.07)+.42*sin(t*.57+1.7),-.46,.71);
    const drive=sat((.36+.61*(1-glide)+.23*danger)*(1-.86*dive)+.68*pull);
    effort=damp(effort,drive,drive>effort?6:3,dt);
    phase=(phase+dt*(1.28+1.22*effort+.22*sin(.83*t)+.41*pull))%TAU;
    surge=(surge+dt*(1.58*danger+.53*fall))%TAU;
    const stroke=phase-.29*cos(phase)+.07*sin(2*phase);
    const pulse=.5+.5*sin(t*5.1+danger*4);
    joints[chest].scale.set(1+.026*breath,1+.074*breath+.032*danger,1);
    joints[spine].position.y=.48*effort*cos(stroke-.95)+.16*breath-.33*recoil[2];
    joints[spine].rotation.set(.055*effort*sin(stroke-.4)-.1*recoil[2]+.026*breath,
      .032*sin(t*.88)+.07*turn-.033*lurch,.038*sin(t*1.14)-.14*turn-.115*imbalance-.11*lurch);
    for(let i=0;i<2;i++) {
      const {chain,fringe,s,socket}=wings[i], loss=1-lastHP[i];
      const localDrive=effort*(1-.24*loss);
      let lastRoll=0, lastPitch=0, lastSweep=0;
      for(let j=0;j<chain.length;j++) {
        const u=(j+.5)/chain.length;
        const p=stroke-(1.91+.86*effort)*u+s*.23*sin(t*.91);
        const flick=trauma[i]*sin(phase*5-5*u)*.064-recoil[i]*.26*(1-u);
        const bend=(.37+.67*u)*sin(p)+.125*u*sin(2*p+.61);
        const roll=s*(alive*(.065+.37*u**4+localDrive*bend+.13*pull+flick-.16*loss
          +.085*s*turn*u-.14*dive*u)+fall*(-.45-.69*u+.13*sin(3*t-u*4)));
        const twist=(.074+.245*u)*cos(p-.45)*localDrive+.18*u*fall+.06*breath*u;
        const sweep=s*(-.09-.18*localDrive*sin(p+.44)+(.39*dive+.14*loss+.10*s*turn)*u+.7*u*fall);
        joints[chain[j]].rotation.set(twist-lastPitch,sweep-lastSweep,roll-lastRoll,'ZXY');
        lastRoll=roll; lastPitch=twist; lastSweep=sweep;
        const web=joints[fringe[j]];
        const flex=localDrive*.25*cos(p-1.24)+.07*sin(3.64*t-u*6)+.14*pull;
        web.rotation.x=damp(web.rotation.x,flex*alive-.21*fall,12-u*6,dt);
        web.rotation.y=s*.048*sin(p-1.42)*localDrive;
      }
      joints[socket].position.z=rest[socket].z-.52*recoil[i];
      joints[socket].rotation.x=.045*breath+.17*recoil[i];
      joints[fins[i]].rotation.set(.11*cos(stroke-.78)+.15*danger+.054*breath,.13*s*sin(stroke-.5)+.13*s*danger,
        s*(.14*sin(phase)+.23*fall-.11*recoil[i]));
    }
    joints[center].position.z=rest[center].z-.62*recoil[2];
    let drag=turn, lift=THREE.MathUtils.clamp(pitchRate,-1,1);
    const follow=1-Math.exp(-12*dt);
    for(let i=0;i<tail.length;i++) {
      const u=i/tail.length, p=t*1.94-i*.48+.52*sin(.7*t-i*.06);
      const oldYaw=wakeYaw[i], oldPitch=wakePitch[i];
      wakeYaw[i]+=(drag-oldYaw)*follow;
      wakePitch[i]+=(lift-oldPitch)*follow;
      drag=oldYaw; lift=oldPitch;
      joints[tail[i]].rotation.set(.057*cos(p-.64)+.042*fall-.059*wakePitch[i]-.021*dive,
        (.065+.123*u+.02*danger)*sin(p)-.086*wakeYaw[i]+.035*sin(.86*t-i*.16),
        .073*cos(p+.84)+.044*wakeYaw[i]);
    }
    for(let j=0;j<trails.length;j++) {
      const jet=joints[trails[j]];
      jet.scale.z=.91+.12*sin(13*t+j*2.3)+danger*.63;
      jet.rotation.x=.11*sin(stroke-j*.42);
    }
    const warning=danger*(.68+.32*sin(t*14.8));
    const power=1.15+.24*pulse+warning*1.98;
    glow.color.setRGB(1+danger*6,1-.53*danger,1-.94*danger).multiplyScalar(power*(1-.97*fall));
    mist.color.setScalar((.8+.23*sin(t*8.2)+danger)*alive);
    for(let i=0;i<3;i++) {
      const {iris,mat,R}=eyes[i], h=sat(health[i]??1);
      nodes[i].visible=h>0 && fall<1;
      if(i===2) iris.morphTargetInfluences[0]=sat(.12+.09*sin(t*2.53)+danger*.79);
      iris.rotation.z=i===2 ? .09*sin(1.56*t) : (i===1?-1:1)*(.34*t+surge);
      iris.scale.setScalar(R*(.97+.024*sin(t*3+i)+.05*danger));
      mat.color.setRGB(1+warning*1.14,1-.85*danger,.94-.8*danger)
        .multiplyScalar((.84+.15*pulse+.35*h+.46*danger+1.34*recoil[i])*alive);
    }
  }
  update();
  return {body,nodes,update};
}
