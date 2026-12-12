"""Local, synthetic-only layout acceptance for Visual Refinement.
No production provider calls, member records, tokens, or external requests.
Measurements are current-layout results, not a historical before/after claim.
"""
import json
import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright
from first_flame_member_browser_test import local_server, setup_context, identity, ready

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "test-results" / "visual-refinement"
PUBLIC = (
    "index.html", "research.html", "resources.html", "divorce-recovery.html",
    "hawk-dashboard.html", "hawk-incident-timeline.html", "lessons.html", "fire.html",
    "mens-mental-health.html", "mens-personal-development.html", "path.html",
    "books-projects.html", "support.html", "founder.html", "movement.html",
    "flamewalker-plus.html", "privacy.html", "terms.html", "refunds.html",
    "contact.html", "forge.html", "pattern-map.html", "check-in.html",
    "six-sacred-questions.html", "story-armor.html", "story-shame.html",
    "lesson-clarity-before-certainty.html", "lesson-placeholder-wound.html",
    "guide-dad-days-without-kids.html", "path-guardian.html",
    "masculine-restoration-placeholder-wound.html",
    "first-seven-days.html", "before-you-send.html",
)
MEMBER = (
    "members.html", "member-library.html", "member-lessons.html",
    "member-workshop.html", "member-work.html", "member-path.html",
    "member-start-here.html", "member-progress.html", "member-media.html",
    "member-community.html", "member-framework.html", "member-feedback.html",
    "member-tools.html", "member-onboarding.html", "member-profile.html",
)
WIDTHS = (320, 390, 768, 1280)
SHOTS = {"movement.html", "research.html", "resources.html", "divorce-recovery.html", "story-armor.html",
         "members.html", "member-library.html", "member-workshop.html", "member-work.html"}

def measure(page, path, width, kind):
    page.set_viewport_size({"width": width, "height": 900})
    page.locator("main").wait_for(state="visible")
    page.evaluate("document.fonts.ready")
    metrics = page.evaluate("""() => {
      const main = document.querySelector('main');
      const h1 = main.querySelector('h1');
      const heading = h1 && h1.getBoundingClientRect();
      const root = document.documentElement;
      return {
        viewport: innerWidth, documentWidth: root.scrollWidth,
        documentHeight: root.scrollHeight, mainHeight: Math.round(main.getBoundingClientRect().height),
        headingPx: h1 ? parseFloat(getComputedStyle(h1).fontSize) : null,
        headingWidth: heading ? Math.round(heading.width) : null,
        mainVisible: !!main.getClientRects().length
      };
    }""")
    failures = []
    if metrics["documentWidth"] > width + 2:
        failures.append("horizontal document overflow")
    if not metrics["mainVisible"]:
        failures.append("main content not visible")
    if metrics["headingWidth"] is not None and metrics["headingWidth"] > width + 2:
        failures.append("heading extends beyond viewport")
    if path == "research.html" and metrics["headingPx"] is not None and metrics["headingPx"] > 53:
        failures.append("Research Forge heading exceeded compact ceiling")
    if path == "movement.html":
        if metrics["headingPx"] is None or metrics["headingPx"] > 44.1:
            failures.append("Movement heading exceeded compact ceiling")
        cards = page.locator("main .value-card")
        if cards.count() != 11 or any(not card.is_visible() for card in cards.all()):
            failures.append("Movement value or question cards missing")
        if page.locator(".symbol-visual").bounding_box()["height"] > (100 if width <= 700 else 180):
            failures.append("Movement emblem exceeded compact size")
    # Navigation is static and must never point to hidden or missing content.
    jumps = page.locator("main > .nbjb-section-jumps a")
    if jumps.count():
        for link in jumps.all():
            href = link.get_attribute("href")
            target = page.locator(href)
            if target.count() != 1 or not target.is_visible():
                failures.append(f"Invalid or hidden jump destination: {href}")
            if link.bounding_box()["height"] < 43:
                failures.append(f"Jump control smaller than 44px target: {href}")
        # Exercise the native link interaction without touching private data.
        first = jumps.first
        href = first.get_attribute("href")
        first.focus()
        first.press("Enter")
        if not page.url.endswith(href):
            failures.append("Keyboard section navigation did not update fragment")
        page.evaluate("window.scrollTo(0,0)")
    if path in SHOTS and width in (390, 1280):
        page.screenshot(path=str(OUT / f"{path[:-5]}-{width}.png"), full_page=True,
                        animations="disabled", timeout=15000)
    result = {"path": path, "kind": kind, "width": width, **metrics, "failures": failures}
    print(json.dumps(result), flush=True)
    return result

def main():
    OUT.mkdir(parents=True, exist_ok=True)
    binary = shutil.which("google-chrome") or shutil.which("google-chrome-stable") or shutil.which("chromium")
    assert binary, "Chromium/Google Chrome required"
    results = []
    with local_server() as origin, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=binary, args=["--no-sandbox"])
        try:
            for kind, paths in (("public", PUBLIC), ("synthetic-member", MEMBER)):
                context, page = setup_context(browser, origin)
                try:
                    if kind == "synthetic-member":
                        identity(page, origin, "fixture-visual-layout")
                    for path in paths:
                        try:
                            page.set_viewport_size({"width": 1280, "height": 900})
                            if kind == "synthetic-member":
                                ready(page, origin, path)
                            else:
                                response = page.goto(origin + "/" + path, wait_until="domcontentloaded")
                                assert response and response.status == 200, path
                            for width in WIDTHS:
                                results.append(measure(page, path, width, kind))
                        except Exception as exc:
                            results.append({"path":path, "kind":kind, "failures":[str(exc)]})
                            print("FAIL", path, str(exc), flush=True)
                finally:
                    context.close()
        finally:
            browser.close()
    (OUT / "layout-results.json").write_text(json.dumps(results, indent=2), encoding="utf-8")
    failures = [r for r in results if r["failures"]]
    print(f"{len(results)} result records; {len(failures)} failures. Synthetic and local only.")
    assert not failures, f"Layout issues: {[(r['path'],r.get('width'),r['failures']) for r in failures]}"

if __name__ == "__main__":
    main()
