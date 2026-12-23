import {createParts} from './parts.js';

// The museum outside: photographed masonry, plaster and planting on real geometry; the visitor can walk all the way round.
export function buildExterior(C) {
  const ctx=createParts(C),{T,group,texture,box,plane,mat,label}=ctx,name=C.english?'Beyond the Stone Wall':'돌담 너머 미술관';
  const solids=[],targets=[],addAction=mesh=>targets.push({mesh,kind:'enter'});
  const entity=(x,z,hx,hz)=>solids.push({x,z,w:hx*2,d:hz*2});
  let seed=85623;
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const between=(a,b)=>a+(b-a)*rand();

  // No geometric sky or landscape approximation: equirectangular photography
  // contains the actual horizon, low headlands, sea and windblown field.
  const panorama=texture('coast-pano'),panoImage=panorama.image;
  const overlap=Math.round(panoImage.width*.085),panoCanvas=document.createElement('canvas');
  panoCanvas.width=panoImage.width-overlap;panoCanvas.height=panoImage.height;
  const pc=panoCanvas.getContext('2d');pc.drawImage(panoImage,-overlap,0);
  const blend=document.createElement('canvas');blend.width=overlap;blend.height=panoImage.height;
  const bc=blend.getContext('2d');bc.drawImage(panoImage,0,0);
  const gradient=bc.createLinearGradient(0,0,overlap,0);gradient.addColorStop(0,'transparent');gradient.addColorStop(1,'black');
  bc.globalCompositeOperation='destination-in';bc.fillStyle=gradient;bc.fillRect(0,0,overlap,blend.height);pc.drawImage(blend,panoCanvas.width-overlap,0);
  const seamlessPano=new T.CanvasTexture(panoCanvas);seamlessPano.colorSpace=T.SRGBColorSpace;
  const dome=new T.Mesh(new T.SphereGeometry(75,48,32).scale(-1,1,1),
    new T.MeshBasicMaterial({map:seamlessPano,side:T.FrontSide,toneMapped:false,fog:false,depthWrite:false}));
  dome.rotation.y=-2.79;dome.position.y=1.5;dome.renderOrder=-100;dome.frustumCulled=false;group.add(dome);

  function cropMap(input,region) {
    const im=input.image,cut=document.createElement('canvas');
    const [x,y,w,h]=region;
    cut.width=Math.max(1,Math.round(w*im.width));cut.height=Math.max(1,Math.round(h*im.height));
    cut.getContext('2d').drawImage(im,x*im.width,y*im.height,w*im.width,h*im.height,0,0,cut.width,cut.height);
    const map=new T.CanvasTexture(cut);map.colorSpace=T.SRGBColorSpace;map.anisotropy=input.anisotropy;return map;
  }
  function tiled(input) {
    const map=input.clone();map.wrapS=map.wrapT=T.RepeatWrapping;map.needsUpdate=true;return map;
  }
  const maps=Object.fromEntries(['plaster','basalt','oak','floor'].map(key=>[key,tiled(texture(key))]));
  const materials=Object.fromEntries(Object.entries(maps).map(([key,map])=>[key,
    new T.MeshStandardMaterial({map,roughness:key==='oak'?.78:.95,color:'#f7f5ef',metalness:0})]));
  const tileSpan={plaster:2.45,basalt:1.65,oak:2.00,floor:2.1};
  function clad(parent,key,x,y,z,w,h,d) {
    const g=new T.BoxGeometry(w,h,d),p=g.attributes.position,n=g.attributes.normal,uv=g.attributes.uv;
    const u=tileSpan[key];
    for(let i=0;i<p.count;i++){
      const xx=p.getX(i)+x,yy=p.getY(i)+y,zz=p.getZ(i)+z;
      if(Math.abs(n.getY(i))>.5)uv.setXY(i,xx/u,zz/u);
      else if(Math.abs(n.getX(i))>.5)uv.setXY(i,zz/u,yy/u);
      else uv.setXY(i,xx/u,yy/u);
    }
    const o=new T.Mesh(g,materials[key]);o.position.set(x,y,z);o.castShadow=true;o.receiveShadow=true;parent.add(o);return o;
  }
  // A faintly feathered edge makes the foreground soil meet the panoramic field
  // without a hard polygon at the horizon. Its pigment is entirely photographic.
  const soil=tiled(texture('ground')||cropMap(texture('coast-pano'),[.08,.81,.14,.15]));
  const groundGeometry=new T.PlaneGeometry(70,62,36,34);
  groundGeometry.rotateX(-Math.PI/2);
  const pos=groundGeometry.attributes.position,uv=groundGeometry.attributes.uv;
  const colors=new Float32Array(pos.count*4);
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i),z=pos.getZ(i);
    const edge=Math.max(Math.abs(x)/35,Math.abs(z)/31);
    const alpha=Math.max(0,Math.min(1,(1-edge)/.30));
    colors[i*4]=1;colors[i*4+1]=1;colors[i*4+2]=1;colors[i*4+3]=alpha;
    uv.setXY(i,(x+12)/3.5,(z+9)/3.5);
    pos.setY(i,-.047-Math.max(0,edge-.73)*1.35);
  }
  groundGeometry.setAttribute('color',new T.BufferAttribute(colors,4));
  const land=new T.Mesh(groundGeometry,new T.MeshBasicMaterial({map:soil,transparent:true,vertexColors:true,depthWrite:false,toneMapped:false}));
  land.renderOrder=-3;group.add(land);

  // Honed paving: large slabs with hairline joints running into the doorway.
  const seam=mat('#8d8a7e'),charcoal=mat('#353934');
  const frontMap=texture('campus-front');
  const plateGrain=cropMap(frontMap,[.17,.018,.47,.039]);
  const warmMetal=new T.MeshStandardMaterial({map:plateGrain,color:'#a48452',roughness:.57,metalness:.30});
  clad(group,'floor',.79,-.064,-1.04,13.54,.13,8.54);
  clad(group,'floor',.07,-.061,6.38,3.56,.136,7.67);
  for(let j=0;j<6;j++)box(group,.07,.011,2.58+j*1.42,3.49,.003,.010,seam);
  for(let j=0;j<5;j++)box(group,j%2?-.51:.61,.011,3.28+j*1.42,.010,.003,1.40,seam);

  // Independent facade skin and complete architectural shell. Surface mapping
  // follows the generated front elevation; on approach the side reveals, roof
  // projection, corners and rear ribbon window all have physical depth.
  const house=new T.Group();house.position.x=.52;house.scale.set(1.145,.86,1);group.add(house);
  const frontMaterial=new T.MeshBasicMaterial({map:frontMap,alphaTest:.13,side:T.FrontSide,toneMapped:false});
  const left=-4.84,right=4.84,base=0.035,top=2.99,front=1.75,back=-3.78;
  const mainHeight=2.68,eaveCenter=(front+back)/2;
  clad(house,'plaster',0,mainHeight/2,front-.08,right-left,mainHeight,.12);
  clad(house,'oak',0,2.72,eaveCenter,10.20,.16,5.8);
  clad(house,'oak',0,2.83,eaveCenter,10.33,.13,6.02);
  const fascia=new T.MeshStandardMaterial({map:plateGrain,color:'#e7dfce',roughness:.84});
  box(house,0,2.917,eaveCenter,10.43,.11,6.06,fascia);
  // The outward face is deliberately unlit: it already contains fine-grained
  // baked sun, eave shade, material seams and plausible glass reflections.
  const shellRows=[[0,front+.045],[.814,front+.045],[.935,front+.302],[1,front+.302]];
  const fp=[],ft=[],indices=[];
  shellRows.forEach(([v,z],i)=>{
    fp.push(-5.225,base+(top-base)*v,z,5.225,base+(top-base)*v,z);
    ft.push(0,v,1,v);
    if(i>0){const k=i*2;indices.push(k-2,k-1,k+1,k-2,k+1,k);}
  });
  const fg=new T.BufferGeometry();fg.setAttribute('position',new T.Float32BufferAttribute(fp,3));fg.setAttribute('uv',new T.Float32BufferAttribute(ft,2));fg.setIndex(indices);fg.computeVertexNormals();
  const frontPhoto=new T.Mesh(fg,frontMaterial);house.add(frontPhoto);
  addAction(frontPhoto);
  const transparent=new T.MeshBasicMaterial({transparent:true,opacity:0,depthWrite:false,side:T.DoubleSide});
  const door=plane(house,.90,1.29,front+.083,1.34,2.48,transparent);addAction(door);
  const letters=plane(house,-2.75,1.55,front+.076,2.24,.25,label(name,2.24,.25,{color:'#493d30',weight:500}));
  if(C.roomTitle)addAction(plane(house,-2.75,1.23,front+.078,2.1,.165,label(C.roomTitle,2.1,.165,{color:'#625643',weight:500})));
  addAction(letters);

  const glazing=new T.MeshPhysicalMaterial({color:'#9caeaa',roughness:.16,metalness:.25,transparent:true,opacity:.16,side:T.DoubleSide,depthWrite:false});
  const reflectedGlass=[.465,.481,.746,.758].map((u,i)=>new T.MeshBasicMaterial({
    map:cropMap(frontMap,[u,.295+(i%2)*.04,.048,.10]),
    color:'#bcc6b9',toneMapped:false,side:T.DoubleSide,
  }));
  // West side: full-height basalt return, a shaded sitting alcove, then lime plaster.
  clad(house,'basalt',left+.065,1.32,1.08,.19,2.64,1.38);
  clad(house,'plaster',left+.065,1.32,-2.56,.19,2.64,2.45);
  clad(house,'plaster',left+.55,1.31,-.43,.14,2.62,1.95);
  clad(house,'oak',left+.22,2.53,-.44,.42,.22,1.94);
  clad(house,'oak',left+.065,.48,-.43,.56,.13,1.88);
  for(const z of [.38,-1.31])clad(house,'oak',left+.07,1.36,z,.13,2.69,.105);
  // East return: a deeply recessed, full-height gallery window with a real work.
  clad(house,'plaster',right-.055,1.33,.99,.15,2.66,1.55);
  clad(house,'basalt',right-.055,1.33,-2.89,.15,2.66,1.83);
  clad(house,'plaster',right-.62,1.36,-.88,.10,2.68,2.17);
  clad(house,'oak',right-.55,1.43,-.89,.058,.99,1.63);
  box(house,right-.512,1.43,-.89,.025,.947,1.584,mat('#f2e9d7'));
  // The side window shows one of the exhibition's own works, inside its own ratio.
  const cover=C.coverTex(0);
  if(cover){
    const ratio=(cover.userData.sourceWidth||4)/(cover.userData.sourceHeight||3),w=Math.min(1.51,.84*ratio);
    addAction(plane(house,right-.494,1.43,-.89,w,w/ratio,new T.MeshBasicMaterial({map:cover,toneMapped:false}),Math.PI/2));
  }
  plane(house,right-.075,1.41,-.87,2.16,2.04,glazing,Math.PI/2);
  for(const z of [.19,-.87,-1.95])box(house,right-.065,1.43,z,.045,2.12,.045,charcoal);
  for(const y of [.37,2.47])clad(house,'oak',right-.26,y,-.87,.48,.13,2.22);
  // The rear clerestory reads from the coastal footpath even when turning around.
  clad(house,'plaster',0,.93,back,9.70,1.86,.19);
  const rearPlaster=new T.MeshBasicMaterial({map:cropMap(frontMap,[.049,.43,.394,.54]),color:'#f0ece1',toneMapped:false});
  plane(house,0,.94,back-.098,9.66,1.83,rearPlaster,Math.PI);
  clad(house,'plaster',0,2.52,back,9.70,.27,.19);
  clad(house,'plaster',-3.50,2.12,back,2.67,.54,.19);
  clad(house,'basalt',4.50,2.12,back,.67,.54,.19);
  const darkInterior=mat('#536257');
  box(house,.99,2.12,back+.18,6.48,.63,.07,darkInterior);
  for(let i=0;i<4;i++)plane(house,-1.375+i*1.58,2.12,back-.11,1.57,.52,reflectedGlass[i],Math.PI);
  clad(house,'oak',.99,1.83,back-.115,6.42,.055,.16);
  for(const xx of [-2.17,-.66,.91,2.49,4.17])box(house,xx,2.12,back-.10,.052,.54,.048,charcoal);
  entity(.52,(front+back)/2,5.55,(front-back)/2);

  // Photo cutouts provide every stone on the long faces and along the uneven
  // crown. The inset photographic masonry core is visible from above/at ends.
  const dryMap=texture('drywall'),opaqueStone=new T.MeshBasicMaterial({map:dryMap,alphaTest:.33,side:T.DoubleSide,toneMapped:false});
  const silhouetteCanvas=document.createElement('canvas');silhouetteCanvas.width=512;silhouetteCanvas.height=128;
  const raster=silhouetteCanvas.getContext('2d');raster.drawImage(dryMap.image,0,0,512,128);
  const rgba=raster.getImageData(0,0,512,128).data;
  const outline=Array.from({length:512},(_,i)=>{
    for(let y=0;y<128;y++)if(rgba[(y*512+i)*4+3]>140)return y/128;
    return 1;
  });
  const stoneCrown=new T.MeshBasicMaterial({map:maps.basalt,color:'#e3ded2',side:T.DoubleSide,toneMapped:false});
  const lowWalls=[[-1.88,4.79,.43,4.09,.84],[-2.53,6.60,1.66,.43,.78],[2.20,4.02,.42,3.33,.73],[-4.83,2.74,3.75,.48,.69],
    [5.92,-4.92,4.70,.49,.78],[-6.07,-2.34,.46,3.20,.61]];
  function dryWall(x,z,w,d,h){
    const along=w>d,long=Math.max(w,d),thick=Math.min(w,d),axis=along?0:Math.PI/2;
    const center=new T.Group();center.position.set(x,0,z);center.rotation.y=axis;group.add(center);
    const ratio=dryMap.image.width/dryMap.image.height;
    const parts=Math.max(1,Math.round(long/Math.min(4.8,h*ratio)));
    const span=long/parts;
    clad(center,'basalt',0,h*.29,0,long-.055,h*.60,thick*.72);
    for(let i=0;i<parts;i++){
      const xx=(i+.5)*span-long/2;
      const face=plane(center,xx,h*.52,thick*.5,span+.017,h*1.04,opaqueStone,i%2?Math.PI:0);
      const reverse=plane(center,xx,h*.52,-thick*.5,span+.017,h*1.04,opaqueStone,i%2?Math.PI:0);
      face.castShadow=reverse.castShadow=true;
      // Reproject the top row of the *same photograph* over the measured stone
      // profile. This avoids a hollow slot between two flat windbreak cutouts.
      const cp=[],ct=[],ci=[],steps=Math.ceil(span*37);
      for(let k=0;k<=steps;k++){
        const fraction=k/steps,u=i%2?1-fraction:fraction;
        const col=Math.max(3,Math.min(508,Math.round(u*511)));
        const topY=outline[col],height=h*1.04*(1-topY);
        let sum=0;
        for(let d=-12;d<=12;d++)sum+=outline[Math.max(3,Math.min(508,col+d))];
        const innerHeight=h*1.04*(1-sum/25);
        for(const [offset,centerWeight,lift] of [[-1,0,-.016],[-.46,.78,.017],[.43,.72,.021],[1,0,-.012]]){
          const cx=xx+(fraction-.5)*span,cz=offset*thick*.502;
          cp.push(cx,height*(1-centerWeight)+innerHeight*centerWeight+lift,cz);
          ct.push(cx/.92+.28,cz/.92+.68);
        }
        if(k)for(let q=0;q<3;q++){const n=k*4+q;ci.push(n-4,n,n+1,n-4,n+1,n-3);}
      }
      const cg=new T.BufferGeometry();cg.setAttribute('position',new T.Float32BufferAttribute(cp,3));cg.setAttribute('uv',new T.Float32BufferAttribute(ct,2));cg.setIndex(ci);cg.computeVertexNormals();
      const crown=new T.Mesh(cg,stoneCrown);crown.castShadow=true;center.add(crown);
    }
    for(const end of [-1,1])clad(center,'basalt',end*(long*.5-.023),h*.36,0,.06,h*.75,thick*.81);
    entity(x,z,w*.5,d*.5);
  }
  for(const wall of lowWalls)dryWall(...wall);
  // An engraved school plaque anchors the route and gives a functional tap target.
  const plaque=box(group,-2.55,.48,6.83,1.10,.29,.035,warmMetal);
  const plaqueText=plane(group,-2.55,.48,6.853,.99,.20,
    label(name,1.09,.21,{color:'#fff3d8',weight:550}));
  addAction(plaque);addAction(plaqueText);
  ctx.bench(group,-4.69,3.29,-.05,2.62);
  entity(-4.69,3.29,1.31,.245);

  // Sparse natural bunches rather than a flat hedge. Each grass plant uses two
  // photographic cutouts so it has a profile from the side and during orbit.
  const grassPhoto=texture('grass'),aspect=Math.min(2.6,grassPhoto.image.width/grassPhoto.image.height);
  const grassMat=new T.MeshBasicMaterial({map:grassPhoto,transparent:true,alphaTest:.30,depthWrite:false,side:T.DoubleSide,toneMapped:false});
  const plants=[];
  const beds=[[-3.12,6.01,1.64,4.91,13],[3.41,4.98,1.84,4.05,13],
    [-7.7,-.54,2.75,8.6,22],[8.1,-.72,2.12,9.9,22],[.2,-6.2,12.5,2.3,21],
    [-9.4,10.9,5.0,5.5,13],[10.0,10.2,4.9,5.4,14],
    [-14.6,.9,3.5,18.0,22],[15,-.7,3.8,14.2,20],[0,-12,28,1.7,19]];
  for(const [cx,cz,width,depth,count] of beds){
    for(let j=0;j<count;j++){
      const x=cx+between(-.5,.5)*width,z=cz+between(-.5,.5)*depth;
      const ht=between(.34,.86),sw=ht*aspect*between(.74,1.18),turn=between(-1.25,1.25);
      plants.push([x,z,sw,ht,turn]);plants.push([x+between(-.09,.09),z+between(-.06,.06),sw*.83,ht*between(.72,.97),turn+between(1.22,1.84)]);
    }
  }
  const vegetation=new T.InstancedMesh(new T.PlaneGeometry(1,1),grassMat,plants.length),pivot=new T.Object3D(),tint=new T.Color();
  plants.forEach(([x,z,w,h,yaw],i)=>{
    pivot.position.set(x,h/2-.065,z);pivot.scale.set(w,h,1);pivot.rotation.set(0,yaw,0);pivot.updateMatrix();
    vegetation.setMatrixAt(i,pivot.matrix);tint.setScalar(between(.90,1));vegetation.setColorAt(i,tint);
  });
  vegetation.castShadow=true;group.add(vegetation);
  return {spawn:[-.26,7],yaw:.13,bounds:[-15,15,-12,14],solids,targets,camera:{distance:4.7,height:1.93,pitch:-.105,fov:42},
    establishing:{position:[-5.2,3.0,13.4],lookAt:[.3,1.25,.6],fov:42}};
}
