import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { CustomerAccountError, deleteOwnCustomerAccount, type CustomerAccountDeletionGateway } from './customerAccountDeletion.ts';
import { createCustomerAccountHandler } from './handlers/customer-account.ts';

const owner = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
const input = {action:'delete-account', userId:owner, confirmation:'DELETE_MY_ACCOUNT'};
function gateway(fail?: string) {
  const calls: string[] = [];
  const step = async (name: string) => { calls.push(name); if (fail === name) throw new CustomerAccountError(409,'blocked'); };
  const value: CustomerAccountDeletionGateway = {
    authenticate: async () => { await step('authenticate'); return {id:owner}; },
    assertDeletable: async id => { assert.equal(id,owner); await step('check'); },
    revokeSessions: async () => step('logout'),
    deleteAccount: async id => { assert.equal(id,owner); await step('delete'); },
  };
  return {value,calls};
}
test('deletion only acknowledges verified owned deletion after checks', async () => {
  const g=gateway();
  assert.deepEqual(await deleteOwnCustomerAccount(g.value,'isolated-token',input),{ok:true,userId:owner});
  assert.deepEqual(g.calls,['authenticate','check','logout','delete']);
});
test('missing auth, confirmation, extra privilege fields and foreign owner never delete',async()=>{
  for(const [token,body] of [[undefined,input],['unit',{...input,confirmation:''}],['unit',{...input,role:'admin'}],['unit',{...input,userId:other}]] as const) {
    const g=gateway(); await assert.rejects(deleteOwnCustomerAccount(g.value,token,body));
    assert(!g.calls.includes('delete')); assert(!g.calls.includes('logout'));
  }
});
for(const stage of ['check','logout','delete']) test(`failure at ${stage} cannot report successful deletion`,async()=>{
  const g=gateway(stage); await assert.rejects(deleteOwnCustomerAccount(g.value,'unit',input));
  if(stage==='check') assert(!g.calls.includes('logout'));
  if(stage!=='delete') assert(!g.calls.includes('delete'));
});

async function request(options: {role?:string;count?:number;wallet?:number;ownedStore?:boolean;failQuery?:boolean;deleteError?:boolean}={}) {
  const calls: {method:string;url:URL;body:any}[]=[];
  const user={id:owner,aud:'authenticated',role:'authenticated',email:'unit@example.test',app_metadata:{},user_metadata:{},created_at:new Date().toISOString()};
  const client=createClient('https://unit.supabase.test','isolated-service-key',{
    auth:{persistSession:false,autoRefreshToken:false},
    global:{fetch:async(url,init)=>{
      const u=new URL(String(url)); const method=init?.method || 'GET';
      const body=typeof init?.body==='string' ? JSON.parse(init.body) : null;
      calls.push({method,url:u,body});
      const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
      if(u.pathname==='/auth/v1/user') return json(user);
      if(u.pathname==='/auth/v1/logout') return new Response(null,{status:204});
      if(u.pathname===`/auth/v1/admin/users/${owner}`) {
        if(method==='DELETE') return options.deleteError?json({message:'isolated failure'},500):json(user);
        return json(user);
      }
      if(options.failQuery) return json({message:'isolated database failure'},500);
      if(u.pathname==='/rest/v1/profiles') return json([{id:owner,role:options.role || 'employee',wallet_balance:options.wallet || 0}]);
      if(u.pathname==='/rest/v1/user_roles') return json([]);
      if(u.pathname==='/rest/v1/stores') return new Response(null,{status:200,headers:{'Content-Range':`*/${options.ownedStore ? 1 : 0}`}});
      if(u.pathname==='/rest/v1/orders') return new Response(null,{status:200,headers:{'Content-Range':`*/${options.count || 0}`}});
      throw new Error(`Unexpected isolated request: ${method} ${u.pathname}`);
    }},
  });
  let status=0; let result:any;
  const res:any={setHeader:()=>{},status:(value:number)=>{status=value;return res;},json:(value:any)=>{result=value;return res;},end:()=>res};
  await createCustomerAccountHandler(()=>client)({method:'POST',headers:{authorization:'Bearer isolated-token'},body:input},res);
  return {status,result,calls};
}
test('handler verifies Auth and scopes all reads; performs actual hard-delete protocol',async()=>{
  const {status,result,calls}=await request();
  assert.equal(status,200); assert.equal(result.ok,true);
  const reads=calls.filter(c=>c.url.pathname.startsWith('/rest/v1/'));
  assert(reads.every(c=>c.method==='GET'||c.method==='HEAD'));
  assert.equal(reads.find(c=>c.url.pathname.endsWith('/user_roles'))!.url.searchParams.get('user_id'),`eq.${owner}`);
  assert.equal(reads.find(c=>c.url.pathname.endsWith('/profiles'))!.url.searchParams.get('id'),`eq.${owner}`);
  assert.equal(reads.find(c=>c.url.pathname.endsWith('/orders'))!.url.searchParams.get('customer_id'),`eq.${owner}`);
  const deletion=calls.find(c=>c.method==='DELETE');
  assert.equal(deletion?.url.pathname,`/auth/v1/admin/users/${owner}`);
  assert.deepEqual(deletion?.body,{should_soft_delete:false});
});
for(const options of [{role:'admin'},{role:'courier'},{wallet:1},{count:1},{ownedStore:true},{failQuery:true}]) {
  test(`handler blocks linked, active or ambiguous account: ${JSON.stringify(options)}`,async()=>{
    const {status,result,calls}=await request(options);
    assert(status===409||status===503); assert(!result.ok);
    assert(!calls.some(c=>c.method==='DELETE'||c.url.pathname.endsWith('/logout')));
  });
}
test('Auth delete failure returns error, never a fabricated success',async()=>{
  const {status,result}=await request({deleteError:true}); assert.equal(status,503);assert(!result.ok);
});
