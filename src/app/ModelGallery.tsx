import { useEffect, useRef, useState } from 'react'
import { STUDIO_TEMPLATES, STUDIO_FORMATS, projectFromTemplate, type StudioFormat, type StudioTemplate } from '../features/photoEditor/studioModel.ts'
import { drawStudio } from '../features/photoEditor/studioRender.ts'
import { MOVESCOLAR_LOGO_DATA_URL } from '../features/photoEditor/movescolarLogo.ts'
import '@fontsource/montserrat/latin-300.css'
import '@fontsource/montserrat/latin-400.css'
import '@fontsource/montserrat/latin-500.css'

/* Ilustrações editoriais sintéticas SOMENTE para a galeria; nunca entram
   no seu projeto, na foto do cliente nem nos arquivos de exportação. */
const illustrationA = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 520"><rect width="720" height="520" fill="#e0d9c9"/><path d="M0 390H720V520H0Z" fill="#b89a76"/><path d="M0 390L720 455M80 390L210 520M200 390L330 520M400 390L500 520M620 390L650 520" fill="none" stroke="#947e62" stroke-opacity=".22"/><rect x="54" y="38" width="294" height="342" fill="#34443a"/><rect x="62" y="48" width="132" height="174" fill="#566650"/><rect x="202" y="48" width="136" height="174" fill="#566650"/><path d="M62 238H338V368H62Z" fill="#c4a17b"/><path d="M62 281H338M62 325H338M196 238V368" stroke="#8f7459" stroke-width="2"/><rect x="414" y="50" width="252" height="122" rx="2" fill="#bc9c75"/><path d="M477 50V172M540 50V172M603 50V172" stroke="#917456" stroke-width="1.5"/><rect x="414" y="216" width="252" height="162" fill="#e8e0d0"/><path d="M414 216H666V226H414Z" fill="#6f6d60"/><path d="M497 226V378M581 226V378" stroke="#b2a899" stroke-width="2"/><path d="M423 316h13M505 316h13M589 316h13" stroke="#81786a" stroke-width="3"/><path d="M208 206h14M180 206h-14" stroke="#d2bd9f" stroke-width="3" stroke-linecap="round"/><path d="M457 197Q459 181 476 178Q492 185 491 197" stroke="#68685e" stroke-width="3" fill="none"/><path d="M0 0h720v520H0z" fill="none" stroke="#fff" stroke-opacity=".25"/></svg>`
const illustrationB = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 520"><rect width="720" height="520" fill="#f0e6d5"/><path d="M-30 420L750 30V540H-30Z" fill="#967456"/><path d="M-30 390L750 0M-30 425L750 35M-30 460L750 70M-30 495L750 105M-30 530L750 140M90 520L750 190M180 520L750 235M270 520L750 280" stroke="#644a36" stroke-opacity=".35" stroke-width="2"/><rect x="48" y="55" width="288" height="294" fill="#c8aa82"/><path d="M48 101H336M48 137H336M48 173H336M48 209H336M48 245H336M48 281H336M48 317H336" stroke="#a08363" stroke-width="1.2"/><rect x="87" y="198" width="211" height="20" rx="8" fill="#c3c6c2"/><rect x="83" y="193" width="213" height="8" rx="3" fill="#eff2ee"/></svg>`
function load(src:string){return new Promise<HTMLImageElement>((resolve,reject)=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=reject;i.src=src})}
let demoPromise:Promise<[HTMLImageElement,HTMLImageElement,HTMLImageElement]>|undefined
function demos(){return demoPromise??=Promise.all([load('data:image/svg+xml;charset=utf-8,'+encodeURIComponent(illustrationA)),load('data:image/svg+xml;charset=utf-8,'+encodeURIComponent(illustrationB)),load(MOVESCOLAR_LOGO_DATA_URL)])}
function TemplatePreview({template}:{template:StudioTemplate}){
 const ref=useRef<HTMLCanvasElement>(null)
 useEffect(()=>{let live=true;Promise.all([demos(),document.fonts.ready]).then(([[main,second,logo]])=>{if(live&&ref.current)drawStudio(ref.current,projectFromTemplate(template.id),{main,second},logo,{maxWidth:340})}).catch(()=>{if(live&&ref.current)drawStudio(ref.current,projectFromTemplate(template.id),{},null,{maxWidth:340})});return()=>{live=false}},[template])
 return <div className="studio-template-preview" aria-hidden="true"><canvas ref={ref}/><span>Exemplo ilustrativo</span></div>
}
export function ModelGallery({onOpenEditor}:{onOpenEditor:(format:StudioFormat,template?:string)=>void}){
 const [category,setCategory]=useState<'marcenaria'|'geral'>('marcenaria')
 const [q,setQ]=useState('')
 const models=STUDIO_TEMPLATES.filter(t=>(category==='marcenaria'?t.collection==='marcenaria':!t.collection)&&(!q.trim()||(t.name+' '+t.detail).toLocaleLowerCase('pt-BR').includes(q.trim().toLocaleLowerCase('pt-BR'))))
 function choose(t:StudioTemplate){
  let saved=false;try{saved=!!localStorage.getItem('mova-flow-photo-studio-dev-v1')}catch{}
  if(saved&&!window.confirm('Aplicar novo modelo? A imagem salva permanece, mas o layout e seus textos serão substituídos. Exporte a arte atual antes se quiser preservá-la.'))return
  onOpenEditor(t.format,t.id)
 }
 return <section className="studio-gallery" aria-label="Galeria de modelos">
  <header className="studio-gallery-head"><div><p className="eyebrow">CURADORIA DO STUDIO / 01</p><h2>Projetados para<br/><em>a sua marcenaria.</em></h2><p>Comece por uma composição pronta. Troque imagens, cores, textos e medidas de elementos no editor e mantenha a sua identidade.</p></div><div className="studio-gallery-edition"><span>COLEÇÃO</span><strong>06</strong><span>LAYOUTS EDITÁVEIS</span></div></header>
  <div className="studio-gallery-toolbar"><div className="studio-gallery-tabs" aria-label="Categorias"><button aria-pressed={category==='marcenaria'} className={category==='marcenaria'?'active':''} onClick={()=>{setCategory('marcenaria');setQ('')}}>Marcenaria</button><button aria-pressed={category==='geral'} className={category==='geral'?'active':''} onClick={()=>{setCategory('geral');setQ('')}}>Outros modelos</button></div><input aria-label="Buscar modelo" placeholder="Buscar modelo..." value={q} onChange={e=>setQ(e.target.value)}/></div>
  <div className="studio-gallery-grid">{models.map((t,i)=><article className="studio-gallery-card" key={t.id}><TemplatePreview template={t}/><div className="studio-gallery-card-body"><span className="studio-tool-index">{String(i+1).padStart(2,'0')} / {STUDIO_FORMATS[t.format].width} × {STUDIO_FORMATS[t.format].height}</span><h3>{t.name}</h3><p>{t.detail}</p><button onClick={()=>choose(t)} className="studio-gallery-use">Usar modelo <span>↗</span></button></div></article>)}</div>
  {!models.length&&<p className="empty">Nenhum modelo corresponde à busca.</p>}
 </section>
}
