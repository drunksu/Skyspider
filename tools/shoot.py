#!/usr/bin/env python3
"""用无头 Chromium 打开 dist/index.html，按机位截图并记录统计与控制台错误。"""
import json
import os
import sys

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGE = 'file://' + os.path.join(ROOT, 'dist', 'index.html')
OUT = os.path.join(ROOT, 'screenshots')
SHOTS = [
    ('lujiazui', (-250, 140, 250), (1700, 320, -150)),
    ('aerial', (2500, 2200, 3500), (300, 0, 0)),
    ('street', (-900, 60, 500), (-300, 80, 100)),
]


def main():
    os.makedirs(OUT, exist_ok=True)
    errors = []
    stats = None
    with sync_playwright() as p:
        browser = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader',
                                           '--ignore-gpu-blocklist'])
        page = browser.new_page(viewport={'width': 1600, 'height': 900})
        page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
        page.on('pageerror', lambda e: errors.append(str(e)))
        for name, cam, look in SHOTS:
            url = '%s?cam=%s&look=%s' % (PAGE, ','.join(map(str, cam)), ','.join(map(str, look)))
            page.goto(url)
            page.wait_for_function('window.__ready === true', timeout=180000)
            page.wait_for_timeout(800)
            page.screenshot(path=os.path.join(OUT, name + '.png'))
        stats = page.evaluate('window.__stats')
        browser.close()
    with open(os.path.join(OUT, 'shots.json'), 'w', encoding='utf-8') as f:
        json.dump({'stats': stats, 'errors': errors,
                   'shots': [{'name': n, 'cam': c, 'look': l} for n, c, l in SHOTS]},
                  f, ensure_ascii=False)
    print('stats', stats)
    print('errors', errors)
    return 1 if errors else 0


if __name__ == '__main__':
    sys.exit(main())
