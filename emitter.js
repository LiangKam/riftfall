import * as THREE from './three.module.js';

// 模型以毫米建模，写入顶点时转换成场景单位。局部 -Z 是能量出口方向。
const PI = Math.PI, V = THREE.Vector3;
const clamp = THREE.MathUtils.clamp;
function pose(x, y, z, rx = 0, ry = 0, rz = 0) {
  return new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z);
}
function at(parent, ...args) {
  return pose(...args).premultiply(parent);
}

function randomStream(seed) {
  return () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
}

// 共用一张无缝微表面图。R 为细砂高度，G 为粗糙度，B 为反射遮罩。
function microFinish() {
  const n = 512, pixels = new Uint8Array(n * n * 4), rand = randomStream(97);
  for (let i = 0; i < pixels.length; i += 4) {
    const grain = rand() + rand() - 1;
    pixels[i] = 128 + grain * 78;
    pixels[i+1] = 198 + grain * 44;
    pixels[i+2] = 243 - rand() * 16;
    pixels[i+3] = 255;
  }
  for (let i = 0; i < 330; i++) {
    const x = rand()*n, y = rand()*n, angle = rand()*PI, length = 3 + rand()**3*86;
    for (let j = 0; j < length; j++) {
      const u = Math.floor(x + j*Math.cos(angle)) & (n-1);
      const v = Math.floor(y + j*Math.sin(angle)) & (n-1);
      const k = 4*(v*n+u);
      pixels[k] -= rand()*38;
      pixels[k+1] = 110 + rand()*78;
    }
  }
  const map = new THREE.DataTexture(pixels, n, n);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.anisotropy = 4;
  map.generateMipmaps = map.needsUpdate = true;
  // 油渍和细砂用不同空间频率，反射会随磨损变化。
  const albedo = new Uint8Array(pixels.length);
  const shade = new Float32Array(n*n);
  for (const size of [64,16,4]) {
    const dim=n/size, mask=dim-1;
    const field=Float32Array.from({length:dim*dim},rand);
    for (let y=0; y<n; y++) {
      const a=(y/size|0)*dim, b=(a+dim)%(dim*dim), fy=y%size/size;
      for (let x=0; x<n; x++) {
        const l=x/size|0, r=(l+1)&mask, fx=x%size/size;
        shade[n*y+x]+=(field[a+l]*(1-fx)+field[a+r]*fx)*(1-fy)+(field[b+l]*(1-fx)+field[b+r]*fx)*fy;
      }
    }
  }
  for (let i=0; i<shade.length; i++) {
    const k=i*4, dirt=Math.max(0,shade[i]-1.32);
    const value=clamp(229-dirt*59+(pixels[k]-128)*.45+(pixels[k+1]<154 ? 34 : 0),94,255);
    albedo[k]=value;
    albedo[k+1]=value;
    albedo[k+2]=value-dirt*6;
    albedo[k+3]=255;
    pixels[k+1]=clamp(pixels[k+1]-13+dirt*48,30,255);
  }
  const tint=map.clone();
  tint.source=new THREE.Source({data:albedo,width:n,height:n});
  tint.needsUpdate=true;
  return {grain:map, tint};
}

function surface(width, height, mipmaps = true) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = mipmaps;
  texture.anisotropy = mipmaps ? 4 : 1;
  if (!mipmaps) texture.minFilter = THREE.LinearFilter;
  return { texture, ctx: canvas.getContext('2d') };
}

function mark(ctx, x, y, size) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 44, size / 44);
  ctx.fill(new Path2D('M0 31 19 0h8L8 31Zm13 0L29 5l4 7-12 19Zm12 0 10-16 9 16Z'));
  ctx.restore();
}

// 固定涂装只绘制一次，所有贴花共用一个图集。
function markings() {
  const {ctx: c, texture} = surface(1024, 512);
  const ink = '#12191f', ivory = '#f1ecd6', orange = '#ff6515';
  const text = (s, x, y, px, font = 'Arial') => {
    c.font = '900 ' + px + 'px ' + font;
    c.fillText(s, x, y);
  };
  c.fillStyle = ink;
  mark(c, 12, 29, 176);
  text('RF-07', 206, 148, 151, 'Impact, Arial');
  c.fillRect(14, 174, 594, 6);
  text('CONTAINMENT     /     PULSE ARRAY', 14, 224, 31, 'Consolas, monospace');
  c.fillStyle = orange;
  c.fillRect(656, 16, 348, 48);
  c.fillStyle = ink;
  c.fill(new Path2D('M662 56 685 21 708 56ZM683 32h4v12h-4zm0 15h4v5h-4z'),'evenodd');
  text('HIGH FLUX', 728, 53, 38);
  c.fillStyle = ivory;
  text('ISOLATE BEFORE LIFT', 660, 110, 27, 'Consolas, monospace');
  text('RF   07    /    0319', 660, 151, 26, 'Consolas, monospace');
  const rand = randomStream(3);
  for (let x = 662; x < 996;) {
    const w = 2 + Math.floor(rand()*7);
    c.fillRect(x, 169, w, 55);
    x += w + 2 + Math.floor(rand()*4);
  }
  mark(c, 8, 286, 122);
  text('RIFT', 160, 370, 112, 'Impact, Arial');
  text('ENERGY SYSTEMS', 14, 424, 37, 'Consolas, monospace');
  c.fillStyle = orange;
  c.fillRect(12, 452, 368, 12);
  for (let j = 0; j < 7; ++j) {
    c.save();
    c.translate(471 + 77*j, 278);
    c.transform(1, 0, -.35, 1, 0, 0);
    c.fillRect(0, 0, 43, 119);
    c.restore();
  }
  c.fillStyle = ink;
  text('07  //  PHASE LINK', 449, 478, 49, 'Consolas, monospace');
  return new THREE.MeshStandardMaterial({
    map: texture, transparent: true, depthWrite: false, roughness: .56, metalness: .12,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1
  });
}

// 独立仪表，不依赖游戏 HUD。数字及进度档位未变化时不上传纹理。
function readout() {
  const {ctx: c, texture} = surface(512, 224, false);
  const material = new THREE.MeshBasicMaterial({map: texture, toneMapped: false});
  let last = -1;
  function display(ammo, charge) {
    const level = charge > 0 ? Math.floor(30 * (1 - charge / 1.25)) : ammo;
    const key = ammo + (charge > 0 ? 100 * (level + 1) : 0);
    if (key === last) return;
    last = key;
    const tint = charge > 0 || ammo < 6 ? '#ff9143' : '#63f4fa';
    const glass = c.createLinearGradient(40, 0, 120, 224);
    glass.addColorStop(0, '#263942');
    glass.addColorStop(.46, '#0b191e');
    glass.addColorStop(1, '#040c10');
    c.fillStyle = glass;
    c.fillRect(0, 0, 512, 224);
    c.save();
    c.translate(28, 19);
    c.transform(1, 0, -.075, 1, 0, 0);
    c.fillStyle = tint;
    c.shadowColor = tint;
    c.shadowBlur = 16;
    c.fill(new Path2D('M37 16H72L45 62H66L15 132 29 80H8Z'));
    c.fillStyle = charge > 0 || ammo < 6 ? '#ffb86e' : '#ecffff';
    c.font = '900 180px "Arial Black", Arial, sans-serif';
    c.fillText(String(ammo).padStart(2, '0'), 99, 139, 244);
    c.restore();
    c.fillStyle = tint;
    c.font = 'bold 30px Consolas, monospace';
    c.fillText(charge > 0 ? 'SYNC' : 'FLUX', 384, 60);
    c.fillStyle = '#a9cace';
    c.font = 'bold 47px Consolas, monospace';
    c.fillText('/30', 381, 127);
    for (let i = 0; i < 30; i++) {
      c.fillStyle = i < level ? tint : '#25373c';
      c.fillRect(27 + i*15.4, 181, (i+1)%5 ? 12 : 9, 18);
    }
    c.fillStyle = '#04151b20';
    for (let y = 1; y < 224; y += 4) c.fillRect(0, y, 512, 1);
    const reflection=c.createLinearGradient(0,0,32,85);
    reflection.addColorStop(0,'#ddffff36');
    reflection.addColorStop(.9,'#a5dcff04');
    reflection.addColorStop(1,'#d8ffff15');
    c.fillStyle = reflection;
    c.fill(new Path2D('M0 0H512V6L0 101Z'));
    const edge=c.createLinearGradient(0,0,0,224);
    edge.addColorStop(0,'#000b');
    edge.addColorStop(.1,'#0000');
    edge.addColorStop(.84,'#0000');
    edge.addColorStop(1,'#0009');
    c.fillStyle=edge;
    c.fillRect(0,0,512,224);
    texture.needsUpdate = true;
  }
  return { material, display };
}

// 按材质和运动层直接拼接最终缓冲区，零件不各自创建 Mesh。
function batch(parent, name, material) {
  const pos = [], nor = [], col = [], uv = [], index = [];
  function face(frame, points, color, coords, normals) {
    const base = pos.length / 3;
    const p = points.map(a => new V(...a).applyMatrix4(frame));
    const n = new V().subVectors(p[1],p[0]).cross(new V().subVectors(p[2],p[0])).normalize();
    const flip = frame.determinant() < 0;
    if (flip) n.negate();
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = normals ? normals[i].clone().transformDirection(frame) : n;
      pos.push(a.x*.001, a.y*.001, a.z*.001);
      nor.push(b.x, b.y, b.z);
      col.push(color.r, color.g, color.b);
      if (coords) uv.push(...coords[i]);
      else if (ax >= ay && ax >= az) uv.push(a.z/145, a.y/145);
      else if (ay >= az) uv.push(a.x/145, a.z/145);
      else uv.push(a.x/145, a.y/145);
      if (i >= 2) index.push(base, base+i-(flip ? 0 : 1), base+i-(flip ? 1 : 0));
    }
  }
  function build() {
    const geo = new THREE.BufferGeometry();
    for (const [key, data, size] of [['position',pos,3], ['normal',nor,3], ['color',col,3], ['uv',uv,2]]) {
      if (key !== 'color' || material.vertexColors) geo.setAttribute(key, new THREE.Float32BufferAttribute(data, size));
    }
    geo.setIndex(index);
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = name;
    parent.add(mesh);
    pos.length = nor.length = col.length = uv.length = index.length = 0;
  }
  return {face, build};
}

export function createEmitter() {
  const device = new THREE.Group(), body = new THREE.Group(), field = new THREE.Group();
  const tip = new THREE.Object3D();
  device.name = 'RF-07 / pulse emitter';
  body.name = 'Shell';
  field.name = 'Flux rotor';
  tip.name = 'Emitter tip';
  device.add(body);
  body.add(tip, field);
  tip.position.set(0, 0, -.471);

  const {grain, tint} = microFinish();
  const finish = (metalness, roughness, bumpScale) => new THREE.MeshStandardMaterial({
    vertexColors: true, metalness, roughness, map: tint, metalnessMap: grain, roughnessMap: grain,
    bumpMap: grain, bumpScale, envMapIntensity: 1.05
  });
  const paint = finish(.32, .56, .00013);
  const carbon = finish(.51, .68, .00014);
  const alloy = finish(.87, .46, .00008);
  const light = new THREE.MeshBasicMaterial({vertexColors: true, toneMapped: false});
  const panel = readout();
  const sets = [];
  function make(parent, name, material) {
    const b = batch(parent, name, material);
    sets.push(b);
    return b;
  }
  const covers = make(body, 'Ceramic enamel', paint);
  const dark = make(body, 'Graphite composite', carbon);
  const bright = make(body, 'Brushed alloy', alloy);
  const neon = make(body, 'Light guides', light);
  const rotor = make(field, 'Induction bands', alloy);
  const diodes = make(field, 'Induction windows', light);
  const labels = make(body, 'Screen printing', markings());
  const lcd = make(body, 'Telemetry', panel.material);

  function finishColor(set, hex) {
    const color = new THREE.Color(hex);
    return (m, p, gain = 1, normals) => set.face(m, p, gain === 1 ? color : color.clone().multiplyScalar(gain), null, normals);
  }
  const shell = finishColor(covers, 0xd8d6c9), orange = finishColor(covers, 0xee520a);
  const graphite = finishColor(dark, 0x353e45), black = finishColor(dark, 0x171e24);
  const gap = finishColor(dark, 0x080d10), rubber = finishColor(dark, 0x25292c);
  const steel = finishColor(bright, 0x94a0a6), nickel = finishColor(bright, 0xd1d2c8);
  const gunmetal = finishColor(bright, 0x535f69), copper = finishColor(bright, 0xdc7135);
  const cyan = finishColor(neon, 0x72ffff), aqua = finishColor(neon, 0x08bace);
  const amber = finishColor(neon, 0xff9439), coreLight = finishColor(diodes, 0x46faff);
  const winding = finishColor(rotor, 0xb4835b), fin = finishColor(rotor, 0x64737b);
  const rand = randomStream(704);
  const origin = new THREE.Matrix4();
  const mirror = new THREE.Matrix4().makeScale(-1,1,1);
  const white = new THREE.Color(0xffffff);

  function print(m, w, h, rect) {
    const [x,y,a,b] = rect || [0,0,1024,512];
    const v = 1-y/512, t = 1-(y+b)/512;
    let u = x/1024, r = (x+a)/1024;
    if (m.determinant()<0) [u,r]=[r,u]; // 右舷镜像只翻模型，不反写铭文
    (rect ? labels : lcd).face(m, [[-w/2,-h/2,0],[w/2,-h/2,0],[w/2,h/2,0],[-w/2,h/2,0]],
      white, [[u,t],[r,t],[r,v],[u,v]]);
  }

  // 在局部 XY 轮廓上压出多段倒角。最外层有少量不连续的露底擦痕。
  function plate(m, path, depth, mat, bevel = 1, wear = false) {
    const pts = path.map(([x,y]) => new THREE.Vector2(x,y));
    if (THREE.ShapeUtils.isClockWise(pts)) pts.reverse();
    const count = pts.length;
    const dirs = pts.map((a,i) => pts[(i+1)%count].clone().sub(a).normalize().rotateAround({x:0,y:0}, PI/2));
    const inset = dirs.map((d,i) => {
      const prev = dirs[(i+count-1)%count];
      return d.clone().add(prev).multiplyScalar(1 / Math.max(.12, 1 + d.dot(prev)));
    });
    const b = Math.min(depth*.48, bevel);
    const ring = (s,z) => pts.map((p,i) => [p.x+inset[i].x*s,p.y+inset[i].y*s,z]);
    const back = ring(b,-depth), front = ring(b,0);
    // 内嵌的小格栅只露出正面和一阶倒角，背面由承载板封住。
    const insetPart = !wear && b <= 1.5;
    const rings = insetPart ? [ring(0,-depth),ring(0,-b),front]
      : [back, ring(0,-depth+b), ring(0,-b), ring(.32*b,-.30*b), front];
    const gain = insetPart ? [.65,1.05] : [.35,.67,.96,1.17];
    for (let i=0; i<count; i++) {
      const j=(i+1)%count;
      for (let k=0; k<rings.length-1; k++) {
        const r=rings[k], q=rings[k+1];
        mat(m,[r[i],r[j],q[j],q[i]], gain[k]);
      }
      if (!wear || b < .9) continue;
      const a = new V(...front[i]), edge = new V(...front[j]).sub(a);
      const len = edge.length(), u = edge.normalize(), d = dirs[i];
      for (let l=rand()*9; l<len-2; l+=3+rand()*20) {
        const start = a.clone().addScaledVector(u,l);
        start.z = .049;
        const span = Math.min(len-l, .4 + rand()**2*7);
        const end = start.clone().addScaledVector(u,span);
        const tone = mat === shell || mat === orange ? gunmetal : steel;
        const inward = new V(d.x,d.y,0);
        const size = .08 + rand()**2*.75;
        const a1=start.clone().lerp(end,rand()*.4).addScaledVector(inward,size);
        const b1=start.clone().lerp(end,.58+rand()*.4).addScaledVector(inward,size*rand());
        tone(m,[start.toArray(),end.toArray(),b1.toArray(),a1.toArray()], .53+rand()*.56);
        if (span>2) {
          const rim = start.clone().lerp(end,rand()).addScaledVector(inward,-b*rand()*.4);
          rim.z=-.06;
          tone(m,[end.toArray(),start.toArray(),rim.toArray()],.75);
          const speck=a1.clone().addScaledVector(inward,rand()*1.5);
          tone(m,[speck.toArray(),speck.clone().addScaledVector(u,rand()).toArray(),
            speck.clone().addScaledVector(inward,.3).toArray()]);
        }
      }
    }
    for (const [a,b,c] of THREE.ShapeUtils.triangulateShape(pts,[])) {
      mat(m,[front[a],front[b],front[c]]);
      if (!insetPart) mat(m,[back[c],back[b],back[a]],.63);
    }
  }

  function pad(m,w,h,cut,depth,mat,b=1,wear=false) {
    const x=w/2, y=h/2, c=Math.min(cut,x*.91,y*.91);
    plate(m,[[-x+c,-y],[x-c,-y],[x,-y+c],[x,y-c],[x-c,y],[-x+c,y],[-x,y-c],[-x,-y+c]],depth,mat,b,wear);
  }

  // 旋转体的断面由 [半径, Z] 定义，轴向折角保留硬边，圆周方向平滑。
  function turn(m, profile, mat, steps=36, smooth=true) {
    const angles=Array.from({length:steps},(_,i)=>[Math.cos(i*2*PI/steps),Math.sin(i*2*PI/steps)]);
    const rings=profile.map(([r,z])=>angles.map(([x,y])=>[x*r,y*r,z]));
    for (let k=1;k<profile.length;k++) {
      const [r0,z0]=profile[k-1], [r1,z1]=profile[k], a=rings[k-1], b=rings[k];
      const normal=angles.map(([x,y])=>new V(x*(z1-z0),y*(z1-z0),r0-r1).normalize());
      for (let i=0;i<steps;i++) {
        const j=(i+1)%steps;
        const p=[a[i],a[j],b[j],b[i]], ns=[normal[i],normal[j],normal[j],normal[i]];
        if (r0 === 0) {p.shift(); ns.shift();}
        if (r1 === 0) {p.pop(); ns.pop();}
        mat(m,p,1,smooth ? ns : null);
      }
    }
  }

  function collar(m,z,r,w,mat,b=1,n=28) {
    const f=z-w/2, h=z+w/2, a=Math.min(b,w*.45);
    turn(m,[[r-4,f],[r-a,f],[r,f+a],[r,h-a],[r-a,h],[r-4,h]],mat,n);
  }
  function stud(m,r=4) {
    turn(m,[[r*1.45,-1],[r*1.42,.09],[r,.26]],gap,10);
    turn(m,[[r,.18],[r,.65],[r*.83,1.1],[0,1.1]],steel,10);
    turn(m,[[r*.52,1.22],[0,1.22]],gap,6,false);
  }

  // 弧形护套沿样条铺设，直接复用合批缓冲，不生成独立对象。
  function conduit(frame, points, radius, mat) {
    const spline = new THREE.CatmullRomCurve3(points.map(p=>new V(...p)));
    const segments=12, sides=8;
    const curve = new THREE.TubeGeometry(spline,segments,radius,sides,false);
    const {position, normal} = curve.attributes;
    const vertex = i => [position.getX(i),position.getY(i),position.getZ(i)];
    for (let i=0;i<segments;i++) for(let j=0;j<sides;j++) {
      const a=i*(sides+1)+j, ids=[a,a+sides+1,a+sides+2,a+1];
      mat(frame,ids.map(vertex),1,ids.map(k=>new V().fromBufferAttribute(normal,k)));
    }
    curve.dispose();
  }

  // 纵向骨架从前到后逐渐加宽，末端向下收，给仪表留出独立的斜面。
  pad(pose(0,-25,163),156,152,29,275,black,6);
  pad(pose(0,-19,156),171,134,29,243,graphite,5,true);
  pad(pose(0,-65,251),154,95,23,132,black,6);
  const instrument = pose(0,35,210,-.49);
  pad(at(instrument,0,0,-8),172,100,25,78,black,7,true);
  const aft = pose(0,-10,235,-1.19);
  pad(at(aft,0,-87,-8),148,246,22,95,black,7);
  pad(at(aft,0,-94,0),137,231,20,33,graphite,5,true);
  pad(at(aft,0,-100,2),115,197,16,13,gap,3);

  // 中部磁通鼓。分段铜圈、遮光筋与透光窗都随转子转动。
  turn(origin,[[0,-349],[47,-349],[52,-334],[52,-92],[58,-75],[0,-75]],black);
  for (let i=0;i<6;i++) {
    const z=-285+30*i;
    collar(origin,z,56,19,fin,2);
    collar(origin,z-3,57,3,winding,.75);
    collar(origin,z+11,53,4,coreLight,.45);
  }
  for (let i=0;i<8;i++) {
    const m=pose(0,0,0,0,0,i*PI/4);
    pad(at(m,0,57,-209,-PI/2),10,179,3,6,fin,1.5);
    pad(at(m,0,57.2,-251,-PI/2),3,63,1,2,coreLight,.45);
  }
  collar(origin,-116,65,21,gunmetal,3);
  collar(origin,-114,66,7,steel,1);
  collar(origin,-101,64,6,copper,1);
  collar(origin,-304,65,14,steel,2);
  collar(origin,-304,66,5,black,.7);

  // 末端是同心发光环和分开的陶瓷导流片。
  turn(origin,[[0,-443],[30,-443],[35,-460],[44,-465],[56,-465],[66,-447],
    [66,-406],[56,-394],[56,-304],[0,-304]],graphite,48);
  turn(origin,[[37,-461],[43,-469],[49,-469],[50,-464]],cyan,48);
  collar(origin,-448,68,22,gunmetal,3);
  collar(origin,-430,67,9,orange,1.5);
  collar(origin,-417,69,12,black,2);
  collar(origin,-401,64,5,aqua,.6);
  collar(origin,-364,62,58,steel,3);
  for (let z=-384;z<=-335;z+=8) collar(origin,z,63,4.5,black,.6);
  collar(origin,-319,64,12,copper,2);
  for (let i=0;i<10;i++) {
    const base=pose(0,0,0,0,0,i*PI/5);
    pad(at(base,0,71,-435,-PI/2),21,46,6,11,graphite,2);
    pad(at(base,0,71.5,-436,-PI/2),10,18,2,3,gap,.8);
  }

  // 主桥与两侧分缝，顶面保留可见的能量回路。
  const roof=pose(0,56,22,-PI/2);
  pad(roof,122,268,14,30,black,5,true);
  pad(at(roof,0,-9,5),96,231,16,18,gunmetal,3,true);
  pad(at(roof,0,-9,11),85,222,14,12,graphite,3);
  pad(at(roof,0,-3,12),48,185,15,6,gap,2);
  pad(at(roof,0,20,13),12,127,5,6,aqua,2);
  pad(at(roof,0,28,14),5,105,2,3,cyan,1);
  for (let i=0; i<5; i++) {
    pad(at(roof,0,-61-i*6,14),31,3,1,5,steel,.65);
  }
  pad(at(roof,0,-132,17),119,32,9,23,black,4,true);
  pad(at(roof,0,-131,18),78,12,4,4,gunmetal,1.5);
  for (let i=0;i<7;i++) pad(at(roof,0,-47+i*17,15),34,4,1,5,black,.7);
  for (const m of [origin, mirror]) {
    const side = at(m,0,0,0,0,-PI/2);
    // 左右舷局部 X 沿机身指向观察者，Z 沿壳体外法线。
    const sidePart=(x,y,z)=>at(side,z,y,x);
    plate(sidePart(74,0,0),[[-455,-5],[-435,-40],[-294,-44],[-246,-23],
      [-213,16],[-245,57],[-299,67],[-435,66]],36,black,4);
    plate(sidePart(78,0,0),[[-450,20],[-418,-20],[-324,-29],[-259,-7],
      [-242,28],[-274,64],[-419,71],[-450,59]],27,shell,5,true);
    plate(sidePart(80,0,0),[[-442,24],[-415,-9],[-384,-13],[-397,65],[-433,64],[-442,55]],12,orange,2.4,true);
    pad(sidePart(79,28,-328),101,22,6,8,gap,2);
    for (let i=0;i<5;i++) pad(at(side, -366+18*i,28,80,0,0,-.35),7,17,2,5,gunmetal,.9);
    stud(sidePart(78,48,-263),3.6);
    stud(sidePart(80,40,-428),3.5);
    const forward=at(m,-52,85,-335,-PI/2);
    pad(forward,39,191,13,38,graphite,4,true);
    pad(at(forward,0,-10,2),23,151,7,10,gap,2);
    pad(at(forward,0,6,3),7,107,3,6,cyan,1.1);
    pad(at(forward,0,72,6),35,20,5,11,orange,2,true);
    stud(at(forward,0,-73,1),4);
    const finEnd=at(m,-52,67,-237);
    pad(finEnd,27,31,5,12,black,2);
    pad(at(finEnd,0,2,1.5),16,14,3,3,steel,1);
    pad(at(finEnd,0,2,2.1),12,9,1,2,gap,.4);
    pad(at(finEnd,0,2,2.6),8,4,1,1,aqua,.35);
    // 下部橙色骨架和线圈之间留出贯通的观察窗。
    plate(sidePart(74,0,0),[[-398,-33],[-389,-63],[-234,-83],[-83,-84],
      [7,-42],[-60,-13],[-131,-29],[-293,-32]],36,graphite,6);
    plate(sidePart(78,0,0),[[-322,-40],[-289,-31],[-128,-37],[-65,-17],
       [-29,-46],[-57,-65],[-192,-78],[-263,-71]],17,orange,3,true);
    pad(sidePart(80,-52,-214),109,18,6,7,gap,2);
    print(sidePart(80.2,-52,-214),92,12,[418,265,606,147]);
    for (const z of [-284,-139]) stud(sidePart(78,-51,z),4);
    pad(at(m,-63,32,-192,-PI/2),17,202,6,16,steel,2);
    pad(at(m,-63,33,-192,-PI/2),9,190,4,9,black,1.5);
    pad(at(m,-64,34,-191,-PI/2),4,135,1,4,copper,.7);
    conduit(m,[[-60,5,-307],[-73,4,-256],[-75,1,-205],[-76,-3,-144],[-68,2,-103]],5,black);
    conduit(m,[[-59,-9,-307],[-72,-12,-256],[-74,-11,-205],[-75,-10,-144],[-69,-5,-103]],3.8,copper);
    for (const z of [-244,-158]) pad(sidePart(81,-6,z),11,30,4,15,gunmetal,1.8);

    plate(sidePart(92,0,0),[[-143,14],[-101,-77],[62,-101],[202,-83],[233,-36],
      [188,44],[116,58],[-86,54]],46,black,7);
    plate(sidePart(99,0,0),[[-123,12],[-93,-45],[-4,-64],[119,-58],[187,-28],
      [179,24],[142,49],[-72,51]],29,graphite,4,true);
    plate(sidePart(102,0,0),[[-135,22],[-95,-36],[-40,-39],[-22,-18],[56,-18],
      [84,-2],[152,-7],[184,18],[145,50],[-84,54]],20,shell,4.8,true);
    plate(sidePart(103,0,0),[[-135,20],[-96,-35],[-70,-35],[-85,53],[-104,50]],23,orange,3,true);
    print(sidePart(102.2,20,14),128,46,[0,0,632,240]);
    pad(sidePart(102.7,20,104),27,34,4,4,black,.85);
    for (let i=0;i<4;i++) pad(at(side,104,9+i*7,103.5,0,0,.18),21,3,1,2,steel,.4);
    print(sidePart(103.3,21,-95),15,8,[435,425,581,83]);
    stud(sidePart(102,32,-64),4);
    stud(sidePart(102,27,135),4);
    stud(sidePart(103,3,-107),3);
    pad(sidePart(100,-38,41),138,26,7,9,gap,2);
    for (let i=0;i<8;i++) pad(at(side,-14+15.5*i,-38,102,0,0,-.38),8,23,2,8,steel,1.3);
    const shoulder=at(m,-69,61,42,-PI/2);
    pad(shoulder,59,261,16,54,shell,6,true);
    pad(at(shoulder,0,100,1),58,41,10,17,orange,3,true);
    pad(at(shoulder,0,-10,1),30,143,10,7,graphite,1.6);
    pad(at(shoulder,0,-10,1.7),22,129,6,5,gap,1);
    for (let j=0;j<6;j++) pad(at(shoulder,0,41-j*19.5,3),18,10,2,6,gunmetal,1.1);
    stud(at(shoulder,0,101,1.1),4);
    stud(at(shoulder,0,-100,.2),4);
  }

  // 仪表玻璃和隔振圈使用独立深度，避免近景面片闪烁。
  pad(instrument,162,96,21,52,gunmetal,4,true);
  pad(at(instrument,0,0,2),153,90,19,11,graphite,3,true);
  pad(at(instrument,0,0,4),128,67,10,12,steel,2);
  pad(at(instrument,0,0,5),126,65,9,6,black,2);
  pad(at(instrument,0,0,5.6),117,56,5,4,gap,1);
  print(at(instrument,0,0,5.9),110,48);
  // 用内凹暗圈和上沿的遮光罩将玻璃与金属外框分开。
  pad(at(instrument,0,42,8),112,10,3,24,black,2.3,true);
  pad(at(instrument,0,42,9),99,5,1.6,3,gunmetal,.8);
  pad(at(instrument,0,-39,4),108,9,3,9,black,1.4);
  pad(at(instrument,0,-39,5),85,5,1,3,gunmetal,.7);
  for (let i=-4;i<=4;i++) {
    pad(at(instrument,i*8,-39,5.5,0,0,-.28),4.7,3.8,1,2,gap,.4);
  }
  for (let j=-1; j<=1; j+=2) {
    for (const x of [-68,68]) stud(at(instrument,x,j*24,2.3),3.25);
    pad(at(instrument,j*69,0,2.8),5,24,2,5,gap,.9);
    pad(at(instrument,j*69,0,3.2),2.5,17,.7,2,cyan,.35);
  }
  for (let i=0; i<3; ++i) pad(at(instrument,i*10-10,42,9.6),7,2,.6,3,amber,.4);

  pad(at(aft,0,-54,6),112,92,15,19,black,5,true);
  pad(at(aft,0,-62,8),94,69,9,9,graphite,3,true);
  print(at(aft,0,-60,8.2),48,25,[0,256,404,240]);
  pad(at(aft,0,-36,8.6),71,6,2,3,gap,.8);
  pad(at(aft,0,-36,9),58,2,1,2,steel,.4);
  for (let i=0; i<8; ++i) pad(at(aft,0,-110-i*10,6),84,6,2,11,rubber,1.5);
  for (const m of [origin,mirror]) {
    const side=at(m,0,0,0,0,-PI/2);
    plate(at(side,0,0,105),[[94,-75],[125,-97],[258,-115],[317,-82],[306,-66],
      [235,-36],[209,5],[179,29],[156,-21],[109,-43]],46,black,5);
    plate(at(side,0,0,110),[[125,-65],[161,-83],[218,-77],[253,-52],
      [246,-23],[208,36],[188,42],[171,-12],[140,-47]],13,orange,3,true);
    pad(at(side,199,-24,111),70,72,21,7,black,2.1,true);
    const pivot=at(side,199,-25,108);
    turn(pivot,[[23,0],[28,4],[28,9],[25,12],[0,12]],gunmetal,28);
    turn(pivot,[[24,12],[22,13],[0,13]],gap,28);
    turn(pivot,[[20,12],[20,15],[18,17],[0,17]],steel,12,false);
    turn(pivot,[[14,17.1],[0,17.1]],graphite,20);
    stud(at(pivot,0,0,17.3),7);
    for(let i=0;i<12;i++) {
      const radial=at(pivot,0,0,0,0,0,PI/6*i);
      pad(at(radial,0,22.3,13.25),i%3 ? 1.8 : 5,2.8,.5,1,i%3 ? steel : orange,.2);
    }
    stud(at(side,161,-60,110),4);
    stud(at(side,230,-58,110),3.75);
    pad(at(side,264,-68,106,0,0,-.24),55,23,4,6,graphite,1.5);
    print(at(side,264,-68,106.25,0,0,-.24),43,18,[646,9,374,220]);
    const wing=at(m,-83,36,208,-.49);
    pad(wing,33,104,11,75,black,5);
    plate(at(wing,0,0,3),[[-19,-48],[2,-48],[16,-22],[16,29],[7,47],[-10,47],[-20,30]],
      47,shell,3,true);
    pad(at(wing,0,0,4),18,65,5,12,graphite,1.6,true);
    pad(at(wing,0,0,5),10,38,3,6,gap,1);
    for(let j=0; j<3; j++) pad(at(wing,0,10-j*10,5.7),6,5,1,3,j===0 ? cyan : steel,.65);
    stud(at(wing,0,-25,4.3),2.45);
    stud(at(wing,0,25,4.3),2.45);
    const haunch = at(m,-75,-34,286,-1.19);
    pad(haunch,48,154,17,53,black,6);
    pad(at(haunch,0,-3,4),39,131,13,25,graphite,5,true);
    pad(at(haunch,0,10,6),32,70,7,9,gap,2);
    pad(at(haunch,0,58,8),40,21,6,24,gunmetal,2.7,true);
    pad(at(haunch,0,-42,7),38,29,7,13,shell,3,true);
    // 软管有高低和外扩的弧度，使近景转角不再是一整块平面。
    for (const x of [-7,7]) {
      conduit(haunch,[[x,54,3],[x,46,10],[x-3,27,17],[x-4,1,18],
        [x,-20,12],[x,-32,3]],5.1,x<0 ? orange : rubber);
      for (const y of [-23,45]) {
        const joint=at(haunch,x,y,11,y<0 ? -1.03 : -2.02);
        turn(joint,[[5.2,-6],[6.4,-5],[6.4,5],[5.2,6]],steel,12);
        turn(joint,[[6.6,-1.5],[6.6,1.5]],black,12);
      }
    }
    stud(at(haunch,0,-42,7.2),4.5);
    for (const y of [-55,-29]) stud(at(aft,m===mirror ? 46 : -46,y,6.2),3);
  }
  print(at(aft,0,-16,6.25),50,15,[421,265,603,146]);

  // 与主壳共用材质批次的左臂外骨骼。腕圈沿前臂轴排布，聚焦和充能时一同运动。
  const wrist = pose(-119,-148,-154,.68,-.69);
  turn(wrist,[[0,-88],[26,-84],[48,-53],[44,-8],[46,15],[45,23],[49,33],
    [47,42],[56,65],[61,170],[71,254],[75,380],[81,570],[0,570]],rubber,24);
  // 竖屏视野更高，腕甲延伸到画面下沿，避免露出断面。
  for(let z=288;z<=432;z+=24)collar(wrist,z,77+(z-288)/38,18,black,3,24);
  for(let i=0;i<6;i++)collar(wrist,-7+i*9,48+Math.sin(i*.55)*3,6.6,black,1.6,22);
  for(const [z,r,w,mat] of [[50,57,12,graphite],[61,59,10,black],[70,61,6,steel],
    [77,61,9,orange],[104,61,49,black],[131,65,14,graphite],[143,65,8,gunmetal],
    [155,66,15,black],[242,73,30,graphite],[264,74,11,black],[276,76,10,steel]]){
    collar(wrist,z,r,w,mat,2,24);
  }
  for(let i=0;i<8;i++){
    const seam=at(wrist,0,0,0,0,0,i*PI/4);
    const cuff=at(seam,0,65,101,-PI/2);
    pad(cuff,43,43,7,16,graphite,2,true);
    pad(at(cuff,0,0,1),30,30,5,4,black,1);
    if(i===0){
      for(let j=0;j<3;j++)pad(at(cuff,0,8-j*8,2),19,3,1,2,j===0?cyan:aqua,.8);
    }else stud(at(cuff,0,0,2),5);
    const shellFrame=at(seam,0,72,204,-1.51);
    pad(shellFrame,52,102,12,20,black,3);
    pad(at(shellFrame,0,0,3),46,93,11,12,i%2?graphite:gunmetal,3,true);
    pad(at(shellFrame,0,4,4),30,62,9,6,black,1.4);
    for(let j=0;j<5;j++)pad(at(shellFrame,0,j*9-14,5,0,0,.23),18,4,1.5,3,graphite,1);
    pad(at(shellFrame,0,37,4),26,5,2,3,orange,1);
    stud(at(shellFrame,0,-33,4),3);
  }
  // 收拢指节与拇指护甲贴合能源舱下缘，留出舱体的发光缝。
  pad(pose(-67,-100,-155,.16,-.13),94,70,24,140,rubber,11);
  const glove=pose(-103,-100,-216,0,-PI/2,-.06);
  pad(glove,129,69,22,63,black,8);
  for(let i=0;i<4;i++){
    const base=at(glove,-42+i*28,-8+i*1.7,4,0,0,-.34);
    pad(base,27,49,8,26,rubber,5);
    pad(at(base,0,2,3),21,35,7,9,graphite,3,true);
    pad(at(base,0,2,4),5,22,2,6,black,1);
  }
  const thumb=at(glove,5,38,3,0,0,-.61);
  pad(thumb,108,39,16,32,black,7);
  for(let j=0;j<3;j++){
    const joint=at(thumb,-34+j*34,0,4);
    pad(joint,31,33,9,15,graphite,4,true);
    pad(at(joint,0,0,1),18,22,6,4,rubber,2);
  }
  for (const set of sets) set.build();

  let spin = 0;
  function update({ammo=30, charge=0, kick=0, time=0, focus=0, delta=0} = {}) {
    const f=clamp(focus,0,1), k=clamp(kick,0,1), c=clamp(charge,0,1.25);
    const cycle = Math.sin(c*PI/1.25);
    // 只调整内层姿态，不覆盖外部相机挂点的位移、晃动和纵向反馈。
    body.rotation.y = .208*(1-f);
    body.rotation.z = -.092*(1-f);
    body.position.x = -.005*f;
    spin = (spin + clamp(delta,0,.1)*(.34 + 7*k + 13*cycle)) % (2*PI);
    field.rotation.z = spin;
    field.position.z = .006*k - .004*cycle;
    light.color.setScalar(.84 + .08*Math.sin(time*3) + .65*cycle + 1.5*k);
    panel.display(clamp(Math.round(ammo),0,30), c);
  }
  update();
  return {device, tip, update};
}
