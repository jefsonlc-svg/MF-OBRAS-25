import {useBudgets} from './budgets'
import {useState} from 'react'

import type {Proposal} from './propostas/src/types/proposal'
import {createBlankSchedule,type ScheduleTemplate} from './cronograma/src/data/templates'

export function Importar({onUse,planning=false}:{onUse:(p:Proposal)=>void,planning?:boolean}){
  const {list}=useBudgets()
  const [id,set]=useState('')
  const p=list.find(x=>x.id===id)
  if(!list.length)return null
  const count=p?.items.filter(x=>x.description.trim()||x.service.trim()).length||0
  return <div className="col-span-full rounded-xl border border-slate-200 p-4 text-sm space-y-2 bg-slate-50">
    <label className="block font-semibold">Importar proposta
      <select className="block w-full max-w-full mt-2 bg-white rounded-lg p-2 border border-slate-300" value={id} onChange={e=>set(e.target.value)}>
        <option value="">Selecione uma proposta</option>
        {list.map(x=><option key={x.id} value={x.id}>{x.clientName} · {x.title} · {x.issueDate}</option>)}
      </select>
    </label>
    {p&&<><p className="text-xs">{planning?(count>80?'O limite é de 80 frentes. Reduza a quantidade de itens.':
    'Serão criadas '+count+' frentes em sequência com 1 dia útil por item. Revise os prazos e as unidades. Se estiver conectado, o cronograma será salvo na conta Google.'):
    'Substitui o título e a descrição. Informe o valor combinado com o contratado separadamente.'}</p>
    <button type="button" disabled={planning&&count>80} onClick={()=>onUse(p)} className="bg-slate-900 text-white px-4 py-2 rounded-lg disabled:opacity-40 cursor-pointer">{planning?'Criar com esta proposta':'Usar dados da proposta'}</button></>}
  </div>
}
export function modelo(p:Proposal,companyName:string):ScheduleTemplate{
  return {id:'proposta',name:p.title,category:'Propostas',description:p.location,create(id,owner){
    const s=createBlankSchedule(id,owner)
    s.title=(p.title.trim()||p.location||'Nova obra').slice(0,140)
    s.clientName=p.clientName.slice(0,120)
    s.companyName=(companyName.trim()||'MF Reformas').slice(0,80)
    const base=s.services[0]
    s.services=p.items.filter(x=>x.description.trim()||x.service.trim()).map((x,i)=>({
      ...base,id:'item'+i,order:i,code:x.code||String(i+1),name:(x.description.trim()||x.service).slice(0,120),
      shortLabel:'Etapa '+(i+1),discipline:'outros',priorityLabel:'Etapa '+(i+1),
      quantity:x.quantity,unit:x.unit,scopeText:x.service,duration:1,scheduleMode:i?'after':'manual',
      predecessorId:i?'item'+(i-1):'',guideline:'Revise a duração prevista desta etapa.'
    }))
    return s
  }}
}
