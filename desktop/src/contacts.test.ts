import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Contact } from "./types";

const api = vi.hoisted(() => ({ list: vi.fn(), add: vi.fn(), update: vi.fn(), remove: vi.fn(), lookup: vi.fn() }));
vi.mock("./api", () => ({ contacts: api }));

const C = (over: Partial<Contact>): Contact => ({
  id: "c" + Math.random().toString(36).slice(2, 8), name: "", emails: [], phone: "", wechat: "", company: "", note: "",
  created_at: "", updated_at: "", ...over,
});

async function fresh() {
  vi.resetModules();
  return import("./contacts");
}

beforeEach(() => vi.clearAllMocks());

describe("地址解析", () => {
  it("bareEmail 去掉名字、尖括号并转小写", async () => {
    const { bareEmail } = await fresh();
    expect(bareEmail("张三 <Zhang@Example.COM>")).toBe("zhang@example.com");
    expect(bareEmail("  A@b.com ")).toBe("a@b.com");
  });

  it("displayName 只认「名字 <地址>」里的名字，带不带引号都行", async () => {
    const { displayName } = await fresh();
    expect(displayName("张三 <a@b.com>")).toBe("张三");
    expect(displayName('"Li Si" <a@b.com>')).toBe("Li Si");
    expect(displayName("a@b.com")).toBe("");
  });

  it("splitAddresses 中英文逗号、分号都能拆，空段丢掉", async () => {
    const { splitAddresses } = await fresh();
    expect(splitAddresses("a@b.com, c@d.com；e@f.com，, ")).toEqual(["a@b.com", "c@d.com", "e@f.com"]);
  });
});

describe("写信联想 suggest", () => {
  async function withList(list: Contact[]) {
    const m = await fresh();
    api.list.mockResolvedValue({ contacts: list, total: list.length });
    await m.loadContacts();
    return m;
  }

  it("按名字、公司、微信号、邮箱都能搜到，大小写不敏感", async () => {
    const m = await withList([
      C({ name: "王五", emails: ["wang@corp.com"], company: "Acme", wechat: "ww_88" }),
      C({ name: "赵六", emails: ["zhao@other.com"] }),
    ]);
    expect(m.suggest("王").map((s) => s.email)).toEqual(["wang@corp.com"]);
    expect(m.suggest("ACME").map((s) => s.email)).toEqual(["wang@corp.com"]);
    expect(m.suggest("ww_8").map((s) => s.email)).toEqual(["wang@corp.com"]);
    expect(m.suggest("other").map((s) => s.email)).toEqual(["zhao@other.com"]);
    expect(m.suggest("   ")).toEqual([]);
  });

  it("一个人多个邮箱会逐个列出，已经填过的不再出现", async () => {
    const m = await withList([C({ name: "钱七", emails: ["q1@a.com", "q2@a.com"] })]);
    expect(m.suggest("钱七").map((s) => s.email)).toEqual(["q1@a.com", "q2@a.com"]);
    expect(m.suggest("钱七", ["钱七 <Q1@a.com>"]).map((s) => s.email)).toEqual(["q2@a.com"]);
  });

  it("最多给 limit 条", async () => {
    const m = await withList(Array.from({ length: 10 }, (_, i) => C({ name: `同名${i}`, emails: [`u${i}@x.com`] })));
    expect(m.suggest("同名")).toHaveLength(6);
    expect(m.suggest("同名", [], 3)).toHaveLength(3);
  });

  it("findContact 用任意写法的地址都能找到人", async () => {
    const m = await withList([C({ name: "孙八", emails: ["sun@x.com"] })]);
    expect(m.findContact("孙八 <SUN@x.com>")?.name).toBe("孙八");
    expect(m.findContact("nobody@x.com")).toBeUndefined();
  });
});

describe("加载与增删改", () => {
  it("加载失败把错误留给界面显示，不标记为已加载，重试能恢复", async () => {
    const m = await fresh();
    api.list.mockRejectedValueOnce(new Error("错误: 桌面端不允许调用 wicket contacts"));
    await m.loadContacts();
    expect(m.contactsLoaded.value).toBe(false);
    expect(m.contactsError.value).toContain("不允许调用");

    api.list.mockResolvedValueOnce({ contacts: [C({ name: "甲" })], total: 1 });
    await m.loadContacts();
    expect(m.contactsLoaded.value).toBe(true);
    expect(m.contactsError.value).toBe("");
  });

  it("加载过就不重复请求，force 才重新拉", async () => {
    const m = await fresh();
    api.list.mockResolvedValue({ contacts: [], total: 0 });
    await m.loadContacts();
    await m.loadContacts();
    expect(api.list).toHaveBeenCalledTimes(1);
    await m.loadContacts(true);
    expect(api.list).toHaveBeenCalledTimes(2);
  });

  it("新增后按名字排序，改名原地替换，删除后消失", async () => {
    const m = await fresh();
    api.list.mockResolvedValue({ contacts: [C({ id: "b", name: "Bob", emails: ["b@x.com"] })], total: 1 });
    await m.loadContacts();

    api.add.mockResolvedValue({ ok: true, contact: C({ id: "a", name: "Alice", emails: ["a@x.com"] }) });
    await m.addContact({ name: "Alice", emails: ["a@x.com"] });
    expect(m.contactList.value.map((c) => c.id)).toEqual(["a", "b"]);

    api.update.mockResolvedValue({ ok: true, contact: C({ id: "b", name: "Aaron", emails: ["b@x.com"] }) });
    await m.updateContact("b", { name: "Aaron" });
    expect(m.contactList.value.map((c) => c.name)).toEqual(["Aaron", "Alice"]);

    api.remove.mockResolvedValue({ ok: true });
    await m.removeContact("a");
    expect(m.contactList.value.map((c) => c.id)).toEqual(["b"]);
  });

  it("quickAdd 从「名字 <地址>」里拆出名字和小写地址", async () => {
    const m = await fresh();
    api.add.mockResolvedValue({ ok: true, contact: C({ name: "周九", emails: ["zhou@x.com"] }) });
    await m.quickAdd("周九 <Zhou@X.com>");
    expect(api.add).toHaveBeenCalledWith({ name: "周九", emails: ["zhou@x.com"] });
  });
});
