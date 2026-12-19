import { describe, expect, it } from 'vitest'
import {
  AUTOMATIONS, BEFORE_AFTER, CAROUSEL_FORMAT, automationStorageKey, defaultAutomationState,
  generateCaption, MOVESCOLAR_WHATSAPP, parseAutomationState, planCarousel, simulateAutomation,
} from './improvements.ts'

describe('carrossel 1080x1350', () => {
  it('numera slides e arquivos', () => {
    const slides = planCarousel(3)
    expect(CAROUSEL_FORMAT).toEqual({ width: 1080, height: 1350 })
    expect(slides.map((s) => s.label)).toEqual(['1/3', '2/3', '3/3'])
    expect(slides[1].fileName).toContain('02-de-03')
  })
  it('limita a 10 fotos', () => { expect(planCarousel(25)).toHaveLength(10) })
})

describe('legenda pronta', () => {
  it('gera texto com ambiente, cidade, chamada e hashtags', () => {
    const text = generateCaption({ ambiente: 'Cozinha planejada', cidade: 'Aracaju/SE' }, 'direta')
    expect(text).toContain('Cozinha planejada entregue em Aracaju/SE')
    expect(text).toContain('WhatsApp')
    expect(text).toContain('#MoveisSobMedida')
  })
  it('traz o WhatsApp quando informado', () => {
    expect(generateCaption({ whatsapp: MOVESCOLAR_WHATSAPP })).toContain('(79) 99924-9034')
  })
  it('estilos mudam o texto', () => {
    expect(generateCaption({}, 'emocional')).not.toEqual(generateCaption({}, 'venda'))
  })
})

describe('automações aguardando aprovação', () => {
  it('catálogo tem os 3 avisos novos + aprovado', () => {
    expect(AUTOMATIONS.map((a) => a.id)).toEqual([
      'orcamento-aprovado', 'parcela-vencendo', 'orcamento-parado-5d', 'movel-entregue-avaliacao'])
  })
  it('simulação nunca envia: fica aguardando aprovação', () => {
    const entry = simulateAutomation('parcela-vencendo', defaultAutomationState(),
      { cliente: 'Maria (fictícia)', valor: 'R$ 500', vencimento: '20/12' })
    expect(entry.status).toBe('aguardando_aprovacao')
    expect(entry.simulated).toBe(true)
    expect(entry.message).toContain('Maria (fictícia)')
    expect(entry.message).toContain('R$ 500')
  })
  it('desligado não prepara mensagem', () => {
    const state = { ...defaultAutomationState(), 'orcamento-parado-5d': false }
    expect(simulateAutomation('orcamento-parado-5d', state).status).toBe('desligado')
  })
  it('estado e chave são por empresa', () => {
    expect(automationStorageKey('empresa-a')).not.toEqual(automationStorageKey('empresa-b'))
    expect(parseAutomationState('{"parcela-vencendo":false}')['parcela-vencendo']).toBe(false)
    expect(parseAutomationState('lixo')['parcela-vencendo']).toBe(true)
  })
})

describe('antes e depois', () => {
  it('duas fotos, rótulos e formato vertical', () => {
    expect(BEFORE_AFTER.labels).toEqual(['ANTES', 'DEPOIS'])
    expect(BEFORE_AFTER.format).toEqual({ width: 1080, height: 1350 })
  })
})

describe('vídeo curto (Reels)', () => {
  it('troca de foto com mistura e termina na logo', async () => {
    const { reelFrameAt, reelDuration } = await import('./reel.ts')
    expect(reelDuration(4)).toBe(12)
    expect(reelFrameAt(0, 4)).toMatchObject({ index: 0, next: null, endCard: false })
    expect(reelFrameAt(2.25, 4)).toMatchObject({ index: 0, next: 1 })
    expect(reelFrameAt(2.6, 4)).toMatchObject({ index: 1 })
    expect(reelFrameAt(10.5, 4).endCard).toBe(true)
  })
})

describe('posts, calendário e depoimentos', () => {
  it('rascunho nasce para revisar, com WhatsApp', async () => {
    const { newDraft } = await import('./posts.ts')
    const d = newDraft({ titulo: 'Cozinha planejada', cidade: 'Aracaju/SE' })
    expect(d.status).toBe('para_revisar'); expect(d.legenda).toContain('(79) 99924-9034')
  })
  it('semana vai de segunda a domingo', async () => {
    const { weekDays } = await import('./posts.ts')
    const w = weekDays(new Date(2026, 11, 19)) // sábado
    expect(w).toHaveLength(7); expect(w[0].iso).toBe('2026-12-14'); expect(w[6].iso).toBe('2026-12-20')
  })
  it('só nota 5 vira card e texto longo é cortado', async () => {
    const { testimonialCard } = await import('./posts.ts')
    expect(testimonialCard({ id: '1', texto: 'Ficou lindo', cliente: 'Ana', nota: 4 })).toBeNull()
    const c = testimonialCard({ id: '2', texto: 'x'.repeat(200), cliente: '', nota: 5 })
    expect(c!.titulo.length).toBeLessThan(95); expect(c!.cliente).toBe('CLIENTE MOVESCOLAR')
  })
})
