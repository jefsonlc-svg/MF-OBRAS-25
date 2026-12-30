import './restaurar.mjs'
import {networkInterfaces} from 'node:os'
import {createServer} from 'vite'
import {createServer as http} from 'node:http'
let restricted=false
try{networkInterfaces()}catch(err){
  if(err.info?.syscall!=='uv_interface_addresses')throw err
  restricted=true
}
if(restricted){
  // A prévia continua disponível sem enumerar interfaces ou usar HMR.
  const vite=await createServer({server:{middlewareMode:true,hmr:false}})
  http(vite.middlewares).listen(3000,'0.0.0.0',()=>console.log('MF Obras • prévia na porta 3000'))
}else{
  const vite=await createServer({server:{port:3000,host:'0.0.0.0',strictPort:true}})
  await vite.listen()
  vite.printUrls()
}
