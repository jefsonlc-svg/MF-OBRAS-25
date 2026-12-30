import { Closing } from './Closing'
import React, { useEffect, useState, useRef, lazy, Suspense } from 'react'
import {
  LayoutDashboard,
  Users,
  FileText,
  ChartGantt,
  Wallet,
  Calculator,
  HardHat,
  Camera,
  Package,
  Bell,
  Settings,
  Sun,
  Moon,
  Menu,
  ArrowRight,
  LogOut,
  Plus,
  Check,
  ClipboardList,
  X,
  ChevronRight,
  Download,
  Building2,
} from 'lucide-react'
import {
  onSnapshot,
  query,
  where,
  writeBatch,
  doc,
  serverTimestamp,
} from 'firebase/firestore'
import { auth, db } from './cronograma/src/firebase/config'
import { signOutAccount } from './financeiro/src/lib/firebase'
import { createWork } from './financeiro/src/lib/firestoreService'
import { buildFirestorePayload } from './cronograma/src/firebase/scheduleService'
import { computeScheduleMetrics } from './cronograma/src/utils/scheduleEngine'
import { createBlankProposal } from './propostas/src/data/defaults'
import { getProposalGrandTotal as total } from './propostas/src/utils/formatters'
import { ErrorBoundary } from './cronograma/src/components/ErrorBoundary'
import { Transfer, download } from './backup'
import { Budgets, useBudgets } from './budgets'
import { modelo } from './Importar'
import { localMode } from './mode'
import { exportAll, restore } from './restore'
import {
  owner,
  profiles,
  configure,
  scope,
  project,
  publishExisting,
  rights,
  member,
  listen,
  docs,
  save,
  eventData,
  perms,
  audit,
} from './team'
import {
  id,
  date,
  plus,
  br,
  sum,
  money,
  status,
  finances,
  photo,
  report,
} from './common'
import './panel.css'

declare global {
  interface Window {
    mfApproved?: string[]
  }
}
const modules: any = {
  propostas: lazy(() => import('./propostas/src/App')),
  cronograma: lazy(() => import('./cronograma/src/App')),
  financeiro: lazy(() => import('./financeiro/src/App')),
}
const menu: any[] = [
  ['inicio', 'Visão geral', LayoutDashboard],
  ['clientes', 'Clientes', Users],
  ['orcamentos', 'Orçamentos', ClipboardList],
  ['propostas', 'Editor de proposta', FileText],
  ['obras', 'Obras', HardHat],
  ['cronograma', 'Cronograma', ChartGantt],
  ['financeiro', 'Financeiro', Wallet],
  ['fechamento', 'Fechamento MF', ClipboardList],
  ['materiais', 'Materiais', Package],
  ['diario', 'Diário de obra', Camera],
  ['calculadoras', 'Calculadoras', Calculator],
  ['alertas', 'Notificações', Bell],
  ['admin', 'Administração', Settings],
]
const names = Object.fromEntries(menu.map(([k, n]) => [k, n]))
const route = () => location.hash.slice(1) || 'inicio'
const go = (name: string) => {
  location.hash = name
}
const clean = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
const now = () => new Date().toISOString()
const initial = () =>
  Object.fromEntries(
    [...Object.keys(perms), 'history', 'visits', 'team'].map((k) => [
      k,
      [] as any[],
    ]),
  )

export function Gate({ uid, email }: { uid: string; email: string }) {
  const [session, open] = useState<any>(null),
    [msg, say] = useState('Verificando acesso…')
  useEffect(() => {
    let stop = () => {},
      logged = false
    const mail = email.toLowerCase()
    function deny(
      text = 'Esta conta não está autorizada. Peça ao titular para liberar seu e-mail.',
    ) {
      open(null)
      say(text)
    }
    function allow(company: string, record: any) {
      configure(company, record)
      open({ company, record })
      if (!logged) {
        logged = true
        const b = writeBatch(db)
        b.set(doc(docs('visits'), mail), { at: serverTimestamp() })
        b.set(doc(docs('history'), id()), eventData('Entrada no MF Obras'))
        b.commit().catch(() => {
          logged = false
          deny(
            'Falha ao registrar acesso. Confira a conexão e tente novamente.',
          )
        })
      }
    }
    const unsub = onSnapshot(
      doc(db, 'settings', 'company'),
      { includeMetadataChanges: true },
      (snap) => {
        if (snap.metadata.fromCache) return
        stop()
        const company = snap.data()?.ownerUid
        if (!company || typeof company !== 'string' || company.includes('/'))
          return deny('Titular ainda não configurado no Firebase.')
        if (uid === company) return allow(company, null)
        stop = onSnapshot(
          doc(db, 'users', company, 'access22', mail),
          { includeMetadataChanges: true },
          (d) => {
            if (d.metadata.fromCache) return
            const r = d.data()
            if (!r || r.blocked || !r.access?.length) return deny()
            allow(company, r)
          },
          () => deny(),
        )
      },
      () =>
        deny(
          'Não foi possível verificar a empresa. Confira as regras do Firebase.',
        ),
    )
    return () => {
      unsub()
      stop()
    }
  }, [uid, email])
  if (!session)
    return (
      <main className="entry">
        <section>
          <h1>MF Obras</h1>
          <p>{msg}</p>
          <p>{email}</p>
          <button onClick={() => void signOutAccount()}>
            Trocar conta Google
          </button>
          <footer>Identificador da conta • {uid}</footer>
        </section>
      </main>
    )
  const access = session.record?.access || rights
  return (
    <Budgets
      uid={session.company}
      enabled={access.includes('propostas')}
      key={session.company + JSON.stringify(session.record)}
    >
      <Panel
        uid={uid}
        email={email}
        own={uid === session.company}
        access={access}
      />
    </Budgets>
  )
}
let promptEvent: any
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  promptEvent = e
})
function Panel({
  own,
  uid,
  email,
  access,
}: {
  own: boolean
  uid: string
  email: string
  access: string[]
}) {
  const { list, store, dirty, error, ready, company } = useBudgets()
  const [page, pageSet] = useState(route),
    [visited, visit] = useState([route()])
  const [drawer, open] = useState(false),
    [dark, theme] = useState(localStorage.mfTheme === 'dark')
  const [d, update] = useState(initial),
    [fail, failed] = useState<string[]>([]),
    [loaded, seen] = useState<string[]>([])
  const [modal, show] = useState<any>(null),
    [busy, wait] = useState(false),
    [notice, tell] = useState('')
  const [destination, dest] = useState(''),
    [calcOpen, reopen] = useState(0)
  const [jobId, select] = useState(''),
    [term, search] = useState(''),
    [filter, filterBy] = useState('Todos')
  const [role, choose] = useState('Funcionário'),
    [checks, check] = useState(profiles.Funcionário)
  const [preview, simulate] = useState<string[] | null>(null),
    [refresh, remount] = useState(0)
  const [install, setInstall] = useState(!!promptEvent)
  const [today, day] = useState(date())
  const can = (key: string) =>
    (key === 'fechamento'
      ? ['financeiro', 'obras'].every((k) => (preview || access).includes(k))
      : false) ||
    ['inicio', 'alertas', 'admin'].includes(key) ||
    (preview || access).includes(key === 'orcamentos' ? 'propostas' : key)
  const [all, setAll] = useState(false),
    [values, setValues] = useState(false)
  const prices = own || scope?.values === true
  const admin = own && !preview
  const allKeys = Object.keys(initial()).filter(
    (k) =>
      (k !== 'fechamentos' || access.includes('obras')) &&
      k !== 'budgets' &&
      (perms[k] ? access.includes(perms[k]) : own),
  )
  useEffect(() => {
    const stops = allKeys.map((k) =>
      listen(
        k,
        (rows) => {
          update((old) => ({ ...old, [k]: rows }))
          seen((l) => (l.includes(k) ? l : [...l, k]))
        },
        () => failed((fs) => [...fs, k]),
      ),
    )
    const nav = () => {
      pageSet(route())
      open(false)
      show(null)
      search('')
      filterBy('Todos')
      visit((old) => [...new Set([...old, route()])])
      document.querySelector('.mf-content')?.scrollTo(0, 0)
    }
    const warn = (e: any) => tell(e.detail)
    const timer = setInterval(() => {
      day(date())
      setInstall(!!promptEvent)
    }, 30000)
    window.addEventListener('hashchange', nav)
    window.addEventListener('mf-fail', warn)
    return () => {
      stops.forEach((f) => f())
      clearInterval(timer)
      window.removeEventListener('hashchange', nav)
      window.removeEventListener('mf-fail', warn)
    }
  }, [])
  useEffect(() => {
    document.documentElement.classList.toggle('night', dark)
    localStorage.mfTheme = dark ? 'dark' : 'light'
  }, [dark])
  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => tell(''), 5500)
    return () => clearTimeout(t)
  }, [notice])
  const rows = (k: string) => (can(perms[k]) ? d[k] : [])
  const jobs = rows('obras'),
    clients = rows('clientes'),
    quotes = can('propostas') ? (list as any[]) : []
  const schedules = rows('schedules'),
    ledger = rows('movimentos'),
    materials = rows('materiais'),
    diary = rows('diario')
  const job = jobs.find((j) => j.id === jobId) || jobs[0]
  const byJob = (l: any[]) => l.filter((x) => x.job === job?.id)
  const jobName = (k: string) => jobs.find((j) => j.id === k)?.name || 'Obra'
  const approved = (p: any) =>
    p.status === 'Aprovada' || jobs.some((j) => j.id === p.id)
  window.mfApproved = list.filter(approved).map((p) => p.id)
  const state = (p: any) => (approved(p) ? 'Aprovada' : p.status || 'Pendente')
  const pending = quotes.filter((p) => state(p) === 'Pendente')
  const due = jobs.map((j) => finances(j, d))
  const alerts: any[] = []
  function alertItem(dateStr: string, name: string, target: string, key = '') {
    if (dateStr && dateStr <= plus(today, 7))
      alerts.push({ date: dateStr, name, target, key })
  }
  pending.forEach((p) =>
    alertItem(
      plus(p.issueDate, p.validityDays),
      'Validade da proposta · ' + (p.clientName || p.title),
      'orcamentos',
    ),
  )
  jobs
    .filter((j) => !j.done)
    .forEach((j) => alertItem(j.deadline, 'Entrega · ' + j.name, 'obras', j.id))
  for (const x of [...ledger, ...materials])
    if (!x.paid)
      alertItem(
        x.date,
        (x.kind || 'Material') +
          ' · ' +
          x.note +
          ' · ' +
          jobName(x.job) +
          (prices ? ' · ' + money(x.value) : ''),
        x.kind ? 'obras' : 'materiais',
        x.job,
      )
  for (const s of schedules)
    if (!jobs.some((j) => j.schedule === s.id && j.done)) {
      for (const a of computeScheduleMetrics(s as any).services)
        if (a.progress < 100)
          alertItem(a.computedEnd, s.title + ' · ' + a.name, 'cronograma', s.id)
    }
  alerts.sort((a, b) => a.date.localeCompare(b.date))
  const enter = (k: string, v = '') => {
    if (k === 'cronograma' && v) {
      if (document.querySelector('[data-pending]'))
        return tell('Aguarde o salvamento antes de abrir.')
      sessionStorage.setItem('mf-schedule', v)
      remount((n) => n + 1)
    } else if (k === 'propostas' && v) {
      sessionStorage.setItem('mf-selected-' + uid, v)
      window.dispatchEvent(new CustomEvent('open-budget', { detail: v }))
    } else if (v) select(v)
    go(k)
    show(null)
    open(false)
  }
  async function run(fn: () => Promise<any>) {
    if (busy) return
    wait(true)
    try {
      const result = await fn()
      show(null)
      if (typeof result === 'string' && result) tell(result)
    } catch (e: any) {
      tell(e.message || 'Não foi possível salvar. Confira a conexão.')
    } finally {
      wait(false)
    }
  }
  const edit = (kind: string, data: any = {}) => {
    show({ kind, data })
    if (kind === 'team') {
      setAll(data.allJobs ?? false)
      setValues(data.values ?? false)
      choose(data.role || 'Funcionário')
      check(data.access || profiles.Funcionário)
    }
  }
  function createQuote(c?: any, items?: any[]) {
    if (!ready) return tell('Aguarde as propostas.')
    const p = createBlankProposal()
    if (c)
      Object.assign(p, {
        clientId: c.id,
        clientName: c.name,
        document: c.doc,
        location: c.address,
      })
    if (items) p.items = items
    store.change([p, ...list])
    enter('propostas', p.id)
  }
  function patch(p: any, data: any) {
    store.change((old) =>
      old.map((x) => (x.id === p.id ? { ...x, ...data, updatedAt: now() } : x)),
    )
  }
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData(e.currentTarget),
      kind = modal.kind,
      x = modal.data
    const v: any = Object.fromEntries(fd.entries())
    await run(async () => {
      if (kind === 'team') {
        if (
          (checks.includes('materiais') || checks.includes('diario')) &&
          !checks.includes('obras')
        )
          throw Error('Inclua Obras para liberar Materiais ou Diário.')

        const mail = String(v.actor).trim().toLowerCase()
        if (!checks.length || mail.includes('/') || !mail.includes('@'))
          throw Error('Confira o e-mail e selecione módulos.')
        if (!x.id && d.team.some((t) => t.id === mail))
          throw Error('E-mail já cadastrado. Use Editar.')
        const selected = jobs.filter((j) =>
          fd.getAll('assigned').includes(j.id),
        )
        if (!all && (!selected.length || selected.length > 10))
          throw Error('Escolha de 1 a 10 obras ou marque todas.')
        if (
          !all &&
          checks.some((k) =>
            ['clientes', 'propostas', 'financeiro'].includes(k),
          )
        )
          throw Error(
            'Clientes, Propostas e Financeiro exigem acesso a todas as obras.',
          )
        if (
          !values &&
          checks.some((k) => ['financeiro', 'propostas'].includes(k))
        )
          throw Error('Propostas e Financeiro exigem exibição dos valores.')
        await member({
          name: v.name,
          email: mail,
          id: mail,
          access: checks,
          role,
          blocked: x.blocked || false,
          allJobs: all,
          values,
          jobs: all ? [] : selected.map((j) => j.id),
          schedules: all ? [] : selected.map((j) => j.schedule).filter(Boolean),
        })
        return 'Acesso salvo.'
      }
      if (kind === 'aprovar') {
        if (dirty || error || !ready || approved(x))
          throw Error('Aguarde a proposta ser salva e confira a aprovação.')
        if (v.deadline < v.start)
          throw Error('Confira as datas de início e entrega.')
        if (
          !x.clientName.trim() ||
          !x.items.some((i: any) => i.description.trim() || i.service.trim())
        )
          throw Error('Preencha o cliente e pelo menos um item na proposta.')
        if (x.items.length > 80)
          throw Error('São permitidas até 80 etapas no cronograma.')
        const s = modelo(x, company.name).create('mf_' + x.id, owner())
        s.title = v.name.slice(0, 140)
        s.fieldStart = s.contractStart = v.start
        s.contractEnd = v.deadline
        s.services.forEach((t) => {
          t.startDate = t.endDate = v.start
        })
        const clientId = x.clientId || (can('clientes') ? id() : '')
        const record = {
          ...v,
          client: x.clientName,
          clientId,
          value: total(x.items),
          schedule: s.id,
          done: false,
          links: [],
          updated: now(),
        }
        const b = writeBatch(db)
        if (!x.clientId && clientId)
          b.set(doc(docs('clientes'), clientId), {
            name: x.clientName,
            phone: '',
            doc: x.document,
            address: x.location,
            updated: now(),
          })
        b.set(
          doc(docs('schedules'), s.id),
          buildFirestorePayload(s, owner(), true),
        )
        b.set(doc(docs('obras'), x.id), record)
        project(b, 'obras', x.id, record)
        b.set(
          doc(docs('history'), id()),
          eventData('Aprovação e criação de obra · ' + v.name),
        )
        await b.commit()
        patch(x, { status: 'Aprovada', clientId })
        enter('obras', x.id)
        return 'Obra e cronograma criados. Revise os prazos.'
      }
      if (kind === 'link') {
        let work = v.work
        if (!work) {
          if (!v.contractor || !(Number(v.price) > 0))
            throw Error(
              'Escolha um contratado e informe o valor da empreitada.',
            )
          work = await createWork(
            v.contractor,
            {
              title: x.name,
              serviceDescription: x.client,
              paymentType: 'empreitada',
              contractValue: Number(v.price),
              unit: 'vb',
              unitPrice: 0,
              totalArea: 0,
              areaLabel: '',
              notes: '',
            },
            d.works.length,
          )
        }
        await save(
          'obras',
          { ...x, links: [...(x.links || []), work] },
          'Contrato vinculado · ' + x.name,
        )
        return 'Custo do contrato incluído nesta obra.'
      }
      if (kind === 'diario') {
        const files = (fd.getAll('photos') as File[]).filter((f) => f.size > 0)
        if (files.length > 4)
          throw Error('Escolha até quatro imagens por registro.')
        v.photos = files.length
          ? await Promise.all(files.map(photo))
          : x.photos || []
        if (JSON.stringify(v).length > 920000)
          throw Error('Fotos grandes. Divida em mais de um registro.')
      }
      if (kind === 'materiais' || kind === 'movimentos') {
        v.paid = fd.has('paid')
        if (kind === 'materiais') {
          v.qty = +v.qty
          v.price = +v.price
          v.value = Math.round(v.qty * v.price * 100) / 100
          v.bought = fd.has('bought') || v.paid
        } else v.value = +v.value
      }
      if (kind === 'obras') {
        if (v.deadline < v.start)
          throw Error('A entrega deve ocorrer após o início.')
        v.done = fd.has('done')
      }
      const ref = await save(
        kind,
        { ...x, ...v },
        (x.id ? 'Edição · ' : 'Cadastro · ') +
          kind +
          ' · ' +
          (v.name || v.note || '').slice(0, 120),
      )
      if (kind === 'obras') select(ref)
      return 'Registro salvo.'
    })
  }
  const remove = (k: string, x: any) => {
    if (confirm('Excluir este registro?'))
      void run(async () => {
        if (k === 'team') await member(x, true)
        else
          await save(
            k,
            x,
            'Exclusão · ' + k + ' · ' + (x.name || x.note || x.id),
            true,
          )
        return 'Registro removido.'
      })
  }
  const actions = (k: string, x: any) => (
    <div className="actions">
      <button onClick={() => edit(k, x)}>Editar</button>
      <button onClick={() => remove(k, x)}>Excluir</button>
    </div>
  )
  const start = (text: string, fn: () => void) => (
    <button className="primary" onClick={fn}>
      <Plus size={16} />
      {text}
    </button>
  )
  const empty = (s: string) => <p className="muted">{s}</p>
  const find = (
    <input
      type="search"
      placeholder="Buscar por nome ou descrição"
      value={term}
      onChange={(e) => search(e.target.value)}
    />
  )
  const matches = (...values: any[]) =>
    clean(values.join(' ')).includes(clean(term))
  const jobPicker = (
    <div className="toolbar">
      <label>
        Obra selecionada
        <select value={job?.id || ''} onChange={(e) => select(e.target.value)}>
          {jobs.map((j) => (
            <option key={j.id} value={j.id}>
              {j.name} · {j.client}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
  const stats = (values: any[][]) => (
    <div className="stats">
      {values.map(([n, v, h]) => (
        <div key={n}>
          <span>{n}</span>
          <strong>{v}</strong>
          {h && <small>{h}</small>}
        </div>
      ))}
    </div>
  )
  const activity = (limit = 200) => (
    <section>
      <h3>Próximos prazos e atrasos</h3>
      {!alerts.length &&
        empty('Nenhum prazo vencido ou nos próximos sete dias.')}
      {alerts.slice(0, limit).map((a, i) => (
        <button key={i} className="line" onClick={() => enter(a.target, a.key)}>
          <span className={a.date < today ? 'red' : 'tag'}>{br(a.date)}</span>
          <span>{a.name}</span>
          <ChevronRight size={16} />
        </button>
      ))}
    </section>
  )

  const chart = () => {
    const series = Array.from({ length: 6 }, (_, i) => {
      const t = new Date()
      t.setDate(1)
      t.setMonth(t.getMonth() - 5 + i)
      const month = date(t).slice(0, 7)
      const entries = [...materials, ...ledger].filter(
        (x) => x.paid && x.date.startsWith(month),
      )
      const inc = sum(
        entries.filter((x) => x.kind === 'Recebimento'),
        'value',
      )
      const out =
        sum(
          entries.filter((x) => x.kind !== 'Recebimento'),
          'value',
        ) +
        sum(
          d.disbursements.filter((x) => x.paymentDate.startsWith(month)),
          'totalAmount',
        )
      return {
        inc,
        out,
        month: t.toLocaleDateString('pt-BR', { month: 'short' }),
      }
    })
    const max = Math.max(1, ...series.flatMap((x) => [x.inc, x.out]))
    return (
      <section>
        <h3>
          Fluxo de caixa <small>Últimos seis meses</small>
        </h3>
        <div className="key">
          <b>Entradas</b>
          <b>Saídas</b>
        </div>
        <div className="bars">
          {series.map((x) => (
            <button
              key={x.month}
              title={money(x.inc) + ' / ' + money(x.out)}
              onClick={() =>
                tell(
                  x.month +
                    ' · Entradas ' +
                    money(x.inc) +
                    ' · Saídas ' +
                    money(x.out),
                )
              }
            >
              <span>
                <i style={{ height: (x.inc / max) * 99 + '%' }} />
                <i style={{ height: (x.out / max) * 99 + '%' }} />
              </span>
              {x.month}
            </button>
          ))}
        </div>
      </section>
    )
  }
  function content() {
    if (!can(page)) return empty('Você não tem acesso a esta página.')
    if (page === 'inicio')
      return (
        <>
          {!fail.length && allKeys.some((k) => !loaded.includes(k)) && (
            <p role="status">
              Carregando dados da conta. Aguarde antes de conferir os totais.
            </p>
          )}
          <div className="hero">
            <div>
              <small>MF REFORMAS &nbsp; / &nbsp; {br(today)}</small>
              <h1>Gestão de obras</h1>
              <p>
                {alerts.length
                  ? alerts.length + ' avisos para conferir'
                  : 'Tudo em dia nos próximos sete dias.'}
              </p>
            </div>
            {can('propostas') && start('Nova proposta', () => createQuote())}
          </div>
          {can('obras') &&
            stats([
              [
                'Em andamento',
                jobs.filter((j) => !j.done).length,
                'Inclui as atrasadas',
              ],
              [
                'Atrasadas',
                jobs.filter((j) => status(j) === 'Atrasada').length,
              ],
              ['Concluídas', jobs.filter((j) => j.done).length],
            ])}
          {can('propostas') &&
            stats([
              [
                'Orçado em aberto',
                money(pending.reduce((s, p) => s + total(p.items), 0)),
              ],
              ['Propostas pendentes', pending.length],
              ['Propostas aprovadas', quotes.filter(approved).length],
            ])}
          {can('financeiro') &&
            can('obras') &&
            stats([
              ['Recebido', money(sum(due, 'income'))],
              ['A receber', money(sum(due, 'due'))],
              [
                'Lucro estimado',
                can('materiais')
                  ? money(sum(due, 'profit'))
                  : 'Requer materiais',
              ],
            ])}
          <div className="duo">
            {can('financeiro') && can('materiais') && chart()}
            {activity(4)}
          </div>
          <section>
            <h3>Acesso rápido</h3>
            <div className="quick">
              {menu
                .slice(1, 10)
                .filter(([k]) => can(k))
                .map(([k, n, I]) => (
                  <button key={k} onClick={() => enter(k)}>
                    <I size={21} />
                    {n}
                  </button>
                ))}
            </div>
          </section>
        </>
      )
    if (page === 'alertas')
      return (
        <>
          {activity()}
          <section>
            <h3>Etapas pendentes</h3>
            {schedules.flatMap((s) =>
              computeScheduleMetrics(s as any)
                .services.filter(
                  (a) =>
                    a.progress < 100 &&
                    !jobs.find((j) => j.schedule === s.id && j.done),
                )
                .map((a) => (
                  <button
                    key={s.id + a.id}
                    className="line"
                    onClick={() => enter('cronograma', s.id)}
                  >
                    {s.title} · {a.name}
                    <b>
                      {a.progress}% · {br(a.computedEnd)}
                    </b>
                  </button>
                )),
            )}
          </section>
        </>
      )
    if (page === 'clientes')
      return (
        <>
          <div className="toolbar">
            {find}
            {start('Novo cliente', () => edit('clientes'))}
          </div>
          {!clients.length &&
            empty(
              'Cadastre o primeiro cliente para preencher propostas automaticamente.',
            )}
          {clients
            .filter((c) => matches(c.name, c.doc, c.phone))
            .map((c) => {
              const budgets = quotes.filter((p) => p.clientId === c.id)
              const works = jobs.filter((j) => j.clientId === c.id)
              const tel = c.phone?.replace(/\D/g, '')
              return (
                <section key={c.id}>
                  <h3>{c.name}</h3>
                  <p>
                    {[c.doc, c.phone, c.address].filter(Boolean).join(' · ')}
                  </p>
                  <div className="actions">
                    {can('propostas') &&
                      start('Criar proposta', () => createQuote(c))}
                    {tel && (
                      <a
                        className="link"
                        target="_blank"
                        rel="noreferrer"
                        href={
                          'https://wa.me/' +
                          (tel.length <= 11 ? '55' : '') +
                          tel
                        }
                      >
                        WhatsApp
                      </a>
                    )}
                    <button onClick={() => edit('clientes', c)}>Editar</button>
                    {!budgets.length && !works.length && (
                      <button onClick={() => remove('clientes', c)}>
                        Excluir
                      </button>
                    )}
                  </div>
                  <details>
                    <summary>
                      Histórico · {budgets.length} propostas e {works.length}{' '}
                      obras
                    </summary>
                    {budgets.map((p) => (
                      <button
                        className="line"
                        key={p.id}
                        onClick={() => enter('propostas', p.id)}
                      >
                        {br(p.issueDate)} · {p.title} · {state(p)}{' '}
                        <b>{money(total(p.items))}</b>
                      </button>
                    ))}
                    {works.map((j) => (
                      <button
                        className="line"
                        key={j.id}
                        onClick={() => enter('obras', j.id)}
                      >
                        {j.name} · {status(j)}
                      </button>
                    ))}
                  </details>
                </section>
              )
            })}
        </>
      )
    if (page === 'orcamentos')
      return (
        <>
          <div className="toolbar">
            {find}
            <select
              aria-label="Situação"
              value={filter}
              onChange={(e) => filterBy(e.target.value)}
            >
              {['Todos', 'Pendente', 'Aprovada', 'Arquivada'].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            {start('Nova proposta', () => createQuote())}
          </div>
          {!quotes.length &&
            empty('Crie uma proposta ou comece pelo cadastro de clientes.')}
          {quotes
            .filter(
              (p) =>
                (filter === 'Todos' || state(p) === filter) &&
                matches(p.clientName, p.title, p.location),
            )
            .map((p) => (
              <section key={p.id}>
                <small>
                  {state(p)} · Válida até{' '}
                  {br(plus(p.issueDate, p.validityDays))}
                </small>
                <h3>
                  {p.clientName || 'Cliente não informado'}{' '}
                  <b>{money(total(p.items))}</b>
                </h3>
                <p>
                  {p.title} · {p.location}
                </p>
                <div className="actions">
                  <button onClick={() => enter('propostas', p.id)}>
                    Abrir proposta
                  </button>
                  {can('calculadoras') && state(p) === 'Pendente' && (
                    <button
                      onClick={() => {
                        dest(p.id)
                        reopen((v) => v + 1)
                        go('calculadoras')
                      }}
                    >
                      Cálculos
                    </button>
                  )}
                  {approved(p) ? (
                    can('obras') && (
                      <button onClick={() => enter('obras', p.id)}>
                        Ver obra
                      </button>
                    )
                  ) : (
                    <>
                      {clients.length > 0 && (
                        <select
                          aria-label="Vincular cliente"
                          value={p.clientId || ''}
                          onChange={(e) => {
                            const c = clients.find(
                              (c) => c.id === e.target.value,
                            )
                            if (c)
                              patch(p, {
                                clientId: c.id,
                                clientName: c.name,
                                document: c.doc,
                                location: c.address,
                              })
                          }}
                        >
                          <option value="">Vincular cliente</option>
                          {clients.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      )}
                      {state(p) === 'Pendente' &&
                        can('obras') &&
                        can('cronograma') && (
                          <button
                            className="primary"
                            onClick={() => edit('aprovar', p)}
                            disabled={dirty || !!error}
                          >
                            Aprovar e criar obra
                          </button>
                        )}
                      <button
                        onClick={() =>
                          patch(p, {
                            status:
                              state(p) === 'Pendente'
                                ? 'Arquivada'
                                : 'Pendente',
                          })
                        }
                      >
                        {state(p) === 'Pendente' ? 'Arquivar' : 'Reabrir'}
                      </button>
                    </>
                  )}
                </div>
              </section>
            ))}
        </>
      )
    if (page === 'admin')
      return (
        <>
          <section>
            <h3>Meu acesso</h3>
            <p>{email}</p>
            <p>
              {own ? 'Titular' : scope?.role} ·{' '}
              {own || scope?.allJobs ? 'Todas as obras' : 'Obras selecionadas'}{' '}
              · {prices ? 'Com valores' : 'Sem valores'}
            </p>
            <div className="actions">
              <button onClick={() => theme(!dark)}>
                {dark ? 'Modo claro' : 'Modo escuro'}
              </button>
              {install && (
                <button
                  onClick={() => {
                    promptEvent?.prompt()
                    promptEvent = null
                    setInstall(false)
                  }}
                >
                  Instalar aplicativo
                </button>
              )}
              <button onClick={logout}>Sair</button>
            </div>
          </section>
          {admin && (
            <>
              <section>
                <h3>Equipe e permissões</h3>
                <p>
                  Você é o titular. Só o titular gerencia os acessos, o backup e
                  o histórico. Sem valores, Obras e Materiais ficam disponíveis
                  para consulta. Para registros da versão anterior, atualize a
                  consulta antes de liberar a equipe.
                </p>
                <button onClick={() => void run(publishExisting)}>
                  Atualizar consulta sem preços
                </button>
                {start('Adicionar usuário', () => edit('team'))}
                {d.team.map((u) => (
                  <div key={u.id} className="line">
                    <div>
                      <b>
                        {u.name} · {u.blocked ? 'Bloqueado' : 'Ativo'}
                      </b>
                      <p style={{ overflowWrap: 'anywhere' }}>{u.email}</p>
                      <p>
                        {u.allJobs
                          ? 'Todas as obras'
                          : u.jobs
                              .map((j: string) => jobName(j))
                              .join(', ')}{' '}
                        · {u.values ? 'Com valores' : 'Sem valores'}
                      </p>
                      <p>
                        Último acesso ·{' '}
                        {d.visits
                          .find((v) => v.id === u.email)
                          ?.at?.toDate()
                          .toLocaleString('pt-BR') || 'Ainda não entrou'}
                      </p>
                      <p>
                        {u.role} ·{' '}
                        {u.access.map((k: string) => names[k]).join(', ')}
                      </p>
                    </div>
                    <div className="actions">
                      <button onClick={() => edit('team', u)}>Editar</button>
                      <button
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await member({ ...u, blocked: !u.blocked })
                            return u.blocked
                              ? 'Acesso liberado.'
                              : 'Acesso bloqueado.'
                          })
                        }
                      >
                        {u.blocked ? 'Desbloquear' : 'Bloquear'}
                      </button>
                      <button onClick={() => remove('team', u)}>Excluir</button>
                    </div>
                  </div>
                ))}
                <div className="actions">
                  {Object.entries(profiles).map(([r, v]) => (
                    <button
                      key={r}
                      onClick={() => {
                        simulate(v)
                        go('inicio')
                      }}
                    >
                      Simular {r}
                    </button>
                  ))}
                </div>
              </section>
              <section>
                <h3>Backup e recuperação</h3>
                <p>
                  Recupera dados ausentes neste espaço. Não substitui registros
                  existentes nem concede permissões. Anexos disponíveis apenas
                  no Drive precisam do Drive.
                </p>
                <div className="actions">
                  <button
                    className="primary"
                    disabled={
                      dirty ||
                      busy ||
                      !!error ||
                      !!fail.length ||
                      allKeys.some((k) => !loaded.includes(k))
                    }
                    onClick={() => run(exportAll)}
                  >
                    Gerar backup 2.1
                  </button>
                  <label className="link">
                    Restaurar backup 2.1
                    <input
                      hidden
                      type="file"
                      accept=".json"
                      onChange={(e) => {
                        const f = e.target.files?.[0]
                        e.target.value = ''
                        if (f) void run(() => restore(f))
                      }}
                    />
                  </label>
                </div>
                <h4>Propostas e migração 2.0</h4>
                <Transfer uid={owner()} />
              </section>
              <section>
                <h3>Histórico de alterações</h3>
                {find}
                {[...d.history]
                  .sort(
                    (a, b) => (b.at?.toMillis() || 0) - (a.at?.toMillis() || 0),
                  )
                  .filter((a) => matches(a.action, a.email))
                  .map((a) => (
                    <div key={a.id} className="line">
                      <div>
                        <b>{a.action}</b>
                        <p>
                          {a.email} · {a.at?.toDate().toLocaleString('pt-BR')}
                        </p>
                      </div>
                    </div>
                  ))}
              </section>
            </>
          )}
        </>
      )
    if (!job)
      return (
        <section>
          <h3>Crie a primeira obra</h3>
          <p>
            Ao aprovar um orçamento, você cria a obra e o cronograma. Para
            acessar o diário e os materiais, é preciso ter acesso a Obras.
          </p>
          {can('propostas') && (
            <button className="primary" onClick={() => go('orcamentos')}>
              Ver orçamentos
            </button>
          )}
        </section>
      )
    if (page === 'fechamento')
      return (
        <Closing
          job={job}
          jobs={jobs}
          select={select}
          rows={d.fechamentos}
          ready={
            loaded.includes('fechamentos') && !fail.includes('fechamentos')
          }
        />
      )
    if (page === 'diario')
      return (
        <>
          {jobPicker}
          <div className="toolbar">
            {start('Novo registro', () => edit('diario', { job: job.id }))}
            <button
              disabled={!byJob(diary).length}
              onClick={() =>
                run(() =>
                  report(
                    job,
                    byJob(diary).sort((a, b) => a.date.localeCompare(b.date)),
                  ),
                )
              }
            >
              Relatório fotográfico PDF
            </button>
          </div>
          {byJob(diary)
            .sort((a, b) => b.date.localeCompare(a.date))
            .map((x) => (
              <section key={x.id}>
                <small>
                  {br(x.date)} · {x.stage}
                </small>
                <h3>{x.note}</h3>
                <p>Equipe · {x.people}</p>
                <p>{x.issue}</p>
                <div className="gallery">
                  {x.photos.map((src: string, i: number) => (
                    <img key={i} src={src} alt={x.stage} />
                  ))}
                </div>
                {actions('diario', x)}
              </section>
            ))}
        </>
      )
    if (page === 'materiais')
      return (
        <>
          {jobPicker}
          <div className="toolbar">
            {prices &&
              start('Novo material', () => edit('materiais', { job: job.id }))}
            {find}
          </div>
          {stats([
            [
              prices ? 'Custo previsto' : 'Itens',
              prices
                ? money(sum(byJob(materials), 'value'))
                : byJob(materials).length,
            ],
            ['Comprados', byJob(materials).filter((x) => x.bought).length],
            ['Falta comprar', byJob(materials).filter((x) => !x.bought).length],
          ])}
          {byJob(materials)
            .filter((x) => matches(x.note, x.room))
            .map((x) => (
              <section key={x.id}>
                <small>
                  {x.room} ·{' '}
                  {x.paid ? 'Pago' : x.bought ? 'Comprado' : 'A comprar'}
                </small>
                <h3>
                  {x.note}
                  {prices && <b>{money(x.value)}</b>}
                </h3>
                <p>
                  {x.qty} {x.unit}
                  {prices ? ' × ' + money(x.price) : ''} · {br(x.date)}
                </p>
                {prices && actions('materiais', x)}
              </section>
            ))}
        </>
      )
    if (page !== 'obras') return null
    const f = finances(job, d)
    return (
      <>
        {jobPicker}
        <section>
          <small>
            {status(job)} · Entrega {br(job.deadline)}
          </small>
          <h3>
            {job.name} {prices && <b>{money(job.value)}</b>}
          </h3>
          <p>
            {job.client} · {job.address}
          </p>
          <div className="actions">
            {can('fechamento') && (
              <button onClick={() => go('fechamento')}>Fechamento MF</button>
            )}
            {prices && (
              <button onClick={() => edit('obras', job)}>Editar obra</button>
            )}
            {can('cronograma') && (
              <button onClick={() => enter('cronograma', job.schedule)}>
                Cronograma
              </button>
            )}
            {can('diario') && (
              <button onClick={() => go('diario')}>Diário</button>
            )}
            {can('materiais') && (
              <button onClick={() => go('materiais')}>Materiais</button>
            )}
          </div>
        </section>
        {can('financeiro') && (
          <>
            {stats([
              ['Recebido', money(f.income)],
              ['A receber', money(f.due)],
              ['Mão de obra', money(f.labor)],
            ])}
            {can('materiais') &&
              stats([
                ['Materiais', money(f.materials)],
                ['Extras', money(f.extras)],
                [
                  'Lucro estimado',
                  money(f.profit),
                  job.value
                    ? 'Margem ' +
                      ((100 * f.profit) / job.value).toFixed(1) +
                      '%'
                    : 'Sem margem calculável',
                ],
              ])}
            <section>
              <h3>Contratos vinculados</h3>
              <p>
                O custo considera o valor contratado uma vez. Os pagamentos do
                Financeiro entram no fluxo de caixa. Evite lançar o mesmo custo
                manualmente.
              </p>
              {start('Vincular contrato', () => edit('link', job))}
              {d.works
                .filter((w) => job.links?.includes(w.id))
                .map((w) => (
                  <div className="line" key={w.id}>
                    <span>
                      {w.title} · {money(w.contractValue)}
                      <br />
                      Pago{' '}
                      {money(
                        sum(
                          d.allocations.filter((a) => a.workId === w.id),
                          'amount',
                        ),
                      )}
                    </span>
                    <button
                      onClick={() => {
                        sessionStorage.setItem('mf-contractor', w.contractorId)
                        remount((n) => n + 1)
                        go('financeiro')
                      }}
                    >
                      Financeiro
                    </button>
                    <button
                      onClick={() =>
                        run(() =>
                          save(
                            'obras',
                            {
                              ...job,
                              links: job.links.filter(
                                (k: string) => k !== w.id,
                              ),
                            },
                            'Desvincular · ' + w.title,
                          ).then(() => undefined),
                        )
                      }
                    >
                      Desvincular
                    </button>
                  </div>
                ))}
            </section>
            <section>
              <h3>Recebimentos e despesas</h3>
              {start('Novo lançamento', () =>
                edit('movimentos', { job: job.id }),
              )}
              {byJob(ledger)
                .sort((a, b) => b.date.localeCompare(a.date))
                .map((x) => (
                  <div className="line" key={x.id}>
                    <span>
                      {x.kind} · {x.note}
                      <br />
                      {br(x.date)} · {x.paid ? 'Efetivado' : 'Pendente'}
                    </span>
                    {prices && <b>{money(x.value)}</b>}
                    {actions('movimentos', x)}
                  </div>
                ))}
            </section>
          </>
        )}
      </>
    )
  }
  function form() {
    if (!modal) return null
    const { kind: k, data: x } = modal
    const input = (
      key: string,
      label: string,
      type = 'text',
      value: any = x[key] ?? '',
      required = true,
    ) => (
      <label>
        {label}
        <input
          name={key}
          type={type}
          required={required}
          defaultValue={value}
          min={type === 'number' ? '0.01' : undefined}
          step="any"
          maxLength={key === 'name' ? 140 : 350}
        />
      </label>
    )
    const toggle = (key: string, label: string) => (
      <label className="toggle">
        <input type="checkbox" name={key} defaultChecked={!!x[key]} />
        {label}
      </label>
    )
    const opts = (key: string, label: string, items: string[]) => (
      <label>
        {label}
        <select name={key} defaultValue={x[key]}>
          {items.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
    )
    const titles: any = {
      clientes: 'Cliente',
      obras: 'Editar obra',
      team: 'Acesso individual',
      aprovar: 'Aprovar e criar obra',
      link: 'Vincular contrato',
      diario: 'Diário de obra',
      materiais: 'Material',
      movimentos: 'Lançamento',
    }
    return (
      <div
        className="veil"
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !busy) show(null)
        }}
      >
        <form role="dialog" aria-modal="true" onSubmit={submit}>
          <h3>
            {titles[k]}
            <button
              type="button"
              aria-label="Fechar"
              onClick={() => show(null)}
            >
              <X size={18} />
            </button>
          </h3>
          {k === 'clientes' && (
            <>
              {input('name', 'Nome ou razão social')}
              {input('doc', 'CPF ou CNPJ', 'text', x.doc || '', false)}
              {input('phone', 'Telefone com DDD', 'tel', x.phone || '', false)}
              {input('address', 'Endereço', 'text', x.address || '', false)}
            </>
          )}
          {(k === 'aprovar' || k === 'obras') && (
            <>
              {k === 'aprovar' && (
                <p>
                  {x.clientName} · {money(total(x.items))}. O valor aprovado
                  fica registrado. Cada item preenchido inicia com um dia útil.
                  Ajuste os prazos no cronograma.
                </p>
              )}
              {input('name', 'Nome da obra', 'text', x.name || x.title)}
              {input(
                'address',
                'Endereço',
                'text',
                x.address || x.location || '',
                false,
              )}
              {input('start', 'Início', 'date', x.start || today)}
              {input(
                'deadline',
                'Entrega',
                'date',
                x.deadline || plus(today, 90),
              )}
              {k === 'obras' && (
                <>
                  {toggle('done', 'Obra concluída')}
                  <p>A programação das etapas é editada no Cronograma.</p>
                </>
              )}
            </>
          )}
          {k === 'link' && (
            <>
              <label>
                Contrato existente
                <select name="work">
                  <option value="">Criar empreitada abaixo</option>
                  {d.works
                    .filter((w) => !jobs.some((j) => j.links?.includes(w.id)))
                    .map((w) => (
                      <option value={w.id} key={w.id}>
                        {w.title} · {money(w.contractValue)}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Contratado da nova empreitada
                <select name="contractor">
                  <option value="">Escolher contratado</option>
                  {d.contractors.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              {input(
                'price',
                'Valor da nova empreitada (R$)',
                'number',
                '',
                false,
              )}
              {!d.contractors.length && (
                <button type="button" onClick={() => enter('financeiro')}>
                  Cadastrar no Financeiro
                </button>
              )}
            </>
          )}
          {k === 'team' && (
            <>
              {input('name', 'Nome')}
              <label>
                E-mail da conta Google
                <input
                  type="email"
                  name="actor"
                  defaultValue={x.id || ''}
                  required
                  readOnly={!!x.id}
                />
              </label>
              <label>
                Perfil
                <select
                  value={role}
                  onChange={(e) => {
                    choose(e.target.value)
                    check(profiles[e.target.value])
                    const broad = ['Administrador', 'Financeiro'].includes(
                      e.target.value,
                    )
                    setAll(broad)
                    setValues(broad)
                  }}
                >
                  {Object.keys(profiles).map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
              </label>
              <p>
                Personalize os módulos. Diário e materiais usam o cadastro de
                obras.
              </p>
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={values}
                  onChange={(e) => setValues(e.target.checked)}
                />{' '}
                Mostrar valores de obras e materiais
              </label>
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={all}
                  onChange={(e) => setAll(e.target.checked)}
                />{' '}
                Todas as obras, inclusive futuras
              </label>
              {!all && (
                <fieldset>
                  <legend>Selecione até 10 obras</legend>
                  {!jobs.length && (
                    <p>Aprove uma proposta para criar a primeira obra.</p>
                  )}
                  {jobs.map((j) => (
                    <label className="toggle" key={j.id}>
                      <input
                        type="checkbox"
                        name="assigned"
                        value={j.id}
                        defaultChecked={x.jobs?.includes(j.id)}
                      />
                      {j.name}
                    </label>
                  ))}
                </fieldset>
              )}
              <p>
                Clientes, Propostas e Financeiro abrangem a empresa inteira.
                Propostas e Financeiro incluem preços.
              </p>
              {rights.map((r) => (
                <label key={r} className="toggle">
                  <input
                    type="checkbox"
                    checked={checks.includes(r)}
                    onChange={() =>
                      check(
                        checks.includes(r)
                          ? checks.filter((c) => c !== r)
                          : [...checks, r],
                      )
                    }
                  />
                  {names[r]}
                </label>
              ))}
            </>
          )}
          {['diario', 'materiais', 'movimentos'].includes(k) && (
            <>
              <input type="hidden" name="job" value={x.job} />
              {input(
                'date',
                k === 'diario' ? 'Data' : 'Data prevista ou efetiva',
                'date',
                x.date || today,
              )}
              {k === 'movimentos' &&
                opts('kind', 'Tipo', ['Recebimento', 'Mão de obra', 'Extra'])}
              {k === 'diario' &&
                opts('stage', 'Momento', ['Antes', 'Durante', 'Depois'])}
              {input(
                'note',
                k === 'diario'
                  ? 'Serviços realizados'
                  : k === 'materiais'
                    ? 'Nome do material'
                    : 'Descrição',
              )}
              {k === 'diario' && (
                <>
                  {input(
                    'people',
                    'Funcionários presentes',
                    'text',
                    x.people || '',
                    false,
                  )}
                  <label>
                    Ocorrências e imprevistos
                    <textarea name="issue" defaultValue={x.issue} />
                  </label>
                  <label>
                    Até 4 fotos (substituem as atuais)
                    <input
                      type="file"
                      name="photos"
                      multiple
                      accept="image/*"
                    />
                  </label>
                </>
              )}
              {k === 'materiais' && (
                <>
                  {input('room', 'Ambiente', 'text', x.room || '', false)}
                  {input('qty', 'Quantidade', 'number', x.qty || 1)}
                  {input('unit', 'Unidade', 'text', x.unit || 'un')}
                  {input('price', 'Preço unitário (R$)', 'number')}
                  {toggle('bought', 'Comprado')}
                  {toggle('paid', 'Pago')}
                </>
              )}
              {k === 'movimentos' && (
                <>
                  {input('value', 'Valor (R$)', 'number')}
                  {toggle('paid', 'Já recebi ou paguei')}
                </>
              )}
            </>
          )}
          <button type="submit" className="primary" disabled={busy}>
            {busy
              ? 'Salvando…'
              : k === 'aprovar'
                ? 'Confirmar aprovação'
                : 'Salvar'}
          </button>
        </form>
      </div>
    )
  }
  function logout() {
    if (dirty || document.querySelector('[data-pending]'))
      return tell('Aguarde o salvamento.')
    sessionStorage.removeItem('mf-workspace')
    void signOutAccount()
  }
  const nav = menu.filter(([k]) => can(k))
  function item([k, n, I]: any[]) {
    return (
      <a
        key={k}
        href={'#' + k}
        onClick={() => open(false)}
        aria-current={k === page ? 'page' : undefined}
      >
        <I size={18} />
        {n}
        {k === 'alertas' && !!alerts.length && <b>{alerts.length}</b>}
      </a>
    )
  }
  return (
    <div className="mf-shell">
      {drawer && (
        <button
          aria-label="Fechar menu"
          className="shade"
          onClick={() => open(false)}
        />
      )}
      <aside className={'mf-side ' + (drawer ? 'opened' : '')}>
        <strong>
          <img src="/icon.svg" /> MF Obras <small>2.5</small>
        </strong>
        <nav>{nav.map(item)}</nav>
        <footer>
          <span>{email}</span>
          <button onClick={logout}>
            <LogOut size={16} /> Sair
          </button>
        </footer>
      </aside>
      <div className="mf-frame">
        <header className="mf-top">
          <button
            className="mobile"
            aria-label="Menu"
            onClick={() => open(true)}
          >
            <Menu />
          </button>
          <strong>{names[page] || 'MF Obras'}</strong>
          {localMode && <small>TESTE LOCAL</small>}
          {preview && (
            <button onClick={() => simulate(null)}>Sair da simulação</button>
          )}
          <button aria-label="Alternar tema" onClick={() => theme(!dark)}>
            {dark ? <Sun size={19} /> : <Moon size={19} />}
          </button>
          <button aria-label="Abrir avisos" onClick={() => go('alertas')}>
            <Bell size={19} />
            {alerts.length || ''}
          </button>
        </header>
        {(error || dirty || fail.length > 0) && (
          <div className="notice" data-pending={dirty ? 'yes' : undefined}>
            {error ||
              (dirty
                ? 'Salvando propostas…'
                : 'Falha ao carregar ' +
                  fail.join(', ') +
                  '. Verifique as permissões antes de usar os totais.')}
            {error && (
              <>
                <button onClick={store.flush}>Tentar novamente</button>
                <button
                  onClick={() =>
                    download({ format: 'mf-v2', company, list, schedules: [] })
                  }
                >
                  Baixar cópia
                </button>
              </>
            )}
          </div>
        )}
        {notice && (
          <button role="status" className="mf-toast" onClick={() => tell('')}>
            {notice}
          </button>
        )}
        <div className="mf-content">
          {(!modules[page] || !can(page)) && page !== 'calculadoras' && (
            <main className="mf">
              {content()}
              {form()}
            </main>
          )}
          {page === 'propostas' && !ready && (
            <div className="empty">Buscando propostas…</div>
          )}
          {Object.entries(modules).map(
            ([key, App]: any) =>
              visited.includes(key) &&
              can(key) &&
              (key !== 'propostas' || ready) && (
                <div
                  hidden={page !== key}
                  className={'area ' + key}
                  key={key + (key === 'propostas' ? 0 : refresh)}
                >
                  <ErrorBoundary>
                    <Suspense
                      fallback={<div className="empty">Carregando…</div>}
                    >
                      <App />
                    </Suspense>
                  </ErrorBoundary>
                </div>
              ),
          )}
          {visited.includes('calculadoras') && can('calculadoras') && (
            <div className="tools" hidden={page !== 'calculadoras'}>
              <Tools
                key={calcOpen}
                target={destination}
                to={dest}
                clients={clients}
                enabled={can('propostas') && ready && !error}
                list={pending}
                view={(key: string) => enter('propostas', key)}
                send={(
                  target: string,
                  client: any,
                  items: any[],
                  remove: string[],
                  show: boolean,
                ) => {
                  if (!ready || error || !can('propostas')) {
                    tell(
                      'Aguarde a sincronização ou verifique o acesso a Orçamentos.',
                    )
                    return false
                  }
                  const prev: any = pending.find((p) => p.id === target)
                  if (target && !prev) {
                    tell('Orçamento indisponível. Escolha outro destino.')
                    return false
                  }
                  if (!prev && !items.length) return false
                  const p: any = prev ? { ...prev } : createBlankProposal()
                  if (!prev && client)
                    Object.assign(p, {
                      clientName: client.name || '',
                      clientId: client.id || '',
                      document: client.doc || '',
                      location: client.address || '',
                    })
                  if (!p.clientName && client?.name) p.clientName = client.name
                  const merged = prev
                    ? p.items.filter(
                        (x: any) =>
                          !remove.includes(x.id) &&
                          (x.description ||
                            x.unitPrice ||
                            x.totalOverride ||
                            x.calcSource),
                      )
                    : []
                  for (const x of items) {
                    const i = merged.findIndex(
                      (v: any) => v.id === x.id && v.calcSource,
                    )
                    if (i >= 0)
                      merged[i] = { ...merged[i], ...x, code: merged[i].code }
                    else {
                      let n = 1
                      while (merged.some((v: any) => v.code === 'C.' + n)) n++
                      merged.push({ ...x, code: 'C.' + n })
                    }
                  }
                  p.items = merged
                  p.updatedAt = now()
                  if (
                    new TextEncoder().encode(JSON.stringify(p)).length > 940000
                  ) {
                    tell('Orçamento muito grande. Divida os cálculos.')
                    return false
                  }
                  store.change(
                    prev
                      ? list.map((v) => (v.id === p.id ? p : v))
                      : [p, ...list],
                  )
                  dest(p.id)
                  tell('Orçamento atualizado · ' + money(total(merged)))
                  if (show) enter('propostas', p.id)
                  return true
                }}
                notify={tell}
              />
            </div>
          )}
        </div>
      </div>
      <nav className="mf-bottom">
        {nav
          .filter(([k]) =>
            ['inicio', 'obras', 'orcamentos', 'financeiro'].includes(k),
          )
          .map(item)}
        <button onClick={() => open(true)}>
          <Menu size={18} />
          Mais
        </button>
      </nav>
    </div>
  )
}
function Tools({
  list,
  clients,
  target,
  to,
  enabled,
  view,
  send,
  notify,
}: any) {
  const [tab, set] = useState(false),
    [customer, choose] = useState(''),
    [roomName, roomSet] = useState(''),
    [pair, pairSet] = useState('')
  const current = list.find((p: any) => p.id === target)
  const client = clients.find((x: any) => x.id === customer)
  const cement: any[] =
    current?.items.filter((x: any) => x.calcSource?.type === 'mix') || []
  const justCreated = useRef(false)
  const fresh = ['', '', '', '', '50', '10', '', '']
  function resetMix() {
    pairSet('')
    roomSet('')
    values(fresh)
  }
  const [inputs, values] = useState(['', '', '', '', '50', '10', '', ''])
  const [l, w, c, s, bag, loss, pc, ps] = inputs.map(Number)
  const area = l * w,
    factor = area * (1 + loss / 100),
    bags = Math.ceil((factor * c) / bag),
    sand = Math.ceil(factor * s * 1000) / 1000
  const frame = useRef<HTMLIFrameElement>(null)
  const key =
    'mf-calc-' +
    owner() +
    (auth.currentUser?.uid === owner() ? '' : '-' + auth.currentUser?.uid)
  function post(data: any) {
    frame.current?.contentWindow?.postMessage(data, '*')
  }
  function populate() {
    if (!enabled) return
    const items = (current?.items || [])
      .filter((x: any) => x.calcSource?.type === 'calc')
      .map((x: any) => ({ ...x.calcSource.snapshot, id: x.id }))
    post({
      kind: 'mf-bind',
      target,
      client: current?.clientName || client?.name || '',
      items,
    })
  }
  useEffect(() => {
    if (!enabled) return
    if (justCreated.current && target) {
      justCreated.current = false
      post({ kind: 'mf-linked', target })
      return
    }
    populate()
    resetMix()
  }, [target, customer, enabled, !!current])
  function ship(src: any[], remove: string[] = [], show = false, name = '') {
    if (!enabled) {
      notify('O cálculo ficou no aparelho. Verifique o acesso a Orçamentos.')
      return false
    }
    if (!src.length && !remove.length) {
      if (target && show) view(target)
      else notify('Adicione um cálculo.')
      return false
    }
    if (
      src.some(
        (x) =>
          !(x.qty > 0) || !Number.isFinite(x.sum) || !isFinite(x.sum / x.qty),
      )
    )
      return false
    const ok = send(
      target,
      client || { name },
      src.map((a) => ({
        id: a.id,
        service: 'MATERIAL',
        description: a.description,
        unit: a.unit,
        quantity: a.qty,
        unitPrice: a.sum / a.qty,
        manualTotal: true,
        totalOverride: Math.round(a.sum * 100) / 100,
        calcSource: a.source,
      })),
      remove,
      show,
    )
    if (ok && !target) justCreated.current = true
    return ok
  }
  useEffect(() => {
    function receive(e: MessageEvent) {
      if (e.source !== frame.current?.contentWindow) return
      if (e.data?.kind === 'mf-state') {
        try {
          localStorage.setItem(key, JSON.stringify(e.data.state))
        } catch {
          notify('Sem espaço para o histórico da calculadora.')
        }
      }
      if (e.data?.kind === 'mf-quote' && e.data.target === target) {
        if (e.data.show && target && current) {
          view(target)
          return
        }
        const rows = e.data.onlyNew
          ? e.data.items.filter(
              (x: any) => !current?.items.some((v: any) => v.id === x.id),
            )
          : e.data.items
        if (e.data.onlyNew && !rows.length) {
          notify('Os cálculos já estão vinculados.')
          return
        }
        ship(rows, e.data.remove, e.data.show, e.data.client)
      }
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  })
  return (
    <>
      <div className="mf calcbar">
        <button className={!tab ? 'primary' : ''} onClick={() => set(false)}>
          Calculadoras
        </button>
        <button className={tab ? 'primary' : ''} onClick={() => set(true)}>
          Cimento e areia
        </button>
        {enabled && (
          <>
            <select
              aria-label="Orçamento"
              value={target}
              onChange={(e) => {
                choose('')
                to(e.target.value)
              }}
            >
              <option value="">Novo orçamento</option>
              {target && !current && (
                <option value={target}>
                  Indisponível • troque o orçamento
                </option>
              )}
              {list.map((p: any) => (
                <option key={p.id} value={p.id}>
                  {p.clientName || 'Sem cliente'} · {p.title} ·{' '}
                  {money(total(p.items))} · {p.id.slice(-5)}
                </option>
              ))}
            </select>
            {!target && (
              <select
                aria-label="Cliente"
                value={customer}
                onChange={(e) => choose(e.target.value)}
              >
                <option value="">Selecionar cliente</option>
                {clients.map((x: any) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            )}
            {current && (
              <button onClick={() => view(target)}>
                Abrir orçamento · {money(total(current.items))}
              </button>
            )}
            <small>
              {target
                ? 'Abra a proposta para gerar o PDF completo.'
                : 'Ao adicionar o primeiro cálculo, o sistema cria o orçamento.'}
            </small>
          </>
        )}
      </div>
      <iframe
        hidden={tab}
        ref={frame}
        title="Calculadora de Obras Pro"
        src="/calculadora.html"
        sandbox="allow-scripts allow-forms allow-downloads allow-modals allow-popups"
        onLoad={() => {
          frame.current?.contentWindow?.postMessage(
            {
              kind: 'mf-init',
              state: JSON.parse(localStorage.getItem(key) || 'null'),
            },
            '*',
          )
          populate()
        }}
      />
      {tab && (
        <div className="mf">
          <section>
            <h3>Cimento e areia por ambiente</h3>
            <div className="actions">
              {Array.from(new Set(cement.map((x) => x.calcSource.group))).map(
                (g) => {
                  const a = cement.find(
                    (x) => x.calcSource.group === g,
                  ).calcSource
                  return (
                    <button
                      key={g}
                      onClick={() => {
                        pairSet(g)
                        values(a.inputs)
                        roomSet(a.room)
                      }}
                    >
                      Editar · {a.room}
                    </button>
                  )
                },
              )}
              {pair && <button onClick={resetMix}>Novo ambiente</button>}
            </div>
            <p>
              Use os consumos por m² da ficha do produto ou do projeto para a
              espessura escolhida.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const room = new FormData(e.currentTarget).get('room')
                const group = pair || id()
                const source = { type: 'mix', inputs, room, group }
                const idx = (part: string) =>
                  cement.find(
                    (x) =>
                      x.calcSource.group === group &&
                      x.calcSource.part === part,
                  )?.id || id()
                if (
                  ship([
                    {
                      id: idx('bag'),
                      source: { ...source, part: 'bag' },
                      description:
                        'Cimento · ' + room + ' · ' + area.toFixed(2) + ' m²',
                      unit: 'saco',
                      qty: bags,
                      sum: bags * pc,
                    },
                    {
                      id: idx('sand'),
                      source: { ...source, part: 'sand' },
                      description:
                        'Areia · ' + room + ' · ' + area.toFixed(2) + ' m²',
                      unit: 'm³',
                      qty: sand,
                      sum: sand * ps,
                    },
                  ])
                )
                  pairSet(group)
              }}
            >
              <label>
                Ambiente
                <input
                  name="room"
                  required
                  value={roomName}
                  onChange={(e) => roomSet(e.target.value)}
                />
              </label>
              <div className="duo">
                {[
                  'Comprimento (m)',
                  'Largura (m)',
                  'Cimento (kg/m²)',
                  'Areia (m³/m²)',
                  'Peso do saco (kg)',
                  'Perda (%)',
                  'R$ por saco',
                  'R$ por m³',
                ].map((name, i) => (
                  <label key={name}>
                    {name}
                    <input
                      type="number"
                      step="any"
                      min={i >= 5 ? 0 : 0.00001}
                      value={inputs[i]}
                      required
                      onChange={(e) =>
                        values(
                          inputs.map((n, j) => (i === j ? e.target.value : n)),
                        )
                      }
                    />
                  </label>
                ))}
              </div>
              {area > 0 && bag > 0 && (
                <h3>
                  {area.toFixed(2)} m² · {bags} sacos · {sand} m³ ·{' '}
                  {money(bags * pc + sand * ps)}
                </h3>
              )}
              <button className="primary">
                {pair ? 'Atualizar cálculo' : 'Adicionar ao orçamento'}
              </button>
            </form>
          </section>
        </div>
      )}
    </>
  )
}
