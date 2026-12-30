import {useState} from 'react'
import {useBudgets,validProposal} from './budgets'
import {createCloudSchedule,generateScheduleId} from './cronograma/src/firebase/scheduleService'
import {Download,Upload} from 'lucide-react'

export function download(data:object){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}))
  a.download='MF-propostas-'+new Date().toISOString().slice(0,10)+'.json'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
export function Transfer({uid}:{uid:string}){
  const {store,list,company,ready}=useBudgets()
  const [msg,show]=useState('')
  const [busy,set]=useState(false)
  async function upload(file:File){
    set(true)
    let done=0
    try{
      const data=JSON.parse(await file.text())
      if(data.format!=='mf-v2'||!Array.isArray(data.list)||!data.list.every(validProposal)||!Array.isArray(data.schedules)||!data.schedules.every((s:any)=>s.title&&Array.isArray(s.services)))throw Error()
      if(!confirm('Importar '+data.list.length+' proposta(s) e criar cópias de '+data.schedules.length+' cronograma(s) nesta conta? Propostas com o mesmo identificador serão ignoradas.'))return
      const count=store.import(data.list)
      if(data.company?.name&&confirm('Usar os dados da empresa do arquivo no lugar dos atuais?'))store.company(data.company)
      for(const item of data.schedules){
        show('Enviando cronograma '+(done+1)+'…')
        await createCloudSchedule(uid,{...item,id:generateScheduleId(),ownerId:uid})
        done++
      }
      show(count+' proposta(s) adicionada(s) à lista e '+done+' cronograma(s) criado(s). Confira o status de sincronização.')
    }catch{show('Importação incompleta. Confira o arquivo e a conexão. Cronogramas criados nesta tentativa: '+done)}
    finally{set(false)}
  }
  return <div className="transfer">
    <button disabled={!ready} onClick={()=>download({format:'mf-v2',list,company,schedules:[]})}><Download size={16}/>Baixar propostas</button>
    <label><Upload size={16}/>Importar arquivo MF<input type="file" accept=".json" disabled={!ready||busy} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void upload(file)}}/></label>
    <span role="status">{msg}</span>
  </div>
}
