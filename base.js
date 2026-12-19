'use strict'
const $=id=>document.getElementById(id), main=$('main'), nav=$('nav')
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;")
const info=(text='')=>{$('msg').textContent=text}
const api=async(op,body={})=>{
 let res
 try{res=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,actor,op}),signal:AbortSignal.timeout(12000)})}
 catch(e){if(e.name==='TimeoutError')throw Error(op==='voice'?'识别超时，请缩短指令后重试。':'请求超时，请先刷新核对结果再重试。');throw Error('连接中断，请检查本地服务。恢复后可重试。')}
 let json
 try{json=await res.json()}catch{throw Error('服务返回异常，请检查本机服务后重试。')}
 if(!res.ok)throw Object.assign(Error(json.error||'请求失败，请刷新后重试。'),{fields:json.fields,expired:res.status===401})
 return json
}
const bind=(id,fn)=>{$(id).onclick=async e=>{
 const el=e.currentTarget
 busy++;el.disabled=true
 try{info();await fn(e)}catch(e){problem(e)}finally{busy--;el.disabled=false}
}}
const download=(data,type,name)=>{
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([data],{type}));a.download=name;a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
window.addEventListener('unhandledrejection',e=>info(e.reason.message||'操作失败，请重试'))


async function localVoice(status,seconds,auth={}){
 if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)throw Error('本页无法访问麦克风，请用本机浏览器打开。')
 let stream,ctx,levelTimer,limit,ended=false,permitTimer,manual
 const controls=document.createElement('div')
 controls.className='listening';controls.innerHTML='<div class="voiceTrack" aria-hidden="true"><i></i></div><span>准备录音</span><button type="button" class="soft">说完了，立即识别</button>'
 const [bar,count,finish]=[controls.querySelector('i'),controls.querySelector('span'),controls.querySelector('button')]
 status.after(controls);finish.disabled=true
 status.textContent='正在请求麦克风权限。请在浏览器中点允许，若没有弹窗请打开地址栏的网站权限。'
 try{
  const access=navigator.mediaDevices.getUserMedia({audio:{channelCount:1}})
  access.then(s=>{if(ended)s.getTracks().forEach(t=>t.stop())},()=>{})
  stream=await Promise.race([access,new Promise((_,reject)=>{permitTimer=setTimeout(()=>reject(Error('请求授权超时，请检查地址栏麦克风权限，再点开始语音。')),12000)})])
  clearTimeout(permitTimer)
  if(!status.isConnected)throw Error('已切换页面，录音已取消。')
  ctx=new AudioContext();await ctx.resume()
  const analyser=ctx.createAnalyser();analyser.fftSize=1024
  const signal=ctx.createMediaStreamSource(stream);signal.connect(analyser)
  const frame=new Float32Array(analyser.fftSize)
  const rec=new MediaRecorder(stream),parts=[]
  const ready=new Promise((resolve,reject)=>{rec.ondataavailable=e=>parts.push(e.data);rec.onstop=resolve;rec.onerror=()=>reject(Error('录音中断，请重试。'))})
  rec.start();const started=performance.now()
  status.textContent='正在录音。请说话，说完可以提前结束。'
  const stop=()=>{if(rec.state!=='inactive')rec.stop()}
  let peak=0
  const update=()=>{
   if(!status.isConnected){stop();return}
   analyser.getFloatTimeDomainData(frame)
   const level=Math.sqrt(frame.reduce((s,n)=>s+n*n,0)/frame.length)
   peak=Math.max(level,peak)
   bar.style.width=Math.min(100,level*900)+'%'
   const elapsed=performance.now()-started
   count.textContent='还剩 '+Math.max(0,Math.ceil(seconds-elapsed/1000))+' 秒　'+(peak<.003?'等你开口':'已收到声音')
   finish.disabled=elapsed<520
  }
  finish.onclick=stop;update();levelTimer=setInterval(update,100);limit=setTimeout(stop,seconds*1000)
  await ready;clearInterval(levelTimer);clearTimeout(limit);stream.getTracks().forEach(t=>t.stop())
  controls.remove()
  if(!status.isConnected)throw Error('已取消。')
  status.textContent='录音结束，正在本机识别…'
  const decoded=await ctx.decodeAudioData(await new Blob(parts).arrayBuffer())
  const samples=decoded.getChannelData(0)
  if(!samples.some(n=>Math.abs(n)>.006))throw Error('没有录到声音，请检查麦克风是否静音。')
  return await recognize(decoded,auth)
 }catch(e){
  throw Error(({NotAllowedError:'已拒绝麦克风授权。',NotFoundError:'未找到麦克风，请连接设备并检查系统输入选择。',NotReadableError:'麦克风被占用，请关闭其他录音程序。'})[e.name]||(e instanceof DOMException?'录音设备不可用，请检查浏览器和系统的输入设备。':e.message))
 }finally{
  ended=true;clearTimeout(permitTimer);clearTimeout(limit);clearInterval(levelTimer)
  stream?.getTracks().forEach(t=>t.stop());controls.remove();if(ctx)await ctx.close()
 }
}
async function recognize(decoded,auth){
 const engine=new OfflineAudioContext(1,Math.ceil(decoded.duration*16000),16000)
 const source=engine.createBufferSource();source.buffer=decoded;source.connect(engine.destination);source.start()
 const pcm=(await engine.startRendering()).getChannelData(0)
 const bytes=new Uint8Array(44+2*pcm.length),v=new DataView(bytes.buffer)
 const put=(offset,label)=>bytes.set(new TextEncoder().encode(label),offset)
 const num=(offset,x)=>v.setUint32(offset,x,true)
 put(0,'RIFF');num(4,bytes.length-8);put(8,'WAVEfmt ');num(16,16);num(20,65537);num(24,16000);num(28,32000);num(32,1048578);put(36,'data');num(40,2*pcm.length)
 pcm.forEach((sample,i)=>v.setInt16(44+2*i,Math.round(Math.min(1,Math.max(-1,sample))*32767),true))
 let data=''
 for(let i=0;i<bytes.length;i+=4096)data+=String.fromCharCode(...bytes.subarray(i,i+4096))
 return api('voice',{...auth,wave:btoa(data)})
}
