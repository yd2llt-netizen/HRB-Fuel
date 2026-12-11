import { supabase } from './lib'

/** Gambar keluaran (PNG) untuk perjalanan dan nota: foto panel/nota + kartu info, siap diunduh atau dibagikan. */
type Src=ImageBitmap|HTMLImageElement
const dims=(s:Src):[number,number]=>s instanceof HTMLImageElement?[s.naturalWidth,s.naturalHeight]:[s.width,s.height]

const cache=new Map<string,Promise<Src|null>>()
/** Unduh foto dari bucket privat (lewat API Supabase, jadi tidak terkena batasan CORS kanvas). */
export function loadPhoto(path:string):Promise<Src|null>{
 if(!path||!supabase)return Promise.resolve(null)
 const hit=cache.get(path);if(hit)return hit
 const c=supabase
 const p=(async()=>{
  const r=await c.storage.from('hrb-nota').download(path)
  if(r.error||!r.data)return null
  const blob=r.data
  try{return await createImageBitmap(blob)}catch{
   return await new Promise<Src|null>(res=>{const u=URL.createObjectURL(blob),i=new Image();i.onload=()=>res(i);i.onerror=()=>res(null);i.src=u})
  }
 })().catch(()=>null)
 cache.set(path,p)
 void p.then(v=>{if(!v)cache.delete(path)})
 return p
}

function canvas(w:number,h:number){
 const c=document.createElement('canvas');c.width=w;c.height=h
 const x=c.getContext('2d');if(!x)throw new Error('Perangkat tidak mendukung pembuatan gambar')
 return {c,x}
}
function cover(x:CanvasRenderingContext2D,img:Src,px:number,py:number,w:number,h:number){
 const [iw,ih]=dims(img),s=Math.max(w/iw,h/ih),dw=iw*s,dh=ih*s
 x.save();x.beginPath();x.rect(px,py,w,h);x.clip();x.drawImage(img,px+(w-dw)/2,py+(h-dh)/2,dw,dh);x.restore()
}
function rrect(x:CanvasRenderingContext2D,px:number,py:number,w:number,h:number,r:number){
 x.beginPath();x.moveTo(px+r,py);x.arcTo(px+w,py,px+w,py+h,r);x.arcTo(px+w,py+h,px,py+h,r);x.arcTo(px,py+h,px,py,r);x.arcTo(px,py,px+w,py,r);x.closePath()
}
function pill(x:CanvasRenderingContext2D,text:string,px:number,py:number,bg:string,fg:string,size:number){
 x.font=`700 ${size}px system-ui,-apple-system,Segoe UI,sans-serif`
 const w=x.measureText(text).width+size*1.1,h=size*1.8
 x.fillStyle=bg;rrect(x,px,py,w,h,h/2);x.fill()
 x.fillStyle=fg;x.textBaseline='middle';x.fillText(text,px+size*.55,py+h/2+1)
 return w
}
function fit(x:CanvasRenderingContext2D,text:string,max:number){
 if(x.measureText(text).width<=max)return text
 let t=text;while(t.length>4&&x.measureText(t+'…').width>max)t=t.slice(0,-1)
 return t+'…'
}
const FONT='system-ui,-apple-system,Segoe UI,sans-serif'
const toBlob=(c:HTMLCanvasElement)=>new Promise<Blob>((res,rej)=>c.toBlob(b=>b?res(b):rej(new Error('Gagal membuat gambar')),'image/png'))
const fmt=(n:number,d=1)=>n.toLocaleString('id-ID',{maximumFractionDigits:d})
const when=(s:string)=>new Date(s).toLocaleString('id-ID',{timeZone:'Asia/Makassar',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}).replace(':','.')

export type TripImgData={
 plate:string;sub:string;meter:'KM'|'HM'|'NONE';start:number|null;end:number|null;destination:string;code:string
 liters:number;notas:number;startedAt:string;endedAt:string|null;gps:string
}
export async function tripPng(d:TripImgData,startPath:string,endPath:string):Promise<Blob>{
 const [a,b]=await Promise.all([loadPhoto(startPath),loadPhoto(endPath)])
 const W=1200,PH=a||b?620:0,BAR=270,H=PH+BAR
 const {c,x}=canvas(W,H)
 x.fillStyle='#16243b';x.fillRect(0,0,W,H)
 if(PH){
  const panel=(img:Src|null,px:number,tag:string,tagBg:string,val:number|null)=>{
   x.fillStyle='#223452';x.fillRect(px,0,W/2,PH)
   if(img)cover(x,img,px,0,W/2,PH)
   else{x.fillStyle='#8da0bd';x.font=`600 30px ${FONT}`;x.textBaseline='middle';x.textAlign='center';x.fillText('Foto tidak tersedia',px+W/4,PH/2);x.textAlign='left'}
   const g=x.createLinearGradient(0,0,0,150);g.addColorStop(0,'rgba(8,14,26,.72)');g.addColorStop(1,'rgba(8,14,26,0)');x.fillStyle=g;x.fillRect(px,0,W/2,150)
   const w=pill(x,tag,px+22,22,tagBg,'#fff',26)
   if(val!=null){x.fillStyle='#fff';x.font=`800 44px ${FONT}`;x.textBaseline='middle';x.shadowColor='rgba(0,0,0,.55)';x.shadowBlur=8;x.fillText(`${d.meter} ${fmt(val,1)}`,px+22+w+16,22+23);x.shadowBlur=0}
  }
  panel(a,0,'AWAL','#1d3557',d.start)
  panel(b,W/2,'AKHIR','#d96b2b',d.end)
  x.fillStyle='#fff';x.fillRect(W/2-2,0,4,PH)
 }
 const y0=PH
 x.fillStyle='#1d3557';x.fillRect(0,y0,W,BAR);x.fillStyle='#d96b2b';x.fillRect(0,y0,W,5)
 x.textBaseline='alphabetic'
 x.fillStyle='#fff';x.font=`800 44px ${FONT}`;x.fillText(fit(x,`${d.plate}${d.sub?' · '+d.sub:''}`,W-70),36,y0+66)
 if(d.meter!=='NONE'&&d.start!=null){
  const dist=d.end!=null?d.end-d.start:null
  x.fillStyle='#ff9a55';x.font=`800 38px ${FONT}`
  x.fillText(`${d.meter} ${fmt(d.start,1)}${d.end!=null?` → ${fmt(d.end,1)}`:''}${dist!=null?`  (+${fmt(dist,1)} ${d.meter==='KM'?'km':'jam'})`:''}`,36,y0+120)
 }
 const dist=d.start!=null&&d.end!=null?d.end-d.start:null
 const cons=dist&&d.liters>0?(d.meter==='KM'?`${fmt(dist/d.liters,1)} km/L`:`${fmt(d.liters/dist,1)} L/jam`):''
 x.fillStyle='#d4deef';x.font=`600 28px ${FONT}`
 x.fillText(fit(x,[`BBM ${fmt(d.liters,1)} L (${d.notas} nota)`,cons,d.destination&&'Tujuan '+d.destination].filter(Boolean).join(' · '),W-70),36,y0+170)
 x.fillStyle='#9fb2d1';x.font=`500 25px ${FONT}`
 x.fillText(fit(x,[d.gps,d.code,'Mulai '+when(d.startedAt),d.endedAt&&'Selesai '+when(d.endedAt)].filter(Boolean).join(' · '),W-70),36,y0+216)
 x.textAlign='right';x.fillStyle='#7f95b8';x.font=`800 24px ${FONT}`;x.fillText('HRB FAST',W-30,y0+BAR-22);x.textAlign='left'
 return toBlob(c)
}

export type NotaImgData={
 plate:string;sub:string;fuel:string;liters:number;price:number|null;total:number;place:string;at:string;trip:string;dest:string;gps:string
}
export async function notaPng(d:NotaImgData,path:string):Promise<Blob>{
 const img=await loadPhoto(path)
 const W=1000,BAR=250
 let PH=640
 if(img){const [iw,ih]=dims(img);PH=Math.round(Math.min(1500,Math.max(520,W*ih/iw)))}
 const {c,x}=canvas(W,PH+BAR)
 x.fillStyle='#16243b';x.fillRect(0,0,W,PH+BAR)
 if(img)cover(x,img,0,0,W,PH);else{x.fillStyle='#8da0bd';x.font=`600 30px ${FONT}`;x.textAlign='center';x.fillText('Foto tidak tersedia',W/2,PH/2);x.textAlign='left'}
 pill(x,'NOTA',24,24,'#1d3557','#fff',24)
 x.fillStyle='#1d3557';x.fillRect(0,PH,W,BAR);x.fillStyle='#d96b2b';x.fillRect(0,PH,W,5)
 x.textBaseline='alphabetic'
 x.fillStyle='#fff';x.font=`800 42px ${FONT}`;x.fillText(fit(x,`${d.plate}${d.sub?' · '+d.sub:''}`,W-60),30,PH+62)
 x.fillStyle='#ff9a55';x.font=`800 36px ${FONT}`
 x.fillText(fit(x,`${d.fuel} ${fmt(d.liters,2)} L · Rp ${Math.round(d.total).toLocaleString('id-ID')}${d.price?` (${Math.round(d.price).toLocaleString('id-ID')}/L)`:''}`,W-60),30,PH+114)
 x.fillStyle='#d4deef';x.font=`600 27px ${FONT}`
 x.fillText(fit(x,[when(d.at),d.place,d.trip&&d.trip+(d.dest?' → '+d.dest:'')].filter(Boolean).join(' · '),W-60),30,PH+162)
 x.fillStyle='#9fb2d1';x.font=`500 24px ${FONT}`;x.fillText(fit(x,d.gps,W-260),30,PH+206)
 x.textAlign='right';x.fillStyle='#7f95b8';x.font=`800 24px ${FONT}`;x.fillText('HRB FAST',W-28,PH+BAR-22);x.textAlign='left'
 return toBlob(c)
}

export const safeName=(s:string)=>s.replace(/[^A-Za-z0-9 ._-]+/g,'').trim().replace(/\s+/g,'_')||'HRB-FAST'
export function downloadBlob(b:Blob,name:string){
 const u=URL.createObjectURL(b),a=document.createElement('a')
 a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove()
 setTimeout(()=>URL.revokeObjectURL(u),30000)
}
export const canShareFile=(b:Blob,name:string)=>{
 try{return typeof navigator.canShare==='function'&&navigator.canShare({files:[new File([b],name,{type:b.type})]})}catch{return false}
}
export async function shareBlob(b:Blob,name:string,text:string){
 try{await navigator.share({files:[new File([b],name,{type:b.type})],text});return true}catch{return false}
}
