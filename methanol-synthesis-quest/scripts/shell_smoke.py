
import sys
from playwright.sync_api import sync_playwright

path = sys.argv[1]
fails = []
with sync_playwright() as pw:
    b = pw.chromium.launch()
    for w, h, gate_expected in [(1024, 768, False), (1280, 800, False), (1440, 900, False), (768, 1024, True)]:
        pg = b.new_page(viewport={"width": w, "height": h})
        pg.goto("file://" + path)
        gate = pg.locator('[data-testid="msq-viewport-gate"]').is_visible()
        landing = pg.locator('[data-testid="msq-landing"]').is_visible() if not gate_expected else False
        cards = pg.locator('[data-testid^="landing-tier-"]').count() if not gate_expected else 0
        ok = gate == gate_expected and (gate_expected or (landing and cards == 4))
        print(f"VIEWPORT {w}x{h} gate_visible={gate} expected_gate={gate_expected} landing={landing} tier_cards={cards} {'PASS' if ok else 'FAIL'}")
        if not ok:
            fails.append((w, h))
        pg.close()
    b.close()
print("SHELL_SMOKE", "FAIL" if fails else "PASS")
sys.exit(1 if fails else 0)
