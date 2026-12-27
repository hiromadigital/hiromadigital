import {useLayoutEffect,useRef,useState} from 'react'

const control='grid size-10 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-xl font-semibold text-[#0d2046] shadow-sm hover:bg-blue-50 disabled:opacity-35'
const initial={angle:0,zoom:100}

export default function PhotoViewer({photo,src}:{photo:'id'|'selfie';src:string}){
 const [views,setViews]=useState({id:initial,selfie:initial})
 const {angle,zoom}=views[photo]
 const update=(changes:Partial<typeof initial>)=>setViews(old=>({...old,[photo]:{...old[photo],...changes}}))
 const turn=(degrees:number)=>update({angle:(angle+degrees+360)%360})
 const viewport=useRef<HTMLDivElement>(null)
 const [box,size]=useState({w:0,h:0})
 const [ratio,setRatio]=useState(1)
 const drag=useRef<{x:number;y:number}|null>(null)
 useLayoutEffect(()=>{
   const el=viewport.current!
   const measure=()=>size({w:el.clientWidth,h:el.clientHeight})
   const observer=new ResizeObserver(measure)
   measure()
   observer.observe(el)
   return ()=>observer.disconnect()
 },[])
 const sideways=angle%180!==0
 const aspect=sideways?1/ratio:ratio
 const width=Math.min(box.w,box.h*aspect)*zoom/100
 const height=width/aspect
 const previous=useRef({photo,angle,width:0,height:0})
 useLayoutEffect(()=>{
   const el=viewport.current!
   const old=previous.current
   const keep=photo===old.photo&&angle===old.angle
   // Keep the detail under the center of the viewer in place while zooming.
   const offset=(before:number,after:number,visible:number,scroll:number)=>
     after*((keep&&before>visible)?(scroll+visible/2)/before:0.5)-visible/2
   el.scrollLeft=offset(old.width,width,box.w,el.scrollLeft)
   el.scrollTop=offset(old.height,height,box.h,el.scrollTop)
   previous.current={photo,angle,width,height}
 },[photo,angle,width,height,box])
 return <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
   <div ref={viewport} style={{height:'40dvh'}} className={'overflow-auto select-none '+(zoom>100?'cursor-grab active:cursor-grabbing overscroll-contain':'')}
     onPointerDown={e=>{
       if(e.pointerType!=='mouse'||zoom===100||e.button!==0)return
       const el=e.currentTarget
       el.setPointerCapture(e.pointerId)
       drag.current={x:e.clientX+el.scrollLeft,y:e.clientY+el.scrollTop}
     }}
     onLostPointerCapture={()=>{drag.current=null}}
     onPointerMove={e=>{
       if(!drag.current||!e.currentTarget.hasPointerCapture(e.pointerId))return
       e.currentTarget.scrollLeft=drag.current.x-e.clientX
       e.currentTarget.scrollTop=drag.current.y-e.clientY
     }}>
     <div className="grid min-h-full min-w-full place-items-center" style={{width,height}}>
       <div className="relative overflow-hidden" style={{width,height}}>
         <img key={photo} draggable={false} alt={photo==='id'?'Valid ID document':'Selfie holding the same ID'}
           src={'data:image/jpeg;base64,'+src} onLoad={e=>setRatio(e.currentTarget.naturalWidth/e.currentTarget.naturalHeight)}
           className="absolute top-1/2 left-1/2 max-w-none object-contain"
           style={{width:sideways?height:width,height:sideways?width:height,transform:'translate(-50%,-50%) rotate('+angle+'deg)'}}/>
       </div>
     </div>
   </div>
   <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 bg-slate-50 p-2 sm:px-4">
     <div className="flex items-center gap-2">
       <button className={control} aria-label="Rotate left" title="Rotate left 90°" onClick={()=>turn(-90)}>↶</button>
       <button className={control} aria-label="Rotate right" title="Rotate right 90°" onClick={()=>turn(90)}>↷</button>
       <span className="w-10 text-center text-xs font-semibold tabular-nums">{angle}°</span>
     </div>
     <button onClick={()=>update(initial)} className="ml-auto rounded-lg px-2 py-2 text-sm font-bold hover:bg-slate-200 sm:order-last">Reset</button>
     <div className="flex min-w-0 basis-full items-center gap-2 sm:flex-1">
       <button className={control} aria-label="Zoom out" disabled={zoom<=100} onClick={()=>update({zoom:Math.max(100,zoom-25)})}>−</button>
       <input aria-label="Photo zoom" aria-valuetext={zoom+' percent'} type="range" min="100" max="500" step="5" value={zoom}
         onChange={e=>update({zoom:e.target.valueAsNumber})} className="h-10 min-w-0 flex-1 cursor-pointer accent-[#153664]"/>
       <button className={control} aria-label="Zoom in" disabled={zoom>=500} onClick={()=>update({zoom:Math.min(500,zoom+25)})}>+</button>
       <output className="w-12 text-center text-sm font-bold tabular-nums">{zoom}%</output>
     </div>
   </div>
 </div>
}

