import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
const safeOrigin=value=>{
  const u=new URL(value);
  assert.equal(u.protocol,'http:');
  assert(['127.0.0.1','localhost'].includes(u.hostname));
  assert(!u.username&&!u.password);
  return u.origin;
};
const base=safeOrigin(process.env.API_URL);
const mail=safeOrigin(process.env.MAILPIT_URL||process.env.INBUCKET_URL||'http://127.0.0.1:54324');
const anon=process.env.ANON_KEY||process.env.PUBLISHABLE_KEY;
const service=process.env.SERVICE_ROLE_KEY||process.env.SECRET_KEY;
assert(anon&&service&&anon!==service,'local fixture keys required');
const pass=randomBytes(24).toString('hex')+'Aa1!';
const newPass=randomBytes(24).toString('hex')+'Aa1!';
const suffix=randomBytes(6).toString('hex');
const aEmail='first-flame-a-'+suffix+'@example.com',bEmail='first-flame-b-'+suffix+'@example.com';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let currentCase='setup';
const mark=(id,scope)=>console.log(id+' PASS '+scope);
async function api(path,{key=anon,token=key,method='GET',body,prefer}={}){
 const target=new URL(path,base);
 assert.equal(target.origin,base);
 const headers={apikey:key,Authorization:'Bearer '+token};
 if(body!==undefined) headers['Content-Type']='application/json';
 if(prefer) headers.Prefer=prefer;
 return fetch(target,{method,headers,body:body===undefined?undefined:JSON.stringify(body),redirect:'manual',signal:AbortSignal.timeout(15000)});
}
async function ok(r,label){assert(r.ok,label+' HTTP '+r.status);return r;}
async function json(r,label){return (await ok(r,label)).json();}
async function signIn(email,password=pass){return json(await api('/auth/v1/token?grant_type=password',{method:'POST',body:{email,password}}),'local password login');}
async function mailLink(email,previous=new Set()){
 for(let n=0;n<30;n++){
   const r=await fetch(mail+'/api/v1/search?query='+encodeURIComponent('to:'+email),{redirect:'error',signal:AbortSignal.timeout(5000)});
   const messages=(await json(r,'local mail list')).messages||[];
   for(const m of messages){
     if(previous.has(m.ID))continue;
     const d=await json(await fetch(mail+'/api/v1/message/'+encodeURIComponent(m.ID),{redirect:'error',signal:AbortSignal.timeout(5000)}),'local message');
     if(!d.To?.some(x=>x.Address===email))continue;
     const html=String(d.HTML||'')+' '+String(d.Text||'');
     const raw=html.match(/https?:\/\/[^\s"'<>]+\/auth\/v1\/verify\?[^\s"'<>]+/)?.[0];
     if(!raw)continue;
     const u=new URL(raw.replace(/&amp;/g,'&'));
     assert.equal(safeOrigin(u.href),base);
     return {url:u.href,id:m.ID};
   }
   await pause(1000);
 }
 throw Error('local captured verification link unavailable');
}
async function verify(link){
 const u=new URL(link);
 assert.equal(safeOrigin(u.href),base);
 assert.equal(u.pathname,'/auth/v1/verify');
 return fetch(u,{redirect:'manual',signal:AbortSignal.timeout(10000)});
}
function verifyRedirect(r){
 assert([302,303,307,308].includes(r.status),'expected local Auth redirect');
 const u=new URL(r.headers.get('location'));
 safeOrigin(u.href);
 const fragment=new URLSearchParams(u.hash.slice(1));
 assert(!fragment.has('error')&&!u.searchParams.has('error'),'verification returned error');
 return fragment;
}
async function signup(email){
 const res=await json(await api('/auth/v1/signup',{method:'POST',body:{email,password:pass}}),'local signup');
 assert(!res.access_token,'email confirmation must be required');
 const before=await api('/auth/v1/token?grant_type=password',{method:'POST',body:{email,password:pass}});
 assert(!before.ok,'unconfirmed sign-in must fail');
 const msg=await mailLink(email);
 verifyRedirect(await verify(msg.url));
 const session=await signIn(email);
 assert(session.user?.id&&session.access_token);
 return {id:session.user.id,token:session.access_token,refresh:session.refresh_token,mailId:msg.id};
}
async function rows(table,token,query='select=*'){
 return json(await api('/rest/v1/'+table+'?'+query,{token}),'owned row read');
}
const reader=(token,slug='fixture-first-flame')=>api('/functions/v1/read-flamewalker-lesson',{token,method:'POST',body:{slug}});
async function deny(r,label){
 assert([401,403,404].includes(r.status),label+' HTTP '+r.status);
 const d=await r.json().catch(()=>({}));
 assert(!d.lesson&&!d.content,label+' leaked fixture content');
}
try{
 currentCase='P02/P03/P04/P08';
 const a=await signup(aEmail),b=await signup(bEmail);
 assert.notEqual(a.id,b.id);
 for(const x of [a,b]){
   const user=await json(await api('/auth/v1/user',{token:x.token}),'server user verification');
   assert.equal(user.id,x.id);
   const ent=await rows('membership_entitlements',x.token,'select=user_id,tier,status');
   assert.deepEqual(ent,[{user_id:x.id,tier:'free_member',status:'active'}]);
 }
 // Duplicate attempt must not create another identity or give an authenticated session.
 const dup=await api('/auth/v1/signup',{method:'POST',body:{email:aEmail,password:pass}});
 assert([200,400,422,429].includes(dup.status),'unexpected duplicate response');
 const dupBody=await dup.json().catch(()=>({}));
 assert(!dupBody.access_token,'duplicate signup returned session');
 assert.equal((await signIn(aEmail)).user.id,a.id);
 mark('P08','two confirmed local identities, captured mail, duplicate did not authenticate or replace A');
 mark('P02-P04','local setup prerequisites verified; historical accepted A not repeated in production');
 currentCase='P09';
 for(const table of ['profiles','member_path_state','member_preferences','member_continue_state','membership_entitlements']){
   const own=await rows(table,b.token,'select=user_id');
   assert.deepEqual(own,[{user_id:b.id}],table+' own row');
   assert.deepEqual(await rows(table,b.token,'select=user_id&user_id=eq.'+a.id),[],table+' cross-owner read');
 }
 await ok(await api('/rest/v1/learning_progress',{token:a.token,method:'POST',body:{user_id:a.id,content_kind:'lesson',content_slug:'fixture-first-flame',progress_percent:10}}),'A fixture progress');
 assert.deepEqual(await rows('learning_progress',b.token,'select=user_id&user_id=eq.'+a.id),[]);
 const cross=await api('/rest/v1/profiles?user_id=eq.'+a.id,{token:b.token,method:'PATCH',body:{display_name:'forbidden fixture'},prefer:'return=representation'});
 if(cross.ok)assert.deepEqual(await cross.json(),[]);
 const ownA=await rows('profiles',a.token,'select=display_name');
 assert.equal(ownA[0].display_name,null);
 const promote=await api('/rest/v1/membership_entitlements?user_id=eq.'+b.id,{token:b.token,method:'PATCH',body:{tier:'paid_member'},prefer:'return=representation'});
 assert(!promote.ok,'member self-promotion must be denied');
 mark('P09','real local user-token owner isolation, cross-owner write denied, self-promotion denied');
 currentCase='P10';
 await deny(await reader(b.token),'ordinary Free token');
 await deny(await reader('invalid.fixture.token'),'invalid JWT');
 const raw=await api('/rest/v1/flamewalker_premium_lessons?select=*',{token:b.token});
 assert(!raw.ok,'raw private table must be denied');
 mark('P10','actual local Free JWT and invalid JWT protected reader denial');
 currentCase='P10-lifecycle';
 const patch=async fields=>ok(await api('/rest/v1/membership_entitlements?user_id=eq.'+a.id,{key:service,method:'PATCH',body:fields}),'synthetic entitlement transition');
 const now=Date.now();
 await patch({tier:'paid_member',status:'active',source:'fixture_only',provider:'stripe',valid_from:new Date(now-86400000).toISOString(),valid_until:new Date(now+86400000).toISOString(),cancel_at_period_end:true});
 const paid=await reader(a.token);
 assert.equal(paid.status,200,'eligible fixture reader status');
 assert.match(paid.headers.get('cache-control')||'',/no-store/);
 assert.equal((await paid.json()).lesson.slug,'fixture-first-flame');
 await deny(await reader(a.token,'fixture-held'),'held fixture');
 await deny(await reader(b.token),'other Free account');
 await patch({valid_until:new Date(now-1000).toISOString()});
 await deny(await reader(a.token),'expired paid-through fixture');
 await patch({status:'revoked',valid_until:new Date(now+86400000).toISOString()});
 await deny(await reader(a.token),'revoked fixture');
 mark('P10-lifecycle','actual reader permits paid-through, denies expiry/revocation/held; synthetic DB state only, no payment or webhook');
 currentCase='P11';
 await ok(await api('/auth/v1/recover',{method:'POST',body:{email:bEmail}}),'local recovery request');
 const reset=await mailLink(bEmail,new Set([b.mailId]));
 const frag=verifyRedirect(await verify(reset.url));
 const resetToken=frag.get('access_token');
 assert(resetToken,'recovery token not returned');
 await ok(await api('/auth/v1/user',{token:resetToken,method:'PUT',body:{password:newPass}}),'local password update');
 const old=await api('/auth/v1/token?grant_type=password',{method:'POST',body:{email:bEmail,password:pass}});
 assert(!old.ok,'old password still authenticates');
 assert.equal((await signIn(bEmail,newPass)).user.id,b.id);
 const replay=await verify(reset.url);
 if([302,303,307,308].includes(replay.status)){
   const u=new URL(replay.headers.get('location'));safeOrigin(u.href);
   const f=new URLSearchParams(u.hash.slice(1));
   assert(!f.get('access_token')&&(f.has('error')||u.searchParams.has('error')),'replayed recovery link accepted');
 }else assert([400,401,403,422].includes(replay.status),'unexpected replay response');
 mark('P11','actual local recovery, old password denied, recovery link replay denied; expiry timer not exercised');
 currentCase='P14';
 const latest=await signIn(bEmail,newPass);
 await ok(await api('/auth/v1/logout?scope=global',{token:latest.access_token,method:'POST'}),'local signout');
 const refresh=await api('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:latest.refresh_token}});
 assert(!refresh.ok,'revoked refresh token accepted');
 mark('P14','local refresh session revocation; access JWT may remain valid until expiry');
 console.log('PASS residual local provider assertions; no hosted customer, mail, payment or deployment');
}catch(e){console.error('BLOCKED OR FAIL '+currentCase+' '+(e instanceof assert.AssertionError?'assertion did not meet expected result': 'provider or fixture prerequisite failed'));process.exitCode=1;}
