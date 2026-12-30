// Reconstitui os arquivos originais do MF Obras em um projeto vazio.
// Mantém arquivos já editados. Usa somente módulos incluídos no Node.js.
import {readFileSync,writeFileSync,existsSync,mkdirSync,lstatSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {dirname} from 'node:path'
const index=JSON.parse(readFileSync('partes.json','utf8'))
const parts=index.parts.map(file=>{
 if(!/^mf-\d+\.json$/.test(file)||!existsSync(file))throw Error('Importação incompleta. Falta '+file)
 return JSON.parse(readFileSync(file,'utf8'))
})
const files=JSON.parse(gunzipSync(Buffer.from(parts.join(''),'base64')).toString('utf8'))
if(Object.keys(files).length!==index.count)throw Error('Pacote incompleto')
let count=0
for(const [name,b64] of Object.entries(files)){
 if(!/^(cronograma|financeiro|propostas|public|migracao|tests)\//.test(name)||name.includes('..')||name.includes('\\'))throw Error('Caminho inesperado')
 let folder=''
 for(const part of dirname(name).split('/')){
   folder+=part+'/'
   if(existsSync(folder)&&lstatSync(folder.slice(0,-1)).isSymbolicLink())throw Error('Pasta inválida')
   mkdirSync(folder,{recursive:true})
 }
 if(!existsSync(name)){writeFileSync(name,Buffer.from(b64,'base64'),{flag:'wx'});count++}
}
console.log('MF Obras 2.5 • '+index.count+' arquivos nos módulos, '+count+' restaurados.')
