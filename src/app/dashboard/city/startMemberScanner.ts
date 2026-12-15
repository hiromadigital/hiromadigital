import type {Html5Qrcode} from 'html5-qrcode'

// Also read the full frame when the primary scanner misses a large Digital ID.
export async function startMemberScanner(scanner:Html5Qrcode,id:string,accept:(code:string)=>Promise<void>){
  const frame=document.createElement('canvas')
  const ctx=frame.getContext('2d',{willReadFrequently:true})
  let last=0
  let decode:typeof import('jsqr').default|undefined
  void import('jsqr').then(module=>{decode=module.default}).catch(()=>{})
  await scanner.start({facingMode:'environment'},{fps:10,qrbox:{width:230,height:230},aspectRatio:1},accept,()=>{
    const video=document.getElementById(id)?.querySelector('video')
    if(!ctx||!decode||!video?.videoWidth||video.readyState<2||performance.now()-last<450)return
    last=performance.now()
    const scale=Math.min(1,960/Math.max(video.videoWidth,video.videoHeight))
    frame.width=Math.round(video.videoWidth*scale)
    frame.height=Math.round(video.videoHeight*scale)
    ctx.drawImage(video,0,0,frame.width,frame.height)
    const result=decode(ctx.getImageData(0,0,frame.width,frame.height).data,frame.width,frame.height)
    if(result?.data)void accept(result.data)
  })
}
