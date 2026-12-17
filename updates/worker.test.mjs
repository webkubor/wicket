import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker,{record,dispatch} from './worker.mjs';

const origin='https://wicket-updates.webkubor.online';
const manifest=(v,published)=>({
  version:v,notes:'Test notes',pub_date:new Date(published*1000).toISOString(),
  platforms:{'darwin-aarch64':{signature:'fixture',url:`https://pub-6ad33d2f5ccc440fb54a7e1ad325e127.r2.dev/v${v}/Wicket_${v}_aarch64.app.tar.gz`}}
});

test('double opt-in, publishing, retry, deduplication and removal',async t=>{
  const db=new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
  const DB={
    prepare:q=>({bind:(...args)=>({
      first:()=>db.prepare(q).get(...args),run:()=>db.prepare(q).run(...args),
      all:()=>({results:db.prepare(q).all(...args)})
    })}),
    batch:stmts=>stmts.map(s=>s.run())
  };
  const env={DB,SEND_KEY:'stub'};
  const sent=[];
  let fail=false;
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    if(options.method==='HEAD')return new Response(null);
    assert.equal(url,'https://api.resend.com/emails');
    sent.push({key:options.headers['Idempotency-Key'],...JSON.parse(options.body)});
    return fail?new Response('',{status:429}):Response.json({id:'fixture'});
  });
  const post=(path,params,source=origin)=>{
    const body=new URLSearchParams(params);
    return worker.fetch(new Request(origin+path,{method:'POST',body,headers:{
      origin:source,'content-length':String(body.toString().length)}}),env);
  };
  let seconds=1800000000;
  t.mock.method(Date,'now',()=>seconds*1000);
  const email='reader'+'@example.invalid';
  assert.equal((await post('/',{email},'https://example.org')).status,403);
  assert.equal((await post('/',{email})).status,200);
  await post('/',{email});
  assert.equal(sent.length,1);
  const token=sent[0].text.match(/#([0-9a-f]+)/)[1];
  await worker.fetch(new Request(origin+'/confirm#'+token),env);
  assert.equal(db.prepare('SELECT confirmed FROM members').get().confirmed,null);
  assert.equal((await post('/confirm',{token})).status,200);
  assert.equal((await post('/confirm',{token})).status,400);
  await record(DB,manifest('0.14.1',seconds-60));
  assert.equal(db.prepare('SELECT audience FROM releases').get().audience,0);
  seconds+=60;
  const release=manifest('0.14.2',seconds);
  await record(DB,release);
  fail=true;
  await dispatch(env);
  assert.equal(db.prepare('SELECT error FROM deliveries').get().error,'provider-429');
  fail=false;
  seconds+=601;
  await Promise.all([dispatch(env),dispatch(env)]);
  await record(DB,release);
  await dispatch(env);
  assert.equal(sent.length,3);
  assert.equal(sent[1].key,sent[2].key);
  assert.equal(db.prepare('SELECT receipt FROM deliveries').get().receipt,'fixture');
  const removal=sent[2].text.match(/#([0-9a-f]+)/)[1];
  await post('/unsubscribe',{token:removal});
  assert.equal(db.prepare('SELECT count(*) n FROM members').get().n,0);
  assert.equal(db.prepare('SELECT count(*) n FROM deliveries').get().n,0);
  await record(DB,manifest('0.14.3',seconds));
  await dispatch(env);
  assert.equal(sent.length,3);
  db.close();
});
