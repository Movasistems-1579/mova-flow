export type BrandId='mova'|'movescolar'
export type PostFormat='feed'|'square'|'story'
export type Layout='editorial'|'manifesto'|'vitrine'|'signature'
export type Card={title:string;body:string}
export type BrandPost={version:1;brand:BrandId;format:PostFormat;layout:Layout;theme:'dark'|'light';kicker:string;title:string;accent:string;subtitle:string;cards:Card[];cta:string;handle:string;caption:string}
export const BRANDS={
 mova:{name:'MOVA SISTEMAS',tag:'TECNOLOGIA / NEGÓCIOS',handle:'@sistemasmova',accent:'#D9AE71',logo:'mova-brand-symbol.svg'},
 movescolar:{name:'MOVESCOLAR',tag:'MÓVEIS SOB MEDIDA',handle:'@movescolarmoveis',accent:'#F57723',logo:'movescolar-logo.png'},
} as const
export const FORMATS={feed:[1080,1350],square:[1080,1080],story:[1080,1920]} as const
export function postDimensions(f:PostFormat):[number,number]{return [...FORMATS[f]]}
export function newPost(brand:BrandId):BrandPost{
 const base={version:1 as const,brand,format:'feed' as const,layout:'editorial' as const,theme:'dark' as const,kicker:BRANDS[brand].tag,handle:BRANDS[brand].handle}
 return brand==='mova'?{...base,title:'Mais organização.',accent:'Mais movimento.',subtitle:'Ferramentas digitais para cuidar da sua empresa, do orçamento ao projeto.',cards:[
 {title:'ORÇAMENTOS',body:'Propostas claras em PDF'},{title:'GESTÃO',body:'Financeiro e estoque'},{title:'PROJETOS',body:'Móveis em 3D'},{title:'CRIAÇÃO',body:'Conteúdo para sua marca'}],cta:'CONHEÇA O ECOSSISTEMA MOVA',caption:'Organize sua rotina, desenvolva seus projetos e prepare a comunicação da sua empresa. Conheça as ferramentas MOVA. Solicite uma demonstração do MOVA Gestão.'}:
 {...base,title:'Cada espaço.',accent:'Uma possibilidade.',subtitle:'Móveis planejados para transformar ambientes residenciais e comerciais.',cards:[
 {title:'SOB MEDIDA',body:'Para o seu espaço'},{title:'FUNCIONALIDADE',body:'Para a sua rotina'},{title:'ACABAMENTO',body:'Atenção aos detalhes'},{title:'PROJETOS',body:'Residenciais e comerciais'}],cta:'VAMOS PLANEJAR SEU AMBIENTE?',caption:'Cada ambiente pede uma solução própria. Na MOVESCOLAR, criamos móveis sob medida para projetos residenciais e comerciais em Aracaju. Envie uma mensagem para conversar sobre seu projeto.'}
}
export function parseCaption(s:string):{title:string;caption:string}{
 const text=s.replace(/\r\n/g,'\n').trim().slice(0,3500);
 const title=text.match(/^\s*(?:\*\*)?T[ií]tulo(?:\*\*)?:\s*(.*)$/mi)?.[1]?.replace(/\*\*/g,'').trim()||'';
 const match=text.match(/(?:^|\n)\s*(?:\*\*)?Legenda(?:\*\*)?:\s*([\s\S]*)/i);
 return {title:title.slice(0,75),caption:(match?match[1].trim():title?text.replace(/^\s*(?:\*\*)?T[ií]tulo(?:\*\*)?:[^\n]*\n?/mi,'').trim():text).slice(0,2500)}
}
export function fitText(text:string,max:number,min:number,step:number,measure:(s:string,size:number)=>number,width:number,maxLines:number){
 const clean=text.trim().replace(/\s+/g,' ');if(!clean)return{lines:[],size:max,overflow:false};
 function at(size:number){const lines:string[]=[];let line='';for(const word of clean.split(' ')){if(measure(word,size)>width)return{lines:[],size,overflow:true};const next=line?line+' '+word:word;if(measure(next,size)<=width)line=next;else{lines.push(line);line=word}}if(line)lines.push(line);return{lines,size,overflow:lines.length>maxLines}}
 for(let size=max;size>=min;size-=Math.max(1,step)){const r=at(size);if(!r.overflow)return r;}
 return at(min)
}
const isText=(v:unknown,max:number)=>typeof v==='string'&&v.length<=max
export function validatePost(p:BrandPost):string[]{
 const warnings:string[]=[];
 if(!p.title.trim())warnings.push('Informe a chamada principal.');
 if(!p.cta.trim())warnings.push('Informe uma chamada para ação.');
 if(p.layout==='editorial'&&p.cards.some(c=>!c.title.trim()||!c.body.trim()))warnings.push('Preencha os quatro destaques.');
 return warnings
}
export function importPost(raw:string,brand:BrandId):BrandPost|null{
 if(raw.length>20000)return null;try{const v=JSON.parse(raw) as BrandPost;if(!v||v.version!==1||v.brand!==brand||!Object.hasOwn(FORMATS,v.format)||!['editorial','manifesto','vitrine','signature'].includes(v.layout)||!['dark','light'].includes(v.theme)||!isText(v.kicker,60)||!isText(v.title,75)||!isText(v.accent,75)||!isText(v.subtitle,190)||!isText(v.cta,70)||v.handle!==BRANDS[brand].handle||!isText(v.caption,2500)||!Array.isArray(v.cards)||v.cards.length!==4||v.cards.some(c=>!c||!isText(c.title,30)||!isText(c.body,75)))return null;
 return {version:1,brand,format:v.format,layout:v.layout,theme:v.theme,kicker:v.kicker,title:v.title,accent:v.accent,subtitle:v.subtitle,cards:v.cards.map(c=>({title:c.title,body:c.body})),cta:v.cta,handle:v.handle,caption:v.caption};
 }catch{return null}
}
/** Direção MOVESCOLAR: catálogo de arquitetura, narrativa por imagem e detalhe, não cards corporativos. */
export function portfolioPost():BrandPost{
 return {...newPost('movescolar'),layout:'vitrine',theme:'light',kicker:'PORTFÓLIO / ARACAJU · SE',title:'Forma, espaço e luz.',accent:'',subtitle:'Marcenaria sob medida. Um olhar para a relação entre materiais e ambiente.',cta:'CONVERSE SOBRE SEU PROJETO',caption:'Uma composição que valoriza os materiais e a luz do ambiente. Conheça o trabalho da MOVESCOLAR em Aracaju e converse sobre seu projeto sob medida.'}
}

/** Identidade institucional MOVESCOLAR, sem fotografia ou representação de obra. */
export function signaturePost():BrandPost{return {...newPost('movescolar'),layout:'signature',theme:'light',kicker:'MÓVEIS SOB MEDIDA',title:'O espaço é seu.',accent:'A medida também.',subtitle:'Marcenaria sob medida para morar e trabalhar.',cta:'VAMOS DESENHAR O SEU ESPAÇO?',caption:'O espaço é seu. A medida também. Na MOVESCOLAR, desenvolvemos móveis sob medida para ambientes residenciais e comerciais. Projetos em Aracaju, Sergipe. Converse com a nossa equipe.'}}

/** Story: zona central de 1350px, resguardando 285px acima/abaixo. */
export function storyContentRect(){return {x:0,y:285,width:1080,height:1350}}
/** Escolher uma direção artística não altera o tamanho já escolhido. */
export function applyBrandPreset(current:BrandPost,preset:BrandPost):BrandPost{return {...preset,format:current.format}}
