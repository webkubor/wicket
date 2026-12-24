import { bindings, defineConfig, triggers } from "cf/config";

export default defineConfig({
	worker: {
		name: "wicket-updates",
		compatibilityDate: "2026-12-17",
		entrypoint: "worker.mjs",
		workersDev: false,
		previewUrls: false,
		observability: {
			enabled: true,
			traces: {
				enabled: true,
			},
		},
		domains: [
			"wicket-updates.webkubor.online",
		],
		triggers: [
			triggers.scheduled({
				schedule: "*/5 * * * *",
			}),
		],
		env: {
			DB: bindings.d1({
				name: "wicket-updates",
				id: "7ac0b62e-b868-425a-9fc8-1f8fa2d2a788",
			}),
		},
	},
});
