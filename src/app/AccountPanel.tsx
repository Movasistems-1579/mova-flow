import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { DevAccountService, type AccountSession, type AccountSnapshot } from '../features/auth/accountService.ts'
import type { InviteRole } from '../features/auth/authCore.ts'
import { applyLocalImport, previewLocalImport, type LocalImportPreview } from '../features/auth/dataOwnership.ts'
import { movaIdAtivo, movaIdSair } from '../lib/movaId.ts'
import type { PlanId, Role } from '../features/multiworkspace/multiworkspace.ts'

const SNAPSHOT_KEY = 'mova-flow:v3:dev-account-snapshot'
export interface AccountContext {
  service: DevAccountService
  account: AccountSession
  persist: () => void
  setAccount: (account: AccountSession | null) => void
  logout: () => Promise<void>
}
function loadService(): DevAccountService {
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY)
    if (raw) return new DevAccountService(JSON.parse(raw) as AccountSnapshot)
  } catch { /* ambiente dev recomeça vazio */ }
  return new DevAccountService()
}
const roleLabel: Record<string, string> = { owner: 'Dono', admin: 'Admin', editor: 'Editor', viewer: 'Leitor', operator: 'Operador (legado)' }

export function AuthGate(props: { children: (ctx: AccountContext) => ReactNode }) {
  const serviceRef = useRef<DevAccountService | null>(null)
  if (!serviceRef.current) serviceRef.current = loadService()
  const service = serviceRef.current
  const [account, setAccountState] = useState<AccountSession | null>(null)
  const [mode, setMode] = useState<'login' | 'bootstrap' | 'invite' | 'reset'>(service.hasUsers() ? 'login' : 'bootstrap')
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('')
  const [workspaceName, setWorkspaceName] = useState(''); const [inviteToken, setInviteToken] = useState('')
  const [verifyToken, setVerifyToken] = useState(''); const [resetToken, setResetToken] = useState('')
  const [mfaCode, setMfaCode] = useState(''); const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null); const [error, setError] = useState<string | null>(null)

  function persist() {
    try { localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(service.snapshot())) } catch { /* memória */ }
  }
  function setAccount(next: AccountSession | null) { persist(); setAccountState(next) }
  async function run(fn: () => Promise<void>) {
    setBusy(true); setError(null)
    try { await fn(); persist() } catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível concluir.') }
    finally { setBusy(false) }
  }
  const ctx = useMemo<AccountContext | null>(() => account ? {
    service, account, persist, setAccount,
    logout: async () => { if (movaIdAtivo) return movaIdSair(); await service.logout(account.token); persist(); setAccountState(null) },
  } : null, [account, service]) // eslint-disable-line react-hooks/exhaustive-deps
  // Prévia/produção: sem login. Conta local automática (só neste aparelho); a tela de login dev
  // só aparece com VITE_FLOW_DEV_LOGIN=1.
  const autoLocal = import.meta.env.VITE_FLOW_DEV_LOGIN !== '1'
  useEffect(() => {
    if (!autoLocal || account) return
    const creds = { email: 'local@mova-flow.local', password: 'Mova-Flow-Local-2026!' }
    void (async () => {
      try {
        setAccount(service.hasUsers() ? await service.login(creds) : await service.bootstrapOwner({ ...creds, workspaceName: 'MOVESCOLAR' }))
      } catch { /* cai na tela de login dev */ }
    })()
  }, [autoLocal, account]) // eslint-disable-line react-hooks/exhaustive-deps
  if (ctx) return <>{props.children(ctx)}</>
  if (autoLocal && !error) return null

  return (
    <main className="auth-shell">
      <section className="auth-card" aria-labelledby="auth-titulo">
        <img className="auth-logo" src={`${import.meta.env.BASE_URL}mova-flow-logo.svg`} alt="MOVA Flow" />
        <p className="eyebrow">MISSÃO 10 · AMBIENTE DEV</p>
        <h1 id="auth-titulo">{mode === 'bootstrap' ? 'Criar o primeiro dono' : mode === 'invite' ? 'Entrar por convite' : mode === 'reset' ? 'Recuperar senha' : 'Entrar no MOVA Flow'}</h1>
        <p className="muted">Cadastro fechado por convite. Este login é do ambiente de desenvolvimento descartável; nenhum e-mail real é enviado e a produção não é tocada.</p>
        {message && <p className="notice" role="status">{message}</p>}
        {error && <p className="warning" role="alert">{error}</p>}
        <div className="auth-form">
          <div className="field"><label htmlFor="auth-email">E-mail</label>
            <input id="auth-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          {mode !== 'reset' && <div className="field"><label htmlFor="auth-senha">Senha</label>
            <input id="auth-senha" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} /></div>}
          {mode === 'bootstrap' && <div className="field"><label htmlFor="auth-empresa">Nome da empresa</label>
            <input id="auth-empresa" value={workspaceName} onChange={(e) => setWorkspaceName(e.target.value)} placeholder="Ex.: MOVESCOLAR" /></div>}
          {mode === 'login' && <div className="field"><label htmlFor="auth-mfa">Código MFA (se ativado)</label>
            <input id="auth-mfa" inputMode="numeric" autoComplete="one-time-code" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} /></div>}
          {mode === 'invite' && <>
            <div className="field"><label htmlFor="auth-convite">Token do convite</label>
              <input id="auth-convite" autoComplete="off" value={inviteToken} onChange={(e) => setInviteToken(e.target.value)} /></div>
            <div className="field"><label htmlFor="auth-verificacao">Token de verificação dev</label>
              <input id="auth-verificacao" autoComplete="off" value={verifyToken} onChange={(e) => setVerifyToken(e.target.value)} placeholder="Aparece depois de criar a conta" /></div>
          </>}
          {mode === 'reset' && <>
            <div className="field"><label htmlFor="auth-reset-token">Token de recuperação dev</label>
              <input id="auth-reset-token" autoComplete="off" value={resetToken} onChange={(e) => setResetToken(e.target.value)} /></div>
            <div className="field"><label htmlFor="auth-nova-senha">Nova senha</label>
              <input id="auth-nova-senha" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
          </>}
        </div>
        <div className="actions wrap">
          {mode === 'bootstrap' && <button className="btn btn-dark" disabled={busy} onClick={() => void run(async () => {
            setAccount(await service.bootstrapOwner({ email, password, workspaceName })); setPassword('')
          })}>Criar dono e empresa</button>}
          {mode === 'login' && <button className="btn btn-dark" disabled={busy} onClick={() => void run(async () => {
            setAccount(await service.login({ email, password, mfaCode })); setPassword(''); setMfaCode('')
          })}>Entrar</button>}
          {mode === 'invite' && <>
            <button className="btn" disabled={busy} onClick={() => void run(async () => {
              const r = await service.registerWithInvite({ inviteToken, email, password })
              setVerifyToken(r.verificationTokenDev); setMessage(`${r.message} Token dev: ${r.verificationTokenDev}`)
            })}>Criar conta do convite</button>
            <button className="btn btn-dark" disabled={busy || !verifyToken} onClick={() => void run(async () => {
              setAccount(await service.verifyEmailAndAcceptInvite({ verificationToken: verifyToken, inviteToken })); setPassword('')
            })}>Confirmar e entrar</button>
          </>}
          {mode === 'reset' && <>
            <button className="btn" disabled={busy} onClick={() => void run(async () => {
              const r = await service.requestPasswordReset(email)
              if (r.resetTokenDev) setResetToken(r.resetTokenDev)
              setMessage(r.resetTokenDev ? `${r.message} Token dev: ${r.resetTokenDev}` : r.message)
            })}>Gerar recuperação dev</button>
            <button className="btn btn-dark" disabled={busy || !resetToken} onClick={() => void run(async () => {
              await service.resetPassword(resetToken, password); setPassword(''); setMode('login'); setMessage('Senha trocada e sessões revogadas. Entre de novo.')
            })}>Trocar senha</button>
          </>}
        </div>
        <div className="actions wrap auth-switch">
          {service.hasUsers() && <button className="btn" onClick={() => setMode('login')}>Entrar</button>}
          <button className="btn" onClick={() => setMode('invite')}>Tenho convite</button>
          <button className="btn" onClick={() => setMode('reset')}>Esqueci a senha</button>
          {!service.hasUsers() && <button className="btn" onClick={() => setMode('bootstrap')}>Primeiro dono</button>}
        </div>
      </section>
    </main>
  )
}

export function AccountPanel(props: { ctx: AccountContext; onNotice: (message: string) => void }) {
  const { service, account } = props.ctx
  const [tick, setTick] = useState(0); void tick
  const [members, setMembers] = useState<Awaited<ReturnType<DevAccountService['members']>>>([])
  const [invites, setInvites] = useState<Awaited<ReturnType<DevAccountService['invitations']>>>([])
  const [newWorkspace, setNewWorkspace] = useState(''); const [plan, setPlan] = useState<PlanId>('inicial')
  const [inviteEmail, setInviteEmail] = useState(''); const [inviteRole, setInviteRole] = useState<InviteRole>('viewer')
  const [inviteToken, setInviteToken] = useState('')
  const [color, setColor] = useState(account.workspace.branding?.primaryColor ?? '#111111')
  const [logoUrl, setLogoUrl] = useState(account.workspace.branding?.logoUrl ?? '')
  const [modules, setModules] = useState((account.workspace.branding?.modules ?? ['fotos', 'automacao']).join(', '))
  const [mfaSecret, setMfaSecret] = useState(''); const [mfaCode, setMfaCode] = useState('')
  const [preview, setPreview] = useState<LocalImportPreview | null>(null)
  const [busy, setBusy] = useState(false)

  async function refresh() {
    try { setMembers(await service.members(account.token)) } catch { setMembers([]) }
    try { setInvites(await service.invitations(account.token)) } catch { setInvites([]) }
  }
  useEffect(() => { void refresh() }, [account.token, tick]) // eslint-disable-line react-hooks/exhaustive-deps
  async function run(fn: () => Promise<string>) {
    setBusy(true)
    try { props.onNotice(await fn()); props.ctx.persist(); setTick((t) => t + 1) }
    catch (e) { props.onNotice(e instanceof Error ? e.message : 'Não foi possível concluir.') }
    finally { setBusy(false) }
  }
  function download(name: string, data: unknown) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
    const a = document.createElement('a'); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url)
  }

  return (
    <section aria-labelledby="conta-titulo">
      <div className="section-heading"><div>
        <p className="eyebrow">CONTA E EMPRESA · DEV</p>
        <h2 id="conta-titulo">{account.workspace.name}</h2>
        <p className="muted">{account.user.email} · papel {roleLabel[account.session.role]}. Empresa nova nasce vazia; MOVESCOLAR/JCS só aparecem se estiverem neste workspace.</p>
      </div></div>
      <div className="flow-grid">
        <article className="flow-card"><h2>Trocar ou criar empresa</h2>
          <div className="field"><label htmlFor="conta-empresa">Empresa ativa</label>
            <select id="conta-empresa" value={account.workspace.id} disabled={busy}
              onChange={(e) => void run(async () => { props.ctx.setAccount(await service.switchWorkspace(account.token, e.target.value)); return 'Empresa trocada; sessão antiga revogada.' })}>
              {account.workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select></div>
          <div className="field"><label htmlFor="conta-nova-empresa">Nova empresa (vazia)</label>
            <input id="conta-nova-empresa" value={newWorkspace} onChange={(e) => setNewWorkspace(e.target.value)} /></div>
          <div className="field"><label htmlFor="conta-plano">Plano dev</label>
            <select id="conta-plano" value={plan} onChange={(e) => setPlan(e.target.value as PlanId)}>
              <option value="inicial">Inicial</option><option value="profissional">Profissional</option><option value="empresarial">Empresarial</option>
            </select></div>
          <button className="btn btn-dark" disabled={busy} onClick={() => void run(async () => {
            props.ctx.setAccount(await service.createWorkspace(account.token, newWorkspace, plan)); setNewWorkspace(''); return 'Empresa criada vazia e isolada.'
          })}>Criar empresa</button>
        </article>

        <article className="flow-card"><h2>Identidade da empresa</h2>
          <div className="field"><label htmlFor="conta-logo">Logo (URL HTTPS, opcional)</label>
            <input id="conta-logo" value={logoUrl} onChange={(e) => setLogoUrl(e.target.value)} placeholder="https://…" /></div>
          <div className="field"><label htmlFor="conta-cor">Cor principal</label>
            <input id="conta-cor" type="color" value={color} onChange={(e) => setColor(e.target.value)} /></div>
          <div className="field"><label htmlFor="conta-modulos">Módulos (separados por vírgula)</label>
            <input id="conta-modulos" value={modules} onChange={(e) => setModules(e.target.value)} /></div>
          <button className="btn" disabled={busy} onClick={() => void run(async () => {
            await service.updateBranding(account.token, { logoUrl, primaryColor: color, modules: modules.split(',') })
            return 'Identidade da empresa salva.'
          })}>Salvar identidade</button>
        </article>

        <article className="flow-card"><h2>Pessoas e convites</h2>
          <ul className="plain-list">{members.map((m) => <li key={m.userId} className="row-card">
            <span><strong>{m.email}</strong><span className="muted">{roleLabel[m.role]}</span></span>
            {m.role !== 'owner' && <span className="actions wrap">
              <select aria-label={`Papel de ${m.email}`} value={m.role} disabled={busy}
                onChange={(e) => void run(async () => { await service.changeRole(account.token, m.userId, e.target.value as Role); return 'Papel atualizado.' })}>
                <option value="viewer">Leitor</option><option value="editor">Editor</option><option value="admin">Admin</option>
              </select>
              <button className="btn btn-small btn-danger" disabled={busy}
                onClick={() => void run(async () => { await service.removeMember(account.token, m.userId); return 'Pessoa removida e sessões desta empresa revogadas.' })}>Remover</button>
            </span>}
          </li>)}</ul>
          <div className="field"><label htmlFor="convite-email">Convidar por e-mail</label>
            <input id="convite-email" type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} /></div>
          <div className="field"><label htmlFor="convite-papel">Papel</label>
            <select id="convite-papel" value={inviteRole} onChange={(e) => setInviteRole(e.target.value as InviteRole)}>
              <option value="viewer">Leitor</option><option value="editor">Editor</option><option value="admin">Admin</option>
            </select></div>
          <button className="btn btn-dark" disabled={busy} onClick={() => void run(async () => {
            const created = await service.invite(account.token, inviteEmail, inviteRole)
            setInviteToken(created.token); setInviteEmail('')
            return 'Convite criado. Copie o token dev abaixo; nenhum e-mail real foi enviado.'
          })}>Criar convite</button>
          {inviteToken && <div className="field"><label htmlFor="convite-token">Token do convite (mostrado uma vez)</label>
            <textarea id="convite-token" readOnly rows={3} value={inviteToken} onFocus={(e) => e.target.select()} /></div>}
          <ul className="plain-list">{invites.filter((i) => !i.acceptedAt && !i.revokedAt).map((i) => <li key={i.id} className="row-card">
            <span><strong>{i.email}</strong><span className="muted">{roleLabel[i.role]} · expira {new Date(i.expiresAt).toLocaleString('pt-BR')}</span></span>
            <button className="btn btn-small" disabled={busy} onClick={() => void run(async () => { await service.revokeInvite(account.token, i.id); return 'Convite revogado.' })}>Revogar</button>
          </li>)}</ul>
        </article>

        <article className="flow-card"><h2>Segurança e dados locais</h2>
          <div className="actions wrap">
            <button className="btn" disabled={busy} onClick={() => void run(async () => {
              const r = await service.beginMfa(account.token); setMfaSecret(r.secret); return 'MFA iniciado. Guarde o segredo e confirme com o código do autenticador.'
            })}>Ativar MFA</button>
            <button className="btn" disabled={busy} onClick={() => void run(async () => {
              const n = await service.logoutAll(account.token); props.ctx.setAccount(null); return `${n} sessão(ões) revogada(s).`
            })}>Sair de todos os dispositivos</button>
            <button className="btn" disabled={busy} onClick={() => void run(async () => {
              download('mova-flow-empresa-backup.json', service.store.exportWorkspace(account.session)); return 'Backup da empresa exportado sem segredo.'
            })}>Exportar empresa</button>
          </div>
          {mfaSecret && <>
            <div className="field"><label htmlFor="mfa-secret">Segredo MFA (uma vez)</label>
              <input id="mfa-secret" readOnly value={mfaSecret} onFocus={(e) => e.target.select()} /></div>
            <div className="field"><label htmlFor="mfa-code">Código do autenticador</label>
              <input id="mfa-code" inputMode="numeric" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} /></div>
            <button className="btn btn-dark" disabled={busy} onClick={() => void run(async () => {
              await service.confirmMfa(account.token, mfaCode); setMfaSecret(''); setMfaCode(''); return 'MFA ativado para esta conta.'
            })}>Confirmar MFA</button>
          </>}
          <h3>Importar backup local</h3>
          <p className="muted small">Primeiro a prévia conta e remove chave/segredo/foto. Só importa depois da sua confirmação, para esta empresa, com fluxos pausados.</p>
          <label className="btn">Escolher backup JSON
            <input type="file" accept="application/json" hidden onChange={(e) => {
              const file = e.target.files?.[0]; e.target.value = ''
              if (file) void file.text().then((text) => {
                try { setPreview(previewLocalImport(JSON.parse(text), account.workspace.id)); props.onNotice('Prévia pronta. Confira as contagens antes de confirmar.') }
                catch (err) { props.onNotice(err instanceof Error ? err.message : 'Backup inválido.') }
              })
            }} /></label>
          {preview && <>
            <p className="muted">{preview.counts.workflows} fluxo(s) · {preview.counts.executions} execução(ões) só na prévia · {preview.counts.bridgeRules} regra(s) só na prévia · {preview.counts.photoProjects} metadado(s) de foto. Fotos continuam no aparelho.</p>
            <button className="btn btn-dark" disabled={busy} onClick={() => void run(async () => {
              const result = applyLocalImport(service.store, account.session, preview, true)
              try { localStorage.setItem(`mova-flow:v3:photo-metadata:${account.workspace.id}`, JSON.stringify(result.photoProjects)) } catch { /* memória */ }
              setPreview(null); return result.message
            })}>Confirmar importação para {account.workspace.name}</button>
          </>}
        </article>
      </div>
    </section>
  )
}
