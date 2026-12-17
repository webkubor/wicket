// 模板里直接用的全局双语函数（main.ts 注册），见 src/i18n.ts。
export {};

declare module "vue" {
  interface ComponentCustomProperties {
    L: (zh: string, en: string) => string;
  }
}
