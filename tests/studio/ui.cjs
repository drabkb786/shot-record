'use strict'
const {app,dialog}=require('electron')
const path=require('node:path')
const fs=require('node:fs')
const root=process.env.STUDIO_QA
const src=path.join(root,'samples')
const out=path.join(root,'Studio test.mp4')
const wait=ms=>new Promise(r=>setTimeout(r,ms))
const log=value=>fs.appendFileSync(path.join(root,'qa.log'),String(value)+'\n')
app.setPath('userData',root)
dialog.showOpenDialog=async()=>({canceled:false,filePaths:['First scene.mp4','Music.wav','cover.png'].map(n=>path.join(src,n))})
dialog.showSaveDialog=async(win,opts)=>({canceled:false,filePath:opts.defaultPath.endsWith('nshot')?path.join(root,'project.nshot'):out})
app.once('browser-window-created',(_,win)=>{
  const wc=win.webContents
  wc.on('console-message',(e,info,msg,line,source)=>log((info?.message||e.message||msg)+' at '+(source||info?.sourceId||e.sourceId)+':'+(line||info?.lineNumber||e.lineNumber)))
  wc.on('preload-error',(_,src,e)=>log(e))
  wc.once('did-finish-load',async()=>{
    const js=async code=>{
      try{return await wc.executeJavaScript(code,true)}
      catch(e){log('Failed script '+code);throw e}
    }
    const until=async(code,seconds=20)=>{
      for(let i=0;i<seconds*5;i++){if(await js(code))return;await wait(200)}
      throw Error('Timed out waiting for '+code+' '+await js('document.body.innerText.slice(-500)'))
    }
    const shot=async(name)=>fs.writeFileSync(path.join(root,name+'.png'),(await wc.capturePage()).toPNG())
    try{
      await wait(1000)
      win.unmaximize()
      win.setContentSize(1330,780)
      await wait(600)
      log(await js('JSON.stringify({api:!!window.studioAPI,init:typeof paint,viewer:typeof draw})'))
      await until('typeof working!=="undefined"&&!working')
      await shot('Welcome')
      await js('document.querySelector("[data-do=import]").click()')
      await until('!working&&assets.length===3&&project.clips.length===2')
      await until('[...players.values()].some(el=>el.readyState>=2)')
      await js(`seek(1.6);document.querySelector('[data-do=cut]').click();document.querySelector('[data-tab=Text]').click();document.querySelector('[data-do=title]').click();const txt=document.querySelector('textarea');txt.value='Noway Shot Studio';txt.dispatchEvent(new Event('input',{bubbles:true}));txt.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('[data-tab=Media]').click();document.querySelector('.asset:nth-child(2) [data-do=addMusic]').click();seek(2.25);select(project.clips[1]);true`)
      await wait(1000)
      await until('project.clips.length===3&&project.layers.length===2')
      await shot('Editor')
      await js('action("undo");action("redo");action("save");true')
      await until('!working&&!dirty')
      await js('action("export");document.querySelector("[data-do=mp4]").click();true')
      await until('document.body.innerText.includes("Export complete")',120)
      await shot('Export')
      if(!fs.statSync(out).size||!fs.statSync(path.join(root,'project.nshot')).size)throw Error('Missing files')
      await js('dismiss();true')
      win.setContentSize(1024,640)
      await wait(500)
      await shot('Laptop')
      await js('action("record");true')
      await until('!working&&project.clips.length===4')
      await shot('Take')
      log('PASS real Studio window, local media playback, split, title, audio, undo and redo, save, MP4 export, recorder handoff')
      app.exit(0)
    }catch(e){log(e.stack);await shot('Failure');app.exit(1)}
  })
})
require('./main.js')
