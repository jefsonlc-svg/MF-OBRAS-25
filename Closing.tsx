import React, { useState, useEffect } from 'react'
import { blank, item, calculate, importBook, Sheet } from './closingModel'
import { money, id } from './common'
import { db } from './cronograma/src/firebase/config'
import { runTransaction, doc } from 'firebase/firestore'
import { docs, eventData } from './team'
const br = (c: number) => (Number.isFinite(c) ? money(c / 100) : '—')
async function pdf(s: Sheet, job: any) {
  const { jsPDF } = await import('jspdf'),
    { autoTable } = await import('jspdf-autotable')
  const p = new jsPDF({ orientation: 'landscape' }),
    t = calculate(s)
  p.setFontSize(16)
  p.text('MF Obras   /   Fechamento interno', 14, 17)
  p.setFontSize(11)
  p.text((job.name + '   •   ' + s.name).slice(0, 110), 14, 25)
  autoTable(p, {
    startY: 32,
    head: [
      [
        'Produto',
        'Tipo',
        'Qtd.',
        'Cliente',
        'Fornecedor',
        'Custo',
        'Serviço extra',
        'Valor MF',
      ],
    ],
    body: s.items.map((x, i) => [
      x.product,
      x.kind,
      x.quantity,
      br(t.lines[i].sold),
      x.vendor,
      br(t.lines[i].cost),
      br(t.lines[i].extra),
      br(t.lines[i].net),
    ]),
    headStyles: { fillColor: [42, 48, 51] },
  })
  autoTable(p, {
    startY: (p as any).lastAutoTable.finalY + 6,
    body: [
      ['Fechado com cliente', br(t.gross)],
      ['Desconto (' + s.discount + '%)', br(t.discount)],
      ['Cliente após desconto', br(t.gross - t.discount)],
      ['Fornecedores', br(t.costs)],
      ['Serviços extras', br(t.extras)],
      ['Repasse ' + s.recipient + ' (' + s.fee + '%)', br(t.fee)],
      ['Saldo MF', br(t.net)],
      ['Observações', s.notes],
    ],
    columnStyles: { 0: { cellWidth: 68 } },
    theme: 'grid',
  })
  p.save('Fechamento_MF.pdf')
}
export function Closing({ job, jobs, select, rows, ready }: any) {
  const [s, set] = useState<Sheet | null>(null),
    [book, load] = useState<Sheet[]>([]),
    [busy, wait] = useState(false),
    [msg, tell] = useState('')
  useEffect(() => {
    if (!s) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [s])
  const list = rows.filter((r: any) => r.job === job.id)
  function open(x: Sheet) {
    set({ ...x, job: job.id })
    tell('')
  }
  async function commit(x: Sheet, remove = false) {
    if (remove && !confirm('Excluir este fechamento?')) return
    if (
      !remove &&
      !x.updated &&
      list.some((v: Sheet) => v.name === x.name) &&
      !confirm('Já existe um fechamento com este nome. Salvar outra versão?')
    )
      return
    wait(true)
    tell('')
    try {
      await runTransaction(db, async (tx) => {
        const ref = doc(docs('fechamentos'), x.id),
          prev = await tx.get(ref)
        if ((prev.data()?.updated || '') !== x.updated)
          throw Error(
            'Registro alterado em outra sessão. Cancele e abra novamente.',
          )
        const { id: key, ...data } = x
        if (remove) tx.delete(ref)
        else tx.set(ref, { ...data, updated: new Date().toISOString() })
        tx.set(
          doc(docs('history'), id()),
          eventData(
            (remove ? 'Exclusão' : 'Gravação') +
              ' · Fechamento MF · ' +
              job.name +
              ' · ' +
              x.name,
          ),
        )
      })
      set(null)
      tell(
        remove
          ? 'Fechamento excluído.'
          : 'Fechamento salvo. O caixa não foi alterado.',
      )
    } catch (e: any) {
      tell(e.message)
    } finally {
      wait(false)
    }
  }
  const feedback = msg && <p role="status">{msg}</p>
  if (!s)
    return (
      <div className="closing">
        <section>
          <h3>Fechamento por obra</h3>
          <p>
            Compare o valor acordado com o cliente e os custos previstos. Este
            controle não movimenta o caixa.
          </p>
          <div className="toolbar">
            <label>
              Obra selecionada
              <select
                value={job.id}
                onChange={(e) => {
                  select(e.target.value)
                  tell('')
                }}
              >
                {jobs.map((j: any) => (
                  <option key={j.id} value={j.id}>
                    {j.name} · {j.client}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="primary"
              disabled={!ready || busy}
              onClick={() => open({ ...blank(), name: job.name })}
            >
              Novo fechamento
            </button>
          </div>
          <label>
            Importar Excel do modelo de controle
            <input
              type="file"
              accept=".xlsx"
              disabled={busy || !ready}
              onChange={async (e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (!f) return
                wait(true)
                load([])
                tell('')
                try {
                  load(await importBook(f))
                } catch (err: any) {
                  tell('Não foi possível importar. ' + err.message)
                } finally {
                  wait(false)
                }
              }}
            />
          </label>
          {!ready && (
            <p>
              Verifique a sincronização e as regras do banco para acessar os
              fechamentos.
            </p>
          )}
          {feedback}
          {book.length > 0 && (
            <>
              <h4>Escolha uma aba para revisar antes de salvar</h4>
              {book.map((x) => (
                <div key={x.id} className="line">
                  <div>
                    <b>{x.name}</b>
                    <p>
                      {x.items.length} itens · Saldo MF {br(calculate(x).net)}
                    </p>
                  </div>
                  <button onClick={() => open({ ...x, id: id() })}>
                    Revisar aba
                  </button>
                </div>
              ))}
            </>
          )}
        </section>
        <section>
          <h3>Fechamentos salvos</h3>
          {!list.length && <p>Nenhum fechamento para esta obra.</p>}
          {list.map((x: Sheet) => (
            <div className="line" key={x.id}>
              <div>
                <b>{x.name}</b>
                <p>
                  Saldo MF {br(calculate(x).net)} ·{' '}
                  {new Date(x.updated).toLocaleDateString('pt-BR')}
                </p>
              </div>
              <div className="actions">
                <button onClick={() => open(x)}>Editar</button>
                <button onClick={() => void pdf(x, job)}>PDF interno</button>
                <button disabled={busy} onClick={() => commit(x, true)}>
                  Excluir
                </button>
              </div>
            </div>
          ))}
        </section>
      </div>
    )
  const t = calculate(s)
  const patch = (v: Partial<Sheet>) => set({ ...s, ...v })
  const num = (
    title: string,
    value: number,
    fn: (n: number) => void,
    max = 999999999,
  ) => (
    <label>
      {title}
      <input
        type="number"
        step="0.01"
        min="0"
        max={max}
        required
        value={Number.isNaN(value) ? '' : value}
        onChange={(e) => fn(e.target.valueAsNumber)}
      />
    </label>
  )
  return (
    <form
      className="closing"
      data-pending="true"
      onSubmit={(e) => {
        e.preventDefault()
        if (
          !Number.isFinite(t.net) ||
          !s.name.trim() ||
          s.items.some(
            (x) =>
              !x.product.trim() ||
              (x.unit && !(Number(x.quantity.replace(',', '.')) > 0)),
          )
        )
          return tell(
            'Revise o nome, os produtos e as quantidades dos custos unitários.',
          )
        void commit(s)
      }}
    >
      <section>
        <small>
          {job.name} · {job.client}
        </small>
        <h3>Fechamento interno</h3>
        <label>
          Nome do fechamento
          <input
            required
            value={s.name}
            onChange={(e) => patch({ name: e.target.value })}
          />
        </label>
        <div className="cg">
          {num(
            'Desconto ao cliente (%)',
            s.discount,
            (discount) => patch({ discount }),
            100,
          )}
          <label>
            Repasse para
            <input
              value={s.recipient}
              onChange={(e) => patch({ recipient: e.target.value })}
            />
          </label>
          {num(
            'Repasse sobre o bruto (%)',
            s.fee,
            (fee) => patch({ fee }),
            100,
          )}
        </div>
        <p>
          Desconto {br(t.discount)} · Repasse {br(t.fee)} · Cliente após
          desconto {br(t.gross - t.discount)}
        </p>
        <div className="cg">
          {[
            ['Fechado com cliente', t.gross],
            ['Fornecedores e extras', t.costs + t.extras],
            ['Saldo MF', t.net],
          ].map(([label, v]) => (
            <div className="ck" key={label}>
              <small>{label}</small>
              <strong>{br(+v)}</strong>
            </div>
          ))}
        </div>
        <p>
          Contrato da obra {money(job.value)} · Diferença após desconto{' '}
          {br(t.gross - t.discount - Math.round(job.value * 100))}
        </p>
        <details>
          <summary>Totais por fornecedor</summary>
          {[...t.vendors].map(([k, v]) => (
            <p key={k}>
              {k} · {br(v)}
            </p>
          ))}
        </details>
      </section>
      {s.items.map((x, i) => {
        const update = (v: any) =>
          patch({ items: s.items.map((y) => (x === y ? { ...x, ...v } : y)) })
        const field = (k: string, title: string) => (
          <label>
            {title}
            <input
              required={k === 'product'}
              value={(x as any)[k]}
              onChange={(e) => update({ [k]: e.target.value })}
            />
          </label>
        )
        return (
          <section key={x.key}>
            <h3>
              {i + 1}. {x.product || 'Novo item'} <b>MF {br(t.lines[i].net)}</b>
            </h3>
            <div className="cg">
              {field('product', 'Produto ou serviço')}
              {field('kind', 'Tipo')}
              {field('quantity', 'Quantidade ou referência')}
              {num('Total do cliente (R$)', x.sale, (sale) => update({ sale }))}
              {field('vendor', 'Fornecedor ou prestador')}
              {num(
                x.unit ? 'Custo unitário (R$)' : 'Custo total (R$)',
                x.cost,
                (cost) => update({ cost }),
              )}
              {num('Serviço extra (R$)', x.extra, (extra) => update({ extra }))}
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={x.unit}
                  onChange={(e) => update({ unit: e.target.checked })}
                />{' '}
                Multiplicar custo pela quantidade
              </label>
            </div>
            <div className="actions">
              <span>Fornecedor {br(t.lines[i].cost)}</span>
              {s.items.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    if (confirm('Remover este item?'))
                      patch({ items: s.items.filter((y) => y !== x) })
                  }}
                >
                  Remover item
                </button>
              )}
            </div>
          </section>
        )
      })}
      <section>
        <button
          type="button"
          onClick={() => patch({ items: [...s.items, item()] })}
        >
          Adicionar item
        </button>
        <label>
          O que o saldo contempla
          <textarea
            rows={5}
            value={s.notes}
            onChange={(e) => patch({ notes: e.target.value })}
          />
        </label>
        <p>
          Confira os valores antes de sair. O saldo é uma previsão e não
          representa o lucro líquido.
        </p>
        {feedback}
        <div className="actions">
          <button className="primary" type="submit" disabled={busy || !ready}>
            Salvar fechamento
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (confirm('Descartar alterações?')) {
                set(null)
                tell('')
              }
            }}
          >
            Cancelar
          </button>
        </div>
      </section>
    </form>
  )
}
