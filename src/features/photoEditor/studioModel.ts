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
  letterSpacing?: number; align?: 'left' | 'center' | 'right'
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
  version: 1; templateId: string; format: StudioFormat
  background: string; accent: string
  adjustments: Adjustments; filter: FilterId; filterIntensity: number
  layers: StudioLayer[]; selectedId: string | null
  exportType: 'png' | 'jpg'; exportQuality: number
}

function textLayer(id: string, name: string, text: string, x: number, y: number, size: number,
  weight: 300 | 400 | 500, color: string, spacing = 1, width = 0.84): StudioLayer {
  return { id, kind: 'text', name, text, x, y, width, height: 0.07, rotation: 0, opacity: 1,
    visible: true, locked: false, fontSize: size, fontWeight: weight, color, letterSpacing: spacing,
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
  return [
    photoLayer(),
    textLayer('marca', 'Nome no topo', 'MOVESCOLAR', 0.063, 0.045, 35, 500, '#242424', 1.5),
    textLayer('marca-sub', 'Texto abaixo do nome', 'MÓVEIS SOB MEDIDA', 0.063, 0.082, 20, 300, '#7a766e', 2.4),
    { id: 'linha-topo', kind: 'shape', name: 'Linha do topo', shape: 'line', x: 0.063, y: 0.113,
      width: 0.874, height: 0.002, rotation: 0, opacity: 1, visible: true, locked: false, color: '#c9c4b8' },
    { id: 'barra-titulo', kind: 'shape', name: 'Barra laranja', shape: 'bar', x: 0.063, y: 0.932,
      width: 0.008, height: 0.046, rotation: 0, opacity: 1, visible: true, locked: false, color: '#f26a1b' },
    textLayer('titulo', 'Título do projeto', 'QUARTO DE CASAL', 0.09, 0.938, 28, 500, '#242424', 1.2),
    textLayer('subtitulo', 'Cidade e estado', 'ARACAJU • SERGIPE', 0.09, 0.968, 19, 300, '#7a766e', 2.2),
    logoLayer(),
  ]
}

export interface StudioTemplate {
  id: string; name: string; detail: string; format: StudioFormat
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
export const STUDIO_TEMPLATES: StudioTemplate[] = [
  { id: 'portfolio', name: 'Portfólio de móveis planejados', detail: 'Layout MOVESCOLAR principal.', format: 'vertical', background: '#f4f1ea', accent: '#f26a1b', build: () => baseLayers() },
  { id: 'ambientes', name: 'Divulgação de ambientes', detail: 'Foto grande com chamada do ambiente.', format: 'vertical', background: '#f4f1ea', accent: '#f26a1b',
    build: variant((l) => setText(l, 'titulo', 'COZINHA PLANEJADA')) },
  { id: 'antes-depois', name: 'Antes e depois', detail: 'Duas fotos lado a lado.', format: 'square', background: '#f4f1ea', accent: '#f26a1b',
    build: () => [...baseLayers().filter((l) => l.kind !== 'photo'),
      photoLayer('foto-antes', 'main', 0.037, 0.17, 0.455, 0.62),
      photoLayer('foto-depois', 'second', 0.508, 0.17, 0.455, 0.62),
      textLayer('rotulo-antes', 'Rótulo antes', 'ANTES', 0.06, 0.795, 24, 500, '#242424', 2, 0.4),
      textLayer('rotulo-depois', 'Rótulo depois', 'DEPOIS', 0.53, 0.795, 24, 500, '#f26a1b', 2, 0.4)] },
  { id: 'projetos', name: 'Apresentação de projetos', detail: 'Projeto com título e cidade.', format: 'vertical', background: '#ffffff', accent: '#242424',
    build: variant((l) => setText(l, 'titulo', 'PROJETO ENTREGUE')) },
  { id: 'produtos', name: 'Divulgação de produtos', detail: 'Produto em destaque quadrado.', format: 'square', background: '#f4f1ea', accent: '#f26a1b',
    build: variant((l) => setText(l, 'titulo', 'DETALHE QUE FAZ DIFERENÇA')) },
  { id: 'promocoes', name: 'Promoções', detail: 'Chamada forte com selo editável.', format: 'vertical', background: '#242424', accent: '#f26a1b',
    build: variant((l) => [...setText(setText(l, 'titulo', 'CONDIÇÃO ESPECIAL', '#ffffff'), 'marca', 'MOVESCOLAR', '#ffffff'),
      { id: 'selo-promo', kind: 'shape', name: 'Selo da promoção', shape: 'circle', x: 0.76, y: 0.16, width: 0.18, height: 0.14,
        rotation: 0, opacity: 1, visible: true, locked: false, color: '#f26a1b' },
      { ...textLayer('texto-promo', 'Texto da promoção', 'PEÇA SEU ORÇAMENTO', 0.775, 0.215, 20, 500, '#ffffff', 1, 0.16), align: 'center' }]) },
  { id: 'depoimentos', name: 'Depoimentos de clientes', detail: 'Foto menor e fala do cliente.', format: 'vertical', background: '#f4f1ea', accent: '#f26a1b',
    build: variant((l) => [...setText(l, 'titulo', '“FICOU EXATAMENTE COMO SONHAMOS.”'),
      textLayer('cliente', 'Nome do cliente', 'CLIENTE MOVESCOLAR', 0.09, 0.905, 19, 300, '#7a766e', 2)]) },
  { id: 'institucional', name: 'Apresentação institucional', detail: 'Marca e posicionamento.', format: 'landscape', background: '#f4f1ea', accent: '#f26a1b',
    build: variant((l) => setText(l, 'titulo', 'MÓVEIS SOB MEDIDA EM ARACAJU')) },
  { id: 'instagram', name: 'Publicações para Instagram', detail: 'Feed vertical pronto.', format: 'vertical', background: '#f4f1ea', accent: '#f26a1b',
    build: variant((l) => setText(l, 'titulo', 'AMBIENTE PLANEJADO')) },
  { id: 'stories', name: 'Stories', detail: 'Tela cheia 1080 × 1920.', format: 'story', background: '#f4f1ea', accent: '#f26a1b',
    build: variant((l) => {
      const photo = l.find((x) => x.kind === 'photo'); if (photo) { photo.y = 0.14; photo.height = 0.68 }
      const title = l.find((x) => x.id === 'titulo'); if (title) title.y = 0.855
      const sub = l.find((x) => x.id === 'subtitulo'); if (sub) sub.y = 0.89
      const bar = l.find((x) => x.id === 'barra-titulo'); if (bar) bar.y = 0.848
      const logo = l.find((x) => x.kind === 'logo'); if (logo) logo.y = 0.745
      return setText(l, 'titulo', 'VEJA ESSE PROJETO')
    }) },
]

export function projectFromTemplate(templateId: string): StudioProject {
  const template = STUDIO_TEMPLATES.find((t) => t.id === templateId) ?? STUDIO_TEMPLATES[0]
  const layers = template.build()
  return { version: 1, templateId: template.id, format: template.format,
    background: template.background, accent: template.accent,
    adjustments: { ...DEFAULT_ADJUSTMENTS }, filter: 'natural', filterIntensity: 100,
    layers, selectedId: layers.find((l) => l.kind === 'photo')?.id ?? null,
    exportType: 'png', exportQuality: 92 }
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
    return { project: parsed.project, photos: parsed.photos ?? {} }
  } catch { return null }
}
