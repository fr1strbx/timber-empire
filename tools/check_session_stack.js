'use strict';
// Local services only. No production keys, DSN, project link or existing Docker containers.
// See backend/v8/README.md. Dependencies: Docker, pg, playwright, Chromium.
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs');
const {execFileSync}=require('node:child_process'), {randomBytes,randomUUID}=require('node:crypto');
const {setTimeout:wait}=require('node:timers/promises');
const {Client}=require('pg'),{chromium}=require('playwright');
const root=require('node:path').join(__dirname,'..');
const read=file=>fs.readFileSync(root+'/'+file,'utf8');
const install=read('backend/v8/20261231120202_timber_session_v8.sql');
const rollback=read('backend/v8/rollback.sql');
const name='timber-'+randomUUID().slice(0,8), pg=name+'-db';
const containers=[],host='127.0.0.1';
const key=()=>randomBytes(32).toString('hex');
const dbpass=key(),authpass=key(),restpass=key(),jwt=key();
const docker=(args,input,env)=>execFileSync('docker',args,{stdio:'pipe',input,env,maxBuffer:32*1024*1024});
function service(tag,port,image,env) {
  const id=name+'-'+tag;
  docker(['run','--detach','--rm','--pull=never','--name',id,'--network',name,
    '-p',host+':'+(tag==='db'&&process.argv.includes('--advisors')?'54322':'')+':'+port,
    ...Object.keys(env).flatMap(k=>['-e',k]),image],undefined,{...process.env,...env});
  containers.push(id);
  const addr=docker(['port',id,port+'']).toString().trim();
  assert.match(addr,/^127\.0\.0\.1:\d+$/);
  return Number(addr.split(':')[1]);
}
async function until(fn,limit=16000){
  const end=Date.now()+limit;
  while(Date.now()<end){if(await fn())return;await wait(160);}
  throw Error('timeout waiting for local '+fn.toString().slice(0,65));
}
const uidMail='oak@stage.invalid',pw=key();
let db,browser,gateway,url,measure;
const q=(s,args)=>db.query(s,args);
const one=async(s,args)=>(await q(s,args)).rows[0];
async function boot(){
  docker(['network','create',name]);
  const port=service('db',5432,'postgres:17.6-alpine',{POSTGRES_PASSWORD:dbpass,POSTGRES_INITDB_ARGS:'--auth-host=scram-sha-256'});
  db=new Client({host,port,user:'postgres',password:dbpass,database:'postgres',ssl:false});
  await until(async()=>{try{return docker(['exec',pg,'pg_isready','-h',host,'-U','postgres']).length>0;}catch{return false;}});
  await db.connect();
  await q(`
    create role anon nologin noinherit;
    create role authenticated nologin noinherit;
    create role service_role nologin noinherit bypassrls;
    create role authenticator login noinherit password '${restpass}';
    grant anon,authenticated,service_role to authenticator;
    create role supabase_auth_admin login noinherit createrole password '${authpass}';
    create schema auth authorization supabase_auth_admin;
    create schema extensions;
    create extension pgcrypto with schema extensions;
    create extension "uuid-ossp" with schema extensions;
    grant usage on schema extensions to supabase_auth_admin,anon,authenticated,service_role;
    grant usage on schema public,auth to anon,authenticated,service_role;
    alter role supabase_auth_admin set search_path=auth,extensions,public;
    alter role authenticator set search_path=public,extensions;
  `);
  const auth=service('auth',9999,'supabase/gotrue:v2.177.0',{
    API_EXTERNAL_URL:'http://127.0.0.1/auth/v1',GOTRUE_SITE_URL:'http://127.0.0.1',
    GOTRUE_API_HOST:'0.0.0.0',GOTRUE_API_PORT:'9999',GOTRUE_DB_DRIVER:'postgres',
    GOTRUE_DB_DATABASE_URL:'postgres://supabase_auth_admin:'+authpass+'@'+pg+':5432/postgres?sslmode=disable',
    GOTRUE_DB_NAMESPACE:'auth',GOTRUE_JWT_SECRET:jwt,GOTRUE_JWT_EXP:'3600',GOTRUE_JWT_AUD:'authenticated',
    GOTRUE_JWT_DEFAULT_GROUP_NAME:'authenticated',GOTRUE_EXTERNAL_EMAIL_ENABLED:'true',GOTRUE_MAILER_AUTOCONFIRM:'true',
    GOTRUE_SECURITY_REFRESH_TOKEN_ROTATION_ENABLED:'true',GOTRUE_RATE_LIMIT_TOKEN_VERIFICATIONS:'250',
    GOTRUE_RATE_LIMIT_TOKEN_REFRESH:'250',LOG_LEVEL:'error'
  });
  await until(()=>fetch('http://'+host+':'+auth+'/health').then(r=>r.ok).catch(()=>false));
  await q(`
    grant usage on schema auth to anon,authenticated,service_role;
  `);
  await q(read('tools/fixtures/session-schema.sql'));
  const rest=service('rest',3000,'postgrest/postgrest:v13.0.5',{
    PGRST_DB_URI:'postgres://authenticator:'+restpass+'@'+pg+':5432/postgres?sslmode=disable',
    PGRST_DB_SCHEMAS:'public',PGRST_DB_ANON_ROLE:'anon',PGRST_JWT_SECRET:jwt,
    PGRST_SERVER_PORT:'3000',PGRST_SERVER_HOST:'0.0.0.0',PGRST_LOG_LEVEL:'warn'
  });
  await until(()=>fetch('http://'+host+':'+rest+'/').then(r=>r.ok).catch(()=>false));
  // Intentionally minimal local CORS gateway. Credentials never go to a hosted URL.
  gateway=http.createServer((req,res)=>{
    const origin=req.headers.origin;
    if(origin && !/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)){res.writeHead(403);res.end();return;}
    const cors={'access-control-allow-origin':origin||'null','access-control-allow-methods':'GET, POST, PATCH, DELETE, OPTIONS',
      'access-control-allow-headers':'Content-Type, Authorization, apikey, X-Client-Info, Prefer, Cache-Control, Pragma, Range, Accept, Accept-Profile, Content-Profile','cache-control':'no-store'};
    if(req.method==='OPTIONS'){res.writeHead(204,cors);res.end();return;}
    const route=req.url.match(/^\/(auth|rest)\/v1(\/.*)$/);
    if(!route){res.writeHead(404);res.end();return;}
    const headers={...req.headers};delete headers.apikey;delete headers.origin;
    // Buffered only for the synthetic close experiment. Never log the payload
    // or proof. Hold exactly one genuine autosave at the network boundary.
    const probe=measure;
    if(probe && route[2]==='/rpc/te8_session' && req.method==='POST'){
      const chunks=[];
      req.on('data',b=>chunks.push(b));
      req.on('end',()=>{
        const raw=Buffer.concat(chunks),cmd=JSON.parse(raw);
        probe.events.push({op:cmd.p_op,bytes:raw.length,withSave:!!cmd.p_save});
        if(probe.hold && cmd.p_op==='save'){
          probe.hold=false;
          probe.deliver=async()=>{
            const response=await fetch('http://'+host+':'+rest+route[2],{method:'POST',
              headers:{authorization:headers.authorization,'content-type':'application/json'},body:raw});
            const result=await response.json();
            if(!res.destroyed)res.end(JSON.stringify(result));
            return result.reason;
          };
          return;
        }
        forward(raw);
      });
    }else forward();
    function forward(raw){
    const inner=http.request({host,port:route[1]==='auth'?auth:rest,path:route[2],method:req.method,headers},r=>{
      for(const k of Object.keys(r.headers))if(k.startsWith('access-control-'))delete r.headers[k];
      res.writeHead(r.statusCode,{...r.headers,...cors});r.pipe(res);
    });
    inner.on('error',()=>{res.writeHead(502,cors);res.end();});
    if(raw)inner.end(raw);else req.pipe(inner);
    }
  });
  await new Promise(r=>gateway.listen(0,host,r));url='http://'+host+':'+gateway.address().port;
  console.log('Local PostgreSQL, GoTrue + PostgREST ready');
}
async function call(path,who,body,more={},method=body?'POST':'GET'){
  const headers={'Content-Type':'application/json',...more};
  if(who)headers.Authorization='Bearer '+who.access_token;
  const r=await fetch(url+path,{method,headers,body:body?JSON.stringify(body):undefined});
  const data=await r.text();
  return {status:r.status,body:data?JSON.parse(data):null};
}
const rest=(...a)=>call('/rest/v1/'+a.shift(),...a);
const claim=who=>rest('rpc/te8_claim',who,{});
const login=async()=> (await call('/auth/v1/token?grant_type=password',null,{email:uidMail,password:pw})).body;
const upsert=(who,row)=>rest('game_saves?on_conflict=user_id',who,row,{Prefer:'resolution=merge-duplicates,return=minimal'});
const command=async(who,proof,seq,snap,op='save')=>(await rest('rpc/te8_session',who,{
  p_op:op,p_epoch:proof.epoch,p_token:proof.token,p_seq:seq,p_save:snap})).body;
const snapshot=async uid=>(await one('select save_data from game_saves where user_id=$1',[uid])).save_data;
const feedback=(a,user,proof)=>rest('feedback_reports',a,{user_id:user,username:'Oak',title:'fixture',description:'fixture'},
  proof?{'X-Client-Info':'te-v8/'+proof.feedback_id}:{});
function backup(){
  // Only the new synthetic cluster. Independent logical archive held in RAM.
  const dump=docker(['exec',pg,'pg_dump','-U','postgres','-Fc','postgres']);
  docker(['exec',pg,'createdb','-U','postgres','restore_lab']);
  docker(['exec','-i',pg,'pg_restore','--exit-on-error','-U','postgres','-d','restore_lab'],dump);
  const digest=database=>docker(['exec',pg,'psql','-U','postgres','-d',database,'-Atc',
    "select md5(jsonb_agg(s order by user_id)::text) from game_saves s; select count(*) from auth.users; select count(*) from feedback_reports"]).toString();
  assert.equal(digest('postgres'),digest('restore_lab'));
  console.log('Synthetic pg_dump restored into a separate database, save fingerprints and user/report counts equal');
}
async function exercise(){
  const accounts=[];
  for (const email of [uidMail,'pine@stage.invalid']) {
    const s=await call('/auth/v1/signup',null,{email,password:pw,data:{role:'admin'}});
    assert.equal(s.status,200,'GoTrue signup');
    accounts.push(s.body);
  }
  const [a,x]=accounts,uid=a.user.id;
  assert.equal((await claim(a)).body.code,'PGRST202');
  await setupBrowser();
  assert((await login()).access_token,'GoTrue password login failed');
  const p=await enter('legacy');
  await p.click('#tvSkip');
  await p.evaluate(()=>{TE.game.actions.tryBuildAt('workers_hut',33,15);});
  await p.waitForFunction(()=>TE.game.quests.i===1);
  await p.click('#tvSkip');
  await persist(p);
  const before=await snapshot(uid);
  assert(before.buildings.some(b=>b.type==='workers_hut'));
  assert.equal(before.state.coins,70);
  await p.context().close();
  const missing=await enter('v8','rest');await missing.context().close();
  assert.equal((await feedback(a,uid)).status,201);
  backup();
  const policies=async()=> (await q("select * from pg_policies where schemaname='public' order by 1,2,3")).rows;
  const original=await policies();
  assert.equal(original.length,13);
  await q(install);await q(install);
  await until(async()=> (await claim(a)).body.mode==='rest');
  assert.deepEqual(await policies(),original);
  const disabled=await enter('v8','rest');await persist(disabled);
  // Drain writes before operator enrollment, including the last save on logout.
  await disabled.click('#logoutBtn');await disabled.waitForSelector('#authSubmit');
  await disabled.context().close();
  const saved=await snapshot(uid), row={user_id:uid,username:'Oak',save_data:saved,step:saved.step+1};
  {
    const result=await upsert(a,row);
    assert([200,201].includes(result.status),'REST upsert '+result.status+' '+result.body?.code);
    assert.equal((await one('select username from game_saves where user_id=$1',[uid])).username,'Oak');
  }
  assert.equal((await rest('game_saves',x)).body.length,0);
  assert.equal((await upsert(x,row)).status,403);
  assert.equal((await feedback(x,uid)).status,403);
  assert.equal((await claim(null)).status,401);
  assert.equal((await feedback(a,uid)).status,201);
  // Explicit enrollment, never automatic on install.
  await q('begin');
  await q('lock table game_saves in share row exclusive mode');
  await q('insert into te_v8.leases(user_id) values($1)',[uid]);
  await q('commit');
  {
    const result=await upsert(a,row);
    assert([200,201].includes(result.status),'REST upsert '+result.status+' '+result.body?.code);
    assert.equal((await one('select username from game_saves where user_id=$1',[uid])).username,'Oak');
  }
  const b=await login();
  const [left,right]=await Promise.all([claim(a),claim(b)]);
  assert.equal(left.status,200);assert.equal(right.status,200);
  const [lo,hi,lost,won]=left.body.epoch<right.body.epoch?[left.body,right.body,a,b]:[right.body,left.body,b,a];
  assert.equal(hi.epoch,lo.epoch+1);
  assert.equal(hi.admin,false);
  assert.deepEqual(hi.save_data,saved);
  const stale={...saved,state:{...saved.state,coins:9999}};
  assert.equal((await upsert(a,{...row,save_data:stale})).status,409);
  assert.equal((await rest('game_saves?user_id=eq.'+uid,a,null,{},'DELETE')).status,409);
  assert.equal((await command(lost,lo,4,stale)).reason,'stale');
  assert.equal((await command(lost,lo,5,stale,'close')).reason,'stale');
  assert.equal((await command(won,hi,1,null,'reset')).reason,'password');
  assert.equal((await command(x,hi,1,stale)).reason,'stale');
  assert.equal((await command(won,hi,3,saved)).ok,true);
  assert.equal((await command(won,hi,2,stale)).reason,'invalid');
  assert.deepEqual(await snapshot(uid),saved);
  assert.equal((await feedback(lost,uid,lo)).status,403);
  assert.equal((await feedback(won,uid,hi)).status,201);
  assert.equal((await feedback(a,uid)).status,201);
  const other={...row,user_id:x.user.id};
  assert.equal((await upsert(x,other)).status,201);
  assert.equal((await rest('game_saves?user_id=eq.'+x.user.id,x,null,{},'DELETE')).status,204);
  assert.equal((await claim(x)).body.mode,'rest');
  const refreshed=await call('/auth/v1/token?grant_type=refresh_token',null,{refresh_token:won.refresh_token});
  assert.equal(refreshed.status,200);
  assert.equal((await command(refreshed.body,hi,4,null,'heartbeat')).ok,true);
  console.log('GoTrue JWT rotation + RLS + legacy writes before/after first claim, concurrent claims, stale save/delete and feedback OK');
  if(process.argv.includes('--advisors'))advisors();
  await clients(uid,saved);
  await previousEras(uid,saved);
  const last=await snapshot(uid);
  await until(async()=> (await one('select expires_at<=now() closed from te_v8.leases where user_id=$1',[uid])).closed);
  await q(rollback);await q(rollback);
  await until(async()=> (await claim(b)).body.code==='PGRST202');
  assert.deepEqual(await policies(),original);assert.deepEqual(await snapshot(uid),last);
  const old=await enter('legacy');await persist(old);await old.context().close();
  assert.equal((await snapshot(uid)).state.coins,last.state.coins);
  console.log('Rollback, legacy browser reopen and save OK');
}
const sites={}, errors=[],offlineTest=new WeakSet();
function fail(message) {
  // Paths and error classes only. Never log request headers or response bodies.
  console.error('Browser check:',message);
  errors.push(message);
}
async function setupBrowser(){
  browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,
    headless:true,args:['--disable-background-networking']});
}
async function ready(p){
  await p.waitForFunction(()=>window.TE?.game?.snapshot && TE.Cloud.active() && !document.getElementById('authOverlay'));
}
async function persist(p){
  assert(await p.evaluate(()=>TE.Cloud.saveNow()));
}
async function serve(mode){
  if(!sites[mode]){
    const cloud=(mode==='legacy'?execFileSync('git',['show','9470545cc04803dabd28f6cd012c779e70d6708e:js/cloud.js'],{cwd:root,encoding:'utf8'}):read('js/cloud.js'))
      .replace(/const SB_URL = [^;]+;/,"const SB_URL = '"+url+"';").replace(/const SB_KEY = [^;]+;/,"const SB_KEY = 'local';");
    assert(!cloud.includes('.supabase.co') && cloud.includes("SB_KEY = 'local'"));
    // Real loopback origin so Chromium can enforce CORS normally.
    const server=http.createServer((req,res)=>{
      const path=new URL(req.url,'http://127.0.0.1').pathname;
      const f=path.slice('/timber-empire/'.length)||'index.html';
      if(!path.startsWith('/timber-empire/') || f.includes('..') || !fs.existsSync(root+'/'+f)){
        fail('missing asset '+path);res.writeHead(404);res.end();return;
      }
      const types={html:'text/html; charset=utf-8',js:'application/javascript; charset=utf-8',
        css:'text/css',svg:'image/svg+xml',png:'image/png',webp:'image/webp',mp3:'audio/mpeg',ogg:'audio/ogg'};
      res.writeHead(200,{'Content-Type':types[f.split('.').pop()]||'application/octet-stream',
        'Content-Security-Policy':"connect-src 'self' "+url});
      if(f==='index.html')res.end(mode==='legacy'?read(f):require('./staged_cloud')());
      else if(f==='js/cloud.js')res.end(cloud);
      else fs.createReadStream(root+'/'+f).pipe(res);
    });
    await new Promise(r=>server.listen(0,host,r));sites[mode]=server;
  }
  return 'http://'+host+':'+sites[mode].address().port+'/timber-empire/';
}
async function enter(mode,expected=mode==='legacy'?'rest':'v8',existing){
  const ctx=existing||await browser.newContext({viewport:{width:1024,height:720},serviceWorkers:'block'});
  const site=await serve(mode);
  const p=await ctx.newPage();

  p.on('pageerror',e=>fail(e.name+" "+(e.stack?.match(/\/timber-empire\/[^: ]+:\d+/)?.[0]||"")));
  p.on('response',r=>{
    if(r.status()>=400 && !(r.url()===url+'/rest/v1/rpc/te8_claim' && expected==='rest' && r.status()===404))
      fail('HTTP '+r.status()+' '+new URL(r.url()).pathname);
  });
  p.on('requestfailed',r=>{
    // One profile is deliberately disconnected while its timers still run.
    // The browser can fail an in-flight heartbeat before dispatching offline.
    if(offlineTest.has(p) && r.url()===url+'/rest/v1/rpc/te8_session' &&
      r.failure().errorText==='net::ERR_INTERNET_DISCONNECTED' &&
      ['heartbeat','save'].includes(r.postDataJSON()?.p_op)){
      console.log('Observed interrupted game request during deliberate network cut');
      return;
    }
    if(r.url().startsWith(url+'/') && r.failure().errorText!=='net::ERR_ABORTED')
      fail('Network '+new URL(r.url()).pathname+' '+r.failure().errorText);
  });
  await p.goto(site);
  if(!existing){
    await p.fill('#authLogin',uidMail);await p.fill('#authPass',pw);await p.click('#authSubmit');
  }
  await p.waitForFunction(()=>window.TE?.game || document.querySelector('#authErr')?.textContent || document.querySelector('#authBusy.is-failed'));
  if(!await p.evaluate(()=>!!window.TE?.game)) throw Error('Local login failed: '+await p.evaluate(()=>document.querySelector('#authErr')?.textContent||'cloud load'));
  await ready(p);
  assert.equal(await p.evaluate(()=>TE.Cloud.protocol||'rest'),expected);
  return p;
}
async function clients(uid,saved){
  const a=await enter('v8');
  const compare=async p=>assert.deepEqual(await p.evaluate(()=>[TE.game.state.coins,TE.game.state.logs,
    TE.game.snapshot().buildings.map(b=>b.type),TE.game.snapshot().workers.length]),
    [saved.state.coins,saved.state.logs,saved.buildings.map(b=>b.type),saved.workers.length]);
  await compare(a);
  const lock=async p=>{
    await p.waitForFunction(()=>document.querySelector('#sessionText')?.textContent==='Вы вошли под другой сессией');
    assert.equal(await p.locator('#sessionPanel button').count(),0);
    const t=await p.evaluate(()=>TE.game.simClock());
    await p.keyboard.press('Escape');await wait(250);
    assert.equal(await p.evaluate(()=>TE.game.simClock()),t);
    assert.equal(await p.evaluate(()=>TE.Cloud.saveNow()),false);
  };
  const since=()=>one('select epoch::int,extract(epoch from (now()-expires_at))*1000+90000 as ms from te_v8.leases where user_id=$1',[uid]);
  const epoch=async()=> (await since()).epoch;
  async function takeover(p,existing){
    const old=await epoch();
    const next=enter('v8','v8',existing);
    await until(async()=>await epoch()>old);
    const start=Date.now();await lock(p);
    console.log(existing?'Same profile':'Independent profiles','lock observed after commit detection (ms)',Date.now()-start);
    const active=await next;await compare(active);return active;
  }
  const b=await takeover(a);
  const c=await takeover(b,b.context());
  await a.context().close();await b.close();
  const before=await epoch();
  offlineTest.add(c);
  await c.context().setOffline(true);
  await c.waitForSelector('#sessionPanel');
  const frozen=await c.evaluate(()=>TE.game.simClock());
  await wait(1400);assert.equal(await c.evaluate(()=>TE.game.simClock()),frozen);
  offlineTest.delete(c);
  await c.context().setOffline(false);await ready(c);assert.equal(await epoch(),before);
  await c.evaluate(()=>{
    const s=JSON.parse(localStorage.te_auth_session);s.expires_at=1;
    localStorage.te_auth_session=JSON.stringify(s);
  });
  const rotated=c.waitForResponse(r=>r.url().includes('grant_type=refresh_token')&&r.status()===200);
  await c.reload();await rotated;await ready(c);await compare(c);
  assert.equal(await epoch(),before+1);
  const ctx=c.context();
  measure={events:[]};
  await persist(c);
  await c.close();
  try {
    await until(async()=>+((await since()).ms)>=90000);
  } finally {
    console.log('Reloaded tab, observed RPCs before shutdown',measure.events.map(e=>e.op).join(','));
    measure=null;
  }
  const closed=await snapshot(uid);await wait(1600);
  assert.deepEqual(await snapshot(uid),closed);
  await ctx.close();
  const newPage=await enter('v8');await compare(newPage);await persist(newPage);
  await newPage.click('#logoutBtn');await newPage.waitForSelector('#authSubmit');
  await newPage.context().close();
  await background(uid,epoch);
  console.log('Offline/reconnect, page reload with real refresh, background, close, reopen and logout OK');
}
async function previousEras(uid,initial){
  // Only this runner's synthetic town, after the previous authenticated close.
  const town=structuredClone(initial);
  town.state.era1Completed=true;
  town.quests.i=town.step=19;
  const seed=async()=>{
    const result=await q(`update game_saves set save_data=$1, era=$2, step=$3 where user_id=$4
      and exists(select from te_v8.leases where user_id=$4 and expires_at<=now())`,
      [town,town.era,town.step+1,uid]);
    assert.equal(result.rowCount,1);
  };
  const finish=async p=>{
    await p.click('#logoutBtn');await p.waitForSelector('#authSubmit');await p.context().close();
  };
  await seed();
  const done=await enter('v8');
  assert(await done.evaluate(()=>{
    const g=TE.game;g.actions.completeMegaProject();g.debugCompleteStep();TE.Windows.open('tract');
    const soon=[...document.querySelectorAll('#winRoot button')].find(b=>b.textContent.trim()==='Скоро');
    TE.Windows.close();
    return soon?.disabled && g.state.era===1 && g.state.era1Completed && !g.dialogState.open;
  }));
  await persist(done);await finish(done);
  town.state.era=town.era=2;delete town.state.era1Completed;
  Object.assign(town.state,{incomeMult:5,hqUpgraded:true,coal:37,coins:521});
  town.state.techs.steam_cylinder=true;
  town.buildings.push({type:'boiler',x:25,y:15,w:2,h:2,uid:++town.state._bid,level:1});
  await seed();
  const old=await enter('v8');
  const result=await old.evaluate(async()=>{
    const g=TE.game;
    if(g.state.era!==2 || !g.sel.hasBuilding('boiler') || g.dialogState.open)throw Error('legacy login');
    g.actions.buyCoal();
    if(!await TE.Cloud.saveNow())throw Error('trade save');
    return [521-TE.STEAM.coalBuy.coins,37+TE.STEAM.coalBuy.coal,5,2];
  });
  await old.reload();await ready(old);
  assert.deepEqual(await old.evaluate(()=>{const s=TE.game.state;return [s.coins,s.coal,s.incomeMult,s.era];}),result);
  await closeSizes(uid,old,result);
  console.log('Signed v8 completion lock and legacy Era 2 trade + reload OK');
}
async function closeSizes(uid,old,result){
  const closed=async()=> (await one('select expires_at<=now() closed from te_v8.leases where user_id=$1',[uid])).closed;
  const checkRiver=()=> {
    const m=TE.game.map;
    return m.tiles.filter(t=>t.obj===TE.OBJ.RAPIDS && TE.hasNearbyRapids(m,t.x,t.y,1,1)).length===6 &&
      m.at(35,20).obj!==TE.OBJ.RAPIDS;
  };
  assert(await old.evaluate(checkRiver));
  measure={events:[]};
  await persist(old);
  const small=measure.events.find(e=>e.op==='save');
  assert(small.withSave && small.bytes<60000);
  await old.close();await until(closed);
  const smallClose=measure.events.find(e=>e.op==='close');
  assert(smallClose.withSave && smallClose.bytes<=60000);
  await old.context().close();
  const p=await enter('v8');
  assert.deepEqual(await p.evaluate(()=>{const s=TE.game.state;return [s.coins,s.coal,s.incomeMult,s.era];}),result);
  // Oversized save using the real encoder and tile deltas. A stress layout,
  // not a claim that a player can cut a whole forest in one regrowth cycle.
  await p.evaluate(()=>{
    const g=TE.game,m=g.map,until=g.simClock()+18000;
    for(const t of m.tiles){
      if(t.side==='south' && t.terrain!==TE.TERRAIN.WATER && t.terrain!==TE.TERRAIN.SHORE &&
        [TE.OBJ.NONE,TE.OBJ.TREE,TE.OBJ.RARE_TREE].includes(t.obj)){
        Object.assign(t,{obj:TE.OBJ.STUMP,growT:until,regrowDur:18000,hasSapling:false});
      }
    }
  });
  assert(await p.evaluate(checkRiver));
  measure={events:[]};
  await persist(p);
  const large=measure.events.find(e=>e.op==='save');
  assert(large.withSave && large.bytes>60000);
  const ack=await snapshot(uid);
  measure.hold=true;
  await p.evaluate(()=>{TE.game.state.coins++;});
  await until(()=>measure.deliver,24000);
  await p.close();await until(closed);
  const close=measure.events.find(e=>e.op==='close');
  assert(!close.withSave && close.bytes<60000);
  const delayed=measure.deliver;
  measure=null;
  await p.context().close();
  const next=await login(),proof=(await claim(next)).body;
  assert.deepEqual(proof.save_data,ack);
  assert.equal(await delayed(),'stale');
  assert.deepEqual(await snapshot(uid),ack);
  assert((await command(next,proof,1,null,'close')).ok);
  console.log('UTF-8 bytes Era 2 save/close',small.bytes,smallClose.bytes,
    'dense save/close-only',large.bytes,close.bytes,'delayed autosave stale, exact confirmed snapshot retained');
}
async function background(uid,epoch){
  // Playwright intentionally forces focus. Use a separate unmodified, headed
  // Chromium window for native visibility and throttling, without synthetic events.
  const driver=require('puppeteer-core');
  const b=await driver.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',headless:false,
    ignoreDefaultArgs:['--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows'],
    args:['--disable-gpu','--disable-background-networking','--no-first-run']});
  try{
    const p=await b.newPage();
    p.on('pageerror',e=>fail(e.name+" "+(e.stack?.match(/\/timber-empire\/[^: ]+:\d+/)?.[0]||"")));
    const gameURL='http://'+host+':'+sites.v8.address().port+'/timber-empire/';
    await p.goto(gameURL);
    await p.waitForSelector('#authLogin',{visible:true});
    await p.type('#authLogin',uidMail);await p.type('#authPass',pw);await p.click('#authSubmit');
    await ready(p);
    const current=await epoch();
    await p.evaluate(async()=>{
      const g=TE.game,m=g.map,f=g.fog;
      if(g.dialogState.open)document.querySelector('#tvSkip').click();
      g.quests.i=18;
      Object.assign(g.state,{storageCap:250,coins:500,logs:200,storageLevel:2,beams:50,planks:50});
      f.reveal([[6,3],[6,4],[8,3]]);
      for(let x=26;x<=33;x++)TE.placeBuilding(m,'road',x,14);
      TE.placeBuilding(m,'storage',26,15);TE.placeBuilding(m,'loading',29,15);
      f.recompute();g.renderUI();
      if(!await TE.Cloud.saveNow())throw Error('fixture save');
    });
    const timing=()=>p.evaluate(()=>({t:performance.now(),sim:TE.game.simClock(),hidden:document.hidden,
      bg:TE.game.simStats.bgSteps,logs:TE.game.state.logs,coins:TE.game.state.coins,prod:TE.game.snapshot().productionMs}));
    const pre=await timing(),other=await b.newPage();await other.bringToFront();
    await until(async()=> (await timing()).hidden,5000);
    await wait(process.argv.includes('--realtime')?63000:6500);
    const mid=await timing();
    await p.bringToFront();await ready(p);await wait(500);
    const end=await timing();
    console.log('Tab hidden',mid.hidden,'background steps',mid.bg-pre.bg,'elapsed vs simulation ms',
      Math.round(end.t-pre.t),Math.round(end.sim-pre.sim),'logs and coins',pre.logs,mid.logs,pre.coins,mid.coins);
    assert(mid.hidden && mid.bg>pre.bg);
    assert(Math.abs((end.t-pre.t)-(end.sim-pre.sim))<1800);
    const cycles=Math.floor((mid.sim-pre.sim+pre.prod)/2400);
    assert.equal(pre.logs-mid.logs,2*cycles);assert.equal(mid.coins-pre.coins,3*cycles);
    assert.equal(await epoch(),current);
    await persist(p);
    await p.click('#logoutBtn');await p.waitForSelector('#authSubmit');
    const stable=await snapshot(uid);
    await wait(2800);assert.deepEqual(await snapshot(uid),stable);
  }finally{await b.close();}
}
// Only run --tabs under xvfb-run on a private display. Native Chromium tab
// controls matter here: page.newPage() does not clone tab navigation state.
async function nativeTabs(){
  const driver=require('puppeteer-core');
  const signup=await call('/auth/v1/signup',null,{email:uidMail,password:pw});
  assert.equal(signup.status,200);
  const uid=signup.body.user.id;
  await q(install);
  await q('insert into te_v8.leases(user_id) values($1)',[uid]);
  const epoch=async()=> (await one('select epoch::int from te_v8.leases where user_id=$1',[uid])).epoch;
  const gameURL=await serve('v8');
  const x=(...args)=>execFileSync('xdotool',args).toString().trim();
  const b=await driver.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',headless:false,
    defaultViewport:null,ignoreDefaultArgs:['--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows'],
    args:['--window-position=0,0','--window-size=1300,820','--lang=en-US','--disable-gpu','--no-first-run','--disable-background-networking']});
  try{
    const wid=x('search','--onlyvisible','--class','chromium').split('\n')[0];
    x('windowfocus',wid);
    const focus=async p=>{
      await p.bringToFront();
      await until(()=>p.evaluate(()=>!document.hidden && document.hasFocus()));
    };
    const key=k=>x('key','--clearmodifiers',k);
    const first=(await b.pages())[0];
    const observe=p=>p.on('pageerror',e=>fail('native tab '+e.name));
    const open=async(duplicate=false)=>{
      const pages=await b.pages();
      if(duplicate){
        // The active game is the first tab. English Chromium menu, Duplicate.
        x('mousemove','--window',wid,'125','18','click','3');await wait(350);key('d');
      }else{
        key('ctrl+t');await wait(400);key('ctrl+l');
        x('type','--delay','3',gameURL);key('Return');
      }
      let page;
      await until(async()=>!!(page=(await b.pages()).find(t=>!pages.includes(t)&&t.url()===gameURL)));
      observe(page);return page;
    };
    const blocked=async p=>{
      await until(()=>p.evaluate(()=>document.querySelector('#sessionText')?.textContent==='Вы вошли под другой сессией'));
      const state=()=>p.evaluate(()=>{
        const g=TE.game;
        return [g?.simClock(),g?.state.coins,g?.state.logs,g?.simStats.backend];
      });
      const prev=await state();
      assert(!prev[3] || prev[3]==='stopped');
      assert(await p.evaluate(async()=>!TE.Cloud.active() && !(await TE.Cloud.saveNow()) &&
        !!document.elementFromPoint(innerWidth/2,innerHeight/2)?.closest('#sessionPanel') &&
        !document.querySelector('#sessionPanel button,#sessionPanel input,#sessionPanel a')));
      await wait(450);
      assert.deepEqual(await state(),prev);
    };
    const reload=async (p,shortcut='F5')=>{
      await focus(p);
      const nav=p.waitForNavigation({waitUntil:'domcontentloaded',timeout:9000});
      key(shortcut);await nav;
      assert.equal(await p.evaluate(()=>performance.getEntriesByType('navigation')[0].type),'reload');
    };
    observe(first);await first.goto(gameURL);
    await first.waitForSelector('#authLogin',{visible:true});
    await first.type('#authLogin',uidMail);await first.type('#authPass',pw);await first.click('#authSubmit');
    await ready(first);
    await first.click('#tvSkip');
    await first.evaluate(async()=>{
      const g=TE.game,m=g.map,f=g.fog;
      g.quests.i=18;
      Object.assign(g.state,{storageCap:250,coins:500,logs:200,storageLevel:2,beams:50,planks:50});
      f.reveal([[6,3],[6,4],[8,3]]);
      for(let x=26;x<=33;x++)TE.placeBuilding(m,'road',x,14);
      TE.placeBuilding(m,'storage',26,15);TE.placeBuilding(m,'loading',29,15);
      f.recompute();g.renderUI();
      // This marker is unrelated to authentication. A duplicate copies it.
      sessionStorage.duplicateProbe='fixture';
    });
    await persist(first);
    const before=await epoch();
    const second=await open();
    await until(async()=>await epoch()>before);const t=Date.now();
    await blocked(first);
    console.log('Ctrl+T / Ctrl+L, first frozen and save refused, including 450 ms stability check',Date.now()-t,'ms');
    await ready(second);
    assert(await second.evaluate(()=>!sessionStorage.duplicateProbe && !!localStorage.te_auth_session));
    await focus(first);key('Escape');await blocked(first);
    const current=await epoch();
    await reload(first);
    await until(()=>first.evaluate(()=>!!document.querySelector('#sessionText') || !!window.TE?.game));
    console.log('F5 old, database epoch before/after',current,await epoch());
    assert.equal(await epoch(),current);
    await blocked(first);
    await reload(first,'ctrl+r');await blocked(first);
    assert.equal(await epoch(),current);
    await focus(second);await ready(second);
    await first.close();assert.equal(await epoch(),current);
    const economy=p=>p.evaluate(()=>[TE.game.state.logs,TE.game.state.coins]);
    const production=async p=>{
      await focus(p);await ready(p);
      const start=await economy(p);
      const z=await p.evaluate(()=>TE.game.zoom.target);
      await p.click(z>=1.5?'#zoomOut':'#zoomIn');
      assert.notEqual(await p.evaluate(()=>TE.game.zoom.target),z);
      await until(async()=> (await economy(p))[1]>start[1],8000);
      const end=await economy(p);
      assert.equal((start[0]-end[0])*3,(end[1]-start[1])*2);
      const ack=await one('select updated_at::text t from game_saves where user_id=$1',[uid]);
      await p.click('#cloudStatus');
      await until(async()=> (await one('select updated_at::text t from game_saves where user_id=$1',[uid])).t!==ack.t);
      assert((await snapshot(uid)).state.coins>=end[1]);
      console.log('Active tab: UI zoom + cloud save, logs/coins',start.join('/'),'to',end.join('/'));
    };
    await production(second);
    const confirmed=await snapshot(uid);
    await reload(second);await ready(second);
    assert.equal(await epoch(),current+1);
    assert((await economy(second))[1]>=confirmed.state.coins);
    console.log('F5 active restored the producing settlement');
    await second.setOfflineMode(true);
    await until(()=>second.evaluate(()=>!TE.Cloud.active() && !!document.querySelector('#sessionPanel')));
    const frozen=await economy(second);await wait(800);
    assert.deepEqual(await economy(second),frozen);
    await second.setOfflineMode(false);await ready(second);
    assert.equal(await epoch(),current+1);
    await second.evaluate(()=>{sessionStorage.duplicateProbe='fixture';});
    await persist(second);
    measure={events:[],hold:true};
    await second.evaluate(()=>{window.inFlight=TE.Cloud.saveNow();});
    await until(()=>measure.deliver);
    const third=await open(true);
    await until(async()=>await epoch()===current+2);
    const dup=Date.now();
    assert.equal(await measure.deliver(),'stale');measure=null;
    await blocked(second);
    assert.equal(await second.evaluate(()=>window.inFlight),false);
    console.log('Duplicate: stale save rejected, previous tab frozen including 450 ms check',Date.now()-dup,'ms');
    await ready(third);
    assert(await third.evaluate(()=>sessionStorage.duplicateProbe==='fixture' && !!localStorage.te_auth_session));
    console.log('Duplicate navigation type',await third.evaluate(()=>performance.getEntriesByType('navigation')[0].type));
    await second.setOfflineMode(true);await focus(second);
    await second.setOfflineMode(false);await blocked(second);
    await reload(second);await blocked(second);
    await production(third);
    assert.equal(await epoch(),current+2);
    await second.close();
    // New owner without a same-profile broadcast. Force reload before the
    // next periodic check, while this tab still thinks it is the owner.
    await focus(third);await persist(third);
    const other=await login();
    await until(()=>third.evaluate(()=>TE.Cloud.active()));
    const newer=(await claim(other)).body;
    assert.equal(newer.epoch,current+3);
    assert(await third.evaluate(()=>!document.querySelector('#sessionPanel')));
    await reload(third);await blocked(third);
    assert.equal(await epoch(),newer.epoch);
    assert((await command(other,newer,1,newer.save_data)).ok);
    assert((await command(other,newer,2,null,'close')).ok);
    await reload(third);await blocked(third);
    assert.equal(await epoch(),newer.epoch);
    console.log('F5 before notification, repeated F5, offline/reconnect and old tab close preserved latest owner');
    // Force two fresh entries before either can finish loading its map.
    const pair=[await b.newPage(),await b.newPage()];
    pair.forEach(observe);
    await Promise.all(pair.map(p=>p.goto(gameURL,{waitUntil:'domcontentloaded'})));
    await until(async()=>await epoch()===newer.epoch+2);
    const flags=()=>Promise.all(pair.map(p=>p.evaluate(()=>!!document.querySelector('#sessionPanel'))));
    await until(async()=> (await flags()).filter(Boolean).length===1);
    const loser=(await flags()).indexOf(true),winner=pair[1-loser];
    await production(winner);
    await blocked(pair[loser]);await blocked(third);
    assert.equal(await epoch(),newer.epoch+2);
    console.log('Two overlapping entries: one producer, one frozen, prior session still frozen');
  }finally{await b.close();}
}
function advisors(){
  const result=require('node:child_process').spawnSync('supabase',['db','advisors','--db-url','postgresql://postgres@127.0.0.1:54322/postgres?sslmode=disable','--type','security','--level','warn'],{
    cwd:require('node:os').tmpdir(),encoding:'utf8',env:{...process.env,PGPASSWORD:dbpass,SUPABASE_DB_PASSWORD:dbpass,SUPABASE_TELEMETRY_DISABLED:'1'}});
  assert.equal(result.status,0,'Supabase CLI advisor did not complete');
  const findings=JSON.parse(result.stdout).results;
  console.log('Local CLI security warnings or errors',findings.length);
  assert.deepEqual(findings.map(f=>f.name),[]);
}
(async()=>{
  try {
    await boot();
    if(process.argv.includes('--tabs'))await nativeTabs();else await exercise();
    assert.deepEqual(errors,[]);
  }finally{
    if(browser)await browser.close();
    if(gateway)gateway.close();
    for(const server of Object.values(sites))server.close();
    if(db)await db.end().catch(()=>{});
    for(const id of containers.reverse())try{docker(['stop','-t','2',id]);}catch{}
    try{docker(['network','rm',name]);}catch{}
  }
})().catch(e=>{
  // Do not print response bodies, executed SQL, request headers or credentials.
  if(e.stderr)console.error(String(e.stderr).replace(/[a-z0-9]{20,}/gi,'[private]').slice(-290));
  console.error(e.name,e.code||'',typeof e.actual==='number'?e.actual:'',String(e.message).split('\n')[0].replace(/[a-z0-9]{20,}/gi,'[private]').slice(0,120),
    e.stack?.split('\n').filter(s=>s.includes('check_session_stack.js:')).join('\n'));
  process.exitCode=1;
});
