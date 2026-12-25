// The hidden printer's page (offscreen document: no tab, no window, nothing to click). It only holds iWrite's COC Module;
// content.ts runs the print loop inside it. After "load", so opening this page never waits for iWrite.
import { COC_MODULE } from '../../src/selectors';

addEventListener('load', () => {
  const f = document.createElement('iframe');
  f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-modals'); // no top navigation: a frame-busting script cannot replace this page
  f.width = '1200';
  f.height = '900';
  f.src = new URLSearchParams(location.search).get('origin') + COC_MODULE.url;
  document.body.append(f);
});
