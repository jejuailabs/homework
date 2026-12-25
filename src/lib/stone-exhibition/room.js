import {createParts} from './parts.js';

/** Frames per room besides the main slide: 6 + 6 + 6 + 6 along the four walls, one row at eye level. */
export const STONE_PAGE_SIZE = 24;

// Clear plaster between the basalt piers, as [wall, from, to, frames] in the wall's own left-to-right metres.
// Walls run clockwise from the one facing the visitor; wall 2 also holds the way out.
const RUNS=[[0,-2.26,-.08,2],[0,.86,5.80,4],[1,-3.96,-.06,3],[1,.64,4.04,3],[2,-5.54,-.10,4],[2,2.70,5.80,2],[3,-3.96,-.06,3],[3,.64,4.04,3]];
const EYE=1.80,FRAME_W=1.16,FRAME_H=1.24;

function stoneButtress(c,side,x,width,depth) {
  const {T,texture}=c;
  const tex=texture('basalt');tex.wrapS=tex.wrapT=T.RepeatWrapping;
  // The same individual stones continue round both corners. Physical surface relief
  // is sampled from the generated basalt photograph, including its deep crevices.
  if(!tex.userData.samples){
    const cv=document.createElement('canvas');cv.width=cv.height=128;
    const p=cv.getContext('2d');p.drawImage(tex.image,0,0,128,128);
    tex.userData.samples=p.getImageData(0,0,128,128).data;
  }
  const data=tex.userData.samples,positions=[],uvs=[],indices=[];
  const cross=[[-width/2,0],[-width/2,depth-.08],[-width/2+.07,depth],[width/2-.07,depth],[width/2,depth-.08],[width/2,0]];
  let start=0;const h=3.39,ny=42;
  for(let k=0;k<cross.length-1;k++){
    const [sx,sz]=cross[k],[ex,ez]=cross[k+1],len=Math.hypot(ex-sx,ez-sz),nx=Math.max(2,Math.ceil(len*16)),i0=positions.length/3;
    for(let iy=0;iy<=ny;iy++) for(let ix=0;ix<=nx;ix++){
      const g=ix/nx,y=iy*h/ny,u=(start+g*len)/1.52+.18,v=y/1.52+.13;
      const px=Math.floor((u%1)*128),py=127-Math.floor((v%1)*128),luma=data[(py*128+px)*4]/255;
      const protrude=(luma-.28)*.123*Math.min(ix,nx-ix,1);
      positions.push(x+sx+(ex-sx)*g-protrude*(ez-sz)/len,y,sz+(ez-sz)*g+protrude*(ex-sx)/len);
      uvs.push(u,v);
      if(ix<nx&&iy<ny){const ii=i0+iy*(nx+1)+ix;indices.push(ii,ii+1,ii+nx+1,ii+1,ii+nx+2,ii+nx+1);}
    }start+=len;
  }
  const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));geo.setAttribute('uv',new T.Float32BufferAttribute(uvs,2));geo.setIndex(indices);geo.computeVertexNormals();
  const m=c.stoneMat||(c.stoneMat=new T.MeshStandardMaterial({map:tex,bumpMap:tex,bumpScale:.041,roughness:.98,side:T.DoubleSide,color:'#e8e3dc'}));const o=new T.Mesh(geo,m);o.castShadow=false;o.receiveShadow=true;side.add(o);
}

function buildShell(c) {
  const {T,group,texture,box,plane}=c;
  const materials={};
  const mapped=(key,color='#ffffff',roughness=.86)=>new T.MeshStandardMaterial({map:texture(key),color,roughness});
  const plasterPhoto=new T.MeshBasicMaterial({map:texture('bay')});
  const basalt=mapped('basalt','#b5b4ae'), wood=mapped('oak','#e2c7a6');
  const warmWhite=c.mat('#ebe3d1');
  const walls=[
    {x:0,z:-4.6,a:0,w:12.8}, {x:6.4,z:0,a:-Math.PI/2,w:9.2},
    {x:0,z:4.6,a:Math.PI,w:12.8},{x:-6.4,z:0,a:Math.PI/2,w:9.2},
  ];
  walls.forEach(({x,z,a,w},wi)=>{
    const side=new T.Group();side.position.set(x,0,z);side.rotation.y=a;group.add(side);
    const n=2,bay=w/n;
    for(let j=0;j<n;j++){
      const cx=-w/2+bay*(j+.5);
      plane(side,cx,1.8,0,bay+.009,3.6,plasterPhoto);
      const pierW=bay*.117;
      // The front of the pier comes from the photograph. Its return has real depth.
      stoneButtress(c,side,cx-bay/2+pierW/2,pierW,wi%2===0?.46:.52);
    }
    box(side,0,3.52,.063,w,.145,.12,wood).castShadow=false;
    // The oak lighting channel and a very narrow, warm luminous reveal set a real depth cue.
    box(side,0,3.426,.036,w,.023,.069,c.mat('#4e4538')).castShadow=false;
    box(side,0,3.409,.047,w,.012,.051,new T.MeshBasicMaterial({color:'#ffebc8'})).castShadow=false;
  });
  const ceilingTex=texture('oak').clone();ceilingTex.needsUpdate=true;ceilingTex.wrapS=ceilingTex.wrapT=T.RepeatWrapping;ceilingTex.repeat.set(4.2,9.5);
  const ceil=plane(group,0,3.62,0,12.85,9.25,new T.MeshStandardMaterial({map:ceilingTex,color:'#d2b89a',roughness:.9}));
  ceil.rotation.x=Math.PI/2;
  const grout=c.mat('#665f55');box(group,0,-.063,0,12.9,.1,9.3,grout).castShadow=false;
  // Four vertices per slab, one draw call across the floor; tile grain and color vary.
  const poss=[],uvs=[],colors=[],indices=[];
  const g= .016,tw=1.64,td=.9, maxX=6.4,maxZ=4.6;
  const rng=(i,j)=>{const k=Math.sin(i*53.431+j*723.971)*4159.751;return k-Math.floor(k);};
  for(let iz=0,z=-maxZ;z<maxZ;z+=td,iz++){
    for(let ix=0,x=-maxX-(iz%2)*tw*.5;x<maxX;x+=tw,ix++){
      let x0=Math.max(-maxX,x)+g*.5,x1=Math.min(maxX,x+tw)-g*.5,z0=z+g*.5,z1=Math.min(maxZ,z+td)-g*.5;
      if(x1<=x0||z1<=z0)continue;
      const at=poss.length/3,shade=.90+.10*rng(ix+5,iz),ox=rng(ix+3,iz)*.62,oy=rng(ix,iz+13)*.62;
      poss.push(x0,0,z0,x0,0,z1,x1,0,z1,x1,0,z0);uvs.push(ox,oy,ox,oy+.53,ox+.8,oy+.53,ox+.8,oy);
      for(let v=0;v<4;v++)colors.push(shade,shade,shade);
      indices.push(at,at+1,at+2,at,at+2,at+3);
    }
  }
  const fg=new T.BufferGeometry();fg.setAttribute('position',new T.Float32BufferAttribute(poss,3));fg.setAttribute('uv',new T.Float32BufferAttribute(uvs,2));fg.setAttribute('color',new T.Float32BufferAttribute(colors,3));fg.setIndex(indices);fg.computeVertexNormals();
  const ft=texture('floor');ft.wrapS=ft.wrapT=T.RepeatWrapping;ft.needsUpdate=true;
  const ground=new T.Mesh(fg,new T.MeshStandardMaterial({map:ft,vertexColors:true,roughness:.68,color:'#f3eee6',emissive:'#403c36',emissiveIntensity:.22}));ground.receiveShadow=true;group.add(ground);
  // Benches are lower than the follow camera, so they stop feet but not the view.
  const solids=[{x:-5.87,z:.2,w:.62,d:2.3,low:true},{x:3.97,z:3.97,w:2.3,d:.62,low:true},{x:-5.26,z:-4.19,w:.4,d:.4,low:true},{x:5.70,z:3.87,w:.4,d:.4,low:true}];
  for(const {x,z,a,w} of walls){
    for(const localX of [-w/2+w*.02925,w*.02925]){
      const depth=.52,half=w*.02925;
      solids.push({x:x+Math.cos(a)*localX+Math.sin(a)*depth/2,z:z-Math.sin(a)*localX+Math.cos(a)*depth/2,w:half*2,d:depth,angle:a});
    }
  }
  return {walls,solids};
}

export function buildRoom(C) {
  const c=createParts(C),{T,group,box,plane,texture,label,mat}=c,{walls,solids}=buildShell(c),targets=[];
  const wood=new T.MeshBasicMaterial({map:texture('oak'),color:'#f6ead1'}),rim=mat('#84745c'),liner=mat('#ebe3d2');
  const sides=walls.map(({x,z,a})=>{const side=new T.Group();side.position.set(x,0,z);side.rotation.y=a;group.add(side);return side;});
  // An oak frame cut to the work's own ratio; the picture is never stretched or cropped.
  function hang(side,x,y,maxW,maxH,map,info,index){
    const known=info.width>0&&info.height>0,ratio=known?info.width/info.height:1,screen=index===0;
    const w=screen?maxW:Math.min(maxW,maxH*ratio),h=screen?maxH:w/ratio;
    const root=new T.Group();root.position.set(x,y,.01);side.add(root);
    plane(root,.036,-.040,.019,w+.19,h+.17,c.shadowWall);
    box(root,0,0,.059,w+.075,h+.075,.080,wood).castShadow=false;
    plane(root,0,0,.102,w+.012,h+.012,rim);plane(root,0,0,.106,w,h,liner);
    const show=plane(root,0,0,.109,w,h,new T.MeshBasicMaterial({map,toneMapped:false}));
    const fit=r=>{const pw=Math.min(w-.028,(h-.028)*r);show.scale.set(pw,pw/r,1);show.updateMatrixWorld();};
    fit(ratio);
    // Works saved without their size take it from the picture once it has loaded.
    if(!known)show.onBeforeRender=()=>{const im=map?.userData.pending?null:map?.image;if(im?.width&&im?.height){fit(im.width/im.height);show.onBeforeRender=()=>{};}};
    const card=C.caption(info,{screen,total:C.total,quiet:true}),cw=screen?1.5:.86,ch=cw/card.aspect;
    plane(root,0,-h/2-.075-ch/2,.02,cw,ch,card.material).renderOrder=2;
    return {mesh:root,kind:'art',index};
  }
  const hero=(map,info)=>hang(sides[0],-3.90,1.90,2.96,1.66,map,info,0);
  if(C.art.length)targets.push(hero(C.artTex(0),C.art[0]));
  let index=1;
  for(const [wall,from,to,count] of RUNS){
    const cell=(to-from)/count;
    for(let i=0;i<count&&index<C.art.length;i++,index++)
      targets.push(hang(sides[wall],from+cell*(i+.5),EYE,Math.min(FRAME_W,cell-.13),FRAME_H,C.artTex(index),C.art[index],index));
  }
  // The way out: an oak door between the piers of the wall behind the visitor.
  const door=new T.Group();door.position.set(1.66,0,.02);sides[2].add(door);
  box(door,0,1.26,.025,1.62,2.53,.105,new T.MeshStandardMaterial({map:texture('oak'),roughness:.72,color:'#b9a387'}));
  plane(door,0,1.26,.092,1.60,2.52,new T.MeshBasicMaterial({map:texture('door'),transparent:true,alphaTest:.25,toneMapped:false}));
  plane(door,0,2.79,.062,1.02,.20,label(C.exitLabel,1.02,.20,{bg:'#514738',color:'#f4eedc',weight:550}));
  targets.push({mesh:door,kind:'back'});
  c.bench(group,3.97,3.97,Math.PI,2.16);c.bench(group,-5.87,.2,Math.PI/2,2.16);
  c.vase(group,-5.26,-4.19,.25,.65);c.vase(group,5.70,3.87,-.37,.58);
  return {swapHero:hero,spawn:[-2.5,.9],narrowSpawn:[-3.9,1.2],yaw:-.02,bounds:[-6.4,6.4,-4.6,4.6],solids,targets,camera:{distance:3.2,height:1.55,pitch:-.03,fov:46}};
}
