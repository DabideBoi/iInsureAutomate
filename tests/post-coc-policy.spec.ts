import { readFileSync } from 'node:fs';
import { test } from '@playwright/test';
import {
  addRisk, fillHeader, goToDetails, login, openNewCoc, postPolicy, readRiskRow,
  type HeaderInput, type RiskInput,
} from '../src/flows';

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env var ${name} (see .env.example)`);
  return v;
}

// Every run saves a real policy, so "<unique>" values get a fresh token each run.
// "<unique>" = 8 chars; "<unique:12>" = 12 chars (the authentication number must be exactly 12).
const unique = Date.now().toString(36) + Math.random().toString(36).slice(2);
const fill = (json: string) =>
  json.replace(/<unique(?::(\d+))?>/g, (_, n) => unique.slice(-(Number(n) || 8)).toUpperCase());
const skipPost = process.env.SKIP_POST !== 'false'; // anything but an explicit "false" skips Post

test('post COC policy', async ({ page }, testInfo) => {
  const data: { header: HeaderInput; risk: RiskInput } = JSON.parse(
    fill(readFileSync(env('COC_DATA'), 'utf8')),
  );
  let polno = '(not saved yet)';
  const result: Record<string, unknown> = { polno, posted: false };

  try {
    await test.step('Login', () => login(page, env('IINSURE_USER'), env('IINSURE_PASSWORD')));
    await test.step('Open COC', () => openNewCoc(page));
    await test.step('Fill Header', () => fillHeader(page, data.header));
    await test.step('Next', async () => {
      polno = await goToDetails(page);
      result.polno = polno;
      console.log(`Policy no.: ${polno}`);
    });
    await test.step('Add vehicle', async () => {
      await addRisk(page, data.risk);
      result.row = await readRiskRow(page);
      console.log(`COC no.: ${(result.row as { cocNo: string }).cocNo}`);
    });
    if (skipPost) {
      console.log('SKIP_POST is not "false": Post skipped.');
    } else {
      await test.step('Post', async () => {
        await postPolicy(page);
        result.posted = true;
      });
    }
  } catch (e) {
    // A failure after Next leaves a saved, unposted policy that must be cleaned up by hand.
    if (polno !== '(not saved yet)') {
      throw new Error(`${(e as Error).message}\nUnposted policy left behind: ${polno}`);
    }
    throw e;
  } finally {
    await testInfo.attach('result.json', {
      body: JSON.stringify(result, null, 2),
      contentType: 'application/json',
    });
  }
});
