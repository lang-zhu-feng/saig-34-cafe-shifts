'use strict'
const fs=require('node:fs'),http=require('node:http')
const port=Number(process.env.PORT),url='http://127.0.0.1:'+port+'/'
function fail(){console.error('Port '+port+' belongs to a different service or is not responding. Check the previous window.');process.exitCode=1}
const req=http.get(url,{timeout:3000},r=>{
 let data=[]
 r.on('data',b=>data.push(b))
 r.on('end',()=>{
  if(r.statusCode!==200||!Buffer.concat(data).equals(fs.readFileSync('index.html')))return fail()
  console.log('Already running. Opening '+url)
  if(!process.env.SAIG_HEADLESS)require('node:child_process').execFile('rundll32.exe',['url.dll,FileProtocolHandler',url],{windowsHide:true},e=>{if(e)fail()})
 })
})
req.on('timeout',()=>req.destroy(new Error('timeout')))
req.on('error',e=>{
 if(e.code!=='ECONNREFUSED')return fail()
 console.log('Starting '+url+' Keep this window open.')
 require('./server.cjs')
})
