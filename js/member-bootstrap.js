(() => {
  const auth = window.NBJBAuth;
  const body = document.body;

  // Every member HTML page hides <main> before this script runs.
  // Never render member data until the current browser session is confirmed.
  function hideMemberPage() {
    if (body?.dataset) delete body.dataset.memberAccess;
  }
  hideMemberPage();

  let redirecting = false;
  function loginDestination() {
    const next = encodeURIComponent(location.pathname.split("/").pop() + location.search + location.hash);
    return "member-auth.html?next=" + next;
  }
  function redirectToLogin() {
    hideMemberPage();
    if (redirecting) return;
    redirecting = true;
    location.replace(loginDestination());
  }

  function showError() {
    hideMemberPage();
    body.dataset.memberBootstrap = "failed";
    if (typeof document.querySelector !== "function") return;
    if (document.querySelector("#member-access-error")) return;
    const msg = document.createElement("p");
    msg.id = "member-access-error";
    msg.setAttribute("role", "alert");
    msg.textContent = "We could not verify your Flamewalker access. Your saved work has not been deleted. Reload this page or return to account access.";
    const link = document.createElement("a");
    link.href = "member-auth.html";
    link.textContent = " Account access";
    msg.appendChild(link);
    msg.style.cssText = "max-width:700px;margin:100px auto 30px;padding:20px;color:#fff;";
    document.body.insertBefore(msg, document.querySelector("main") || null);
  }

  if (!auth?.ready) {
    showError();
    return;
  }

  const pageScripts = {
    dashboard: ["js/member-dashboard.js"],
    library: ["js/member-advanced-collections.js"],
    "path-stage": ["js/member-path-foundations.js", "js/member-path-stage.js"],
    progress: ["js/member-history-insights.js", "js/member-learning-progress.js"],
    work: ["js/member-history-insights.js"],
    workshop: ["js/tool-member-history.js", "js/member-workshop.js"],
    "start-here": ["js/member-start-here.js"],
    feedback: ["js/member-feedback.js"],
    settings: ["js/member-account-export.js"],
    "premium-lesson": ["js/member-chosen-code.js", "js/member-editorial-workbooks.js", "js/member-lesson-workspaces.js", "js/member-final-reflection-journal.js", "js/member-premium-lesson.js"],
    store: ["js/member-billing.js"]
  };

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = ['js/member-service.js', 'js/member-platform.js', 'js/member-start-here.js', 'js/member-path-stage.js', 'js/member-dashboard.js', 'js/member-history-insights.js', 'js/tool-member-history.js', 'js/member-premium-lesson.js'].includes(src)
        ? src + '?v=trust-forged-20261202'
        : ['js/member-entitlements.js', 'js/member-learning-progress.js', 'js/tool-member-history.js'].includes(src)
        ? src + '?v=member-qa-20261118'
        : ['js/member-service.js','js/member-platform.js','js/member-billing.js'].includes(src)
        ? src + '?v=member-p2-20261118'
        : src === 'js/member-account-export.js'
        ? src + '?v=account-export-v1'
        : src === 'js/member-search.js'
        ? src + '?v=find-resume-v1'
        : src === 'js/member-path-foundations.js' || src === 'js/member-path-stage.js'
        ? src + '?v=member-depth-v2'
        : src === 'js/member-billing.js'
        ? src + '?v=paid-account-view-v1'
        : src === 'js/member-feedback.js'
        ? src + '?v=member-feedback-v1'
        : src === 'js/member-learning-progress.js'
        ? src + '?v=member-path-v1'
        : src === 'js/member-dashboard.js'
        ? src + '?v=dashboard-returning-v2'
        : src === 'js/member-platform.js'
        ? src + '?v=member-path-v1'
        : src === 'js/member-final-reflection-journal.js'
        ? src + '?v=journal-reader-v23'
        : src === 'js/member-premium-lesson.js'
        ? src + '?v=grounded-cues-v24'
        : ['js/member-editorial-workbooks.js', 'js/member-chosen-code.js', 'js/member-premium-lesson.js', 'js/member-lesson-workspaces.js', 'js/member-history-insights.js', 'js/member-platform.js', 'js/member-billing.js', 'js/member-entitlements.js'].includes(src)
        ? src + '?v=nbjb-return-v12'
        : src;
      script.onload = resolve;
      script.onerror = () => reject(new Error("Failed to load " + src));
      document.body.appendChild(script);
    });
  }

  async function verifiedUser() {
    const initial = await auth.ready;
    // Use the current persistent browser session, not an earlier auth callback.
    // If session verification fails, keep the page hidden rather than exposing data.
    if (typeof auth.refresh !== "function") throw new Error("Auth session verifier unavailable");
    const current = await auth.refresh();
    return current?.user?.id ? current.user : null;
  }

  async function start() {
    let user;
    try {
      user = await verifiedUser();
    } catch (error) {
      console.warn("member_session_verify_failed");
      showError();
      return;
    }
    if (!user) return redirectToLogin();

    if (typeof auth.onChange === "function") {
      auth.onChange(({ user: updated }) => {
        if (!updated?.id) return redirectToLogin();
        if (updated.id !== user.id) {
          hideMemberPage();
          location.reload();
        }
      });
    }

    // bfcache can restore a previously rendered page even after logout.
    // Hide it before it is cached, and reverify identity on return.
    window.addEventListener?.("pagehide", hideMemberPage);
    window.addEventListener?.("pageshow", (event) => {
      if (!event.persisted) return;
      hideMemberPage();
      verifiedUser().then((current) => {
        if (!current || current.id !== user.id) redirectToLogin();
        else location.reload(); // rerender scoped work from storage
      }).catch(showError);
    });

    await loadScript("js/member-service.js");
    // A secondary tab may remain readable, but cannot write until granted the exclusive writer lock.
    await window.NBJBMemberService?.prepareWrite?.();
    await loadScript("js/member-entitlements.js");
    if (window.NBJBEntitlements?.ready) {
      try { await window.NBJBEntitlements.ready; }
      catch (_) { /* Never elevate entitlements after a failed read. */ }
    }
    await loadScript("js/learning-continuity.js");
    await loadScript("js/member-platform.js");
    await loadScript("js/member-search.js");
    window.NBJBLearningContinuity?.render?.();

    const page = body.dataset.memberPage || "";
    for (const src of pageScripts[page] || []) await loadScript(src);

    // A sign-out might have occurred while scripts were loading.
    if (!auth.user?.id || auth.user.id !== user.id) return redirectToLogin();
    body.dataset.memberAccess = "granted";
    // Honor a deep-link only after the protected member page becomes visible.
    if ((page === 'framework' || page === 'path') &&
        /^#(?:chaos|clarity|agency|action|integration|path-focus-[a-z-]+)$/.test(location.hash || '')) {
      const target = document.getElementById(location.hash.slice(1));
      window.requestAnimationFrame?.(() => target?.scrollIntoView({ block: 'start' }));
    }
  }

  start().catch((error) => {
    console.error("member_bootstrap_failed", error);
    showError();
  });
})();
