import * as T from './three.module.js';

const PI = Math.PI, TAU = 2 * PI;
const {sin, cos, abs, sign, pow} = Math;
const V = (...p) => new T.Vector3(...p);
const clamp = T.MathUtils.clamp;
const rubber = 0, canvas = 1, coating = 2, metal = 3;

function noise(seed) {
  return () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
}

// 四种表面放在同一张图集。控制贴图的 RGB 依次是凹凸、粗糙度和金属度。
function workwear() {
  const n = 512, rand = noise(86);
  const color = new Uint8Array(n*n*4), surface = new Uint8Array(n*n*4);
  for (let y=0; y<n; y++) for (let x=0; x<n; x++) {
    const k = (y*n+x)*4, type = (x>>8) + (y>>8)*2;
    const weave = type===canvas ? sin(1.57*(x+y))*cos(.785*(x-y)) : 0;
    const grain = rand()+rand()-1, oil = sin(x*.07+y*.08)+sin(x*.138-y*.024);
    const dirty = 212 + grain*37 + weave*34 + oil*9;
    color[k]=color[k+1]=color[k+2]=clamp(dirty,0,255);
    surface[k]=clamp(128 + weave*82 + grain*(type===rubber ? 84 : 40),0,255);
    surface[k+1]=clamp([177,225,143,113][type] + grain*35 + oil*13,0,255);
    surface[k+2]=[3,0,49,212][type];
    color[k+3]=surface[k+3]=255;
  }
  // 局部刮擦改变高光与底色，布面保留经纬纹。
  for (let i=0; i<520; i++) {
    const x=rand()*512, y=rand()*512, angle=rand()*PI, len=3+rand()**4*68;
    if (x>=256 && y<256) continue;
    for(let j=0; j<len; j++) {
      const u=Math.floor(x+j*cos(angle)), v=Math.floor(y+j*sin(angle));
      if ((u>>8)!==(x>>8) || (v>>8)!==(y>>8)) break;
      const k=(v*n+u)*4;
      surface[k]=65;
      surface[k+1]=92;
      color[k]=color[k+1]=color[k+2]=rand()<.8 ? 248 : 96;
    }
  }
  function map(data) {
    const tex=new T.DataTexture(data,n,n);
    tex.magFilter=T.LinearFilter;
    tex.minFilter=T.LinearMipmapLinearFilter;
    tex.generateMipmaps=true;
    tex.anisotropy=4;
    tex.needsUpdate=true;
    return tex;
  }
  const grain=map(surface);
  return new T.MeshStandardMaterial({
    vertexColors:true, map:map(color), roughnessMap:grain, metalnessMap:grain,
    bumpMap:grain, bumpScale:.00011, roughness:1, metalness:1, envMapIntensity:.84
  });
}

// 每只手一套蒙皮。所有指节、护片和缝线在绑定姿态下合入同一个缓冲区。
function tailor() {
  const pos=[], colors=[], uv=[], indices=[], joints=[], weights=[];
  function sheet(id,type,hex,n,m,sample,reverse=false) {
    const base=pos.length/3, c=new T.Color(hex);
    for(let j=0;j<=m;j++) for(let i=0;i<=n;i++) {
      const u=i/n,v=j/m;
      const [p,light=1]=sample(u,v,j);
      pos.push(p.x,p.y,p.z);
      colors.push(c.r*light,c.g*light,c.b*light);
      uv.push((type%2+.016+.968*u)*.5,((type>>1)+.016+.968*v)*.5);
      joints.push(id,0,0,0);
      weights.push(1,0,0,0);
      if(i<n && j<m) {
        const a=base+j*(n+1)+i,b=a+1,d=a+n+1,e=d+1;
        if(reverse) indices.push(a,d,b,b,d,e);
        else indices.push(a,b,d,b,e,d);
      }
    }
  }

  // [轴向位置，宽半径，厚半径，横偏，纵偏，明度]，截面可从圆形过渡到圆角矩形。
  function loft(id,type,c,rows,n=16,exponent=1,frame=null,wrinkle=null) {
    sheet(id,type,c,n,rows.length-1,(u,v,j)=>{
      const [z,rx,ry,x=0,y=0,light=1]=rows[j], a=TAU*u-PI/2;
      const cx=sign(cos(a))*pow(abs(cos(a)),exponent);
      const cy=sign(sin(a))*pow(abs(sin(a)),exponent);
      const p=V(x+rx*cx,y+ry*cy,z);
      const tint=wrinkle ? wrinkle(p,a,j) : 1;
      if(frame) p.applyMatrix4(frame);
      return [p,light*tint];
    },rows[0][0]>rows[rows.length-1][0]);
  }

  function patch(id,type,c,x,y,z,w,l,h,tilt=0,turn=0) {
    const frame=new T.Matrix4().makeRotationFromEuler(new T.Euler(tilt-PI/2,0,turn)).setPosition(x,y,z);
    const a=w/2,b=l/2;
    loft(id,type,c,[[-h,a*.92,b*.94,0,0,.4],[-h*.5,a,b,0,0,.76],[-h*.18,a*.97,b*.97],
      [0,a*.86,b*.9,0,0,1.09],[.05,.01,.01]],w<6||l<6?6:12,.4,frame);
  }

  function seam(id,c,path,count,width) {
    for(let i=0;i<count;i++) {
      const p=path((i+.1)/count), q=path((i+.79)/count);
      const a=q.clone().sub(p).normalize().cross(V(0,1,0)).normalize().multiplyScalar(width);
      sheet(id,canvas,c,1,2,(u,v)=>[
        (u===0?p:q).clone().addScaledVector(a,2*v-1).add(V(0,v===.5?.39:0,0)),v===.5?1:.65
      ],true);
    }
  }

  function finish() {
    const geo=new T.BufferGeometry();
    for(const [key,values,size] of [['position',pos,3],['color',colors,3],['uv',uv,2],['skinWeight',weights,4]]) {
      geo.setAttribute(key,new T.Float32BufferAttribute(values,size));
    }
    geo.setAttribute('skinIndex',new T.Uint16BufferAttribute(joints,4));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }
  return {loft,patch,seam,finish};
}

export function createGauntlets(camera) {
  const device=new T.Group();
  device.name='Dive gloves';
  camera.add(device);
  const fabric=workwear();
  const black=0x11181a, grip=0x20282b, slate=0x343e41, cuff=0x384b54;
  const rust=0xc75b1a, orange=0xe57724, zinc=0x899394, thread=0xa29c82;
  const lamp=new T.MeshBasicMaterial({color:0x87b5a0,fog:false});
  const ledGeo=new T.BoxGeometry(4,1.2,2.5);

  function arm(sign) {
    const left=sign<0, rand=noise(left?813:431);
    const {loft,patch,seam,finish}=tailor();
    const root=new T.Group(), side=new T.Group();
    const bones=[], segments=[];
    const joint=(parent,x,y,z)=>{
      const b=new T.Bone();
      b.position.set(x,y,z);
      parent.add(b);
      bones.push(b);
      return b;
    };
    const wrist=joint(side,0,0,0), hand=joint(wrist,0,0,0);
    // 袖口收褶，肘侧渐宽。各截面的相位错开，避免形成车削圆柱。
    const folds=[[42,44],[48,47],[57,51],[64,56],[70,51],[78,59],[88,62],
      [96,61],[101,56],[106,58],[112,65],[124,66],[134,62],[147,68],[165,69],
      [184,65],[194,70],[212,69],[245,73],[295,78],[370,81],[448,83]];
    const sleeve=folds.map(([z,r],j)=>[z,r,r*.95,-z*.048,0,j<2?.53:1]);
    const phase=rand()*6;
    loft(0,canvas,left?cuff:0x32454c,sleeve,32,.93,null,(p,a,j)=>{
      const f=sin(a*5+phase+j*.33)+.65*cos(a*8-j*.27);
      p.x+=f*2.2*cos(a);
      p.y+=f*2.2*sin(a);
      p.z+=sin(2*a+.54*j)*4+cos(3*a+.19*j)*3;
      return .89+f*.10;
    });
    function band(z,r,h,c,type=rubber) {
      const b=Math.min(2,h*.24), d=r*(z>=50?.97:.91);
      // 救援带沿前臂的轴线偏移，保持在褶皱外侧。
      const x=z>=50?-(z+h*.5)*.048:0;
      loft(0,type,c,[[z,r-4,d-4,x,0,.55],[z+b,r,d,x],[z+h-b,r,d,x],[z+h,r-3,d-3,x,0,.6]],24,.91);
    }
    band(-5,44,58,black);
    band(1,46,8,grip);
    band(10,48,28,left?slate:black,canvas);
    band(40,49,6,grip);
    band(47,50,5,black);
    band(50,57,8,rust,canvas);
    band(146,74,24,left?rust:slate,canvas);
    band(152,74.8,4,0xb5b6a7,canvas);

    function scuff(id,x,y,z,w,l,count) {
      for(let i=0;i<count;i++){
        const px=x+w*(rand()-.5), pz=z+l*(rand()-.5);
        patch(id,metal,rand()>.4?zinc:grip,px,y,pz,.35+rand()*1.2,1+rand()**2*6,.26,0,rand()-.45);
      }
    }
    if(left) {
      // 左腕密封表，右腕快拆织带，保留不同的工作痕迹。
      patch(0,rubber,black,2,49,23,65,43,14);
      patch(0,coating,slate,2,52,23,60,38,7);
      patch(0,rubber,black,0,53,23,42,25,3);
      patch(0,metal,0x233439,0,53.5,23,37,21,2);
      for(let i=0;i<6;i++) patch(0,coating,i<4?0x819991:slate,-4+3*i,53.8,23,1.65,6,.7);
      for(const x of [-23,26]) for(const z of [12,34]) patch(0,metal,zinc,x,52.5,z,3.2,3.2,2);
      patch(0,coating,rust,31,47,24,8,17,9);
      scuff(0,3,52.24,7.4,33,1.4,7);
    } else {
      patch(0,metal,0x515957,1,47,24,56,35,11);
      patch(0,rubber,black,2,48,24,49,29,6);
      patch(0,canvas,rust,6,50,24,52,21,5);
      for(const z of [16,32]) seam(0,thread,t=>V(-12+t*34,50.18,z),9,.46);
      patch(0,metal,slate,-14,51,24,8,32,7);
      patch(0,coating,orange,24,52,24,13,24,6);
    }

    // 手背随掌骨拱起，小指侧较短，掌面防滑层与背面防撞条分开。
    loft(1,rubber,grip,[[13,33,23],[0,38,24],[-18,42,26,1],[-41,47,27,1],
      [-64,49,25],[-83,48,21,1],[-95,42,17,4],[-101,30,9,8],[-102,.2,.2,8]],24,.76);
    patch(1,rubber,black,0,26,-55,84,74,16,.01);
    patch(1,canvas,left?0x485459:0x3e5059,0,28,-54,78,68,11);
    for(const edge of [-1,1]) seam(1,thread,t=>V(34*edge,28.18,-28-50*t),12,.48);
    patch(1,rubber,grip,1,30,-55,61,54,7,0,-.074);
    patch(1,coating,left?0x565f5f:0x414d53,1,32,-55,56,49,5,0,-.074);
    for(let j=0;j<3;j++){
      patch(1,rubber,black,-2,32.6,-44-j*9,37,4.5,2,0,-.095);
      patch(1,rubber,slate,-2,33.2,-43-j*9,34,2,1.5,0,-.095);
    }
    patch(1,coating,rust,1,32.6,-71,39,5,2,0,-.074);
    scuff(1,2,32.9,-71,30,3,9);
    scuff(1,23,32.3,-54,4,31,7);
    for(let i=0;i<3;i++) patch(1,rubber,black,-3,-26,-35-i*16,61,13,8,PI,-.1);
    // 大鱼际与虎口连续包胶，指端以收窄的圆头封口。
    loft(1,rubber,grip,[[0,9,11,23,-4],[-17,20,18,29,-9],[-38,22,20,33,-10],
      [-56,17,16,38,-7],[-70,5,5,39,-7]],16);
    for(let i=0;i<5;i++) {
      const thumb=i===4;
      const x=[34,11,-12,-33,37][i], z=[-91,-95,-90,-79,-31][i];
      const lengths=[[39,26,22],[43,30,23],[40,28,22],[31,22,18],[31,32,26]][i];
      let y=thumb?-10:1-abs(i-1)*1.7;
      if(!thumb) {
        patch(1,rubber,black,x,22+y,z+7,22,26,11,.19);
        patch(1,rubber,slate,x,24+y,z+7,19,20,7,.19);
      }
      let parent=hand, base=z;
      for(let n=0;n<3;n++) {
        const bone=joint(parent,n?0:x,n?0:y,n?-lengths[n-1]:z);
        const id=bones.length-1, l=lengths[n];
        segments.push({bone,i,n});
        const r=[12.6,12.9,12.2,10.7,15.2][i]-n*.76;
        const shape=[
          [base+r*.8,r*.55,r*.59,x,y,.55],[base+r*.4,r*.93,r*.92,x,y,.74],
          [base,r,r,x,y],[base-l*.25,r*.94,r*.97,x,y],
          [base-l*.52,r*.95,r*.94,x,y],[base-l*.74,r*.96,r*.96,x,y]
        ];
        if(n===2) shape.push([base-l*.9,r*.81,r*.81,x,y],[base-l-2,r*.53,r*.49,x,y],[base-l-4,.05,.05,x,y]);
        else shape.push([base-l,r*.93,r*.95,x,y],[base-l-r*.51,r*.77,r*.73,x,y],[base-l-r*.8,.1,.1,x,y]);
        loft(id,rubber,n===2?black:grip,shape,14,.83);
        patch(id,rubber,n===2?grip:slate,x,y+r+.8,base-l*.46,r*1.54,l*.7,5);
        if(n<2) {
          for(const t of [.24,.46,.67]) patch(id,rubber,black,x,y+r+1.48,base-l*t,r*1.33,2.65,2);
          if(i<2 && n===0) patch(id,coating,rust,x,y+r+1.8,base-l*.67,13,2,2);
        }
        parent=bone;
        base-=l;
      }
    }

    // 先在毫米空间绑定，再整体缩放镜像；不为各指节逐帧重建实例矩阵。
    side.updateMatrixWorld(true);
    const mesh=new T.SkinnedMesh(finish(),fabric);
    mesh.bind(new T.Skeleton(bones),new T.Matrix4());
    mesh.frustumCulled=false;
    side.add(mesh);
    root.add(side);
    side.scale.set(-sign*.001,.001,.001);
    device.add(root);
    const led=new T.Mesh(ledGeo,lamp);
    led.position.set(left?-10:23,left?54:52.6,left?22:24);
    wrist.add(led);
    // 保持牵引线和释放特效的世界坐标接口，不再渲染悬浮物。
    const orb=new T.Object3D();
    orb.position.set(16,-29,-146);
    hand.add(orb);
    return {root,side,hand,segments,orb,sign,kick:0};
  }
  const arms=[arm(-1),arm(1)];
  let block=0,glide=0;
  function update(time,delta,guard,fly,sway,aspect) {
    const portrait=clamp((1-aspect)*1.9,0,1);
    const dt=clamp(delta,0,.1);
    block=T.MathUtils.damp(block,guard,guard>block?24:11,dt);
    glide=T.MathUtils.damp(glide,fly,7,dt);
    for(const a of arms) {
      const {root,sign,hand,segments}=a, left=sign<0;
      a.kick=Math.max(0,a.kick-dt*3.46);
      // 快速伸展后稍慢收回。挡反时左前臂抬高，滑翔时双臂向两侧平展。
      const t=1-a.kick;
      const reach=t<.31?sin(t*PI/.62):.5+.5*cos(PI*(t-.31)/.69);
      const guardPose=block*(1-reach), air=glide*(1-guardPose)*(1-reach);
      const breath=sin(time*(left?1.54:1.71)+sign*.92);
      const x=(left?.301:.293)+breath*.004-(left?.152:.109)*reach
        -(left?.151:.081)*guardPose+.082*air;
      const y=(left?-.249:-.222)+.005*breath+sway+(left?.118:.093)*reach
        +(left?.137:.031)*guardPose+.049*air;
      root.position.set(sign*x*(1-.42*portrait),y-.052*portrait,
        (left?-.412:-.387)-.132*reach-(left?.028:.098)*guardPose-.101*air);
      root.rotation.set(.41+.024*breath-.22*reach-.12*air,
        sign*((left?.48:.43)-.25*reach+(left?.32:.09)*guardPose-.49*air),
        -sign*((left?-.29:.12)+.047*breath-.25*air+(left?-.35:.34)*guardPose+.23*reach),'YXZ');
      hand.rotation.set((left?.17:.09)+.27*reach+(left?.07:.15)*guardPose-.13*air,
        -.13-.14*reach-.15*guardPose+.08*air+.02*breath,-.04+.09*air);
      const open=Math.max(reach,air*.87,guardPose*(left?.24:.73));
      for(const {bone,i,n} of segments) {
        const relax=.027*sin(time*1.81+i+sign);
        if(i===4) {
          bone.rotation.set(n?-.3+.24*open:-.24,-(n===0?.72+.29*open:.025),n===0?-.73:0,'YXZ');
        } else {
          const flex=(left?.23:.36)+i*.096+(n===1?.26:n===2?-.08:0);
          const spread=(i-1.34)*(.066+.16*open);
          bone.rotation.set(-flex*(1-.89*open)+relax-.18*guardPose,n===0?spread:0,0,'YXZ');
        }
      }
    }
    lamp.color.setRGB(.14+.16*block,.48+.24*block,.37+.15*block);
  }
  update(0,0,0,0,0,camera.aspect);
  return {device,arms,update,cast(index) {
    const a=arms[index];
    a.kick=1;
    return a.orb.getWorldPosition(V());
  }};
}
