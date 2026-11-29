"""
End-to-end tests for the student registration form (index.html, #form-student).

Runs the real page in Chromium, fills the form with many generated samples, and
intercepts the two network destinations (Google Sheet web app + Web3Forms), so no
real data is sent. Captured Sheet payloads are written to tests/out/sheet_payloads.json
and replayed through apps-script/registrations.gs by tests/apps_script.test.js.

Run:  uv run --with playwright python tests/e2e_student_form.py
"""
import json, pathlib, random, sys, http.server, threading, functools, urllib.parse, itertools
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'tests' / 'out'; OUT.mkdir(exist_ok=True)
FAKE_SHEET = 'https://script.google.com/macros/s/TEST/exec'
W3F = 'https://api.web3forms.com/submit'

# Serve the site over http (like production) with SHEET_ENDPOINT filled in.
html = (ROOT / 'index.html').read_text(encoding='utf-8')
assert "const SHEET_ENDPOINT = '';" in html
SERVED = {'/': html.replace("const SHEET_ENDPOINT = '';", f"const SHEET_ENDPOINT = '{FAKE_SHEET}';"),
          '/email-only.html': html}
class H(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        path = urllib.parse.urlparse(self.path).path
        if path in SERVED:
            b = SERVED[path].encode(); self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8'); self.end_headers(); self.wfile.write(b)
        else: super().do_GET()
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(H, directory=str(ROOT)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f'http://127.0.0.1:{srv.server_port}'

rng = random.Random(42)
HE = ['שלום עולם', 'עבדתי כמפתח בק-אנד בחברת סטארטאפ', 'פרויקט עם React ו-Node.js', 'אני אוהב ללמוד דברים חדשים 🚀',
      'מוביל צוות של 5 אנשים בצבא', 'שורה ראשונה\nשורה שנייה\nשורה שלישית', '"ציטוט" עם \'גרשיים\' & סימנים <b>לא HTML</b>']
EN = ['Worked as a full-stack intern', 'Built a Discord bot in Python', 'Mixed עברית and English', 'emoji test ✅🔥']
NASTY = ['=HYPERLINK("http://evil","x")', '+972-50-1234567', '-1', '@SUM(A1)', 'x' * 3000, '  leading spaces']
def text(): return rng.choice(HE + EN + NASTY)

CONDS = ['industry_exp', 'side_project', 'leadership_exp', 'tech_lead', 'product_lead']
FOLLOW = {  # field -> condition that makes it visible
    'industry_roles': {'industry_exp': 'yes'},
    'side_project': {'industry_exp': 'no'},
    'project_details': {'industry_exp': 'no', 'side_project': 'yes'},
    'grade_intro': {'industry_exp': 'no', 'side_project': 'no'},
    'leadership_details': {'leadership_exp': 'yes'},
    'tech_lead_why': {'tech_lead': 'yes'},
    'product_lead_why': {'product_lead': 'yes'},
}
GRADES = ['grade_intro', 'grade_ds', 'grade_c', 'grade_adv', 'grade_algo']

def make_sample(answers):
    s = {'name': rng.choice(['ישראל ישראלי', 'Dana Cohen', "O'Brien-לוי", 'מאיה']),
         'phone': rng.choice(['050-1234567', '+972501234567', '0541112222']),
         'email': rng.choice(['a@b.co', 'student@post.runi.ac.il', 'dana.cohen+c4g@gmail.com']),
         'track': rng.choice(['CS-Entrepreneurship', 'CS-Cognition', 'CS-Single']),
         'year': rng.choice(['1', '2', '3', '4']),
         'extra_skills': rng.choice(['', text()]),
         'task_preferences': text(), 'motivation': text(), 'one_liner': text()[:200].replace('\n', ' '),
         'links': rng.choice(['https://www.linkedin.com/in/test', 'https://drive.google.com/file/d/abc/view']),
         'anything_else': rng.choice(['', text()])}
    s.update(answers)
    if answers['industry_exp'] == 'yes': s['industry_roles'] = text()
    else:
        if answers['side_project'] == 'yes': s['project_details'] = text()
        else:
            for g in GRADES: s[g] = str(rng.randint(55, 100))
    if answers['leadership_exp'] == 'yes': s['leadership_details'] = text()
    if answers['tech_lead'] == 'yes': s['tech_lead_why'] = text()
    if answers['product_lead'] == 'yes': s['product_lead_why'] = text()
    if answers['industry_exp'] == 'yes': s.pop('side_project')
    return s

def expected_hidden(answers):
    return {f for f, cond in FOLLOW.items() if not all(answers.get(k) == v for k, v in cond.items())}

failures, passed = [], 0
def check(ok, msg):
    global passed
    if ok: passed += 1
    else: failures.append(msg); print('  FAIL', msg)

def fill(f, s):
    for k, v in s.items():
        if k in CONDS: f.locator(f'input[name="{k}"][value="{v}"]').check()
    for k, v in s.items():
        if k in CONDS: continue
        el = f.locator(f'[name="{k}"]')
        if el.evaluate('e => e.tagName') == 'SELECT': el.select_option(v)
        else: el.fill(v)

with sync_playwright() as p:
    try: browser = p.chromium.launch()
    except Exception: browser = p.chromium.launch(executable_path='/usr/bin/chromium')

    def new_page(viewport, mode='ok', path='/'):
        ctx = browser.new_context(viewport=viewport)
        page = ctx.new_page()
        page.errors, page.sheet, page.w3f = [], [], []
        page.on('pageerror', lambda e: page.errors.append(str(e)))
        page.on('console', lambda m: m.type == 'error' and page.errors.append(m.text))
        def sheet(route):
            page.sheet.append(route.request.post_data or '')
            if mode in ('sheet_down', 'all_down'): route.abort()
            else: route.fulfill(status=200, body='{"ok":true}', content_type='application/json')
        def w3f(route):
            page.w3f.append(route.request.post_data_buffer)
            if mode in ('email_down', 'all_down'): route.fulfill(status=200, body='{"success":false,"message":"x"}', content_type='application/json')
            else: route.fulfill(status=200, body='{"success":true}', content_type='application/json',
                                headers={'Access-Control-Allow-Origin': '*'})
        page.route(FAKE_SHEET + '*', sheet)
        page.route(W3F, w3f)
        page.goto(BASE + path)
        page.click('a[href="#form-student"]'); page.wait_for_timeout(300)
        return page

    # ---- 1. every branch combination (2^5 minus impossible), Hebrew + English, desktop + mobile ----
    combos = []
    for ind, side, lead, tech, prod in itertools.product(['yes', 'no'], repeat=5):
        if ind == 'yes' and side == 'no': continue  # side_project hidden when industry=yes
        combos.append(dict(industry_exp=ind, side_project=side, leadership_exp=lead, tech_lead=tech, product_lead=prod))
    print(f'[1] {len(combos)} branch combinations x 2 viewports x 2 languages')
    payloads = []
    for vp_name, vp in [('mobile', {'width': 375, 'height': 800}), ('desktop', {'width': 1280, 'height': 900})]:
        page = new_page(vp)
        f = page.locator('#form-student')
        check(page.evaluate('document.documentElement.scrollWidth') <= vp['width'], f'{vp_name}: horizontal scroll')
        for i, ans in enumerate(combos):
            for lang in ['he', 'en']:
                cur = page.evaluate('lang')
                if cur != lang: page.click('#langBtnText')
                s = make_sample(ans)
                fill(f, s)
                # visibility of conditional rows
                hidden = expected_hidden(ans)
                for fld in FOLLOW:
                    vis = f.locator(f'[name="{fld}"]').first.is_visible()
                    check(vis == (fld not in hidden), f'{vp_name}/{lang}/{ans}: {fld} visible={vis}')
                n_sheet = len(page.sheet)
                f.locator('button[type=submit]').click()
                page.wait_for_function('n => document.querySelector("#form-student .form-status.show")', arg=None, timeout=5000)
                status = f.locator('.form-status')
                check('ok' in status.get_attribute('class'), f'{vp_name}/{lang}/{ans}: status not ok: {status.inner_text()}')
                msg_he = 'תודה' in status.inner_text()
                check(msg_he == (lang == 'he'), f'{vp_name}/{lang}: status message in wrong language')
                check(len(page.sheet) == n_sheet + 1, f'{vp_name}/{lang}/{ans}: sheet not called')
                got = dict(urllib.parse.parse_qsl(page.sheet[-1], keep_blank_values=True))
                check(got.get('form_name') == 'Student', f'form_name wrong: {got.get("form_name")}')
                check('access_key' not in got and 'botcheck' not in got, 'secret/honeypot leaked to sheet')
                for k, v in s.items():
                    check(got.get(k) == v.replace('\n', '\r\n') or got.get(k) == v, f'{vp_name}/{lang}: field {k} mismatch: {got.get(k)!r} != {v!r}')
                for fld in hidden:
                    names = GRADES if fld == 'grade_intro' else [fld]
                    for nme in names:
                        check(nme not in got, f'{vp_name}/{ans}: hidden field {nme} was submitted')
                # form reset after success
                check(f.locator('[name=name]').input_value() == '', 'form not reset')
                check(not f.locator('[name=industry_roles]').is_visible(), 'conditional rows not hidden after reset')
                payloads.append(got)
        check(not page.errors, f'{vp_name}: console errors {page.errors}')
        page.context.close()

    # ---- 2. required-field validation: blocked submissions send nothing ----
    print('[2] required fields')
    page = new_page({'width': 375, 'height': 800}); f = page.locator('#form-student')
    base = make_sample(combos[0])
    required = ['name', 'phone', 'email', 'track', 'year', 'task_preferences', 'motivation', 'one_liner', 'links', 'industry_roles']
    for fld in required + ['industry_exp']:
        page.reload(); page.click('a[href="#form-student"]'); page.wait_for_timeout(200)
        page.sheet.clear(); page.w3f.clear()
        s = dict(base)
        if fld == 'industry_exp':
            s = {k: v for k, v in s.items() if k not in ('industry_exp', 'industry_roles')}
        else: s.pop(fld)
        fill(f, s)
        f.locator('button[type=submit]').click(); page.wait_for_timeout(300)
        check(not page.sheet and not page.w3f, f'submitted without required {fld}')
    # grades must be 0..100 when shown
    page.reload(); page.click('a[href="#form-student"]'); page.wait_for_timeout(200); page.sheet.clear()
    s = make_sample(dict(industry_exp='no', side_project='no', leadership_exp='no', tech_lead='no', product_lead='no'))
    s['grade_ds'] = '120'; fill(f, s); f.locator('button[type=submit]').click(); page.wait_for_timeout(300)
    check(not page.sheet, 'grade 120 accepted')
    # invalid URL
    page.reload(); page.click('a[href="#form-student"]'); page.wait_for_timeout(200); page.sheet.clear()
    s = make_sample(combos[0]); s['links'] = 'not a url'; fill(f, s); f.locator('button[type=submit]').click(); page.wait_for_timeout(300)
    check(not page.sheet, 'invalid link accepted')
    page.context.close()

    # ---- 3. destination failures ----
    print('[3] network failures')
    for mode, expect in [('sheet_down', 'ok'), ('email_down', 'ok'), ('all_down', 'err')]:
        page = new_page({'width': 1280, 'height': 900}, mode); f = page.locator('#form-student')
        s = make_sample(combos[3]); fill(f, s); f.locator('button[type=submit]').click()
        page.wait_for_selector('#form-student .form-status.show', timeout=5000)
        cls = f.locator('.form-status').get_attribute('class')
        check(expect in cls, f'{mode}: expected {expect}, got {cls}')
        check((f.locator('[name=name]').input_value() == '') == (expect == 'ok'), f'{mode}: reset behaviour wrong (data lost on error?)')
        check(not f.locator('button[type=submit]').is_disabled(), f'{mode}: submit button stuck disabled')
        page.context.close()

    # ---- 4. honeypot: bots are not stored in the sheet ----
    print('[4] honeypot')
    page = new_page({'width': 1280, 'height': 900}); f = page.locator('#form-student')
    fill(f, make_sample(combos[0])); page.evaluate('document.querySelector("#form-student [name=botcheck]").checked = true')
    f.locator('button[type=submit]').click(); page.wait_for_timeout(500)
    check(not page.sheet, 'honeypot submission stored in sheet')
    page.context.close()

    # ---- 5. email-only mode (SHEET_ENDPOINT empty) still works ----
    print('[5] email-only fallback')
    page = new_page({'width': 1280, 'height': 900}, path='/email-only.html'); f = page.locator('#form-student')
    fill(f, make_sample(combos[0])); f.locator('button[type=submit]').click()
    page.wait_for_selector('#form-student .form-status.show', timeout=5000)
    check('ok' in f.locator('.form-status').get_attribute('class') and len(page.w3f) == 1, 'email-only mode broken')
    page.context.close()

    # ---- 6. other forms still submit and also reach the sheet ----
    print('[6] other forms')
    for fid, name in [('form-teamlead', 'Team Lead'), ('form-ngo', 'NGO'), ('form-mentor', 'Mentor')]:
        page = new_page({'width': 1280, 'height': 900}); page.click(f'a[href="#{fid}"]'); page.wait_for_timeout(300)
        f = page.locator(f'#{fid}')
        for el in f.locator('input[required], textarea[required]').all(): el.fill('בדיקה' if el.get_attribute('type') != 'tel' else '0501234567')
        f.locator('button[type=submit]').click(); page.wait_for_selector(f'#{fid} .form-status.show', timeout=5000)
        check('ok' in f.locator('.form-status').get_attribute('class'), f'{fid} failed')
        check(page.sheet and dict(urllib.parse.parse_qsl(page.sheet[-1])).get('form_name') == name, f'{fid} sheet tab name wrong')
        page.context.close()

    # ---- 7. double click sends once ----
    print('[7] double submit')
    page = new_page({'width': 1280, 'height': 900}); f = page.locator('#form-student')
    fill(f, make_sample(combos[0])); f.locator('button[type=submit]').dblclick(); page.wait_for_timeout(800)
    check(len(page.sheet) == 1, f'double click sent {len(page.sheet)} rows')
    page.context.close()

    browser.close()

(OUT / 'sheet_payloads.json').write_text(json.dumps(payloads, ensure_ascii=False, indent=1), encoding='utf-8')
print(f'\n{passed} checks passed, {len(failures)} failed, {len(payloads)} submissions captured')
sys.exit(1 if failures else 0)
