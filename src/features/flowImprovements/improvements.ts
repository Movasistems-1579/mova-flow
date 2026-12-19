// Melhorias MOVA Flow 18/12/2026 — dev local, sem envio real.
// Tudo que é aviso nasce "aguardando_aprovacao". Nada sai sozinho para cliente.

export const CAROUSEL_FORMAT = { width: 1080, height: 1350 } as const
export const CAROUSEL_MAX = 10

export interface CarouselSlide { index: number; total: number; label: string; fileName: string }
export function planCarousel(count: number, baseName = 'movescolar-carrossel'): CarouselSlide[] {
  const total = Math.max(0, Math.min(CAROUSEL_MAX, Math.floor(count)))
  return Array.from({ length: total }, (_, i) => ({
    index: i + 1, total, label: `${i + 1}/${total}`,
    fileName: `${baseName}-${String(i + 1).padStart(2, '0')}-de-${String(total).padStart(2, '0')}.png`,
  }))
}

export type CaptionStyle = 'direta' | 'emocional' | 'venda'
export const MOVESCOLAR_WHATSAPP = '(79) 99924-9034'
export interface CaptionInput {
  empresa?: string; ambiente?: string; cidade?: string; whatsapp?: string; detalhe?: string
}
function clean(v?: string) { return (v ?? '').trim() }
export function generateCaption(input: CaptionInput, style: CaptionStyle = 'direta'): string {
  const empresa = clean(input.empresa) || 'MOVESCOLAR'
  const ambiente = clean(input.ambiente) || 'Ambiente planejado'
  const cidade = clean(input.cidade) || 'Aracaju/SE'
  const detalhe = clean(input.detalhe)
  const zap = clean(input.whatsapp)
  const tags = ['#MoveisSobMedida', '#MoveisPlanejados', '#Marcenaria', '#ProjetoSobMedida', `#${empresa.replace(/[^A-Za-zÀ-ÿ0-9]/g, '')}`, '#Aracaju']
  const cta = zap ? `Peça seu orçamento pelo WhatsApp: ${zap}` : 'Peça seu orçamento pelo WhatsApp no link da bio.'
  const lines: Record<CaptionStyle, string[]> = {
    direta: [`${ambiente} entregue em ${cidade}.`, detalhe, 'Projeto sob medida, do desenho à montagem.', cta],
    emocional: [`Mais um sonho saindo do papel: ${ambiente.toLowerCase()} em ${cidade}.`, detalhe,
      'Cada detalhe pensado para a rotina de quem vai viver esse espaço.', cta],
    venda: [`Quer um ${ambiente.toLowerCase()} assim na sua casa?`, detalhe,
      `A ${empresa} projeta, produz e monta sob medida em ${cidade}.`, cta],
  }
  return [...lines[style].filter(Boolean), '', tags.join(' ')].join('\n')
}

export type AutomationId = 'orcamento-aprovado' | 'parcela-vencendo' | 'orcamento-parado-5d' | 'movel-entregue-avaliacao'
export interface AutomationDef {
  id: AutomationId; name: string; when: string; eventType: string; messageTemplate: string
}
export const AUTOMATIONS: AutomationDef[] = [
  { id: 'orcamento-aprovado', name: 'Orçamento aprovado', when: 'Quando o cliente aprova no Gestão (já existia na Ponte).',
    eventType: 'orcamento.aprovado',
    messageTemplate: 'Olá, {cliente}! Seu orçamento foi aprovado. Já vamos organizar os próximos passos e te avisamos por aqui.' },
  { id: 'parcela-vencendo', name: 'Parcela vencendo', when: 'Quando uma parcela vence em até 3 dias.',
    eventType: 'parcela.vencendo',
    messageTemplate: 'Olá, {cliente}! Passando para lembrar que a parcela de {valor} vence em {vencimento}. Qualquer dúvida, chama a gente.' },
  { id: 'orcamento-parado-5d', name: 'Orçamento parado há 5 dias', when: 'Quando o orçamento fica 5 dias sem resposta.',
    eventType: 'orcamento.parado_5d',
    messageTemplate: 'Olá, {cliente}! Viu o orçamento que te enviamos? Se quiser, ajustamos medidas, materiais ou condições para caber no seu plano.' },
  { id: 'movel-entregue-avaliacao', name: 'Móvel entregue + avaliação', when: 'Quando a entrega/montagem é concluída.',
    eventType: 'movel.entregue',
    messageTemplate: 'Olá, {cliente}! Seu móvel foi entregue. Esperamos que tenha amado! Se puder, deixa uma avaliação para a gente — ajuda muito.' },
]

export type AutomationState = Record<AutomationId, boolean>
export function defaultAutomationState(): AutomationState {
  return { 'orcamento-aprovado': true, 'parcela-vencendo': true, 'orcamento-parado-5d': true, 'movel-entregue-avaliacao': true }
}
export function automationStorageKey(workspaceId: string) {
  return `mova-flow-automacoes-v1:${workspaceId || 'sem-empresa'}`
}
export function historyStorageKey(workspaceId: string) {
  return `mova-flow-automacoes-historico-v1:${workspaceId || 'sem-empresa'}`
}
export function parseAutomationState(raw: string | null): AutomationState {
  const base = defaultAutomationState()
  if (!raw) return base
  try {
    const parsed = JSON.parse(raw) as Partial<AutomationState>
    for (const def of AUTOMATIONS) if (typeof parsed[def.id] === 'boolean') base[def.id] = parsed[def.id] as boolean
    return base
  } catch { return base }
}

export interface AutomationHistoryEntry {
  id: string; automationId: AutomationId; at: string; status: 'aguardando_aprovacao' | 'desligado'
  cliente: string; message: string; simulated: boolean
}
export function renderMessage(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? `{${key}}`)
}
/** Simula o aviso no Flow. Nunca envia: devolve rascunho aguardando aprovação humana. */
export function simulateAutomation(
  id: AutomationId, state: AutomationState,
  values: Record<string, string> = {}, now = new Date(),
): AutomationHistoryEntry {
  const def = AUTOMATIONS.find((a) => a.id === id) ?? AUTOMATIONS[0]
  const cliente = values.cliente || 'Cliente (fictício)'
  const enabled = state[id]
  return {
    id: `aviso-${now.getTime()}-${id}`, automationId: id, at: now.toISOString(),
    status: enabled ? 'aguardando_aprovacao' : 'desligado', cliente, simulated: true,
    message: enabled ? renderMessage(def.messageTemplate, { ...values, cliente }) : 'Aviso desligado: nada foi preparado nem enviado.',
  }
}
export function parseHistory(raw: string | null): AutomationHistoryEntry[] {
  if (!raw) return []
  try { const p = JSON.parse(raw); return Array.isArray(p) ? p.slice(0, 50) : [] } catch { return [] }
}

export const BEFORE_AFTER = {
  format: { width: 1080, height: 1350 }, labels: ['ANTES', 'DEPOIS'] as const,
  slots: ['main', 'second'] as const,
}
