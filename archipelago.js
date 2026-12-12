import * as THREE from './three.module.js';

const TAU = Math.PI * 2;
const { sin, cos, abs, pow, sqrt, min, max, floor } = Math;
const mix = (a, b, t) => a + (b - a) * t;
const clamp = x => max(0, min(1, x));
const smooth = x => (x = clamp(x), x * x * (3 - 2 * x));
const signedPow = (x, p) => Math.sign(x) * pow(abs(x), p);

function generator(seed) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}

// 周期值噪声。岩层按世界坐标采样，水流与雾共用一张可平铺的多频噪声图。
function noise(x, y, period = 256) {
  const i = floor(x), j = floor(y), mask = period - 1;
  const u = smooth(x - i), v = smooth(y - j);
  function hash(a, b) {
    let h = Math.imul(a & mask, 374761393) + Math.imul(b & mask, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  return mix(mix(hash(i, j), hash(i + 1, j), u), mix(hash(i, j + 1), hash(i + 1, j + 1), u), v);
}

function waterNoise() {
  const size = 256, pixels = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const u = i / size, v = j / size, k = (j * size + i) * 4;
      let sum = 0;
      for (let n = 4; n <= 128; n *= 2) sum += noise(u*n, v*n, n) * 2 / n;
      pixels[k] = sum * 255;
      pixels[k+1] = noise(u*32 + 4, v*32 + 7, 32) * 255;
      pixels[k+2] = noise(u*128, v*128, 128) * 255;
      pixels[k+3] = 255;
    }
  }
  const tex = new THREE.DataTexture(pixels, size, size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// 静态地质按材质合批，水体共用同一个时钟。
function batch() {
  const positions = [], colors = [], uv = [], indices = [];
  function put(x, y, z, u, v, r, g, b) {
    positions.push(x, y, z);
    colors.push(r, g, b);
    uv.push(u, v);
    return positions.length / 3 - 1;
  }
  function grid(cols, rows, sample, reverse = false) {
    const base = positions.length / 3;
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= cols; i++) {
        sample(i / cols, j / rows, i, j);
        if (!i || !j) continue;
        const d = base + j * (cols + 1) + i, a = d - cols - 2;
        if (reverse) indices.push(a,d,a+1, a,d-1,d);
        else indices.push(a,a+1,d, a,d,d-1);
      }
    }
  }
  function mesh(group, name, material, normals = false) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions,3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv,2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors,3));
    g.setIndex(indices);
    if (normals) g.computeVertexNormals();
    const m = new THREE.Mesh(g, material);
    m.name = name;
    group.add(m);
    return m;
  }
  return { put, grid, indices, mesh };
}

export function createArchipelago(world, rock, mobile = false) {
  const group = new THREE.Group();
  group.name = 'Archipelago';
  const random = generator(70319);
  const rand = (a,b) => mix(a,b,random());
  const stone = batch(), foam = batch(), falls = batch(), mist = batch();
  const rubble = !mobile && rock.detail?.map ? batch() : stone;
  const timeUniform = { value: 0 };
  const tex = waterNoise();

  function spray(x, y, z, size, rise) {
    const seed = random();
    const k = mist.put(x,y,z,0,0,size,rise,seed);
    mist.put(x,y,z,1,0,size,rise,seed);
    mist.put(x,y,z,1,1,size,rise,seed);
    mist.put(x,y,z,0,1,size,rise,seed);
    mist.indices.push(k,k+1,k+2,k,k+2,k+3);
  }

  // 白浪带里的崩塌碎礁。底面在水下，迎浪面的湿岩比崖顶更深。
  function skerry(x,z,r,seed) {
    const a=seed*TAU, h=r*(.46+noise(seed,3)*.97);
    const sides=mobile ? 5 : 7;
    const top=stone.put(x+r*.21,h,z-r*.13,x/5,z/5,.62,.73,.79);
    for (let i=0;i<=sides;i++) {
      const j=i%sides, t=a+TAU*j/sides;
      const scale=r*(.65+.51*noise(seed,j));
      const dx=cos(t)*scale, dz=sin(t)*scale*.83;
      const k=stone.put(x+dx*1.28,-1.3,z+dz*1.28,x/5+dx/4,z/5+dz/4,.085,.12,.16);
      const y=h*(.23+.62*noise(seed+8,j));
      stone.put(x+dx,y,z+dz,(x+dx)/5,(z+dz)/5,.31,.40,.46);
      if (i) stone.indices.push(k-2,k-1,k, k-1,k+1,k, top,k+1,k-1);
    }
  }

  // 沿山脊放样完整横断面，迎浪坡、分水岭和背坡共用顶点，无平顶封盖。
  // 每项为横向进深和相对高程。近岸岩床的软层被海浪掏空，硬层悬出。
  const basalt = [[1.13,0],[1.06,.08],[.96,.17],[.88,.24],[.91,.40],
    [.81,.45],[.77,.61],[.78,.69],[.67,.74],[.59,.88],[.42,.94],
    [.17,.99],[-.08,1],[-.33,.94],[-.56,.79],[-.74,.57],[-.93,.33],[-1.09,0]];
  const shelf = [[1.13,0],[.94,.17],[.83,.39],[.72,.46],[.68,.71],
    [.44,.90],[.08,1],[-.31,.91],[-.68,.62],[-1.05,0]];
  const talus = [[1,0],[.76,.41],[.46,.83],[.04,1],[-.48,.70],[-1,0]];
  const mountains = [[1,0],[.77,.23],[.55,.39],[.27,.74],[.09,.96],[-.12,1],
    [-.33,.83],[-.64,.47],[-.81,.20],[-1,0]];
  const lip = [[1.12,0],[.99,.09],[.89,.18],[.93,.31],[.86,.5],[.94,.73],
    [.91,.84],[.97,.96],[1,1],[.77,1.01],[.44,1.04],[.12,1.06],[-.31,1.04],[-.7,.75],[-1,0]];

  function crag(cx,cz,rx,rz,h,angle,seed,kind='stack') {
    const small=kind==='chip', far=kind==='ridge', cliff=kind==='lip';
    // 把细长独峰限制为倒塌的岩肩，防止小尺度岩块被拉成针尖。
    if (small) h=min(h,1.72*min(rx,rz)+1.4);
    else if (!cliff && !far) h=min(h,2.27*rx+3.6);
    const section=cliff ? lip : far ? mountains : small ? talus : mobile ? shelf : basalt;
    const n=cliff ? (mobile?36:76) : small ? (mobile?5:9) : far ? (mobile?12:29) : (mobile?13:31);
    const target=small ? rubble : stone;
    const c=cos(angle),s=sin(angle), rows=section.length-1;
    const rng=generator(floor(seed*9523));
    const dip=(rng()-.5)*.38, tilt=(rng()-.5)*.48;
    const tint=far ? .74 : .66+.35*rng();
    const edge=[], arc=new Float32Array(n+1);
    let lastZ=0,lastY=0;
    // 世界坐标中的斜层理贯穿相邻岩块，局部节理和冲沟改变脊线。
    target.grid(n,rows,(f,t,i,j)=>{
      const [depth,height]=section[j];
      const u=2*f-1;
      const shoulder=cliff ? .48 : far ? .13 : .34;
      const flank=smooth((abs(u)-shoulder)/(1-shoulder));
      const fault=noise(u*3.2+seed,seed*.53);
      const seam=noise(u*8.8+.65*t,seed+2*t);
      const grain=noise(seed+u*17.8,depth*4.8);
      const valley=abs(noise(seed+u*4.1+t*.32,1.9*depth)-.47);
      const stream=cliff ? smooth((.68-abs(u))/.16)*smooth((depth-.28)*2.3) : 0;
      const ridge=.96 + dip*u + .39*(fault-.49) + .19*(seam-.5) + .14*(valley-.25);
      const taper=1-pow(flank,far ? .72 : small ? 1.13 : 1.82);
      const profile=mix(ridge,1+(seam-.5)*.012,stream);
      const y=(h+2.4)*height*taper*profile - 2.4;
      const bed=sin(y*.83+cx*.15+cz*.08+u*rx*.26+fault);
      const step=.051*bed+.18*(seam-.5)+.133*(grain-.5);
      const spread=1-.37*flank+.29*(fault-.5);
      const along=u+height*(1-stream)*(tilt+.07*(grain-.5))*(1-u*u);
      const cross=mix(depth*spread+step+.11*sin(u*4.3+seed),depth+.44*step,stream);
      const dx=rx*along, dz=rz*cross;
      const x=cx+c*dx+s*dz, z=cz-s*dx+c*dz;
      // 纹理 V 沿剖面累计，不让陡坡和平台共享退化的平面投影。
      if(i===0 && j>0) {
        const [prevD,prevH]=section[j-1];
        lastZ=rz*(depth-prevD); lastY=h*(height-prevH);
      }
      if(j) arc[i]+=Math.hypot(lastZ,lastY*taper);
      const ao=.36+.54*seam+.32*grain+.22*valley+.081*bed;
      const shade=tint*ao*(.46+.54*smooth((y+.3)/4.6));
      target.put(x,y,z,seed*.43+(dx+dz*.13)/5,(arc[i]+dx*.15)/5,
        shade*.61,shade*.77,shade*.87);
      if(!far && !small){
        const k=j===0 ? i : i===n ? n+j : j===rows ? 2*n+rows-i : i===0 ? 2*(n+rows)-j : -1;
        if(k>=0) edge[k]=[x,z];
      }
    });
    if(!edge.length) return;
    const width=min(7,2.2+rx*.29);
    const count=edge.length;
    foam.grid(count,1,(u,v,i)=>{
      const [x,z]=edge[i%count];
      const gain=1+width*(1.63*v-.96)/max(1,Math.hypot(x-cx,z-cz));
      foam.put(mix(cx,x,gain),.22,mix(cz,z,gain),u*5,v,1,1,1);
    },true);
    // 只在暴露岸段保留崩塌裙，近景礁石由场景的扫描模型补足。
    if(cz<-180 || rx<6) return;
    for(let i=0;i<(mobile?2:6);i++){
      const [x,z]=edge[floor(rng()*count)];
      if(abs(x)>51) skerry(x,z,min(2.6,rx*.2)*(.45+rng()*.71),seed+i);
    }
  }

  // 用同一脊线的上、下边界围出石拱，拱腹向两端下切，顶部保留断崖和风蚀台地。
  function arch(cx,cz,angle) {
    const c=cos(angle), s=sin(angle);
    const along = mobile ? 32 : 72, around = mobile ? 12 : 24;
    const ends=[[],[]];
    stone.grid(along,around,(t,f,i,j) => {
      const a = (j===around ? 0 : f)*TAU;
      const v = signedPow(-cos(a),.55), w = signedPow(sin(a),.48);
      const u = 2*t-1;
      const joint = .7*noise(t*12,6)+.3*noise(t*36,4);
      const crack = noise(8+t*43, 19+v*2+w);
      const mid = (u+.055)*1.34;
      const ceiling = 30.2*sqrt(max(0,1-mid*mid)) - 2.3 + 5*u + 3.1*joint + 2*crack;
      const crown = 31+9*t+9*noise(t*4.6,3)+3*joint+4*sin(t*12)+1.4*crack;
      const dx = u*32 + v*1.85 + 1.25*(crack-.5);
      const dz = w*(5.7+7*u*u + 3.5*joint + 3*crack) + 1.75*sin(10*t);
      const x = cx+c*dx+s*dz, z = cz-s*dx+c*dz;
      const y = mix(ceiling,crown,(v+1)*.5) + 2*(noise(t*17+3,w+v)-.5);
      if (i===0 || i===along) ends[i===0 ? 0 : 1].push([x,y,z,dz]);
      const turf = smooth((v-.74+crack*.15)*4.7)*.31;
      const light = (.21+.72*smooth((v+.98)*1.5))*(.29+.47*joint+.60*crack);
      stone.put(x,y,z,(dx+.26*dz)/5,(y-.56*dz)/5,light*.65,light*(.85+turf),light*(1-.68*turf));

    });
    // 玩家可以绕到拱脚背后，使用原截面的边界缝合两个端面。
    ends.forEach((loop,side)=>{
      const low=loop[0], high=loop[around/2];
      const mid=stone.put((low[0]+high[0])*.5,(low[1]+high[1])*.5,(low[2]+high[2])*.5,
        0,(low[1]+high[1])*.1,.28,.38,.43);
      for (let j=0;j<=around;j++) {
        const [x,y,z,d]=loop[j];
        const k=stone.put(x,y,z,d/5,y/5,.46,.57,.68);
        if(j) stone.indices.push(mid,side?k:k-1,side?k-1:k);
      }
    });
    for (const dir of [-1,1]) {
      const x=cx+c*28*dir, z=cz-s*28*dir;
      crag(x,z,11,14,dir<0?30:36,angle,32+dir);
      crag(x+dir*6,z+5,7.4,9,dir<0?16:41,angle,41+dir);
      crag(x+dir*4,z-3,8,10,dir<0 ? 38 : 41,angle,73+dir);
      for (let i=0; i<5; i++) {
        const r = 3+i*.52;
        crag(x+dir*(i*3-6),z+11,r,r*1.37,9+noise(i,dir)*22,angle,78+i+dir,'chip');
      }
    }
  }

  function cascade(cx,cz,rx,rz,h,angle,seed,streams) {
    crag(cx,cz,rx,rz,h,angle,seed,'lip');
    const c=cos(angle), s=sin(angle);
    // 由一组大小、深浅不同的岩台打破瀑口平直轮廓，急流从柱群之间穿出。
    const outcrops=[[-.92,.61,.21,.74],[-.78,.76,.37,.91],[-.67,.96,.152,.63],
      [-.34,1.03,.047,.34],[.04,.982,.062,.16],[.40,.99,.072,.49],
      [.78,.68,.36,.98],[.67,.85,.16,.79],[.81,.87,.23,.62],[.95,.54,.19,.91]];
    for (let i=0;i<outcrops.length;i++) {
      const [u,v,rise,high]=outcrops[i];
      const x=cx+c*rx*u+s*rz*v, z=cz-s*rx*u+c*rz*v;
      const w=rx*rise*1.22;
      crag(x,z,w,w*1.26,h*high,angle,seed*31+i*2.72, i%3===1?'stack':'chip');
      for (let j=0;j<(mobile?1:4);j++) {
        const a=2.4*j+i;
        crag(x+w*.77*cos(a),z+w*.9*sin(a),w*.48,w*.57,h*high*(.32+j*.147),angle,seed+j*4.3+i,'chip');
      }
    }
    for (const [offset,width,speed] of streams) {
      // 每股水都有独立的横断面、初速和落点；弧形水舌在下落途中逐渐分流成被风拉开的细束。
      const countJets=max(1,Math.ceil(width/(mobile?3.1:1.75)));
      const rng=generator(7919*(seed+offset));
      const seconds=sqrt(2*h/9.81);
      const reach=speed*seconds;
      for(let k=0;k<countJets;k++){
        const w=width/countJets*(1.12+.38*rng());
        const start=offset+width*((k+.5)/countJets-.5);
        const drift=1.4+3.4*rng(), velocity=speed*(.72+.56*rng());
        const phase=seed+start+rng(), brim=noise(start,seed)*.67;
        // 椭圆截面闭合，斜看仍有厚度；风速对离开崖口较久的水束影响更大。
        const sides=mobile?6:10;
        falls.grid(sides,mobile?13:24,(u,t,i)=>{
          const theta=TAU*(i%sides)/sides;
          const f=t*1.13-.13, v=max(0,f);
          const air=noise(v*6,phase);
          const span=w*(.52-.13*sin(v*Math.PI)+.22*v*v);
          const dx=start+cos(theta)*span + drift*v*v + (air-.5)*v;
          const dz=rz*.978 + (f<0 ? f*rz*1.96 : velocity*seconds*f)
            +sin(theta)*(.31+span*(.26+v*.44)) + (air-.5)*1.28;
          const y=h+.19+brim-v*v*(h+2.8)+min(f,0)*16;
          falls.put(cx+c*dx+s*dz,y,cz-s*dx+c*dz,(1+cos(theta))*.5,f,
            w,phase,(.64+.32*sin(theta))/seconds);
        },true);
      }
      const x=cx+c*(offset+3)+s*(rz+reach), z=cz-s*(offset+3)+c*(rz+reach);
      const splash = max(3.5,width*.67);
      // 瀑底冲击白水单独向外扩散，水雾从同一落水带升起。
      foam.grid(24,1,(u,v) => {
        const a=TAU*u;
        foam.put(x+cos(a)*v*(splash+5),.47,z+sin(a)*v*(splash+4),a*2,v,2,1,1);
      },true);
      const count = Math.ceil((4+width*1.08)*(mobile ? .39 : 1));
      for (let k=0;k<count;k++) {
        const d=rand(-.61,.61)*width;
        spray(x+c*d+rand(-2.4,2.4),rand(0,1.65),z-s*d+rand(-2,2),
              rand(4.4,9),rand(3,12));
      }
      if (!mobile) {
        for (let k=0;k<5;k++) {
          const t = rand(.17,.94), d = offset+rand(-.6,.6)*width;
          spray(cx+c*d+s*(rz+reach*t), h*(1-t*t), cz-s*d+c*(rz+reach*t),rand(5,10),-rand(4,9));
        }
      }
    }
  }

  // 远山保持不连续，让空气透视在各道山脊间分层。整条中央航道（含远景）不放岛。
  for (const [x,z,w,d,h] of [
    [-283,52,68,53,74],[-249,-83,76,54,79],[-202,-136,47,53,78],
    [-302,-213,60,65,52],[-209,-286,73,47,33],[-125,-322,45,57,52],
    [-107,-267,31,32,39],[-81,-241,18,26,19],
    [107,-333,39,59,58],[168,-287,52,63,121],[208,-237,60,42,87],
    [303,-126,58,44,48],[266,-64,58,58,84],[211,76,61,46,79]
  ]) crag(x,z,w,d,h,.14,abs(x+z)*.71,'ridge');

  // 几个地标刻意错开纵深，镜头下降和前进时依次露出不同岸线。
  cascade(-100,-63,35,26,57,.66,6, [[-17.2,3.3,3.1],[-13.6,1.6,2.9],[-7.4,10.6,3.25],[2.8,7.4,4],[8.4,2.4,3.45],[11,2.1,2.9],[16,1.1,3.6]]);
  cascade(110,-160,36,25,74,-.61,9, [[-16,1.6,2.87],[-12,3.8,3],[-6,6.7,4.3],[3,9,3.6],[7,1.7,3.12],[13,2,3]]);
  arch(93,-48,-.55);

  // 主峰、海蚀柱、礁石各有独立尺度，避免整片岸线等距排列。
  const islands = [
    [-134,-80,31,29,73],[-147,-103,36,33,82],[-116,-103,20,22,68],
    [-77,-91,15,18,45],[-64,-86,7.3,9,26],[-69,-70,6,8,18],
    [-128,-31,15,17,44],[-137,-22,11,12,57],[-107,-27,11,9,23],
    [-79,-133,10,13,32],[-91,-140,12,9,47],[-65,-142,5,5,14],
    [-116,-178,24,19,24],[-163,-161,12,13,39],
    [-62,21,9,11,25],[-78,24,13,11,39],[-94,33,19,16,32],
    [-54,11,4.2,5,9],[-114,60,16,11,21],[-131,89,23,15,48],
    [126,-26,15,16,37],[140,-31,17,18,52],[154,-18,24,14,32],
    [68,-74,6,8,15],[81,-91,9,11,26],[93,-99,7,6,15],
    [149,-191,20,22,77],[135,-183,34,36,81],[84,-181,13,15,56],
    [74,-158,8,10,38],[139,-146,16,20,52],[133,-124,8,9,28],
    [78,-214,12,15,34],[90,-239,11,16,41],
    [68,38,10,12,17],[84,43,9,12,34],[92,56,18,19,28],[130,25,16,16,26]
  ];
  islands.forEach(([x,z,w,d,h],i) => {
    const rng = generator(8291+i*7);
    const a = (rng()-.5)*.73;
    crag(x,z,w,d,h,a,12.47+i*7.6);
    const count = w>10 ? (mobile?3:6) : (mobile?1:3);
    for (let j=0;j<count;j++) {
      const theta = j*2.39996+i;
      const dx = w*cos(theta), dz = d*sin(theta);
      const f = .23+.32*rng(), size=w*f;
      const px = x+dx*.91, pz=z+dz*.88;
      if (abs(px)<47+size*1.8) continue;
      crag(px,pz,size,size*(.73+.54*rng()),h*(.16+.53*rng()),a,theta*17+3,'chip');
    }
  });

  // 只接收白名单内的贴图；扫描材质不参与主崖体的片元混合，手机共用主批次。
  function surface(maps) {
    const material=new THREE.MeshStandardMaterial({
      map:maps.map??null, normalMap:maps.normalMap??null, roughnessMap:maps.roughnessMap??null,
      normalScale:new THREE.Vector2(.94,.94), vertexColors:true,roughness:.91,metalness:0
    });
    material.onBeforeCompile=shader=>{
      shader.uniforms.coastField={value:tex};
      shader.vertexShader='varying vec4 cliff;\n'+shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\ncliff=vec4(position,normal.y);');
      shader.fragmentShader='uniform sampler2D coastField; varying vec4 cliff;\n'+shader.fragmentShader
        .replace('#include <color_fragment>',`
          #include <color_fragment>
          vec3 P=cliff.xyz;
          vec2 bedUV=vec2(P.x*.74+P.z*.59,P.y+P.x*.095-P.z*.16);
          vec3 fissure=texture2D(coastField,bedUV*vec2(.026,.123)).rgb;
          vec3 mossField=texture2D(coastField,(P.xz+P.y*vec2(.38,.64))*.042).rgb;
          float level=bedUV.y*.092+fissure.r*.053+mossField.r*.137;
          vec3 beds=texture2D(coastField,vec2(bedUV.x*.004,level)).rgb;
          float strata=smoothstep(.025,.24,abs(beds.r-.46));
          float wet=1.-smoothstep(1.1,5.0,P.y+1.7*fissure.g);
          float turf=smoothstep(.46,.92,cliff.w+.77*(mossField.r-.52)+.23*(mossField.g-.52))*(1.-wet);
          float fracture=mix(.75,1.,strata)*(.42+.77*fissure.r+.19*fissure.g+.23*beds.g);
          diffuseColor.rgb*=mix(vec3(.80,.92,1.02),vec3(.76,1.18,.51),turf);
          diffuseColor.rgb*=mix(fracture,.92,turf)*(1.-wet*.32);
        `).replace('#include <roughnessmap_fragment>',`
          #include <roughnessmap_fragment>
          roughnessFactor=mix(clamp(roughnessFactor*.88,.37,.88),.24,wet);
          roughnessFactor=mix(roughnessFactor,.94,turf);
        `);
    };
    return material;
  }
  stone.mesh(group,'Basalt',surface(rock),true).receiveShadow=!mobile;
  if(rubble!==stone) rubble.mesh(group,'Talus',surface(rock.detail),true).receiveShadow=true;

  // 水帘、浪花、雾团共用时间与噪声。保留深度测试，防止水雾穿透基地。
  function waterLayer(geometry,name,order,vertex,fragment) {
    const material = new THREE.ShaderMaterial({
      transparent:true, depthWrite:false, side:THREE.DoubleSide, forceSinglePass:true,
      vertexColors:true, fog:true,
      uniforms:{...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
        clock:timeUniform, field:{value:tex}},
      vertexShader:`
        #include <fog_pars_vertex>
        uniform float clock;
        varying vec2 st;
        varying vec3 info, place;
        void main(){
          st=uv; info=color; place=position;
          vec4 mvPosition=modelViewMatrix*vec4(position,1.);
          ${vertex}
          gl_Position=projectionMatrix*mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader:`
        #include <fog_pars_fragment>
        varying vec2 st;
        varying vec3 info, place;
        uniform float clock;
        uniform sampler2D field;
        vec3 cloud(vec2 p){return texture2D(field,p).rgb;}
        void main(){
          ${fragment}
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`
    });
    const m=geometry.mesh(group,name,material);
    m.renderOrder=order;
    return m;
  }

  waterLayer(foam,'Breakers',1,`
    float tide=.56*sin(position.x*.27+position.z*.24+clock*1.78)
              +.38*cos(position.z*.53-clock*2.)
              +.21*sin(position.x*.65-position.z*.34+clock*2.44);
    mvPosition.xyz+=viewMatrix[1].xyz*(.83*tide);
    info.g=smoothstep(-.3,.78,tide);
  `,`
    vec2 p=place.xz;
    vec3 eddy=cloud(p*.064+vec2(.016,.032)*clock);
    vec3 lace=cloud(p*.157-vec2(.028,.031)*clock+eddy.r*.21);
    float r=st.y;
    float runup=r+.19*eddy.g+.24*eddy.r+.06*sin(st.x*.7-clock*1.61);
    float lip=1.-smoothstep(.34,.91,runup);
    float w=sin(19.*r+eddy.r*9.+clock*2.8+st.x*.82);
    float froth=smoothstep(.38,.74,lace.r*.76+lace.g*.24+lip*.21+w*.12);
    float a=(1.-smoothstep(.44,1.,r))*(.075+.19*lip+.62*froth)*(.57+.43*info.g);
    if(info.r>1.5) a=min(1.,a+.28*lip);
    vec3 col=mix(vec3(.061,.103,.117),vec3(.65,.76,.78),froth);
    gl_FragColor=vec4(col,a);
  `);

  waterLayer(falls,'Cataracts',2,`
    float t=max(0.,uv.y);
    float gust=t*t*(.92*sin(color.y+clock*2.1-t*9.)+.36*cos(clock*3.7-t*18.));
    mvPosition.xyz+=mat3(viewMatrix)*vec3(gust,0.,.36*gust);
  `,`
    float t=max(st.y,0.);
    float lane=st.x*info.x;
    float travel=t-clock*(.273+.014*sin(info.y));
    vec3 swell=cloud(vec2(lane*.123+info.y,travel*1.07));
    float bend=(swell.r-.48)*(.062+.31*t)+(swell.g-.5)*t*.055;
    float x=lane+bend;
    vec3 thread=cloud(vec2(x*.092+info.y,travel*.43));
    vec3 spray=cloud(vec2(x*.37+info.y,travel*2.84+bend));
    vec3 jet=cloud(vec2(lane*.082+info.y, t*.044+info.y));
    float filament=thread.g*.51+thread.b*.17+spray.r*.32;
    float density=thread.r*.43+jet.r*.36+filament*.21;
    float fleck=(spray.g-.5)*.23;
    float edge=min(st.x,1.-st.x)*min(info.x,4.);
    float coverage=smoothstep(-.18,.36,edge+(swell.r-.52)*1.4+t*(spray.r-.52)*1.6);
    float aeration=smoothstep(.04,.85,t);
    float foam=smoothstep(.25,.78,density+(filament-.5)*.41+fleck+.051*aeration);
    float alpha=coverage*info.b*2.45*smoothstep(.28,.65,density+.08+(spray.r-.5)*.23);
    vec3 water=mix(vec3(.034,.068,.076),vec3(.19,.26,.29),swell.r);
    vec3 backlit=mix(vec3(.34,.48,.56),vec3(1.25,1.33,1.38),.65*thread.r+st.x*.23);
    vec3 col=mix(water,backlit,foam)+.47*pow(spray.g,5.)*aeration;
    gl_FragColor=vec4(col*.75,alpha*.86);
  `);

  const plumes = waterLayer(mist,'Spindrift',3,`
    float life=fract(color.b+clock*(.21+.14*color.b));
    float span=color.r*(.62+life*1.46);
    mvPosition.xyz+=mat3(viewMatrix)*vec3(life*life*5.4,color.g*life*(1.3-.3*life),life*2.6);
    mvPosition.xy+=(uv-.5)*span;
    info.r=sin(life*3.141593);
  `,`
    vec2 p=st-.5;
    vec3 vapour=cloud(st*.48+info.b*13.+vec2(-.034,-.082)*clock);
    float d=length(p)+(vapour.r-.5)*.34;
    float alpha=(1.-smoothstep(.015,.49,d))*info.r*min(1.,vapour.r*1.3);
    vec3 col=mix(vec3(.22,.31,.35),vec3(.82,.88,.9),st.y*.64+vapour.g*.24);
    gl_FragColor=vec4(col,alpha*(info.g>0. ? .59 : .20));
  `);
  plumes.geometry.computeBoundingSphere();
  plumes.geometry.boundingSphere.radius+=32;
  world.add(group);
  return { update(time) { timeUniform.value=time; } };
}
