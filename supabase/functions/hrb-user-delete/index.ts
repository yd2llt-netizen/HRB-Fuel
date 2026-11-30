// HRB FUEL | Controlled permanent Supabase Auth deletion.
// Deploy as Supabase Edge Function: hrb-user-delete
// Server credentials ONLY. Do not paste the service role key into frontend or GitHub.
import { createClient } from 'npm:@supabase/supabase-js@2.76.1'

const SITE='https://hrb-fuel.pages.dev'
const allowedOrigin=(origin:string)=>origin===SITE || /^https:\/\/[a-z0-9-]+\.hrb-fuel\.pages\.dev$/.test(origin)
const guid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i

Deno.serve(async req=>{
 const origin=req.headers.get('origin')||''
 const cors: Record<string,string>=allowedOrigin(origin)?{
  'Access-Control-Allow-Origin':origin,'Vary':'Origin',
  'Access-Control-Allow-Headers':'authorization,apikey,content-type,x-client-info',
  'Access-Control-Allow-Methods':'POST,OPTIONS',
  'Access-Control-Max-Age':'600',
 }:{}
 const reply=(status:number,data:Record<string,unknown>)=>new Response(JSON.stringify(data),{
  status,headers:{...cors,'content-type':'application/json; charset=utf-8','cache-control':'no-store'}
 })
 if(origin&&!allowedOrigin(origin))return reply(403,{error:'Asal permintaan tidak diizinkan'})
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors})
 if(req.method!=='POST')return reply(405,{error:'Gunakan POST'})
 const url=Deno.env.get('SUPABASE_URL')
 const serviceKey=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
 const publicKey=Deno.env.get('SUPABASE_ANON_KEY')
 if(!url||!serviceKey||!publicKey)return reply(500,{error:'Konfigurasi Supabase Edge Function belum lengkap'})
 const token=req.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]
 if(!token)return reply(401,{error:'Sesi login diperlukan'})
 let body:{action?:string;user_id?:string;confirm_email?:string}
 try{body=await req.json()}catch{return reply(400,{error:'Payload tidak valid'})}
 if(body.action!=='delete'||!body.user_id||!guid.test(body.user_id)||!body.confirm_email)
  return reply(400,{error:'ID akun, aksi dan konfirmasi email wajib valid'})
 const targetId=body.user_id
 const email=body.confirm_email.trim().toLowerCase()
 if(email.length>254)return reply(400,{error:'Konfirmasi email tidak valid'})
 const admin=createClient(url,serviceKey,{auth:{autoRefreshToken:false,persistSession:false}})
 const caller=createClient(url,publicKey,{global:{headers:{Authorization:`Bearer ${token}`}},
  auth:{autoRefreshToken:false,persistSession:false}})
 const {data:{user},error:authError}=await caller.auth.getUser(token)
 if(authError||!user)return reply(401,{error:'Sesi login tidak valid'})
 if(user.id===targetId)return reply(403,{error:'Tidak boleh menghapus akun sendiri'})
 const {data:gate,error:gateError}=await caller.rpc('hrb_can_delete_auth_user',{p_target:targetId})
 if(gateError){
   if(gateError.code==='PGRST202')return reply(503,{error:'Pasang SQL HRB_FUEL_permanent_user_deletion.sql terlebih dahulu'})
   return reply(gateError.code==='42501'?403:500,{error:'Pemeriksaan kewenangan/histori gagal: '+gateError.message})
 }
 if(!gate||gate.allowed!==true){
   const reasons=Array.isArray(gate?.reasons)?gate.reasons:[]
   return reply(409,{error:'Akun memiliki histori atau dependensi yang harus dipertahankan. Gunakan Arsipkan lalu Pulihkan akun lama. '+reasons.slice(0,6).join('; ')})
 }
 const {data:target, error:findError}=await admin.auth.admin.getUserById(targetId)
 if(findError||!target.user)return reply(404,{error:'Akun Auth tidak ditemukan'})
 if(target.user.email?.trim().toLowerCase()!==email)
   return reply(409,{error:'Email konfirmasi tidak cocok dengan akun Supabase Auth'})
 const hashBytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(email))
 const emailHash=Array.from(new Uint8Array(hashBytes),b=>b.toString(16).padStart(2,'0')).join('')
 const intent=await admin.from('hrb_deleted_user_audit')
  .insert({actor_id:user.id,deleted_user_id:targetId,email_sha256:emailHash,status:'PENDING'})
  .select('id').single()
 if(intent.error||!intent.data)return reply(500,{error:'Audit penghapusan tidak dapat dicatat. Tidak ada akun yang dihapus.'})
 const auditId=intent.data.id
 const result=await admin.auth.admin.deleteUser(targetId)
 if(result.error){
  await admin.from('hrb_deleted_user_audit').update({
   status:'FAILED',error_note:result.error.message.slice(0,450),completed_at:new Date().toISOString()
  }).eq('id',auditId)
  return reply(409,{error:'Supabase Auth menolak penghapusan: '+result.error.message+'. Pastikan tidak ada FK atau file Storage yang masih dimiliki akun ini.'})
 }
 const {error:logError}=await admin.from('hrb_deleted_user_audit').update({
  status:'DELETED',completed_at:new Date().toISOString()
 }).eq('id',auditId)
 if(logError)console.error('AUDIT_FINALIZATION_FAILED',auditId,logError.message)
 console.info('HRB_USER_AUTH_DELETED',{auditId,actorId:user.id,targetId})
 return reply(200,{
  success:true,
  message:'Akun berhasil dihapus dari Supabase Authentication. Email dapat didaftarkan kembali setelah data Auth terhapus sepenuhnya.',
  ...(logError?{warning:'Audit final belum terkonfirmasi. Periksa hrb_deleted_user_audit.'}:{})
 })
})
