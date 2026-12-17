// 浏览器预览用的测试邮箱 mock，行为对齐 scripts/wicket-testmail。Catchmail 地址生成后约 6 秒「收到」一封带验证码的信。
import providersFile from "../../scripts/test-inboxes.json";

type P = (typeof providersFile.providers)[number];
const providers = providersFile.providers.map((p: P) => ({ ...p, readable: !!p.api, public: p.public !== false }));
const recent: { address: string; created_at: string }[] = [];

function arg(args: string[], name: string) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] ?? "" : "";
}

function describe(address: string, created_at: string | null = null) {
  const p = providers.find((x) => x.domains.includes(address.split("@")[1]));
  if (!p) throw new Error(`${address.split("@")[1]} 不是登记过的测试邮箱域名`);
  const name = address.split("@")[0];
  return {
    address, provider: p.id, provider_name: p.name, readable: p.readable, public: p.public, retention_days: p.retention_days,
    web_url: p.web.replace("{name}", encodeURIComponent(name)), created_at,
  };
}

function messages(address: string) {
  const r = recent.find((x) => x.address === address);
  if (!r || Date.now() - Date.parse(r.created_at) < 6000) return [];
  return [
    { id: "m2", sender: "Acme <no-reply@acme.dev>", subject: "Your Acme sign-in code", date: new Date(Date.parse(r.created_at) + 6000).toISOString(), codes: ["482913"], checked: true },
    { id: "m1", sender: "Acme <hello@acme.dev>", subject: "Welcome to Acme", date: new Date(Date.parse(r.created_at) + 5000).toISOString(), codes: [], checked: false },
  ];
}

export function handleTestmail(args: string[]): unknown {
  const cmd = args[1];
  if (cmd === "providers") return { providers, errors: [] };
  if (cmd === "addresses") return { addresses: recent.map((r) => describe(r.address, r.created_at)) };
  if (cmd === "new") {
    const p = providers.find((x) => x.id === (arg(args, "--provider") || "catchmail"))!;
    const name = arg(args, "--name") || `test-${Math.random().toString(16).slice(2, 10)}`;
    const address = `${name}@${p.domains[0]}`;
    const created_at = new Date().toISOString();
    recent.splice(0, recent.length, { address, created_at }, ...recent.filter((r) => r.address !== address));
    return describe(address, created_at);
  }
  const address = arg(args, "--address");
  if (cmd === "forget") {
    const i = recent.findIndex((r) => r.address === address);
    if (i >= 0) recent.splice(i, 1);
    return { ok: true, removed: i >= 0 ? 1 : 0 };
  }
  const d = describe(address);
  if (!d.readable) throw new Error(`${d.provider_name} 没有接口，Wicket 不读它的信；在浏览器打开：${d.web_url}`);
  if (cmd === "inbox") { const list = messages(address); return { ...d, total: list.length, messages: list }; }
  if (cmd === "read") {
    const m = messages(address).find((x) => x.id === arg(args, "--id"));
    if (!m) throw new Error("没有这封信");
    return { ...m, to: address, body: m.codes.length ? `Your verification code is\n${m.codes[0]}\nIt expires in 10 minutes.` : "Thanks for signing up.", html: "" };
  }
  throw new Error(`mock 不认识 testmail ${cmd}`);
}
