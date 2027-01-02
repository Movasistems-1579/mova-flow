import {BRANDS,fitText,postDimensions,storyContentRect,type BrandPost} from './brandPost'
import {loadImage} from '../creativeStudio/creativeExport'
type G=CanvasRenderingContext2D
export type Photo={image:HTMLImageElement;source:'real'|'ai'}
function box(g:G,x:number,y:number,w:number,h:number,r:number,fill:string,stroke?:string){
 g.beginPath();g.roundRect(x,y,w,h,r);g.fillStyle=fill;g.fill();if(stroke){g.strokeStyle=stroke;g.lineWidth=1.5;g.stroke()}
}
function line(g:G,x:number,y:number,w:number,color:string){g.fillStyle=color;g.fillRect(x,y,w,1.5)}
function fitImage(g:G,img:HTMLImageElement,x:number,y:number,w:number,h:number,cover=false){const k=(cover?Math.max:Math.min)(w/img.naturalWidth,h/img.naturalHeight),dw=img.naturalWidth*k,dh=img.naturalHeight*k;g.save();g.beginPath();g.rect(x,y,w,h);g.clip();g.drawImage(img,x+(w-dw)/2,y+(h-dh)/2,dw,dh);g.restore()}
function text(g:G,s:string,x:number,y:number,w:number,max:number,min:number,rows:number,color:string,weight=500){
 const font=(size:number)=>weight+' '+size+'px Montserrat, Arial, sans-serif';
 const t=fitText(s,max,min,2,(v,n)=>{g.font=font(n);return g.measureText(v).width},w,rows);
 if(t.overflow)return {height:0,overflow:true};
 g.fillStyle=color;g.font=font(t.size);g.textBaseline='top';
 const lh=t.size*1.20;t.lines.forEach((l,i)=>g.fillText(l,x,y+i*lh));
 return {height:t.lines.length*lh,overflow:false}
}
export async function renderBrandPost(p:BrandPost,photo?:Photo|null):Promise<{canvas:HTMLCanvasElement;errors:string[]}>{
 if(p.format==='story'){
   const result=await renderBrandPost({...p,format:'feed'},photo);
   const canvas=document.createElement('canvas');[canvas.width,canvas.height]=postDimensions('story');
   const ctx=canvas.getContext('2d');if(!ctx)throw Error('Canvas indisponível.');
   const rgb=result.canvas.getContext('2d')!.getImageData(0,0,1,1).data;
   ctx.fillStyle=`rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;ctx.fillRect(0,0,canvas.width,canvas.height);
   const r=storyContentRect();ctx.drawImage(result.canvas,r.x,r.y,r.width,r.height);
   return {canvas,errors:result.errors};
 }
 await document.fonts.load('700 64px Montserrat');await document.fonts.load('500 34px Montserrat');
 const canvas=document.createElement('canvas');const [W,H]=postDimensions(p.format);canvas.width=W;canvas.height=H;
 const context=canvas.getContext('2d');if(!context)throw Error('Canvas indisponível.');const g:G=context;
 const brand=BRANDS[p.brand],dark=p.theme==='dark',bg=dark?'#111312':'#F6F3ED',fg=dark?'#F9F9F6':'#141614',sub=dark?'#CCCFC7':'#525650',rule=dark?'#454844':'#CECEC7',card=dark?'#1D201E':'#FFFDF8';
 const accent=dark?brand.accent:p.brand==='mova'?'#836033':'#AD4210';
 const m=70,w=W-2*m,errors:string[]=[];
 function t(s:string,x:number,y:number,width:number,max:number,min:number,rows:number,color:string,weight=500){const r=text(g,s,x,y,width,max,min,rows,color,weight);if(r.overflow)errors.push('Texto longo demais para o espaço: '+s.slice(0,30));return r.height}
 g.fillStyle=bg;g.fillRect(0,0,W,H);
 // An editorial grid: generous negative space, deliberate typography, real brand assets.
 line(g,m,62,w,rule);t(brand.name,m,91,w-158,32,27,1,fg,700);t(p.kicker,m,139,w-158,20,18,1,accent,600);
 const logo=await loadImage(import.meta.env.BASE_URL+brand.logo);
 box(g,W-m-140,83,140,140,22,'#FFFFFF');fitImage(g,logo,W-m-123,100,106,106);
 // The dedicated MOVESCOLAR photo-led edition uses warm brand stationery, white space and a restrained type hierarchy.
 if(p.brand==='movescolar'&&p.layout==='vitrine'&&p.theme==='light'){
   const paper='#F3EFE9',ink='#231F1D',muted='#78736E',orange='#F57723';
   g.fillStyle=paper;g.fillRect(0,0,W,H);
   const edge=60,inner=W-edge*2;
   line(g,edge,49,inner,'#CFCCC6');
   t('MOVESCOLAR',edge,73,inner-125,30,26,1,ink,700);
   t(p.kicker,edge,117,inner-125,20,16,1,muted,500);
   fitImage(g,logo,W-edge-93,66,84,84);
   const start=176,ph=H===1080?560:H===1920?1190:770;
   if(photo){fitImage(g,photo.image,edge,start,inner,ph,true);
     if(photo.source==='ai'){g.fillStyle='#222';g.fillRect(edge,start+ph-47,inner,47);t('IMAGEM CONCEITUAL · GERADA POR IA',edge+14,start+ph-35,inner-28,20,17,1,'#FFF',700)}
   }else{box(g,edge,start,inner,ph,3,'#E7E0D8');t('Escolha a fotografia do projeto.',edge+40,start+ph/2-16,inner-80,34,28,2,muted);errors.push('Selecione uma foto real autorizada ou imagem conceitual.')}
   const y=start+ph+36;g.fillStyle=orange;g.fillRect(edge,y+4,7,82);
   let x=edge+26, dy=t(p.title,x,y,inner-26,H===1080?46:51,35,1,ink,600);
   if(p.accent)dy+=t(p.accent,x,y+dy+2,inner-26,32,24,1,ink,500);
   const sy=y+dy+12;const sh=t(p.subtitle,x,sy,inner-26,26,21,2,muted,500);
   const foot=H-70;if(sy+sh>foot-28)errors.push('Reduza a legenda da foto ou escolha um formato maior.');
   line(g,edge,foot-8,inner,'#CFCCC6');t(p.cta,edge,foot+11,inner-300,18,14,1,ink,700);t(p.handle,W-edge-290,foot+11,290,18,14,1,muted,500);
   return {canvas,errors};
 }
 // Signature: original geometric graphic, intentionally not an image of a real product.
 if(p.layout==='signature'){
   const isM=p.brand==='movescolar',paper=dark?'#23211E':'#F3EFE9',ink=dark?'#F6F2EC':'#231F1D',dim=dark?'#BFB6AA':'#78736E',edge=60,inner=W-2*edge;
   const ac=isM?'#F57723':dark?'#D9AE71':'#836033',hair=dark?'#655C52':'#CFCAC2';
   g.fillStyle=paper;g.fillRect(0,0,W,H);line(g,edge,49,inner,hair);
   t(brand.name,edge,78,inner-140,32,26,1,ink,700);
   t(p.kicker,edge,127,inner-140,20,16,1,dim,500);
   if(!isM||dark)box(g,W-edge-105,67,105,105,13,'#fff');
   fitImage(g,logo,W-edge-94,77,83,83);
   const y=H===1080?203:H===1920?280:205;
   const h1=t(p.title,edge,y,inner,H===1080?66:86,44,2,ink,700);
   const h2=t(p.accent,edge,y+h1+4,inner,H===1080?64:83,44,2,ac,700);
   const sy=y+h1+h2+22;const sh=t(p.subtitle,edge,sy,inner,30,23,2,dim,500);
   const start=H===1080?440:H===1920?740:565,gh=H===1080?437:H===1920?940:570;
   if(sy+sh>start-24)errors.push('Reduza a mensagem para valorizar a composição.');
   // Abstract planes and measured lines, cut from the same understated brand palette.
   box(g,edge,start,inner,gh,0,dark?'#2D2925':'#ECE7DE');
   g.save();g.translate(edge,start);g.scale(inner/960,gh/570);g.lineWidth=1;g.strokeStyle=dark?'#4A4139':'#D8D1C5';
   for(let i=80;i<960;i+=80){g.beginPath();g.moveTo(i,0);g.lineTo(i,570);g.stroke()}
   for(let i=70;i<570;i+=70){g.beginPath();g.moveTo(0,i);g.lineTo(960,i);g.stroke()}
   const poly=(pts:number[][],color:string)=>{g.beginPath();pts.forEach(([a,b],i)=>i?g.lineTo(a,b):g.moveTo(a,b));g.closePath();g.fillStyle=color;g.fill()};
   // An architectural assemblage, without an implied product specification.
   poly([[164,414],[475,236],[790,414],[480,534]],dark?'#372F28':'#DED5C7');
   poly([[255,180],[460,60],[460,398],[255,518]],dark?'#B0A28F':'#C5AA8A');
   poly([[255,180],[460,60],[519,94],[314,214]],dark?'#D8C4AA':'#E1CDB3');
   poly([[314,214],[519,94],[519,432],[314,552]],ac);
   poly([[520,94],[735,218],[735,456],[520,332]],dark?'#514940':'#D4C2AA');
   poly([[520,94],[735,218],[796,183],[581,59]],dark?'#81756A':'#EEE1CB');
   poly([[735,218],[796,183],[796,421],[735,456]],dark?'#786A5D':'#AA8E71');
   poly([[460,398],[520,432],[735,308],[675,274]],dark?'#D1C3AC':'#39342F');
   g.globalAlpha=.8;g.strokeStyle=dark?'#D2BA9A':'#8E8477';g.setLineDash([4,6]);
   g.beginPath();g.moveTo(134,70);g.lineTo(134,520);g.lineTo(828,520);g.lineTo(828,70);g.stroke();g.setLineDash([]);g.globalAlpha=1;
   g.restore();t(isM?'FORMA / MATÉRIA / MEDIDA':'FORMA / TECNOLOGIA / CONEXÃO',edge+20,start+gh-41,inner-40,17,14,1,dark?'#DBD3C8':'#6F655A',600);
   const foot=H-148;
   line(g,edge,foot,inner,hair);t(p.cta,edge,foot+26,inner,26,20,1,ink,700);
   t(p.handle,edge,foot+70,inner-190,23,18,1,ac,600);
   t(isM?'ARACAJU · SE':'MOVA SISTEMAS',W-edge-190,foot+73,190,19,15,1,dim,500);
   return{canvas,errors};
 }
 const top=H===1080?220:H===1920?342:250;
 const foot=H-158;
 if(p.layout==='editorial'){
  const titleY=top,subtitleY=top+(H===1080?178:225);
  let y=titleY;
  y+=t(p.title,m,y,w,H===1080?64:86,H===1080?44:52,2,fg,700);
  y+=t(p.accent,m,y+5,w,H===1080?62:82,H===1080?42:50,2,accent,700);
  if(y>subtitleY-16)errors.push('Reduza a chamada principal ou o destaque.');
  t(p.subtitle,m,subtitleY,w,35,28,3,sub,500);
  const cardY=H===1080?545:H===1920?1000:690;
  line(g,m,cardY-30,w,rule);
  const gap=18,cw=(w-gap)/2,ch=(foot-cardY-45-gap)/2;
  p.cards.forEach((c,i)=>{const x=m+(i%2)*(cw+gap),y=cardY+Math.floor(i/2)*(ch+gap);
    box(g,x,y,cw,ch,18,card,rule);t('0'+(i+1),x+23,y+18,cw-46,20,18,1,accent,600);
    const cy=y+49;const th=t(c.title,x+23,cy,cw-46,27,20,1,fg,700);
    t(c.body,x+23,cy+th+6,cw-46,23,17,Math.max(1,Math.floor((ch-49-th-16)/24)),sub,500);
  })
 }else if(p.layout==='manifesto'){
  const y=top+(H===1920?160:40);
  const main=t(p.title,m,y,w,118,66,2,fg,700);
  const a=t(p.accent,m,y+main+16,w,103,54,2,accent,700);
  const sy=y+main+a+62;const h=t(p.subtitle,m,sy,w,42,30,4,sub);
  if(sy+h>foot-42)errors.push('Reduza o texto do manifesto.');
  // Thin geometry accent intentionally stays below the copy.
  if(sy+h<foot-95){g.fillStyle=accent;g.fillRect(m,foot-65,120,8);line(g,m+140,foot-61,w-140,rule)}
 }else{
  const photoTop=H===1080?215:240,photoH=H===1080?350:H===1920?845:550;
  if(!photo){box(g,m,photoTop,w,photoH,16,card,rule);t('Adicione a imagem do seu projeto.',m+32,photoTop+photoH/2-18,w-64,32,25,2,sub);errors.push('Selecione uma foto real autorizada ou imagem conceitual.')}
  else {fitImage(g,photo.image,m,photoTop,w,photoH,true);
   if(photo.source==='ai'){g.fillStyle='#111312';g.fillRect(m,photoTop+photoH-48,w,48);t('IMAGEM CONCEITUAL · GERADA POR IA',m+14,photoTop+photoH-35,w-28,20,17,1,'#FFFFFF',700)}}
  const y=photoTop+photoH+36;let dy=t(p.title,m,y,w,60,40,2,fg,700);dy+=t(p.accent,m,y+dy+2,w,56,38,2,accent,700);
  const sh=t(p.subtitle,m,y+dy+18,w,30,23,3,sub);if(y+dy+18+sh>foot-20)errors.push('Reduza o texto ou escolha outro formato.');
 }
 line(g,m,foot,w,rule);t(p.cta,m,foot+29,w,26,20,1,fg,700);t(p.handle,m,foot+71,w-130,24,20,1,accent,500);t('MOVA / 01',W-m-126,foot+76,126,17,14,1,sub,500);
 return {canvas,errors}
}
