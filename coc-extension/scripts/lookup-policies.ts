// Read-only: looks up already-posted policies in COC Module and writes e2e/policies.local.json (gitignored, not in dist/).
// Usage: npx tsx scripts/lookup-policies.ts 100470960 100470980
import { writeFileSync } from 'node:fs';
import { config } from 'dotenv';
import { chromium } from '@playwright/test';
import { login, openNewCoc } from '../../src/flows';
import { COC_GRID, COC_MODULE as CM } from '../../src/selectors';

config({ path: '../.env', quiet: true });
const polnos = process.argv.slice(2);
async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage({ baseURL: process.env.BASE_URL });
  await login(page, process.env.IINSURE_USER!, process.env.IINSURE_PASSWORD!);
  await openNewCoc(page);
  await page.goto(CM.url);
  const out: object[] = [];
  for (const polno of polnos) {
    for (const filter of ['WA', 'WO']) {
      await page.selectOption(CM.field, 'polno');
      await page.selectOption(CM.filter, filter);
      await page.fill(CM.value, polno);
      const marker = await page.evaluate((sel) => { const el = document.querySelector(sel)?.firstElementChild as any; return (el.__m ??= Math.random()); }, CM.results).catch(() => 0);
      await page.click(CM.submit);
      await page.waitForFunction(([sel, m]) => { const el = document.querySelector(sel)?.firstElementChild as any; return !el || el.__m !== m; }, [CM.results, marker]);
      await page.waitForFunction(([sel, f]) => (document.querySelector(sel) as HTMLInputElement)?.value === f, [CM.filterUsed, filter]);
      await page.waitForSelector(`${CM.noData}, ${CM.rowCheckbox}`);
      const rows = await page.$$eval(`${CM.gridRows}:not(${CM.noData})`, (trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => (td.textContent ?? '').replace(/\s+/g, ' ').trim())));
      if (rows.length === 1 && rows[0][COC_GRID.polno] !== polno) throw new Error(`${polno}: grid shows ${rows[0][COC_GRID.polno]} (stale result)`);
      if (rows.length === 1) {
        const c = rows[0];
        out.push({ polno, branch: c[COC_GRID.branch], prod: c[COC_GRID.prod], cocNo: c[COC_GRID.cocNo], authNo: c[COC_GRID.authNo] });
        break;
      }
      if (rows.length > 1) throw new Error(`${polno}: ${rows.length} rows (one vehicle per policy expected)`);
    }
  }
  await browser.close();
  if (out.length !== polnos.length) throw new Error(`found ${out.length} of ${polnos.length} policies`);
  writeFileSync('e2e/policies.local.json', JSON.stringify(out, null, 2));
  console.log(`wrote e2e/policies.local.json with ${out.length} policies`);
}
main().catch((e) => { console.error(e.message); process.exit(1); });
