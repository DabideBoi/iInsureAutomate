// A local stand-in for iWrite: enough of its pages for the extension to post, authenticate, verify and print, with nothing
// real behind it. Same dialogs as the site (fade show/hide, result dialog opened from "dialogclose", bound AFTER close(),
// menu bounce on every page load) and the site's own jQuery files (static, fetched read-only from the real host).
// Each session holds ONE current policy.
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { PolicyRow } from '../src/excel';

export interface MockOptions { rows: PolicyRow[]; printMs?: number; handoverMs?: number; authMs?: (n: number) => number; drop?: (path: string, session: string) => boolean;
  /** Answer to the n-th print request: 'html' = an error page, 'hang' = no reply. Default: the PDF. */
  printReply?: (n: number, polno: string) => 'html' | 'hang' | undefined;
  extraSessions?: number } // how many the login link gives out besides the lead's
interface Pol { polno: string; cocNo: string; authNo: string; plate: string; hasRisk: boolean; posted: boolean }

const LIBS = ['base/jquery-1.4.2.min.js', 'base/jquery-ui.min.js'].map((f) => `<script src="/iWrite/struts/js/${f}"></script>`).join('');
const dialog = (id: string, buttons: string) =>
  `$('#${id}').dialog({autoOpen:false,modal:true,show:'fade',hide:'fade',draggable:false,resizable:false,closeOnEscape:false,buttons:${buttons}});`;

// Off the office network: the same public jQuery files from their CDN.
const CDN: Record<string, string> = { 'jquery-1.4.2.min.js': 'jquery-1.4.2.min.js', 'jquery-ui.min.js': 'ui/1.8.24/jquery-ui.min.js' };
async function siteScript(file: string) {
  const r = await fetch(`http://172.16.29.243/iWrite/struts/js/base/${file}`, { signal: AbortSignal.timeout(3000) }).catch(() => fetch(`https://code.jquery.com/${CDN[file]}`));
  return Buffer.from(await r.arrayBuffer());
}

export async function startMock(o: MockOptions) {
  const pols: Pol[] = [];
  const cur = new Map<string, Pol & { banner?: boolean }>(); // session -> policy being edited
  const log: { at: number; path: string; session: string }[] = [];
  const stat = { posts: 0, auths: 0, prints: 0, printsNow: 0, printsMax: 0 };
  const cache = new Map<string, Buffer>(); // filled before the first page: a slow download must not hold up the login page
  for (const f of Object.keys(CDN)) cache.set(`/iWrite/struts/js/base/${f}`, await siteScript(f));
  let sid = 0, extra = 0, mainSeen = 0; // the first login page is the lead's own

  const uniq = (f: (r: PolicyRow) => string | null) => [...new Set(o.rows.map(f).filter((v): v is string => !!v))];
  const sel = (id: string, values: string[], name = id) => `<select id="${id}" name="${name}"><option value="">-- Please Select --</option>${values.map((v) => `<option value="${v}">${v}</option>`).join('')}</select>`;
  const inp = (...ids: string[]) => ids.map((id) => `<input id="${id}" name="${id}">`).join('');
  const page = (body: string, script = '') => `<!doctype html><html><head><title>iWrite mock</title>${LIBS}</head><body><div id="top-nav" style="display:none">menu</div>${body}<script>$.ajaxSetup({cache:false});$(document).ready(function(){$('#top-nav').slideDown(250).effect('bounce',{},500);${script}});</script></body></html>`;

  const header = (banner?: boolean) => page(`${banner ? '<ul class="success"><li>Policy was successfully posted</li></ul>' : ''}
    <form id="cocHeaderForm" method="post" action="/iWrite/coc/savePolicy">
    ${sel('branchCode', uniq((r) => r.header.branch))}${sel('prodcode', uniq((r) => r.header.prod))}${sel('cocHeaderForm_policy_paymentPlan', uniq((r) => r.header.paymentPlan))}
    ${inp('masterClient', 'pol_assuredName1', 'pol_assuredName2', 'cocHeaderForm_client_address1', 'cocHeaderForm_client_address2', 'contactNumber', 'email', 'agentCode')}
    ${sel('province', uniq((r) => r.header.province))}${sel('postal', [])}${sel('cocHeaderForm_contactType', ['H', 'O', 'M'])}
    <input type="button" id="getAgent" value="Get Agent"><input type="submit" id="cocHeaderForm_0" value="Next"></form>
    <div id="getAgentDialog"></div>`,
  `$('#branchCode,#prodcode').change(function(){$.getJSON('getDynamicData',{x:this.value},function(){})});
   $('#province').change(function(){$.getJSON('getDynamicData',{p:this.value},function(d){$('#postal').empty().append('<option value="">-- Please Select --</option>');$.each(d.postal,function(i,v){$('<option/>').val(v).text(v).appendTo('#postal')})})});
   ${dialog('getAgentDialog', '{}')}
   $('#getAgent').click(function(){$('#getAgentDialog').dialog('open');$.get('/iWrite/getAgent',{},function(h){$('#getAgentDialog').html(h)})});`);
  const agentHtml = () => `${sel('branch_agent', uniq((r) => r.header.agent.branch))}${sel('category_agent', ['L'])}<input id="searchField_agent"><input type="button" value="Submit" onclick="$.get('/iWrite/agents',{},function(h){$('#agentListResult').html(h);$('#agtlist tbody tr').click(function(){$('#agentCode').val($(this).find('td:first').text());$('#getAgentDialog').dialog('close')})})"><div id="agentListResult"></div>`;
  const agents = () => `<table id="agtlist"><tbody>${uniq((r) => r.header.agent.code).map((c) => `<tr><td>${c}</td><td>AGENT</td></tr>`).join('')}</tbody></table>`;

  const riskForm = (p: Pol, action: string) => `<form id="carDetailsForm" method="post" action="${action}">
    ${sel('coverType_risk', ['06', '07'])}<input id="cocNumber_risk" value="${p.cocNo}">
    ${inp('carDetailsForm_motor_motor_authNumber', 'carDetailsForm_motor_motor_authFlag', 'assignee1', 'carDetailsForm_motor_motor_assignee2', 'plateNumber_risk', 'manufacturer_risk', 'makeModel_risk', 'vehicleColor_riskdetails', 'seats_risk', 'engineNumber_risk', 'chassisNumber_risk', 'mvNumber_risk')}
    ${sel('engineCapacity', ['L', 'M', 'H'])}${sel('bodyType_risk', uniq((r) => r.risk.bodyType))}${sel('yearModel_risk', uniq((r) => r.risk.yearModel))}${sel('carDetailsForm_motor_motor_vehicleType', uniq((r) => r.risk.vehicleType))}`;
  const details = (p: Pol) => page(`<div id="policyDetails"><input id="polno" value="${p.polno}"></div>
    <table id="list"><thead><tr><th>Risks</th></tr></thead><tbody>${p.hasRisk ? `<tr><td><input type="radio" class="selected" name="selected"></td><td>1</td><td>1</td><td>x</td><td>${p.plate}</td><td>x</td><td>x</td><td>${p.cocNo}</td><td>${p.authNo}</td></tr>` : ''}</tbody></table>
    <input type="button" id="new" value="New" onclick="$('#car').show()"><input type="button" id="show" value="Show Details" onclick="location='/iWrite/coc/viewRisk'">
    <form method="post" action="/iWrite/coc/postPolicy"><input type="submit" id="post" value="Post"></form>
    <div id="car" style="display:none">${riskForm(p, '/iWrite/coc/saveRisk')}<input type="submit" id="add" value="Add to List"></form></div>`);
  const viewRisk = (p: Pol) => page(`${riskForm(p, '/iWrite/coc/updateRisk')}<input type="submit" id="update" value="Update to List"></form>
    <a id="primeOneAuthenticateButton">Authenticate</a>
    <div id="primeOneAuthenticateDialog">${sel('primeOneRegType', ['N', 'R'])}${sel('primeOneMvType', uniq((r) => r.risk.auth?.mvType ?? null))}${sel('primeOneTaxType', ['0', '1', '2', '3'])}${sel('primeOneMvPremType', ['1', '2', '3', '4', '5', '6', '7'])}</div>
    <div id="authConfirmationDialog">COC Authentication Successful</div>`,
  `${dialog('primeOneAuthenticateDialog', `{'Submit':function(){$.getJSON('callPrimeOneCocAuthenticationApi',{},function(r){
      $('#primeOneAuthenticateDialog').dialog('close');
      $('#primeOneAuthenticateDialog').bind('dialogclose',function(){$('#carDetailsForm_motor_motor_authNumber').val(r.authNo);$('#carDetailsForm_motor_motor_authFlag').val('P');$('#authConfirmationDialog').dialog('open')})})}}`)}
   ${dialog('authConfirmationDialog', `{'OK':function(){$('#authConfirmationDialog').dialog('close')}}`)}
   $('#primeOneAuthenticateButton').click(function(){$('#primeOneAuthenticateDialog').dialog('open')});`);
  const module = () => page(`<select id="fieldToSearch"><option value="-1"></option><option value="polno">Policy</option></select>
    <select id="fieldFilter"><option value="-1"></option><option value="WO">WO</option><option value="WA">WA</option></select><input id="searchValue"><input type="button" id="iwr009_1_l" value="Search">
    <input type="hidden" id="frmItems_buttontag"><input type="hidden" id="policyNumberId"><input type="button" id="printCocId" value="Print COC"><div id="cocListResult"></div>
    <div id="printNoticeDialog"><select id="letterheadValidation"><option value="N">N</option><option value="Y">Y</option></select><select id="dateValidation"><option value="N">N</option><option value="Y">Y</option></select></div>
    <form id="printCocForm" method="post" action="/iWrite/printCoc" target="_blank"><input type="hidden" name="polno" id="printPolno"></form>`,
  `$('#iwr009_1_l').click(function(){var f=$('#fieldFilter').val();$.get('/iWrite/searchCoc',{v:$('#searchValue').val(),f:f},function(h){$('#frmItems_buttontag').val(f);$('#cocListResult').html(h);
     $('input.policyClassId').click(function(){$('#policyNumberId').val(this.checked?this.value:'')})})});
   ${dialog('printNoticeDialog', `{'Submit':function(){$('#printPolno').val($('#policyNumberId').val());$('#printCocForm')[0].submit();$('#printNoticeDialog').dialog('close')},'Cancel':function(){$('#printNoticeDialog').dialog('close')}}`)}
   $('#printCocId').click(function(){$('#printNoticeDialog').dialog('open')});`);
  const grid = (v: string, f: string) => {
    const hits = pols.filter((p) => p.polno === v && (f === 'WA') === !!p.authNo);
    return `<table id="list"><tbody>${hits.map((p) => `<tr><td><input type="checkbox" class="policyClassId" name="objectId" value="${p.polno}"></td><td>AL</td><td>PTP</td><td>${p.polno}</td><td>1</td><td>1</td><td>${p.cocNo}</td><td>${p.authNo}</td><td>${p.plate}</td></tr>`).join('') || '<tr class="nodata"><td>Nothing found</td></tr>'}</tbody></table>`;
  };

  const readBody = (req: IncomingMessage) => new Promise<URLSearchParams>((ok) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => ok(new URLSearchParams(b))); });
  const later = (ms: number) => new Promise((r) => setTimeout(r, ms));

  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://172.16.29.243');
    const [path, inUrl] = url.pathname.split(';jsessionid=');
    const cookie = /JSESSIONID=([^;]+)/.exec(req.headers.cookie ?? '')?.[1];
    const session = inUrl ?? cookie ?? `S${++sid}`;
    const html = (body: string, headers: Record<string, string> = {}) => { res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store', ...headers }); res.end(body); };
    const go = (to: string) => { res.writeHead(302, { location: to }); res.end(); };
    if (path.startsWith('/iWrite/struts/')) { // the site's own static jQuery, unchanged
      res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'max-age=3600' });
      return res.end(cache.get(path));
    }
    log.push({ at: Date.now(), path, session });
    if (o.drop?.(path, session)) { // the server answered, the reply got lost: the page never loads and its one-time banner is gone
      if (path === '/iWrite/coc/createNewCocPolicy') cur.delete(session);
      return req.socket.destroy();
    }
    const body = req.method === 'POST' ? await readBody(req) : new URLSearchParams();
    const p = cur.get(session);
    switch (path) {
      case '/iWrite/main': // replayable login link: no cookie = a new session, named in the page's links
        if (!cookie) await later(o.handoverMs ?? 0);
        if (!cookie && mainSeen++ && ++extra > (o.extraSessions ?? Infinity)) return html(page('Session limit'));
        return html(page(`<a href="/iWrite/coc/createNewCocPolicy${cookie ? '' : `;jsessionid=${session}`}">COC</a>`), cookie ? {} : { 'set-cookie': `JSESSIONID=${session}; Path=/iWrite; HttpOnly` });
      case '/iWrite/coc/createNewCocPolicy': { const b = p?.banner; cur.delete(session); return html(header(b)); }
      case '/iWrite/coc/getDynamicData': await later(30); res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ postal: uniq((r) => r.header.postal) }));
      case '/iWrite/getAgent': await later(50); return html(agentHtml());
      case '/iWrite/agents': await later(50); return html(agents());
      case '/iWrite/coc/savePolicy': {
        await later(300);
        const n: Pol = { polno: String(900000001 + pols.length), cocNo: String(91000000000001 + pols.length), authNo: '', plate: '', hasRisk: false, posted: false };
        pols.push(n); cur.set(session, n);
        return go('/iWrite/coc/viewPolicyDetails');
      }
      case '/iWrite/coc/viewPolicyDetails': return p ? html(details(p)) : go('/iWrite/coc/createNewCocPolicy');
      case '/iWrite/coc/saveRisk': await later(300); Object.assign(p!, { hasRisk: true, plate: body.get('plateNumber_risk') }); return go('/iWrite/coc/viewPolicyDetails?success=true');
      case '/iWrite/coc/viewRisk': return html(viewRisk(p!));
      case '/iWrite/coc/callPrimeOneCocAuthenticationApi': { const n = ++stat.auths; await later(o.authMs?.(n) ?? 1000); } res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ authNo: `LTMS-${p!.polno}`, successMessage: 'success', errorMessage: null }));
      case '/iWrite/coc/updateRisk': await later(300); p!.authNo = body.get('carDetailsForm_motor_motor_authNumber') ?? ''; return go('/iWrite/coc/viewPolicyDetails?success=true');
      case '/iWrite/coc/postPolicy': await later(500); stat.posts++; p!.posted = true; cur.set(session, Object.assign(p!, { banner: true })); return go('/iWrite/coc/createNewCocPolicy');
      case '/iWrite/generateCsv': return html(module());
      case '/iWrite/searchCoc': await later(50); return html(grid(url.searchParams.get('v') ?? '', url.searchParams.get('f') ?? ''));
      case '/iWrite/printCoc':
        stat.prints++; stat.printsMax = Math.max(stat.printsMax, ++stat.printsNow);
        { const how = o.printReply?.(stat.prints, body.get('polno') ?? '');
          if (how === 'hang') { req.socket.on('close', () => { stat.printsNow--; }); return; }
          await later(o.printMs ?? 1000); stat.printsNow--;
          if (how === 'html') return html(page('System error')); }
        res.writeHead(200, { 'content-type': 'application/pdf' }); return res.end('%PDF-1.4\n%%EOF\n');
      default: res.writeHead(404); return res.end();
    }
  });
  server.keepAliveTimeout = 60_000;
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return { port: (server.address() as AddressInfo).port, pols, log, stat, close: () => { server.closeAllConnections(); server.close(); } };
}
