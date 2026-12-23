// Building blocks for the 돌담 너머 미술관 scenes (exterior.js, room.js), adapted from the design sample
// output "stone-museum-walk". Every photo is loaded before the scene is built (themes.ts → loadStonePhotos),
// because walls and wall tops are shaped from the photographs themselves.
import cutouts from './cutouts.json';

/** Shared helpers of one stage; C is the runtime's stage context. */
export function createParts(C) {
  const {T,group}=C,textures=new Map(),colors=new Map(),sharedBox=new T.BoxGeometry(),sharedPlane=new T.PlaneGeometry();
  function texture(key){
    if(!textures.has(key)){
      const map=new T.Texture(C.photos[key]);map.colorSpace=T.SRGBColorSpace;map.anisotropy=C.anisotropy||4;map.needsUpdate=true;textures.set(key,map);
    }
    return textures.get(key);
  }
  function mat(color){if(!colors.has(color))colors.set(color,new T.MeshStandardMaterial({color,roughness:.88}));return colors.get(color);}
  function box(parent,x,y,z,w,h,d,m){const o=new T.Mesh(sharedBox,m);o.position.set(x,y,z);o.scale.set(w,h,d);o.castShadow=true;o.receiveShadow=true;parent.add(o);return o;}
  function plane(parent,x,y,z,w,h,m,r=0){const o=new T.Mesh(sharedPlane,m);o.position.set(x,y,z);o.scale.set(w,h,1);o.rotation.y=r;parent.add(o);return o;}
  function label(str,w,h,opt={}){
    const canvas=document.createElement('canvas');canvas.width=Math.min(1200,Math.max(240,Math.round(w*280)));canvas.height=Math.max(42,Math.round(canvas.width*h/w));
    const p=canvas.getContext('2d');if(opt.bg){p.fillStyle=opt.bg;p.fillRect(0,0,canvas.width,canvas.height);}
    p.fillStyle=opt.color||'#403e33';p.textAlign='center';p.textBaseline='middle';
    p.font=(opt.weight||650)+' '+Math.round(canvas.height*.65)+'px "Malgun Gothic","Apple SD Gothic Neo",sans-serif';p.fillText(str,canvas.width/2,canvas.height*.49,canvas.width*.96);
    const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;
    return new T.MeshBasicMaterial({map,transparent:true,depthWrite:false,toneMapped:false});
  }
  function softShadow(type){
    const cv=document.createElement('canvas');cv.width=192;cv.height=192;const p=cv.getContext('2d');
    if(type==='wall'){for(let n=0;n<13;n++){p.fillStyle='rgba(40,29,17,.032)';const k=n*1.12;p.fillRect(3+k,3+k,186-k*2,186-k*2);}}
    else{const gradient=p.createRadialGradient(96,96,0,96,96,93);gradient.addColorStop(0,'rgba(45,38,28,.47)');gradient.addColorStop(.4,'rgba(45,38,28,.23)');gradient.addColorStop(1,'rgba(45,38,28,0)');p.fillStyle=gradient;p.fillRect(0,0,192,192);}
    return new T.MeshBasicMaterial({map:new T.CanvasTexture(cv),transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1});
  }
  const ctx={T,group,texture,mat,box,plane,label,shadowWall:softShadow('wall'),shadowFloor:softShadow('floor')};
  ctx.bench=(...args)=>addPhotoBench(ctx,...args);
  ctx.vase=(...args)=>addVase(ctx,...args);
  return ctx;
}

/** Four photographs of one vase, chosen by where the camera stands. */
function addVase(ctx,parent,x,z,heading=0,width=.6) {
  const {T}=ctx,rects=cutouts.vase,root=new T.Group();root.position.set(x,0,z);parent.add(root);
  const map=ctx.texture('vase').clone();map.generateMipmaps=false;map.minFilter=T.LinearFilter;map.needsUpdate=true;
  const sheet=ctx.plane(root,0,.3,0,1,1,new T.MeshBasicMaterial({map,transparent:true,depthWrite:true,alphaTest:.06,toneMapped:false,side:T.DoubleSide}));
  const contact=ctx.plane(root,0,.013,0,width*1.06,width*.56,ctx.shadowFloor);contact.rotation.set(-Math.PI/2,0,-heading);
  const scale=width/(rects[0].u1-rects[0].u0);
  function face(cam){
    const dir=Math.atan2(cam.position.x-x,cam.position.z-z),n=rects.length,idx=((Math.round((dir-heading)/Math.PI*.5*n)%n)+n)%n,r=rects[idx],w=(r.u1-r.u0)*scale,h=w/r.aspect;
    sheet.rotation.y=dir;sheet.scale.set(w,h,1);sheet.position.y=h*.5+.012;
    map.repeat.set(r.u1-r.u0,r.v1-r.v0);map.offset.set(r.u0,1-r.v1);sheet.updateMatrixWorld(true);
  }
  sheet.frustumCulled=false;sheet.onBeforeRender=(_renderer,_scene,cam)=>face(cam);return root;
}

/** Oak seat on basalt blocks: real geometry skinned with photographs taken around the bench. */
function addPhotoBench(ctx,parent,x,z,heading=0,width=2.4) {
  const {T}=ctx;
  const atlas=ctx.texture('bench');
  const frames=cutouts.bench;
  const root=new T.Group();root.name='Oak and Jeju basalt bench';
  root.position.set(x,0,z);root.rotation.y=heading;parent.add(root);
  const positions=[],normals=[],uvs=[],indices=[];
  const rect=(frame,l,t,r,b)=>({frame,corners:[[l,t],[r,t],[r,b],[l,b]]});
  const patch=(frame,corners)=>({frame,corners});
  // From the three-quarter photograph: far-left/far-right/near-right/near-left
  // corners on the TOP surface. This keeps the wood's grain along the seat.
  const oakTop=patch(1,[[.187,.020],[.978,.254],[.815,.330],[.026,.078]]);
  const oakFace=rect(0,.025,.19,.972,.329);
  const oakBack=rect(4,.035,.202,.965,.326);
  const capRight=rect(2,.040,.393,.951,.487);
  const capLeft=rect(6,.055,.408,.948,.485);
  const blockFront=patch(1,[[.669,.480],[.788,.530],[.787,.936],[.672,.888]]);
  const blockBack=patch(5,[[.685,.491],[.803,.536],[.798,.934],[.682,.891]]);
  const endRight=rect(2,.111,.552,.911,.955);
  const endLeft=rect(6,.112,.561,.906,.950);
  const leftFront=rect(0,.040,.429,.153,.941);
  const stoneHidden=rect(2,.20,.62,.82,.89);
  const faces=[
    // Positions interpolate between the measured corners of each physical face.
    // Corner order is upper left, upper right, lower right, lower left from outside.
    {corners:[[-1,1,1],[1,1,1],[1,-1,1],[-1,-1,1]],uAxis:0,vAxis:1},
    {corners:[[1,1,-1],[-1,1,-1],[-1,-1,-1],[1,-1,-1]],uAxis:0,vAxis:1},
    {corners:[[1,1,1],[1,1,-1],[1,-1,-1],[1,-1,1]],uAxis:2,vAxis:1},
    {corners:[[-1,1,-1],[-1,1,1],[-1,-1,1],[-1,-1,-1]],uAxis:2,vAxis:1},
    {corners:[[-1,1,-1],[1,1,-1],[1,1,1],[-1,1,1]],uAxis:0,vAxis:2},
    {corners:[[-1,-1,1],[1,-1,1],[1,-1,-1],[-1,-1,-1]],uAxis:0,vAxis:2},
  ];
  function bilinear(c,u,v,i) {
    return (c[0][i]*(1-u)+c[1][i]*u)*(1-v)+(c[3][i]*(1-u)+c[2][i]*u)*v;
  }
  function photographicBlock(center,dimensions,bevel,surfaces) {
    const half=dimensions.map(value=>value/2);
    for(let side=0;side<faces.length;side++){
      const face=faces[side],photo=surfaces[side],frame=frames[photo.frame];
      const edgeU=bevel/dimensions[face.uAxis],edgeV=bevel/dimensions[face.vAxis];
      const us=[0,edgeU*.40,edgeU,.25,.50,.75,1-edgeU,1-edgeU*.40,1];
      const vs=[0,edgeV*.40,edgeV,.5,1-edgeV,1-edgeV*.40,1];
      const first=positions.length/3;
      for(let j=0;j<vs.length;j++)for(let i=0;i<us.length;i++){
        const u=us[i],v=vs[j],local=[0,1,2].map(k=>bilinear(face.corners,u,v,k)*half[k]);
        const inset=local.map((val,k)=>Math.min(half[k]-bevel,Math.max(-half[k]+bevel,val)));
        const delta=local.map((val,k)=>val-inset[k]),len=Math.hypot(...delta);
        for(let k=0;k<3;k++){
          const normal=delta[k]/len;
          positions.push(center[k]+inset[k]+normal*bevel);normals.push(normal);
        }
        const s=bilinear(photo.corners,u,v,0),t=bilinear(photo.corners,u,v,1);
        uvs.push(frame.u0+s*(frame.u1-frame.u0),1-frame.v0-t*(frame.v1-frame.v0));
        if(i&&j){
          const d=first+j*us.length+i,a=d-us.length-1,b=d-us.length,c=d-1;
          indices.push(a,c,b,b,c,d);
        }
      }
    }
  }
  const depth=width*.224,seatThickness=width*.051,legHeight=width*.154,legWidth=width*.155;
  const totalHeight=legHeight+seatThickness;
  photographicBlock([0,legHeight+seatThickness/2,0],[width,seatThickness,depth],width*.0049,
    [oakFace,oakBack,capRight,capLeft,oakTop,oakFace]);
  for(const sign of [-1,1]){
    photographicBlock([sign*width*.389,legHeight/2,0],[legWidth,legHeight,depth*.865],width*.008,
      [sign<0?leftFront:blockFront,blockBack,endRight,endLeft,stoneHidden,stoneHidden]);
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geo.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
  geo.setAttribute('uv',new T.Float32BufferAttribute(uvs,2));geo.setIndex(indices);
  geo.computeBoundingSphere();
  // Photos are sampled strictly inside their opaque parts, avoiding their
  // transparent crop borders on silhouettes and on oblique/mipmapped views.
  const woodAndStone=new T.MeshBasicMaterial({map:atlas,toneMapped:false,alphaTest:.15});
  const bench=new T.Mesh(geo,woodAndStone);bench.name='Photographic hardwood seat and basalt supports';
  bench.castShadow=true;bench.receiveShadow=true;root.add(bench);
  const contact=ctx.shadowFloor;
  if(contact){
    const shadow=(sx,sz,sw,sd,y)=>{
      const m=ctx.plane(root,sx,y,sz,sw,sd,contact);m.rotation.x=-Math.PI/2;return m;
    };
    shadow(0,0,width*1.06,depth*1.7,.008);
    for(const sign of [-1,1])shadow(sign*width*.389,0,legWidth*1.65,depth*1.20,.010);
  }
  root.userData.benchDimensions={width,depth,height:totalHeight,seatThickness,legWidth};
  return root;
}
