// CHROMIUM=/path/to/chromium node tools/check_feedback.js
// Exercise the shipped UI in Chromium. All rows, permissions and HTTP responses
// below are synthetic. This does not test deployed RLS, Auth or Storage policies.
'use strict';
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const site = 'http://127.0.0.1/timber-empire/';

const stagedCloud = process.argv.includes('--staged') && require('./staged_cloud')();
function fixture({admin, staged}) {
  const uid = crypto.randomUUID(), author = admin ? crypto.randomUUID() : uid;
  const now = '2026-01-01T00:00:00Z';
  const file = {name:'example.txt', type:'text/plain', path:author + '/1_0_example.txt'};
  const report = {id:crypto.randomUUID(), created_at:now, user_id:author, status:'new',
    title:'<b>sample</b>', description:'<b>description</b>', username:'Fixture',
    attachments:[file], game_context:{resources:{coins:'<b>2</b>'}}};
  // Neither a malformed entry nor an object outside the author's directory
  // should be sent to the signing endpoint or displayed in the inbox.
  const other = {...report, id:crypto.randomUUID(), title:'Other', status:'in_progress',
    attachments:[null,{...file,path:crypto.randomUUID()+'/2_0_example.txt'}]};
  const q = window.qa = {events:[], errors:[], live:true, claims:0, original:report, mode:'deny', rows:[report,other]};
  const incoming = admin ? 'tester' : 'admin', own = admin ? 'admin' : 'tester';
  const messages = [{id:crypto.randomUUID(), report_id:report.id, body:'<b>message</b>',
    created_at:now, sender_role:incoming, read_by_admin:false, read_by_tester:false}];
  if (!admin) messages.push({...messages[0],id:crypto.randomUUID(),report_id:other.id,body:'Second thread'});
  q.arrive = () => messages.push({...messages[0], id:crypto.randomUUID(), body:'Next reply'});
  q.undoArrival = () => messages.pop();
  const check = (ok, name) => { if (!ok) q.errors.push(name); };
  const reply = data => Response.json(data);
  const denied = () => Response.json({message:'Fixture denied'}, {status:403});
  const feedback = crypto.randomUUID();
  const local = window.fetch.bind(window);
  window.fetch = async (url, opts = {}) => {
    const u = new URL(url,location.href);
    if (u.origin===location.origin) return local(url,opts);
    const {pathname:p,searchParams:params} = u;
    if (!staged && p==='/rest/v1/game_saves') return reply([]);
    const method = opts.method || 'GET';
    const body = typeof opts.body === 'string' ? JSON.parse(opts.body) : {};
    const h = new Headers(opts.headers);
    // An untrusted local role must not override the claim from the server.
    if (p==='/auth/v1/token') return reply({access_token:'mock', refresh_token:'mock',
      user:{id:uid,email:'fixture@example.invalid',app_metadata:{role:staged||admin?'admin':'tester'}}});
    if (p==='/rest/v1/rpc/te_claim') {
      q.claims++;
      return reply({ok:true,user_id:uid,epoch:1,token:'fixture',feedback_id:feedback,admin,save_data:null});
    }
    if (p==='/rest/v1/rpc/te_session') {
      if (body.p_op==='heartbeat') q.events.push('heartbeat');
      return reply(q.live ? {ok:true} : {ok:false,reason:'stale'});
    }
    if (p.startsWith('/storage/v1/object/')) {
      check(!h.has('x-client-info'),'feedback proof sent to Storage');
      if (p==='/storage/v1/object/sign/feedback-attachments') {
        check(admin && body.paths.length===1 && body.paths[0]===file.path,'unexpected signing scope');
        return reply([]);
      }
      if (staged) check(q.events.at(-1)==='heartbeat' && q.live, 'missing Storage preflight');
      if (method==='POST') {
        check(!admin && p.startsWith('/storage/v1/object/feedback-attachments/'+uid+'/') &&
          h.get('x-upsert')==='false','unexpected file upload');
        q.events.push('upload');
        return reply({});
      }
      if (method==='DELETE') {
        check(admin && p==='/storage/v1/object/feedback-attachments' &&
          body.prefixes?.length===1 && body.prefixes[0]===file.path, 'unexpected file removal');
        q.events.push('remove-file');
        return q.mode==='storage-deny' ? denied() : reply([{name:file.path}]);
      }
    }
    if (method!=='GET') {
      if (staged) check(h.get('x-client-info')==='te-v5/'+feedback, 'missing write proof');
      if (!q.live) { q.events.push('denied'); return denied(); }
    }
    if (p==='/rest/v1/feedback_reports') {
      if (method==='GET') {
        if (!admin) check(params.get('id')?.startsWith('in.('), 'non-admin read of inbox');
        if (q.delay) await new Promise(resolve=>{q.resume=resolve;});
        return reply(q.rows.filter(r=>!params.has('status') || params.get('status')==='eq.'+r.status));
      }
      if (method==='POST') {
        check(body.user_id===uid && body.attachments?.length===1 && body.attachments[0].path.startsWith(uid+'/') &&
          body.game_context?.url===location.origin+location.pathname && body.game_context?.era===1,'feedback context');
        q.events.push('submit');
        return reply([]);
      }
      check(admin && params.get('id')==='eq.'+report.id,'incorrect report scope');
      if (method==='DELETE') {
        q.events.push('remove-row');
        check(h.get('prefer')?.includes('return=representation'),'missing row confirmation');
        if (q.mode==='deny') return denied();
        if (q.mode==='empty') return reply([]);
        if (q.mode==='wrong') return reply([{...report,id:other.id}]);
        if (q.mode==='many') return reply([report,other]);
        q.rows=[other];
        if (q.mode==='foreign') return reply([{...report,attachments:[{...file,path:uid+'/1_0_example.txt'}]}]);
        return reply([report]);
      }
    }
    if (p==='/rest/v1/feedback_messages') {
      const thread=params.get('report_id');
      if (method==='GET') {
        if (!thread && !admin) check(params.get('sender_role')==='eq.admin','incorrect player inbox');
        if (q.delayThread && thread==='eq.'+report.id) {
          q.delayThread=false;
          await new Promise(resolve=>{q.resumeThread=resolve;});
        }
        return reply(messages.filter(m=>(!thread || thread==='eq.'+m.report_id)
          && (!params.has('sender_role') || params.get('sender_role')==='eq.'+m.sender_role)
          && (!params.has('read_by_admin') || !m.read_by_admin)));
      }
      if (method==='PATCH') {
        const col = admin ? 'read_by_admin' : 'read_by_tester';
        const target=!admin && q.resumeThread ? messages[1] : messages[0];
        check(thread==='eq.'+target.report_id && params.get('sender_role')==='eq.'+incoming &&
          params.get(col)==='eq.false' && Object.keys(body).length===1 && body[col]===true,'wrong read receipt');
        target[col]=true;
        q.events.push('read');
        return reply([]);
      }
      if (method==='POST') {
        check(body.report_id===report.id && body.sender_id===uid && body.sender_role===own, 'wrong sender or thread');
        messages.push({...body,created_at:now,id:crypto.randomUUID()});
        q.events.push('reply');
        return reply([]);
      }
    }
    q.errors.push('unexpected mock request');
    return denied();
  };
}

async function run(browser, admin) {
  const ctx=await browser.newContext({viewport:{width:1280,height:800},serviceWorkers:'block'});
  const errors=[];
  try {
    await ctx.route('**/*',route=>{
      const url=route.request().url();
      const file=path.resolve(root,new URL(url).pathname.slice('/timber-empire/'.length)||'index.html');
      if (stagedCloud && url.startsWith(site) && file===path.join(root,'js/cloud.js'))
        return route.fulfill({body:stagedCloud,contentType:'application/javascript'});
      if (url.startsWith(site) && file.startsWith(root+path.sep)) return route.fulfill({path:file});
      errors.push('unexpected network request');
      return route.abort();
    });
    await ctx.addInitScript(fixture, {admin,staged:!!stagedCloud});
    const p=await ctx.newPage();
    p.on('pageerror',e=>errors.push(e.message));
    p.on('response',r=>{if(!r.ok())errors.push('asset response '+r.status());});
    const events=()=>p.evaluate(()=>qa.events.filter(e=>e!=='heartbeat'));
    const click=s=>p.locator(s).first().click();
    await p.goto(site+'?fixture=local#fixture');
    await p.fill('#authLogin','Fixture');
    await p.fill('#authPass','fixture');
    await click('#authSubmit');
    await p.waitForFunction(()=>window.TE?.game?.snapshot && TE.Cloud.active() && !document.getElementById('authOverlay'));
    if (await p.isVisible('#tvSkip')) await click('#tvSkip');
    assert.equal(await p.evaluate(()=>TE.Cloud.isAdmin()),admin);
    if (admin) {
      await click('#adminBtn');
      await click('#adminModal [data-tab="fb"]');
      await p.waitForSelector('#fbList article');
      assert.equal(await p.locator('#fbList article').count(),2);
      assert.equal(await p.locator('#fbList .cl-att').count(),1);
      assert.equal(await p.locator('.cl-fb-title b,.cl-fb-desc b,.cl-fb-res b').count(),0);
      assert.match(await p.innerText('#fbCount'),/Всего: 2 · новых: 1/);
      await click('[data-chat]');
    } else {
      await p.evaluate(()=>TE.Cloud.openAdmin('fb'));
      assert.equal(await p.locator('#adminBtn,#adminModal,#qDebug,#ffBtn').count(),0);
      assert.equal(await p.evaluate(()=>TE.game.setSimScale(10)),1);
      await p.waitForSelector('#chatBadge:not([hidden])');
      assert.equal(await p.innerText('#chatBadge'),'2');
      assert.doesNotMatch(await p.textContent('#toast'),/администратора|ответ на обращение/i);
      await p.evaluate(async()=>{qa.arrive();await TE.Cloud.pollChat();});
      assert.equal(await p.innerText('#chatBadge'),'3');
      assert.match(await p.textContent('#toast'),/Пришёл ответ на обращение/);
      await p.evaluate(async()=>{document.querySelector('#toast').replaceChildren();await TE.Cloud.pollChat();});
      assert.equal(await p.textContent('#toast'),'');
      await p.evaluate(()=>qa.undoArrival());
      await click('#feedbackBtn');
      await click('#fbSend');
      assert.match(await p.innerText('#fbErr'),/заголовок/);
      await p.fill('#fbTitle','Fixture');
      await p.fill('#fbDesc','Synthetic feedback');
      await p.setInputFiles('#fbFiles',{name:'example.txt',mimeType:'text/plain',buffer:Buffer.from('demo')});
      await click('#fbSend');
      await p.waitForSelector('#feedbackModal',{state:'detached'});
      assert.deepEqual(await events(),['upload','submit']);
      await click('#chatBtn');
    }
    await p.waitForSelector('.cl-msg-b');
    assert.equal(await p.innerText('.cl-msg-b'),'<b>message</b>');
    await p.fill('#chText','Synthetic reply');
    await click('#chSend');
    await p.waitForSelector('.cl-msg.is-mine');
    assert.deepEqual((await events()).slice(-2),['read','reply']);
    await click('#chatModal [data-close]');
    if (admin) {
      await click('[data-del]');
      assert.match(await p.innerText('.cl-confirm'),/переписк.*вложени/);
      await click('[data-no]');
      assert.deepEqual(await events(),['read','reply']);
      for (const mode of ['deny','empty','wrong','many','foreign','storage-deny','ok']) {
        await p.evaluate(mode=>{qa.mode=mode;qa.events=[];},mode);
        await click('[data-del]');
        await click('[data-yes]');
        await p.waitForSelector('[data-yes]',{state:'detached'});
        const notRemoved=['deny','empty','wrong','many'].includes(mode);
        const expected=['remove-row'];
        if (['storage-deny','ok'].includes(mode)) expected.push('remove-file');
        assert.deepEqual(await events(),expected,mode);
        assert.equal(await p.locator('#fbList article').count(),notRemoved?2:1,mode);
        if (!notRemoved) {
          await p.evaluate(()=>{qa.rows.unshift(qa.original);});
          await click('#fbRefresh');
          await p.waitForSelector('#fbList article:nth-child(2)');
        }
      }
      await click('[data-del]');
      await p.evaluate(()=>{qa.live=false;qa.events=[];document.querySelector('[data-yes]').click();});
      await p.waitForFunction(()=>qa.events.includes('denied') || !TE.Cloud.active());
      assert.equal(await p.evaluate(()=>qa.rows.length),2);
      assert(!(await events()).includes('remove-file'));
    } else {
      // A response to an earlier thread must never appear under a new title.
      await p.evaluate(()=>{qa.delayThread=true;});
      await click('#chatBtn');
      await p.waitForFunction(()=>!!qa.resumeThread);
      await p.selectOption('#chSel',{index:1});
      await p.evaluate(()=>qa.resumeThread());
      await p.waitForSelector('.cl-msg-b');
      assert.equal(await p.innerText('.cl-msg-b'),'Second thread');
      assert.equal(await p.locator('.cl-msg-b').count(),1);
      assert.deepEqual((await events()).slice(-2),['reply','read']);
      await click('#chatModal [data-close]');
    }
    if (!stagedCloud) {
      assert.deepEqual(await p.evaluate(()=>qa.errors),[]);
      assert.deepEqual(errors,[]);
      assert.equal(await p.evaluate(()=>qa.claims),0);
      console.log(admin?'REST: scoped admin inbox and deletion checks OK':'REST: chat threading and player feedback OK');
      return;
    }
    if (!admin) {
      // The late chat-open response must not recreate a modal on the stale tab.
      await p.evaluate(()=>{qa.delay=true;});
      await click('#chatBtn');
      await p.waitForFunction(()=>!!qa.resume);
      await click('#feedbackBtn');
      await p.evaluate(()=>{qa.live=false;});
    }
    await p.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await p.waitForSelector('#sessionPanel');
    const before=await events();
    await p.evaluate(()=>{
      qa.resume?.();
      TE.Cloud.openFeedback();
      TE.Cloud.openAdmin('fb');
      TE.Cloud.pollChat();
      window.dispatchEvent(new Event('focus'));
    });
    await p.keyboard.press('Escape');
    assert.equal(await p.innerText('#sessionText'),'Вы вошли в другой сессии');
    assert.equal(await p.locator('#sessionPanel button,#adminModal,#chatModal,#feedbackModal').count(),0);
    assert.equal(await p.evaluate(()=>TE.Cloud.active() || TE.Cloud.isAdmin()),false);
    assert.equal(await p.evaluate(()=>qa.claims),1);
    assert.deepEqual(await events(),before);
    assert.deepEqual(await p.evaluate(()=>qa.errors),[]);
    assert.deepEqual(errors,[]);
    console.log(admin?'Admin inbox, chat, scoped deletion and stale refusal OK':'Player feedback, chat, claim role and stale UI OK');
  } finally { await ctx.close(); }
}

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM || process.env.CHROMIUM_PATH || undefined});
  try { await run(browser,false); await run(browser,true); }
  finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
