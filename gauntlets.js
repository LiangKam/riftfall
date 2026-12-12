import * as T from './three.module.js';

// 机械义手以腕骨为局部原点，单独驱动各指节的屈伸，材质与实例在双手之间共享。
export function createGauntlets(camera){
 const device=new T.Group();camera.add(device);
 const shell=new T.MeshStandardMaterial({metalness:.68,roughness:.39});
 const pad=new T.MeshStandardMaterial({metalness:.23,roughness:.82});
 const filament=new T.MeshBasicMaterial({fog:false});
 const batches=[[shell,[]],[pad,[]],[filament,[]]];
 const V=(...a)=>new T.Vector3(...a),pi=Math.PI;
 const enamel=0xe2d9c1,bronze=0xe6a452,graphite=0x35414e,leather=0x0f141e,stud=0x84939c;
 const tube=new T.CylinderGeometry(1,1,1,12).rotateX(pi/2);
 const gem=new T.OctahedronGeometry(1),ball=new T.SphereGeometry(1,12,8);
 const circle=new T.TorusGeometry(1,.019,5,48);
 const shape=new T.Shape();
 const contour=[[-.8,-1],[.75,-1],[1,-.69],[1,.69],[.71,1],[-.78,1],[-1,.66],[-1,-.66]];
 for(const [i,p] of contour.entries())i?shape.lineTo(...p):shape.moveTo(...p);
 shape.closePath();
 const plate=new T.ExtrudeGeometry(shape,{depth:1.7,bevelThickness:.15,bevelSize:.12,bevelSegments:2}).translate(0,0,-.85);
 const frame=new T.Object3D();
 const joint=(parent,x,y,z,rx=0,ry=0,rz=0)=>{
  const o=new T.Group();parent.add(o);o.position.set(x,y,z);o.rotation.set(rx,ry,rz);return o;
 };
 function piece(parent,g,c,p,s,rot=[0,0,0],type=0){
  frame.position.set(...p);frame.rotation.set(...rot);frame.scale.set(...s);frame.updateMatrix();
  const group=batches[type][1];
  let list=group.find(a=>a.g===g);
  if(!list){list={g,parts:[]};group.push(list)}
  list.parts.push({parent,matrix:frame.matrix.clone(),color:new T.Color(c).multiplyScalar(type===2?3.1:1)});
 }
 const arm=(sign)=>{
  const root=joint(device,0,0,0);
  const side=joint(root,0,0,0);
  const hand=joint(side,0,0,0);
  const power=sign===-1?0x34f7fe:0xff7621;
  const segments=[];
  piece(side,tube,leather,[0,0,199],[44,47,415],[0,0,0],1);
  for(const [z,r,w,c] of [[5,49,21,graphite],[21,51,6,bronze],[29,53,7,leather],[39,54,6,power],[53,57,17,graphite],[66,56,7,bronze],[118,60,100,leather],[175,65,19,bronze],[199,64,60,graphite],[244,65,30,enamel],[271,66,14,bronze],[341,64,124,leather]]){
   piece(side,tube,c,[0,0,z],[r,r*1.08,w],undefined,c===power?2:0);
  }
  for(let i=0;i<10;i++){
   const band=joint(side,0,0,0,0,0,pi*2*i/10);
   piece(band,plate,i%2?graphite:enamel,[0,61,118],[16,5,44],[-.056,0,0]);
   piece(band,plate,leather,[0,67,117],[10,2.2,35],[-.056,0,0],1);
   piece(band,plate,bronze,[0,54,52],[14,5,10]);
   piece(band,plate,power,[0,70,114],[2,1.6,26],[-.056,0,0],2);
   for(let k=0;k<5;k++)piece(band,plate,stud,[-6,69,96+k*9],[2,1,2.5]);
   for(const z of [24,80,153,179])piece(band,tube,stud,[0,z<30?54:68,z],[3,3,4],[pi/2,0,0]);
  }
  piece(hand,ball,leather,[0,0,-49],[28,62,63],undefined,1);
  piece(hand,plate,graphite,[-15,0,-48],[13,49,47]);
  for(let i=0;i<4;i++){
   const yy=39-i*26;
   piece(hand,plate,graphite,[21,yy,-53],[8,10,36],[-.04,0,-.02]);
   piece(hand,plate,bronze,[29,yy,-47],[2,2,26]);
  }
  // 掌心的涡轮与三节指骨。
  piece(hand,tube,bronze,[30,0,-52],[28,28,9],[0,pi/2,0]);
  piece(hand,tube,leather,[35,0,-52],[23,23,5],[0,pi/2,0]);
  piece(hand,circle,power,[38,0,-52],[20,20,64],[0,pi/2,0],2);
  piece(hand,gem,power,[40,0,-52],[8,15,13],undefined,2);
  for(let i=0;i<5;i++){
   const thumb=i===4,ratio=[1,1.10,1,.82,1.23][i];
   const base=thumb?joint(hand,15,36,-19,1.02,-.42,-.36):
    joint(hand,0,39-i*26,-91+(i-1)**2*2.4,.19-i*.133,0,0);
   let finger=base;
   for(let n=0;n<3;n++){
    const length=(thumb?[33,34,28]:[41,30,25])[n]*ratio, width=(thumb?14:11)-n;
    const bone=joint(finger,0,0,0);
    segments.push({bone,n,i});
    piece(bone,ball,leather,[0,0,0],[width,width*.99,width],undefined,1);
    piece(bone,tube,bronze,[0,0,0],[width*.63,width*.63,width*2],[pi/2,0,0]);
    piece(bone,tube,leather,[0,width,0],[width*.37,width*.37,1.3],[pi/2,0,0]);
    piece(bone,plate,graphite,[0,0,-length*.49],[width*.94,width*.92,length*.37]);
    piece(bone,plate,n===2?bronze:enamel,[-width*.39,0,-length*.5],[width*.62,width*.93,length*.32]);
    piece(bone,plate,leather,[width*.78,0,-length*.5],[width*.27,width*.72,length*.34],undefined,1);
    piece(bone,plate,power,[0,width*.96,-length*.47],[width*.48,.7,1.05],undefined,2);
    finger=joint(bone,0,0,-length);
   }
  }
  const orb=joint(hand,105,9,-121);
  const field=joint(orb,0,0,0);
  for(let j=0;j<3;j++)piece(field,circle,power,[0,0,0],[39+j*6,39+j*6,30],[.41+j*1.1,j*.78,j]);
  for(let i=0;i<12;i++){
   const a=pi*i/6;
   piece(field,gem,i%3?bronze:power,[Math.cos(a)*50,Math.sin(a)*50,0],[3.6,8,4],[0,0,a],i%3?0:2);
  }
  piece(field,gem,power,[0,0,0],[14,24,14],undefined,2);
  piece(field,gem,0xffedd0,[0,0,0],[9,27,9],undefined,2);
  const light=new T.PointLight(power,.045,.30,2);orb.add(light);
  return {sign,root,side,hand,segments,orb,field,light,kick:0};
 };
 const arms=[arm(-1),arm(1)];
 const draws=[];
 for(const [material,groups] of batches)for(const {g,parts} of groups){
  const mesh=new T.InstancedMesh(g,material,parts.length);
  mesh.frustumCulled=false;mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  device.add(mesh);parts.forEach(({color},i)=>mesh.setColorAt(i,color));
  draws.push({mesh,parts});
 }
 const matrix=new T.Matrix4(),local=new T.Matrix4();

 function update(time,delta,guard,fly,sway,aspect){
  const portrait=T.MathUtils.clamp((1-aspect)*1.9,0,1);
  for(const arm of arms){
   const {root,sign,side,hand,segments,field,light}=arm;
   arm.kick=Math.max(0,arm.kick-delta*4.1);
   const forward=Math.sin(arm.kick*pi),pose=Math.max(forward,guard,sign<0?fly:0);
   const idle=Math.sin(time*2+sign);
   root.position.set(sign*(.318-.107*portrait-.104*pose),-.244+idle*.008+.076*pose+sway+sign*.017,-.42-.142*pose);
   root.rotation.set(.46+.095*pose,sign*(.48-.12*guard),sign*(.09+.086*idle));
   // 共享局部骨架，腕部沿 X 镜像。
   side.scale.setScalar(.001);side.scale.x*=-sign;
   hand.rotation.x=.06+.22*pose;hand.rotation.y=-.12-.23*forward+.1*idle;
   hand.rotation.z=-.39+.31*pose;
   for(const {bone,n,i} of segments)bone.rotation.y=-(.18+.19*n+.04*i)*(1-.87*pose)+.042*Math.sin(time*3+i);
   field.rotation.set(time*1.36+sign,time*.75,time*2.1*sign);
   field.scale.setScalar(.81+guard*.63+idle*.075-forward*.52);
   light.intensity=.042+guard*.07+forward*.14;
  }
  device.updateWorldMatrix(true,true);
  local.copy(device.matrixWorld).invert();
  for(const {mesh,parts} of draws){
   for(let j=0;j<parts.length;j++){
    const {parent,matrix:m}=parts[j];
    matrix.multiplyMatrices(local,parent.matrixWorld).multiply(m);
    mesh.setMatrixAt(j,matrix);
   }
   mesh.instanceMatrix.needsUpdate=true;
  }
 }
 // 双面材质使镜像手背与掌面在俯视和旋转时均可见。
 shell.side=pad.side=filament.side=T.DoubleSide;
 return {device,update,arms,cast(index){
  const arm=arms[index];arm.kick=1;
  return arm.orb.getWorldPosition(V());
 }};
}
