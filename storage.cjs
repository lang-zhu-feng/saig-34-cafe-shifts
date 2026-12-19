'use strict'
const {DatabaseSync}=require('node:sqlite')
const fs=require('node:fs'),path=require('node:path')
module.exports=function openStore(){
 const data=path.resolve(process.env.DB||path.join(process.env.DATA_DIR||__dirname,'data.sqlite'))
 fs.mkdirSync(path.dirname(data),{recursive:true})
 const db=new DatabaseSync(data)
 db.exec('pragma foreign_keys=on;pragma busy_timeout=5000;')
 const one=(q,...a)=>db.prepare(q).get(...a)
 const all=(q,...a)=>db.prepare(q).all(...a)
 const run=(q,...a)=>db.prepare(q).run(...a)
 return {db,one,all,run,data}
}
