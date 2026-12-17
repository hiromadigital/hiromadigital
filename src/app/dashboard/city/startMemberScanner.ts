import type {Html5Qrcode} from 'html5-qrcode'

type Decoder=typeof import('jsqr').default
function readFrame(ctx:CanvasRenderingContext2D,source:HTMLVideoElement|HTMLImageElement,decode:Decoder){
  const video=source instanceof HTMLVideoElement
  const width=video?source.videoWidth:source.naturalWidth
  const height=video?source.videoHeight:source.naturalHeight
  if(!width||!height)return
  const scale=Math.min(1,(video?1024:1800)/Math.max(width,height))
  const w=Math.round(width*scale),h=Math.round(height*scale)
  if(ctx.canvas.width!==w||ctx.canvas.height!==h){
    ctx.canvas.width=w
    ctx.canvas.height=h
  }
  ctx.drawImage(source,0,0,w,h)
  return decode(ctx.getImageData(0,0,w,h).data,w,h)?.data
}

export async function readIdPhoto(file:File){
  const url=URL.createObjectURL(file)
  try{
    const img=new Image()
    img.src=url
    const [module]=await Promise.all([import('jsqr'),img.decode()])
    const ctx=document.createElement('canvas').getContext('2d')
    return ctx&&readFrame(ctx,img,module.default)
  }finally{URL.revokeObjectURL(url)}
}

export async function startMemberScanner(scanner:Html5Qrcode,id:string,accept:(code:string)=>Promise<void>,signal:AbortSignal){
  const fallback=import('jsqr').catch(()=>null)
  await scanner.start({facingMode:'environment'},{fps:8,aspectRatio:1},accept,()=>{})
  if(signal.aborted){
    if(scanner.isScanning)await scanner.stop().catch(()=>{})
    return
  }
  const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
  const module=await fallback
  if(!module||!ctx||signal.aborted)return
  // Sample the native camera frame even if the primary decoder never reports a miss.
  const timer=window.setInterval(()=>{
    const video=document.getElementById(id)?.querySelector('video')
    if(!video||video.readyState<2||document.hidden||signal.aborted)return
    try{
      const text=readFrame(ctx,video,module.default)
      if(text)void accept(text)
    }catch{/* A camera switching resolution can briefly have no readable frame. */}
  },450)
  signal.addEventListener('abort',()=>window.clearInterval(timer),{once:true})
}
