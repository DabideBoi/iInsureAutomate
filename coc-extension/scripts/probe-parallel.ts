// READ-ONLY probe for a parallel (multi-tab) mode. Never clicks Next, Add to List, Post, Authenticate or Print.
// Usage: npx tsx scripts/probe-parallel.ts <step>
import { config } from 'dotenv';
import { chromium, type Page } from '@playwright/test';
import { login, openNewCoc } from '../../src/flows';
import { COC_GRID, COC_MODULE as CM, MENU } from '../../src/selectors';
import { createHash } from 'node:crypto';

config({ path: '../.env', quiet: true });
const step = process.argv[2] ?? 'explore';

const hidden = (p: Page) =>
  p.$$eval('form', (fs) => fs.map((f) => ({
    id: f.id, action: f.getAttribute('action'), method: f.method,
    hidden: [...f.querySelectorAll('input[type=hidden]')].map((i) => `${(i as HTMLInputElement).name}=${(i as HTMLInputElement).value.slice(0, 40)}`),
  })));

async function main() {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ baseURL: process.env.BASE_URL });
  const a = await ctx.newPage();
  await login(a, process.env.IINSURE_USER!, process.env.IINSURE_PASSWORD!);
  await openNewCoc(a);

  if (step === 'explore') {
    const links = await a.$$eval('a[href], li[onclick]', (els) => [...new Set(els.map((e) => `${e.textContent?.trim().replace(/\s+/g, ' ').slice(0, 40)} -> ${e.getAttribute('href') ?? e.getAttribute('onclick')}`))]);
    console.log('LINKS\n' + links.join('\n'));
    const b = await ctx.newPage();
    await b.goto('/iWrite/coc/createNewCocPolicy');
    console.log('TAB A forms', JSON.stringify(await hidden(a), null, 1));
    console.log('TAB B forms', JSON.stringify(await hidden(b), null, 1));
    console.log('cookies', (await ctx.cookies()).map((c) => `${c.name} path=${c.path}`));
  }
  if (step === 'open') {
    await a.goto('/iWrite/openPolicyFilter');
    console.log('URL', a.url());
    console.log('FORMS', JSON.stringify(await hidden(a), null, 1));
    console.log('FIELDS', await a.$$eval('input:not([type=hidden]), select, button', (els) => els.map((e) => `${e.tagName} #${e.id} name=${(e as HTMLInputElement).name} type=${(e as HTMLInputElement).type} val=${(e as HTMLInputElement).value?.slice(0, 30)} ${e.tagName === 'SELECT' ? [...(e as HTMLSelectElement).options].map((o) => o.value).join('|') : ''}`)));
    console.log('BODY', (await a.innerText('body')).slice(0, 1500));
  }
  if (step === 'search') {
    await a.goto('/iWrite/openPolicyFilter');
    await a.selectOption('#branch', 'AL');
    await a.selectOption('#trnType', process.argv[4] ?? 'ALL');
    await a.selectOption('#categoryId', process.env.CAT ?? 'P');
    await a.fill('#searchValueId', process.argv[3] ?? '100471088');
    await Promise.all([a.waitForLoadState('load'), a.click('#iwr010_1_l')]);
    await a.waitForTimeout(3000);
    console.log('URL', a.url());
    console.log('BODY', (await a.innerText('body')).replace(/AL - Alabang[\s\S]*?ZB - Zamboanga/, '[branches]').slice(0, 2500));
    console.log('ROW HTML', await a.$$eval('table tr', (trs) => trs.filter((t) => /1004710/.test(t.textContent ?? '')).map((t) => t.outerHTML.slice(0, 1500))));
    console.log('SCRIPTS', (await a.$$eval('script:not([src])', (ss) => ss.map((s) => s.textContent ?? '').join('\n---\n'))).split('\n').filter((l) => /click|location|submit|href|action|url|tr\b|openPol|function/i.test(l)).map((l) => l.trim()).filter(Boolean).slice(0, 120).join('\n'));
  }
  if (step === 'timing') {
    const pages = [a, ...(await Promise.all([1, 2, 3, 4].map(() => ctx.newPage())))];
    const header = (p: Page) => p.goto('/iWrite/coc/createNewCocPolicy', { waitUntil: 'load' });
    const time = async (label: string, f: () => Promise<unknown>) => { const t = Date.now(); await f(); console.log(`${label}: ${Date.now() - t} ms`); };
    for (let round = 1; round <= 2; round++) {
      await time(`round ${round} header x5 serial  `, async () => { for (const p of pages) await header(p); });
      await time(`round ${round} header x5 parallel`, () => Promise.all(pages.map(header)));
    }
    await time('header x1                ', () => header(a));
    const doc = () => ctx.request.get('/iWrite/coc/createNewCocPolicy').then(async (r) => { if (!(await r.text()).includes('cocHeaderForm')) throw new Error('not the header page'); });
    for (let round = 1; round <= 3; round++) {
      await time(`round ${round} html x5 serial    `, async () => { for (let k = 0; k < 5; k++) await doc(); });
      await time(`round ${round} html x5 parallel  `, () => Promise.all([0, 1, 2, 3, 4].map(doc)));
      await time(`round ${round} html x10 parallel `, () => Promise.all([...Array(10)].map(doc)));
    }
  }
  if (step === 'coc') { // read-only COC Module search per policy number
    await a.goto(CM.url);
    for (const polno of process.argv.slice(3)) {
      let hit = 'not listed';
      for (const filter of ['WO', 'WA']) {
        await a.selectOption(CM.field, 'polno');
        await a.selectOption(CM.filter, filter);
        await a.fill(CM.value, polno);
        await a.click(CM.submit);
        await a.waitForFunction(([sel, f, p]) => (document.querySelector(sel) as HTMLInputElement)?.value === f && ((document.querySelector('#cocListResult')?.textContent ?? '').includes(p) || !!document.querySelector('#cocListResult tr.nodata')), [CM.filterUsed, filter, polno] as const, { timeout: 15_000 }).catch(() => {});
        const rows = await a.$$eval(`${CM.gridRows}:not(${CM.noData})`, (trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => (td.textContent ?? '').replace(/\s+/g, ' ').trim())));
        const mine = rows.filter((c) => c[COC_GRID.polno] === polno);
        if (mine.length) { hit = `${filter}: ` + mine.map((c) => `plate ${c[COC_GRID.plate]}, coc ${c[COC_GRID.cocNo]}, auth '${c[COC_GRID.authNo]}'`).join('; '); if (!process.env.BOTH) break; console.log(polno, JSON.stringify(mine)); }
      }
      console.log(`${polno}: ${hit}`);
    }
  }
  if (step === 'sessions') { // can one iInsure login hold several iWrite sessions at once? (read-only)
    const short = (v?: string) => (v ? createHash('sha256').update(v).digest('hex').slice(0, 8) : 'none'); // never print session ids
    const iw = async () => (await ctx.cookies()).find((c) => c.name === 'JSESSIONID' && c.path === '/iWrite');
    const useOnly = async (c: Awaited<ReturnType<typeof iw>>) => { await ctx.clearCookies({ name: 'JSESSIONID', path: '/iWrite' }); if (c) await ctx.addCookies([c]); };
    const headerOk = async () => { const r = await ctx.request.get('/iWrite/coc/createNewCocPolicy'); const t = await r.text(); return t.includes('cocHeaderForm') ? 'OK' : `NO (${r.url().replace(/\?.*/, '')})`; };
    const sess = [await iw()];
    console.log(`S1 ${short(sess[0]?.value)} header ${await headerOk()}`);
    // fresh login in a second page to learn the landing URL (the first login already handed over)
    const l = await ctx.newPage();
    await l.goto('/iInsure/index.action');
    await l.fill('#userLogin_userId', process.env.IINSURE_USER!);
    await l.fill('#userLogin_password', process.env.IINSURE_PASSWORD!);
    await Promise.all([l.waitForEvent('load'), l.click('#userLogin input[type=image]')]);
    const landing = l.url();
    console.log('landing', landing.replace(/\?.*/, ''), 'menu', await l.locator(MENU.iInsureIWrite).count(), 'S1 after 2nd login: header', await (async () => { const c = await iw(); return `${short(c?.value)} ${await headerOk()}`; })());
    for (let k = 2; k <= 5; k++) {
      await ctx.clearCookies({ name: 'JSESSIONID', path: '/iWrite' });
      if (k > 2) { await l.goto(landing); await l.waitForSelector(MENU.iInsureIWrite, { timeout: 15_000 }).catch(() => {}); }
      const menu = await l.locator(MENU.iInsureIWrite).count();
      if (!menu) { console.log(`S${k}: landing shows no iWrite menu (url ${l.url().replace(/\?.*/, '')})`); break; }
      await Promise.all([l.waitForEvent('load'), l.click(MENU.iInsureIWrite)]);
      await l.waitForLoadState('networkidle');
      sess.push(await iw());
      console.log(`S${k} ${short(sess[k - 1]?.value)} header ${await headerOk()}`);
    }
    console.log('distinct sessions:', new Set(sess.map((c) => c?.value)).size, 'of', sess.length);
    for (const [k, c] of sess.entries()) { await useOnly(c); console.log(`recheck S${k + 1} ${short(c?.value)}: header ${await headerOk()}`); }
  }
  if (step === 'authkey') { // is the /iWrite/main?umap&authKey handover URL reusable for a 2nd session? (read-only; URL never printed)
    const short = (v?: string) => (v ? createHash('sha256').update(v).digest('hex').slice(0, 8) : 'none');
    const iw = async () => (await ctx.cookies()).find((c) => c.name === 'JSESSIONID' && c.path === '/iWrite');
    const headerOk = async () => { const r = await ctx.request.get('/iWrite/coc/createNewCocPolicy'); return (await r.text()).includes('cocHeaderForm') ? 'OK' : `NO (${r.url().replace(/\?.*/, '')})`; };
    const c2 = await browser.newContext({ baseURL: process.env.BASE_URL });
    const l = await c2.newPage();
    let mainUrl = '';
    l.on('request', (r) => { if (/\/iWrite\/main\?/.test(r.url())) mainUrl = r.url(); });
    await login(l, process.env.IINSURE_USER!, process.env.IINSURE_PASSWORD!);
    console.log('captured handover URL:', mainUrl ? `yes (params: ${[...new URL(mainUrl).searchParams.keys()].join(', ')})` : 'no');
    const s1 = (await c2.cookies()).find((c) => c.name === 'JSESSIONID' && c.path === '/iWrite');
    // replay in the first context with its iWrite cookie cleared
    await ctx.clearCookies({ name: 'JSESSIONID', path: '/iWrite' });
    const r = await ctx.request.get(mainUrl);
    const s2 = await iw();
    console.log(`replay: status ${r.status()} landed ${r.url().replace(/\?.*/, '')} new session ${short(s2?.value)} (orig ${short(s1?.value)}) header ${await headerOk()}`);
    const r2 = await c2.request.get('/iWrite/coc/createNewCocPolicy');
    console.log('original session still OK:', (await r2.text()).includes('cocHeaderForm'));
  }
  if (step === 'authkey5') { // replay the handover URL 4x (now) and once more after REPLAY_DELAY_S; all sessions must stay valid. Read-only.
    const short = (v?: string) => (v ? createHash('sha256').update(v).digest('hex').slice(0, 8) : 'none');
    const c2 = await browser.newContext({ baseURL: process.env.BASE_URL });
    const l = await c2.newPage();
    let mainUrl = '';
    l.on('request', (r) => { if (/\/iWrite\/main\?/.test(r.url())) mainUrl = r.url(); });
    await login(l, process.env.IINSURE_USER!, process.env.IINSURE_PASSWORD!);
    const jars = [c2];
    const mint = async (label: string) => {
      const c = await browser.newContext({ baseURL: process.env.BASE_URL }); // empty cookie jar = no session
      const r = await c.request.get(mainUrl);
      const s = (await c.cookies()).find((x) => x.name === 'JSESSIONID' && x.path === '/iWrite');
      const ok = (await (await c.request.get('/iWrite/coc/createNewCocPolicy')).text()).includes('cocHeaderForm');
      console.log(`${label}: status ${r.status()} session ${short(s?.value)} header ${ok ? 'OK' : 'NO'}`);
      jars.push(c);
    };
    for (let k = 2; k <= 5; k++) await mint(`replay ${k - 1} (now)`);
    const delay = Number(process.env.REPLAY_DELAY_S ?? 0);
    if (delay) { await new Promise((r) => setTimeout(r, delay * 1000)); await mint(`replay after ${delay} s`); }
    const ids = await Promise.all(jars.map(async (c) => (await c.cookies()).find((x) => x.name === 'JSESSIONID' && x.path === '/iWrite')?.value));
    console.log('distinct sessions:', new Set(ids).size, 'of', ids.length);
    for (const [k, c] of jars.entries()) console.log(`recheck session ${k + 1}: header ${(await (await c.request.get('/iWrite/coc/createNewCocPolicy')).text()).includes('cocHeaderForm') ? 'OK' : 'NO'}`);
  }
  if (step === 'idle') { // idle timeout of a replayed iWrite session: one untouched session per checkpoint (read-only)
    const c0 = await browser.newContext({ baseURL: process.env.BASE_URL });
    const l = await c0.newPage();
    let mainUrl = '';
    l.on('request', (r) => { if (/\/iWrite\/main\?/.test(r.url())) mainUrl = r.url(); });
    await login(l, process.env.IINSURE_USER!, process.env.IINSURE_PASSWORD!);
    const marks = (process.env.IDLE_MIN ?? '10,20,30,40,60,90').split(',').map(Number);
    const jars = [];
    for (const m of marks) { const c = await browser.newContext({ baseURL: process.env.BASE_URL }); await c.request.get(mainUrl); jars.push({ m, c }); }
    console.log(`minted ${jars.length} sessions at ${new Date().toISOString()}`);
    const t0 = Date.now();
    for (const { m, c } of jars) {
      await new Promise((r) => setTimeout(r, Math.max(0, t0 + m * 60_000 - Date.now())));
      const ok = (await (await c.request.get('/iWrite/coc/createNewCocPolicy')).text()).includes('cocHeaderForm');
      console.log(`idle ${m} min: ${ok ? 'VALID' : 'EXPIRED'}`);
    }
  }
  if (step === 'redirect') { // what does a cookie-less replay of the handover link answer? (read-only; ids hashed)
    const c2 = await browser.newContext({ baseURL: process.env.BASE_URL });
    const l = await c2.newPage();
    let mainUrl = '';
    l.on('request', (r) => { if (/\/iWrite\/main\?/.test(r.url())) mainUrl = r.url(); });
    await login(l, process.env.IINSURE_USER!, process.env.IINSURE_PASSWORD!);
    const c3 = await browser.newContext({ baseURL: process.env.BASE_URL });
    const r = await c3.request.get(mainUrl, { maxRedirects: 0 });
    const h = r.headers();
    const hide = (v = '') => v.replace(/(jsessionid=|JSESSIONID=)([^;&\s]+)/gi, (_, a, b) => a + createHash('sha256').update(b).digest('hex').slice(0, 8)).replace(/authKey=[^&]+/, 'authKey=<redacted>');
    console.log('status', r.status(), '| location', hide(h['location']), '| set-cookie', hide(h['set-cookie']));
    const body = await r.text();
    const inBody = [...new Set([...body.matchAll(/jsessionid=([A-Za-z0-9._-]+)/gi)].map((m) => m[1]))];
    const ck = /JSESSIONID=([^;]+)/.exec(h['set-cookie'] ?? '')?.[1];
    console.log('ids in body:', inBody.length, '| body id == cookie id:', inBody.length === 1 && inBody[0] === ck);
  }
  if (step === 'landing') { // after a real login (menu click), what is the tab's address? (read-only; values redacted)
    const c2 = await browser.newContext({ baseURL: process.env.BASE_URL });
    const l = await c2.newPage();
    const nav: string[] = [];
    l.on('framenavigated', (f) => { if (f === l.mainFrame()) nav.push(f.url().replace(/(authKey|umap)=[^&]*/g, '$1=…')); });
    l.on('response', (r) => { if (/iWrite\/main|systemRedirect/.test(r.url())) nav.push(`  ${r.request().method()} ${r.status()} ${r.url().replace(/\?.*/, '')}${r.headers()['location'] ? ' -> ' + r.headers()['location'].replace(/\?.*/, '?…') : ''}`); });
    await login(l, process.env.IINSURE_USER!, process.env.IINSURE_PASSWORD!);
    await l.waitForTimeout(2000);
    console.log(nav.join('\n'));
    console.log('final address', l.url().replace(/(authKey|umap)=[^&]*/g, '$1=…'));
  }
  await browser.close();
}
main().catch((e) => { console.error(e.message); process.exit(1); });
