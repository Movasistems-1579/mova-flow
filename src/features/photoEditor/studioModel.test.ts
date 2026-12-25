import { describe, expect, it } from 'vitest'
import {
  DEFAULT_ADJUSTMENTS, FILTERS, MOVESCOLAR_TYPOGRAPHY, STUDIO_FORMATS, STUDIO_TEMPLATES,
  TYPOGRAPHY_PRESETS, applyCropRatio, applyTypographyPreset,
  duplicateLayer, effectiveAdjustments, moveLayer, parseSavedProject, projectFromTemplate,
  pushHistory, redoProject, serializeProject, studioFileName, transformPixels, undoProject,
} from './studioModel.ts'

describe('MOVA Flow Photo Studio', () => {
  it('exporta os quatro formatos pedidos em PNG/JPG', () => {
    expect(STUDIO_FORMATS.vertical).toMatchObject({ width: 1080, height: 1350 })
    expect(STUDIO_FORMATS.square).toMatchObject({ width: 1080, height: 1080 })
    expect(STUDIO_FORMATS.story).toMatchObject({ width: 1080, height: 1920 })
    expect(STUDIO_FORMATS.landscape).toMatchObject({ width: 1920, height: 1080 })
    const project = projectFromTemplate('stories')
    expect(studioFileName(project)).toMatch(/\.png$/)
    project.exportType = 'jpg'
    expect(studioFileName(project)).toMatch(/\.jpg$/)
  })
  it('tem os sete filtros e intensidade ajustável', () => {
    expect(FILTERS.map((f) => f.label)).toEqual([
      'Natural', 'Profissional', 'Cinematográfico', 'Quente', 'Frio', 'Minimalista', 'Preto e branco',
    ])
    expect(effectiveAdjustments(DEFAULT_ADJUSTMENTS, 'preto-branco', 50).grayscale).toBe(50)
    expect(effectiveAdjustments(DEFAULT_ADJUSTMENTS, 'quente', 100).temperature).toBe(42)
  })
  it('ajustes alteram pixels: brilho, temperatura e preto e branco', () => {
    const bright = transformPixels(new Uint8ClampedArray([100, 100, 100, 255]),
      { ...DEFAULT_ADJUSTMENTS, brightness: 50 })
    expect(bright[0]).toBeGreaterThan(100)
    const warm = transformPixels(new Uint8ClampedArray([100, 100, 100, 255]),
      { ...DEFAULT_ADJUSTMENTS, temperature: 80 })
    expect(warm[0]).toBeGreaterThan(warm[2])
    const gray = transformPixels(new Uint8ClampedArray([200, 40, 20, 255]),
      { ...DEFAULT_ADJUSTMENTS, grayscale: 100 })
    expect(gray[0]).toBe(gray[1]); expect(gray[1]).toBe(gray[2])
  })
  it('modelos cobrem os dez usos pedidos e antes/depois tem duas fotos', () => {
    expect(STUDIO_TEMPLATES.filter(t => !t.collection)).toHaveLength(13)
    expect(STUDIO_TEMPLATES.map((t) => t.id)).toEqual(expect.arrayContaining(['natal', 'black-friday', 'dia-das-maes']))
    const beforeAfter = projectFromTemplate('antes-depois')
    expect(beforeAfter.layers.filter((l) => l.kind === 'photo')).toHaveLength(2)
    const marcas = beforeAfter.layers.filter((l) => l.id.startsWith('marca-') && l.kind === 'logo')
    expect(marcas).toHaveLength(2)
    expect(marcas.every((l) => l.kind === 'logo' && l.rotation === 0 && l.opacity < 1)).toBe(true)
    expect(projectFromTemplate('portfolio').layers.some((l) => l.kind === 'logo')).toBe(true)
  })
  it('tipografia segue a proporção estreita do criado-mudo em todos os modelos', () => {
    expect(MOVESCOLAR_TYPOGRAPHY).toMatchObject({
      brand: { fontSize: 24, fontWeight: 500, letterSpacing: 0, fontStretch: 0.88 },
      brandSub: { fontSize: 16, fontWeight: 400, letterSpacing: 0, fontStretch: 0.86 },
      title: { fontSize: 18, fontWeight: 500, letterSpacing: 0, fontStretch: 0.86 },
      subtitle: { fontSize: 16, fontWeight: 300, letterSpacing: 0, fontStretch: 0.84 },
    })
    for (const template of STUDIO_TEMPLATES.filter(t => !t.collection)) {
      const layers = projectFromTemplate(template.id).layers
      const byId = (id: string) => layers.find((l) => l.id === id)!
      expect(byId('marca')).toMatchObject({ fontSize: 24, letterSpacing: 0, fontStretch: 0.88 })
      expect(byId('marca-sub')).toMatchObject({ fontSize: 16, fontWeight: 400, letterSpacing: 0, fontStretch: 0.86 })
      expect(byId('titulo')).toMatchObject({ fontSize: 18, letterSpacing: 0, fontStretch: 0.86 })
      expect(byId('subtitulo')).toMatchObject({ fontSize: 16, fontWeight: 300, letterSpacing: 0, fontStretch: 0.84 })
      expect(byId('linha-topo').y).toBe(0.09)
      expect(byId('linha-rodape')).toBeTruthy()
    }
  })
  it('projeto salvo antigo migra a tipografia preservando o texto', () => {
    const old = projectFromTemplate('portfolio')
    delete old.typographyVersion
    old.layers = old.layers.filter((l) => l.id !== 'linha-rodape').map((l) =>
      l.id === 'marca' ? { ...l, fontSize: 35, letterSpacing: 1.5, y: 0.045 }
        : l.id === 'titulo' ? { ...l, text: 'COZINHA', fontSize: 28, letterSpacing: 1.2 } : l)
    const parsed = parseSavedProject(serializeProject(old, { main: null }))
    expect(parsed?.project.typographyVersion).toBe(2)
    expect(parsed?.project.layers.find((l) => l.id === 'marca'))
      .toMatchObject({ fontSize: 24, letterSpacing: 0, fontStretch: 0.88, y: 0.035 })
    expect(parsed?.project.layers.find((l) => l.id === 'titulo'))
      .toMatchObject({ text: 'COZINHA', fontSize: 18, letterSpacing: 0, fontStretch: 0.86 })
    expect(parsed?.project.layers.some((l) => l.id === 'linha-rodape')).toBe(true)
  })
  it('presets clássico e amplo são selecionáveis e preservam texto/foto', () => {
    expect(TYPOGRAPHY_PRESETS.map((preset) => preset.name))
      .toEqual(['MOVESCOLAR clássico', 'MOVESCOLAR amplo'])
    const classic = projectFromTemplate('portfolio')
    expect(classic.typographyPreset).toBe('movescolar-classico')
    const amplo = applyTypographyPreset(classic, 'movescolar-amplo')
    const byId = (project: typeof classic, id: string) => project.layers.find((l) => l.id === id)!
    expect(amplo.typographyPreset).toBe('movescolar-amplo')
    expect(byId(amplo, 'marca')).toMatchObject({ fontSize: 35, letterSpacing: 1.5, fontStretch: 1 })
    expect(byId(amplo, 'titulo')).toMatchObject({ fontSize: 28, letterSpacing: 1.2, fontStretch: 1 })
    expect(byId(amplo, 'linha-rodape').visible).toBe(false)
    const back = applyTypographyPreset(amplo, 'movescolar-classico')
    expect(byId(back, 'marca')).toMatchObject({ fontSize: 24, fontStretch: 0.88 })
    expect(byId(back, 'linha-rodape').visible).toBe(true)
    expect(byId(back, 'titulo').text).toBe(byId(classic, 'titulo').text)
    const story = applyTypographyPreset(projectFromTemplate('stories'), 'movescolar-amplo')
    expect(byId(story, 'titulo').y).toBe(0.855)
    expect(byId(story, 'subtitulo').y).toBe(0.89)
  })
  it('camadas movem, duplicam e desfazer/refazer restaura', () => {
    const project = projectFromTemplate('portfolio')
    const moved = moveLayer(project.layers, 'logo-movescolar', -1)
    expect(moved[moved.length - 2].id).toBe('logo-movescolar')
    const duplicated = duplicateLayer(project.layers, 'titulo')
    expect(duplicated.layers).toHaveLength(project.layers.length + 1)
    const changed = { ...project, background: '#000000' }
    const history = pushHistory({ past: [], future: [] }, project)
    const undone = undoProject(history, changed)
    expect(undone.project.background).toBe(project.background)
    expect(redoProject(undone.history, undone.project).project.background).toBe('#000000')
  })
  it('recorte por proporção e salvamento local serializam', () => {
    const project = projectFromTemplate('portfolio')
    const photo = project.layers.find((l) => l.kind === 'photo')!
    expect(applyCropRatio(photo, 1, 1080 / 1350).height).toBeCloseTo(photo.width * 0.8)
    const parsed = parseSavedProject(serializeProject(project, { main: 'data:image/jpeg;base64,x' }))
    expect(parsed?.project.templateId).toBe('portfolio')
    expect(parsed?.photos.main).toContain('data:image')
    expect(parseSavedProject('quebrado')).toBeNull()
  })
})
