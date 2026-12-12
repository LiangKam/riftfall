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

// 在内存中生成针叶枝梢的遮罩。三片相交的树冠共享它，远景仍能看到不对称的枝杈。
function needles() {
  const w=256, h=256, pixels=new Uint8Array(w*h*4), rand=generator(196);
  function dab(x,y,r,k) {
    for(let j=max(0,floor(y-r)); j<=min(h-1,y+r); j++) {
      for(let i=max(0,floor(x-r)); i<=min(w-1,x+r); i++) {
        if((i-x)**2+(j-y)**2>r*r) continue;
        const p=(j*w+i)*4;
        pixels[p]=pixels[p+1]=pixels[p+2]=k;
        pixels[p+3]=255;
      }
    }
  }
  for(let y=0;y<254;y++) dab(126,y,1+3*(1-y/254),90);
  for(let i=0;i<116;i++) {
    const y=23+i*1.92;
    const length=(.26+.74*rand())*(231-i*1.93)*.49;
    const slope=rand()*.32-.21;
    for(let j=0;j<length;j+=.71) {
      const x=126+(i%2 ? j:-j);
      const b=y+slope*j-5*sin(Math.PI*j/length);
      dab(x,b,1.6,133);
      dab(x,b+rand()*13-3,rand()*5+1,110+rand()*140);
    }
  }
  // 草尖和花穗只采样左上角的纯色区。
  dab(4,248,7,255);
  const tex=new THREE.DataTexture(pixels,w,h);
  tex.generateMipmaps=true;
  tex.minFilter=THREE.LinearMipmapLinearFilter;
  tex.magFilter=THREE.LinearFilter;
  tex.needsUpdate=true;
  return tex;
}

// 材质相同的碎岩、草木和水流各自合并。所有坐标为世界米制，运行时不重建地形。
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
  const stone = batch(), green = batch(), foam = batch(), falls = batch(), mist = batch();
  const timeUniform = { value: 0 };
  const tex = waterNoise();

  // 风剪草甸、针叶小树与零星花穗。轮廓都由三角面构成，不使用透明树片。
  function blade(x,y,z, w,h, angle, lean, rgb) {
    const dx = cos(angle)*w, dz = sin(angle)*w;
    const [r,g,b] = rgb;
    const k = green.put(x-dx,y,z-dz,.015,.97,r*.35,g*.36,b*.45);
    green.put(x+dx,y,z+dz,.015,.97,r*.51,g*.51,b*.53);
    green.put(x+lean,y+h,z+w*.25,.015,.97,r,g,b);
    green.indices.push(k,k+1,k+2);
  }

  function growth(x, y, z, size, trees) {
    const tint = rand(.6,1.25);
    if (trees && random() < .36) {
      const h = size * rand(1.55,3.85), lean = rand(.02,.17)*h;
      const shade = tint * rand(.71,1.36);
      for (let k = 0; k < (mobile ? 2 : 3); k++) {
        const a=k*1.047+x*8, w=h*rand(.23,.36), dx=w*cos(a), dz=w*sin(a);
        const p = green.put(x-dx,y-.2,z-dz,.05,0,.026,.061,.049);
        green.put(x+dx,y-.2,z+dz,1,0,.036,.083,.054);
        green.put(x+lean+dx,y+h,z+dz,1,1,.24*shade,.33*shade,.086*shade);
        green.put(x+lean-dx,y+h,z-dz,.05,1,.10*shade,.22*shade,.085*shade);
        green.indices.push(p,p+1,p+2,p,p+2,p+3);
      }
    } else {
      const h = size * rand(.38,1.2);
      const leaves = [.23*tint,.30*tint,.068*tint];
      for (let k = 0; k < (mobile ? 3 : 6); k++)
        blade(x+rand(-.52,.52)*h,y,z+rand(-.52,.52)*h,h*.34,h*rand(.6,1.3),k*2.39,h*.37,leaves);
      if (!mobile && random() < .26)
        blade(x+h*.31,y+h*.75,z,h*.12,h*.44,rand(0,TAU),.12,[.97,.38,.088]);
    }
  }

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

  // 岩层按围线展开，纵向断层贯穿各层；潮线掏蚀、层间退台和倾斜节理分别控制。
  function crag(cx,cz,rx,rz,h,angle,seed,kind = 'stack') {
    const shape = generator(floor(4567*seed));
    const c = cos(angle), s = sin(angle);
    const cliff = kind === 'lip', far = kind === 'ridge', small = kind === 'chip';
    const n = mobile ? (small ? 6 : far ? 13 : cliff ? 32 : 10)
                     : (small ? 8 : far ? 23 : cliff ? 62 : 17);
    const strata = small ? [0,.46,.9,1] : far ? [0,.31,.61,.81,1]
      : mobile ? [0,.13,.39,.63,.89,1] : [0,.075,.15,.33,.36,.59,.75,.78,.95,1];
    const lean = cliff ? 0 : mix(-.32,.32,shape());
    const taper = cliff ? .025 : far ? .69 : mix(.09,.44,shape());
    const moss = !small && !far && (cliff || shape() > .21);
    const tint = mix(.66,1.12,shape());
    const rim = [], foot = [];
    const circumference = Math.PI * (rx + rz);
    function point(a, t, row) {
      const u = signedPow(sin(a),cliff ? .70 : .84);
      const v = signedPow(cos(a),cliff ? .65 : .84);
      const radial = noise(6*u+seed,6*v+seed);
      const joint = noise(11*u+seed,10*v-seed);
      const crest = noise(2*u+seed,2*v-seed);
      const bed = noise(seed+3*t, seed-2*t);
      const split = noise(11*u+seed+t*2,11*v-seed+t*2);
      const ledge = !small && (row === 3 || row === 6) ? .064 : 0;
      const wall = 1.02 - taper*t + .32*(radial-.5) + .19*(joint-.5)
                 + .23*(bed-.5) + .14*(split-.5) + ledge;
      const cut = cliff && v > 0 ? smooth((.80-abs(u))/.18) : 0;
      const base = .986 - .14 * Math.exp(-t*t*45);
      const r = mix(wall, .97 + .10*(radial-.5) + .065*(split-.5), cut);
      const dx = rx*(u*r + lean*t);
      const dz = rz*mix(v*r, base + .12*(radial-.5) + .08*(split-.5) + (1-t)*.14*(joint-.5),cut);
      const summit = mix(1 + ((crest-.5)*(far ? .49 : .27) + (joint-.5)*.07)*min(1,3*rx/h), .996+.024*(radial-.5), cut);
      const shear = .06*u + .04*(crest-.5) + .032*(split-.5);
      const y = row === 0 ? -1.8 : h*(summit*t + shear*(1-t)*min(1,4*t));
      return { x:cx+c*dx+s*dz, z:cz-s*dx+c*dz, y, joint, radial, cut };
    }
    stone.grid(n,strata.length-1,(f,_,i,j) => {
      const p = point((i%n)*TAU/n, strata[j], j);
      if (j === 0) foot.push(p);
      if (j === strata.length-1) rim.push(p);
      const wet = .40 + .60*smooth((p.y-.4)/3.3);
      const shade = tint * wet * (.26+.53*p.radial+.45*p.joint) * (!mobile && !far && !small && (j===4 || j===7) ? .73 : 1);
      const turf = moss && j===strata.length-1 ? .84-p.cut*.75 : 0;
      stone.put(p.x,p.y,p.z, seed+f*circumference/5, (p.y+.11*p.x-.09*p.z)/5,
        shade*(.66-.20*turf),shade*(.82+.76*turf),shade*(.96-.64*turf));
    });
    // 顶面采用世界投影，崖顶短草沿真实边缘生长。贴图不在扇心拉伸。
    const top = h*(cliff ? 1.01 : far ? 1.03 : 1.018);
    const midX = cx + c*rx*lean, midZ = cz - s*rx*lean;
    function cap(x,y,z,brightness,grass) {
      return stone.put(x,y,z,x/5,z/5,brightness*(.65-.13*grass),
        brightness*(.8+1.3*grass),brightness*(.94-.63*grass));
    }
    const apex = cap(midX,top,midZ,tint,moss ? 1 : 0);
    for (let i = 0; i <= n; i++) {
      const p = rim[i], turf = moss ? (1-p.cut)*(.6+.4*p.joint) : 0;
      const k = cap(p.x,p.y,p.z,tint*(.65+.45*p.radial),turf);
      if (i) stone.indices.push(apex,k-1,k);
      if (turf > .48 && i < n && h>3) {
        const q = rim[i+1], count = mobile ? 1 : min(5,Math.ceil(circumference/n));
        for (let j = 0; j < count; j++) {
          const t = random(), r = rand(.015,.34);
          const x = mix(mix(p.x,q.x,t),midX,r), z = mix(mix(p.z,q.z,t),midZ,r);
          const y = mix(mix(p.y,q.y,t),top,r);
          growth(x,y-.16,z,min(1.6,h*.07)*rand(.66,1.2), h>11 && random()>.28);
        }
      }
    }
    if (far) return;
    const width = min(7, 1.45 + rx*.31);
    if (!small && rx>4 && cz>-166) {
      const clusters=mobile ? 2 : 5;
      for(let i=0;i<clusters;i++) {
        const p=foot[floor(shape()*n)];
        const stretch=1+(1.1+shape()*2.1)/min(rx,rz);
        const x=mix(cx,p.x,stretch), z=mix(cz,p.z,stretch);
        if (abs(x)<50) continue;
        const r=min(rx*.3,2.6)*(.52+shape()*.52);
        skerry(x,z,r,seed+i);
        if(!mobile) {
          skerry(x+r*1.21,z+r*.63,r*.64,seed+i+.38);
          skerry(x-r*1.02,z+r*.93,r*.41,seed+i+.65);
        }
      }
    }
    foam.grid(n,1,(u,t,i) => {
      const p=foot[i], r=1+(t ? width : -min(width*.45,min(rx,rz)*.72))/min(rx,rz);
      foam.put(mix(cx,p.x,r),.145+seed%1*.095,mix(cz,p.z,r),u*circumference,t,1,1,1);
    },true);
  }

  // 用同一脊线的上、下边界围出石拱，拱腹向两端下切，顶部保留断崖和风蚀台地。
  function arch(cx,cz,angle) {
    const c=cos(angle), s=sin(angle);
    const along = mobile ? 32 : 80, around = mobile ? 12 : 24;
    const ends=[[],[]];
    stone.grid(along,around,(t,f,i,j) => {
      const a = (j===around ? 0 : f)*TAU;
      const v = signedPow(-cos(a),.55), w = signedPow(sin(a),.48);
      const u = 2*t-1;
      const joint = noise(t*29,6);
      const crack = noise(8+t*43, 19+v*2+w);
      const mid = (u+.055)*1.34;
      const ceiling = 30.2*sqrt(max(0,1-mid*mid)) - 2.3 + 5*u + 3.1*joint + 2*crack;
      const crown = 31+8*t+10*noise(t*5.2,3)+4*joint+4*sin(t*12);
      const dx = u*32 + v*1.85 + 1.8*(crack-.5);
      const dz = w*(5.7+7*u*u + 3.5*joint + 3*crack) + 1.75*sin(10*t);
      const x = cx+c*dx+s*dz, z = cz-s*dx+c*dz;
      const y = mix(ceiling,crown,(v+1)*.5) + 2*(noise(t*17+3,w+v)-.5);
      if (i===0 || i===along) ends[i===0 ? 0 : 1].push([x,y,z,dz]);
      const turf = smooth((v-.74+crack*.15)*4.7);
      const light = (.21+.72*smooth((v+.98)*1.5))*(.29+.47*joint+.60*crack);
      stone.put(x,y,z,(dx+.26*dz)/5,(y-.56*dz)/5,light*.65,light*(.85+turf),light*(1-.68*turf));
      if (v>.93 && random()<.74) growth(x,y-.22,z,rand(.6,1.35),true);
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
    const outcrops=[[-.92,.71,.16,.90],[-.71,.81,.13,1.085],[-.58,.93,.078,.63],
      [-.34,1.03,.047,.34],[.04,.982,.062,.16],[.40,.99,.072,.49],
      [.58,.84,.10,1.044],[.67,.85,.16,.79],[.81,.87,.14,.62],[.95,.54,.19,.91]];
    for (let i=0;i<outcrops.length;i++) {
      const [u,v,rise,high]=outcrops[i];
      const x=cx+c*rx*u+s*rz*v, z=cz-s*rx*u+c*rz*v;
      const w=rx*rise;
      crag(x,z,w,w*1.26,h*high,angle,seed*31+i*2.72, i%3===1?'stack':'chip');
      for (let j=0;j<(mobile?1:4);j++) {
        const a=2.4*j+i;
        crag(x+w*.77*cos(a),z+w*.9*sin(a),w*.48,w*.57,h*high*(.32+j*.147),angle,seed+j*4.3+i,'chip');
      }
    }
    for (const [offset,width,speed] of streams) {
      const reach = speed*sqrt(2*h/9.81);
      const strips = mobile ? 1 : 2;
      for (let layer=0;layer<strips;layer++) {
        // 横向速度近似恒定，纵向自由落体。以飞行时间作为纵向 UV，纹理自然加速。
        const across = max(5,Math.ceil(width*(mobile ? .75 : 1.65)));
        falls.grid(across,mobile?12:24,(u,t) => {
          const f = t*1.14-.14, fall = max(f,0);
          const bank = noise(4*u+seed,offset);
          const ripple = noise(u*14+offset, t*4+seed);
          const dx = offset + (u-.5)*width*(1 + fall*fall*.32) + fall*fall*(1.55+1.6*(bank-.5));
          const dz = rz + (f<0 ? f*rz*1.73 : f*reach)
                    + (bank-.5)*(1+3.2*fall) + (ripple-.5)*.85 + layer*(.44+fall*1.14);
          const y = h + .28 + .24*bank - fall*fall*(h+1.6) + min(f,0)*1.2;
          falls.put(cx+c*dx+s*dz, y, cz-s*dx+c*dz, u, f,
            width, seed+offset+layer*5.8, layer ? .36 : 1);
        },true);
      }
      const x=cx+c*offset+s*(rz+reach), z=cz-s*offset+c*(rz+reach);
      const splash = max(3.5,width*.67);
      // 瀑底冲击白水单独向外扩散，水雾从同一落水带升起。
      foam.grid(24,1,(u,v) => {
        const a=TAU*u;
        foam.put(x+cos(a)*v*(splash+5),.47,z+sin(a)*v*(splash+4),a*2,v,2,1,1);
      },true);
      const count = Math.ceil((6+width*1.35)*(mobile ? .50 : 1));
      for (let k=0;k<count;k++) {
        const d=rand(-.61,.61)*width;
        spray(x+c*d+rand(-2.4,2.4),rand(0,1.65),z-s*d+rand(-2,2),
              rand(4.3,10.3),rand(3,13));
      }
      if (!mobile) {
        for (let k=0;k<5;k++) {
          const t = rand(.32,.94), d = offset+rand(-.6,.6)*width;
          spray(cx+c*d+s*(rz+reach*t), h*(1-t*t), cz-s*d+c*(rz+reach*t),rand(5,10),-rand(4,9));
        }
      }
    }
  }

  // 远山保持不连续，左前方日落方向压低山脊。整条中央航道（含远景）不放岛。
  for (const [x,z,w,d,h] of [
    [-283,52,68,53,74],[-249,-83,69,46,114],[-202,-136,47,53,78],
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
    [-134,-80,27,23,80],[-147,-103,23,22,94],[-116,-103,20,22,68],
    [-77,-91,15,18,45],[-64,-86,7.3,9,26],[-69,-70,6,8,18],
    [-128,-31,15,17,44],[-137,-22,11,12,57],[-107,-27,11,9,23],
    [-79,-133,10,13,32],[-91,-140,12,9,47],[-65,-142,5,5,14],
    [-116,-178,24,19,24],[-163,-161,12,13,39],
    [-62,21,9,11,25],[-78,24,13,11,39],[-94,33,19,16,32],
    [-54,11,4.2,5,9],[-114,60,16,11,21],[-131,89,23,15,48],
    [126,-26,15,16,37],[140,-31,17,18,52],[154,-18,24,14,32],
    [68,-74,6,8,15],[81,-91,9,11,26],[93,-99,7,6,15],
    [149,-191,20,22,77],[135,-183,21,29,91],[84,-181,13,15,56],
    [74,-158,8,10,38],[139,-146,16,20,52],[133,-124,8,9,28],
    [78,-214,12,15,34],[90,-239,11,16,41],
    [68,38,10,12,17],[84,43,9,12,34],[92,56,18,19,28],[130,25,16,16,26]
  ];
  islands.forEach(([x,z,w,d,h],i) => {
    const rng = generator(8291+i*7);
    const a = (rng()-.5)*.73;
    crag(x,z,w,d,h,a,12.47+i*7.6);
    const count = w>10 ? (mobile?4:9) : (mobile?2:4);
    for (let j=0;j<count;j++) {
      const theta = j*2.39996+i;
      const dx = w*cos(theta), dz = d*sin(theta);
      const f = .17+.32*rng(), size=w*f;
      const px = x+dx*.91, pz=z+dz*.88;
      if (abs(px)<47+size*1.8) continue;
      crag(px,pz,size,size*(.73+.54*rng()),h*(.19+.69*rng()),a,theta*17+3,'chip');
    }
  });

  const surface = new THREE.MeshStandardMaterial({
    ...rock,color:0xced6d7, vertexColors:true, roughness:.94, metalness:0, normalScale:new THREE.Vector2(.87,.87)
  });
  stone.mesh(group,'Basalt',surface,true).receiveShadow = !mobile;
  green.mesh(group,'Headland scrub',new THREE.MeshBasicMaterial({
    map:needles(),color:0x99909a,alphaTest:.38,vertexColors:true,side:THREE.DoubleSide
  }));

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
    float tide=.24*sin(position.x*.22+position.z*.26+clock)+.22*cos(position.z*.34-clock*1.35);
    mvPosition.xyz+=viewMatrix[1].xyz*(.71*tide);
  `,`
    vec2 p=place.xz;
    vec3 eddy=cloud(p*.064+vec2(.016,.032)*clock);
    vec3 lace=cloud(p*.157-vec2(.028,.031)*clock+eddy.r*.21);
    float r=st.y;
    float runup=r+.19*eddy.g+.24*eddy.r+.06*sin(st.x*.7-clock*1.61);
    float lip=1.-smoothstep(.34,.91,runup);
    float w=sin(21.*r+eddy.r*7.-clock*3.);
    float froth=smoothstep(.38,.74,lace.r*.76+lace.g*.24+lip*.21+w*.12);
    float a=(1.-smoothstep(.54,1.,r))*(.11+.18*lip+.56*froth);
    if(info.r>1.5) a=min(1.,a+.28*lip);
    vec3 col=mix(vec3(.086,.42,.45),vec3(1.13,1.29,1.32),froth);
    gl_FragColor=vec4(col,a);
  `);

  waterLayer(falls,'Cataracts',2,`
    float t=max(0.,uv.y);
    mvPosition.x+=t*.34*sin(uv.x*13.+color.y+clock*2.6-t*11.);
  `,`
    float t=max(st.y,0.);
    float lane=st.x*info.x;
    float travel=t-clock*(.286+.021*sin(info.y));
    vec3 swell=cloud(vec2(lane*.123+info.y,travel*1.07));
    float bend=(swell.r-.48)*(.036+.24*t)+(swell.g-.5)*t*.023;
    float x=lane+bend;
    vec3 thread=cloud(vec2(x*.092+info.y,travel*.43));
    vec3 spray=cloud(vec2(x*.37+info.y,travel*2.84+bend));
    vec3 jet=cloud(vec2(lane*.082+info.y, t*.044+info.y));
    float filament=thread.g*.51+thread.b*.17+spray.r*.32;
    float density=thread.r*.43+jet.r*.36+filament*.21;
    float fleck=(spray.g-.5)*.23;
    float edge=min(st.x,1.-st.x)*min(info.x,9.);
    float coverage=smoothstep(.0,.72,edge+(swell.r-.52)*2.2+t*(spray.r-.52)*2.8);
    float aeration=smoothstep(.04,.85,t);
    float foam=smoothstep(.25,.78,density+(filament-.5)*.41+fleck+.051*aeration);
    float alpha=coverage*info.b*smoothstep(.28,.65,density+.08+(spray.r-.5)*.23);
    vec3 water=mix(vec3(.014,.088,.096),vec3(.19,.41,.49),swell.r);
    vec3 backlit=mix(vec3(.54,.88,1.03),vec3(1.81,1.66,1.41),.65*thread.r+st.x*.23);
    vec3 col=mix(water,backlit,foam)+.47*pow(spray.g,5.)*aeration;
    gl_FragColor=vec4(col*.75,alpha*.86);
  `);

  const plumes = waterLayer(mist,'Spindrift',3,`
    float life=fract(color.b+clock*(.21+.14*color.b));
    float span=color.r*(.62+life*1.46);
    mvPosition.xyz+=mat3(viewMatrix)*vec3(life*life*6.,color.g*life,life*1.8);
    mvPosition.xy+=(uv-.5)*span;
    info.r=sin(life*3.141593);
  `,`
    vec2 p=st-.5;
    vec3 vapour=cloud(st*.48+info.b*13.+vec2(-.034,-.082)*clock);
    float d=length(p)+(vapour.r-.5)*.34;
    float alpha=(1.-smoothstep(.015,.49,d))*info.r*min(1.,vapour.r*1.3);
    vec3 col=mix(vec3(.53,.79,.87),vec3(1.62,1.45,1.22),st.y*.64+vapour.g*.24);
    gl_FragColor=vec4(col,alpha*(info.g>0. ? .59 : .20));
  `);
  plumes.geometry.computeBoundingSphere();
  plumes.geometry.boundingSphere.radius+=32;
  world.add(group);
  return { update(time) { timeUniform.value=time; } };
}
