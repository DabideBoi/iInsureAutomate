import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist', { recursive: true });
await build({
  entryPoints: ['src/content.ts', 'src/page-hook.ts', 'src/background.ts'],
  outdir: 'dist',
  bundle: true,
  format: 'iife', // content scripts are classic scripts, not modules
  target: 'chrome110',
});
cpSync('manifest.json', 'dist/manifest.json');
cpSync('template/coc-template.xlsx', 'dist/coc-template.xlsx');
