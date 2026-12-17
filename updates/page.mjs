export function page(en, state, status=200) {
  const t=(zh,english)=>en?english:zh;
  const label={
    subscribe:t('订阅版本更新','Get release emails'),confirm:t('确认订阅','Confirm subscription'),
    unsubscribe:t('退订更新','Unsubscribe'),sent:t('请查看邮箱','Check your inbox'),
    confirmed:t('已订阅','Subscribed'),removed:t('已退订','Unsubscribed'),
    invalid:t('地址或链接无效','Invalid address or link'),limit:t('请稍后再试','Try again later'),
    error:t('暂时无法处理','Service unavailable')
  }[state];
  const details={
    subscribe:t('每次发版一封，仅在你确认后发送。可随时退订。','One email per release after confirmation. Unsubscribe anytime.'),
    confirm:t('从下个版本开始，你会收到更新说明和下载地址。','Receive release notes and a download link starting with the next version.'),
    unsubscribe:t('确认后，我们会删除订阅邮箱。','Confirm to delete your email from this list.'),
    sent:t('如果你尚未订阅，请在 24 小时内打开确认邮件。也请检查垃圾邮件。','If you’re new to this list, confirm within 24 hours. Check spam too.'),
    confirmed:t('下一次更新时见。','See you at the next release.'),
    removed:t('你不会再收到版本更新邮件。','You will no longer get release emails.'),
    invalid:t('请从官网重新申请，或打开最新邮件里的链接。','Start again or use the link in the latest email.'),
    limit:t('今天的申请次数已达上限，请明天再试。','Too many requests. Please try tomorrow.'),
    error:t('请稍后重试。','Please try again later.')
  }[state];
  const signup = state==='subscribe';
  const action = state==='confirm'||state==='unsubscribe';
  const form = signup||action ? `<form method="post">
    ${signup?`<input type="email" name="email" aria-label="Email" placeholder="Email" maxlength="254" required autocomplete="email">
    <input type="hidden" name="website">`:'<input type="hidden" name="token">'}
    <button ${action?'disabled':''}>${signup?t('发送确认邮件','Send confirmation'):label}</button></form>`:'';
  return new Response(`<!doctype html><html lang="${en?'en':'zh-CN'}"><meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1"><title>${label} · Wicket</title>
    <style>body{background:#faf8f5;color:#231e19;font:17px/1.6 system-ui;margin:0}
    main{max-width:440px;margin:12vh auto;padding:28px}h1{font-size:32px;line-height:1.2}
    input,button{box-sizing:border-box;display:block;width:100%;font:inherit;border-radius:12px;
    padding:12px 16px;margin:16px 0;border:1px solid #c6bbae}input[hidden],input[type=hidden]{display:none}
    button{background:#fd9146;color:#261204;border:none;font-weight:600;cursor:pointer}
    button:disabled{opacity:.5}a{color:#89400d}small{display:block;margin-top:2rem}</style>
    <main><strong>Wicket</strong><h1>${label}</h1><p>${details}</p>${form}
    <small><a href="https://wicket.webkubor.online/${en?'en/':''}">${t('返回官网','Home')}</a> ·
    <a href="https://wicket.webkubor.online/privacy.html#updates">${t('订阅隐私说明','Privacy')}</a></small></main>
    ${action?`<script>const key=location.hash.slice(1);
    if(/^[a-f0-9]{32}$/.test(key)){document.querySelector('input').value=key;document.querySelector('button').disabled=false}
    </script>`:''}</html>`,
    {status,headers:{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store',
      'Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex',
      'Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"}});
}
