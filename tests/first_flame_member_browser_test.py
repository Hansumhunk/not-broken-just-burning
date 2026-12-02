"""Real Chromium member pages with SYNTHETIC Auth/entitlement fixtures only.

Never contacts Supabase, Stripe, Brevo or PostHog. This is browser-level UI,
not real provider registration, verification, paid access or RLS proof.
"""
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import json
import shutil
import subprocess

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "test-results" / "first-flame"
OUT.mkdir(parents=True, exist_ok=True)

# An explicit local-only provider fixture: no real Auth tokens, PII, requests
# to live Supabase, or external browser network.
AUTH_FIXTURE = r"""
(() => {
  const realGet = Storage.prototype.getItem;
  Storage.prototype.getItem = function(key) {
    if (window.__qaBlockProtectedRead && key.startsWith('nbjb.member.v3.')) throw new Error('Synthetic inaccessible archive');
    return realGet.call(this, key);
  };
  const realSet = Storage.prototype.setItem;
  Storage.prototype.setItem = function(key, value) {
    if (window.__qaBlockStorage) throw new Error('Synthetic quota limit');
    if (key.startsWith('nbjb.member.v3.')) window.__qaMemberWrites = (window.__qaMemberWrites || 0) + 1;
    return realSet.call(this, key, value);
  };
  const user = () => {
    const id = sessionStorage.getItem('qa-fixture-user');
    return id ? { id, email: id + '@example.invalid' } : null;
  };
  const mkQuery = (name) => {
    const query = {
      select() { return query; },
      eq() { return query; },
      single() {
        return Promise.resolve({
          data: { tier: 'free_member', status: 'active',
            valid_from: '2026-01-01T00:00:00Z', valid_until: null,
            provider: null, cancel_at_period_end: false },
          error: null
        });
      },
      then(resolve, reject) {
        return Promise.resolve({ data: [], error: null }).then(resolve, reject);
      }
    };
    return query;
  };
  window.NBJBAuth = {
    ready: Promise.resolve(),
    get user() { return user(); },
    get session() { return user() ? { user: user() } : null; },
    refresh: async () => ({ user: user(), session: user() ? { user: user() } : null }),
    onChange(callback) {
      callback({ user: user(), session: user() ? { user: user() } : null });
      return () => {};
    },
    client: { from: mkQuery },
    signUp: async () => ({data: {user: {id: 'synthetic-unverified'},session: null}, error: null}),
    signIn: async () => ({error: {message: 'Invalid login credentials'}}),
    sendMagicLink: async () => ({error: null}),
    sendRecovery: async () => ({error: null}),
    signOut: async () => {
      sessionStorage.removeItem('qa-fixture-user');
      return { error: null };
    }
  };
})();
"""

class SilentHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

@contextmanager
def local_server():
    server = ThreadingHTTPServer(
        ("127.0.0.1", 0), partial(SilentHandler, directory=str(ROOT))
    )
    worker = Thread(target=server.serve_forever, daemon=True)
    worker.start()
    try:
        yield f"http://127.0.0.1:{server.server_port}"
    finally:
        server.shutdown()
        server.server_close()
        worker.join()

def setup_context(browser, origin, mobile=False):
    kwargs = dict(viewport={"width": 390, "height": 844} if mobile
                  else {"width": 1280, "height": 900},
                  reduced_motion="reduce")
    if mobile:
        kwargs["is_mobile"] = True
        kwargs["has_touch"] = True
        kwargs["device_scale_factor"] = 2
    context = browser.new_context(**kwargs)
    context.route("**/*", lambda r:
        r.continue_() if r.request.url.startswith(origin + "/") else r.abort())
    context.add_init_script(script=AUTH_FIXTURE)
    page = context.new_page()
    page.set_default_timeout(10000)
    return context, page

def identity(page, origin, user_id):
    page.goto(origin + "/member-auth.html", wait_until="domcontentloaded")
    page.evaluate("(id) => sessionStorage.setItem('qa-fixture-user', id)", user_id)

def ready(page, origin, path):
    response = page.goto(origin + "/" + path, wait_until="domcontentloaded")
    assert response and response.status == 200, path
    page.locator('body[data-member-access="granted"]').wait_for()
    assert page.locator("main").is_visible(), path

def check_guest(browser, origin):
    context, page = setup_context(browser, origin)
    try:
        page.goto(origin + "/member-onboarding.html", wait_until="domcontentloaded")
        page.wait_for_url("**/member-auth.html?next=member-onboarding.html")
        assert page.locator("#sign-up-form").count() == 1
        assert page.locator("#sign-up-email").get_attribute("required") is not None
        assert page.locator("#sign-up-password").get_attribute("minlength") == "8"
        assert page.locator("#sign-up-form").evaluate("(form) => form.checkValidity()") is False
        assert page.locator("#sign-in-form").count() == 1
        assert page.locator("#magic-link-form").count() == 1
        assert page.locator("#recovery-form").count() == 1
        assert page.locator("main").is_visible()
        page.locator("#sign-up-email").fill("fixture@example.invalid")
        page.locator("#sign-up-password").fill("synthetic-password-12")
        page.locator("#sign-up-form button[type=submit]").click()
        status = page.locator("#auth-status")
        assert "if one was sent" in status.inner_text().lower()
        assert "account created" not in status.inner_text().lower()
        page.locator("#sign-in-email").fill("fixture@example.invalid")
        page.locator("#sign-in-password").fill("wrong-synthetic-password")
        page.locator("#sign-in-form button[type=submit]").click()
        assert "invalid login credentials" in status.inner_text().lower()
        assert page.locator("#signed-out-state").is_visible()
        print("PASS guest redirect, form validation, neutral unverified response and failed-login UI; NO provider calls")
    finally:
        context.close()

def check_onboarding(browser, origin, mobile=False):
    context, page = setup_context(browser, origin, mobile=mobile)
    mode = "mobile" if mobile else "desktop"
    try:
        identity(page, origin, "fixture-alpha")
        ready(page, origin, "member-onboarding.html")
        page.locator("#onboarding-focus").select_option("Fire Reclamation")
        page.locator(".nbjb-optional-setup summary").click()
        page.locator("#onboarding-name").fill("QA Flamewalker")
        page.locator("#onboarding-action").fill("Write one calm question")
        page.locator('[data-onboarding-value][value="Honor"]').check()
        # QUOTA DENIAL MUST NOT DISCARD INPUT, SUPPRESS THE ERROR OR REDIRECT.
        page.evaluate("window.__qaBlockStorage = true")
        page.locator("#complete-onboarding").focus()
        page.keyboard.press("Enter")  # keyboard-operable error path
        page.locator("#onboarding-save-status").wait_for(state="visible")
        assert "could not save" in page.locator("#onboarding-save-status").inner_text().lower()
        assert page.url.endswith("/member-onboarding.html"), page.url
        page.evaluate("window.__qaBlockStorage = false")
        page.locator("#complete-onboarding").click()
        page.wait_for_url("**/member-start-here.html")
        page.locator('body[data-member-access="granted"]').wait_for()
        assert page.locator("h1").count() >= 1
        # Persisted focus, profile and action; no forced disclosure or purchase.
        stored = page.evaluate("""() => JSON.parse(localStorage.getItem(
          'nbjb.member.v3.fixture-alpha'))""")
        assert stored["journey"]["focus"] == "Fire Reclamation"
        assert stored["journey"]["progress"]["Fire Reclamation"] == "in-progress"
        assert stored["journey"]["nextAction"] == "Write one calm question"
        assert stored["journey"]["values"] == ["Honor"]
        assert stored["profile"]["displayName"] == "QA Flamewalker"
        # Real free lesson explicit save (no automatic completion).
        page.locator("#start-here-facts").fill("A meeting is scheduled.")
        page.locator("#start-here-feelings").fill("I feel uncertain.")
        page.locator("#start-here-control").fill("Prepare one question.")
        # Reject a reflection write: neither My Work nor the Dashboard action
        # may change, and no false success message may appear.
        page.evaluate("window.__qaBlockStorage = true")
        page.locator("#start-here-form button[type=submit]").click()
        assert "could not save" in page.locator("#start-here-status").inner_text().lower()
        assert page.evaluate("""() => {
          const d = JSON.parse(localStorage.getItem('nbjb.member.v3.fixture-alpha'));
          return d.journey.nextAction === 'Write one calm question' && d.activity.entries.length === 0;
        }""")
        page.evaluate("window.__qaBlockStorage = false")
        writes_before = page.evaluate("window.__qaMemberWrites || 0")
        page.locator("#start-here-form button[type=submit]").click()
        assert "saved to my work" in page.locator("#start-here-status").inner_text().lower()
        assert page.evaluate("window.__qaMemberWrites || 0") - writes_before == 1, "Start Here action and reflection must save in one write"
        saved_after = page.evaluate("""() => JSON.parse(localStorage.getItem('nbjb.member.v3.fixture-alpha'))""")
        assert len(saved_after["activity"]["entries"]) == 1
        assert saved_after["activity"]["entries"][0]["data"]["facts"] == "A meeting is scheduled."
        assert saved_after["journey"]["nextAction"] == "Prepare one question."
        saved_writes = page.evaluate("window.__qaMemberWrites || 0")
        page.locator("#start-here-form button[type=submit]").dblclick()
        assert "no duplicate" in page.locator("#start-here-status").inner_text().lower()
        assert page.evaluate("window.__qaMemberWrites || 0") == saved_writes
        assert page.evaluate("""() => JSON.parse(localStorage.getItem('nbjb.member.v3.fixture-alpha')).activity.entries.length""") == 1
        ready(page, origin, "members.html")
        assert "Fire Reclamation" in page.locator('[data-dashboard-focus-name]').inner_text()
        assert "Prepare one question." in page.locator('[data-dashboard-action-state]').inner_text()
        page.reload(wait_until="domcontentloaded")
        page.locator('body[data-member-access="granted"]').wait_for()
        assert "Prepare one question." in page.locator('[data-dashboard-action-state]').inner_text()
        assert "QA Flamewalker" in page.locator("body").inner_text()
        if mobile:
            assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 2")
        else:
            page.screenshot(path=str(OUT / "synthetic-return-dashboard.png"), full_page=True)
        print("PASS", mode, "synthetic authenticated browser onboarding, storage error, free lesson, explicit save, dashboard return/refresh")

        # Actual sign-out button and same-browser return, but provider responses
        # are synthetic and do not establish real Supabase token revocation.
        page.locator(".member-nav-more summary").click()
        page.locator(".member-sign-out").click()
        page.wait_for_url("**/member-auth.html")
        page.goto(origin + "/members.html", wait_until="domcontentloaded")
        page.wait_for_url("**/member-auth.html?next=members.html")
        identity(page, origin, "fixture-alpha")
        ready(page, origin, "members.html")
        assert "Prepare one question." in page.locator('[data-dashboard-action-state]').inner_text()
        print("PASS", mode, "synthetic sign-out, guest redirect, returning-device restoration")

        # Same-browser account switch: no prior user's private local data visible.
        page.evaluate("sessionStorage.setItem('qa-fixture-user','fixture-beta')")
        page.reload(wait_until="domcontentloaded")
        page.locator('body[data-member-access="granted"]').wait_for()
        assert "QA Flamewalker" not in page.locator("body").inner_text()
        assert "Prepare one question." not in page.locator('[data-dashboard-action-state]').inner_text()
        assert page.evaluate("localStorage.getItem('nbjb.member.v3.fixture-beta')") is None
        # The first user's local record is retained but not loaded into second view.
        assert page.evaluate("localStorage.getItem('nbjb.member.v3.fixture-alpha')") is not None
        print("PASS", mode, "synthetic two-identity browser storage isolation")
    finally:
        context.close()

def check_skip(browser, origin):
    context, page = setup_context(browser, origin)
    try:
        identity(page, origin, "fixture-skip")
        ready(page, origin, "member-onboarding.html")
        page.get_by_role("link", name="Skip Setup & Begin Lesson").click()
        page.wait_for_url("**/member-start-here.html")
        page.locator('body[data-member-access="granted"]').wait_for()
        assert page.locator("#start-here-form").count() == 1
        assert page.evaluate("localStorage.getItem('nbjb.member.v3.fixture-skip')") is None
        print("PASS optional onboarding skip, no implicit personal progress record")
    finally:
        context.close()


def check_trust_forged_native_writer(browser, origin):
    """Two real Chromium tabs, same synthetic account and origin; no live providers."""
    context, a = setup_context(browser, origin)
    try:
        identity(a, origin, "fixture-archive-writer")
        ready(a, origin, "member-work.html")
        b = context.new_page()
        b.set_default_timeout(10000)
        identity(b, origin, "fixture-archive-writer")
        ready(b, origin, "member-work.html")
        b.bring_to_front()
        assert a.evaluate("isSecureContext && !!navigator.locks")
        assert b.evaluate("isSecureContext && !!navigator.locks")
        key = "nbjb.member.v3.fixture-archive-writer"
        lock_name = "nbjb:member-write:" + key
        a_ready = a.evaluate("window.NBJBMemberService.prepareWrite()")
        b_ready = b.evaluate("window.NBJBMemberService.prepareWrite()")
        assert a_ready != b_ready, (a_ready, b_ready)
        owner, other = (a, b) if a_ready else (b, a)
        assert owner.evaluate("(name) => navigator.locks.query().then(s => s.held.some(l => l.name === name && l.mode === 'exclusive'))", lock_name)
        assert other.evaluate("(name) => navigator.locks.request(name, {mode:'exclusive', ifAvailable:true}, lock => Boolean(lock))", lock_name) is False
        for count, operations in [
            (2, ["appendA", "appendB"]), (74, ["appendA", "appendB"]),
            (2, ["focus", "appendB"]), (2, ["remove", "edit"])
        ]:
            owner.evaluate("""({key, count}) => {
                const s=window.NBJBMemberService.defaults();
                s.activity.entries=Array.from({length:count}, (_,i)=>({id:'fixture-'+i,title:'fictional '+i,data:{index:i}}));
                s.journey.nextAction='fictional next action';
                localStorage.setItem(key,JSON.stringify(s));
            }""", {"key":key,"count":count})
            target = owner.evaluate("Date.now()+600")
            for page, op in [(a,operations[0]), (b,operations[1])]:
                page.evaluate("""({op,target})=>{
                    window.__trustResult=null;
                    setTimeout(()=>{
                        const s=window.NBJBMemberService;
                        const r=op==='focus'?s.setFocus('Fire Reclamation'):
                            op==='remove'?s.removeEntry('fixture-0'):
                            op==='edit'?s.updateEntry('fixture-1',{title:'edited'}):
                            s.recordToolEntry('One Stone',{title:op});
                        window.__trustResult={ok:r.ok,reason:r.reason||null};
                    }, Math.max(0,target-Date.now()));
                }""", {"op":op,"target":target})
            for page in (a,b):
                page.wait_for_function("window.__trustResult !== null")
            results=[a.evaluate("window.__trustResult"),b.evaluate("window.__trustResult")]
            assert any(r["ok"] for r in results), (operations, results)
            for result in results:
                if not result["ok"]:
                    assert result["reason"] in ("coordination","capacity","conflict"), result
            saved=owner.evaluate("(key)=>JSON.parse(localStorage.getItem(key))", key)
            entries=saved["activity"]["entries"]
            ids=[e["id"] for e in entries]
            for op, result in zip(operations,results):
                if op.startswith("append"):
                    assert any(e["title"]==op for e in entries)==result["ok"], (op,results)
                elif op=="focus":
                    assert (saved["journey"]["focus"]=="Fire Reclamation")==result["ok"]
                elif op=="remove":
                    assert ("fixture-0" not in ids)==result["ok"]
                elif op=="edit":
                    assert any(e["id"]=="fixture-1" and e["title"]=="edited" for e in entries)==result["ok"]
            removed = operations[0]=="remove" and results[0]["ok"]
            assert all(("fixture-"+str(i)) in ids for i in range(count) if not (removed and i==0))
            assert saved["journey"]["nextAction"]=="fictional next action"
            assert len(ids)==len(set(ids)) and len(ids)<=75
            print("PASS Trust Forged native two-tab attempts", count, operations, results)
        owner.close()
        other.bring_to_front()
        other.wait_for_function("async () => await window.NBJBMemberService.prepareWrite()")
        before=other.evaluate("(key)=>JSON.parse(localStorage.getItem(key)).activity.entries.length",key)
        assert other.evaluate("window.NBJBMemberService.recordToolEntry('One Stone',{title:'after handoff'}).ok")
        assert other.evaluate("(key)=>JSON.parse(localStorage.getItem(key)).activity.entries.length",key)==before+1
        print("PASS Trust Forged native writer handoff and preservation; synthetic identity only")
    finally:
        context.close()


def check_trust_forged_mixed_version(browser, origin):
    """Actual old production service in a separate native tab; synthetic storage only."""
    old_source = subprocess.check_output([
        "git", "show", "c9bd16d4223e8e1c82af9354ebdff845212f741b:js/member-service.js"
    ], cwd=ROOT, text=True)
    context, a = setup_context(browser, origin)
    try:
        identity(a, origin, "fixture-mixed")
        ready(a, origin, "member-work.html")
        old_key = "nbjb.member.v2.fixture-mixed"
        new_key = "nbjb.member.v3.fixture-mixed"
        a.evaluate("""(key) => {
            const data=window.NBJBMemberService.defaults();
            data.activity.entries=Array.from({length:75},(_,i)=>({id:'old-'+i,title:'fictional '+i,tool:'One Stone'}));
            data.journey.nextAction='fictional existing action';
            localStorage.setItem(key,JSON.stringify(data));
        }""", old_key)
        original = a.evaluate("(key)=>localStorage.getItem(key)", old_key)
        a.reload(wait_until="domcontentloaded")
        a.locator('body[data-member-access="granted"]').wait_for()
        assert a.evaluate("window.NBJBMemberService.readState().requiresActivation")
        assert a.evaluate("(key)=>localStorage.getItem(key)", new_key) is None
        assert a.get_by_role("button",name="Activate protected storage").is_visible()
        a.once("dialog", lambda dialog: dialog.accept())
        a.get_by_role("button",name="Activate protected storage").click()
        a.wait_for_function("window.NBJBMemberService.readState().protectedArchive")
        assert a.evaluate("(key)=>localStorage.getItem(key)",old_key)==original
        assert a.evaluate("window.NBJBMemberService.listEntries().length")==75
        assert a.evaluate("window.NBJBMemberService.recordToolEntry('One Stone',{title:'over limit'}).reason")=="capacity"
        b=context.new_page()
        b.goto(origin+"/first-seven-days.html",wait_until="domcontentloaded")
        b.evaluate("sessionStorage.setItem('qa-fixture-user','fixture-mixed')")
        b.add_script_tag(content=old_source)
        a.bring_to_front()
        assert a.evaluate("window.NBJBMemberService.prepareWrite()")
        protected=a.evaluate("(key)=>localStorage.getItem(key)",new_key)
        assert b.evaluate("window.NBJBMemberService.recordToolEntry('One Stone',{title:'legacy late save'}).ok")
        assert a.evaluate("(key)=>localStorage.getItem(key)",new_key)==protected
        assert a.evaluate("window.NBJBMemberService.listEntries().some(e=>e.id==='old-74')")
        assert not b.evaluate("window.NBJBMemberService.listEntries().some(e=>e.id==='old-74')")
        assert "legacy late save" in a.evaluate("window.NBJBMemberService.exportPreviousJson()")
        assert a.evaluate("window.NBJBMemberService.removeEntry('old-0').ok")
        target=a.evaluate("Date.now()+600")
        for page,title in [(a,"protected late save"),(b,"second legacy save")]:
            page.evaluate("""({title,target})=>{
                window.__mixedResult=null;
                setTimeout(()=>{window.__mixedResult=window.NBJBMemberService.recordToolEntry('One Stone',{title}).ok},Math.max(0,target-Date.now()));
            }""",{"title":title,"target":target})
        for page in (a,b):
            page.wait_for_function("window.__mixedResult!==null")
            assert page.evaluate("window.__mixedResult")
        assert a.evaluate("window.NBJBMemberService.listEntries().some(e=>e.title==='protected late save')")
        assert b.evaluate("window.NBJBMemberService.listEntries().some(e=>e.title==='second legacy save')")
        assert not a.evaluate("window.NBJBMemberService.listEntries().some(e=>e.title==='second legacy save')")
        print("PASS Trust Forged mixed-version capacity isolation, separate concurrent saves and recovery")
        # An inaccessible protected record must not be treated as empty or copied.
        before=a.evaluate("(key)=>localStorage.getItem(key)",new_key)
        a.evaluate("""() => {
            window.__qaBlockProtectedRead=true;
            window.__qaCopies=0;
            Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{window.__qaCopies++}}});
        }""")
        assert not a.evaluate("window.NBJBMemberService.readState().ok")
        assert a.evaluate("""()=>{try{window.NBJBMemberService.exportJson();return false}catch(_){return true}}""")
        a.locator("#member-work-search").fill("fictional")
        assert "Unavailable" in a.locator("[data-work-total]").inner_text()
        a.locator("#copy-member-work").click()
        assert "not an empty archive" in a.locator("[data-member-status]").inner_text()
        assert a.evaluate("window.__qaCopies")==0
        a.evaluate("window.__qaBlockProtectedRead=false")
        assert a.evaluate("(key)=>localStorage.getItem(key)",new_key)==before
        ready(a,origin,"member-settings.html")
        a.evaluate("""()=>{
            window.__qaBlockProtectedRead=true;window.__qaCopies=0;
            Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{window.__qaCopies++}}});
        }""")
        a.once("dialog",lambda dialog:dialog.accept())
        a.locator("#export-member-data").click()
        assert "not an empty archive" in a.locator("[data-member-status]").inner_text()
        assert a.evaluate("window.__qaCopies")==0
        a.evaluate("window.__qaBlockProtectedRead=false")
        assert a.evaluate("(key)=>localStorage.getItem(key)",new_key)==before
        print("PASS Trust Forged native read-failure, archive counts and both clipboard refusal paths")
        # Legacy reset has no authority over the protected namespace.
        assert b.evaluate("window.NBJBMemberService.reset()")
        assert a.evaluate("(key)=>localStorage.getItem(key)",new_key)==before
        print("PASS Trust Forged legacy reset cannot erase protected archive; no downgrade authorized")
        a.evaluate("window.NBJBMemberStorageReadOnly=true")
        assert not a.evaluate("window.NBJBMemberService.prepareWrite()")
        assert a.evaluate("window.NBJBMemberService.readState().readOnly")
        assert a.evaluate("window.NBJBMemberService.recordToolEntry('One Stone',{title:'paused'}).reason")=="read-only"
        assert not a.evaluate("window.NBJBMemberService.reset()")
        assert a.evaluate("JSON.parse(window.NBJBMemberService.exportJson()).activity.entries.length")==75
        assert a.evaluate("(key)=>localStorage.getItem(key)",new_key)==before
        print("PASS Trust Forged cooperating-client read-only recovery retains export and refuses mutation")
    finally:
        context.close()

if __name__ == "__main__":
    binary = shutil.which("google-chrome") or shutil.which("google-chrome-stable") or shutil.which("chromium")
    assert binary, "Chromium/Google Chrome required"
    with local_server() as origin, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=binary, args=["--no-sandbox"])
        try:
            check_trust_forged_native_writer(browser, origin)
            check_trust_forged_mixed_version(browser, origin)
            check_guest(browser, origin)
            check_skip(browser, origin)
            check_onboarding(browser, origin, mobile=False)
            check_onboarding(browser, origin, mobile=True)
        finally:
            browser.close()
    print("First Flame Chromium synthetic acceptance completed; real Supabase/email/RLS integration NOT tested.")
