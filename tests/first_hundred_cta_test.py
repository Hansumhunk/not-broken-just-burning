"""Exact public pages, intercepted browser, synthetic capture stub; no external transport."""
import os, json, re, mimetypes
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
ORIGIN='https://notbrokenjustburning.com'
KEY='phc_first_hundred_synthetic_only'
STUB="""(() => {
 Object.defineProperty(navigator,'globalPrivacyControl',{get:()=>false,configurable:true});
 Object.defineProperty(navigator,'doNotTrack',{get:()=>'0',configurable:true});
 window.posthog={__SV:1,init(key,options){this.key=key;this.options=options;},
 capture(name,props){if(!this.options)return;const e=this.options.before_send({event:name,properties:{...props,token:this.key,$cookieless_mode:true,distinct_id:'$posthog_cookieless',$raw_user_agent:navigator.userAgent,$current_url:location.href}});
 if(e)console.log('QA_CAPTURE '+JSON.stringify({event:e.event,placement:e.properties.placement,profile:e.properties.$process_person_profile,keys:Object.keys(props)}));}};
 window.NBJBAuth={ready:Promise.resolve(),user:null,refresh:async()=>({user:null}),onChange(fn){fn({user:null});return ()=>{};}};
})();"""
def test(browser,width,height):
    ctx=browser.new_context(viewport={'width':width,'height':height},service_workers='block',reduced_motion='reduce')
    ctx.add_init_script(STUB)
    events=[]
    def route(r):
        u=urlsplit(r.request.url)
        if u.scheme!='https' or u.hostname!='notbrokenjustburning.com':return r.abort()
        path=(ROOT/(u.path.lstrip('/') or 'index.html')).resolve()
        if ROOT not in path.parents or not path.is_file():return r.fulfill(status=404,body='fixture not found')
        if path.name=='nbjb-auth.js':return r.fulfill(status=200,content_type='application/javascript',body='/* synthetic auth fixture installed */')
        data=path.read_bytes()
        if path==ROOT/'js/main.js':
            data,n=re.subn(rb'phc_[A-Za-z0-9]+',KEY.encode(),data)
            assert n==1
        return r.fulfill(status=200,content_type=mimetypes.guess_type(str(path))[0] or 'application/octet-stream',body=data)
    ctx.route('**/*',route)
    page=ctx.new_page()
    page.on('console',lambda m: events.append(json.loads(m.text[11:])) if m.text.startswith('QA_CAPTURE ') else None)
    def visit(path):
        page.goto(ORIGIN+'/'+path,wait_until='domcontentloaded')
    def click(selector,target,n=0,placement=None):
        before=len(events)
        link=page.locator(selector).nth(n)
        link.scroll_into_view_if_needed()
        link.click()
        page.wait_for_url('**/'+target)
        page.wait_for_timeout(150)
        got=events[before:]
        if placement:
            assert got==[{'event':'nbjb_free_membership_cta_clicked','placement':placement,'profile':False,'keys':['placement']}],(placement,got)
        else: assert got==[],('unexpected CTA',got)
    visit('index.html')
    click('#first-seven-days a[href="first-seven-days.html"]','first-seven-days.html')
    click('a.fsd-secondary[href="join.html"]','join.html')
    print(f'PASS {width} public homepage -> First Seven Days -> Join; no FSD capture',flush=True)
    for placement in ('home_hero','home_lessons'):
        visit('index.html')
        click('a[data-growth-cta="'+placement+'"]','join.html',placement=placement)
        print(f'PASS {width} {placement} one sanitized capture',flush=True)
    for n in (0,1):
        visit('join.html')
        assert page.locator('a[data-growth-cta="join_signup"]').count()==2
        click('a[data-growth-cta="join_signup"]','member-auth.html',n,placement='join_signup')
        assert page.locator('#sign-up-form').is_visible()
        print(f'PASS {width} join_signup physical link {n+1} one sanitized capture; registration form visible',flush=True)
    visit('join.html')
    click('a[href="flamewalker-plus.html"]','flamewalker-plus.html')
    before=len(events)
    page.locator('a[href="member-store.html"]').click()
    page.wait_for_url('**/member-auth.html?next=member-store.html')
    assert len(events)==before
    assert page.locator('#sign-in-form').is_visible()
    print(f'PASS {width} optional Plus -> protected store -> sign-in return route',flush=True)
    # Test GPC with a separate context; no real analytics calls permitted by route.
    ctx.close()
    ctx=browser.new_context(viewport={'width':width,'height':height},service_workers='block')
    ctx.route('**/*',route)
    ctx.add_init_script(STUB.replace('get:()=>false,configurable:true','get:()=>true,configurable:true'))
    page=ctx.new_page()
    page.goto(ORIGIN+'/index.html',wait_until='domcontentloaded')
    assert page.evaluate('window.posthog.options === undefined')
    print(f'PASS {width} GPC prevents initialization',flush=True)
    ctx.close()

def authenticated(browser,width,height):
    import ast
    prior=ast.parse((ROOT/'tests/first_flame_member_browser_test.py').read_text())
    fixture=next(ast.literal_eval(n.value) for n in prior.body if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='AUTH_FIXTURE' for t in n.targets))
    adapter="""window.NBJBAuth.signIn=async()=>{sessionStorage.setItem('qa-fixture-user','synthetic-first-hundred');return {error:null}};
    window.NBJBAuth.client.functions={invoke:async(name,args)=>{if(name!=='read-flamewalker-lesson'||args?.body?.action!=='catalog')throw Error('fixture refuses provider operation');return {data:{lessons:Array.from({length:44},()=>({status:'published'}))},error:null}}};"""
    ctx=browser.new_context(viewport={'width':width,'height':height},service_workers='block',reduced_motion='reduce')
    ctx.add_init_script(STUB+fixture+adapter)
    def route(r):
        u=urlsplit(r.request.url)
        if u.scheme!='https' or u.hostname!='notbrokenjustburning.com':return r.abort()
        path=(ROOT/(u.path.lstrip('/') or 'index.html')).resolve()
        if ROOT not in path.parents or not path.is_file():return r.fulfill(status=404,body='fixture not found')
        if path.name=='nbjb-auth.js':return r.fulfill(status=200,content_type='application/javascript',body='/* synthetic auth fixture installed */')
        data=path.read_bytes()
        if path==ROOT/'js/main.js':
            data,n=re.subn(rb'phc_[A-Za-z0-9]+',KEY.encode(),data)
            assert n==1
        return r.fulfill(status=200,content_type=mimetypes.guess_type(str(path))[0] or 'application/octet-stream',body=data)
    ctx.route('**/*',route)
    page=ctx.new_page()
    page.goto(ORIGIN+'/flamewalker-plus.html',wait_until='domcontentloaded')
    page.locator('a[href="member-store.html"]').click()
    page.wait_for_url('**/member-auth.html?next=member-store.html')
    page.locator('#sign-in-email').fill('synthetic@example.invalid')
    page.locator('#sign-in-password').fill('fixture-only-not-a-password')
    page.locator('#sign-in-form button[type="submit"]').click()
    page.wait_for_url('**/member-store.html')
    page.locator('body[data-member-access="granted"]').wait_for()
    page.locator('#member-billing-purchase').wait_for(state='visible')
    assert page.locator('[data-live-billing-offer]').count()==2
    assert page.locator('[data-member-tier-label]').first.inner_text()=='Flamewalker'
    assert page.locator('[data-membership-paid-overview]').is_hidden()
    print(f'PASS {width} synthetic sign-in -> exact membership return; free tier and both optional offers visible; no checkout invoked',flush=True)
    ctx.close()


def residual(browser,width,height):
    ctx=browser.new_context(viewport={'width':width,'height':height},service_workers='block',reduced_motion='reduce')
    ctx.add_init_script(STUB)
    def route(r):
        u=urlsplit(r.request.url)
        if u.scheme!='https' or u.hostname!='notbrokenjustburning.com':return r.abort()
        path=(ROOT/(u.path.lstrip('/') or 'index.html')).resolve()
        if ROOT not in path.parents or not path.is_file():return r.fulfill(status=404,body='fixture not found')
        if path.name=='nbjb-auth.js':return r.fulfill(status=200,content_type='application/javascript',body='/* synthetic auth */')
        data=path.read_bytes()
        if path==ROOT/'js/main.js':
            data,n=re.subn(rb'phc_[A-Za-z0-9]+',KEY.encode(),data)
            assert n==1
        return r.fulfill(status=200,content_type=mimetypes.guess_type(str(path))[0] or 'application/octet-stream',body=data)
    ctx.route('**/*',route)
    page=ctx.new_page()
    events=[]
    page.on('console',lambda m: events.append(json.loads(m.text[11:])) if m.text.startswith('QA_CAPTURE ') else None)
    for path in ('path-masculine-restoration-steadiness.html','before-you-send.html','lesson-boundaries-are-actions.html'):
        response=page.goto(ORIGIN+'/'+path,wait_until='domcontentloaded')
        assert response.status==200 and urlsplit(page.url).path=='/'+path
        assert page.locator('h1').first.is_visible()
        if page.locator('a[href="join.html"]:visible').count()==0:
            toggle=page.locator('.nav-toggle:visible').first
            toggle.focus();toggle.press('Enter')
            page.locator('a[href="join.html"]:visible').first.wait_for(state='visible',timeout=5000)
        link=page.locator('a[href="join.html"]:visible').first
        # Keyboard activation of a real visible anchor, no signup or purchase.
        link.scroll_into_view_if_needed();link.focus();assert link.evaluate('(e)=>document.activeElement===e')
        before=len(events)
        link.press('Enter')
        page.wait_for_url('**/join.html')
        assert len(events)==before
        print(f'PASS {width} {path} public entry + keyboard Join navigation; no false CTA',flush=True)
    for content in ('dec01_one_direction','unsent_text_dec03','dec05_repair','dec06_rest'):
        q='utm_source=threads&utm_medium=organic_social&utm_campaign=flamewalker_first10&utm_content='+content
        response=page.goto(ORIGIN+'/first-seven-days.html?'+q,wait_until='domcontentloaded')
        assert response.status==200 and urlsplit(page.url).query==q
        assert page.evaluate('window.posthog.options===undefined')
        page.locator('a.fsd-secondary[href="join.html"]').click()
        page.wait_for_url('**/join.html')
        assert not urlsplit(page.url).query
        print(f'PASS {width} {content} tagged public landing, privacy boundary and no downstream query forwarding',flush=True)
    page.goto(ORIGIN+'/join.html?utm_source=facebook&utm_medium=organic_social&utm_campaign=flamewalker_first10&utm_content=fixture',wait_until='domcontentloaded')
    out=page.evaluate("""()=>{const p=window.posthog;const u=location.href;return p.options.before_send({event:'$pageview',properties:{token:p.key,$cookieless_mode:true,distinct_id:'$posthog_cookieless',$raw_user_agent:navigator.userAgent,$current_url:u,utm_source:'facebook',utm_medium:'organic_social',utm_campaign:'flamewalker_first10',utm_content:'fixture',private_reflection:'synthetic-no-data'}}).properties}""")
    assert out['utm_campaign']=='flamewalker_first10' and out['utm_source']=='facebook'
    assert '?' not in out['$current_url'] and 'private_reflection' not in out and out['$process_person_profile'] is False
    print(f'PASS {width} tagged Join pageview sanitizer retains bounded supplied UTM fields and strips query/private fields',flush=True)
    ctx.close()

with sync_playwright() as p:
    b=p.chromium.launch(headless=True,executable_path=os.environ.get('CHROME_PATH') or None,args=['--no-sandbox'])
    try:
        residual(b,390,844)
    finally:b.close()
