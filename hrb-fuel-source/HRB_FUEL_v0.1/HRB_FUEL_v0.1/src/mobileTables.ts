/**
 * HRB FAST: tabel otomatis menjadi kartu di HP.
 * Mengisi data-label setiap sel dari judul kolom (thead), lalu CSS (mobile.css)
 * menampilkan tiap baris sebagai kartu pada layar ≤ 760 px. Tidak mengubah data.
 */
export function initMobileTables(){
 if(typeof window==='undefined'||typeof MutationObserver==='undefined')return
 let queued=false
 const apply=()=>{
  queued=false
  document.querySelectorAll<HTMLTableElement>('table.data-table').forEach(table=>{
   const heads=Array.from(table.querySelectorAll('thead th')).map(th=>(th.textContent||'').trim())
   if(!heads.length)return
   if(!table.classList.contains('m-cards'))table.classList.add('m-cards')
   table.querySelectorAll('tbody tr').forEach(tr=>{
    Array.from(tr.children).forEach((cell,i)=>{
     const label=(cell as HTMLTableCellElement).colSpan>1?'':(heads[i]||'')
     if(cell.getAttribute('data-label')!==label)cell.setAttribute('data-label',label)
    })
   })
  })
 }
 const schedule=()=>{if(!queued){queued=true;window.requestAnimationFrame(apply)}}
 new MutationObserver(schedule).observe(document.body,{childList:true,subtree:true})
 schedule()
}
