import {loadGalleryImage} from './gallery-image.js';
import {artScreenSize} from './exhibition-world-layout';
export type ScreenArtwork = {id:string;title:string;artistName?:string;studentName?:string;url?:string;thumbnailUrl?:string;videoUrl?:string;width?:number;height?:number};
export type ArtScreenFrame = {index:number;overview:boolean};
export function createArtScreenPainter(canvas:HTMLCanvasElement,artworks:ScreenArtwork[],onPaint:(size:ReturnType<typeof artScreenSize>)=>void){
 const ctx=canvas.getContext('2d')!,images=new Map<string,HTMLImageElement>();let disposed=false,frame:ArtScreenFrame={index:0,overview:false};
 function image(work:ScreenArtwork){const source=work.thumbnailUrl||work.url;if(!source)return;let value=images.get(source);if(!value){value=new Image();images.set(source,value);if(images.size>40){const oldest=images.keys().next().value!;images.delete(oldest);}const done=()=>{if(!disposed)paint();};void loadGalleryImage([source,work.url],value).then(done,done);}return value;}
 function text(value:string,x:number,y:number,width:number,size:number,color='#40584b'){ctx.fillStyle=color;ctx.font=`500 ${size}px system-ui, sans-serif`;let label=value;while(label.length>1&&ctx.measureText(label).width>width)label=label.slice(0,-2)+'…';ctx.fillText(label,x,y);}
 function picture(work:ScreenArtwork,x:number,y:number,w:number,h:number){const value=image(work);if(value?.complete&&value.naturalWidth){const scale=Math.min(w/value.naturalWidth,h/value.naturalHeight),iw=value.naturalWidth*scale,ih=value.naturalHeight*scale;ctx.drawImage(value,x+(w-iw)/2,y+(h-ih)/2,iw,ih);}else{ctx.fillStyle='#e8eee7';ctx.fillRect(x,y,w,h);}}
 function paint(){if(disposed)return;const index=Math.min(frame.index,Math.max(0,artworks.length-1)),work=artworks[index],loaded=work?image(work):undefined,size=artScreenSize(loaded?.naturalWidth||work?.width,loaded?.naturalHeight||work?.height,frame.overview),scale=200;const width=Math.round(size.imageWidth*scale),height=Math.round(size.surfaceHeight*scale);if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}ctx.fillStyle='#fffefb';ctx.fillRect(0,0,width,height);
  if(!work)text('OUR LITTLE GALLERY',35,height/2,width-70,30);
  else if(frame.overview){const batch=artworks.slice(Math.floor(index/25)*25,Math.floor(index/25)*25+25),columns=Math.min(5,batch.length),rows=Math.ceil(batch.length/columns),gap=18,cellW=(width-40-(columns-1)*gap)/columns,cellH=(height-40-(rows-1)*gap)/rows;batch.forEach((art,i)=>{const x=20+(i%columns)*(cellW+gap),y=20+Math.floor(i/columns)*(cellH+gap);picture(art,x,y,cellW,cellH-28);text(art.title,x,y+cellH-7,cellW,17);});}
  else{const photoHeight=Math.round(size.imageHeight*scale);picture(work,0,0,width,photoHeight);text(work.title,10,photoHeight+32,width-20,24);text(work.artistName||work.studentName||'',10,photoHeight+63,width-85,19,'#7c857a');text(`${index+1}/${artworks.length}`,Math.max(10,width-70),photoHeight+63,65,17,'#7c857a');}onPaint(size);
 }
 return{show(next:ArtScreenFrame){frame=next;paint();},dispose(){disposed=true;images.clear();}};
}
