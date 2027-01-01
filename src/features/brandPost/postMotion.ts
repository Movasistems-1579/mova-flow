/** Motion editorial local, sem áudio, sem envio de fotos ou chamadas pagas. */
const starts=[0,.35,1.1,2.0] as const
export function postRevealAt(t:number):number[]{
 return starts.map(start=>{const x=Math.max(0,Math.min(1,(t-start)/.55));return x*x*(3-2*x)})
}
export async function animatePost(source:HTMLCanvasElement,dark:boolean,onProgress?:(p:number)=>void,portfolio=false):Promise<{blob:Blob;ext:string}>{
 const OPTIONS=[['video/mp4;codecs=avc1','mp4'],['video/mp4','mp4'],['video/webm;codecs=vp9','webm'],['video/webm','webm']] as const;
 const option=typeof MediaRecorder!=='undefined'?OPTIONS.find(([mime])=>MediaRecorder.isTypeSupported(mime)):null;
 if(!option||!source.captureStream)throw Error('Gravação indisponível neste navegador. Baixe o PNG ou use um navegador atualizado.');
 const [mime,ext]=option,canvas=document.createElement('canvas');canvas.width=720;canvas.height=Math.round(source.height*720/source.width/2)*2;
 const g=canvas.getContext('2d');if(!g)throw Error('Não foi possível criar o vídeo.');
 const c=g,w=canvas.width,h=canvas.height,stream=canvas.captureStream(30);
 const rec=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:2800000}),chunks:Blob[]=[];
 const done=new Promise<void>((res,rej)=>{rec.onstop=()=>res();rec.onerror=()=>rej(Error('Falha na gravação.'));});
 void done.catch(()=>{});
 rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)}
 const draw=(sec:number)=>{c.fillStyle=dark?'#111312':'#F6F3ED';c.fillRect(0,0,w,h);const boundaries=portfolio?[0,176/source.height,(176+(source.height===1080?560:source.height===1920?1190:770))/source.height,(source.height-78)/source.height,1]:[0,.18,.50,.86,1];
  postRevealAt(sec).forEach((a,i)=>{const sy=Math.round(source.height*boundaries[i]),ey=Math.round(source.height*boundaries[i+1]);const dy=Math.round(h*boundaries[i]),de=Math.round(h*boundaries[i+1]);c.globalAlpha=a;c.drawImage(source,0,sy,source.width,ey-sy,0,dy,w,de-dy);});c.globalAlpha=1;};
 let tick=0,timer=0;try{draw(0);rec.start(250);const started=performance.now();await new Promise<void>((res,rej)=>{timer=window.setTimeout(()=>rej(Error('Mantenha a aba aberta durante a gravação.')),15000);const frame=()=>{const t=(performance.now()-started)/1000;draw(Math.min(6,t));onProgress?.(Math.min(1,t/6));if(t>=6)res();else tick=requestAnimationFrame(frame)};tick=requestAnimationFrame(frame)});rec.stop();await done;const blob=new Blob(chunks,{type:mime.split(';')[0]});if(blob.size<100)throw Error('O vídeo não foi gravado.');return{blob,ext};
 }finally{cancelAnimationFrame(tick);clearTimeout(timer);if(rec.state!=='inactive')rec.stop();stream.getTracks().forEach(t=>t.stop())}
}
