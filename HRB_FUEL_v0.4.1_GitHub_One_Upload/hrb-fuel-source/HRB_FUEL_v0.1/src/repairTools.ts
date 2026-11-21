export function errorMessage(e:unknown):string {
 if(typeof e==='object'&&e!==null){const r=e as Record<string,unknown>;const m=[r.message||r.error,r.code?`Kode ${r.code}`:'',r.details,r.hint].filter(x=>typeof x==='string'&&x).join(' • ');if(m)return m;return 'Kesalahan tidak dikenal. Periksa Network → Response.'}
 return typeof e==='string'?e:'Kesalahan tidak dikenal.'
}
export async function functionError(e:unknown):Promise<string>{
 const ctx=typeof e==='object'&&e!==null&&'context' in e?e.context:null;
 if(ctx instanceof Response){try{const b=await ctx.clone().json();return `HTTP ${ctx.status}: ${errorMessage(b)}`}catch{return `HTTP ${ctx.status}: ${errorMessage(e)}`}}
 return errorMessage(e)
}
export function canPrintQr(roles:string[]):boolean{return roles.some(r=>['APP_ADMIN','CENTRAL_LOGISTICS_ADMIN','HEAD_LOGISTICS'].includes(r))}
export function changedFields(payload:Record<string,unknown>,before:Record<string,unknown>):Record<string,unknown>{return Object.fromEntries(Object.entries(payload).filter(([k,v])=>{const old=before[k];return v===null?old!==null&&old!==undefined&&old!=='':typeof v==='number'?old===null||old===undefined||old===''||Number(old)!==v:v!==old}))}
