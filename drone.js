import * as THREE from './three.module.js';

const TAU = Math.PI * 2;
const black = 0x0b1016, iron = 0x25323b, steel = 0x526570, edge = 0xa3b7bd;
const brass = 0xd18837, ember = 0xff3b09, fire = 0xffad47;
const models = new Map();

// 按主界面 SVG 的尺寸画截面，最后统一换算成米。每个批次只生成一个索引网格。
function batch() {
  const positions = [], colors = [], indices = [], uv = [];
  const color = new THREE.Color();
  function vertex(x, y, z, tint) {
    positions.push(x, y, z);
    color.setHex(tint);
    colors.push(color.r, color.g, color.b);
    uv.push((x + z * .53) / 170, (y - z * .76) / 170);
  }
  function face(points, tint) {
    const start = positions.length / 3;
    for (const p of points) vertex(...p, tint);
    for (let i = 2; i < points.length; i++) indices.push(start, start + i - 1, start + i);
  }
  // 按半径和轴向深度车削，截面自内向外走，拐角保留硬边。
  function band(r0, z0, r1, z1, tint, endTint = tint, start = 0, span = TAU, steps = 72) {
    const base = positions.length / 3;
    for (let i = 0; i < steps + (span === TAU ? 0 : 1); i++) {
      const a = start + span * i / steps, c = Math.cos(a), s = Math.sin(a);
      vertex(r0 * c, r0 * s, z0, tint);
      vertex(r1 * c, r1 * s, z1, endTint);
      if (i === steps) break;
      const j = base + 2 * i, k = i + 1 === steps && span === TAU ? base : j + 2;
      if (r1) indices.push(j, j + 1, k + 1);
      if (r0) indices.push(j, k + 1, k);
    }
  }
  function profile(r, z, sections) {
    for (const [nextR, nextZ, tint, endTint] of sections) {
      band(r, z, nextR, nextZ, tint, endTint);
      r = nextR;
      z = nextZ;
    }
  }
  function finish(lit = true) {
    const g = new THREE.BufferGeometry();
    g.setIndex(indices);
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    if (lit) {
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.computeVertexNormals();
    }
    return g;
  }
  return { face, band, profile, finish };
}

function rect(x, y, w, h) {
  return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
}

function hex(x, y, r) {
  return Array.from({ length: 6 }, (_, i) =>
    [x + r * Math.cos(i * TAU / 6), y + r * Math.sin(i * TAU / 6)]);
}

// 局部 +Y 指向装甲外缘。每块面板都用独立的斜切面接住环境高光。
function station(target, angle, scale = 1) {
  const c = Math.cos(angle), s = Math.sin(angle);
  function point(x, y, z) {
    x *= scale;
    y *= scale;
    return [x * c - y * s, x * s + y * c, z];
  }
  function mark(outline, z, tint) {
    target.face(outline.map(([x, y]) => point(x, y, z)), tint);
  }
  function plate(outline, back, front, bevel, tint, rim = edge, wall = iron, closed = false) {
    const n = outline.length;
    let cx = 0, cy = 0;
    for (const [x, y] of outline) { cx += x / n; cy += y / n; }
    const base = outline.map(([x, y]) => point(x, y, back));
    const shoulder = outline.map(([x, y]) => point(x, y, front - bevel));
    const top = outline.map(([x, y]) => {
      const inset = bevel / Math.hypot(x - cx, y - cy);
      return point(x + (cx - x) * inset, y + (cy - y) * inset, front);
    });
    target.face(top, tint);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (front - bevel > back) target.face([base[i], base[j], shoulder[j], shoulder[i]], wall);
      target.face([shoulder[i], shoulder[j], top[j], top[i]], rim);
    }
    // 只有悬出的外壳封底，贴装的小零件省略不可见的背面。
    if (closed) target.face(base.reverse(), wall);
  }
  return { mark, plate };
}

function arcs(target, radius, width, z, count, fraction, tint, steps = 1, phase = 0) {
  const step = TAU / count;
  for (let i = 0; i < count; i++) {
    target.band(radius, z, radius + width, z, tint, tint, phase + i * step, step * fraction, steps);
  }
}

// 两层六瓣钛壳，中间留出能从侧面看见的发光导轨。
const housing = [[0,154],[59,167],[86,184],[86,222],[65,251],[0,262],
                 [-65,251],[-86,222],[-86,184],[-59,167]];
const hatch = [[-39,211],[39,211],[47,219],[47,244],[0,251],[-47,244],[-47,219]];

function buildPanel(shell, lamps, i, elite) {
  const a = i * TAU / 6;
  const crown = elite && i % 2 === 0;
  const tint = elite ? (crown ? 0x33414b : 0x222d36) : (i % 2 ? 0x384c58 : 0x506674);
  const { mark, plate } = station(shell, a);
  const light = station(lamps, a).mark;
  const rear = station(shell, a, .90);
  rear.plate(housing, -112, -50, 10, steel, edge, iron, true);
  plate(housing, 17, 30, 3, black, steel, black, true);
  plate(housing, 30, 78, 14, tint, elite ? brass : 0x7e939f, iron, true);
  plate(hatch, 77, 81, 2.8, black, steel);
  plate(hatch.map(([x,y]) => [x * .94, 230 + (y - 230) * .88]), 80, 83, 2, tint, edge);
  for (const side of [-1, 1]) {
    const line = [[44,196],[46,194],[62,204],[70,226],[67,226],[59,206]];
    // 折线分成两段，避免凹多边形扇形剖分越界。
    for (const ids of [[0,1,2,5],[5,2,3,4]]) {
      const path = ids.map(k => [side * line[k][0], line[k][1]]);
      mark(side > 0 ? path : path.reverse(), 78.6, black);
    }
    for (const y of [191, 232]) {
      const x = side * 54;
      mark(hex(x, y, 6.6), 78.5, black);
      plate(hex(x, y, 4.7), 78.6, 80.2, 1.6, steel, edge);
      mark(hex(x, y, 1.95), 80.5, black);
    }
  }
  mark([[0,169],[28,175],[37,187],[-37,187],[-28,175]], 78.6, black);
  mark([[-27,197],[27,197],[21,200],[-21,200]], 78.6, iron);
  mark(rect(-16,197,32,.85), 78.9, edge);
  light([[-27,179],[0,173],[0,178],[-27,184]], 79, ember);
  light([[0,173],[27,179],[27,184],[0,178]], 79, ember);

  if (i === 0) {
    // “07”使用几何模板，近景不依赖字体或贴图加载。
    for (const [x,y,w,h] of [[-18,221,15,20],[1,237,16,4],[-33,236,9,2],[24,236,9,2],
      [-33,231,9,2],[24,231,9,2],[-33,226,9,2],[24,226,9,2]]) mark(rect(x,y,w,h), 83.6, 0xe4e4d6);
    mark(rect(-13.5,225,6,12), 84, tint);
    mark([[2,221],[8,221],[17,237],[11,237]], 83.6, 0xe4e4d6);
  } else if (i % 2) {
    mark([[-31,222],[31,222],[36,240],[-36,240]], 83.5, black);
    for (let y = 225; y <= 236; y += 5) plate(rect(-30,y,60,2.8), 83.6, 85.2, 1.2, iron, steel);
  } else {
    for (let x = -34; x < 24; x += 15)
      mark([[x+8,222],[x+17,222],[x+9,240],[x,240]], 83.6, 0xf4a230);
  }

  const rib = station(shell, a + TAU / 12);
  rib.plate([[-16,126],[16,126],[43,167],[49,202],[-49,202],[-43,167]], 20, 51, 6, steel, iron);
  rib.mark([[-23,164],[23,164],[32,194],[-32,194]], 51.6, black);
  for (let k = 0; k < 5; k++) rib.plate(rect(-21-k,167+k*5,42+k*2,2.7), 52, 55, 2, steel, edge);
  rib.plate(hex(0,150,6), 51, 54, 1.8, iron, edge);

  // 首领的三组分叉冠甲跨过外壳边缘，远景也有独立的剪影。
  if (crown) {
    plate([[-58,212],[58,212],[48,276],[0,326],[-48,276]], -31, 66, 12, iron, brass, iron, true);
    for (const side of [-1,1]) {
      const wing = [[51,192],[97,213],[81,281],[22,316],[32,263]];
      const edgeLight = [[62,234],[81,240],[73,275],[42,294],[59,268]];
      const mirror = path => side === 1 ? path : path.map(([x,y]) => [-x,y]).reverse();
      plate(mirror(wing), 13, 93, 10, 0xb37531, 0xffd483, iron, true);
      mark(mirror(edgeLight), 93.6, black);
      light(mirror([[67,244],[76,246],[69,273],[50,285],[63,268]]), 94, fire);
    }
    light([[0,289],[12,272],[0,311],[-12,272]], 67, ember);
  }
}

function chassis(shell, lamps, elite) {
  const rim = elite ? brass : edge;
  shell.profile(0, 30, [
    [178,30,black],[198,11,iron],[204,18,steel],[209,19,edge],[216,19,black],
    [222,12,steel],[222,3,iron],[234,-5,rim],[234,-14,iron],[228,-20,black],
    [228,-33,black],[235,-39,steel],[235,-45,rim],[212,-60,iron],[210,-99,black],
    [184,-120,steel],[147,-120,iron],[138,-127,edge],[129,-127,black],
    [122,-142,steel],[93,-142,iron],[87,-118,black],[0,-118,iron]
  ]);
  arcs(shell, 177, 18, 31, 120, .47, steel);
  arcs(shell, 121, -25, -143, 64, .56, steel);
  arcs(lamps, 82, -4, -120, 12, .72, 0xa32508, 5);
  lamps.profile(215, 21, [[219,27,ember],[226,27,fire],[230,22,ember],[230,0,0xa12004]]);
  lamps.profile(229,-16, [[238,-21,ember],[238,-28,fire],[229,-36,ember]]);
  for (let i = 0; i < 6; i++) buildPanel(shell, lamps, i, elite);

  shell.profile(75, 71, [
    [103,71,black],[109,76,iron],[112,76,rim],[116,82,black],[122,82,rim],
    [126,80,steel],[141,80,black],[146,76,edge],[146,55,steel],[154,42,iron],[154,28,black]
  ]);
  arcs(shell, 127, 12, 81, 108, .43, elite ? 0xb0773c : steel);
  arcs(lamps, 108, 5, 79, 6, .64, fire, 10, .20);
}

function optics(rotor, lamps, elite) {
  rotor.profile(75, 87, [
    [79,96,black],[82,99,elite ? brass : edge],[87,99,steel],[90,95,black],
    [101,95,iron],[105,91,edge],[105,70,black]
  ]);
  for (let i = 0; i < 24; i++) {
    const fin = station(rotor, i * TAU / 24);
    fin.plate([[-11,89],[1,89],[10,102],[-6,102]], 94, 98, 2,
      i % 6 ? steel : brass, i % 6 ? iron : edge);
  }
  // 凸透镜的径向温度梯度和反射弧。发光面独立于金属反射，保留给场景做泛光。
  lamps.profile(0,125, [
    [16,124,0xffffff,0xfffee0],[27,121,0xfffee0,0xffcd56],[40,116,0xffcd56,0xff4806],
    [52,110,0xff4806,0xb10e00],[65,100,0xb10e00,0x340300],[73,92,0x340300,ember],
    [76,88,fire,ember]
  ]);
  arcs(lamps, 56, 5, 109, 72, .43, ember);
  arcs(lamps, 68, 3, 100, 48, .36, 0xff7332);
  lamps.band(39,118,40,118,0xffc069);
  lamps.band(49,114,58,109,0xff5422,0xffae61,1.25,1.38,20);
  lamps.band(59,108,61,106,0xffb79c,0xff7043,1.84,.32,8);
}

// 静态细拉丝和磨痕共用一张线性灰度贴图，固定种子不消耗游戏的随机数。
let grain;
function brushedMetal() {
  if (grain) return grain;
  const w = 256, data = new Uint8Array(w * w * 4);
  let seed = 7;
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  for (let y = 0; y < w; y++) {
    const row = 198 + 30 * random();
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      const v = row + (random() - .5) * 51;
      data[p] = data[p+1] = data[p+2] = v;
      data[p+3] = 255;
    }
  }
  for (let i = 0; i < 210; i++) {
    const x = random() * w, y = random() * w, slope = random() * 1.3 - .65;
    const length = 3 + random() ** 3 * 54;
    for (let j = 0; j < length; j++) {
      const p = (((y + slope*j) & 255) * w + ((x + j) & 255)) * 4;
      data[p] = data[p+1] = data[p+2] = i % 3 ? 255 : 105;
    }
  }
  grain = new THREE.DataTexture(data, w, w);
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  grain.generateMipmaps = true;
  grain.minFilter = THREE.LinearMipmapLinearFilter;
  grain.magFilter = THREE.LinearFilter;
  grain.needsUpdate = true;
  return grain;
}

function buildModel(elite) {
  const shell = batch(), rotor = batch(), lamps = batch();
  chassis(shell, lamps, elite);
  optics(rotor, lamps, elite);
  const hull = shell.finish(), iris = rotor.finish(), lights = lamps.finish(false);
  // 以机身原点求包围半径。根节点留给场景控制位置、朝向和首领缩放。
  const pos = hull.attributes.position;
  let radius = 0;
  for (let i = 0; i < pos.count; i++) {
    radius = Math.max(radius, Math.hypot(pos.getX(i), pos.getY(i), pos.getZ(i)));
  }
  const scale = .87 / radius;
  for (const g of [hull, iris, lights]) g.scale(scale, scale, scale);

  // 贴合前壳的弧面承载光晕和警示圈，保留深度测试，掩体能正确遮住特效。
  const halo = new THREE.RingGeometry(0, 1, 64, 6);
  const p = halo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const r = Math.hypot(p.getX(i), p.getY(i));
    p.setXYZ(i, p.getX(i) * .83, p.getY(i) * .83, .43 - .19 * r ** 4);
  }
  return { hull, iris, lights, halo };
}

function warningMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { charge: { value: 0 }, heat: { value: 1 }, impact: { value: 0 } },
    transparent: true, premultipliedAlpha: true, depthWrite: false, toneMapped: false,
    vertexShader: `
      varying vec2 coord;
      varying float facing;
      void main() {
        coord = uv * 2.0 - 1.0;
        facing = smoothstep(.25, .98, dot(normalize(modelViewMatrix[2].xyz), normalize(-modelViewMatrix[3].xyz)));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      varying vec2 coord;
      varying float facing;
      uniform float charge, heat, impact;
      void main() {
        float r = length(coord);
        float px = max(fwidth(r), .001);
        float radial = exp(-9.*r*r);
        float streak = exp(-abs(coord.y) / (.008 + px*.26) - 2.7*abs(coord.x));
        float flare = (radial*.31 + streak*1.25) * heat;
        // 远景按屏幕像素保留最小环宽，深色衬边使红圈在高亮天窗前依然可读。
        float range = .915 - .553*charge;
        float d = abs(r - range);
        float width = max(.019 + .014*charge, px*.76);
        float activeRing = smoothstep(0., .065, charge);
        // 三倍角公式生成六个相向的尖角，避免逐像素反三角运算。
        float notch = abs(coord.y * (3.*coord.x*coord.x - coord.y*coord.y)) / max(.00001, r*r);
        float sdf = min(d - width, d + notch*.54 - .092);
        float ring = activeRing * (1. - smoothstep(-px*.35, px*.45, sdf));
        float border = activeRing * (1. - smoothstep(.008, .013 + px*1.35, sdf));
        float glow = activeRing * exp(-17.*d);
        float core = 1. - smoothstep(.002, .006 + px*.24, d);
        float alpha = max(ring, border*.78);
        vec3 warning = vec3(1.65, .004, .001) + core * vec3(1., .22, .015);
        // 将预乘红圈和加法辉光合在同一次绘制中，同时适配线性 HDR 和直出 sRGB。
        vec3 light = linearToOutputTexel(vec4(1., .052, .006, 1.)).rgb * flare;
        light += vec3(1., .015, .002) * glow*.66;
        light += vec3(1., .66, .34) * (streak + radial) * impact * .4;
        vec3 rgb = light*(1.-alpha) + linearToOutputTexel(vec4(warning, 1.)).rgb*ring;
        gl_FragColor = vec4(rgb, alpha) * (1. - smoothstep(.955, 1., r)) * facing;
      }`
  });
}

export function createDrone(elite = false) {
  if (!models.has(elite)) models.set(elite, buildModel(elite));
  const model = models.get(elite);
  const body = new THREE.Group();
  body.name = elite ? 'Riftfall / Elite' : 'Riftfall / Patrol';
  const texture = brushedMetal();
  const alloy = new THREE.MeshStandardMaterial({
    vertexColors: true, metalness: .72, roughness: .49, map: texture, roughnessMap: texture
  });
  const hot = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, toneMapped: false });
  const warning = warningMaterial();
  const shell = new THREE.Mesh(model.hull, alloy);
  const rotor = new THREE.Mesh(model.iris, alloy);
  const lamps = new THREE.Mesh(model.lights, hot);
  const halo = new THREE.Mesh(model.halo, warning);
  // 大厅只烘一次方向光阴影，移动物体不能写入这张静态阴影图。
  shell.receiveShadow = rotor.receiveShadow = true;
  body.add(shell, rotor, lamps, halo);

  // 几何与纹理按型号共享，动态材质按个体持有。复用时无需重设根节点或清理定时器。
  const phase = body.id * 2.39996;
  function update({ time = 0, delta = 0, lock = 0, hit = 0, hp = 1 } = {}) {
    // 倒计时跨过零点的最后一帧也保持在满蓄力位置。
    lock = THREE.MathUtils.clamp(lock, 0, 1);
    const damage = 1 - hp;
    const pulse = Math.sin(time * (elite ? 4.5 : 3) + phase);
    const flicker = damage * damage * Math.pow(Math.max(0, Math.cos(time * 29 + phase)), 6);
    const power = 1.14 + pulse * .10 + lock * .62 - flicker * .63;
    shell.rotation.z = (elite ? 0 : -.15) + .105 * Math.sin(time * .91 + phase) + lock * .25 - hit * .13;
    lamps.rotation.z = shell.rotation.z;
    rotor.rotation.z -= delta * (1.3 + 9 * lock * lock + 3 * damage);
    const flash = hit * hit;
    alloy.emissive.setRGB(flash * .78 + .028 * lock + .08 * flicker, flash * .32, flash * .15);
    hot.color.setRGB(power, power * (1 - lock * .45) + hit, power + hit);
    warning.uniforms.charge.value = lock;
    warning.uniforms.impact.value = flash;
    warning.uniforms.heat.value = power + .32 * lock * Math.sin(time * 24);
  }
  update();
  return { body, update };
}
