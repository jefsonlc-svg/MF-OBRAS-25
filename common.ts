import { generateId, formatBRL } from './propostas/src/utils/formatters'
export const id = generateId,
  money = formatBRL
export const date = (d = new Date()) =>
  new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10)
export const plus = (d: string, n: number) => {
  const v = new Date(d + 'T12:00:00')
  v.setDate(v.getDate() + Number(n))
  return isFinite(+v) ? date(v) : ''
}
export const br = (d: string) =>
  d?.slice(0, 10).split('-').reverse().join('/') || '—'
export const sum = (l: any[], k: string) =>
  Math.round(l.reduce((a, b) => a + Number(b[k] || 0), 0) * 100) / 100
export const status = (j: any) =>
  j.done ? 'Concluída' : j.deadline < date() ? 'Atrasada' : 'Em andamento'
export function finances(job: any, d: any) {
  const a = d.movimentos.filter((x: any) => x.job === job.id)
  const m = d.materiais.filter((x: any) => x.job === job.id)
  const linked = d.works.filter((x: any) => job.links?.includes(x.id))
  const paid = d.allocations.filter((x: any) => job.links?.includes(x.workId))
  const income = sum(
    a.filter((x: any) => x.kind === 'Recebimento' && x.paid),
    'value',
  )
  const labor =
    sum(linked, 'contractValue') +
    sum(
      a.filter((x: any) => x.kind === 'Mão de obra'),
      'value',
    )
  const materials = sum(m, 'value'),
    extras = sum(
      a.filter((x: any) => x.kind === 'Extra'),
      'value',
    )
  const cost = materials + labor + extras
  return {
    income,
    labor,
    materials,
    extras,
    cost,
    profit: job.value - cost,
    due: Math.max(0, job.value - income),
    paid: sum(paid, 'amount'),
  }
}
export async function photo(file: File) {
  const img = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 1080 / Math.max(img.width, img.height))
  canvas.width = img.width * scale
  canvas.height = img.height * scale
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
  img.close()
  return canvas.toDataURL('image/jpeg', 0.72)
}
export async function report(job: any, entries: any[]) {
  const { jsPDF } = await import('jspdf')
  const pdf = new jsPDF()
  let y = 0
  function head() {
    pdf.setFillColor(32, 32, 32)
    pdf.rect(0, 0, 210, 28, 'F')
    pdf.setTextColor(255, 130, 65)
    pdf.setFontSize(14)
    pdf.text('MF OBRAS    /    DIÁRIO FOTOGRÁFICO', 14, 13)
    pdf.setTextColor(255)
    pdf.setFontSize(10)
    pdf.text((job.name + '  |  ' + job.client).slice(0, 85), 14, 22)
    pdf.text(String(pdf.getNumberOfPages()), 190, 13)
    pdf.setTextColor(34)
    y = 40
  }
  function space(n: number) {
    if (y + n > 280) {
      pdf.addPage()
      head()
    }
  }
  function lines(t: string) {
    pdf.setFontSize(11)
    for (const line of pdf.splitTextToSize(t, 180)) {
      space(7)
      pdf.text(line, 14, y)
      y += 6
    }
  }
  head()
  for (const e of entries) {
    space(36)
    pdf.setFont('helvetica', 'bold')
    lines(br(e.date) + '   /   ' + e.stage)
    pdf.setFont('helvetica', 'normal')
    lines('Equipe: ' + (e.people || 'Não informada'))
    lines('Serviços: ' + e.note)
    if (e.issue) lines('Ocorrências: ' + e.issue)
    for (const src of e.photos || []) {
      const im = pdf.getImageProperties(src),
        scale = Math.min(180 / im.width, 105 / im.height)
      space(im.height * scale + 6)
      pdf.addImage(src, 'JPEG', 14, y, im.width * scale, im.height * scale)
      y += im.height * scale + 6
    }
    y += 6
  }
  pdf.save('Diario_MF_' + date() + '.pdf')
}
