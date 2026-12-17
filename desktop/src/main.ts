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
