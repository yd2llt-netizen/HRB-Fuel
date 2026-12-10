import ExcelJS from 'exceljs'

/**
 * Template sama dengan tabel transaksi DashLog (bbm_trx):
 * kolom, urutan, dan nilai TIPE (SALDO_AWAL / MASUK / KELUAR), SATUAN (KM / JAM).
 * Kolom PENGGUNAAN dan SALDO berupa rumus Excel.
 */
export const BBM_HEADERS=[
 'TANGGAL','TANGKI','TIPE','DEPARTEMEN','USER','KATEGORI','UNIT','NO. POLISI','NO. REGISTER',
 'HM/KM AWAL','HM/KM AKHIR','PENGGUNAAN','SATUAN','NO. PO','NO. GR/IR','NO. VOUCHER',
 'MASUK (L)','KELUAR (L)','SALDO (L)','KETERANGAN','STATUS','ID','INPUT OLEH'
] as const

export type BbmRow={
 tanggal:string;tangki:string;tipe:'SALDO_AWAL'|'MASUK'|'KELUAR';departemen:string;user:string;kategori:string
 unit:string;noPolisi:string;noRegister:string;hmkmAwal:number|null;hmkmAkhir:number|null
 satuan:string;noPo:string;noGrIr:string;noVoucher:string;masuk:number|null;keluar:number|null
 keterangan:string;status:string;id:string;inputOleh:string
}

const COL={tanggal:1,tangki:2,tipe:3,dept:4,user:5,kat:6,unit:7,nopol:8,noreg:9,awal:10,akhir:11,pakai:12,satuan:13,po:14,grir:15,voucher:16,masuk:17,keluar:18,saldo:19,ket:20,status:21,id:22,input:23}

const NAVY='FF0F1E3A'
const MONTHS=['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des']

const num=(v:unknown):number|null=>{
 if(v==null||v==='')return null
 if(typeof v==='number')return Number.isFinite(v)?v:null
 if(typeof v==='object'){
  const o=v as {result?:unknown;text?:unknown}
  if(o.result!=null)return num(o.result)
  if(o.text!=null)return num(o.text)
  return null
 }
 const n=Number(String(v).replace(/\./g,'').replace(',','.').trim())
 return Number.isFinite(n)?n:null
}
const str=(v:unknown):string=>{
 if(v==null)return ''
 if(v instanceof Date)return v.toISOString().slice(0,10)
 if(typeof v==='object'){
  const o=v as {text?:unknown;result?:unknown}
  return o.text!=null?String(o.text):o.result!=null?String(o.result):''
 }
 return String(v).trim()
}
const dateStr=(v:unknown):string=>{
 if(v instanceof Date)return new Date(v.getTime()-v.getTimezoneOffset()*60000).toISOString().slice(0,10)
 const s=str(v)
 if(/^\d{4}-\d{2}-\d{2}/.test(s))return s.slice(0,10)
 const m=s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/)
 return m?`${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`:''
}

const utcDate=(iso:string)=>{const [y,m,d]=iso.split('-').map(Number);return new Date(Date.UTC(y,m-1,d))}

function styleHeader(ws:ExcelJS.Worksheet,row:number){
 const r=ws.getRow(row)
 r.height=24
 r.eachCell(c=>{
  c.font={bold:true,color:{argb:'FFFFFFFF'},size:10}
  c.fill={type:'pattern',pattern:'solid',fgColor:{argb:NAVY}}
  c.alignment={vertical:'middle',horizontal:'center',wrapText:true}
  c.border={bottom:{style:'thin',color:{argb:'FFE8A33D'}}}
 })
}

function writeTankSheet(wb:ExcelJS.Workbook,name:string,rows:BbmRow[]){
 const ws=wb.addWorksheet(name.replace(/[\\/?*[\]:]/g,'-').slice(0,31),{views:[{state:'frozen',ySplit:1,xSplit:3}]})
 ws.addRow([...BBM_HEADERS])
 styleHeader(ws,1)
 const widths=[12,8,13,22,14,10,18,13,13,11,11,12,8,14,14,13,11,11,12,36,10,18,18]
 widths.forEach((w,i)=>{ws.getColumn(i+1).width=w})
 const sorted=[...rows].sort((a,b)=>a.tanggal.localeCompare(b.tanggal)||a.id.localeCompare(b.id))
 sorted.forEach((x,i)=>{
  const r=i+2
  const row=ws.addRow([
   x.tanggal?utcDate(x.tanggal):null,x.tangki,x.tipe,x.departemen,x.user,x.kategori,x.unit,x.noPolisi,x.noRegister,
   x.hmkmAwal,x.hmkmAkhir,null,x.satuan,x.noPo,x.noGrIr,x.noVoucher,x.masuk,x.keluar,null,x.keterangan,x.status,x.id,x.inputOleh
  ])
  row.getCell(COL.tanggal).numFmt='yyyy-mm-dd'
  // PENGGUNAAN = HM/KM AKHIR - HM/KM AWAL (kosong bila salah satu kosong)
  row.getCell(COL.pakai).value={formula:`IF(AND(ISNUMBER(J${r}),ISNUMBER(K${r})),K${r}-J${r},"")`}
  // SALDO berjalan = saldo baris sebelumnya + MASUK - KELUAR
  row.getCell(COL.saldo).value={formula:i===0?`N(Q${r})-N(R${r})`:`S${r-1}+N(Q${r})-N(R${r})`}
  ;[COL.awal,COL.akhir,COL.pakai,COL.masuk,COL.keluar,COL.saldo].forEach(c=>{row.getCell(c).numFmt='#,##0.##'})
 })
 const last=Math.max(2,sorted.length+1)
 ws.autoFilter={from:{row:1,column:1},to:{row:1,column:23}}
 ws.addConditionalFormatting({ref:`S2:S${last}`,rules:[{type:'cellIs',operator:'lessThan',formulae:['0'],priority:1,style:{font:{color:{argb:'FFB43A32'},bold:true}}}]})
 return {ws,last}
}

export async function buildBbmWorkbook(byTank:Record<string,BbmRow[]>,year:number){
 const wb=new ExcelJS.Workbook()
 wb.creator='HRB FAST'
 wb.created=new Date()
 const meta:{name:string;sheet:string}[]=[]
 for(const [tank,rows] of Object.entries(byTank)){
  const {ws}=writeTankSheet(wb,tank,rows)
  meta.push({name:tank,sheet:ws.name})
 }
 // Rekap bulanan berumus (SUMIFS ke sheet tiap tangki)
 const rk=wb.addWorksheet('Rekap',{views:[{state:'frozen',ySplit:2,xSplit:1}]})
 rk.getCell('A1').value=`Rekap BBM ${year}`
 rk.getCell('A1').font={bold:true,size:13,color:{argb:NAVY}}
 rk.addRow(['TANGKI','BULAN','MASUK (L)','KELUAR (L)','SELISIH (L)'])
 styleHeader(rk,2)
 ;[22,8,13,13,13].forEach((w,i)=>{rk.getColumn(i+1).width=w})
 let rr=3
 for(const m of meta){
  for(let b=1;b<=12;b++){
   const q=`'${m.sheet}'`
   const lo=`DATE(${year},${b},1)`,hi=`DATE(${year},${b+1},1)`
   const row=rk.addRow([m.name,MONTHS[b-1],null,null,null])
   row.getCell(3).value={formula:`SUMIFS(${q}!$Q:$Q,${q}!$C:$C,"<>SALDO_AWAL",${q}!$A:$A,">="&${lo},${q}!$A:$A,"<"&${hi})`}
   row.getCell(4).value={formula:`SUMIFS(${q}!$R:$R,${q}!$C:$C,"<>SALDO_AWAL",${q}!$A:$A,">="&${lo},${q}!$A:$A,"<"&${hi})`}
   row.getCell(5).value={formula:`C${rr}-D${rr}`}
   ;[3,4,5].forEach(c=>{row.getCell(c).numFmt='#,##0.##'})
   rr++
  }
 }
 return wb
}

export async function downloadWorkbook(wb:ExcelJS.Workbook,filename:string){
 const buf=await wb.xlsx.writeBuffer()
 const blob=new Blob([buf],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
 const a=document.createElement('a')
 a.href=URL.createObjectURL(blob);a.download=filename;a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}

/** Template kosong: header + 1 baris contoh + rumus siap pakai (500 baris). */
export async function buildTemplate(){
 const wb=new ExcelJS.Workbook()
 const ws=wb.addWorksheet('Template',{views:[{state:'frozen',ySplit:1,xSplit:3}]})
 ws.addRow([...BBM_HEADERS]);styleHeader(ws,1)
 ;[12,8,13,22,14,10,18,13,13,11,11,12,8,14,14,13,11,11,12,36,10,18,18].forEach((w,i)=>{ws.getColumn(i+1).width=w})
 for(let r=2;r<=501;r++){
  const row=ws.getRow(r)
  row.getCell(COL.tanggal).numFmt='yyyy-mm-dd'
  row.getCell(COL.pakai).value={formula:`IF(AND(ISNUMBER(J${r}),ISNUMBER(K${r})),K${r}-J${r},"")`}
  row.getCell(COL.saldo).value={formula:r===2?`N(Q${r})-N(R${r})`:`S${r-1}+N(Q${r})-N(R${r})`}
  ;[COL.pakai,COL.saldo,COL.masuk,COL.keluar].forEach(c=>{row.getCell(c).numFmt='#,##0.##'})
  ws.getCell(r,COL.tipe).dataValidation={type:'list',allowBlank:true,formulae:['"SALDO_AWAL,MASUK,KELUAR"']}
  ws.getCell(r,COL.satuan).dataValidation={type:'list',allowBlank:true,formulae:['"KM,JAM"']}
 }
 return wb
}

export type ParsedImport={rows:BbmRow[];errors:string[];sheet:string}

export async function parseBbmFile(file:File):Promise<ParsedImport[]>{
 const wb=new ExcelJS.Workbook()
 await wb.xlsx.load(await file.arrayBuffer())
 const out:ParsedImport[]=[]
 wb.eachSheet(ws=>{
  if(ws.name==='Rekap')return
  const head=ws.getRow(1).values as unknown[]
  const idx=(label:string)=>head.findIndex(h=>str(h).toUpperCase()===label)
  const need=['TANGGAL','TIPE','MASUK (L)','KELUAR (L)']
  if(need.some(n=>idx(n)<1))return
  const errors:string[]=[],rows:BbmRow[]=[]
  const g=(r:ExcelJS.Row,label:string)=>{const i=idx(label);return i>0?r.getCell(i).value:null}
  ws.eachRow((r,n)=>{
   if(n===1)return
   const tgl=dateStr(g(r,'TANGGAL')),tipe=str(g(r,'TIPE')).toUpperCase()
   if(!tgl&&!tipe)return
   if(!tgl){errors.push(`Baris ${n}: tanggal tidak valid`);return}
   if(!['SALDO_AWAL','MASUK','KELUAR'].includes(tipe)){errors.push(`Baris ${n}: TIPE harus SALDO_AWAL, MASUK atau KELUAR`);return}
   const masuk=num(g(r,'MASUK (L)')),keluar=num(g(r,'KELUAR (L)'))
   if(tipe==='KELUAR'&&!(keluar&&keluar>0)){errors.push(`Baris ${n}: KELUAR (L) wajib terisi`);return}
   if(tipe!=='KELUAR'&&!(masuk&&masuk>0)){errors.push(`Baris ${n}: MASUK (L) wajib terisi`);return}
   rows.push({
    tanggal:tgl,tangki:str(g(r,'TANGKI')),tipe:tipe as BbmRow['tipe'],departemen:str(g(r,'DEPARTEMEN')),user:str(g(r,'USER')),
    kategori:str(g(r,'KATEGORI')),unit:str(g(r,'UNIT')),noPolisi:str(g(r,'NO. POLISI')),noRegister:str(g(r,'NO. REGISTER')),
    hmkmAwal:num(g(r,'HM/KM AWAL')),hmkmAkhir:num(g(r,'HM/KM AKHIR')),satuan:str(g(r,'SATUAN')).toUpperCase(),
    noPo:str(g(r,'NO. PO')),noGrIr:str(g(r,'NO. GR/IR')),noVoucher:str(g(r,'NO. VOUCHER')),masuk,keluar,
    keterangan:str(g(r,'KETERANGAN')),status:str(g(r,'STATUS'))||'OK',id:str(g(r,'ID')),inputOleh:str(g(r,'INPUT OLEH'))
   })
  })
  out.push({rows,errors,sheet:ws.name})
 })
 return out
}
