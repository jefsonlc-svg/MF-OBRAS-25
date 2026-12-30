import {
  doc,
  setDoc,
  serverTimestamp,
  writeBatch,
  getDocs,
  where,
  query,
} from 'firebase/firestore'
import { db, auth } from './cronograma/src/firebase/config'
import { db as fin } from './financeiro/src/lib/firebase'
import {
  getReceiptFile,
  cacheBlobWithKey,
} from './financeiro/src/lib/receiptStorage'
import { project, owner, docs, financial, audit, perms } from './team'
const tables = [
  'clientes',
  'obras',
  'movimentos',
  'fechamentos',
  'diario',
  'materiais',
  'budgets',
  'schedules',
  ...financial,
]
async function rows(t: string) {
  const ref = docs(t)
  const snap = await getDocs(
    financial.includes(t) || t === 'schedules'
      ? query(ref, where('ownerId', '==', owner()))
      : ref,
  )
  return snap.docs.map((d) => ({ ...d.data(), id: d.id }))
}
export async function exportAll() {
  const data: any = {},
    attachments: any[] = []
  for (const t of [...tables, 'team', 'history']) data[t] = await rows(t)
  const keys = new Set<string>()
  for (const x of [
    ...data.contractors,
    ...data.disbursements,
    ...data.templates,
  ]) {
    const k = x.logoStorageKey || x.receiptStorageKey
    if (k) keys.add(k)
  }
  for (const k of keys) {
    const f = await getReceiptFile(k)
    if (!f) continue
    const src = await new Promise((ok, no) => {
      const r = new FileReader()
      r.onload = () => ok(r.result)
      r.onerror = no
      r.readAsDataURL(f.blob)
    })
    attachments.push({ key: k, name: f.name, type: f.mimeType, src })
  }
  const body = {
    format: 'mf21',
    owner: owner(),
    data,
    attachments,
    calculator: localStorage.getItem('mf-calc-' + owner()),
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(body)], { type: 'application/json' }),
  )
  a.download = 'MF_Obras_21_' + new Date().toISOString().slice(0, 10) + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 6000)
  await audit('Backup gerado')
  return (
    'Backup gerado. ' +
    attachments.length +
    ' de ' +
    keys.size +
    ' anexos disponíveis neste navegador.'
  )
}
export async function restore(file: File) {
  const x = JSON.parse(await file.text())
  if (x.format === 'mf21' && x.data && !('fechamentos' in x.data))
    x.data.fechamentos = []
  if (
    x.format !== 'mf21' ||
    x.owner !== owner() ||
    !tables.every(
      (k) =>
        Array.isArray(x.data[k]) &&
        x.data[k].every((r: any) => r && /^[a-zA-Z0-9_-]{1,128}$/.test(r.id)),
    )
  )
    throw Error('Selecione um backup 2.1 deste espaço.')
  if (
    !confirm(
      'Recuperar apenas registros ausentes? A equipe e o histórico ficam preservados. Use somente cópias de confiança.',
    )
  )
    return ''
  let n = 0
  for (const k of tables) {
    const ids = new Set((await rows(k)).map((x) => x.id))
    for (const { id, ...v } of x.data[k]) {
      if (ids.has(id)) continue
      if (financial.includes(k) || k === 'schedules') {
        v.ownerId = owner()
        v.createdAt = serverTimestamp()
        v.updatedAt = serverTimestamp()
        if ('ownerEmail' in v) v.ownerEmail = auth.currentUser?.email || ''
      } else if (k === 'budgets') v.updatedAt = serverTimestamp()
      if (['obras', 'materiais'].includes(k)) {
        const b = writeBatch(db)
        project(b, k, id, v)
        b.set(doc(docs(k), id), v)
        await b.commit()
      } else await setDoc(doc(docs(k), id), v)
      n++
    }
  }
  for (const a of x.attachments || [])
    if (a.src?.startsWith('data:') && !(await getReceiptFile(a.key)))
      await cacheBlobWithKey(
        a.key,
        a.name,
        a.type,
        await (await fetch(a.src)).blob(),
      )
  if (x.calculator && !localStorage.getItem('mf-calc-' + owner()))
    localStorage.setItem('mf-calc-' + owner(), x.calculator)
  await audit('Recuperação · ' + n + ' registros')
  return n + ' registro(s) recuperado(s). Os itens existentes foram mantidos.'
}
