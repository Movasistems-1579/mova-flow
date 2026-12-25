import { clamp } from './photoEditorModel.ts'

export type StudioFormat = 'vertical' | 'square' | 'story' | 'landscape'
export const STUDIO_FORMATS: Record<StudioFormat, { label: string; width: number; height: number }> = {
  vertical: { label: 'Instagram retrato', width: 1080, height: 1350 },
  square: { label: 'Instagram quadrado', width: 1080, height: 1080 },
  story: { label: 'Stories', width: 1080, height: 1920 },
  landscape: { label: 'Paisagem', width: 1920, height: 1080 },
}

export interface Adjustments {
  brightness: number; contrast: number; saturation: number; temperature: number
  exposure: number; sharpness: number; shadows: number; highlights: number
  vignette: number; blur: number
}
export const DEFAULT_ADJUSTMENTS: Adjustments = {
  brightness: 0, contrast: 0, saturation: 0, temperature: 0, exposure: 0,
  sharpness: 0, shadows: 0, highlights: 0, vignette: 0, blur: 0,
}
export const ADJUSTMENT_LABELS: Record<keyof Adjustments, string> = {
  brightness: 'Brilho', contrast: 'Contraste', saturation: 'Saturação',
  temperature: 'Temperatura', exposure: 'Exposição', sharpness: 'Nitidez',
  shadows: 'Sombras', highlights: 'Realces', vignette: 'Vinheta', blur: 'Desfoque',
}

export type FilterId = 'natural' | 'profissional' | 'cinematografico' | 'quente' | 'frio' | 'minimalista' | 'preto-branco'
export const FILTERS: { id: FilterId; label: string; values: Partial<Adjustments> & { grayscale?: number } }[] = [
  { id: 'natural', label: 'Natural', values: {} },
  { id: 'profissional', label: 'Profissional', values: { contrast: 18, saturation: 12, sharpness: 25, highlights: -8 } },
  { id: 'cinematografico', label: 'Cinematográfico', values: { contrast: 28, saturation: -18, temperature: -12, vignette: 35, shadows: -15 } },
  { id: 'quente', label: 'Quente', values: { temperature: 42, saturation: 14, brightness: 5 } },
  { id: 'frio', label: 'Frio', values: { temperature: -42, saturation: -6, contrast: 8 } },
  { id: 'minimalista', label: 'Minimalista', values: { saturation: -28, brightness: 10, contrast: -10, highlights: 12 } },
  { id: 'preto-branco', label: 'Preto e branco', values: { grayscale: 100, contrast: 16 } },
]

export function effectiveAdjustments(adj: Adjustments, filter: FilterId, intensity: number) {
  const preset = FILTERS.find((f) => f.id === filter)?.values ?? {}
  const k = clamp(intensity, 0, 100) / 100
  const out: Adjustments & { grayscale: number } = { ...adj, grayscale: 0 }
  for (const key of Object.keys(DEFAULT_ADJUSTMENTS) as (keyof Adjustments)[]) {
    out[key] = clamp(adj[key] + (preset[key] ?? 0) * k, -100, 100)
  }
  out.grayscale = clamp((preset.grayscale ?? 0) * k, 0, 100)
  out.vignette = clamp(out.vignette, 0, 100)
  out.blur = clamp(out.blur, 0, 100)
  out.sharpness = clamp(out.sharpness, 0, 100)
  return out
}

/** Transformação de pixels pura e testável (RGBA). */
export function transformPixels(data: Uint8ClampedArray, adj: Adjustments & { grayscale?: number }) {
  const brightness = (adj.brightness + adj.exposure * 1.4) * 1.1
  const contrastFactor = (259 * (adj.contrast * 1.28 + 255)) / (255 * (259 - adj.contrast * 1.28))
  const saturation = 1 + adj.saturation / 100
  const grayMix = clamp(adj.grayscale ?? 0, 0, 100) / 100
  for (let i = 0; i < data.length; i += 4) {
    let r = data[i]; let g = data[i + 1]; let b = data[i + 2]
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
    const shadowLift = adj.shadows * 0.55 * Math.max(0, 1 - lum / 160)
    const highlightShift = adj.highlights * 0.55 * Math.max(0, (lum - 110) / 145)
    r += brightness + shadowLift + highlightShift + adj.temperature * 0.45
    g += brightness + shadowLift + highlightShift
    b += brightness + shadowLift + highlightShift - adj.temperature * 0.45
    r = contrastFactor * (r - 128) + 128
    g = contrastFactor * (g - 128) + 128
    b = contrastFactor * (b - 128) + 128
    const avg = 0.2126 * r + 0.7152 * g + 0.0722 * b
    r = avg + (r - avg) * saturation
    g = avg + (g - avg) * saturation
    b = avg + (b - avg) * saturation
    const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b
    data[i] = r + (gray - r) * grayMix
    data[i + 1] = g + (gray - g) * grayMix
    data[i + 2] = b + (gray - b) * grayMix
  }
  return data
}

export type LayerKind = 'photo' | 'text' | 'logo' | 'shape' | 'icon' | 'decor'
export interface StudioLayer {
  id: string; kind: LayerKind; name: string
  x: number; y: number; width: number; height: number
  rotation: number; opacity: number; visible: boolean; locked: boolean
  slot?: 'main' | 'second'
  text?: string; fontSize?: number; fontWeight?: 300 | 400 | 500; color?: string
  letterSpacing?: number; fontStretch?: number; align?: 'left' | 'center' | 'right'
  shadow?: number; outline?: number; outlineColor?: string
  shape?: 'rect' | 'circle' | 'bar' | 'line'; glyph?: string
  zoom?: number; offsetX?: number; offsetY?: number; flipX?: boolean; flipY?: boolean
  borderWidth?: number; borderColor?: string; radius?: number
}

let counter = 0
export function layerId(prefix = 'camada') {
  counter += 1
  return `${prefix}-${Date.now().toString(36)}-${counter}`
}

export interface StudioProject {
  version: 1; typographyVersion?: 2; typographyPreset?: TypographyPresetId
  templateId: string; format: StudioFormat
  background: string; accent: string
  adjustments: Adjustments; filter: FilterId; filterIntensity: number
  layers: StudioLayer[]; selectedId: string | null
  exportType: 'png' | 'jpg'; exportQuality: number
}

/** Escala tipográfica MOVESCOLAR calibrada pela referência do criado-mudo (1080 × 1350):
 * marca 159 px, subtítulo 148 px, título e cidade estreitos, com tracking fechado.
 * Montserrat é mais larga que a fonte da referência; tamanhos menores + condensação
 * horizontal leve reproduzem a proporção sem trocar a família definida pelo João. */
export const MOVESCOLAR_TYPOGRAPHY = {
  brand: { fontSize: 24, fontWeight: 500, letterSpacing: 0, fontStretch: 0.88, x: 0.063, y: 0.035 },
  brandSub: { fontSize: 16, fontWeight: 400, letterSpacing: 0, fontStretch: 0.86, x: 0.063, y: 0.06 },
  title: { fontSize: 18, fontWeight: 500, letterSpacing: 0, fontStretch: 0.86, x: 0.085, y: 0.936 },
  subtitle: { fontSize: 16, fontWeight: 300, letterSpacing: 0, fontStretch: 0.84, x: 0.085, y: 0.952 },
} as const

export type TypographyPresetId = 'movescolar-classico' | 'movescolar-amplo'
interface TypographyToken { fontSize: number; fontWeight: 300 | 400 | 500; letterSpacing: number; fontStretch: number; x: number; y: number }
export interface TypographyPreset {
  id: TypographyPresetId; name: string; detail: string
  brand: TypographyToken; brandSub: TypographyToken; title: TypographyToken; subtitle: TypographyToken
  headerLineY: number; footerLineY: number | null; barY: number; barHeight: number
}
/** Presets selecionáveis de tipografia/layout do topo e rodapé MOVESCOLAR. */
export const TYPOGRAPHY_PRESETS: TypographyPreset[] = [
  { id: 'movescolar-classico', name: 'MOVESCOLAR clássico',
    detail: 'Proporção do criado-mudo: letra menor, estreita e espaçamento fechado.',
    brand: { ...MOVESCOLAR_TYPOGRAPHY.brand }, brandSub: { ...MOVESCOLAR_TYPOGRAPHY.brandSub },
    title: { ...MOVESCOLAR_TYPOGRAPHY.title }, subtitle: { ...MOVESCOLAR_TYPOGRAPHY.subtitle },
    headerLineY: 0.09, footerLineY: 0.912, barY: 0.936, barHeight: 0.031 },
  { id: 'movescolar-amplo', name: 'MOVESCOLAR amplo',
    detail: 'Opção anterior: letra maior, larga e espaçamento aberto.',
    brand: { fontSize: 35, fontWeight: 500, letterSpacing: 1.5, fontStretch: 1, x: 0.063, y: 0.045 },
    brandSub: { fontSize: 20, fontWeight: 300, letterSpacing: 2.4, fontStretch: 1, x: 0.063, y: 0.082 },
    title: { fontSize: 28, fontWeight: 500, letterSpacing: 1.2, fontStretch: 1, x: 0.09, y: 0.938 },
    subtitle: { fontSize: 19, fontWeight: 300, letterSpacing: 2.2, fontStretch: 1, x: 0.09, y: 0.968 },
    headerLineY: 0.113, footerLineY: null, barY: 0.932, barHeight: 0.046 },
]

function textLayer(id: string, name: string, text: string, x: number, y: number, size: number,
  weight: 300 | 400 | 500, color: string, spacing = 1, width = 0.84, stretch = 1): StudioLayer {
  return { id, kind: 'text', name, text, x, y, width, height: 0.07, rotation: 0, opacity: 1,
    visible: true, locked: false, fontSize: size, fontWeight: weight, color, letterSpacing: spacing, fontStretch: stretch,
    align: 'left', shadow: 0, outline: 0, outlineColor: '#242424' }
}
function photoLayer(id = 'foto-principal', slot: 'main' | 'second' = 'main',
  x = 0.037, y = 0.206, width = 0.926, height = 0.586): StudioLayer {
  return { id, kind: 'photo', name: slot === 'main' ? 'Fotografia' : 'Fotografia 2', slot,
    x, y, width, height, rotation: 0, opacity: 1, visible: true, locked: false,
    zoom: 1, offsetX: 0, offsetY: 0, flipX: false, flipY: false, borderWidth: 0,
    borderColor: '#242424', radius: 0 }
}
function logoLayer(x = 0.862, y = 0.705, size = 0.076): StudioLayer {
  return { id: 'logo-movescolar', kind: 'logo', name: 'Logotipo MOVESCOLAR', x, y,
    width: size, height: size, rotation: 0, opacity: 1, visible: true, locked: false }
}
function baseLayers(): StudioLayer[] {
  const type = MOVESCOLAR_TYPOGRAPHY
  return [
    photoLayer(),
    textLayer('marca', 'Nome no topo', 'MOVESCOLAR', type.brand.x, type.brand.y,
      type.brand.fontSize, type.brand.fontWeight, '#242424', type.brand.letterSpacing, 0.84, type.brand.fontStretch),
    textLayer('marca-sub', 'Texto abaixo do nome', 'MÓVEIS SOB MEDIDA', type.brandSub.x, type.brandSub.y,
      type.brandSub.fontSize, type.brandSub.fontWeight, '#7a766e', type.brandSub.letterSpacing, 0.84, type.brandSub.fontStretch),
    { id: 'linha-topo', kind: 'shape', name: 'Linha do topo', shape: 'line', x: 0.063, y: 0.09,
      width: 0.874, height: 0.002, rotation: 0, opacity: 1, visible: true, locked: false, color: '#c9c4b8' },
    { id: 'linha-rodape', kind: 'shape', name: 'Linha do rodapé', shape: 'line', x: 0.063, y: 0.912,
      width: 0.874, height: 0.002, rotation: 0, opacity: 1, visible: true, locked: false, color: '#c9c4b8' },
    { id: 'barra-titulo', kind: 'shape', name: 'Barra laranja', shape: 'bar', x: 0.063, y: 0.936,
      width: 0.008, height: 0.031, rotation: 0, opacity: 1, visible: true, locked: false, color: '#f26a1b' },
    textLayer('titulo', 'Título do projeto', 'QUARTO DE CASAL', type.title.x, type.title.y,
      type.title.fontSize, type.title.fontWeight, '#242424', type.title.letterSpacing, 0.84, type.title.fontStretch),
    textLayer('subtitulo', 'Cidade e estado', 'ARACAJU • SERGIPE', type.subtitle.x, type.subtitle.y,
      type.subtitle.fontSize, type.subtitle.fontWeight, '#7a766e', type.subtitle.letterSpacing, 0.84, type.subtitle.fontStretch),
    logoLayer(),
  ]
}

export interface StudioTemplate {
  id: string; name: string; detail: string; format: StudioFormat; collection?: 'marcenaria'
  background: string; accent: string; build: () => StudioLayer[]
}
function variant(mutator: (layers: StudioLayer[]) => StudioLayer[]): () => StudioLayer[] {
  return () => mutator(structuredClone(baseLayers()))
}
function setText(layers: StudioLayer[], id: string, text: string, color?: string) {
  const layer = layers.find((l) => l.id === id)
  if (layer) { layer.text = text; if (color) layer.color = color }
  return layers
}
function occasion(layers: StudioLayer[], title: string, subtitle: string, titleColor: string, accent: string) {
  setText(layers, 'titulo', title, titleColor); setText(layers, 'subtitulo', subtitle, accent)
  const bar = layers.find((x) => x.id === 'barra-titulo'); if (bar) bar.color = accent
  return layers
}
/* Coleção marcenaria: layouts próprios, todos editáveis, com a marca oficial. */
function designShape(id: string, name: string, x: number, y: number, width: number, height: number, color: string): StudioLayer {
  return {id,name,kind:'shape',shape:'rect',x,y,width,height,color,rotation:0,opacity:1,visible:true,locked:false}
}
const MARCA='#f26a1b', PAPEL='#f4f1ea', GRAFITE='#242720', CINZA='#66665d', CLARO='#fffdf8'
function craftText(id:string,name:string,text:string,x:number,y:number,size:number,width:number,color=GRAFITE,weight:300|400|500=500,spacing=0) {
  return {...textLayer(id,name,text,x,y,size,weight,color,spacing,width,1),height:.05}
}
function craftBrand(x=.06,y=.035,color=GRAFITE) {
  return [craftText('marca','Nome da marca','MOVESCOLAR',x,y,27,.58,color,500,1),
    craftText('marca-sub','Descrição da marca','MÓVEIS SOB MEDIDA',x,y+.029,15,.55,color,400,2)]
}
const CRAFT_TEMPLATES: StudioTemplate[]=[
 {id:'marcenaria-editorial',collection:'marcenaria',name:'Ambiente em destaque',detail:'Portfólio editorial com fotografia dominante.',format:'vertical',background:PAPEL,accent:MARCA,
  build:()=>[
   photoLayer('foto-principal','main',.045,.125,.91,.68), ...craftBrand(),
   designShape('barra-titulo','Acento laranja',.06,.834,.008,.10,MARCA),
   craftText('titulo','Nome do ambiente','COZINHA PLANEJADA',.085,.832,44,.82),
   craftText('subtitulo','Local / assinatura','ARACAJU · SERGIPE',.085,.906,20,.78,CINZA,400,1.5),
   logoLayer(.865,.035,.075),
  ]},
 {id:'marcenaria-detalhes',collection:'marcenaria',name:'Detalhes & acabamento',detail:'Duas imagens para mostrar textura, ferragens e precisão.',format:'vertical',background:CLARO,accent:MARCA,
  build:()=>[
   ...craftBrand(),logoLayer(.865,.035,.07),
   photoLayer('foto-principal','main',.05,.13,.9,.49),
   photoLayer('foto-detalhe','second',.05,.64,.40,.25),
   craftText('chamada','Legenda técnica','O ACABAMENTO',.48,.645,22,.45,CINZA,500,1.5),
   craftText('titulo','Detalhe destacado','Detalhes que fazem a diferença.',.48,.68,38,.46,GRAFITE,500,0),
   craftText('subtitulo','Material ou ferragem','MATERIAL · ACABAMENTO',.48,.818,16,.44,CINZA,400),
   designShape('linha-acento','Linha de acabamento',.48,.875,.45,.004,MARCA),
   craftText('rodape','Assinatura','MARcenaria sob medida · Aracaju'.toUpperCase(),.05,.925,17,.88,CINZA,400,1)
  ]},
 {id:'marcenaria-prancha',collection:'marcenaria',name:'Prancha para cliente',detail:'Apresentação horizontal com imagem, ambiente e especificações editáveis.',format:'landscape',background:PAPEL,accent:MARCA,
  build:()=>[
   photoLayer('foto-principal','main',.025,.035,.62,.93),
   logoLayer(.90,.045,.045),
   craftText('marca','Nome da marca','MOVESCOLAR',.68,.055,28,.20,GRAFITE,500,1),
   craftText('marca-sub','Tipo de apresentação','APRESENTAÇÃO DE PROJETO',.68,.101,17,.28,CINZA,400,1),
   designShape('linha-acento','Linha divisória',.68,.17,.27,.004,MARCA),
   craftText('titulo','Nome do ambiente','SEU PROJETO',.68,.205,48,.28),
   craftText('rotulo-ambiente','Identificação','AMBIENTE',.68,.34,16,.25,CINZA,500,2),
   craftText('campo-ambiente','Descrição do ambiente','Informe o ambiente',.68,.385,24,.28),
   craftText('rotulo-material','Identificação material','MATERIAL / ACABAMENTO',.68,.48,16,.28,CINZA,500,1),
   craftText('campo-material','Descrição material','Informe material e cor',.68,.525,24,.27),
   craftText('subtitulo','Observação','Estudo visual · medidas a conferir',.68,.75,19,.27,CINZA,400),
   designShape('rodape-acento','Acento da marca',.68,.89,.27,.005,MARCA),
  ]},
 {id:'marcenaria-entrega',collection:'marcenaria',name:'Projeto entregue',detail:'Foto de entrega com identidade sofisticada para o portfólio.',format:'vertical',background:GRAFITE,accent:MARCA,
  build:()=>[
   photoLayer('foto-principal','main',.035,.12,.93,.67),
   ...craftBrand(.045,.025,CLARO),
   designShape('selo-entrega','Fundo do selo de entrega',.725,.035,.23,.05,MARCA),
   {...craftText('selo-texto','Texto do selo','ENTREGUE',.725,.042,21,.23,CLARO,500,1),align:'center' as const},
   craftText('titulo','Nome do projeto','PROJETO ENTREGUE',.045,.825,44,.86,CLARO,500),
   craftText('subtitulo','Descrição','FEITO SOB MEDIDA PARA O SEU ESPAÇO',.045,.90,19,.8,'#c4c2b6',400,1),
   designShape('logo-base','Base clara da logo',.87,.86,.09,.09,CLARO),logoLayer(.88,.87,.07),
  ]},
 {id:'marcenaria-comparativo',collection:'marcenaria',name:'Projeto × resultado',detail:'Mostre o render do projeto e o móvel final, sem misturar imagens.',format:'square',background:PAPEL,accent:MARCA,
  build:()=>[
   ...craftBrand(),logoLayer(.86,.035,.075),
   photoLayer('foto-projeto','main',.04,.17,.45,.58),photoLayer('foto-resultado','second',.51,.17,.45,.58),
   craftText('rotulo-projeto','Rótulo da referência','01 · PROJETO',.04,.76,23,.43,CINZA,500,1),
   craftText('rotulo-resultado','Rótulo da execução','02 · RESULTADO',.51,.76,23,.43,MARCA,500,1),
   designShape('separador','Linha editorial',.04,.82,.92,.003,'#c9c4b8'),
   craftText('titulo','Nome do trabalho','DA IDEIA À REALIZAÇÃO',.04,.846,34,.91),
   craftText('subtitulo','Descrição complementar','Use a imagem do projeto e a foto real da obra.',.04,.91,18,.90,CINZA,400),
  ]},
 {id:'marcenaria-story',collection:'marcenaria',name:'Story de obra',detail:'Uma obra em tela cheia, com chamada para orçamento.',format:'story',background:PAPEL,accent:MARCA,
  build:()=>[
   photoLayer('foto-principal','main',0,.105,1,.66),...craftBrand(.055,.03),
   logoLayer(.85,.03,.09),
   designShape('rodape','Painel editorial',0,.765,1,.235,GRAFITE),
   craftText('titulo','Nome do ambiente','MÓVEIS SOB MEDIDA',.06,.79,54,.88,CLARO,500),
   craftText('subtitulo','Chamada','PEÇA SEU ORÇAMENTO',.06,.87,28,.86,'#f0c29b',500,1),
   designShape('linha-acento','Acento laranja',.06,.94,.25,.006,MARCA),
  ]},
]
export function isCraftTemplate(id:string) { return CRAFT_TEMPLATES.some(t=>t.id===id) }

export const STUDIO_TEMPLATES: StudioTemplate[] = [
  ...CRAFT_TEMPLATES,
  { id: 'portfolio', name: 'Portfólio de móveis planejados', detail: 'Layout MOVESCOLAR principal.', format: 'vertical', background: '#f4f1ea', accent: '#f26a1b', build: () => baseLayers() },
  { id: 'ambientes', name: 'Divulgação de ambientes', detail: 'Foto grande com chamada do ambiente.', format: 'vertical', background: '#f4f1ea', accent: '#f26a1b',
    build: variant((l) => setText(l, 'titulo', 'COZINHA PLANEJADA')) },
  { id: 'antes-depois', name: 'Antes e depois', detail: 'Duas fotos lado a lado.', format: 'square', background: '#f4f1ea', accent: '#f26a1b',
    build: () => [...baseLayers().filter((l) => l.kind !== 'photo'),
      photoLayer('foto-antes', 'main', 0.037, 0.17, 0.455, 0.62),
      photoLayer('foto-depois', 'second', 0.508, 0.17, 0.455, 0.62),
      // marca d'água discreta (logo oficial, sem girar) no canto de cada foto
      { ...logoLayer(0.41, 0.72, 0.05), id: 'marca-antes', name: "Marca d'água antes", opacity: 0.5 },
      { ...logoLayer(0.88, 0.72, 0.05), id: 'marca-depois', name: "Marca d'água depois", opacity: 0.5 },
      textLayer('rotulo-antes', 'Rótulo antes', 'ANTES', 0.06, 0.8, 18, 500, '#242424', 0, 0.4, 0.88),
      textLayer('rotulo-depois', 'Rótulo depois', 'DEPOIS', 0.53, 0.8, 18, 500, '#f26a1b', 0, 0.4, 0.88)] },
  { id: 'projetos', name: 'Apresentação de projetos', detail: 'Projeto com título e cidade.', format: 'vertical', background: '#ffffff', accent: '#242424',
    build: variant((l) => setText(l, 'titulo', 'PROJETO ENTREGUE')) },
  { id: 'produtos', name: 'Divulgação de produtos', detail: 'Produto em destaque quadrado.', format: 'square', background: '#f4f1ea', accent: '#f26a1b',
    build: variant((l) => setText(l, 'titulo', 'DETALHE QUE FAZ DIFERENÇA')) },
  { id: 'promocoes', name: 'Promoções', detail: 'Chamada forte com selo editável.', format: 'vertical', background: '#242424', accent: '#f26a1b',
    build: variant((l) => [...setText(setText(l, 'titulo', 'CONDIÇÃO ESPECIAL', '#ffffff'), 'marca', 'MOVESCOLAR', '#ffffff'),
      { id: 'selo-promo', kind: 'shape', name: 'Selo da promoção', shape: 'circle', x: 0.76, y: 0.16, width: 0.18, height: 0.14,
        rotation: 0, opacity: 1, visible: true, locked: false, color: '#f26a1b' },
      { ...textLayer('texto-promo', 'Texto da promoção', 'PEÇA SEU ORÇAMENTO', 0.775, 0.215, 16, 500, '#ffffff', 0, 0.16, 0.9), align: 'center' }]) },
  { id: 'depoimentos', name: 'Depoimentos de clientes', detail: 'Foto menor e fala do cliente.', format: 'vertical', background: '#f4f1ea', accent: '#f26a1b',
    build: variant((l) => [...setText(l, 'titulo', '“FICOU EXATAMENTE COMO SONHAMOS.”'),
      textLayer('cliente', 'Nome do cliente', 'CLIENTE MOVESCOLAR', 0.085, 0.885, 14, 300, '#7a766e', 0, 0.84, 0.88)]) },
  // modelos por ocasião: mesma estrutura MOVESCOLAR e logo oficial, só texto e cores mudam
  { id: 'natal', name: 'Natal', detail: 'Boas festas da equipe MOVESCOLAR.', format: 'vertical', background: '#f4f1ea', accent: '#b3261e',
    build: variant((l) => occasion(l, 'FELIZ NATAL', 'BOAS FESTAS DA EQUIPE MOVESCOLAR', '#1f5d3a', '#b3261e')) },
  { id: 'black-friday', name: 'Black Friday', detail: 'Oferta forte em fundo escuro.', format: 'vertical', background: '#242424', accent: '#f26a1b',
    build: variant((l) => occasion(setText(l, 'marca', 'MOVESCOLAR', '#ffffff'), 'BLACK FRIDAY', 'CONDIÇÕES ESPECIAIS · CHAME NO WHATSAPP', '#ffffff', '#f26a1b')) },
  { id: 'dia-das-maes', name: 'Dia das Mães', detail: 'Homenagem com tom suave.', format: 'vertical', background: '#f6ebe7', accent: '#c45c71',
    build: variant((l) => occasion(l, 'FELIZ DIA DAS MÃES', 'UM LAR PLANEJADO COM CARINHO', '#8a3a4c', '#c45c71')) },
  { id: 'institucional', name: 'Apresentação institucional', detail: 'Marca e posicionamento.', format: 'landscape', background: '#f4f1ea', accent: '#f26a1b',
    build: variant((l) => setText(l, 'titulo', 'MÓVEIS SOB MEDIDA EM ARACAJU')) },
  { id: 'instagram', name: 'Publicações para Instagram', detail: 'Feed vertical pronto.', format: 'vertical', background: '#f4f1ea', accent: '#f26a1b',
    build: variant((l) => setText(l, 'titulo', 'AMBIENTE PLANEJADO')) },
  { id: 'stories', name: 'Stories', detail: 'Tela cheia 1080 × 1920.', format: 'story', background: '#f4f1ea', accent: '#f26a1b',
    build: variant((l) => {
      const photo = l.find((x) => x.kind === 'photo'); if (photo) { photo.y = 0.14; photo.height = 0.68 }
      const title = l.find((x) => x.id === 'titulo'); if (title) title.y = 0.855
      const sub = l.find((x) => x.id === 'subtitulo'); if (sub) sub.y = 0.875
      const bar = l.find((x) => x.id === 'barra-titulo'); if (bar) bar.y = 0.855
      const footerLine = l.find((x) => x.id === 'linha-rodape'); if (footerLine) footerLine.y = 0.83
      const logo = l.find((x) => x.kind === 'logo'); if (logo) logo.y = 0.745
      return setText(l, 'titulo', 'VEJA ESSE PROJETO')
    }) },
]

export function projectFromTemplate(templateId: string): StudioProject {
  const template = STUDIO_TEMPLATES.find((t) => t.id === templateId) ?? STUDIO_TEMPLATES.find((t) => t.id === 'portfolio')!
  const layers = template.build()
  const project: StudioProject={ version: 1, typographyVersion: 2, templateId: template.id,
    format: template.format, background: template.background, accent: template.accent,
    adjustments: { ...DEFAULT_ADJUSTMENTS }, filter: 'natural', filterIntensity: 100,
    layers, selectedId: layers.find((l) => l.kind === 'photo')?.id ?? null,
    exportType: 'png', exportQuality: 92 }
  return template.collection==='marcenaria' ? project : applyTypographyPreset(project, 'movescolar-classico')
}

export function moveLayer(layers: StudioLayer[], id: string, delta: -1 | 1): StudioLayer[] {
  const index = layers.findIndex((l) => l.id === id)
  const target = index + delta
  if (index < 0 || target < 0 || target >= layers.length) return layers
  const next = [...layers]; const [layer] = next.splice(index, 1); next.splice(target, 0, layer)
  return next
}
export function duplicateLayer(layers: StudioLayer[], id: string): { layers: StudioLayer[]; copyId: string | null } {
  const index = layers.findIndex((l) => l.id === id)
  if (index < 0) return { layers, copyId: null }
  const copy: StudioLayer = { ...structuredClone(layers[index]), id: layerId(layers[index].kind),
    name: `${layers[index].name} (cópia)`, x: clamp(layers[index].x + 0.025, 0, 0.97),
    y: clamp(layers[index].y + 0.025, 0, 0.97), locked: false }
  const next = [...layers]; next.splice(index + 1, 0, copy)
  return { layers: next, copyId: copy.id }
}

export interface History { past: StudioProject[]; future: StudioProject[] }
export function pushHistory(history: History, current: StudioProject): History {
  return { past: [...history.past.slice(-49), structuredClone(current)], future: [] }
}
export function undoProject(history: History, current: StudioProject) {
  const previous = history.past[history.past.length - 1]
  if (!previous) return { history, project: current }
  return { project: structuredClone(previous),
    history: { past: history.past.slice(0, -1), future: [structuredClone(current), ...history.future] } }
}
export function redoProject(history: History, current: StudioProject) {
  const next = history.future[0]
  if (!next) return { history, project: current }
  return { project: structuredClone(next),
    history: { past: [...history.past, structuredClone(current)], future: history.future.slice(1) } }
}

export const CROP_RATIOS: { id: string; label: string; ratio: number | null }[] = [
  { id: 'livre', label: 'Livre', ratio: null },
  { id: '4-5', label: '4:5', ratio: 4 / 5 }, { id: '1-1', label: '1:1', ratio: 1 },
  { id: '9-16', label: '9:16', ratio: 9 / 16 }, { id: '16-9', label: '16:9', ratio: 16 / 9 },
  { id: '3-2', label: '3:2', ratio: 3 / 2 },
]
export function applyCropRatio(layer: StudioLayer, ratio: number | null, canvasRatio: number): StudioLayer {
  if (!ratio) return layer
  const height = clamp((layer.width * canvasRatio) / ratio, 0.08, 0.92)
  return { ...layer, height }
}

export function studioFileName(project: StudioProject): string {
  const title = project.layers.find((l) => l.id === 'titulo')?.text || 'projeto'
  const slug = title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return `movescolar-${slug || 'projeto'}.${project.exportType}`
}
export function serializeProject(project: StudioProject, photos: Record<string, string | null>) {
  return JSON.stringify({ project, photos, savedAt: new Date().toISOString() })
}
export function parseSavedProject(raw: string | null): { project: StudioProject; photos: Record<string, string | null> } | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as { project?: StudioProject; photos?: Record<string, string | null> }
    if (!parsed.project || parsed.project.version !== 1 || !Array.isArray(parsed.project.layers)) return null
    return { project: normalizeTypography(parsed.project), photos: parsed.photos ?? {} }
  } catch { return null }
}


/** Aplica um preset de tipografia/layout às camadas da identidade, preservando
 * texto, cor, foto e demais camadas. Funciona em todos os formatos/modelos. */
export function applyTypographyPreset(project: StudioProject, presetId: TypographyPresetId): StudioProject {
  if (isCraftTemplate(project.templateId)) return project;
  const preset = TYPOGRAPHY_PRESETS.find((item) => item.id === presetId) ?? TYPOGRAPHY_PRESETS[0]
  const story = project.format === 'story'
  const tokens: Record<string, TypographyToken> = {
    marca: preset.brand, 'marca-sub': preset.brandSub,
    titulo: story ? { ...preset.title, y: 0.855 } : preset.title,
    subtitulo: story ? { ...preset.subtitle, y: preset.id === 'movescolar-classico' ? 0.875 : 0.89 } : preset.subtitle,
  }
  const layers = project.layers.map((layer) => {
    const token = tokens[layer.id]
    if (token && layer.kind === 'text') {
      return { ...layer, x: token.x, y: token.y, fontSize: token.fontSize,
        fontWeight: token.fontWeight, letterSpacing: token.letterSpacing, fontStretch: token.fontStretch }
    }
    if (layer.id === 'linha-topo') return { ...layer, y: preset.headerLineY }
    if (layer.id === 'linha-rodape') {
      return { ...layer, visible: preset.footerLineY !== null,
        y: story ? 0.83 : (preset.footerLineY ?? layer.y) }
    }
    if (layer.id === 'barra-titulo') {
      return { ...layer, y: story ? (preset.id === 'movescolar-classico' ? 0.855 : 0.848) : preset.barY,
        height: preset.barHeight }
    }
    return layer
  })
  if (!layers.some((layer) => layer.id === 'linha-rodape')) {
    const barIndex = layers.findIndex((layer) => layer.id === 'barra-titulo')
    layers.splice(barIndex >= 0 ? barIndex : layers.length, 0,
      { id: 'linha-rodape', kind: 'shape', name: 'Linha do rodapé', shape: 'line',
        x: 0.063, y: story ? 0.83 : (preset.footerLineY ?? 0.912), width: 0.874, height: 0.002,
        rotation: 0, opacity: 1, visible: preset.footerLineY !== null, locked: false, color: '#c9c4b8' })
  }
  return { ...project, typographyVersion: 2, typographyPreset: preset.id, layers }
}

/** Projetos salvos antes da calibração do criado-mudo recebem o preset clássico,
 * preservando texto, cor e demais camadas. */
export function normalizeTypography(project: StudioProject): StudioProject {
  if (isCraftTemplate(project.templateId)) return project;
  if (project.typographyVersion === 2) {
    return project.typographyPreset ? project : { ...project, typographyPreset: 'movescolar-classico' }
  }
  return applyTypographyPreset(project, 'movescolar-classico')
}
