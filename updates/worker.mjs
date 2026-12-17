import { page } from './page.mjs';

const origin = 'https://wicket-updates.webkubor.online';
const r2 = 'https://pub-6ad33d2f5ccc440fb54a7e1ad325e127.r2.dev';
const token = () => crypto.randomUUID().replaceAll('-', '');
const now = () => Math.floor(Date.now()/1000);
const hash = async value => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
  new TextEncoder().encode(value))), b => b.toString(16).padStart(2,'0')).join('');
const sql = (db, query, ...args) => db.prepare(query).bind(...args);

async function send(env, to, subject, text, key) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST', signal: AbortSignal.timeout(12000),
    headers: {Authorization: 'Bearer ' + env.SEND_KEY, 'Content-Type':'application/json', 'Idempotency-Key':key},
    body: JSON.stringify({from:'Wicket <wicket@webkubor.online>', to:[to], subject, text})
  });
  if (!response.ok) throw Error('provider-' + response.status);
  const {id} = await response.json();
  if (!id) throw Error('no-receipt');
  return id;
}

async function allow(db, key, max, period) {
  const bucket = await hash(key + ':' + Math.floor(now()/period));
  const row = await sql(db, `INSERT INTO limits VALUES (?,1,?) ON CONFLICT(bucket)
    DO UPDATE SET n=n+1 RETURNING n`, bucket, now()+period).first();
  return row.n <= max;
}

async function subscribe(env, req, data, en) {
  const email = String(data.get('email') || '').trim().toLowerCase();
  if (email.length > 254 || !/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,63}$/.test(email)
    || data.get('website')) return page(en, 'invalid', 400);
  const db = env.DB;
  const ip = req.headers.get('cf-connecting-ip') || 'local';
  if (!await allow(db, 'ip:'+ip, 4, 3600)) return page(en, 'limit', 429);
  if (!await allow(db, email, 2, 86400)) return page(en, 'sent');
  if (!await allow(db, 'global', 30, 86400)) return page(en, 'limit', 429);
  const id = token(), challenge = token();
  const insert = await sql(db, `INSERT INTO members (id,email,lang,created,challenge)
    VALUES (?,?,?,?,?) ON CONFLICT(email) DO UPDATE SET created=excluded.created,
    id=excluded.id,challenge=excluded.challenge,lang=excluded.lang
    WHERE confirmed IS NULL AND created < ? RETURNING id`,
    id,email,en?'en':'zh',now(),await hash(challenge),now()-900).first();
  if (insert) {
    const url = origin+'/confirm'+(en?'?en':'')+'#'+challenge;
    try {
      await send(env,email,en?'Confirm Wicket release emails':'确认订阅 Wicket 更新',
        en?`Confirm within 24 hours:\n${url}\n\nIgnore this message if you didn't request it.`
          :`请在 24 小时内打开链接并确认订阅。\n${url}\n\n如果不是你本人申请，请忽略这封邮件。`,'confirm/'+id);
    } catch {
      await sql(db,'DELETE FROM members WHERE id=? AND confirmed IS NULL',id).run();
      console.error('Wicket confirmation failed');
      return page(en,'error',503);
    }
  }
  return page(en,'sent');
}

async function handle(req,env) {
  const url = new URL(req.url), en = url.searchParams.has('en'), path = url.pathname.slice(1);
  if (!['','confirm','unsubscribe'].includes(path)) return new Response(null,{status:404});
  if (req.method==='GET') return page(en,path || 'subscribe');
  if (req.method!=='POST'||req.headers.get('origin')!==origin||
      !req.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')||
      !(Number(req.headers.get('content-length') || Infinity)<=1024)) return new Response(null,{status:403});
  const data = await req.formData();
  if (!path) return subscribe(env,req,data,en);
  const t = data.get('token');
  if (!/^[0-9a-f]{32}$/.test(t)) return page(en,'invalid',400);
  if(path==='unsubscribe'){
    await sql(env.DB,'DELETE FROM members WHERE removal=?', t).run();
    return page(en,'removed');
  }
  const row = await sql(env.DB, `UPDATE members SET confirmed=?,challenge=NULL,removal=?
    WHERE challenge=? AND created>? AND confirmed IS NULL RETURNING id`,
    now(),token(),await hash(t),now()-86400).first();
  return row ? page(en,'confirmed') : page(en,'invalid',400);
}

export async function record(db, manifest) {
  const {version,notes,pub_date,platforms} = manifest;
  const published = Date.parse(pub_date)/1000;
  const target=platforms?.['darwin-aarch64'];
  if(!/^\d+\.\d+\.\d+$/.test(version)||!Number.isFinite(published)||published>now()||
    !target?.signature||target.url!==`${r2}/v${version}/Wicket_${version}_aarch64.app.tar.gz`||
    typeof notes!=='string'||!notes.trim()||notes.length>10000) throw Error('invalid release');
  if(await sql(db,'SELECT 1 FROM releases WHERE version=?',version).first()) return;
  const head = await fetch(target.url,{method:'HEAD'});
  if(!head.ok) throw Error('missing package');
  await db.batch([
    sql(db,`INSERT OR IGNORE INTO releases SELECT ?,?,?,count(*) FROM members WHERE confirmed<?`,
      version,published,notes,published),
    sql(db,`INSERT OR IGNORE INTO deliveries(version,member)
      SELECT ?,id FROM members WHERE confirmed<?`,version,published)
  ]);
}

export async function dispatch(env) {
  const db = env.DB;
  const {results} = await sql(db,`SELECT version,member FROM deliveries WHERE receipt IS NULL
    AND next<=? AND attempts<6 ORDER BY next LIMIT 8`,now()).all();
  for (const {version,member} of results) {
    const claim = await sql(db,`UPDATE deliveries SET attempts=attempts+1, next=?,
      first_try=coalesce(first_try,?) WHERE version=? AND member=? AND next<=? AND receipt IS NULL
      AND attempts<6 RETURNING attempts,first_try`,now()+300,now(),version,member,now()).first();
    if(!claim) continue;
    const m = await sql(db,`SELECT email,lang,removal,notes FROM members JOIN releases
      ON version=? WHERE id=? AND confirmed<published`,version,member).first();
    if(!m) continue;
    const en = m.lang==='en';
    const link=origin+'/unsubscribe'+(en?'?en':'')+'#'+m.removal;
    try {
      if(now()-claim.first_try>=23*3600) throw Error('expired');
      const id=await send(env,m.email,`Wicket ${version} ${en?'is available':'已发布'}`,
        `${m.notes}\n\n${en?'Download':'下载'}\n${r2}/v${version}/Wicket_${version}_aarch64.app.tar.gz\n\n${en?'Unsubscribe':'退订'}\n${link}`,
        'wicket/'+version+'/'+member);
      await sql(db,'UPDATE deliveries SET receipt=?,error=NULL WHERE version=? AND member=?',id,version,member).run();
    } catch(e) {
      const reason = /^provider-\d+$|^expired$/.test(e.message)?e.message:'delivery-unknown';
      await sql(db,'UPDATE deliveries SET error=?,next=? WHERE version=? AND member=?',
        reason,now()+300*2**claim.attempts,version,member).run();
      console.error('Wicket delivery failed', version, reason, claim.attempts);
    }
    if(results.length>1) await new Promise(resolve=>setTimeout(resolve,600));
  }
}

export default {
  fetch: async(req,env) => {
    try { return await handle(req,env); }
    catch { console.error('Subscription request failed'); return page(false,'error',503); }
  },
  async scheduled(_event,env) {
    await env.DB.batch([sql(env.DB,'DELETE FROM members WHERE confirmed IS NULL AND created<=?',now()-86400),
      sql(env.DB,'DELETE FROM limits WHERE expires<=?',now())]);
    try {
      const response = await fetch(r2+'/latest.json',{cache:'no-store'});
      if(!response.ok) throw Error('release unavailable');
      await record(env.DB, await response.json());
    } finally { await dispatch(env); }
  }
};
