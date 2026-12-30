import {
  collection,
  documentId,
  getDocsFromServer,
  doc,
  onSnapshot,
  query,
  where,
  setDoc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore'
import { auth, db } from './cronograma/src/firebase/config'
import { db as fin } from './financeiro/src/lib/firebase'
import { generateId } from './propostas/src/utils/formatters'
export const rights = [
  'clientes',
  'propostas',
  'obras',
  'cronograma',
  'financeiro',
  'diario',
  'materiais',
  'calculadoras',
]
export const profiles: Record<string, string[]> = {
  Funcionário: ['obras', 'diario', 'materiais'],
  Engenheiro: ['obras', 'cronograma', 'diario', 'materiais', 'calculadoras'],
  Financeiro: ['clientes', 'propostas', 'obras', 'financeiro', 'materiais'],
  Administrador: rights,
}
export const perms: Record<string, string> = {
  clientes: 'clientes',
  budgets: 'propostas',
  schedules: 'cronograma',
  obras: 'obras',
  movimentos: 'financeiro',
  fechamentos: 'financeiro',
  materiais: 'materiais',
  diario: 'diario',
  contractors: 'financeiro',
  works: 'financeiro',
  disbursements: 'financeiro',
  allocations: 'financeiro',
  templates: 'financeiro',
}
export const financial = [
  'contractors',
  'works',
  'disbursements',
  'allocations',
  'templates',
]

export let workspace = ''
export let scope: any = null
export function configure(uid: string, record: any) {
  workspace = uid
  scope = record
}
export const owner = () => workspace
export function restrictions(k: string) {
  if (!scope || scope.allJobs) return []
  if (k === 'schedules') return [where(documentId(), 'in', scope.schedules)]
  if (k === 'obras') return [where(documentId(), 'in', scope.jobs)]
  if (['diario', 'materiais'].includes(k))
    return [where('job', 'in', scope.jobs)]
  return []
}
export const docs = (k: string) =>
  financial.includes(k)
    ? collection(fin, k)
    : collection(db, 'users', owner(), k === 'team' ? 'access22' : k)
export function listen(
  k: string,
  cb: (list: any[]) => void,
  fail: (e: any) => void,
) {
  const hidden = scope && !scope.values
  const ref = docs(
    hidden && k === 'obras'
      ? 'fieldJobs'
      : hidden && k === 'materiais'
        ? 'fieldItems'
        : k,
  )
  if (k === 'schedules' && scope && !scope.allJobs && !scope.schedules.length) {
    cb([])
    return () => {}
  }
  return onSnapshot(
    financial.includes(k)
      ? query(ref, where('ownerId', '==', owner()))
      : query(
          ref,
          ...(k === 'schedules' ? [where('ownerId', '==', owner())] : []),
          ...restrictions(k),
        ),
    { includeMetadataChanges: true },
    (snap) => {
      if (snap.metadata.fromCache) return
      cb(snap.docs.map((d) => ({ ...d.data(), id: d.id })))
    },
    fail,
  )
}
export function eventData(action: string, who = auth.currentUser?.uid) {
  return {
    action: action.slice(0, 360),
    actor: who,
    email: auth.currentUser?.email || '',
    at: serverTimestamp(),
  }
}
export const audit = (action: string) =>
  setDoc(doc(docs('history'), generateId()), eventData(action)).catch(() =>
    window.dispatchEvent(
      new CustomEvent('mf-fail', {
        detail: 'Alteração salva sem histórico. Confira as permissões.',
      }),
    ),
  )
export async function save(
  k: string,
  data: any,
  action: string,
  remove = false,
) {
  const b = writeBatch(db),
    { id = generateId(), ...fields } = data
  const ref = doc(docs(k), id)
  if (remove) b.delete(ref)
  else b.set(ref, { ...fields, updated: new Date().toISOString() })
  project(b, k, id, fields, remove)
  b.set(doc(docs('history'), generateId()), eventData(action))
  await b.commit()
  return id
}

export function project(
  b: ReturnType<typeof writeBatch>,
  k: string,
  id: string,
  v: any,
  remove = false,
) {
  if (k !== 'obras' && k !== 'materiais') return
  const job = k === 'obras'
  const target = doc(docs(job ? 'fieldJobs' : 'fieldItems'), id)
  if (remove) {
    b.delete(target)
    return
  }
  const fields = job
    ? ['name', 'address', 'client', 'start', 'deadline', 'done', 'schedule']
    : ['job', 'date', 'note', 'room', 'qty', 'unit', 'bought']
  b.set(
    target,
    Object.fromEntries(
      fields.filter((key) => v[key] !== undefined).map((key) => [key, v[key]]),
    ),
  )
}
export async function publishExisting() {
  for (const k of ['obras', 'materiais']) {
    const list = await getDocsFromServer(docs(k))
    for (let i = 0; i < list.size; i += 200) {
      const b = writeBatch(db)
      for (const d of list.docs.slice(i, i + 200)) project(b, k, d.id, d.data())
      await b.commit()
    }
  }
  await audit('Atualização da consulta sem preços')
  return 'Obras e materiais atualizados para a equipe.'
}
export async function member(record: any, remove = false) {
  if (
    auth.currentUser?.uid !== owner() ||
    record.id === auth.currentUser.email?.toLowerCase()
  )
    throw Error('A conta titular não pode ser alterada.')
  const ref = doc(fin, 'users', owner(), 'access22', record.id)
  const grant =
    !remove && !record.blocked && record.access.includes('financeiro')
  const b = writeBatch(fin)
  if (grant) b.set(ref, { financeiro: true })
  else b.delete(ref)
  if (!grant) await b.commit()
  await save(
    'team',
    record,
    (remove ? 'Acesso excluído' : record.blocked ? 'Bloqueio' : 'Autorização') +
      ' · ' +
      record.email +
      ' · ' +
      record.access.join(', '),
    remove,
  )
  if (grant)
    try {
      await b.commit()
    } catch {
      throw Error('Financeiro pendente. Salve a permissão novamente.')
    }
}
