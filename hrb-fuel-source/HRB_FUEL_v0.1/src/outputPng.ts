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
const TZ='Asia/Makassar'
const hmOf=(s:string)=>new Date(s).toLocaleTimeString('id-ID',{timeZone:TZ,hour:'2-digit',minute:'2-digit'}).replace(':','.')
const dShort=(s:string)=>new Date(s).toLocaleDateString('id-ID',{timeZone:TZ,day:'2-digit',month:'short'})
const dLong=(s:string)=>new Date(s).toLocaleDateString('id-ID',{timeZone:TZ,weekday:'long',day:'2-digit',month:'long',year:'numeric'})
const durOf=(a:string,b:string)=>{const m=Math.max(0,Math.round((new Date(b).getTime()-new Date(a).getTime())/60000)),h=Math.floor(m/60);return h>0?`${h}j ${String(m%60).padStart(2,'0')}m`:`${m} m`}

const C={navy:'#1d3557',blue:'#3f6fb0',orange:'#d96b2b',bg:'#eef2f8',card:'#ffffff',line:'#d9e2ee',ink:'#16243b',mut:'#6b7a8d',soft:'#cbd7ea',dim:'#8fa5c6'}
const DROP='M256 84C256 84 142 212 142 306a114 114 0 0 0 228 0C370 212 256 84 256 84Z'
const BOLT='M282 188 208 316h44l-18 92 84-132h-47l19-88Z'
function mark(x:CanvasRenderingContext2D,px:number,py:number,size:number){
 x.save();x.translate(px,py);x.fillStyle=C.blue;rrect(x,0,0,size,size,size*.23);x.fill()
 x.scale(size/512,size/512);x.fillStyle='#fff';x.fill(new Path2D(DROP));x.fillStyle=C.blue;x.fill(new Path2D(BOLT));x.restore()
}
function text(x:CanvasRenderingContext2D,t:string,px:number,py:number,size:number,weight:number,color:string,align:CanvasTextAlign='left'){
 x.font=`${weight} ${size}px ${FONT}`;x.fillStyle=color;x.textAlign=align;x.textBaseline='alphabetic';x.fillText(t,px,py);x.textAlign='left'
}
function header(x:CanvasRenderingContext2D,W:number,pad:number,title:string,code:string,status:string,statusBg:string){
 x.fillStyle=C.navy;x.fillRect(0,0,W,124);x.fillStyle=C.orange;x.fillRect(0,124,W,5)
 mark(x,pad,30,64)
 text(x,title,pad+84,64,28,800,'#fff')
 text(x,'HRB FAST · Fuel Administration & Stock Tracking',pad+84,96,20,500,C.dim)
 if(code){
  x.font=`800 24px ${FONT}`;const w=x.measureText(code).width+36
  x.fillStyle='#fff';rrect(x,W-pad-w,26,w,44,22);x.fill();text(x,code,W-pad-w/2,57,24,800,C.navy,'center')
 }
 if(status){
  x.font=`800 19px ${FONT}`;const w=x.measureText(status).width+30
  x.fillStyle=statusBg;rrect(x,W-pad-w,82,w,32,16);x.fill();text(x,status,W-pad-w/2,104,19,800,'#fff','center')
 }
}
function footer(x:CanvasRenderingContext2D,W:number,pad:number,y:number){
 x.fillStyle=C.navy;x.fillRect(0,y,W,80)
 text(x,'HRB FAST · PT Hutan Rindang Banua',pad,y+48,22,600,C.soft)
 text(x,'Ramario, Vincent · 2026',W-pad,y+48,22,600,C.dim,'right')
}
type Cell={label:string;value:string;unit?:string;accent?:boolean}
function cells(x:CanvasRenderingContext2D,items:Cell[],px:number,py:number,w:number,h:number){
 x.fillStyle=C.card;rrect(x,px,py,w,h,22);x.fill();x.strokeStyle=C.line;x.lineWidth=2;rrect(x,px,py,w,h,22);x.stroke()
 const cw=w/items.length
 items.forEach((it,i)=>{
  const cx=px+i*cw+28
  if(i>0){x.fillStyle=C.line;x.fillRect(px+i*cw,py+26,2,h-52)}
  text(x,it.label.toUpperCase(),cx,py+46,20,700,C.mut)
  x.font=`800 44px ${FONT}`
  const val=fit(x,it.value,cw-52)
  text(x,val,cx,py+108,44,800,it.accent?C.orange:C.navy)
  if(it.unit){const vw=x.measureText(val).width;text(x,it.unit,cx+vw+10,py+108,22,600,C.mut)}
 })
}
function row(x:CanvasRenderingContext2D,label:string,value:string,px:number,py:number,max:number,vx=190){
 text(x,label.toUpperCase(),px,py,20,700,C.mut)
 x.font=`600 28px ${FONT}`
 text(x,fit(x,value,max-vx),px+vx,py+1,28,600,C.ink)
}
function photoCard(x:CanvasRenderingContext2D,img:Src|null,px:number,py:number,w:number,h:number){
 x.save();rrect(x,px,py,w,h,24);x.clip();x.fillStyle='#d3dcea';x.fillRect(px,py,w,h)
 if(img)cover(x,img,px,py,w,h);else text(x,'Foto tidak tersedia',px+w/2,py+h/2,28,600,C.mut,'center')
 x.restore()
}

export type TripImgData={
 plate:string;sub:string;meter:'KM'|'HM'|'NONE';start:number|null;end:number|null;destination:string;code:string
 liters:number;notas:number;startedAt:string;endedAt:string|null;gps:string
}
export function drawTrip(d:TripImgData,a:Src|null,b:Src|null){
 const W=1200,pad=48,hasPh=Boolean(a||b),PH=hasPh?540:0,gap=24
 const hasMeter=d.meter!=='NONE'&&d.start!=null
 const top=hasPh?340+PH+36:340
 const H=top+(hasMeter?160:0)+170+80+200
 const {c,x}=canvas(W,H)
 x.fillStyle=C.bg;x.fillRect(0,0,W,H)
 header(x,W,pad,'LAPORAN PERJALANAN',d.code,d.endedAt?'SELESAI':'BERJALAN',d.endedAt?'#2f8f6a':C.orange)
 x.font=`800 60px ${FONT}`
 text(x,fit(x,d.plate,W-2*pad-300),pad,216,60,800,C.navy)
 text(x,d.sub||(d.meter==='HM'?'Alat berat / mesin':'Kendaraan'),pad,262,28,500,C.mut)
 text(x,dLong(d.startedAt),W-pad,262,24,600,C.mut,'right')
 if(d.destination){
  text(x,'TUJUAN',pad,316,20,700,C.mut)
  x.font=`800 36px ${FONT}`
  text(x,fit(x,d.destination,W-2*pad-130),pad+128,316,36,800,C.ink)
 }
 if(hasPh){
  const pw=(W-2*pad-gap)/2,py=340,cap=d.meter==='HM'?'HM':'KM'
  const panel=(img:Src|null,px:number,tag:string,bg:string,val:number|null)=>{
   photoCard(x,img,px,py,pw,PH)
   x.save();rrect(x,px,py,pw,PH,24);x.clip()
   const g=x.createLinearGradient(0,py+PH-170,0,py+PH);g.addColorStop(0,'rgba(8,14,26,0)');g.addColorStop(1,'rgba(8,14,26,.82)');x.fillStyle=g;x.fillRect(px,py+PH-170,pw,170)
   x.restore()
   pill(x,tag,px+22,py+22,bg,'#fff',24)
   if(val!=null){
    x.shadowColor='rgba(0,0,0,.5)';x.shadowBlur=10
    text(x,`${cap} ${fmt(val,1)}`,px+26,py+PH-28,56,800,'#fff');x.shadowBlur=0
   }
  }
  panel(a,pad,`${cap} AWAL`,C.navy,d.start)
  panel(b,pad+pw+gap,`${cap} AKHIR`,C.orange,d.end)
 }
 let y=top
 const dist=d.start!=null&&d.end!=null?d.end-d.start:null
 if(hasMeter){
  const cons=dist&&dist>0&&d.liters>0?(d.meter==='KM'?{v:fmt(dist/d.liters,1),u:'km/L'}:{v:fmt(d.liters/dist,1),u:'L/jam'}):null
  cells(x,[
   {label:d.meter+' awal',value:fmt(d.start!,1)},
   {label:d.meter+' akhir',value:d.end!=null?fmt(d.end,1):'—'},
   {label:d.meter==='KM'?'Jarak':'Jam kerja',value:dist!=null?fmt(dist,1):'—',unit:dist!=null?(d.meter==='KM'?'km':'jam'):'',accent:true},
   {label:'Konsumsi',value:cons?cons.v:'—',unit:cons?.u}
  ],pad,y,W-2*pad,140);y+=160
 }
 cells(x,[
  {label:'Total BBM',value:fmt(d.liters,1),unit:'L'},
  {label:'Nota',value:String(d.notas),unit:'lembar'},
  {label:'Mulai',value:hmOf(d.startedAt),unit:dShort(d.startedAt)},
  {label:'Selesai',value:d.endedAt?hmOf(d.endedAt):'—',unit:d.endedAt?'· '+durOf(d.startedAt,d.endedAt):'berjalan'}
 ],pad,y,W-2*pad,140);y+=170
 if(d.gps)row(x,'Lokasi awal',d.gps.replace(/^GPS\s*/,''),pad,y+28,W-2*pad)
 y+=d.gps?58:8
 footer(x,W,pad,y+20)
 const out=canvas(W,y+100);out.x.drawImage(c,0,0)
 return out.c
}
export async function tripPng(d:TripImgData,startPath:string,endPath:string):Promise<Blob>{
 const [a,b]=await Promise.all([loadPhoto(startPath),loadPhoto(endPath)])
 return toBlob(drawTrip(d,a,b))
}

export type NotaImgData={
 plate:string;sub:string;fuel:string;liters:number;price:number|null;total:number;place:string;at:string;trip:string;dest:string;gps:string
}
export function drawNota(d:NotaImgData,img:Src|null){
 const W=1000,pad=40
 let PH=560
 if(img){const [iw,ih]=dims(img);PH=Math.round(Math.min(1300,Math.max(420,(W-2*pad)*ih/iw)))}
 const top=140+PH+34
 const rows=[['Waktu',`${dLong(d.at)} · ${hmOf(d.at)} WITA`],['Tempat',d.place],['Perjalanan',d.trip?d.trip+(d.dest?'  →  '+d.dest:''):''],['Lokasi',d.gps.replace(/^GPS\s*/,'')]].filter(r=>r[1])
 const H=top+118+174+rows.length*50+200
 const {c,x}=canvas(W,H)
 x.fillStyle=C.bg;x.fillRect(0,0,W,H)
 header(x,W,pad,'NOTA ISI BBM',d.trip,'','')
 photoCard(x,img,pad,140,W-2*pad,PH)
 let y=top
 x.font=`800 46px ${FONT}`
 text(x,fit(x,d.plate,W-2*pad),pad,y+46,46,800,C.navy)
 text(x,d.sub||'Kendaraan',pad,y+88,26,500,C.mut)
 y+=118
 cells(x,[
  {label:d.fuel,value:fmt(d.liters,2),unit:'L'},
  {label:'Harga / liter',value:d.price?'Rp '+Math.round(d.price).toLocaleString('id-ID'):'—'},
  {label:'Total',value:'Rp '+Math.round(d.total).toLocaleString('id-ID'),accent:true}
 ],pad,y,W-2*pad,140)
 y+=140+34
 rows.forEach(r=>{row(x,r[0],r[1],pad,y+20,W-2*pad,170);y+=50})
 footer(x,W,pad,y+10)
 const out=canvas(W,y+90);out.x.drawImage(c,0,0)
 return out.c
}
export async function notaPng(d:NotaImgData,path:string):Promise<Blob>{
 return toBlob(drawNota(d,await loadPhoto(path)))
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
