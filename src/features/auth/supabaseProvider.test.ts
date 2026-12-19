// Preparação do provedor real — testes com provedor falso (mock).
// Nenhuma rede real, nenhum projeto externo, nenhuma credencial verdadeira.
import { describe, expect, it } from 'vitest'
import {
  SupabaseIdentityProvider, issueBridgeSession, parseProviderConfig, verifyBridgeSession,
} from './supabaseProvider'
import { AuthCore } from './authCore'
import { MultiworkspaceStore } from '../multiworkspace/multiworkspace'

const NOW = Date.parse('2026-12-16T12:00:00Z')
const b64 = (v: unknown) => btoa(JSON.stringify(v)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
const fakeJwt = (claims: Record<string, unknown>) => `${b64({ alg: 'HS256' })}.${b64(claims)}.assinatura-falsa`
const anonKey = fakeJwt({ role: 'anon', iss: 'supabase' })
const baseEnv = {
  MOVA_FLOW_ENV: 'dev', FLOW_PUBLIC_SIGNUP: 'false',
  VITE_SUPABASE_URL: 'https://projeto-dev-exemplo.supabase.co',
  VITE_SUPABASE_ANON_KEY: anonKey, VITE_FLOW_APP_URL: 'http://localhost:5173',
}
const config = parseProviderConfig(baseEnv, 'browser')
const codeOf = async (fn: () => Promise<unknown>) => {
  try { await fn(); return 'ok' } catch (e) { return (e as { code?: string }).code ?? 'error' }
}
const userToken = (over: Record<string, unknown> = {}) => fakeJwt({
  iss: 'https://projeto-dev-exemplo.supabase.co/auth/v1', sub: 'user-1', aud: 'authenticated',
  iat: NOW / 1000 - 60, exp: NOW / 1000 + 3600, aal: 'aal1',
  // Claim editável pelo cliente tentando virar dono — deve ser ignorada.
  user_metadata: { role: 'owner', workspace_id: 'empresa-alheia' }, ...over,
})
const providerWith = (user: Record<string, unknown>, ok = true) =>
  new SupabaseIdentityProvider(config, async () =>
    new Response(JSON.stringify(user), { status: ok ? 200 : 401 }), () => NOW)

describe('configuração fail-closed', () => {
  it('aceita dev correto e recusa produção, cadastro público e segredo no navegador', () => {
    expect(config.publicSignup).toBe(false)
    const bad: Record<string, string | undefined>[] = [
      { ...baseEnv, MOVA_FLOW_ENV: 'production' },
      { ...baseEnv, MOVA_FLOW_ENV: undefined },
      { ...baseEnv, FLOW_PUBLIC_SIGNUP: 'true' },
      { ...baseEnv, FLOW_PUBLIC_SIGNUP: undefined },
      { ...baseEnv, VITE_SUPABASE_URL: undefined },
      { ...baseEnv, VITE_SUPABASE_URL: 'http://projeto-dev-exemplo.supabase.co' },
      { ...baseEnv, VITE_SUPABASE_ANON_KEY: fakeJwt({ role: 'service_role' }) },
      { ...baseEnv, VITE_SUPABASE_SERVICE_KEY: 'x' },
      { ...baseEnv, SUPABASE_SERVICE_ROLE_KEY: 'x' },
      { ...baseEnv, VITE_FLOW_APP_URL: 'https://mova-flow.pages.dev' },
    ]
    for (const env of bad) {
      expect(() => parseProviderConfig(env, 'browser')).toThrow(/recusada/)
    }
    // No servidor, service_role pode existir (não vai ao navegador).
    expect(parseProviderConfig({ ...baseEnv, SUPABASE_SERVICE_ROLE_KEY: 'x' }, 'server').environment).toBe('dev')
  })
})

describe('adaptador Supabase Auth (mock)', () => {
  it('login verificado mapeia identidade, MFA e expiração', async () => {
    const provider = providerWith({ id: 'user-1', email: 'Dono@Alfa.Exemplo', email_confirmed_at: '2026-12-16T11:00:00Z' })
    const identity = await provider.verifyCredential(userToken({ aal: 'aal2' }))
    expect(identity).toMatchObject({
      userId: 'user-1', email: 'dono@alfa.exemplo', emailVerified: true,
      provider: 'supabase', assuranceLevel: 'aal2',
    })
    expect(identity.sessionExpiresAt).toBe(new Date(NOW + 3600_000).toISOString())
  })

  it('e-mail não verificado não entra: AuthCore recusa a identidade', async () => {
    const provider = providerWith({ id: 'user-1', email: 'novo@alfa.exemplo', email_confirmed_at: null })
    const identity = await provider.verifyCredential(userToken())
    expect(identity.emailVerified).toBe(false)
    const core = new AuthCore(new MultiworkspaceStore())
    expect(await codeOf(() => core.issueSession(identity, 'ws-1'))).toBe('unauthorized')
  })

  it('sessão expirada, de outro projeto ou revogada (401) é recusada', async () => {
    const user = { id: 'user-1', email: 'dono@alfa.exemplo', email_confirmed_at: '2026-12-16T11:00:00Z' }
    expect(await codeOf(() => providerWith(user).verifyCredential(userToken({ exp: NOW / 1000 - 1 })))).toBe('unauthorized')
    expect(await codeOf(() => providerWith(user).verifyCredential(
      userToken({ iss: 'https://outro-projeto.supabase.co/auth/v1' })))).toBe('unauthorized')
    expect(await codeOf(() => providerWith({}, false).verifyCredential(userToken()))).toBe('unauthorized')
  })

  it('convite continua vinculado ao e-mail da identidade verificada', async () => {
    const store = new MultiworkspaceStore()
    const ws = store.createWorkspace('user-1', 'Alfa')
    const owner = store.sessionFor('user-1', ws.id)
    const core = new AuthCore(store)
    const invite = await core.createInvitation(owner, { email: 'editor@alfa.exemplo', role: 'editor' })
    const provider = providerWith({ id: 'user-2', email: 'outra@alfa.exemplo', email_confirmed_at: '2026-12-16T11:00:00Z' })
    const identity = await provider.verifyCredential(userToken({ sub: 'user-2' }))
    expect(await codeOf(() => core.acceptInvitation(invite.token, identity))).toBe('forbidden')
  })
})

describe('sessão da Ponte emitida por servidor real (contrato)', () => {
  const secret = 'segredo-de-servidor-de-teste-com-32+caracteres'
  const identity = async () => providerWith({
    id: 'user-1', email: 'dono@alfa.exemplo', email_confirmed_at: '2026-12-16T11:00:00Z',
  }).verifyCredential(userToken())

  it('papel/empresa vêm do vínculo, não do claim editável do cliente', async () => {
    const token = await issueBridgeSession({
      identity: await identity(), workspaceId: 'ws-alfa', membershipRole: 'viewer',
      serverSecret: secret, now: () => NOW,
    })
    const claims = await verifyBridgeSession(token, secret, 'ws-alfa', () => NOW)
    // user_metadata dizia owner/empresa-alheia; o vínculo diz viewer/ws-alfa.
    expect(claims.role).toBe('viewer')
    expect(claims.workspace_id).toBe('ws-alfa')
    expect(await codeOf(() => verifyBridgeSession(token, secret, 'ws-beta', () => NOW))).toBe('forbidden')
  })

  it('sem vínculo não emite; adulterar papel quebra a assinatura; expira', async () => {
    const id = await identity()
    expect(await codeOf(() => issueBridgeSession({
      identity: id, workspaceId: 'ws-alfa', membershipRole: null, serverSecret: secret, now: () => NOW,
    }))).toBe('forbidden')
    const token = await issueBridgeSession({
      identity: id, workspaceId: 'ws-alfa', membershipRole: 'viewer', serverSecret: secret,
      ttlSeconds: 60, now: () => NOW,
    })
    const [head, , sig] = token.split('.')
    const forged = `${head}.${b64({ iss: 'mova-flow-server', sub: 'user-1', workspace_id: 'ws-alfa', role: 'owner', aal: 'aal2', iat: NOW / 1000, exp: NOW / 1000 + 60, jti: 'x' })}.${sig}`
    expect(await codeOf(() => verifyBridgeSession(forged, secret, 'ws-alfa', () => NOW))).toBe('unauthorized')
    expect(await codeOf(() => verifyBridgeSession(token, secret, 'ws-alfa', () => NOW + 61_000))).toBe('unauthorized')
  })
})
