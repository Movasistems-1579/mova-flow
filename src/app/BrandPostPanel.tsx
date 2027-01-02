import {useEffect,useRef,useState} from 'react'
import '@fontsource/montserrat/latin-500.css'
import '@fontsource/montserrat/latin-ext-500.css'
import '@fontsource/montserrat/latin-700.css'
import '@fontsource/montserrat/latin-ext-700.css'
import {BRANDS,FORMATS,applyBrandPreset,importPost,newPost,portfolioPost,signaturePost,parseCaption,validatePost,type BrandId,type BrandPost,type Layout,type PostFormat} from '../features/brandPost/brandPost'
import {listHandoffs} from '../features/brandPost/cerebroHandoff'
import {animatePost} from '../features/brandPost/postMotion'
import {renderBrandPost,type Photo} from '../features/brandPost/renderPost'
import {canvasBlob,download,importImage,loadImage} from '../features/creativeStudio/creativeExport'
import './brandPost.css'
export function BrandPostPanel({workspaceId,readOnly=false,initialPost}:{workspaceId:string;readOnly?:boolean;initialPost?:BrandPost}){
 const [brand,setBrand]=useState<BrandId>(initialPost?.brand||'mova')
 const [drafts,setDrafts]=useState(()=>({...{mova:newPost('mova'),movescolar:signaturePost()},...(initialPost?{[initialPost.brand]:initialPost}:{})}))
 const p=drafts[brand]
 const [photos,setPhotos]=useState<Partial<Record<BrandId,Photo>>>({})
 const [source,setSource]=useState<Photo['source']|''>('')
 const [brief,setBrief]=useState('')
 const [reviewed,setReviewed]=useState(false)
 const [busy,setBusy]=useState(false)
 const [rendering,setRendering]=useState(true)
 const [errors,setErrors]=useState<string[]>([])
 const [note,setNote]=useState('')
 const preview=useRef<HTMLCanvasElement>(null)
 const last=useRef<HTMLCanvasElement|null>(null)
 const revision=useRef(0);const alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;revision.current++}},[])
 useEffect(()=>{
   const id=++revision.current;setRendering(true);last.current=null;setErrors([])
   void renderBrandPost(p,photos[brand]).then(r=>{if(!alive.current||id!==revision.current)return;
    const c=preview.current;if(c){c.width=r.canvas.width;c.height=r.canvas.height;c.getContext('2d')?.drawImage(r.canvas,0,0);}
    last.current=r.canvas;setErrors([...new Set(r.errors)]);setRendering(false);
   }).catch(e=>{if(alive.current&&id===revision.current){setErrors([e instanceof Error?e.message:'Falha na prévia.']);setRendering(false)}})
 },[p,photos,brand])
 const warnings=[...validatePost(p),...errors];
 function change(patch:Partial<BrandPost>){if(readOnly)return;setReviewed(false);setDrafts(v=>({...v,[brand]:{...v[brand],...patch}}))}
 function switchBrand(v:BrandId){if(readOnly||busy)return;setBrand(v);setSource('');setBrief('');setReviewed(false);setNote('Marca trocada. Rascunho anterior preservado nesta sessão.')}
 function applyCaption(raw:string){if(readOnly)return;const r=parseCaption(raw);change({...r.title?{title:r.title}:{},caption:r.caption});setNote('Texto importado. Edite a chamada e os destaques antes de exportar.')}
 async function loadPhoto(f?:File){if(!f||readOnly||busy||!source)return;const selected=brand,actualSource=source;setBusy(true);try{const local=await importImage(f);const img=await loadImage(local);if(!alive.current)return;setPhotos(v=>({...v,[selected]:{image:img,source:actualSource}}));setReviewed(false);setNote('Imagem inserida localmente. Nada enviado à IA.')}catch(e){setNote(String(e))}finally{if(alive.current)setBusy(false)}}
 async function exportPNG(){if(readOnly||rendering||busy||!reviewed||warnings.length||!last.current)return;const image=last.current;setBusy(true);try{const data=await canvasBlob(image,'image/png');if(alive.current)download(data,brand+'-post-'+p.format+'.png');setNote('PNG pronto. Publicação continua manual.')}catch(e){setNote(String(e))}finally{if(alive.current)setBusy(false)}}
 async function exportMotion(){if(readOnly||rendering||busy||!reviewed||warnings.length||!last.current)return;setBusy(true);const frame=last.current;const b=brand;try{const result=await animatePost(frame,p.theme==='dark',v=>{if(alive.current)setNote('Gravando animação: '+Math.round(v*100)+'%')},p.brand==='movescolar'&&p.layout==='vitrine'&&p.theme==='light');if(alive.current){download(result.blob,b+'-post-animado.'+result.ext);setNote('Vídeo animado salvo, sem áudio. Nenhuma publicação.')}}catch(e){if(alive.current)setNote(String(e))}finally{if(alive.current)setBusy(false)}}
 const pass=!readOnly&&!busy&&!rendering&&reviewed&&!warnings.length
 const cta=BRANDS[brand].handle
 const saved=readOnly?[]:listHandoffs(window.localStorage,workspaceId)
 function openSaved(id:string){const item=saved.find(x=>x.id===id);if(!item||busy||readOnly)return;setBrand(item.post.brand);setDrafts(v=>({...v,[item.post.brand]:item.post}));setPhotos(v=>({...v,[item.post.brand]:undefined}));setReviewed(false);setNote('Rascunho original do Cérebro carregado. Revise antes de exportar.')}
 return <div className="brand-post" data-workspace={workspaceId}>
 <header className="bp-head"><div><span>FLOW STUDIO / DESIGN EDITORIAL</span><h2>Posts institucionais.</h2><p>Artes completas com a identidade da empresa. Escolha o modelo, edite o texto e baixe a imagem.</p></div><a className="bp-link" href="https://mova-cerebro-homologacao.sistemasmova.workers.dev/" target="_blank" rel="noopener noreferrer">Abrir MOVA Cérebro ↗</a></header>
 <div className="bp-workbench">
 <section id="bp-controls" className="bp-controls" aria-label="Configurações da arte">
 {saved.length>0&&<label>Rascunhos recebidos do Cérebro<select aria-label="Rascunhos recebidos do Cérebro" disabled={busy} value="" onChange={e=>openSaved(e.target.value)}><option value="">Abrir um rascunho salvo</option>{saved.map(r=><option key={r.id} value={r.id}>{BRANDS[r.post.brand].name} · {r.post.title}</option>)}</select></label>}
 <div className="bp-steps"><span>01</span><h3>Marca e formato</h3></div>
 <div className="bp-brand-select">{(['mova','movescolar'] as const).map(b=><button key={b} disabled={readOnly||busy} className={b===brand?'bp-selected':''} aria-pressed={b===brand} onClick={()=>switchBrand(b)}>{BRANDS[b].name}</button>)}</div>
 <div className="bp-row"><label>Formato<select aria-label="Formato" value={p.format} disabled={readOnly} onChange={e=>change({format:e.target.value as PostFormat})}>{Object.keys(FORMATS).map(f=><option key={f} value={f}>{f==='feed'?'Feed · 4:5':f==='square'?'Quadrado · 1:1':'Stories · 9:16'}</option>)}</select></label><label>Estilo<select aria-label="Estilo" value={p.theme} disabled={readOnly} onChange={e=>change({theme:e.target.value as BrandPost['theme']})}><option value="dark">Escuro premium</option><option value="light">Claro editorial</option></select></label></div>
 {brand==='movescolar'&&<button className="bp-portfolio bp-signature-preset" disabled={readOnly||busy} onClick={()=>{change(applyBrandPreset(p,signaturePost()));setNote('Assinatura institucional aplicada. Não usa fotografia.')}}><small>ASSINATURA INSTITUCIONAL</small><strong>Marca em destaque</strong><span>Bege, laranja, geometria autoral · sem foto ↗</span></button>}{brand==='movescolar'&&<button className="bp-portfolio" disabled={readOnly||busy} onClick={()=>{change(applyBrandPreset(p,portfolioPost()));setNote('Modelo editorial de portfólio aplicado. Escolha sua foto autorizada e personalize o texto.')}}><small>ASSINATURA MOVESCOLAR</small><strong>Portfólio autoral</strong><span>Foto em destaque, fundo areia e logo laranja ↗</span></button>}<div className="bp-models">{([['editorial','Benefícios','4 destaques'],['manifesto','Manifesto','Frase principal'],['vitrine','Vitrine','Com foto'],['signature','Assinatura','Sem foto']] as const).map(([id,n,d])=><button key={id} disabled={readOnly} aria-pressed={p.layout===id} className={'bp-model '+(p.layout===id?'bp-selected':'')} onClick={()=>id==='signature'&&brand==='movescolar'?change(applyBrandPreset(p,signaturePost())):change({layout:id as Layout})}><span className={'bp-mini bp-'+id}><i/><i/><i/><i/></span><b>{n}</b><small>{d}</small></button>)}</div>
 <div className="bp-steps"><span>02</span><h3>Texto do post</h3></div>
 <details className="bp-import"><summary>Importar legenda do Cérebro</summary><p>Copie o rascunho de IA real ou escolha o TXT baixado. O título e a legenda entram aqui, sem enviar informações a outro servidor.</p><textarea aria-label="Texto do Cérebro" value={brief} maxLength={3500} disabled={readOnly} onChange={e=>setBrief(e.target.value)}/><button className="btn" disabled={readOnly||!brief.trim()} onClick={()=>applyCaption(brief)}>Usar texto copiado</button><label className="bp-file">Selecionar TXT <input type="file" accept=".txt,text/plain" disabled={readOnly} onChange={async e=>{const f=e.target.files?.[0];e.target.value='';if(f&&f.size<=20000)applyCaption(await f.text());else if(f)setNote('Arquivo grande demais.')}}/></label></details>
 <label>Tema<input value={p.kicker} maxLength={60} disabled={readOnly} onChange={e=>change({kicker:e.target.value})}/></label>
 <label>Chamada principal<input value={p.title} maxLength={75} disabled={readOnly} onChange={e=>change({title:e.target.value})}/></label>
 <label>Destaque<input value={p.accent} maxLength={75} disabled={readOnly} onChange={e=>change({accent:e.target.value})}/></label>
 <label>Subtítulo<textarea aria-label="Subtítulo" value={p.subtitle} maxLength={190} rows={3} disabled={readOnly} onChange={e=>change({subtitle:e.target.value})}/></label>
 {p.layout==='editorial'&&<div className="bp-benefits">{p.cards.map((card,i)=><fieldset key={i}><legend>Destaque {i+1}</legend><label>Título<input aria-label={'Título destaque '+(i+1)} value={card.title} maxLength={30} disabled={readOnly} onChange={e=>change({cards:p.cards.map((c,j)=>j===i?{...c,title:e.target.value}:c)})}/></label><label>Descrição<input aria-label={'Descrição destaque '+(i+1)} value={card.body} maxLength={75} disabled={readOnly} onChange={e=>change({cards:p.cards.map((c,j)=>j===i?{...c,body:e.target.value}:c)})}/></label></fieldset>)}</div>}
 {p.layout==='vitrine'&&<div className="bp-photo"><label>Origem da imagem<select aria-label="Origem da imagem" value={source} disabled={readOnly||busy} onChange={e=>setSource(e.target.value as Photo['source']|'')}><option value="">Escolha a origem</option><option value="real">Foto real autorizada para divulgação</option><option value="ai">Imagem conceitual gerada por IA</option></select></label><label className="bp-file">Escolher imagem<input type="file" accept="image/png,image/jpeg,image/webp" disabled={readOnly||!source||busy} onChange={e=>{const f=e.target.files?.[0];e.target.value='';void loadPhoto(f)}}/></label>{photos[brand]&&<small>Imagem atual: {photos[brand]?.source==='ai'?'conceito IA (selo obrigatório)':'foto real autorizada'}</small>}</div>}
 <label>Chamada para ação<input value={p.cta} maxLength={70} disabled={readOnly} onChange={e=>change({cta:e.target.value})}/></label><small>Perfil oficial: {cta}</small>
 <div className="bp-steps"><span>03</span><h3>Legenda</h3></div><textarea aria-label="Legenda para Instagram" value={p.caption} maxLength={2500} rows={5} disabled={readOnly} onChange={e=>change({caption:e.target.value})}/>
 <a className="bp-jump" href="#bp-output">Ver prévia ↑</a><div className="bp-backup"><button className="btn" disabled={readOnly} onClick={()=>download(new Blob([JSON.stringify(p,null,2)],{type:'application/json'}),brand+'-post-editavel.json')}>Salvar projeto editável</button><label className="bp-file">Abrir projeto <input type="file" accept=".json,application/json" disabled={readOnly} onChange={async e=>{const f=e.target.files?.[0];e.target.value='';if(!f)return;const v=f.size<=20000?importPost(await f.text(),brand):null;if(v){change(v);setNote('Projeto carregado. Fotos não fazem parte do JSON.')}else setNote('Projeto incompatível com a marca ou formato.')}}/></label></div>
 </section>
 <section id="bp-output" className="bp-output" aria-label="Prévia e download"><div className="bp-preview-head"><span>PRÉVIA DA ARTE</span><small>{FORMATS[p.format].join(' × ')} px</small></div>{p.format==='story'&&<small className="bp-safe-zone">Área segura: 285 px livres no topo e no rodapé, também no PNG e vídeo.</small>}<canvas ref={preview} aria-label="Prévia do post em alta resolução"/>
 <div className="bp-review">{warnings.length>0&&<div className="bp-warning" role="status">{warnings.map((w,i)=><div key={i}>{w}</div>)}</div>}
 <label className="bp-confirm"><input type="checkbox" disabled={readOnly||rendering||warnings.length>0} checked={reviewed} onChange={e=>setReviewed(e.target.checked)}/> Revisei texto, informações e permissões da imagem.</label><div className="bp-actions"><button className="btn btn-dark" disabled={!pass} onClick={()=>void exportPNG()}>{rendering?'Preparando prévia…':'Baixar arte PNG'}</button><button className="btn" disabled={!pass||!p.caption.trim()} onClick={()=>download(new Blob([p.caption+'\n\n'+p.handle+(photos[brand]?.source==='ai'&&p.layout==='vitrine'?'\nImagem conceitual gerada por IA.':'')],{type:'text/plain;charset=utf-8'}),brand+'-legenda.txt')}>Baixar legenda</button><button className="btn bp-motion" disabled={!pass} onClick={()=>void exportMotion()}>Baixar vídeo animado · 6 s</button></div><p role="status">{note}</p><a className="bp-jump" href="#bp-controls">Editar conteúdo ↓</a><small>Sem envio, custo ou publicação automática. O post é um rascunho até sua revisão.</small></div>
 </section>
 </div>
 </div>
}
