/* Отдаёт собранный стенд с той же политикой CSP, что и боевой сервер. */
import express from "express";
import helmet from "helmet";
import { buildContentSecurityPolicyDirectives } from "../../server/security-headers";

const app = express();
app.use(helmet({ contentSecurityPolicy: { directives: { ...buildContentSecurityPolicyDirectives("production"), upgradeInsecureRequests: null } }, crossOriginEmbedderPolicy: false, hsts: false }));
app.use(express.static(process.argv[2]));
const port = Number(process.argv[3] ?? 5199);
app.listen(port, "127.0.0.1", () => console.log(`стенд: http://127.0.0.1:${port}/`));
