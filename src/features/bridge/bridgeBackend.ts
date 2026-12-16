// Cliente do backend real da Ponte MOVA (Cloudflare Worker + D1).
// A chave de acesso fica só no navegador do dono (localStorage), nunca no repo.

export const DEFAULT_BRIDGE_BACKEND_URL = 'https://mova-flow-bridge.jotav031501.workers.dev'
const STORAGE_KEY = 'mova-flow:v1:bridge-backend'

export interface BridgeBackendSettings {
  url: string
  key: string
}

export interface BridgeHealth {
  ok: boolean
  service: string
  version: string
  status: string
  claimed: boolean
  destinationsConfigured?: Record<string, boolean>
  devDestinationsConfigured?: Record<string, boolean>
  counters?: {
    events: number
    testEvents: number
    rules: number
    outbox: number
    waitingDestination: number
    delivered: number
  }
}

export interface RemoteBridgeEvent {
  id: string
  externalId: string
  workspaceId: string
  type: string
  source: string
  status: string
  payload: Record<string, unknown>
  result: Record<string, unknown> | null
  reason: string | null
  ruleId: string | null
  actionId: string | null
  destination: string | null
  test: boolean
  occurredAt: string | null
  receivedAt: string
}

export interface RemoteOutboxAction {
  id: string
  actionId: string
  destination: string
  workspaceId: string
  causedByEventId: string | null
  ruleId: string | null
  data: Record<string, unknown>
  status: string
  attempts: number
  maxAttempts: number
  nextAttemptAt: string | null
  lastError: string | null
  result: Record<string, unknown> | null
  test: boolean
  createdAt: string
  updatedAt: string
}

export interface RemoteBridgeConfig {
  [system: string]: {
    destinationUrl: string
    destinationSecretConfigured: boolean
    webhookSecretConfigured: boolean
  }
}

export function loadBridgeBackendSettings(): BridgeBackendSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<BridgeBackendSettings>
      return {
        url: typeof parsed.url === 'string' && parsed.url ? parsed.url : DEFAULT_BRIDGE_BACKEND_URL,
        key: typeof parsed.key === 'string' ? parsed.key : '',
      }
    }
  } catch { /* segue com padrão */ }
  return { url: DEFAULT_BRIDGE_BACKEND_URL, key: '' }
}

export function saveBridgeBackendSettings(settings: BridgeBackendSettings): void {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)) } catch { /* memória */ }
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function generateBridgeKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

async function request<T>(settings: BridgeBackendSettings, path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${settings.url.replace(/\/$/, '')}${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(settings.key ? { authorization: `Bearer ${settings.key}` } : {}),
      ...(init.headers || {}),
    },
  })
  const body = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string } & T
  if (!response.ok || body.ok === false) {
    throw new Error(body.error || `Ponte respondeu HTTP ${response.status}.`)
  }
  return body
}

export async function fetchBridgeHealth(settings: BridgeBackendSettings): Promise<BridgeHealth> {
  return request<BridgeHealth>(settings, '/health')
}

export async function claimBridge(settings: BridgeBackendSettings, key: string): Promise<void> {
  await request(settings, '/setup/claim', {
    method: 'POST',
    body: JSON.stringify({ keyHash: await sha256Hex(key) }),
  })
}

export async function fetchRemoteBridgeData(settings: BridgeBackendSettings): Promise<{
  events: RemoteBridgeEvent[]
  outbox: RemoteOutboxAction[]
  config: RemoteBridgeConfig
}> {
  const [events, outbox, config] = await Promise.all([
    request<{ events: RemoteBridgeEvent[] }>(settings, '/events?limit=100'),
    request<{ outbox: RemoteOutboxAction[] }>(settings, '/outbox?limit=100'),
    request<{ config: RemoteBridgeConfig }>(settings, '/config'),
  ])
  return { events: events.events, outbox: outbox.outbox, config: config.config }
}

export async function sendRemoteTestEvent(
  settings: BridgeBackendSettings,
  source: string,
  envelope: unknown,
): Promise<{ message: string; event: RemoteBridgeEvent; outbox?: RemoteOutboxAction; duplicate?: boolean; blocked?: boolean }> {
  return request(settings, `/webhooks/${source}`, {
    method: 'POST',
    headers: { 'x-mova-test': '1' },
    body: JSON.stringify(envelope),
  })
}

export async function retryRemoteOutbox(settings: BridgeBackendSettings, id: string): Promise<void> {
  await request(settings, `/outbox/${encodeURIComponent(id)}/retry`, { method: 'POST', body: '{}' })
}

export async function syncRemoteRules(settings: BridgeBackendSettings, rules: unknown[]): Promise<void> {
  await request(settings, '/rules', { method: 'PUT', body: JSON.stringify({ rules }) })
}

export async function saveRemoteConfig(settings: BridgeBackendSettings, config: unknown): Promise<void> {
  await request(settings, '/config', { method: 'PUT', body: JSON.stringify(config) })
}

export async function purgeRemoteTestData(settings: BridgeBackendSettings): Promise<{ deletedEvents: number; deletedOutbox: number }> {
  return request(settings, '/admin/test-data', { method: 'DELETE' })
}
