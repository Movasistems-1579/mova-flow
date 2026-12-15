import { describe, expect, it } from 'vitest'
import {
  DEFAULT_ADJUSTMENTS, FILTERS, STUDIO_FORMATS, STUDIO_TEMPLATES, applyCropRatio,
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
    expect(STUDIO_TEMPLATES).toHaveLength(10)
    const beforeAfter = projectFromTemplate('antes-depois')
    expect(beforeAfter.layers.filter((l) => l.kind === 'photo')).toHaveLength(2)
    expect(projectFromTemplate('portfolio').layers.some((l) => l.kind === 'logo')).toBe(true)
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
