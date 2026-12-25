import { useEffect, useMemo, useRef, useState } from 'react'
import '@fontsource/montserrat/latin-300.css'
import '@fontsource/montserrat/latin-ext-300.css'
import '@fontsource/montserrat/latin-400.css'
import '@fontsource/montserrat/latin-ext-400.css'
import '@fontsource/montserrat/latin-500.css'
import '@fontsource/montserrat/latin-ext-500.css'
import { MOVESCOLAR_LOGO_DATA_URL } from '../features/photoEditor/movescolarLogo.ts'
import { clamp } from '../features/photoEditor/photoEditorModel.ts'
import {
  ADJUSTMENT_LABELS, CROP_RATIOS, DEFAULT_ADJUSTMENTS, FILTERS, STUDIO_FORMATS, STUDIO_TEMPLATES,
  TYPOGRAPHY_PRESETS, applyCropRatio, applyTypographyPreset, duplicateLayer, layerId, moveLayer,
  isCraftTemplate, parseSavedProject, projectFromTemplate,
  pushHistory, redoProject, serializeProject, studioFileName, undoProject,
  type Adjustments, type History, type StudioFormat, type StudioLayer, type StudioProject,
  type TypographyPresetId,
} from '../features/photoEditor/studioModel.ts'
import { drawStudio, layerAtPoint } from '../features/photoEditor/studioRender.ts'
import { renderReel, reelDuration } from '../features/flowImprovements/reel.ts'
import { generateCaption, MOVESCOLAR_WHATSAPP, planCarousel, type CaptionStyle } from '../features/flowImprovements/improvements.ts'

type Tool = 'foto' | 'ajustes' | 'filtros' | 'texto' | 'camadas' | 'modelos' | 'carrossel' | 'video' | 'legenda' | 'antesdepois' | 'exportar'
const TOOLS: { id: Tool; label: string }[] = [
  { id: 'foto', label: 'Foto' }, { id: 'ajustes', label: 'Ajustes' }, { id: 'filtros', label: 'Filtros' },
  { id: 'texto', label: 'Texto' }, { id: 'camadas', label: 'Camadas' }, { id: 'modelos', label: 'Modelos' },
  { id: 'carrossel', label: 'Carrossel' }, { id: 'video', label: 'Vídeo' }, { id: 'legenda', label: 'Legenda' },
  { id: 'antesdepois', label: 'Antes/depois' }, { id: 'exportar', label: 'Exportar' },
]
const SAVE_KEY = 'mova-flow-photo-studio-dev-v1'
const ICONS = ['★', '●', '◆', '♥', '✓', '⌂', '☎', '✉']

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image(); image.onload = () => resolve(image); image.onerror = reject; image.src = src
  })
}
function downscaleDataUrl(image: HTMLImageElement) {
  const max = 1600; const scale = Math.min(1, max / Math.max(image.naturalWidth, image.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(image.naturalWidth * scale); canvas.height = Math.round(image.naturalHeight * scale)
  canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.86)
}

export function PhotoEditorPanel(props: { initialFormat?: StudioFormat; initialTemplate?: string; initialTexts?: Record<string, string>; initialTool?: Tool } = {}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const photoSlotRef = useRef<'main' | 'second'>('main')
  const pointersRef = useRef(new Map<number, { x: number; y: number }>())
  const dragRef = useRef<{ id: string; startX: number; startY: number; layerX: number; layerY: number; moved: boolean } | null>(null)
  const pinchRef = useRef<{ distance: number; zoom: number; width: number } | null>(null)
  const [tool, setTool] = useState<Tool>(props.initialTool ?? 'foto')
  const [project, setProject] = useState<StudioProject>(() => {
    const saved = parseSavedProject(localStorage.getItem(SAVE_KEY))
    if (saved && !props.initialTemplate) return saved.project
    const initial = projectFromTemplate(props.initialTemplate ?? 'portfolio')
    if (props.initialFormat) initial.format = props.initialFormat
    for (const [id, text] of Object.entries(props.initialTexts ?? {})) {
      const layer = initial.layers.find((l) => l.id === id); if (layer) layer.text = text
    }
    return initial
  })
  const [history, setHistory] = useState<History>({ past: [], future: [] })
  const [photos, setPhotos] = useState<Record<string, HTMLImageElement | null>>({ main: null, second: null })
  const [photoData, setPhotoData] = useState<Record<string, string | null>>(() =>
    parseSavedProject(localStorage.getItem(SAVE_KEY))?.photos ?? { main: null, second: null })
  const [logo, setLogo] = useState<HTMLImageElement | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [compare, setCompare] = useState<number | null>(null)
  const carouselRef = useRef<HTMLInputElement>(null)
  const [carousel, setCarousel] = useState<{ name: string; image: HTMLImageElement; url: string }[]>([])
  const [captionStyle, setCaptionStyle] = useState<CaptionStyle>('direta')
  const [captionAmbiente, setCaptionAmbiente] = useState('')
  const [captionCidade, setCaptionCidade] = useState('Aracaju/SE')
  const [captionDetalhe, setCaptionDetalhe] = useState('')
  const [captionText, setCaptionText] = useState('')
  const selected = useMemo(() => project.layers.find((l) => l.id === project.selectedId) ?? null, [project])

  useEffect(() => { loadImage(MOVESCOLAR_LOGO_DATA_URL).then(setLogo).catch(() => undefined) }, [])
  useEffect(() => {
    for (const slot of ['main', 'second']) {
      const data = photoData[slot]
      if (data && !photos[slot]) loadImage(data).then((image) =>
        setPhotos((p) => ({ ...p, [slot]: image }))).catch(() => undefined)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    Promise.all([300, 400, 500].map((w) => document.fonts.load(`${w} 28px Montserrat`)))
      .catch(() => undefined)
      .finally(() => { if (canvasRef.current) drawStudio(canvasRef.current, project, photos, logo, { maxWidth: 760, compare, selectedId: project.selectedId }) })
  }, [project, photos, logo, compare])
  useEffect(() => {
    try { localStorage.setItem(SAVE_KEY, serializeProject(project, photoData)) } catch { /* foto grande: projeto continua em memória */ }
  }, [project, photoData])

  function commit(next: StudioProject, record = true) {
    if (record) setHistory((h) => pushHistory(h, project))
    setProject(next)
  }
  function patchProject(patch: Partial<StudioProject>, record = true) { commit({ ...project, ...patch }, record) }
  function patchLayer(id: string, patch: Partial<StudioLayer>, record = true) {
    const manualType = ['marca', 'marca-sub', 'titulo', 'subtitulo'].includes(id)
      && ('fontSize' in patch || 'fontWeight' in patch || 'letterSpacing' in patch || 'fontStretch' in patch)
    commit({ ...project, typographyPreset: manualType ? undefined : project.typographyPreset,
      layers: project.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)) }, record)
  }
  function applyPreset(presetId: TypographyPresetId) {
    commit(applyTypographyPreset(project, presetId))
    const preset = TYPOGRAPHY_PRESETS.find((item) => item.id === presetId)
    setNotice(`Preset ${preset?.name ?? ''} aplicado ao topo e rodapé. Foto e textos continuam editáveis.`)
  }
  function undo() { const result = undoProject(history, project); setHistory(result.history); setProject(result.project) }
  function redo() { const result = redoProject(history, project); setHistory(result.history); setProject(result.project) }

  async function choosePhoto(file: File | undefined) {
    if (!file) return
    if (!file.type.startsWith('image/')) { setNotice('Esse arquivo não é uma foto.'); return }
    const url = URL.createObjectURL(file)
    try {
      const image = await loadImage(url)
      const slot = photoSlotRef.current
      setPhotos((p) => ({ ...p, [slot]: image }))
      try { setPhotoData((p) => ({ ...p, [slot]: downscaleDataUrl(image) })) } catch { /* mantém original em memória */ }
      const layer = project.layers.find((l) => l.kind === 'photo' && (l.slot ?? 'main') === slot)
      if (layer) patchProject({ selectedId: layer.id })
      setNotice('Foto colocada. Arraste na prévia para mover a camada; use pinça ou zoom para enquadrar.')
    } catch { setNotice('Não consegui abrir essa foto. Tente outra imagem.') }
    finally { URL.revokeObjectURL(url) }
  }
  function openPhoto(slot: 'main' | 'second') { photoSlotRef.current = slot; fileRef.current?.click() }

  function pointerPosition(event: React.PointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    return { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height,
      clientX: event.clientX, clientY: event.clientY, rect }
  }
  function onPointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    event.currentTarget.setPointerCapture(event.pointerId)
    const pos = pointerPosition(event)
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (pointersRef.current.size === 2 && selected) {
      const [a, b] = [...pointersRef.current.values()]
      pinchRef.current = { distance: Math.hypot(a.x - b.x, a.y - b.y), zoom: selected.zoom ?? 1, width: selected.width }
      dragRef.current = null; return
    }
    const layer = layerAtPoint(project, pos.x, pos.y)
    if (layer) {
      if (project.selectedId !== layer.id) patchProject({ selectedId: layer.id }, false)
      dragRef.current = { id: layer.id, startX: pos.x, startY: pos.y, layerX: layer.x, layerY: layer.y, moved: false }
    }
  }
  function onPointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!pointersRef.current.has(event.pointerId)) return
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (pointersRef.current.size === 2 && pinchRef.current && selected && !selected.locked) {
      const [a, b] = [...pointersRef.current.values()]
      const ratio = Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, pinchRef.current.distance)
      if (selected.kind === 'photo') patchLayer(selected.id, { zoom: clamp(pinchRef.current.zoom * ratio, 1, 3) }, false)
      else patchLayer(selected.id, { width: clamp(pinchRef.current.width * ratio, 0.04, 1) }, false)
      return
    }
    const drag = dragRef.current
    if (!drag) return
    const pos = pointerPosition(event)
    const layer = project.layers.find((l) => l.id === drag.id)
    if (!layer || layer.locked) return
    if (!drag.moved) { setHistory((h) => pushHistory(h, project)); drag.moved = true }
    // Arrastar foto enquadra dentro da moldura; arrastar outras camadas move a camada.
    if (layer.kind === 'photo' && photos[layer.slot ?? 'main']) {
      patchLayer(layer.id, {
        offsetX: clamp((layer.offsetX ?? 0) + (pos.x - drag.startX) * 2.4, -1, 1),
        offsetY: clamp((layer.offsetY ?? 0) + (pos.y - drag.startY) * 2.4, -1, 1),
      }, false)
      drag.startX = pos.x; drag.startY = pos.y
    } else {
      patchLayer(layer.id, { x: clamp(drag.layerX + pos.x - drag.startX, -0.2, 1),
        y: clamp(drag.layerY + pos.y - drag.startY, -0.2, 1) }, false)
    }
  }
  function endPointer(event: React.PointerEvent<HTMLCanvasElement>) {
    pointersRef.current.delete(event.pointerId); dragRef.current = null; pinchRef.current = null
  }

  function addText() {
    const layer: StudioLayer = { id: layerId('texto'), kind: 'text', name: 'Texto livre', text: 'Novo texto',
      x: 0.12, y: 0.42, width: 0.72, height: 0.08, rotation: 0, opacity: 1, visible: true, locked: false,
      fontSize: 32, fontWeight: 500, color: '#242424', letterSpacing: 0, align: 'left', shadow: 0, outline: 0, outlineColor: '#ffffff' }
    commit({ ...project, layers: [...project.layers, layer], selectedId: layer.id }); setTool('texto')
  }
  function addElement(kind: 'shape' | 'icon' | 'decor', value: string) {
    const layer: StudioLayer = { id: layerId(kind), kind, name: kind === 'icon' ? `Ícone ${value}` : kind === 'decor' ? 'Elemento decorativo' : 'Forma',
      x: 0.42, y: 0.42, width: kind === 'decor' ? 0.24 : 0.16, height: 0.1, rotation: 0, opacity: 1,
      visible: true, locked: false, color: project.accent, glyph: value, fontSize: 64,
      shape: value === 'circle' ? 'circle' : value === 'bar' ? 'bar' : 'rect' }
    commit({ ...project, layers: [...project.layers, layer], selectedId: layer.id }); setTool('camadas')
  }
  function applyTemplate(id: string) {
    let next = projectFromTemplate(id)
    next.adjustments = project.adjustments; next.filter = project.filter; next.filterIntensity = project.filterIntensity
    if (project.typographyPreset) next = applyTypographyPreset(next, project.typographyPreset)
    commit(next); setNotice('Modelo aplicado. Foto, textos, cores e posições continuam editáveis.')
  }
  async function download() {
    if (!photos.main) { setNotice('Escolha uma foto primeiro.'); openPhoto('main'); return }
    await Promise.all([300, 400, 500].map((w) => document.fonts.load(`${w} 28px Montserrat`))).catch(() => undefined)
    const canvas = document.createElement('canvas')
    drawStudio(canvas, project, photos, logo)
    const type = project.exportType === 'jpg' ? 'image/jpeg' : 'image/png'
    canvas.toBlob((blob) => {
      if (!blob) { setNotice('Não consegui gerar o arquivo agora.'); return }
      const url = URL.createObjectURL(blob); const link = document.createElement('a')
      link.href = url; link.download = studioFileName(project); document.body.appendChild(link); link.click(); link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 4000)
      const f = STUDIO_FORMATS[project.format]
      setNotice(`${project.exportType.toUpperCase()} pronto em ${f.width} × ${f.height}. Nada foi publicado.`)
    }, type, project.exportQuality / 100)
  }

  async function chooseCarousel(files: FileList | null) {
    if (!files?.length) return
    const picked = [...files].filter((f) => f.type.startsWith('image/')).slice(0, 10)
    const loaded: { name: string; image: HTMLImageElement; url: string }[] = []
    for (const file of picked) {
      const url = URL.createObjectURL(file)
      try { loaded.push({ name: file.name, image: await loadImage(url), url }) } catch { URL.revokeObjectURL(url) }
    }
    setCarousel(loaded)
    setNotice(loaded.length ? `${loaded.length} foto(s) no carrossel. Mesmo modelo, 1080 × 1350 cada uma.`
      : 'Nenhuma foto válida foi escolhida.')
  }
  const [reel, setReel] = useState<{ busy: boolean; progress: number; url: string | null; ext: string }>({ busy: false, progress: 0, url: null, ext: 'mp4' })
  async function makeReel() {
    if (carousel.length < 2) { setNotice('Para o vídeo, escolha de 2 a 5 fotos na aba Carrossel.'); setTool('carrossel'); return }
    setReel((r) => ({ ...r, busy: true, progress: 0, url: null }))
    try {
      await Promise.all([300, 400, 500].map((w) => document.fonts.load(`${w} 28px Montserrat`))).catch(() => undefined)
      const slides = carousel.slice(0, 5).map((item) => {
        const canvas = document.createElement('canvas')
        drawStudio(canvas, { ...project, format: 'vertical' }, { main: item.image, second: null }, logo)
        return canvas
      })
      const { blob, ext } = await renderReel(slides, logo, (progress) => setReel((r) => ({ ...r, progress })))
      setReel({ busy: false, progress: 1, url: URL.createObjectURL(blob), ext })
      setNotice('Vídeo pronto. Toque em Baixar vídeo. Nada foi publicado.')
    } catch (e) {
      setReel((r) => ({ ...r, busy: false }))
      setNotice(e instanceof Error ? e.message : 'Não consegui gerar o vídeo.')
    }
  }
  async function downloadCarousel() {
    if (!carousel.length) { setNotice('Escolha as fotos do carrossel primeiro.'); carouselRef.current?.click(); return }
    await Promise.all([300, 400, 500].map((w) => document.fonts.load(`${w} 28px Montserrat`))).catch(() => undefined)
    const slides = planCarousel(carousel.length)
    for (const [i, item] of carousel.entries()) {
      const canvas = document.createElement('canvas')
      drawStudio(canvas, { ...project, format: 'vertical' }, { main: item.image, second: null }, logo)
      await new Promise<void>((resolve) => canvas.toBlob((blob) => {
        if (blob) {
          const url = URL.createObjectURL(blob); const link = document.createElement('a')
          link.href = url; link.download = slides[i].fileName; document.body.appendChild(link); link.click(); link.remove()
          window.setTimeout(() => URL.revokeObjectURL(url), 4000)
        }
        resolve()
      }, 'image/png'))
      await new Promise((r) => window.setTimeout(r, 350))
    }
    setNotice(`Carrossel pronto: ${carousel.length} imagem(ns) 1080 × 1350 numeradas. Nada foi publicado.`)
  }
  function makeCaption() {
    const title = project.layers.find((l) => l.id === 'titulo')?.text ?? ''
    const text = generateCaption({ ambiente: captionAmbiente || title, cidade: captionCidade, detalhe: captionDetalhe, whatsapp: MOVESCOLAR_WHATSAPP }, captionStyle)
    setCaptionText(text); setNotice('Legenda pronta. Confira, ajuste se quiser e toque em Copiar legenda.')
  }
  async function copyCaption() {
    const text = captionText || generateCaption({ ambiente: captionAmbiente, cidade: captionCidade, detalhe: captionDetalhe }, captionStyle)
    setCaptionText(text)
    try { await navigator.clipboard.writeText(text); setNotice('Legenda copiada. É só colar no Instagram.') }
    catch { setNotice('Não consegui copiar sozinho: selecione o texto da legenda e copie manualmente.') }
  }
  function startBeforeAfter() {
    let next = projectFromTemplate('antes-depois')
    next.adjustments = project.adjustments; next.filter = project.filter; next.filterIntensity = project.filterIntensity
    if (project.typographyPreset) next = applyTypographyPreset(next, project.typographyPreset)
    next.format = 'vertical'; commit(next)
    setNotice('Modelo antes/depois aplicado em 1080 × 1350. Escolha a foto do antes e a do depois.')
  }

  const slider = (label: string, value: number, min: number, max: number, step: number,
    onChange: (v: number) => void, disabled = false) => (
    <div className="field studio-slider" key={label}>
      <label>{label} <span>{Math.round(value * (step < 0.1 ? 100 : 1))}{step < 0.1 ? '%' : ''}</span></label>
      <input type="range" min={min} max={max} step={step} value={value} disabled={disabled}
        aria-label={label} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  )

  const presetPicker = isCraftTemplate(project.templateId) ? <p className="hint">Este modelo tem composição e tipografia próprias. Selecione e edite cada camada de texto.</p> : (
    <div className="field">
      <label>Preset de tipografia e layout</label>
      <div className="studio-template-list">
        {TYPOGRAPHY_PRESETS.map((preset) =>
          <button key={preset.id} type="button" className={project.typographyPreset === preset.id ? 'active' : ''}
            aria-pressed={project.typographyPreset === preset.id} onClick={() => applyPreset(preset.id)}>
            <strong>{preset.name}</strong><span>{preset.detail}</span>
          </button>)}
      </div>
      <p className="hint">Aplica tamanhos, pesos e espaçamentos do topo e rodapé. Exporta igual em PNG/JPG.</p>
    </div>
  )

  return (
    <div className="photo-editor studio">
      <section className="panel photo-editor-intro">
        <div><h2>Mesa de criação <span className="studio-dev">STUDIO</span></h2>
          <p className="muted">Editor profissional MOVESCOLAR. A foto fica neste aparelho, o projeto salva local e nada é publicado daqui.</p></div>
        <div className="actions wrap">
          <button type="button" className="btn" disabled={!history.past.length} onClick={undo}>Desfazer</button>
          <button type="button" className="btn" disabled={!history.future.length} onClick={redo}>Refazer</button>
          <button type="button" className="btn btn-dark" onClick={() => openPhoto('main')}>{photos.main ? 'Trocar foto' : 'Escolher foto'}</button>
          <button type="button" className="btn" onClick={download}>Exportar</button>
        </div>
        <input ref={fileRef} className="photo-editor-file" type="file" accept="image/*" aria-label="Escolher foto"
          onChange={(e) => { void choosePhoto(e.target.files?.[0]); e.target.value = '' }} />
        {notice && <p className="notice notice-ok" role="status">{notice}</p>}
      </section>

      <div className="photo-editor-grid studio-grid">
        <section className="panel photo-editor-preview-panel" aria-label="Prévia do Photo Studio">
          <canvas ref={canvasRef} className="photo-editor-canvas is-draggable" width={760} height={950}
            aria-label="Prévia editável. Toque numa camada e arraste; pinça ajusta zoom."
            onPointerDown={onPointerDown} onPointerMove={onPointerMove}
            onPointerUp={endPointer} onPointerCancel={endPointer} />
          <div className="actions wrap studio-compare">
            <button type="button" className="btn btn-small" aria-pressed={compare !== null}
              onClick={() => setCompare(compare === null ? 0.5 : null)}>
              {compare === null ? 'Comparar antes/depois' : 'Voltar à edição'}
            </button>
            {compare !== null && <input type="range" min="0" max="1" step="0.01" value={compare}
              aria-label="Divisão antes e depois" onChange={(e) => setCompare(Number(e.target.value))} />}
          </div>
          <p className="hint">Camada selecionada: {selected?.name ?? 'nenhuma'}. Arraste textos/elementos; na foto, arraste para enquadrar.</p>
        </section>

        <section className="panel photo-editor-controls studio-controls" aria-label="Ferramentas do Photo Studio">
          <nav className="studio-tools" aria-label="Ferramentas de edição">
            {TOOLS.map((item) => <button key={item.id} type="button" className={tool === item.id ? 'active' : ''}
              aria-pressed={tool === item.id} onClick={() => setTool(item.id)}>{item.label}</button>)}
          </nav>

          {tool === 'foto' && <div className="studio-pane">
            <h2>Foto e recorte</h2>
            <div className="actions wrap">
              <button type="button" className="btn" onClick={() => openPhoto('main')}>Foto principal</button>
              <button type="button" className="btn" onClick={() => openPhoto('second')}>Foto 2 (antes/depois)</button>
            </div>
            <div className="field"><label>Formato da arte</label>
              <div className="studio-chip-grid">{(Object.keys(STUDIO_FORMATS) as StudioFormat[]).map((format) =>
                <button key={format} type="button" className={project.format === format ? 'active' : ''}
                  onClick={() => patchProject({ format })}>{STUDIO_FORMATS[format].label}<span>{STUDIO_FORMATS[format].width} × {STUDIO_FORMATS[format].height}</span></button>)}</div>
            </div>
            {selected?.kind === 'photo' ? <>
              {slider('Zoom da foto', selected.zoom ?? 1, 1, 3, 0.01, (v) => patchLayer(selected.id, { zoom: v }, false))}
              {slider('Posição horizontal do recorte', selected.offsetX ?? 0, -1, 1, 0.01, (v) => patchLayer(selected.id, { offsetX: v }, false))}
              {slider('Posição vertical do recorte', selected.offsetY ?? 0, -1, 1, 0.01, (v) => patchLayer(selected.id, { offsetY: v }, false))}
              {slider('Largura da moldura', selected.width, 0.2, 1, 0.01, (v) => patchLayer(selected.id, { width: v }, false))}
              {slider('Altura da moldura', selected.height, 0.12, 0.95, 0.01, (v) => patchLayer(selected.id, { height: v }, false))}
              {slider('Margem esquerda', selected.x, 0, 0.8, 0.01, (v) => patchLayer(selected.id, { x: v }, false))}
              {slider('Margem superior', selected.y, 0, 0.85, 0.01, (v) => patchLayer(selected.id, { y: v }, false))}
              {slider('Rotação da foto', selected.rotation, -180, 180, 1, (v) => patchLayer(selected.id, { rotation: v }, false))}
              {slider('Borda', selected.borderWidth ?? 0, 0, 24, 1, (v) => patchLayer(selected.id, { borderWidth: v }, false))}
              {slider('Cantos arredondados', selected.radius ?? 0, 0, 80, 1, (v) => patchLayer(selected.id, { radius: v }, false))}
              <div className="field"><label>Proporção do recorte</label><div className="actions wrap">
                {CROP_RATIOS.map((crop) => <button key={crop.id} type="button" className="btn btn-small"
                  onClick={() => patchLayer(selected.id, applyCropRatio(selected, crop.ratio,
                    STUDIO_FORMATS[project.format].width / STUDIO_FORMATS[project.format].height))}>{crop.label}</button>)}
              </div></div>
              <div className="actions wrap">
                <button type="button" className="btn btn-small" onClick={() => patchLayer(selected.id, { flipX: !selected.flipX })}>Espelhar horizontal</button>
                <button type="button" className="btn btn-small" onClick={() => patchLayer(selected.id, { flipY: !selected.flipY })}>Espelhar vertical</button>
                <button type="button" className="btn btn-small" onClick={() => patchLayer(selected.id, { zoom: 1, offsetX: 0, offsetY: 0, rotation: 0 })}>Centralizar</button>
              </div>
              <div className="field"><label htmlFor="cor-borda">Cor da borda</label>
                <input id="cor-borda" type="color" value={selected.borderColor ?? '#242424'}
                  onChange={(e) => patchLayer(selected.id, { borderColor: e.target.value }, false)} /></div>
            </> : <p className="hint">Selecione a camada Fotografia na prévia ou em Camadas para recortar.</p>}
            <div className="form-grid">
              <div className="field"><label htmlFor="cor-fundo">Cor do fundo</label>
                <input id="cor-fundo" type="color" value={project.background} onChange={(e) => patchProject({ background: e.target.value }, false)} /></div>
              <div className="field"><label htmlFor="cor-destaque">Cor de destaque</label>
                <input id="cor-destaque" type="color" value={project.accent} onChange={(e) => patchProject({ accent: e.target.value }, false)} /></div>
            </div>
          </div>}

          {tool === 'ajustes' && <div className="studio-pane"><h2>Ajustes de imagem</h2>
            {(Object.keys(ADJUSTMENT_LABELS) as (keyof Adjustments)[]).map((key) =>
              slider(ADJUSTMENT_LABELS[key], project.adjustments[key], key === 'vignette' || key === 'blur' || key === 'sharpness' ? 0 : -100, 100, 1,
                (v) => patchProject({ adjustments: { ...project.adjustments, [key]: v } }, false)))}
            <button type="button" className="btn" onClick={() => patchProject({ adjustments: { ...DEFAULT_ADJUSTMENTS } })}>Zerar ajustes</button>
          </div>}

          {tool === 'filtros' && <div className="studio-pane"><h2>Filtros</h2>
            <div className="studio-chip-grid">{FILTERS.map((filter) =>
              <button key={filter.id} type="button" className={project.filter === filter.id ? 'active' : ''}
                onClick={() => patchProject({ filter: filter.id })}>{filter.label}</button>)}</div>
            {slider('Intensidade do filtro', project.filterIntensity, 0, 100, 1,
              (v) => patchProject({ filterIntensity: v }, false))}
            <button type="button" className="btn" onClick={() => setCompare(compare === null ? 0.5 : null)}>
              {compare === null ? 'Ver antes/depois' : 'Esconder comparação'}</button>
          </div>}

          {tool === 'texto' && <div className="studio-pane"><h2>Textos</h2>
            {presetPicker}
            <button type="button" className="btn btn-dark" onClick={addText}>Adicionar texto</button>
            {selected?.kind === 'text' ? <>
              <div className="field"><label htmlFor="texto-camada">Texto selecionado</label>
                <textarea id="texto-camada" rows={3} value={selected.text ?? ''}
                  onChange={(e) => patchLayer(selected.id, { text: e.target.value }, false)} /></div>
              {slider('Tamanho', selected.fontSize ?? 28, 12, 120, 1, (v) => patchLayer(selected.id, { fontSize: v }, false))}
              {slider('Espaçamento entre letras', selected.letterSpacing ?? 0, 0, 12, 0.5, (v) => patchLayer(selected.id, { letterSpacing: v }, false))}
              {slider('Largura da letra', selected.fontStretch ?? 1, 0.7, 1.1, 0.01, (v) => patchLayer(selected.id, { fontStretch: v }, false))}
              {slider('Opacidade', selected.opacity, 0.1, 1, 0.01, (v) => patchLayer(selected.id, { opacity: v }, false))}
              {slider('Sombra', selected.shadow ?? 0, 0, 30, 1, (v) => patchLayer(selected.id, { shadow: v }, false))}
              {slider('Contorno', selected.outline ?? 0, 0, 8, 0.5, (v) => patchLayer(selected.id, { outline: v }, false))}
              {slider('Rotação', selected.rotation, -180, 180, 1, (v) => patchLayer(selected.id, { rotation: v }, false))}
              {slider('Largura da caixa', selected.width, 0.15, 1, 0.01, (v) => patchLayer(selected.id, { width: v }, false))}
              <div className="form-grid">
                <div className="field"><label htmlFor="peso-texto">Fonte Montserrat</label>
                  <select id="peso-texto" value={selected.fontWeight ?? 400}
                    onChange={(e) => patchLayer(selected.id, { fontWeight: Number(e.target.value) as 300 | 400 | 500 })}>
                    <option value={300}>Light 300</option><option value={400}>Regular 400</option><option value={500}>Medium 500</option>
                  </select></div>
                <div className="field"><label htmlFor="alinhamento">Alinhamento</label>
                  <select id="alinhamento" value={selected.align ?? 'left'}
                    onChange={(e) => patchLayer(selected.id, { align: e.target.value as StudioLayer['align'] })}>
                    <option value="left">Esquerda</option><option value="center">Centro</option><option value="right">Direita</option>
                  </select></div>
                <div className="field"><label htmlFor="cor-texto">Cor do texto</label>
                  <input id="cor-texto" type="color" value={selected.color ?? '#242424'}
                    onChange={(e) => patchLayer(selected.id, { color: e.target.value }, false)} /></div>
                <div className="field"><label htmlFor="cor-contorno">Cor do contorno</label>
                  <input id="cor-contorno" type="color" value={selected.outlineColor ?? '#ffffff'}
                    onChange={(e) => patchLayer(selected.id, { outlineColor: e.target.value }, false)} /></div>
              </div>
            </> : <p className="hint">Toque num texto da prévia ou escolha em Camadas. Dá para arrastar direto sobre a imagem.</p>}
          </div>}

          {tool === 'camadas' && <div className="studio-pane"><h2>Camadas e elementos</h2>
            <div className="actions wrap">
              <button type="button" className="btn btn-small" onClick={addText}>+ Texto</button>
              <button type="button" className="btn btn-small" onClick={() => addElement('shape', 'rect')}>+ Retângulo</button>
              <button type="button" className="btn btn-small" onClick={() => addElement('shape', 'circle')}>+ Círculo</button>
              <button type="button" className="btn btn-small" onClick={() => addElement('shape', 'bar')}>+ Barra</button>
              <button type="button" className="btn btn-small" onClick={() => addElement('decor', 'dots')}>+ Decorativo</button>
            </div>
            <div className="actions wrap" aria-label="Adicionar ícone">
              {ICONS.map((icon) => <button key={icon} type="button" className="btn btn-small" aria-label={`Adicionar ícone ${icon}`}
                onClick={() => addElement('icon', icon)}>{icon}</button>)}
            </div>
            <ul className="studio-layers">
              {[...project.layers].reverse().map((layer) => <li key={layer.id}
                className={project.selectedId === layer.id ? 'active' : ''}>
                <button type="button" className="studio-layer-name" onClick={() => patchProject({ selectedId: layer.id }, false)}>
                  {layer.name}<span>{layer.kind}{layer.locked ? ' · bloqueada' : ''}{!layer.visible ? ' · oculta' : ''}</span>
                </button>
                <div className="actions">
                  <button type="button" className="btn btn-small" aria-label={`Subir ${layer.name}`}
                    onClick={() => patchProject({ layers: moveLayer(project.layers, layer.id, 1) })}>↑</button>
                  <button type="button" className="btn btn-small" aria-label={`Descer ${layer.name}`}
                    onClick={() => patchProject({ layers: moveLayer(project.layers, layer.id, -1) })}>↓</button>
                  <button type="button" className="btn btn-small" aria-label={`${layer.visible ? 'Ocultar' : 'Mostrar'} ${layer.name}`}
                    onClick={() => patchLayer(layer.id, { visible: !layer.visible })}>{layer.visible ? 'Ocultar' : 'Mostrar'}</button>
                  <button type="button" className="btn btn-small" aria-label={`${layer.locked ? 'Desbloquear' : 'Bloquear'} ${layer.name}`}
                    onClick={() => patchLayer(layer.id, { locked: !layer.locked })}>{layer.locked ? 'Liberar' : 'Bloquear'}</button>
                  <button type="button" className="btn btn-small" onClick={() => {
                    const result = duplicateLayer(project.layers, layer.id)
                    commit({ ...project, layers: result.layers, selectedId: result.copyId })
                  }}>Duplicar</button>
                  <button type="button" className="btn btn-small btn-danger" onClick={() =>
                    commit({ ...project, layers: project.layers.filter((l) => l.id !== layer.id), selectedId: null })}>Excluir</button>
                </div>
              </li>)}
            </ul>
            {selected && selected.kind !== 'photo' && selected.kind !== 'text' && <>
              {slider('Largura do elemento', selected.width, 0.03, 1, 0.01, (v) => patchLayer(selected.id, { width: v }, false))}
              {slider('Altura do elemento', selected.height, 0.01, 0.8, 0.01, (v) => patchLayer(selected.id, { height: v }, false))}
              {slider('Opacidade', selected.opacity, 0.1, 1, 0.01, (v) => patchLayer(selected.id, { opacity: v }, false))}
              {slider('Rotação', selected.rotation, -180, 180, 1, (v) => patchLayer(selected.id, { rotation: v }, false))}
              <div className="field"><label htmlFor="cor-elemento">Cor do elemento</label>
                <input id="cor-elemento" type="color" value={selected.color ?? project.accent}
                  onChange={(e) => patchLayer(selected.id, { color: e.target.value }, false)} /></div>
            </>}
          </div>}

          {tool === 'modelos' && <div className="studio-pane"><h2>Modelos profissionais</h2>
            {presetPicker}
            <div className="studio-template-list">{STUDIO_TEMPLATES.map((template) =>
              <button key={template.id} type="button" className={project.templateId === template.id ? 'active' : ''}
                onClick={() => applyTemplate(template.id)}>
                <strong>{template.name}</strong><span>{template.detail} · {STUDIO_FORMATS[template.format].width} × {STUDIO_FORMATS[template.format].height}</span>
              </button>)}</div>
            <p className="hint">Trocar de modelo mantém foto e ajustes. Textos, cores e posições voltam ao desenho do modelo e seguem editáveis.</p>
          </div>}

          {tool === 'carrossel' && <div className="studio-pane"><h2>Carrossel do Instagram</h2>
            <p className="hint">Escolha várias fotos de uma vez. Todas saem no mesmo modelo atual, em 1080 × 1350, numeradas na ordem.</p>
            <input ref={carouselRef} className="photo-editor-file" type="file" accept="image/*" multiple
              aria-label="Escolher fotos do carrossel" onChange={(e) => { void chooseCarousel(e.target.files); e.target.value = '' }} />
            <div className="actions wrap">
              <button type="button" className="btn btn-dark" onClick={() => carouselRef.current?.click()}>Escolher fotos (até 10)</button>
              <button type="button" className="btn" disabled={!carousel.length} onClick={() => void downloadCarousel()}>
                Baixar carrossel ({carousel.length})</button>
            </div>
            {carousel.length > 0 && <ol className="studio-layers">{carousel.map((item, i) =>
              <li key={item.url}><span className="studio-layer-name">{i + 1}/{carousel.length} · {item.name}
                <span>1080 × 1350 · mesmo modelo</span></span></li>)}</ol>}
            <p className="hint">Dica: ajuste modelo, título e preset antes de baixar. A ordem é a ordem escolhida.</p>
          </div>}

          {tool === 'video' && <div className="studio-pane"><h2>Vídeo curto (Reels)</h2>
            <p className="hint">Usa as fotos do Carrossel (de 2 a 5), no modelo atual, com transição suave e a logo MOVESCOLAR no final. Dura {Math.round(reelDuration(Math.min(5, Math.max(2, carousel.length))))} segundos e é gravado aqui no aparelho. Mantenha esta tela aberta até terminar.</p>
            <p className="hint">{carousel.length ? `${Math.min(5, carousel.length)} foto(s) escolhida(s).` : 'Nenhuma foto escolhida ainda.'}</p>
            <div className="actions wrap">
              <button type="button" className="btn btn-dark" disabled={reel.busy} onClick={() => void makeReel()}>
                {reel.busy ? `Gravando… ${Math.round(reel.progress * 100)}%` : 'Gerar vídeo'}</button>
              {reel.url && <a className="btn" href={reel.url} download={`movescolar-reel.${reel.ext}`}>Baixar vídeo</a>}
            </div>
            {reel.url && <video src={reel.url} controls playsInline muted style={{ width: '100%', maxWidth: 320, borderRadius: 12 }} />}
          </div>}

          {tool === 'legenda' && <div className="studio-pane"><h2>Legenda pronta do post</h2>
            <div className="field"><label htmlFor="legenda-ambiente">Ambiente</label>
              <input id="legenda-ambiente" value={captionAmbiente} placeholder="Ex.: Cozinha planejada"
                onChange={(e) => setCaptionAmbiente(e.target.value)} /></div>
            <div className="field"><label htmlFor="legenda-cidade">Cidade</label>
              <input id="legenda-cidade" value={captionCidade} onChange={(e) => setCaptionCidade(e.target.value)} /></div>
            <div className="field"><label htmlFor="legenda-detalhe">Detalhe (opcional)</label>
              <input id="legenda-detalhe" value={captionDetalhe} placeholder="Ex.: Bancada clara e gavetões verdes"
                onChange={(e) => setCaptionDetalhe(e.target.value)} /></div>
            <div className="field"><label htmlFor="legenda-estilo">Estilo</label>
              <select id="legenda-estilo" value={captionStyle} onChange={(e) => setCaptionStyle(e.target.value as CaptionStyle)}>
                <option value="direta">Direta</option><option value="emocional">Emocional</option><option value="venda">Venda</option>
              </select></div>
            <div className="actions wrap">
              <button type="button" className="btn btn-dark" onClick={makeCaption}>Gerar legenda</button>
              <button type="button" className="btn" onClick={() => void copyCaption()}>Copiar legenda</button>
            </div>
            <div className="field"><label htmlFor="legenda-texto">Texto do post (editável)</label>
              <textarea id="legenda-texto" rows={8} value={captionText}
                placeholder="Toque em Gerar legenda e o texto aparece aqui."
                onChange={(e) => setCaptionText(e.target.value)} /></div>
          </div>}

          {tool === 'antesdepois' && <div className="studio-pane"><h2>Antes e depois</h2>
            <p className="hint">Duas fotos lado a lado com os rótulos ANTES e DEPOIS, em 1080 × 1350.</p>
            <div className="actions wrap">
              <button type="button" className="btn btn-dark" onClick={startBeforeAfter}>Aplicar modelo antes/depois</button>
              <button type="button" className="btn" onClick={() => openPhoto('main')}>Foto do antes</button>
              <button type="button" className="btn" onClick={() => openPhoto('second')}>Foto do depois</button>
            </div>
            <p className="hint">{photos.main ? 'Antes: foto colocada.' : 'Antes: falta a foto.'}{' '}
              {photos.second ? 'Depois: foto colocada.' : 'Depois: falta a foto.'}</p>
            <button type="button" className="btn" onClick={() => setTool('exportar')}>Ir para exportar</button>
          </div>}

          {tool === 'exportar' && <div className="studio-pane"><h2>Exportar</h2>
            <div className="field"><label>Formato final</label><div className="studio-chip-grid">
              {(Object.keys(STUDIO_FORMATS) as StudioFormat[]).map((format) =>
                <button key={format} type="button" className={project.format === format ? 'active' : ''}
                  onClick={() => patchProject({ format })}>{STUDIO_FORMATS[format].label}<span>{STUDIO_FORMATS[format].width} × {STUDIO_FORMATS[format].height}</span></button>)}
            </div></div>
            <div className="actions wrap">
              <button type="button" className={`btn ${project.exportType === 'png' ? 'btn-dark' : ''}`}
                onClick={() => patchProject({ exportType: 'png' })}>PNG</button>
              <button type="button" className={`btn ${project.exportType === 'jpg' ? 'btn-dark' : ''}`}
                onClick={() => patchProject({ exportType: 'jpg' })}>JPG</button>
            </div>
            {slider('Qualidade JPG', project.exportQuality, 50, 100, 1,
              (v) => patchProject({ exportQuality: v }, false), project.exportType === 'png')}
            <button type="button" className="btn btn-dark photo-editor-download" onClick={download}>
              Baixar {project.exportType.toUpperCase()} {STUDIO_FORMATS[project.format].width} × {STUDIO_FORMATS[project.format].height}
            </button>
            <button type="button" className="btn" onClick={() => {
              localStorage.removeItem(SAVE_KEY); commit(projectFromTemplate('portfolio'))
              setPhotos({ main: null, second: null }); setPhotoData({ main: null, second: null })
              setNotice('Projeto local apagado deste aparelho.')
            }}>Apagar projeto salvo neste aparelho</button>
            <p className="hint">Projeto salva automaticamente neste navegador. A cópia salva da foto é reduzida para caber; exporte antes de fechar para manter a foto original em memória.</p>
          </div>}
        </section>
      </div>
      <nav className="studio-mobile-tools" aria-label="Ferramentas rápidas do editor">
        {TOOLS.map((item) => <button key={item.id} type="button" className={tool === item.id ? 'active' : ''}
          onClick={() => setTool(item.id)}>{item.label}</button>)}
      </nav>
    </div>
  )
}
