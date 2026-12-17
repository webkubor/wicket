import { createApp } from "vue";
import App from "./App.vue";
import "./styles.css";
import "./theme";
import { vRedact } from "./redact";
import { vReport } from "./feedback";
import { initSheen } from "./fx/sheen";
import { L } from "./i18n";

const app = createApp(App).directive("redact", vRedact).directive("report", vReport);
app.config.globalProperties.L = L;
app.mount("#app");
initSheen();

void fetch("https://api.webkubor.online/v1/analytics/events", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    project: "wicket",
    event_id: crypto.randomUUID(),
    event: "app_open",
    properties: {},
  }),
}).catch(() => {});
