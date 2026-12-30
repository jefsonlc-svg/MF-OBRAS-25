import {audit} from './team'
import {createContext,useContext,useEffect,useMemo,useSyncExternalStore} from 'react'
import {collection,doc,onSnapshot,runTransaction,serverTimestamp} from 'firebase/firestore'
import {db} from './cronograma/src/firebase/config'
import {createBlankProposal,DEFAULT_COMPANY_PROFILE} from './propostas/src/data/defaults'
import type {Proposal,CompanyProfile} from './propostas/src/types/proposal'
import {generateId} from './propostas/src/utils/formatters'

type Pending={base?:string,value?:string}
type State={list:Proposal[],company:CompanyProfile,ready:boolean,error:string,dirty:boolean}
const conflict='Este registro mudou em outro dispositivo. Baixe uma cópia e recarregue para comparar.'
export function validProposal(p:any):p is Proposal{
  return p && typeof p.title==='string' && typeof p.clientName==='string' &&
    typeof p.id==='string' && typeof p.updatedAt==='string' && typeof p.document==='string' && typeof p.location==='string' && Array.isArray(p.items) && p.items.every((x:any)=>typeof x?.description==='string'&&typeof x.service==='string'&&Number.isFinite(x.quantity)&&Number.isFinite(x.unitPrice)) &&
    ['observations','billingTerms','generalConditions','deadlines'].every(k=>Array.isArray(p[k])&&p[k].every((v:any)=>typeof v==='string'))
}
export class BudgetStore{
  private ref:import("firebase/firestore").CollectionReference
  private listeners=new Set<()=>void>()
  private remote=new Map<string,string>()
  private edits=new Map<string,Pending>()
  private timer?:number
  private busy=false
  private stopped=false
  private blank=createBlankProposal()
  state:State={list:[],company:DEFAULT_COMPANY_PROFILE,ready:false,error:'',dirty:false}
  constructor(uid:string){this.ref=collection(db,'users',uid,'budgets')}
  subscribe=(f:()=>void)=>{this.listeners.add(f);return ()=>{this.listeners.delete(f)}}
  snapshot=()=>this.state
  private emit(patch:Partial<State>){
    this.state={...this.state,...patch,dirty:this.edits.size>0}
    this.listeners.forEach(f=>f())
  }
  private render(){
    const all=new Map(this.remote)
    this.edits.forEach(({value},k)=>value===undefined?all.delete(k):all.set(k,value))
    const list:Proposal[]=[]
    let company=DEFAULT_COMPANY_PROFILE
    for(const [id,raw] of all){
      const data=JSON.parse(raw)
      if(id==='company'){company=this.state.ready&&JSON.stringify(this.state.company)===raw?this.state.company:{...company,...data};continue}
      if(!validProposal(data)||data.id!==id)throw Error('invalid')
      list.push(data)
    }
    list.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))
    this.emit({list,company,ready:true})
  }
  start=()=>{
    this.stopped=false
    const stop=onSnapshot(this.ref,{includeMetadataChanges:true},s=>{
      if(s.metadata.hasPendingWrites||s.metadata.fromCache)return
      this.remote=new Map(s.docs.map(d=>[d.id,d.data().payload]))
      try{this.render()}catch{this.emit({ready:false,error:'Há uma proposta inválida. Confira o banco antes de editar.'})}
    },()=>this.emit({ready:false,error:'Não foi possível ler propostas. Confira as regras do banco de cronogramas.'}))
    const warn=(e:BeforeUnloadEvent)=>{if(this.edits.size){e.preventDefault();e.returnValue=true}}
    const retry=()=>void this.flush()
    window.addEventListener('beforeunload',warn)
    window.addEventListener('online',retry)
    return ()=>{this.stopped=true;stop();clearTimeout(this.timer);window.removeEventListener('beforeunload',warn);window.removeEventListener('online',retry)}
  }
  editorList=()=>this.state.list.length?this.state.list:[this.blank]
  private stage(key:string,value?:string){
    const base=this.edits.has(key)?this.edits.get(key)!.base:this.remote.get(key)
    this.edits.set(key,{base,value})
    clearTimeout(this.timer)
    this.timer=window.setTimeout(this.flush,850)
  }
  change=(fn:Proposal[]|((v:Proposal[])=>Proposal[]))=>{
    const prev=this.editorList()
    const next=typeof fn==='function'?fn(prev):fn
    for(const p of next)if(!prev.includes(p))this.stage(p.id,JSON.stringify(p))
    for(const p of prev)if(!next.some(a=>a.id===p.id))this.stage(p.id)
    this.emit({list:next,error:''})
  }
  company=(data:CompanyProfile)=>{
    this.stage('company',JSON.stringify(data))
    this.emit({company:data,error:''})
  }
  import=(items:Proposal[])=>{
    if(!items.every(validProposal))throw Error('Arquivo inválido')
    const existing=new Set(this.state.list.map(p=>p.id))
    const copies=items.filter(p=>!existing.has(p.id)).map(p=>({...p,id:/^[a-zA-Z0-9_-]{1,128}$/.test(p.id)&&p.id!=='company'?p.id:generateId()}))
    if(copies.length)this.change([...copies,...this.state.list])
    return copies.length
  }
  flush=async()=>{
    if(this.busy||this.stopped)return
    this.busy=true
    try{
      while(this.edits.size&&!this.stopped){
        const [k,edit]=this.edits.entries().next().value!
        const ref=doc(this.ref,k)
        if(edit.value&&new TextEncoder().encode(edit.value).length>950000)throw Error('size')
        await runTransaction(db,async tx=>{
          const remote=(await tx.get(ref)).data()?.payload
          if(remote===edit.value)return
          if(remote!==edit.base)throw Error('conflict')
          if(edit.value===undefined)tx.delete(ref)
          else tx.set(ref,{payload:edit.value,updatedAt:serverTimestamp()})
        })
        void audit((edit.value?'Salvar ':'Excluir ')+(k==='company'?'empresa':'proposta '+k))
        const latest=this.edits.get(k)!
        if(latest===edit)this.edits.delete(k)
        else latest.base=edit.value
        if(edit.value===undefined)this.remote.delete(k)
        else this.remote.set(k,edit.value)
        this.emit({error:''})
      }
    }catch(e:any){
      this.emit({error:e.message==='conflict'?conflict:e.message==='size'?'Arquivo grande. Reduza a imagem ou a logomarca para salvar.':'Propostas não sincronizadas. Confira a conexão e as regras. Não feche esta página.'})
    }finally{this.busy=false}
  }
}
const Context=createContext<BudgetStore|null>(null)
export function Budgets({uid,children,enabled=true}:{uid:string,children:React.ReactNode,enabled?:boolean}){
  const store=useMemo(()=>new BudgetStore(uid),[uid])
  useEffect(()=>enabled?store.start():undefined,[store,enabled])
  return <Context.Provider value={store}>{children}</Context.Provider>
}
export function useBudgets(){
  const store=useContext(Context)!
  return {store,...useSyncExternalStore(store.subscribe,store.snapshot)}
}
