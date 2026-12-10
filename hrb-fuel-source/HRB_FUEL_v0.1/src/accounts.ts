import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib'

/**
 * Beberapa akun (driver / atasan) dalam satu HP.
 * Yang disimpan di perangkat ini: id, email, nama, refresh token (berputar tiap diperbarui).
 * Akun admin/staf TIDAK disimpan.
 */
export type SavedAccount={id:string;email:string;name:string;role:string;token:string}
const KEY='hrb_fast_accounts_v1'

export function listAccounts():SavedAccount[]{
 try{const v=JSON.parse(localStorage.getItem(KEY)||'[]');return Array.isArray(v)?v.filter(x=>x&&x.id&&x.token):[]}catch{return[]}
}
function write(a:SavedAccount[]){try{localStorage.setItem(KEY,JSON.stringify(a))}catch{/* diblokir */}}

export function rememberAccount(s:Session,name:string,role:string){
 const rest=listAccounts().filter(a=>a.id!==s.user.id)
 write([...rest,{id:s.user.id,email:s.user.email||'',name,role,token:s.refresh_token}])
}
/** Perbarui token hanya bila akun ini sudah tersimpan. */
export function refreshToken(s:Session){
 const all=listAccounts();const i=all.findIndex(a=>a.id===s.user.id)
 if(i<0||all[i].token===s.refresh_token)return
 all[i]={...all[i],token:s.refresh_token};write(all)
}
export function forgetAccount(id:string){write(listAccounts().filter(a=>a.id!==id))}

/** Pindah ke akun tersimpan. Mengembalikan pesan galat, atau null bila berhasil. */
export async function switchAccount(id:string):Promise<string|null>{
 const a=listAccounts().find(x=>x.id===id)
 if(!supabase||!a)return 'Akun tidak ditemukan.'
 const {error}=await supabase.auth.refreshSession({refresh_token:a.token})
 if(error){forgetAccount(id);return 'Sesi '+(a.name||a.email)+' sudah kedaluwarsa. Masuk ulang dengan password.'}
 return null
}
