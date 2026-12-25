export type ReviewStatus = 'rascunho' | 'aguardando' | 'aprovado' | 'ajustes'
export type Review = { status: ReviewStatus; by: string; date: string }
export type Material = {name:string; kind:string; color:string; note:string}
export type Brand = {name:string; color:string; font:'editorial'|'moderna'; logo:string}
export type CreativeProject = {id:string; title:string; client:string; room:string; dimensions:string; description:string; design:string; result:string; review:Review}
export type CreativeStudio = {brand:Brand; project:CreativeProject; portfolio:CreativeProject[]; materials:Material[]}
const draft = ():Review => ({status:'rascunho',by:'',date:''})
export const workspaceKey = (id:string) => 'mova-flow:creative-studio:v1:'+encodeURIComponent(id)
export function emptyProject():CreativeProject {return {id:globalThis.crypto?.randomUUID?.() ?? ("local-"+Date.now()+"-"+Math.random().toString(36).slice(2)),title:'',client:'',room:'',dimensions:'',description:'',design:'',result:'',review:draft()}}
export function emptyStudio(name:string):CreativeStudio { return {brand:{name,color:'#F57723',font:'editorial',logo:''},project:emptyProject(),portfolio:[],materials:[]}}
export function changeProject(p:CreativeProject, patch:Partial<Omit<CreativeProject,'id'|'review'>>):CreativeProject {
  if(Object.entries(patch).every(([k,v])=>p[k as keyof CreativeProject]===v)) return p
  return {...p,...patch,review:draft()}
}
export function recordReview(p:CreativeProject,status:Exclude<ReviewStatus,'rascunho'>,by:string,date:string):CreativeProject {
 if(!by.trim()||!date) throw new Error('Identifique quem registrou a decisão e informe a data.')
 return {...p,review:{status,by:by.trim().slice(0,100),date}}
}
export function addMaterial(list:Material[],material:Material):Material[] {
 const name=material.name.trim()
 if(!name || !/^#[0-9a-f]{6}$/i.test(material.color)) throw new Error('Informe um nome e uma cor válida.')
 if(list.some(x=>x.name.toLocaleLowerCase('pt-BR')===name.toLocaleLowerCase('pt-BR'))) throw new Error('Já existe um material com esse nome.')
 return [...list,{...material,name}]
}
export const kitFormats=[{name:'Feed',width:1080,height:1350},{name:'Story',width:1080,height:1920},{name:'Banner',width:1920,height:1080},{name:'Carrossel',width:1080,height:1080}] as const
export function makeImagePdf(jpg:Uint8Array,width:number,height:number):Uint8Array {
 const enc=new TextEncoder(),chunks:Uint8Array[]=[],offsets:number[]=[0];let n=0
 const push=(v:string|Uint8Array)=>{const b=typeof v==='string'?enc.encode(v):v;chunks.push(b);n+=b.length}
 const obj=(id:number,value:string)=>{offsets[id]=n;push(id+' 0 obj\n'+value+'\nendobj\n')}
 const w=600,h=Math.round(w*height/width),cmd=`q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q\n`
 push('%PDF-1.4\n')
 obj(1,'<< /Type /Catalog /Pages 2 0 R >>')
 obj(2,'<< /Type /Pages /Kids [3 0 R] /Count 1 >>')
 obj(3,`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`)
 offsets[4]=n;push(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`);push(jpg);push('\nendstream\nendobj\n')
 obj(5,`<< /Length ${enc.encode(cmd).length} >>\nstream\n${cmd}endstream`)
 const xref=n;push('xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
 const out=new Uint8Array(n);let pos=0;for(const c of chunks){out.set(c,pos);pos+=c.length}return out
}
