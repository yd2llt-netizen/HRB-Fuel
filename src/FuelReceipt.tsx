import { Printer, ShieldCheck, X } from 'lucide-react'

type ApprovalEvent={stage:string;action:string;actor_name:string;time:string;revision:number;signature_recorded:boolean}
export type FuelReceiptRecord={
 request_id:string;reference:string;station_name:string;unit_name:string;
 requester_name:string;purpose:string;approved_liters:number;actual_liters:number;
 approved_at:string;expires_at:string;completed_at:string;attendant_name:string;
 tank_name:string;tank_code:string;balance_after:number;stock_delta:number;
 ledger_id:number;scan_verified_at:string|null;note:string;approval_history:ApprovalEvent[]
}
export const formatFuelDate=(v:string|null|undefined)=>{
 if(!v)return '—'
 const date=new Date(v)
 return Number.isNaN(date.getTime())?'—':date.toLocaleString('id-ID',{
   year:'numeric',month:'short',day:'2-digit',hour:'2-digit',minute:'2-digit',timeZoneName:'short'
 })
}
export const formatFuelLiter=(v:number)=>Number(v).toLocaleString('id-ID',{maximumFractionDigits:2})+' L'
const fieldRows=(r:FuelReceiptRecord):[string,string][]=>[
 ['Nomor bukti',r.reference],
 ['ID pengajuan',r.request_id],
 ['Unit',r.unit_name],
 ['Stasiun',r.station_name],
 ['Tangki',r.tank_name+' / '+r.tank_code],
 ['Pemohon',r.requester_name],
 ['Keperluan',r.purpose],
 ['Liter disetujui',formatFuelLiter(r.approved_liters)],
 ['Liter realisasi',formatFuelLiter(r.actual_liters)],
 ['Saldo setelah transaksi',formatFuelLiter(r.balance_after)],
 ['Tanggal persetujuan final',formatFuelDate(r.approved_at)],
 ['Batas berlaku voucher',formatFuelDate(r.expires_at)],
 ['Tanggal realisasi',formatFuelDate(r.completed_at)],
 ['QR unit diverifikasi',formatFuelDate(r.scan_verified_at)],
 ['Petugas pengisian',r.attendant_name],
 ['ID mutasi stok',String(r.ledger_id)],
 ['Catatan',r.note||'—']
]
function printReceipt(r:FuelReceiptRecord){
 const popup=window.open('','_blank','width=850,height=1000')
 if(!popup)throw new Error('Browser memblokir jendela cetak. Izinkan pop-up untuk HRB FAST.')
 popup.opener=null
 const doc=popup.document
 doc.title='Bukti Realisasi - HRB FAST'
 const style=doc.createElement('style')
 style.textContent='@page{size:A4 portrait;margin:17mm}body{font:12px Arial,sans-serif;color:#122e2b;margin:0}main{max-width:750px;margin:20px auto}h1{font-size:22px;margin:0 0 6px}h2{font-size:15px;margin-top:23px}small{font-size:10px}table{border-collapse:collapse;width:100%;margin:14px 0}td,th{border:1px solid #d5e2de;padding:8px;text-align:left;vertical-align:top;overflow-wrap:anywhere}td:first-child{width:34%;font-weight:600;background:#f6faf9}.meta{margin:6px 0 15px;color:#38665d}.notice{border-top:1px solid #cddbd8;padding-top:13px;margin-top:24px;font-size:10px}li{margin-bottom:8px;overflow-wrap:anywhere}@media print{main{margin:0}}'
 doc.head.appendChild(style)
 const main=doc.createElement('main')
 const title=doc.createElement('h1');title.textContent='HRB FAST — Bukti Realisasi BBM';main.appendChild(title)
 const sub=doc.createElement('p');sub.className='meta';sub.textContent='PT Hutan Rindang Banua · Bukti elektronik berdasarkan transaksi yang tercatat di database';main.appendChild(sub)
 const table=doc.createElement('table')
 for(const [label,value] of fieldRows(r)){
  const tr=doc.createElement('tr');const left=doc.createElement('td');left.textContent=label
  const right=doc.createElement('td');right.textContent=value
  tr.append(left,right);table.appendChild(tr)
 }
 main.appendChild(table)
 const hd=doc.createElement('h2');hd.textContent='Riwayat persetujuan tercatat';main.appendChild(hd)
 const list=doc.createElement('ol')
 for(const event of r.approval_history||[]){
  const item=doc.createElement('li')
  item.textContent=[event.stage,event.action,event.actor_name,formatFuelDate(event.time),
    event.signature_recorded?'referensi tanda tangan tersimpan':'tanpa referensi tanda tangan'].join(' · ')
  list.appendChild(item)
 }
 if(!list.children.length){const item=doc.createElement('li');item.textContent='Riwayat tidak tersedia pada respons.';list.appendChild(item)}
 main.appendChild(list)
 const footer=doc.createElement('p');footer.className='notice'
 footer.textContent='Bukti elektronik ini tidak menggantikan pemeriksaan fisik, meter dispenser, atau dokumen yang mensyaratkan tanda tangan basah. Angka saldo adalah posisi tepat setelah transaksi di ledger, bukan stok saat ini.'
 main.appendChild(footer)
 doc.body.appendChild(main)
 popup.focus();popup.print()
}
export function FuelReceiptPanel({receipt,onClose}:{receipt:FuelReceiptRecord;onClose:()=>void}){
 const rows=fieldRows(receipt)
 return <section className="panel" style={{marginTop:18}} aria-label="Bukti Realisasi BBM">
  <div style={{display:'flex',justifyContent:'space-between',alignItems:'start',gap:12,flexWrap:'wrap'}}>
   <div><div className="eyebrow">BUKTI ELEKTRONIK · V0.6.2</div><h3>Bukti Realisasi Pengisian</h3>
    <p className="approval-caption">Dicatat oleh server dan tercocokkan dengan ledger stok. Nomor bukti menggunakan ID pengajuan lengkap.</p></div>
   <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
    <button type="button" className="btn outline" onClick={()=>{try{printReceipt(receipt)}catch(e){window.alert(e instanceof Error?e.message:String(e))}}}><Printer size={16}/> Cetak Bukti</button>
    <button type="button" className="btn outline" onClick={onClose}><X size={16}/> Tutup</button>
   </div>
  </div>
  <div className="info-note"><ShieldCheck size={18}/><p>Realisasi sudah tercatat. Transaksi yang sama tidak dapat dicatat dua kali. Nilai stok di bawah adalah saldo sesaat setelah transaksi.</p></div>
  <div className="table-scroll" style={{marginTop:12}}><table className="data-table"><tbody>
   {rows.map(([name,value])=><tr key={name}><th style={{width:'34%',textAlign:'left'}}>{name}</th><td style={{overflowWrap:'anywhere'}}>{value}</td></tr>)}
  </tbody></table></div>
  <h3 style={{marginTop:20}}>Riwayat Persetujuan</h3>
  <div className="table-scroll"><table className="data-table"><thead><tr><th>Tahap</th><th>Keputusan</th><th>Pejabat</th><th>Waktu</th><th>Referensi TTD</th></tr></thead><tbody>
   {(receipt.approval_history||[]).map((ev,i)=><tr key={i}><td>{ev.stage}</td><td>{ev.action}</td><td>{ev.actor_name}</td><td>{formatFuelDate(ev.time)}</td><td>{ev.signature_recorded?'Ada':'—'}</td></tr>)}
  </tbody></table></div>
  <p className="approval-caption">Referensi tanda tangan ditampilkan sebagai status saja; bukti ini belum berupa voucher PDF bertanda tangan digital.</p>
 </section>
}
