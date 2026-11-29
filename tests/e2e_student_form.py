"""
End-to-end tests for the registration forms (index.html).

Runs the real page in Chromium against tests/dev-server.mjs, so every submission goes
through the real /api/register code into a real (in-memory) Postgres, and the test
checks the stored rows. Web3Forms (email) is intercepted, so no email is sent.
Captured API payloads go to tests/out/db_payloads.json and are replayed by npm test.

Run:  npm run test:e2e
"""
import json, pathlib, random, sys, itertools, subprocess, urllib.request
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'tests' / 'out'; OUT.mkdir(exist_ok=True)
W3F = 'https://api.web3forms.com/submit'

# Local server: static site + the real /api/register handler + in-memory Postgres.
srv = subprocess.Popen(['node', str(ROOT / 'tests' / 'dev-server.mjs'), '0'], stdout=subprocess.PIPE, text=True)
port = int(srv.stdout.readline().split()[1])
BASE = f'http://127.0.0.1:{port}'
def db_rows(): return json.load(urllib.request.urlopen(BASE + '/__test/rows'))
def db_reset(): urllib.request.urlopen(urllib.request.Request(BASE + '/__test/reset', method='POST'))

rng = random.Random(42)
HE = ['שלום עולם', 'עבדתי כמפתח בק-אנד בחברת סטארטאפ', 'פרויקט עם React ו-Node.js', 'אני אוהב ללמוד דברים חדשים 🚀',
      'מוביל צוות של 5 אנשים בצבא', 'שורה ראשונה\nשורה שנייה\nשורה שלישית', '"ציטוט" עם \'גרשיים\' & סימנים <b>לא HTML</b>']
EN = ['Worked as a full-stack intern', 'Built a Discord bot in Python', 'Mixed עברית and English', 'emoji test ✅🔥']
NASTY = ['<img src=x onerror="window.__xss=1">', '<script>window.__xss=1</script>', "'); DROP TABLE registrations;--", '=HYPERLINK("http://evil","x")', '+972-50-1234567', '-1', '@SUM(A1)', 'x' * 3000, '  leading spaces']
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

    def new_page(viewport, mode='ok'):
        ctx = browser.new_context(viewport=viewport)
        page = ctx.new_page()
        page.errors, page.api, page.w3f = [], [], []
        page.on('pageerror', lambda e: page.errors.append(str(e)))
        page.on('console', lambda m: m.type == 'error' and 'api/register' not in m.text and page.errors.append(m.text))
        def api(route):
            page.api.append(json.loads(route.request.post_data))
            if mode in ('db_down', 'all_down'): route.abort()
            elif mode == 'no_api': route.fulfill(status=404, body='not found')
            else: route.continue_()          # -> real handler -> real Postgres
        def w3f(route):
            page.w3f.append(route.request.post_data_buffer)
            if mode in ('email_down', 'all_down'): route.fulfill(status=200, body='{"success":false,"message":"x"}', content_type='application/json')
            else: route.fulfill(status=200, body='{"success":true}', content_type='application/json',
                                headers={'Access-Control-Allow-Origin': '*'})
        page.route('**/api/register', api)
        page.route(W3F, w3f)
        page.goto(BASE + '/')
        page.click('a[href="#form-student"]'); page.wait_for_timeout(300)
        return page

    def norm(v):  # what the server stores for a typed value
        return v.replace('\r\n', '\n').replace('\r', '\n').strip()

    def submit_and_wait(page, f):
        f.locator('button[type=submit]').click()
        page.wait_for_function('document.querySelector("#' + f.get_attribute('id') + ' .form-status.show")', timeout=5000)

    # ---- 1. every branch combination, Hebrew + English, phone + desktop, stored in Postgres ----
    combos = []
    for ind, side, lead, tech, prod in itertools.product(['yes', 'no'], repeat=5):
        if ind == 'yes' and side == 'no': continue  # side_project hidden when industry=yes
        combos.append(dict(industry_exp=ind, side_project=side, leadership_exp=lead, tech_lead=tech, product_lead=prod))
    print(f'[1] {len(combos)} branch combinations x 2 viewports x 2 languages')
    payloads = []
    db_reset()
    for vp_name, vp in [('mobile', {'width': 375, 'height': 800}), ('desktop', {'width': 1280, 'height': 900})]:
        page = new_page(vp)
        f = page.locator('#form-student')
        check(page.evaluate('document.documentElement.scrollWidth') <= vp['width'], f'{vp_name}: horizontal scroll')
        for ans in combos:
            for lang in ['he', 'en']:
                if page.evaluate('lang') != lang: page.click('#langBtnText')
                s = make_sample(ans)
                fill(f, s)
                hidden = expected_hidden(ans)
                for fld in FOLLOW:
                    vis = f.locator(f'[name="{fld}"]').first.is_visible()
                    check(vis == (fld not in hidden), f'{vp_name}/{lang}/{ans}: {fld} visible={vis}')
                n_rows = len(db_rows())
                submit_and_wait(page, f)
                status = f.locator('.form-status')
                check('ok' in status.get_attribute('class'), f'{vp_name}/{lang}/{ans}: status not ok: {status.inner_text()}')
                check(('תודה' in status.inner_text()) == (lang == 'he'), f'{vp_name}/{lang}: status message in wrong language')
                rows = db_rows()
                check(len(rows) == n_rows + 1, f'{vp_name}/{lang}/{ans}: no new row in the database')
                stored = rows[-1]
                check(stored['form'] == 'student', 'stored in the wrong table')
                for k, v in s.items():
                    if k in GRADES or k == 'year': want = int(v)
                    elif k in CONDS: want = (v == 'yes')            # yes/no columns are booleans
                    else: want = norm(v) or None                    # empty optional answers are NULL
                    check(stored.get(k) == want, f'{vp_name}/{lang}: column {k} = {stored.get(k)!r}, expected {want!r}')
                for fld in hidden:
                    for nme in (GRADES if fld == 'grade_intro' else [fld]):
                        check(stored.get(nme) is None, f'{vp_name}/{ans}: hidden field {nme} was stored')
                check('access_key' not in stored and 'botcheck' not in stored, 'secret/honeypot stored')
                check(f.locator('[name=name]').input_value() == '', 'form not reset')
                check(not f.locator('[name=industry_roles]').is_visible(), 'conditional rows not hidden after reset')
                check(not page.evaluate('window.__xss'), 'XSS payload executed in the page')
                payloads.append(page.api[-1])
        check(not page.errors, f'{vp_name}: console errors {page.errors}')
        page.context.close()

    # ---- 2. required-field validation: blocked submissions send nothing ----
    print('[2] required fields')
    page = new_page({'width': 375, 'height': 800}); f = page.locator('#form-student')
    base = make_sample(combos[0])
    required = ['name', 'phone', 'email', 'track', 'year', 'task_preferences', 'motivation', 'one_liner', 'links', 'industry_roles']
    def blocked(s, label):
        page.reload(); page.click('a[href="#form-student"]'); page.wait_for_timeout(200)
        page.api.clear(); page.w3f.clear(); n = len(db_rows())
        fill(f, s); f.locator('button[type=submit]').click(); page.wait_for_timeout(300)
        check(not page.api and not page.w3f and len(db_rows()) == n, f'submitted despite: {label}')
    for fld in required + ['industry_exp']:
        s = dict(base)
        if fld == 'industry_exp': s = {k: v for k, v in s.items() if k not in ('industry_exp', 'industry_roles')}
        else: s.pop(fld)
        blocked(s, f'missing {fld}')
    s = make_sample(dict(industry_exp='no', side_project='no', leadership_exp='no', tech_lead='no', product_lead='no')); s['grade_ds'] = '120'
    blocked(s, 'grade 120')
    for bad in ['not a url', 'javascript:alert(1)']:
        s = make_sample(combos[0]); s['links'] = bad; blocked(s, f'link {bad}')
    s = make_sample(combos[0]); s['email'] = 'no-at-sign'; blocked(s, 'bad email')
    page.context.close()

    # ---- 3. destination failures ----
    print('[3] network failures')
    for mode, expect in [('db_down', 'ok'), ('no_api', 'ok'), ('email_down', 'ok'), ('all_down', 'err')]:
        page = new_page({'width': 1280, 'height': 900}, mode); f = page.locator('#form-student')
        n = len(db_rows())
        fill(f, make_sample(combos[3])); submit_and_wait(page, f)
        cls = f.locator('.form-status').get_attribute('class')
        check(expect in cls, f'{mode}: expected {expect}, got {cls}')
        check((f.locator('[name=name]').input_value() == '') == (expect == 'ok'), f'{mode}: reset behaviour wrong (data lost on error?)')
        check(not f.locator('button[type=submit]').is_disabled(), f'{mode}: submit button stuck disabled')
        check(len(db_rows()) == n + (1 if mode == 'email_down' else 0), f'{mode}: wrong number of rows stored')
        page.context.close()

    # ---- 4. honeypot: bots are not stored ----
    print('[4] honeypot')
    page = new_page({'width': 1280, 'height': 900}); f = page.locator('#form-student'); n = len(db_rows())
    fill(f, make_sample(combos[0])); page.evaluate('document.querySelector("#form-student [name=botcheck]").checked = true')
    f.locator('button[type=submit]').click(); page.wait_for_timeout(500)
    check(not page.api and len(db_rows()) == n, 'honeypot submission stored')
    page.context.close()

    # ---- 5. the other forms are stored too ----
    print('[5] other forms')
    for fid, key in [('form-teamlead', 'teamlead'), ('form-ngo', 'ngo'), ('form-mentor', 'mentor')]:
        page = new_page({'width': 1280, 'height': 900}); page.click(f'a[href="#{fid}"]'); page.wait_for_timeout(300)
        f = page.locator(f'#{fid}')
        for el in f.locator('input[required], textarea[required]').all(): el.fill('0501234567' if el.get_attribute('type') == 'tel' else '<b>בדיקה</b>')
        submit_and_wait(page, f)
        check('ok' in f.locator('.form-status').get_attribute('class'), f'{fid} failed')
        last = db_rows()[-1]
        check(last['form'] == key and last['name'] == '<b>בדיקה</b>', f'{fid}: not stored correctly: {last}')
        page.context.close()

    # ---- 6. double click stores once ----
    print('[6] double submit')
    page = new_page({'width': 1280, 'height': 900}); f = page.locator('#form-student'); n = len(db_rows())
    fill(f, make_sample(combos[0])); f.locator('button[type=submit]').dblclick(); page.wait_for_timeout(1000)
    check(len(db_rows()) == n + 1, f'double click stored {len(db_rows()) - n} rows')
    page.context.close()

    browser.close()

srv.terminate()
(OUT / 'db_payloads.json').write_text(json.dumps(payloads, ensure_ascii=False, indent=1), encoding='utf-8')
print(f'\n{passed} checks passed, {len(failures)} failed, {len(payloads)} submissions stored and verified in Postgres')
sys.exit(1 if failures else 0)
