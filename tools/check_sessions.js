'use strict';
// Isolated, disposable PostgreSQL cluster. No application DSN or production API.
// See backend/README.md. Run as an unprivileged user with initdb + pg_ctl on PATH.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const {execFileSync} = require('node:child_process');
const {randomUUID} = require('node:crypto');
const assert = require('node:assert/strict');
const {Client} = require('pg');
const dir = fs.mkdtempSync(path.join(os.tmpdir(),'te-db-'));
const data = path.join(dir,'data'), clients=[];
const root = path.join(__dirname,'..');
const sql = name => fs.readFileSync(path.join(root,'backend',name+'.sql'),'utf8');
const fixture = `
  create role anon;
  create role authenticated;
  create schema auth;
  create table auth.users(id uuid primary key);
  create table auth.sessions(id uuid primary key, user_id uuid references auth.users(id), not_after timestamptz);
  create function auth.jwt() returns jsonb language sql stable as $$
    select current_setting('request.jwt.claims',true)::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$
    select (auth.jwt()->>'sub')::uuid $$;
  grant usage on schema auth to authenticated;
  create table game_saves(user_id uuid primary key, username text, save_data jsonb, era int, step int, updated_at timestamptz);
  create table feedback_reports(id int primary key,user_id uuid);
  create table feedback_messages(id int primary key,report_id int references feedback_reports(id) on delete cascade,user_id uuid);
  alter table game_saves enable row level security;
  alter table feedback_reports enable row level security;
  alter table feedback_messages enable row level security;
  create policy own on game_saves to authenticated using (auth.uid()=user_id);
  create policy own on feedback_reports to authenticated using (auth.uid()=user_id);
  create policy own on feedback_messages to authenticated using (auth.uid()=user_id);
  grant all on game_saves,feedback_reports,feedback_messages to authenticated;
`;
async function db() {
  const c = new Client({host:dir,port:5432,database:'postgres',user:'fixture',ssl:false});
  await c.connect();
  clients.push(c);
  return c;
}
const single = async (c,q,v) => (await c.query(q,v)).rows[0].answer;
const claim = c => single(c,'select te8_claim() answer');
const resume = (c,n) => single(c,'select te8_resume($1) answer',[n]);
const op = (c,l,k,n=0,s=null) => single(c,'select te8_session($1,$2,$3,$4,$5) answer',[k,l.epoch,l.token,n,s]);
const denied = promise => assert.rejects(promise, e => e.code==='42501');
const save = coins => ({v:1,era:1,state:{coins,era:1,incomeMult:1},step:2,quests:{i:2},buildings:[],workers:[],tiles:[],fog:{owned:[]}});
async function test(owner) {
  await owner.query(fixture);
  const install = sql('v8/20261231120202_timber_session_v8');
  await owner.query(install);
  await owner.query(install);
  const enroll = async uid => owner.query('insert into te_v8.leases(user_id) values ($1) on conflict do nothing',[uid]);
  const user=async (id=randomUUID(),admin=false) => {
    const c=await db(), sid=randomUUID();
    await owner.query('insert into auth.users values ($1) on conflict do nothing',[id]);
    await owner.query('insert into auth.sessions values ($1,$2)',[sid,id]);
    await c.query('set role authenticated');
    await c.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({
      sub:id,session_id:sid,app_metadata:{role:admin?'admin':'tester',username:'fixture'},
      amr:[{method:'password',timestamp:Math.floor(Date.now()/1000)}]
    })]);
    return Object.assign(c,{uid:id,sid});
  };
  async function realExpiry() {
    const c=await user(); await enroll(c.uid); const l=await claim(c);
    const started=performance.now();
    // Row inspection does not extend the lease. No heartbeat for 90s.
    await owner.query('select 1');
    await new Promise(r=>setTimeout(r,89500));
    const before=await single(owner,'select expires_at>clock_timestamp() answer from te_v8.leases where user_id=$1',[c.uid]);
    const elapsed=performance.now()-started;
    await new Promise(r=>setTimeout(r,850));
    assert.equal((await op(c,l,'heartbeat')).reason,'expired');
    console.log('No heartbeat: live after',Math.round(elapsed),'ms?',before,'expired at check after',Math.round(performance.now()-started),'ms');
  }
  const expiry=process.argv.includes('--realtime') ? realExpiry() : null;
  const anon = await db();
  await anon.query('set role anon');
  await denied(claim(anon));
  await denied(resume(anon,1));
  const a=await user(), b=await user(a.uid), x=await user(undefined,true);
  await denied(a.query('select * from te_v8.leases'));
  assert.deepEqual(await claim(a),{mode:'rest'});
  await enroll(a.uid); await enroll(x.uid);
  // Hold a real legacy write across the first protected claim.
  await a.query('begin');
  await a.query("insert into game_saves(user_id,save_data) values (auth.uid(),$1)",[save(44)]);
  const first=claim(b);
  await a.query('select pg_sleep(.04)');
  await a.query('commit');
  assert.equal((await first).save_data.state.coins,44);
  const l=await claim(a);
  assert.equal(l.save_data.state.coins,44);
  assert.equal(l.admin,false);
  assert((await op(a,l,'save',1,save(51))).ok);
  assert.equal((await x.query('select * from game_saves')).rowCount,0);
  for (const query of ['insert into game_saves values (auth.uid())','update game_saves set era=2','delete from game_saves','truncate game_saves']) {
    await assert.rejects(a.query(query),e=>e.code===(query.startsWith('truncate')?'42501':'PT409'));
  }
  const xl=await claim(x);
  assert.equal(xl.admin,true);
  assert.equal(xl.save_data,null);
  assert.equal((await op(x,l,'save',2,save(99))).reason,'stale');
  assert.equal((await op(b,l,'save',2,save(99))).reason,'invalid');
  assert.equal((await op(a,l,'reset',2)).reason,'password');
  const proof=(c,v)=>c.query("select set_config('request.headers',$1,false)",[JSON.stringify({'x-client-info':'te-v8/'+v.feedback_id})]);
  await a.query('insert into feedback_reports values (2,auth.uid())'); // legacy feedback
  await proof(a,{feedback_id:randomUUID()});
  await denied(a.query('insert into feedback_reports values (1,auth.uid())'));
  await proof(a,l);
  await denied(a.query('truncate feedback_messages'));
  await a.query('insert into feedback_reports values (1,auth.uid())');
  await a.query('insert into feedback_messages values (1,1,auth.uid())');
  for (const bad of [null,{}, {...save(0),buildings:[{type:'boiler'}]}, {...save(0),state:{era:1,incomeMult:1,techs:{steam_cylinder:true}}}, {...save(0),era:2},{...save(0),state:{era:2,incomeMult:1}}, {...save(0),state:{era:1,incomeMult:5}}]) {
    assert.equal((await op(a,l,'save',2,bad)).reason,'invalid');
  }
  assert((await op(a,l,'save',3,save(52))).ok);
  assert.equal((await op(a,l,'save',2,save(51))).reason,'invalid');
  // Hold a save transaction open across an acquire. The snapshot MUST include it.
  await a.query('begin');
  assert((await op(a,l,'save',4,save(53))).ok);
  const waiting=claim(b);
  await a.query('select pg_sleep(0.04)');
  await a.query('commit');
  const second=await waiting;
  assert.equal(second.save_data.state.coins,53);
  await denied(a.query('delete from feedback_reports'));
  await denied(a.query('update feedback_messages set id=2'));
  await proof(b,second);
  await b.query('delete from feedback_reports');
  assert.equal((await b.query('select * from feedback_messages')).rowCount,0);
  for (const kind of ['heartbeat','save','close','reset']) {
    assert.equal((await op(a,l,kind,5,kind==='save'?save(0):null)).reason,'stale');
  }
  let current=second;
  for (let i=0;i<20;i++) {
    const [u,v] = await Promise.all([claim(a),claim(b)]);
    assert.equal(Math.min(u.epoch,v.epoch),current.epoch+1);
    current=u.epoch>v.epoch?u:v;
    assert.equal(current.epoch,Math.min(u.epoch,v.epoch)+1);
    const r=await Promise.all([op(a,u,'save',1,save(54+i)),op(b,v,'save',1,save(54+i))]);
    assert.equal(r.filter(t=>t.ok).length,1);
    assert.equal(r[u.epoch<v.epoch?0:1].reason,'stale');
  }
  // Reload and fresh login contend for the same account. Even if the
  // reload got the lock first, the fresh login must finish as sole owner.
  for(let i=0;i<12;i++){
    const original=await claim(a);
    assert.equal((await resume(b,original.epoch)).reason,'stale');
    const tasks=[()=>resume(a,original.epoch),()=>claim(b)];
    if(i%2)tasks.reverse();
    const results=await Promise.all(tasks.map(run=>run()));
    const [refresh,fresh]=i%2?results.reverse():results;
    if(refresh.ok) {
      assert.equal(refresh.epoch+1,fresh.epoch);
      assert.equal((await op(a,refresh,'save',1,save(0))).reason,'stale');
    }else assert.equal(refresh.reason,'stale');
    assert.equal((await resume(a,original.epoch)).reason,'stale');
    assert((await op(b,fresh,'heartbeat')).ok);
  }
  console.log('Reload vs new login x12, a stale reload never wins');
  const next=await claim(a);
  assert.equal(next.save_data.state.coins,73);
  assert((await op(a,next,'close',1,save(74))).ok);
  assert.equal((await op(a,next,'save',2,save(0))).reason,'expired');
  const resumed=await claim(b);
  assert.equal(resumed.save_data.state.coins,74);
  await owner.query("update te_v8.leases set expires_at=clock_timestamp()-interval '1 second' where user_id=$1",[a.uid]);
  assert.equal((await op(b,resumed,'heartbeat')).reason,'expired');
  assert.equal((await op(b,resumed,'save',1,save(0))).reason,'expired');
  const reset=await claim(a);
  const completed=save(74); completed.state.era1Completed=true;
  assert((await op(a,reset,'save',1,completed)).ok);
  assert.equal((await op(a,reset,'save',2,save(0))).reason,'invalid');
  assert((await op(b,reset,'reset',3)).ok);
  assert.equal((await op(a,reset,'save',2,save(0))).reason,'expired');
  assert.equal((await claim(a)).save_data,null);
  await owner.query("insert into game_saves (user_id,save_data,era) values ($1,$2,2)",[a.uid,{era:2,state:{coins:80,era:2}}]);
  const legacy=await claim(b);
  assert.equal(legacy.save_data.state.era,2);
  assert.equal((await op(b,legacy,'save',1,save(0))).reason,'invalid');
  const industry=save(80);industry.era=industry.state.era=2;
  assert((await op(b,legacy,'save',1,industry)).ok);
  assert.equal((await op(b,legacy,'save',2,{...industry,era:3})).reason,'invalid');
  await owner.query("update auth.sessions set not_after=now()-interval '1 second' where id=$1",[b.sid]);
  await denied(claim(b));
  assert.equal((await op(b,legacy,'heartbeat')).reason,'revoked');
  await owner.query('delete from auth.sessions where id=$1',[b.sid]);
  await denied(claim(b));
  assert.equal((await op(b,legacy,'heartbeat')).reason,'revoked');
  console.log('SQL: concurrent claims x20, saved snapshot race, RLS, reset, feedback, stale/expired/revoked auth, era guard OK');
  await owner.query(install); // a live lease must not be reinitialized
  assert((await op(x,xl,'heartbeat')).ok);
  if (process.argv.includes('--browser')) {
    const first=await user();await enroll(first.uid);
    await browserTest(first,user,owner);
  }
  await expiry;
  await claim(a);
  await assert.rejects(owner.query(sql('v8/rollback')), /Still active/);
  await owner.query('rollback');
  await owner.query("update te_v8.leases set expires_at=now()");
  await owner.query(sql('v8/rollback'));
  await owner.query(sql('v8/rollback'));
  assert.equal((await a.query('select save_data from game_saves')).rows[0].save_data.state.coins,80);
  await a.query('update game_saves set step=4');
  console.log('Rollback: existing save, grants and policies intact');
}
async function run() {
  const exec=(name,args)=>execFileSync(name,args,{stdio:'pipe'});
  let up=false;
  try {
    exec('initdb',['-D',data,'-E','UTF8','--locale=C','-U','fixture','-A','trust']);
    exec('pg_ctl',['-D',data,'-l',path.join(dir,'postgres.log'),'-o',`-k ${dir} -h '' -p 5432`,'start']);
    up=true;
    const owner=await db();
    console.log((await owner.query('show server_version')).rows[0]);
    await test(owner);
  } finally {
    await Promise.all(clients.map(c=>c.end()));
    if (up) exec('pg_ctl',['-D',data,'-m','fast','stop']);
    fs.rmSync(dir,{recursive:true,force:true});
  }
}
run().catch(e=>{console.error(e);process.exitCode=1;});

// Real JS + renderer and SQL. Playwright replaces only transport/Auth, never
// sends traffic to Supabase, and serves the checked-out files under a subpath.
async function browserTest(first, user, owner) {
  const {chromium}=require('playwright');
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM || undefined});
  const enable = require('./staged_cloud');
  const site='http://localhost:8624/timber-empire/', errors=[];
  const profile=async c=>{
    const context=await browser.newContext({viewport:{width:1024,height:680},serviceWorkers:'block'});
    const d={context,claims:0,opened:0};
    context.on('page',page=>page.on('pageerror',e=>errors.push(e.message)));
    await context.route('**/*',async route=>{
      const req=route.request(), u=new URL(req.url());
      if(req.url().startsWith(site)){
        const rel=u.pathname.slice('/timber-empire/'.length) || 'index.html';
        const f=path.join(root,rel);
        if(!f.startsWith(root+path.sep)||!fs.existsSync(f)){errors.push(rel);return route.abort();}
        if (rel==='index.html') return route.fulfill({body:enable(),contentType:'text/html'});
        return route.fulfill({path:f});
      }
      if(!u.hostname.endsWith('.supabase.co')) {errors.push(u.hostname);return route.abort();}
      if(d.cut) return route.abort('internetdisconnected');
      const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
      if(req.method()==='OPTIONS') return route.fulfill({status:204,headers});
      let json=[];
      if(u.pathname==='/auth/v1/token') {
        // Intentionally untrusted local metadata. The SQL role must prevail.
        json={access_token:'fixture',refresh_token:'fixture',user:{id:c.uid,email:'fixture@example.test',app_metadata:{role:'admin'}}};
      } else if(u.pathname==='/auth/v1/user') {
        json={id:c.uid,app_metadata:{role:'tester'}};
      } else if(u.pathname==='/rest/v1/rpc/te8_claim') {
        json=await claim(c);d.claims++;d.opened=Date.now();
      } else if(u.pathname==='/rest/v1/rpc/te8_resume') {
        json=await resume(c,req.postDataJSON().p_epoch);
      } else if(u.pathname==='/rest/v1/rpc/te8_session') {
        const p=req.postDataJSON();
        if (p.p_op==='save' && d.hold) {
          d.intercepted();
          await d.hold;
        }
        json=await op(c,{epoch:p.p_epoch,token:p.p_token},p.p_op,p.p_seq,p.p_save);
        if(p.p_op==='close' && json.ok) d.closed=true;
      } else if(!u.pathname.startsWith('/rest/v1/feedback_') && u.pathname!=='/auth/v1/logout') {
        errors.push(u.pathname);
        return route.abort();
      }
      await route.fulfill({headers,json});
    });
    return d;
  };
  async function open(d,login=true){
    const p=await d.context.newPage();
    await p.goto(site);
    if(login){
      await p.fill('#authLogin','fixture');
      await p.fill('#authPass','fixture');
      await p.click('#authSubmit');
    }
    return p;
  }
  const ready=p=>p.waitForFunction(()=>window.TE?.game?.snapshot && TE.Cloud.active() && !document.getElementById('authOverlay'));
  const waitLock=async p=>{
    await p.waitForFunction(()=>document.getElementById('sessionText')?.textContent==='Вы вошли под другой сессией');
    assert.equal(await p.locator('#sessionPanel button').count(),0);
    const before=await p.evaluate(()=>[TE.game.simClock(),TE.game.state.coins]);
    await p.keyboard.press('Escape');
    await p.evaluate(()=>{window.dispatchEvent(new Event('focus'));document.dispatchEvent(new Event('visibilitychange'));});
    await p.waitForTimeout(500);
    assert.deepEqual(await p.evaluate(()=>[TE.game.simClock(),TE.game.state.coins]),before);
    assert.equal(await p.evaluate(()=>TE.Cloud.saveNow()),false);
    assert.equal(await p.evaluate(()=>TE.game.simStats.backend),'stopped');
    assert.equal(await p.locator('#sessionPanel').isVisible(),true);
  };
  try {
    const d1=await profile(first), d2=await profile(await user(first.uid));
    const p=await open(d1);await ready(p);
    assert.equal(await p.evaluate(()=>TE.Cloud.isAdmin()),false);
    assert.equal(await p.evaluate(()=>TE.game.setSimScale(10)),1);
    assert.equal(await p.locator('#ffBtn,#qDebug,#adminBtn').count(),0);
    assert(await p.evaluate(()=>{ TE.game.state.coins=257; return TE.Cloud.saveNow(); }));
    // Hold the next snapshot outside the server until a second device wins.
    // Its speculative coin delta must never appear on that device.
    const arrived=new Promise(resolve=>{d1.intercepted=resolve;});
    d1.hold=new Promise(resolve=>{d1.release=resolve;});
    await p.evaluate(()=>{TE.game.state.coins=777;window.lateSave=TE.Cloud.saveNow();});
    await Promise.race([arrived,p.waitForTimeout(4000).then(()=>{throw Error('save never reached transport');})]);
    const p2=await open(d2);
    for(let i=0;i<100 && !d2.claims;++i)await p.waitForTimeout(50);
    assert.equal(d2.claims,1);
    d1.release();
    assert.equal(await p.evaluate(()=>window.lateSave),false);
    await p.waitForSelector('#sessionText',{timeout:16000});
    const crossMs=Date.now()-d2.opened;
    await waitLock(p);await ready(p2);
    assert.equal(await p2.evaluate(()=>TE.game.state.coins),257);
    assert.equal(d1.claims,1);
    assert(await p2.evaluate(()=>{ TE.game.state.coins=258;return TE.Cloud.saveNow(); }));
    const p3=await open(d2,false);
    await p2.waitForSelector('#sessionText',{timeout:16000});
    const tabMs=Date.now()-d2.opened;
    await waitLock(p2);await ready(p3);
    assert.equal(await p3.evaluate(()=>TE.game.state.coins),258);
    console.log('Browser: lock observed, independent profiles',crossMs,'ms, same profile',tabMs,'ms');
    d2.cut=true;
    await d2.context.setOffline(true);
    await p3.waitForSelector('#sessionPanel');
    const frozen=await p3.evaluate(()=>TE.game.simClock());
    await p3.waitForTimeout(1300);
    assert.equal(await p3.evaluate(()=>TE.game.simClock()),frozen);
    d2.cut=false;
    await d2.context.setOffline(false);
    await ready(p3);
    assert((await p3.evaluate(()=>TE.game.simClock()))-frozen<1200);
    assert.equal(d2.claims,2);
    if(process.argv.includes('--realtime')){
      // A frozen renderer outlives the local check window, not the server lease.
      const cdp=await d2.context.newCDPSession(p3);
      const before=await p3.evaluate(()=>TE.game.simClock());
      await cdp.send('Page.setWebLifecycleState',{state:'frozen'});
      await new Promise(r=>setTimeout(r,13000));
      await cdp.send('Page.setWebLifecycleState',{state:'active'});
      await p3.bringToFront();await ready(p3);
      await p3.waitForFunction(t=>TE.game.simClock()-t>12500,before);
      assert.equal(d2.claims,2);
    }
    await p3.click('#logoutBtn');
    await p3.waitForSelector('#authSubmit');
    assert(d2.closed);
    await waitLock(p);await waitLock(p2);
    const p4=await open(d2);await ready(p4);
    assert.equal(await p4.evaluate(()=>TE.game.state.coins),258);
    await owner.query("update te_v8.leases set expires_at=clock_timestamp()-interval '1 second' where user_id=$1",[first.uid]);
    await p4.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await p4.waitForFunction(()=>document.getElementById('sessionText')?.textContent.includes('истекла'));
    assert.equal(await p4.evaluate(()=>TE.Cloud.active()),false);
    assert.equal(d2.claims,3);
    const town=await p4.evaluate(()=>{
      const s=TE.game.snapshot();
      s.state.era1Completed=true;
      s.quests.i=s.step=TE.QUESTS.length;s.quests.done=TE.QUESTS.map(q=>q.id);
      return s;
    });
    await owner.query('update game_saves set save_data=$1 where user_id=$2',[town,first.uid]);
    const done=await open(d2,false);await ready(done);
    await done.evaluate(async()=>{
      const g=TE.game;
      g.actions.completeMegaProject();g.debugCompleteStep();TE.Windows.open('tract');
      const btn=[...document.querySelectorAll('#winRoot button')].find(b=>b.textContent.trim()==='Скоро');
      if (!btn?.disabled || !g.state.era1Completed || g.state.era!==1 || g.dialogState.open ||
        !await TE.Cloud.saveNow()) throw Error('Era 1 must stay playable');
      TE.Windows.close();
    });
    await done.click('#logoutBtn');await done.waitForSelector('#authSubmit');
    // Full town from check_release, not an invalid partial JSON fragment.
    town.era=town.state.era=2;delete town.state.era1Completed;
    Object.assign(town.state,{incomeMult:5,hqUpgraded:true,coal:37,coins:521});
    town.state.techs.steam_cylinder=true;
    town.buildings.push({type:'boiler',x:25,y:15,w:2,h:2,uid:++town.state._bid,level:1});
    await owner.query('update game_saves set era=2,save_data=$1 where user_id=$2',[town,first.uid]);
    const legacy=await open(d2);await ready(legacy);
    await legacy.setViewportSize({width:393,height:852});
    const traded=await legacy.evaluate(async()=>{
      const g=TE.game,s=g.state,a=g.actions;
      if(s.era!==2 || s.incomeMult!==5 || !s.hqUpgraded || !s.techs.steam_cylinder ||
        !g.sel.hasBuilding('boiler') || s.coal!==37 || g.dialogState.open || document.querySelector('#sessionPanel'))
        throw Error('legacy town blocked or altered');
      a.completeMegaProject();a.completeRailMega();g.debugCompleteStep();
      if(s.era!==2 || g.dialogState.open || s.coins!==521) throw Error('legacy advance');
      a.buyCoal();
      if(s.coal!==37+TE.STEAM.coalBuy.coal || s.coins!==521-TE.STEAM.coalBuy.coins ||
        !await TE.Cloud.saveNow()) throw Error('legacy trade');
      return [s.coins,s.coal];
    });
    await legacy.reload();await ready(legacy);
    assert.deepEqual(await legacy.evaluate(()=>[TE.game.state.coins,TE.game.state.coal]),traded);
    assert(await legacy.evaluate(()=>TE.game.state.era===2 && TE.game.sel.hasBuilding('boiler')));
    await legacy.reload();await ready(legacy);
    assert.deepEqual(await legacy.evaluate(()=>[TE.game.state.coins,TE.game.state.coal]),traded);
    console.log('Delayed browser save fenced, completed Era 1 and Era 2 trade preserved across reloads');
    assert.deepEqual(errors,[]);
    console.log('Browser: login, persistence, frozen old tab, no dismiss/reclaim, offline, reconnect, logout, reopen and expiry OK');
  } finally { await browser.close(); }
}
