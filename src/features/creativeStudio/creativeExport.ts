import {makeImagePdf,type Brand,type CreativeProject} from './creativeStudio'
import {MOVESCOLAR_LOGO_DATA_URL} from '../photoEditor/movescolarLogo'
export function brandLogo(brand:Brand){return brand.logo || (/movescolar/i.test(brand.name)?MOVESCOLAR_LOGO_DATA_URL:'')}
export function loadImage(src:string):Promise<HTMLImageElement>{return new Promise((res,rej)=>{const img=new Image();img.onload=()=>res(img);img.onerror=()=>rej(new Error('Não foi possível abrir a imagem.'));img.src=src})}
export async function importImage(file:File,logo=false):Promise<string>{
 if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>20*1024*1024)throw new Error('Escolha JPG, PNG ou WebP de até 20 MB.')
 const url=URL.createObjectURL(file)
 try{const img=await loadImage(url);const ratio=Math.min(1,(logo?480:1400)/Math.max(img.naturalWidth,img.naturalHeight));const c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.naturalWidth*ratio));c.height=Math.max(1,Math.round(img.naturalHeight*ratio));const g=c.getContext('2d');if(!g)throw new Error('Canvas indisponível.');g.drawImage(img,0,0,c.width,c.height);return c.toDataURL(logo?'image/png':'image/jpeg',.78)}finally{URL.revokeObjectURL(url)}
}
function fit(g:CanvasRenderingContext2D,img:HTMLImageElement,x:number,y:number,w:number,h:number,cover=false){
 const ratio=(cover?Math.max:Math.min)(w/img.naturalWidth,h/img.naturalHeight);const dw=img.naturalWidth*ratio,dh=img.naturalHeight*ratio;g.save();g.beginPath();g.rect(x,y,w,h);g.clip();g.drawImage(img,x+(w-dw)/2,y+(h-dh)/2,dw,dh);g.restore()
}
function wrap(g:CanvasRenderingContext2D,text:string,x:number,y:number,width:number,line:number,max:number){
 let lines:string[]=[];let current=''
 for(const word of text.replace(/\n/g,' ').split(/\s+/)){const next=current?current+' '+word:word;if(g.measureText(next).width>width&&current){lines.push(current);current=word}else current=next}
 if(current)lines.push(current)
 lines=lines.slice(0,max);for(let i=0;i<lines.length;i++){let l=lines[i];while(g.measureText(l).width>width&&l.length>1)l=l.slice(0,-2)+'…';g.fillText(l,x,y+i*line)}
}
export async function renderCreative(p:CreativeProject,brand:Brand,w:number,h:number,mode:'catalog'|'campaign',photoOverride?:string){
 const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d');if(!g)throw new Error('Canvas indisponível.')
 const wide=w>h;const margin=Math.round(Math.min(w,h)*.055);const font=brand.font==='editorial'?'Georgia, serif':'Montserrat, Arial, sans-serif';const unit=Math.min(w,h)/1080
 const name=brand.name||'MOVA Studio'
 g.fillStyle='#f3efe9';g.fillRect(0,0,w,h);g.fillStyle=brand.color;g.fillRect(0,0,Math.max(8,margin/6),h)
 g.fillStyle='#202526';g.font=`700 ${Math.round(30*unit)}px Arial`;wrap(g,name.toUpperCase(),margin,margin+28*unit,w-margin*3,30*unit,1)
 const logo=brandLogo(brand);if(logo){const l=await loadImage(logo);fit(g,l,w-margin-100*unit,margin-12*unit,100*unit,100*unit)}
 g.fillStyle='#77756f';g.font=`${Math.round(17*unit)}px Arial`;g.fillText(mode==='catalog'?'APRESENTAÇÃO • MÓVEIS SOB MEDIDA':'MÓVEIS SOB MEDIDA',margin,margin+62*unit)
 const photo=photoOverride||p.result||p.design
 if(!photo)throw new Error('Adicione uma imagem do projeto ou do móvel entregue.')
 const img=await loadImage(photo)
 const y=margin+100*unit,ph=mode==='catalog'?h*.49:wide?h*.58:h*.66
 g.fillStyle='#e4e0d9';g.fillRect(margin,y,w-2*margin,ph)
 fit(g,img,margin,y,w-2*margin,ph,mode==='campaign')
 const textY=y+ph+48*unit;g.fillStyle='#242826';g.font=`600 ${Math.round(46*unit)}px ${font}`;wrap(g,p.title||'Projeto sob medida',margin,textY,w-2*margin,50*unit,1)
 g.font=`${Math.round(24*unit)}px Arial`;g.fillStyle='#62645f';wrap(g,[p.room,mode==='catalog'?p.dimensions:''].filter(Boolean).join(' • '),margin,textY+43*unit,w-2*margin,28*unit,1)
 if(mode==='catalog'){g.font=`${Math.round(22*unit)}px Arial`;wrap(g,p.description,margin,textY+85*unit,w-2*margin,30*unit,4);g.font=`${Math.round(20*unit)}px Arial`;g.fillText(p.client?'Cliente: '+p.client:'Apresentação visual',margin,h-margin)}
 else{g.font=`${Math.round(18*unit)}px Arial`;g.fillText('OFICINA CRIATIVA • MOVA FLOW STUDIO',margin,h-margin)}
 return c
}
export function canvasBlob(c:HTMLCanvasElement,type='image/png'):Promise<Blob>{return new Promise((res,rej)=>c.toBlob(b=>b?res(b):rej(new Error('Falha ao exportar imagem.')),type,.9))}
export async function catalogPdf(p:CreativeProject,brand:Brand){
 const c=await renderCreative(p,brand,1080,1528,'catalog');const jpg=new Uint8Array(await (await canvasBlob(c,'image/jpeg')).arrayBuffer());return new Blob([makeImagePdf(jpg,c.width,c.height)],{type:'application/pdf'})
}
export function download(blob:Blob,name:string){const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}
