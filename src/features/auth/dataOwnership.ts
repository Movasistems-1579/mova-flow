// Etapa 4 — dados por empresa e importação local explícita (dev).
// Nada sobe em silêncio: primeiro prévia contada e sem segredo/foto, depois
// confirmação explícita. Foto continua no aparelho; só metadado entra.
import {
  FlowError, MultiworkspaceStore, assertNoSecrets,
  type Session,
} from '../multiworkspace/multiworkspace'

export interface PhotoProjectMetadata {
  id: string; workspaceId: string; title: string; template: string
  format: string; updatedAt: string; photoStoredLocally: true
}
export interface LocalImportPreview {
  kind: 'mova-flow-local-import'; version: 1; targetWorkspaceId: string
  counts: { workflows: number; executions: number; bridgeRules: number; photoProjects: number }
  workflows: unknown[]; executions: unknown[]; bridgeRules: unknown[]
  photoProjects: PhotoProjectMetadata[]; warnings: string[]
}

const SECRET_KEY = /(secret|token|senha|password|api[_-]?key|authorization|credential|private[_-]?key|bearer|key)$/i
function stripUnsafe(value: unknown, depth = 0): unknown {
  if (depth > 8) return null
  if (typeof value === 'string') {
    // Foto embutida/data URL nunca entra na importação por empresa.
    return value.startsWith('data:image/') || value.length > 20_000 ? '[removido: conteúdo local grande]' : value
  }
  if (Array.isArray(value)) return value.slice(0, 500).map((v) => stripUnsafe(v, depth + 1))
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEY.test(k) || /photo|image|foto/i.test(k) && typeof v === 'string' && v.startsWith('data:')) continue
      out[k] = stripUnsafe(v, depth + 1)
    }
    return out
  }
  return value
}
function arr(value: unknown): unknown[] { return Array.isArray(value) ? value : [] }

export function previewLocalImport(raw: unknown, targetWorkspaceId: string): LocalImportPreview {
  if (!raw || typeof raw !== 'object') throw new FlowError('validation', 'Backup local inválido.')
  const data = raw as Record<string, unknown>
  const workflows = arr(data.workflows).map((v) => stripUnsafe(v))
  const executions = arr(data.executions).map((v) => stripUnsafe(v))
  const bridgeRules = arr(data.bridgeRules).map((v) => stripUnsafe(v))
  const rawPhotos = arr(data.photoProjects ?? data.photoProjectMetadata)
  const photoProjects: PhotoProjectMetadata[] = rawPhotos.slice(0, 500).map((item, i) => {
    const p = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
    return {
      id: typeof p.id === 'string' ? p.id : `foto_local_${i + 1}`,
      workspaceId: targetWorkspaceId,
      title: String(p.title ?? p.name ?? 'Projeto de foto').slice(0, 120),
      template: String(p.template ?? 'portfolio').slice(0, 64),
      format: String(p.format ?? 'vertical').slice(0, 32),
      updatedAt: typeof p.updatedAt === 'string' ? p.updatedAt : new Date().toISOString(),
      photoStoredLocally: true,
    }
  })
  const preview: LocalImportPreview = {
    kind: 'mova-flow-local-import', version: 1, targetWorkspaceId,
    counts: { workflows: workflows.length, executions: executions.length,
      bridgeRules: bridgeRules.length, photoProjects: photoProjects.length },
    workflows, executions, bridgeRules, photoProjects,
    warnings: [
      'Chaves, segredos e fotos embutidas foram removidos da prévia.',
      'Importar não apaga os dados locais originais.',
      'Confira a empresa de destino antes de confirmar.',
    ],
  }
  assertNoSecrets(preview)
  return preview
}

export interface ImportResult {
  workspaceId: string; importedFlows: number; skipped: number
  photoProjects: PhotoProjectMetadata[]; message: string
}

/** Importa fluxos do backup local como fluxos pausados da empresa ativa.
 * Execuções/regras locais ficam só na prévia nesta etapa: histórico e Ponte
 * têm donos próprios e não são transplantados sem reconciliação. */
export function applyLocalImport(
  store: MultiworkspaceStore, session: Session,
  preview: LocalImportPreview, confirmed: boolean,
): ImportResult {
  if (!confirmed) throw new FlowError('validation', 'Importação exige confirmação explícita após a prévia.')
  if (preview.targetWorkspaceId !== session.workspaceId) {
    throw new FlowError('forbidden', 'Prévia feita para outra empresa. Gere uma nova prévia.')
  }
  // Autoriza e prova papel de escrita antes de qualquer criação.
  store.listFlows(session)
  let imported = 0; let skipped = 0
  for (const item of preview.workflows) {
    const w = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
    try {
      store.createFlow(session, {
        name: String(w.name ?? 'Fluxo importado').slice(0, 120),
        description: 'Importado explicitamente do backup local; revisar antes de ativar.',
        trigger: { type: 'manual' }, conditions: [],
        actions: [{ id: '', type: 'log', label: 'Importado', config: { message: 'Fluxo local importado para revisão.' } }],
        enabled: false,
      })
      imported += 1
    } catch { skipped += 1 }
  }
  return {
    workspaceId: session.workspaceId, importedFlows: imported, skipped,
    photoProjects: preview.photoProjects,
    message: `${imported} fluxo(s) importado(s) pausado(s) para esta empresa; ${skipped} ignorado(s). Fotos continuam no aparelho.`,
  }
}

export function exportWorkspaceBackup(store: MultiworkspaceStore, session: Session): unknown {
  return store.exportWorkspace(session)
}
