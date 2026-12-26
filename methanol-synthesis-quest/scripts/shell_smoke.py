
import sys
from playwright.sync_api import sync_playwright
path = sys.argv[1]
fails = []
with sync_playwright() as pw:
    b = pw.chromium.launch()
    for w, h, gate_expected in [(1024, 768, False), (1280, 800, False), (768, 1024, True)]:
        pg = b.new_page(viewport={"width": w, "height": h})
        pg.goto("file://" + path)
        gate = pg.locator('[data-testid="msq-viewport-gate"]').is_visible()
        top = pg.locator('[data-testid="msq-top-bar"]').bounding_box() if not gate_expected else None
        quest = pg.locator('[data-testid="msq-quest-bar"]').bounding_box() if not gate_expected else None
        tabs = pg.locator('[data-testid="msq-workbench-tabs"]').bounding_box() if not gate_expected else None
        ok = gate == gate_expected and (gate_expected or (top["height"] <= 56 and quest["height"] <= 124 and abs(tabs["height"] - 44) < 1.5))
        print(f"VIEWPORT {w}x{h} gate_visible={gate} expected_gate={gate_expected} top_h={None if top is None else top['height']} quest_h={None if quest is None else quest['height']} tabs_h={None if tabs is None else tabs['height']} {'PASS' if ok else 'FAIL'}")
        if not ok: fails.append((w, h))
        pg.close()
    b.close()
print("SHELL_SMOKE", "FAIL" if fails else "PASS")
sys.exit(1 if fails else 0)
