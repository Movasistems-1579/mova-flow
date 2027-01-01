import {importPost,newPost,signaturePost,type BrandId,type BrandPost} from './brandPost'
export const CEREBRO_ORIGIN='https://mova-cerebro-homologacao.sistemasmova.workers.dev'
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
type Transfer={type:'mova.flow.draft.v1';nonce:string;brand:BrandId;title:string;caption:string}
export type SavedHandoff={id:string;post:BrandPost}
type Store=Pick<Storage,'getItem'|'setItem'|'key'|'length'>
const isText=(x:unknown,max:number):x is string=>typeof x==='string'&&x.length<=max&&x.trim().length>0&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(x)
export function readHandoff(data:unknown,nonce:string):Transfer|null{
 if(!uuid.test(nonce)||!data||typeof data!=='object'||Array.isArray(data))return null
 const v=data as Record<string,unknown>
 if(Object.keys(v).sort().join(',')!=='brand,caption,nonce,title,type'||v.type!=='mova.flow.draft.v1'||v.nonce!==nonce||(v.brand!=='mova'&&v.brand!=='movescolar')||!isText(v.title,75)||!isText(v.caption,2500))return null
 return {type:v.type,nonce,brand:v.brand,title:v.title.trim(),caption:v.caption.trim()}
}
export function isHandoffMessage(event:{origin:string;source:unknown;data:unknown},opener:unknown,nonce:string){
 return opener&&event.source===opener&&event.origin===CEREBRO_ORIGIN?readHandoff(event.data,nonce):null
}
export function makeDraft(packet:Transfer):BrandPost{
 const base=packet.brand==='movescolar'?signaturePost():newPost('mova')
 return {...base,layout:'signature',title:packet.title,accent:'',subtitle:'',caption:packet.caption}
}
const prefix=(workspace:string)=>'mova-flow:v1:cerebro-drafts:'+encodeURIComponent(workspace)+':'
function entries(store:Store,workspace:string){const p=prefix(workspace);return Array.from({length:store.length},(_,i)=>store.key(i)).filter((k):k is string=>!!k&&k.startsWith(p)&&uuid.test(k.slice(p.length)))}
export function listHandoffs(store:Store,workspace:string):SavedHandoff[]{
 try{return entries(store,workspace).flatMap(k=>{try{const v=JSON.parse(store.getItem(k)||'');const id=k.slice(prefix(workspace).length);if(!v||!['mova','movescolar'].includes(v.post?.brand)||!Number.isSafeInteger(v.at))return [];const post=importPost(JSON.stringify(v.post),v.post.brand);return post?[{id,post,at:v.at}]:[]}catch{return []}}).sort((a,b)=>b.at-a.at||b.id.localeCompare(a.id)).map(({id,post})=>({id,post}))
 }catch{return []}
}
export function saveHandoff(store:Store,workspace:string,id:string,post:BrandPost):boolean{
 if(!workspace||!uuid.test(id))return false
 try{const normalized=importPost(JSON.stringify(post),post.brand);if(!normalized)return false
 const k=prefix(workspace)+id,existing=store.getItem(k);
 if(existing!==null){const old=JSON.parse(existing);return JSON.stringify(old.post)===JSON.stringify(normalized)}
 if(entries(store,workspace).length>=40)return false
 const next=JSON.stringify({at:Date.now(),post:normalized});store.setItem(k,next);return store.getItem(k)===next
 }catch{return false}
}
export function handoffNonce(hash:string):string|null{const value=hash.match(/^#cerebro-post=([a-f0-9-]+)$/i)?.[1];return value&&uuid.test(value)?value:null}

/** Ticket cifrado de vida curta; não contém texto legível e não depende de window.opener. */
export function mobileTicket(hash:string):string|null{
 const ticket=hash.match(/^#cerebro-mobile=([A-Za-z0-9_-]{50,16000})$/)?.[1]
 return ticket||null
}
export async function redeemMobileTicket(ticket:string,signal:AbortSignal):Promise<Transfer>{
 const r=await fetch(CEREBRO_ORIGIN+'/api/flow-draft/redeem',{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',headers:{'content-type':'application/json'},body:JSON.stringify({ticket}),signal})
 if(!r.ok)throw Error('Link inválido ou expirado. Volte ao Cérebro e tente novamente.')
 const v:unknown=await r.json();const nonce=v&&typeof v==='object'&&'nonce'in v&&typeof v.nonce==='string'?v.nonce:''
 const packet=readHandoff(v,nonce);if(!packet)throw Error('Rascunho inválido.')
 return packet
}
