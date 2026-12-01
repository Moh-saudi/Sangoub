import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createClient} from '@supabase/supabase-js';
import {customerProfileError,saveCustomerProfile,type CustomerProfileValues} from './customerProfile.ts';
import {uploadCustomerAvatar} from './customerAvatar.ts';

const owner='00000000-0000-4000-8000-000000000001';
const values:CustomerProfileValues={fullName:'حساب اختبار معزول',email:'new@example.test',phone:'01012345678',
  avatarUrl:null,birthDate:'2000-02-29',gender:'female',hasWhatsApp:false,receiveOffers:false,subscribeNewsletter:true};
function jwt() {return [Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),Buffer.from(JSON.stringify({sub:owner,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url'),Buffer.from('isolated-signature').toString('base64url')].join('.');}
async function fixture(options:{confirmed?:boolean;rows?:number;authError?:boolean}={}) {
  const calls:{path:string;method:string;body:any}[]=[];
  const user={id:owner,email:'old@example.test',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},created_at:new Date().toISOString()};
  const client=createClient('https://unit.supabase.test','isolated-public-key',{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:async(url,init)=>{
    const u=new URL(String(url));const method=init?.method||'GET';
    const body=typeof init?.body==='string'?JSON.parse(init.body):null;
    calls.push({path:u.pathname,method,body});
    const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
    if(u.pathname==='/auth/v1/user') {
      if(method==='PUT') {
        if(options.authError)return json({msg:'isolated preference failure'},400);
        if(options.confirmed)user.email=values.email;
      }
      return json(user);
    }
    if(u.pathname==='/rest/v1/profiles') {
      assert.equal(u.searchParams.get('id'), `eq.${owner}`);
      assert.equal(u.searchParams.has('or'), false);
      return json(method==='PATCH' && options.rows===0?[]:[{id:owner}]);
    }
    throw new Error(`Unexpected isolated request ${u.pathname}`);
  }}});
  const {error}=await client.auth.setSession({access_token:jwt(),refresh_token:'isolated-refresh-token'});
  assert.equal(error,null);
  return {client,calls};
}
test('strict profile validation rejects invalid dates, phone and gender',()=>{
  assert.equal(customerProfileError(values),null);
  for(const changes of [{birthDate:'2001-02-29'},{birthDate:'2999-01-01'},{birthDate:'2026-1-1'},{phone:'0'},{email:'bad'},{gender:'admin'}])
    assert(customerProfileError({...values,...changes}));
});
test('web persists all optional values and only confirmed email',async()=>{
  const {client,calls}=await fixture();
  const result=await saveCustomerProfile(client,values);
  assert.deepEqual(result,{confirmedEmail:'old@example.test',pendingEmail:values.email});
  const auth=calls.find(c=>c.method==='PUT')!.body;
  assert.equal(auth.email,values.email);assert.equal(auth.data.has_whatsapp,false);
  assert.equal(auth.data.receive_offers,false);assert.equal(auth.data.subscribe_newsletter,true);
  assert.equal(auth.data.birth_date,values.birthDate);assert.equal(auth.data.gender,'female');
  assert(!('role' in auth.data));assert(!('app_metadata' in auth));
  const updates=calls.filter(c=>c.method==='PATCH');
  assert(!('email' in updates[0].body));assert.equal(updates[1].body.email,'old@example.test');
});
test('web handles confirmation-disabled email flow using Auth acknowledgement',async()=>{
  const {client}=await fixture({confirmed:true});
  assert.deepEqual(await saveCustomerProfile(client,values),{confirmedEmail:values.email,pendingEmail:null});
});
test('zero updated profile rows never reports success or modifies Auth',async()=>{
  const {client,calls}=await fixture({rows:0});await assert.rejects(saveCustomerProfile(client,values));
  assert(!calls.some(c=>c.method==='PUT'));
});
test('Auth preference failure is surfaced without writing unconfirmed email',async()=>{
  const {client,calls}=await fixture({authError:true});await assert.rejects(saveCustomerProfile(client,values));
  assert.equal(calls.filter(c=>c.method==='PATCH').length,1);
});
test('avatar uses authenticated signed upload and never saves a failed preview',async()=>{
  const {client}=await fixture();
  const file=new Blob(['isolated image fixture'],{type:'image/png'});
  let uploads=0;
  const authorize=async(path:string,body:object)=>{
    assert.equal(path,'/api/user-avatar');assert.deepEqual(body,{contentType:'image/png',size:file.size});
    return {uploadUrl:'https://unit.r2.cloudflarestorage.com/bucket/avatar.png?signature=isolated',publicUrl:'/api/catalog-images?key=avatars%2Funit.png'};
  };
  const result=await uploadCustomerAvatar(client,file,authorize,async(_,init)=>{
    uploads++;assert.equal(init?.method,'PUT');assert.equal(init?.body,file);return new Response(null,{status:200});
  });
  assert.equal(uploads,1);assert(result.startsWith('/api/catalog-images'));
  await assert.rejects(uploadCustomerAvatar(client,file,authorize,async()=>new Response(null,{status:403})));
  await assert.rejects(uploadCustomerAvatar(client,new Blob(['x'],{type:'image/svg+xml'}),authorize));
});
