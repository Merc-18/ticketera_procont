// UI transport fixtures only. Atomicity/role enforcement is tested in real local PostgreSQL.
import { randomUUID } from 'node:crypto'
export async function installCardOperationFixtures(page, origin, log = []) {
 const plans=new Map(),keys=new Map();page.cardRequests=[];page.cardUploadFailures=0
 const json=(r,data,status=200)=>r.fulfill({status,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify(data)})
 await page.route(`${origin}/rest/v1/rpc/prepare_card_operation`,r=>{
  const args=r.request().postDataJSON();log.push({name:'prepare_card_operation',args});page.cardRequests.push({name:'prepare_card_operation',args})
  if(keys.has(args.p_idempotency_key))return json(r,plans.get(keys.get(args.p_idempotency_key)))
  const p=args.p_payload,id=randomUUID(),count=p.assignees?.length??1
  const plan={id,state:'pending',count,files:Array.from({length:count},(_,i)=>(p.files??[]).map((f,j)=>({...f,path:`${id}/${randomUUID()}`,copy_index:i,file_index:j}))).flat(),command:p}
  plans.set(id,plan);keys.set(args.p_idempotency_key,id);return json(r,plan)
 })
 await page.route(`${origin}/rest/v1/rpc/commit_card_operation`,r=>{
  const args=r.request().postDataJSON();log.push({name:'commit_card_operation',args});page.cardRequests.push({name:'commit_card_operation',args})
  const plan=plans.get(args.p_operation_id);if(!plan)return json(r,{message:'unavailable',code:'42501'},403)
  plan.state='committed';plan.result??={operation_id:plan.id,tickets:Array.from({length:plan.count},(_,i)=>({id:randomUUID(),request_id:randomUUID(),number:`${plan.command.data?.mode==='client'?'REQ':'INT'}26-${9990+i}`}))}
  return json(r,plan.result)
 })
 await page.route(`${origin}/rest/v1/rpc/cancel_card_operation`,r=>{
  const args=r.request().postDataJSON(),plan=plans.get(args.p_operation_id);if(!plan)return json(r,{state:'cancelled',paths:[]})
  if(plan.state==='committed')return json(r,{state:plan.state,result:plan.result});plan.state='cancelled';return json(r,{state:'cancelled',paths:plan.files.map(f=>f.path)})
 })
 await page.route(`${origin}/storage/v1/object/card-operation-files/**`,r=>{
  if(r.request().method()==='POST'){
   if(page.cardUploadFailures-->0)return json(r,{message:'Storage fixture failure'},500)
   page.uploads?.push(new URL(r.request().url()).pathname)
   return json(r,{Key:new URL(r.request().url()).pathname})
  }
  return json(r,{message:'not uploaded'},404)
 })
}
