// MOVA Flow — preparação do provedor real (Missão 10, pós-Etapa 6).
//
// Adaptador Supabase Auth atrás da fronteira VerifiedIdentity: as telas e o
// AuthCore não conhecem o fornecedor; trocar pelo futuro MOVA ID é trocar
// este arquivo. NADA aqui está ligado: sem projeto dev criado, sem credencial
// real e sem chamada de rede em produção. Verificação de verdade é do
// servidor do provedor (GET /auth/v1/user); claims do JWT só são lidos
// DEPOIS dessa validação, e papel/empresa NUNCA vêm de claim editável.
import { FlowError, type Role } from '../multiworkspace/multiworkspace'
import { normalizeEmail, type IdentityProvider, type VerifiedIdentity } from './authCore'

export interface ProviderIdentity extends VerifiedIdentity {
  provider: 'supabase'
  /** aal2 = MFA concluído nesta sessão; aal1 = só senha. */
  assuranceLevel: 'aal1' | 'aal2'
  sessionExpiresAt: string
}

export interface ProviderConfig {
  environment: 'dev' | 'staging'
  supabaseUrl: string
  /** Chave pública (anon/publishable). Nunca service_role. */
  anonKey: string
  appUrl: string
  publicSignup: false
}

const PROD_HOSTS = ['mova-flow.pages.dev', 'mova-gestao.pages.dev', 'mova-connect.jotav031501.workers.dev', 'mova-flow-bridge.jotav031501.workers.dev']

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  try {
    const json = atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'))
    return JSON.parse(json) as Record<string, unknown>
  } catch { return null }
}

/**
 * Contrato de configuração fail-closed. Recusa: ambiente de produção ou
 * ausente, URL ausente/não-HTTPS/fora de *.supabase.co (localhost só em dev),
 * chave ausente ou com papel service_role, qualquer segredo com prefixo
 * VITE_ (vai para o navegador), cadastro público diferente de "false"
 * explícito e appUrl apontando para host de produção conhecido.
 */
export function parseProviderConfig(
  env: Record<string, string | undefined>,
  runtime: 'browser' | 'server',
): ProviderConfig {
  const fail = (msg: string): never => { throw new FlowError('validation', `Configuração do provedor recusada: ${msg}`) }
  const environment = env.MOVA_FLOW_ENV
  if (environment !== 'dev' && environment !== 'staging') {
    fail('MOVA_FLOW_ENV precisa ser "dev" ou "staging" nesta preparação (produção recusada).')
  }
  if (env.FLOW_PUBLIC_SIGNUP !== 'false') {
    fail('FLOW_PUBLIC_SIGNUP precisa ser exatamente "false" (cadastro só por convite).')
  }
  for (const name of Object.keys(env)) {
    if (/^VITE_.*(SERVICE|SECRET|PRIVATE)/i.test(name) && env[name]) {
      fail(`${name} exporia segredo no navegador.`)
    }
  }
  if (runtime === 'browser' && (env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SECRET_KEY)) {
    fail('chave de serviço/segredo não pode existir no navegador.')
  }
  const url = env.SUPABASE_URL ?? env.VITE_SUPABASE_URL
  if (!url) fail('SUPABASE_URL ausente.')
  let parsed: URL
  try { parsed = new URL(url as string) } catch { return fail('SUPABASE_URL inválida.') }
  const isLocal = ['localhost', '127.0.0.1'].includes(parsed.hostname)
  if (isLocal && environment !== 'dev') fail('localhost só é aceito em dev.')
  if (!isLocal && (parsed.protocol !== 'https:' || !parsed.hostname.endsWith('.supabase.co'))) {
    fail('SUPABASE_URL precisa ser HTTPS em *.supabase.co.')
  }
  if (PROD_HOSTS.includes(parsed.hostname)) fail('URL de produção recusada.')
  const anonKey = env.SUPABASE_ANON_KEY ?? env.VITE_SUPABASE_ANON_KEY
  if (!anonKey) fail('chave pública (anon/publishable) ausente.')
  const keyClaims = decodeJwtPayload(anonKey as string)
  if (keyClaims && keyClaims.role !== 'anon') {
    fail('a chave pública não pode ter papel diferente de "anon" (service_role no navegador, nunca).')
  }
  const appUrl = env.FLOW_APP_URL ?? env.VITE_FLOW_APP_URL
  if (!appUrl) fail('FLOW_APP_URL ausente (redirect de e-mail precisa de destino conhecido).')
  let app: URL
  try { app = new URL(appUrl as string) } catch { return fail('FLOW_APP_URL inválida.') }
  if (PROD_HOSTS.includes(app.hostname)) fail('FLOW_APP_URL aponta para produção; recusado nesta preparação.')
  if (!['localhost', '127.0.0.1'].includes(app.hostname) && app.protocol !== 'https:') {
    fail('FLOW_APP_URL fora de localhost precisa ser HTTPS.')
  }
  return {
    environment: environment as 'dev' | 'staging',
    supabaseUrl: (url as string).replace(/\/$/, ''),
    anonKey: anonKey as string,
    appUrl: (appUrl as string).replace(/\/$/, ''),
    publicSignup: false,
  }
}

type FetchFn = (input: string, init?: RequestInit) => Promise<Response>

export class SupabaseIdentityProvider implements IdentityProvider {
  constructor(
    private readonly config: ProviderConfig,
    private readonly fetchFn: FetchFn = (input, init) => fetch(input, init),
    private readonly now: () => number = () => Date.now(),
  ) {}

  /**
   * credential = access_token emitido pelo Supabase Auth. O servidor do
   * provedor confirma o token; revogação/expiração aparecem como 401 aqui.
   * E-mail não verificado devolve identidade com emailVerified=false e o
   * AuthCore recusa — nunca tratamos como verificado por omissão.
   */
  async verifyCredential(accessToken: string): Promise<ProviderIdentity> {
    const claims = decodeJwtPayload(accessToken)
    if (!claims) throw new FlowError('unauthorized', 'Sessão inválida.')
    const expectedIss = `${this.config.supabaseUrl}/auth/v1`
    if (claims.iss !== expectedIss) throw new FlowError('unauthorized', 'Sessão de outro provedor/projeto.')
    if (typeof claims.exp !== 'number' || claims.exp * 1000 <= this.now()) {
      throw new FlowError('unauthorized', 'Sessão expirada. Entre de novo.')
    }
    let response: Response
    try {
      response = await this.fetchFn(`${this.config.supabaseUrl}/auth/v1/user`, {
        headers: { apikey: this.config.anonKey, Authorization: `Bearer ${accessToken}` },
      })
    } catch {
      throw new FlowError('unauthorized', 'Não foi possível confirmar a sessão com o provedor.')
    }
    if (!response.ok) throw new FlowError('unauthorized', 'Sessão expirada ou revogada. Entre de novo.')
    const user = (await response.json()) as {
      id?: string; email?: string; email_confirmed_at?: string | null; confirmed_at?: string | null
    }
    if (!user.id || !user.email || claims.sub !== user.id) {
      throw new FlowError('unauthorized', 'Identidade do provedor inconsistente.')
    }
    const iat = typeof claims.iat === 'number' ? claims.iat * 1000 : this.now()
    return {
      userId: user.id,
      email: normalizeEmail(user.email),
      emailVerified: Boolean(user.email_confirmed_at ?? user.confirmed_at),
      provider: 'supabase',
      authenticatedAt: new Date(Math.min(iat, this.now())).toISOString(),
      assuranceLevel: claims.aal === 'aal2' ? 'aal2' : 'aal1',
      sessionExpiresAt: new Date((claims.exp as number) * 1000).toISOString(),
    }
  }
}

// --- Sessão da Ponte emitida por servidor real (contrato local testável) ---
// O servidor do app, após verifyCredential + vínculo no banco, emite um
// token curto assinado (HMAC-SHA256, segredo só no servidor/Ponte). Papel e
// empresa vêm do VÍNCULO resolvido no servidor — o cliente não escolhe nem
// edita: qualquer alteração quebra a assinatura.

export interface BridgeSessionClaims {
  iss: 'mova-flow-server'
  sub: string
  workspace_id: string
  role: Role
  aal: 'aal1' | 'aal2'
  iat: number
  exp: number
  jti: string
}

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
const b64urlJson = (value: unknown) => b64url(new TextEncoder().encode(JSON.stringify(value)))

async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data))
  return b64url(new Uint8Array(sig))
}

export async function issueBridgeSession(input: {
  identity: ProviderIdentity
  workspaceId: string
  /** Papel lido do vínculo no servidor/banco — nunca de claim do cliente. */
  membershipRole: Role | null
  serverSecret: string
  ttlSeconds?: number
  now?: () => number
}): Promise<string> {
  if (!input.identity.emailVerified) throw new FlowError('unauthorized', 'Confirme seu e-mail antes de continuar.')
  if (!input.membershipRole) throw new FlowError('forbidden', 'Sem vínculo com esta empresa.')
  if (!input.serverSecret || input.serverSecret.length < 32) {
    throw new FlowError('validation', 'Segredo do servidor ausente ou curto demais.')
  }
  const nowSec = Math.floor((input.now?.() ?? Date.now()) / 1000)
  const claims: BridgeSessionClaims = {
    iss: 'mova-flow-server',
    sub: input.identity.userId,
    workspace_id: input.workspaceId,
    role: input.membershipRole,
    aal: input.identity.assuranceLevel,
    iat: nowSec,
    exp: nowSec + Math.min(input.ttlSeconds ?? 900, 3600),
    jti: b64url(crypto.getRandomValues(new Uint8Array(16))),
  }
  const body = `${b64urlJson({ alg: 'HS256', typ: 'JWT' })}.${b64urlJson(claims)}`
  return `${body}.${await hmac(input.serverSecret, body)}`
}

export async function verifyBridgeSession(
  token: string,
  serverSecret: string,
  expectedWorkspaceId: string,
  now: () => number = () => Date.now(),
): Promise<BridgeSessionClaims> {
  const parts = token.split('.')
  if (parts.length !== 3) throw new FlowError('unauthorized', 'Sessão da Ponte inválida.')
  const expected = await hmac(serverSecret, `${parts[0]}.${parts[1]}`)
  let diff = expected.length ^ parts[2].length
  for (let i = 0; i < Math.min(expected.length, parts[2].length); i++) {
    diff |= expected.charCodeAt(i) ^ parts[2].charCodeAt(i)
  }
  if (diff !== 0) throw new FlowError('unauthorized', 'Assinatura da sessão da Ponte inválida.')
  const claims = decodeJwtPayload(token) as unknown as BridgeSessionClaims | null
  if (!claims || claims.iss !== 'mova-flow-server') throw new FlowError('unauthorized', 'Emissor de sessão inválido.')
  if (claims.exp * 1000 <= now()) throw new FlowError('unauthorized', 'Sessão da Ponte expirada.')
  if (claims.workspace_id !== expectedWorkspaceId) {
    throw new FlowError('forbidden', 'Sessão emitida para outra empresa.')
  }
  return claims
}
