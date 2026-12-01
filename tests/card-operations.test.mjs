import { errorMessage } from '../src/lib/supabase-errors.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createCardOperations, PENDING_CARD_OPERATION } from '../src/lib/card-operations-client.ts'
import { createRpcAttempt } from '../src/lib/rpc-attempt.ts'
const ADMIN='00000000-0000-4000-8000-000000000001', DEV='00000000-0000-4000-8000-000000000002'
function fixture({failUpload=false,lostCommit=false,failUploadAt=0,failCleanupOnce=false}={}) {
 const calls=[],objects=new Map(),memory=new Map();let receipt,commits=0,uploads=0,cleanups=0
 const pending={getItem:k=>memory.get(k)||null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)}
 const client={rpc:async(name,args)=>{
  calls.push({name,args})
  if(name==='prepare_card_operation') {
   const data=args.p_payload,ids=data.assignees||[null],files=data.files||[{name:'source.txt',size_bytes:1,mime_type:'text/plain'}]
   return {data:{id:'job-1',state:receipt?'committed':'pending',count:ids.length,result:receipt,files:ids.flatMap((_,i)=>files.map((f,j)=>({...f,path:`job-1/${i}/${j}`,copy_index:i,file_index:j,source_bucket:'original',source_path:'old/1'})))}}
  }
  if(name==='commit_card_operation') {commits++;receipt={operation_id:'job-1',tickets:[{id:'new-1',request_id:'req-1',number:'INT26-001'}]};if(lostCommit&&commits===1) return {data:null,error:{message:'network response lost'}};return {data:receipt}}
  if(name==='cancel_card_operation') return {data:receipt?{state:'committed',result:receipt}:{state:'cancelled',paths:[...objects.keys()]}}
 },storage:{from:bucket=>({upload:async(path,file,opts)=>{assert.equal(opts.upsert,false);if(failUpload || ++uploads===failUploadAt) return {error:{message:'failure'}};if(objects.has(path))return {error:{statusCode:409}};objects.set(path,file);return {}},download:async(path)=>bucket==='original'?{data:new Blob(['a'])}:objects.has(path)?{data:objects.get(path)}:{error:{}},remove:async paths=>{if(failCleanupOnce && ++cleanups===1){objects.delete(paths[0]);return {error:{message:'partial delete failure'}}};for(const path of paths)objects.delete(path);return {}}})}}
 return {calls,objects,memory,pending,client,api:createCardOperations(client,pending)}
}
test('Manual creation deduplicates selection; two clicks share one intent, upload each independent file, commit once',async()=>{
 const f=fixture(),attempt=createRpcAttempt(),file=new File(['a'],'a.txt',{type:'text/plain'})
 const [a,b]=await Promise.all([f.api.manual({mode:'internal'},[DEV,ADMIN,DEV],[file],attempt),f.api.manual({mode:'internal'},[ADMIN,DEV],[file],attempt)])
 assert.deepEqual(a,b);assert.deepEqual(f.calls.map(x=>x.name),['prepare_card_operation','commit_card_operation']);assert.deepEqual(f.calls[0].args.p_payload.assignees,[ADMIN,DEV]);assert.equal(f.objects.size,2);assert.equal(f.memory.size,0)
})
test('Storage failure cannot call commit; durable cancellation permits cleanup before a new intent',async()=>{
 const f=fixture({failUpload:true});await assert.rejects(f.api.manual({},[ADMIN],[new File(['a'],'a.txt',{type:'text/plain'})],createRpcAttempt()),/adjuntos/)
 assert.deepEqual(f.calls.map(x=>x.name),['prepare_card_operation']);assert.equal(f.pending.getItem(PENDING_CARD_OPERATION),'job-1')
 await f.api.cancel('job-1');assert.equal(f.memory.size,0)
})
test('Lost commit response preserves intent; retry returns existing receipt without another upload or creation',async()=>{
 const f=fixture({lostCommit:true}),attempt=createRpcAttempt(),file=new File(['a'],'a.txt',{type:'text/plain'})
 await assert.rejects(f.api.manual({},[ADMIN],[file],attempt));assert.equal(f.pending.getItem(PENDING_CARD_OPERATION),'job-1')
 const r=await f.api.manual({},[ADMIN],[file],attempt);assert.equal(r.tickets[0].id,'new-1');assert.equal(f.calls.filter(x=>x.name==='commit_card_operation').length,1);assert.equal(f.objects.size,1)
})
test('Interrupted operation resumes by ID and cancel of committed result never deletes files or tickets',async()=>{
 const f=fixture();f.pending.setItem(PENDING_CARD_OPERATION,'job-1');const r=await f.api.resume('job-1');assert.equal(f.memory.size,0)
 f.pending.setItem(PENDING_CARD_OPERATION,'job-1');assert.deepEqual(await f.api.cancel('job-1'),r);assert.equal(f.memory.size,0)
})
test('Duplicate downloads authorized original evidence into fresh immutable objects before committing',async()=>{
 const f=fixture();await f.api.duplicate('source',createRpcAttempt());assert.equal(f.objects.size,1);assert.equal(await [...f.objects.values()][0].text(),'a');assert.equal(f.calls[0].args.p_payload.source_id,'source')
})

test('Partial upload and failed cleanup keep the pending intent; retry removes only cancelled staging',async()=>{
 const f=fixture({failUploadAt:3,failCleanupOnce:true}),file=new File(['a'],'a.txt',{type:'text/plain'})
 await assert.rejects(f.api.manual({},[ADMIN,DEV,'00000000-0000-4000-8000-000000000003'],[file],createRpcAttempt()),/adjuntos/)
 assert.equal(f.objects.size,2);assert.equal(f.calls.filter(c=>c.name==='commit_card_operation').length,0)
 await assert.rejects(f.api.cancel('job-1'),/Falta limpiar/)
 assert.equal(f.objects.size,1)
 assert.equal(f.pending.getItem(PENDING_CARD_OPERATION),'job-1')
 assert.equal(f.calls.at(-1).name,'cancel_card_operation')
 await f.api.cancel('job-1');assert.equal(f.objects.size,0);assert.equal(f.pending.getItem(PENDING_CARD_OPERATION),null)
 assert.equal(f.calls.filter(c=>c.name==='commit_card_operation').length,0)
})

test('Catalog drift explains the missing classification without exposing unrecognized server details',()=>{
 for(const label of ['Estudio','Código','Producto','Subproducto','Subproducto solicitado','Área','Subárea','Tipo','Contenedor técnico','Feature']){
  const message=errorMessage({code:'22023',message:`Copy classification unavailable: ${label}`})
  assert.ok(message.includes(label));assert.match(message,/No se puede duplicar/)
 }
 assert.doesNotMatch(errorMessage({code:'22023',message:'Copy classification unavailable: private-token-secret'}),/private-token-secret/)
})
