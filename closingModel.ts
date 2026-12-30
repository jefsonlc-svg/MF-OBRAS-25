import { unzipSync, strFromU8 } from 'fflate'
import { id } from './common'
export const item = () => ({
  key: id(),
  product: '',
  kind: '',
  quantity: '1',
  vendor: '',
  sale: 0,
  cost: 0,
  extra: 0,
  unit: false,
})
export const blank = () => ({
  id: id(),
  job: '',
  name: '',
  items: [item()],
  discount: 0,
  fee: 0,
  recipient: '',
  notes: '',
  updated: '',
})
export type Sheet = ReturnType<typeof blank>
const cents = (n: number) => Math.round(n * 100 + 1e-7)
export function calculate(s: Sheet) {
  let gross = 0,
    costs = 0,
    extras = 0
  const vendors = new Map<string, number>()
  const lines = s.items.map((x) => {
    const sold = cents(x.sale),
      cost = cents(
        x.cost * (x.unit ? Number(x.quantity.replace(',', '.')) : 1),
      ),
      extra = cents(x.extra)
    gross += sold
    costs += cost
    extras += extra
    const key = x.vendor.trim() || 'Sem fornecedor'
    vendors.set(key, (vendors.get(key) || 0) + cost)
    return { sold, cost, extra, net: sold - cost - extra }
  })
  const fee = Math.round((gross * s.fee) / 100),
    discount = Math.round((gross * s.discount) / 100)
  const net = gross - costs - extras - fee - discount
  return { gross, costs, extras, fee, discount, net, lines, vendors }
}
export async function importBook(file: File) {
  if (file.size > 5000000) throw Error('Use uma planilha de até 5 MB.')
  let bytes = 0
  const files = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: (f) => {
      if (
        !/^xl\/(workbook\.xml|sharedStrings\.xml|_rels\/workbook.xml.rels|worksheets\/sheet\d+\.xml)$/.test(
          f.name,
        )
      )
        return false
      bytes += f.originalSize
      if (bytes > 10000000) throw Error('Arquivo expandido muito grande.')
      return true
    },
  })
  const xml = (key: string) =>
    new DOMParser().parseFromString(
      files[key] ? strFromU8(files[key]) : '<empty/>',
      'application/xml',
    )
  const text = (e: Element) =>
    Array.from(e.querySelectorAll('t'))
      .map((t) => t.textContent)
      .join('')
  const shared = Array.from(
    xml('xl/sharedStrings.xml').querySelectorAll('si'),
  ).map(text)
  const rels = Array.from(
    xml('xl/_rels/workbook.xml.rels').querySelectorAll('Relationship'),
  )
  const out: Sheet[] = []
  for (const sh of Array.from(
    xml('xl/workbook.xml').querySelectorAll('sheet'),
  )) {
    const target =
      rels
        .find((r) => r.getAttribute('Id') === sh.getAttribute('r:id'))
        ?.getAttribute('Target') || ''
    const sheet = xml(target.startsWith('/') ? target.slice(1) : 'xl/' + target)
    const cells: Record<string, string> = {},
      formulas: Record<string, string> = {}
    for (const c of Array.from(sheet.querySelectorAll('c'))) {
      const k = c.getAttribute('r') || '',
        v = c.querySelector('v')?.textContent || ''
      cells[k] =
        (c.getAttribute('t') === 's'
          ? shared[+v]
          : c.getAttribute('t') === 'inlineStr'
            ? text(c)
            : v
        )?.trim() || ''
      formulas[k] = (c.querySelector('f')?.textContent || '')
        .replace(/[$ ]/g, '')
        .toUpperCase()
    }
    if (cells.A3?.toUpperCase() !== 'PRODUTO') continue
    const s = blank()
    s.items = []
    s.name = file.name.replace(/\.xlsx$/i, '') + ' • ' + sh.getAttribute('name')
    const val = (k: string) => {
      const n = Number(cells[k] || 0)
      if (!Number.isFinite(n) || n < 0 || (formulas[k] && !cells[k]))
        throw Error(
          'Revise a célula ' +
            k +
            ' e salve o Excel com os cálculos atualizados.',
        )
      return n
    }
    const last = Number(
      Object.keys(cells)
        .find(
          (k) => /^A\d+$/.test(k) && cells[k].toUpperCase() === 'VALOR TOTAL',
        )
        ?.slice(1),
    )
    if (!last || last > 504) throw Error('Verifique a linha VALOR TOTAL.')
    for (let r = 4; r < last; r++) {
      const percent = formulas['F' + r]?.match(/^D\d+\*([\d.]+)%$/)
      if (percent && !cells['A' + r]) {
        s.recipient = cells['B' + r] || 'Repasse'
        s.fee = Number(percent[1])
        continue
      }
      if (!cells['A' + r]) {
        if (val('D' + r) || val('F' + r) || val('H' + r))
          throw Error('Linha sem produto • ' + r)
        continue
      }
      const unit = formulas['F' + r] === 'C' + r + '*I' + r
      s.items.push({
        ...item(),
        product: cells['A' + r],
        kind: cells['B' + r] || '',
        quantity: cells['C' + r] || '',
        sale: val('D' + r),
        vendor: cells['E' + r] || '',
        cost: val((unit ? 'I' : 'F') + r),
        unit,
        extra: val('H' + r),
      })
    }
    const match = formulas['D' + (last + 1)]?.match(/^D\d+\*([\d.]+)%$/)
    if (match) s.discount = Number(match[1])
    s.notes = Array.from({ length: 80 }, (_, i) => 'A' + (last + 1 + i))
      .filter((k) => cells[k] && !formulas[k])
      .map((k) => cells[k])
      .join('\n')
    const result = calculate(s)
    if (
      !s.items.length ||
      !isFinite(result.net) ||
      !cells['G' + last] ||
      Math.abs(result.net - cents(Number(cells['G' + last]))) > 1
    )
      throw Error(
        'O total da aba não confere. Recalcule e salve no Excel ou preencha manualmente.',
      )
    out.push(s)
  }
  if (!out.length) throw Error('Use o modelo com PRODUTO na célula A3.')
  return out
}
