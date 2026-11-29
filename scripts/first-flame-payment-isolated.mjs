// Synthetic payments only. Real SDK signature verification, actual staged handler,
// loopback PostgREST + reader. Provider retrieval is deliberately in-memory.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes,createRequire} from 'node:module';
import {claimReceipt} from '../launch-backend-staging/stripe-live-webhook/receipt-lease.mjs';
import {paymentBoundary,subscriptionConflict} from '../launch-backend-staging/stripe-live-webhook/payment-boundary.mjs';
import {retryMembershipRevision} from '../launch-backend-staging/stripe-live-webhook/revision-retry.mjs';
import {billingEnvironment} from '../launch-backend-staging/membership-atomic/billing-environment.mjs';
const origin=new URL(process.env.API_URL);
assert.equal(origin.protocol,'http:');
assert(['127.0.0.1','localhost'].includes(origin.hostname));
const base=origin.origin;
const anon=process.env.ANON_KEY||process.env.PUBLISHABLE_KEY,service=process.env.SERVICE_ROLE_KEY||process.env.SECRET_KEY;
assert(anon&&service&&anon!==service);
const StripeSDK=createRequire(import.meta.url)(process.env.NBJB_FIXTURE_STRIPE_MODULE);
const sdk=new StripeSDK('sk_test_fixture_offline',{httpClient:{getClientName:()=> 'disabled',makeRequest:async()=>{throw Error('Stripe network forbidden')}}});
const secret='whsec_fixture_first_flame_only';
const nativeFetch=globalThis.fetch;
globalThis.fetch=async (input,opts)=>{
 const target=new URL(typeof input==='string'||input instanceof URL?input:input.url);
 assert.equal(target.origin,base,'nonloopback network forbidden');
 return nativeFetch(input,{...opts,redirect:'error'});
};
async function api(path,{key=service,token=key,method='GET',body,prefer}={}){
 const target=new URL(path,base);assert.equal(target.origin,base);
 return fetch(target,{method,headers:{apikey:key,Authorization:'Bearer '+token,...(body===undefined?{}:{'Content-Type':'application/json'}),...(prefer?{Prefer:prefer}:{})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
}
async function ok(r,label){assert(r.ok,label+' HTTP '+r.status);return r}
async function json(r,label){return (await ok(r,label)).json()}
const suffix=randomBytes(6).toString('hex'),password=randomBytes(24).toString('hex')+'Aa1!';
async function identity(name){
 const email='synthetic-pay-'+name+'-'+suffix+'@example.com';
 const u=await json(await api('/auth/v1/admin/users',{method:'POST',body:{email,password,email_confirm:true}}),'local synthetic account');
 const s=await json(await api('/auth/v1/token?grant_type=password',{key:anon,method:'POST',body:{email,password}}),'local synthetic session');
 assert.equal(s.user.id,u.id);return {id:u.id,token:s.access_token};
}
// Minimal Supabase query adapter: every read/write is real disposable PostgREST.
const allowed=new Set(['membership_entitlements','stripe_webhook_events']);
const admin={from(table){
 assert(allowed.has(table),'unexpected table');
 let method='GET',body,columns='*';const params=new URLSearchParams();
 const q={select(c){columns=c;return q},eq(k,v){params.append(k,'eq.'+String(v));return q},update(v){method='PATCH';body=v;return q},
 async insert(v){const r=await api('/rest/v1/'+table,{method:'POST',body:v});return r.ok?{error:null}:{error:await r.json().catch(()=>({code:'fixture_error'}))}},
 async maybeSingle(){params.set('select',columns);const r=await api('/rest/v1/'+table+'?'+params,{method,body,prefer:method==='PATCH'?'return=representation':undefined});if(!r.ok)return {data:null,error:await r.json().catch(()=>({code:'fixture_error'}))};const rows=await r.json();if(rows.length>1)return {data:null,error:{code:'multiple_rows'}};return {data:rows[0]??null,error:null}},
 then(resolve,reject){return q.maybeSingle().then(resolve,reject)}
 };return q;
}};
const a=await identity('a'),b=await identity('b');
assert.notEqual(a.id,b.id);
const customer='cus_fixture',sid='sub_fixture',offer='flamewalker_plus_monthly';
const now=Math.floor(Date.now()/1000),end=now+86400,newEnd=end+30*86400;
function snapshot({paid=true,periodEnd=end,status='active',cancel=false}={}){
 return {id:sid,livemode:false,customer,status,metadata:{nbjb_user_id:a.id,nbjb_offer:offer,nbjb_environment:'qa'},items:{data:[{id:'si_fixture',price:{lookup_key:offer},current_period_start:now-60,current_period_end:periodEnd}]},created:now-60,latest_invoice:{livemode:false,status:paid?'paid':'open',lines:{data:[{subscription_item:'si_fixture',period:{end:periodEnd}}]}},cancel_at_period_end:cancel};
}
let sub=snapshot(),retrievals=0;
const provider={webhooks:sdk.webhooks,accounts:{retrieveCurrent:async()=>({id:'acct_fixture'})},subscriptions:{retrieve:async id=>{assert.equal(id,sid);retrievals++;return structuredClone(sub)}}};
function Stripe(){return provider}
// Preserve the existing guard; provide a synthetic environment map, not a hosted connection.
const env={SUPABASE_URL:'https://fgpkejlmpfkxgpktgdzm.supabase.co',NBJB_MEMBERSHIP_MODE:'qa',NBJB_MEMBERSHIP_QA_USER_IDS:a.id+','+b.id,NBJB_MEMBERSHIP_QA_STRIPE_SECRET_KEY:'sk_test_fixture_offline',NBJB_MEMBERSHIP_QA_STRIPE_WEBHOOK_SECRET:secret,NBJB_MEMBERSHIP_QA_STRIPE_ACCOUNT:'acct_fixture',NBJB_MEMBERSHIP_QA_SITE_URL:'http://localhost:3000'};
assert.equal(billingEnvironment(k=>k==='SUPABASE_URL'?base:env[k]),null,'real guard must reject loopback deployment');
const raw=readFileSync(new URL('../launch-backend-staging/stripe-live-webhook/index.ts',import.meta.url),'utf8');
const src=raw.replace(/^import .*;\s*$/gm,'').replace('export default {','return {');
const transformed=stripTypeScriptTypes('function fixtureFactory(){\n'+src+'\n}',{mode:'transform'});
const bindings={withSupabase:(_,fn)=>fn,Stripe,claimReceipt,paymentBoundary,subscriptionConflict,retryMembershipRevision,billingEnvironment,Deno:{env:{get:k=>env[k]}}};
const handler=new Function(...Object.keys(bindings),transformed+'\nreturn fixtureFactory();')(...Object.values(bindings));
async function deliver(id,type,{live=false,signed=true,payment='paid'}={}){
 const object=type.startsWith('checkout.')?{id:'cs_fixture',mode:'subscription',payment_status:payment,subscription:sid,client_reference_id:a.id,metadata:{nbjb_environment:'qa'}}:type.startsWith('invoice.')?{id:'in_fixture',subscription:sid}:{id:sid,metadata:{nbjb_user_id:a.id}};
 const payload=JSON.stringify({id,object:'event',type,livemode:live,created:now,data:{object}});
 const signature=signed?sdk.webhooks.generateTestHeaderString({payload,secret}):'invalid';
 return handler.fetch(new Request('http://localhost/fixture-webhook',{method:'POST',body:payload,headers:{'stripe-signature':signature}}),{supabaseAdmin:admin});
}
async function member(who=a){const rows=await json(await api('/rest/v1/membership_entitlements?select=*&user_id=eq.'+who.id),'local entitlement');assert.equal(rows.length,1);return rows[0]}
async function receipt(id){return json(await api('/rest/v1/stripe_webhook_events?select=status,livemode&event_id=eq.'+id),'local receipt')}
async function reader(who,expected){const r=await api('/functions/v1/read-flamewalker-lesson',{key:anon,token:who.token,method:'POST',body:{slug:'fixture-first-flame'}});assert.equal(r.status,expected);const j=await r.json();assert.equal(Boolean(j.lesson),expected===200);}
let stage='initial';
try{
 const initial=await member();assert.equal(initial.tier,'free_member');
 stage='invalid signature and wrong mode';
 assert.equal((await deliver('evt_bad','invoice.paid',{signed:false})).status,400);
 assert.equal((await deliver('evt_wrong','invoice.paid',{live:true})).status,400);
 assert.deepEqual(await receipt('evt_bad'),[]);assert.deepEqual(await receipt('evt_wrong'),[]);
 assert.equal((await member()).membership_revision,initial.membership_revision);
 console.log('PAY-BOUNDARY PASS invalid signature and wrong-mode signed event rejected without receipt or entitlement mutation');
 stage='unpaid checkout';
 assert.equal((await deliver('evt_unpaid','checkout.session.completed',{payment:'unpaid'})).status,200);
 assert.deepEqual(await receipt('evt_unpaid'),[{status:'ignored',livemode:false}]);
 assert.equal((await member()).tier,'free_member');await reader(a,403);
 console.log('PAY-UNPAID PASS signed unpaid checkout ignored; actual reader denied');
 stage='paid checkout';
 assert.equal((await deliver('evt_paid','checkout.session.completed')).status,200);
 assert.deepEqual(await receipt('evt_paid'),[{status:'processed',livemode:false}]);
 const paid=await member();assert.equal(paid.tier,'paid_member');assert.equal(Date.parse(paid.valid_until),end*1000);
 await reader(a,200);await reader(b,403);assert.equal((await member(b)).tier,'free_member');
 console.log('PAY-GRANT PASS signed synthetic paid checkout -> real local receipt/entitlement -> actual protected reader; other account denied');
 stage='duplicate delivery';
 const before=retrievals;
 assert.equal((await deliver('evt_paid','checkout.session.completed')).status,200);
 assert.equal((await member()).membership_revision,paid.membership_revision);assert.equal(retrievals,before);
 console.log('PAY-DUPLICATE PASS repeated signed event did not change revision or retrieve provider snapshot');
 stage='unpaid renewal';
 sub=snapshot({paid:false,periodEnd:newEnd,status:'past_due'});
 assert.equal((await deliver('evt_failed','invoice.payment_failed')).status,200);
 const failed=await member();assert.equal(failed.status,'past_due');assert.equal(Date.parse(failed.valid_until),end*1000);await reader(a,200);
 console.log('PAY-RENEWAL-FAILED PASS unpaid renewal did not extend paid-through access');
 stage='paid renewal and scheduled cancellation';
 sub=snapshot({paid:true,periodEnd:newEnd,cancel:true});
 assert.equal((await deliver('evt_renew','invoice.paid')).status,200);
 const renewed=await member();assert.equal(renewed.tier,'paid_member');assert.equal(Date.parse(renewed.valid_until),newEnd*1000);assert.equal(renewed.cancel_at_period_end,true);await reader(a,200);
 console.log('PAY-RENEWAL-PAID PASS signed renewal extended paid-through and scheduled cancellation retained access');
 stage='terminal cancellation';
 sub=snapshot({status:'canceled',periodEnd:newEnd});
 assert.equal((await deliver('evt_cancel','customer.subscription.deleted')).status,200);
 assert.equal((await member()).tier,'free_member');await reader(a,403);await reader(b,403);
 assert.deepEqual(await receipt('evt_cancel'),[{status:'processed',livemode:false}]);
 console.log('PAY-CANCEL PASS terminal signed event revoked premium access; actual reader denied');
 console.log('PAYMENT FIXTURE COMPLETE: real local database and reader, Stripe retrieval simulated; no Stripe API or money movement');
}catch(e){console.error('PAYMENT FAIL '+stage+' '+(e instanceof assert.AssertionError?'assertion did not meet expected result':'fixture prerequisite failed'));process.exitCode=1;}
