const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const path = require("path");
const { URL } = require("url");

const PORT = Number(process.env.PORT || 3000);
const SGP_URL = process.env.SGP_URL || "https://sgfibra.sgp.tsmx.app";
const SGP_APP = process.env.SGP_APP || "";
const SGP_TOKEN = process.env.SGP_TOKEN || "";
const SGP_WEB_USER = clean(process.env.SGP_WEB_USER || "", 80);
const SGP_WEB_PASSWORD = String(process.env.SGP_WEB_PASSWORD || "");
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
const DAILY_LIMIT = Number(process.env.DAILY_LIMIT || 2);
const SUBMISSION_LOCK_MS = Number(process.env.SUBMISSION_LOCK_MS || 5 * 60 * 1000);
const PUBLIC_BASE_URL = process.env.PUBLIC_BASE_URL || "";
const PRECADASTRO_ATIVAR = String(process.env.PRECADASTRO_ATIVAR || "true") === "true";
const DEFAULT_MAP_LL = clean(process.env.DEFAULT_MAP_LL || "", 80);
const ADMIN_USER = clean(process.env.ADMIN_USER || "Gustavo", 80);
const ADMIN_PASSWORD = String(process.env.ADMIN_PASSWORD || "");
const CONTACT_WHATSAPP = clean(process.env.CONTACT_WHATSAPP || "(11) 91497-3216", 40);
const CONTACT_EMAIL = clean(process.env.CONTACT_EMAIL || "sgfibra.contato@gmail.com", 180);
const SITE_URL = clean(process.env.SITE_URL || "https://sgfibra.com.br", 220);
const APP_PLAY_STORE_URL = clean(
  process.env.APP_PLAY_STORE_URL || "https://play.google.com/store/apps/details?id=br.com.sgfibra.app",
  500
);
const SIGNATURE_CONTRACT_URL_TEMPLATE = clean(process.env.SIGNATURE_CONTRACT_URL_TEMPLATE || "", 700);
const GOOGLE_REVIEW_URL = clean(
  process.env.GOOGLE_REVIEW_URL || "https://share.google/xzOgr6uyXR8uDLQsg",
  500
);
const EMAIL_INITIAL_DELAY_MS = Number(process.env.EMAIL_INITIAL_DELAY_MS || 45000);
const EMAIL_RETRY_DELAY_MS = Number(process.env.EMAIL_RETRY_DELAY_MS || 30000);
const TERM_READY_ATTEMPTS = Number(process.env.TERM_READY_ATTEMPTS || 4);
const TERM_READY_INTERVAL_MS = Number(process.env.TERM_READY_INTERVAL_MS || 15000);
const KEEPALIVE_ENABLED = String(process.env.KEEPALIVE_ENABLED || "false") === "true";
const KEEPALIVE_INTERVAL_MS = Number(process.env.KEEPALIVE_INTERVAL_MS || 10 * 60 * 1000);
const PUBLIC_HOST = (() => {
  try {
    return (PUBLIC_BASE_URL ? new URL(PUBLIC_BASE_URL).hostname : "cadastro.sgfibra.com.br").toLowerCase();
  } catch {
    return "cadastro.sgfibra.com.br";
  }
})();
const ALLOW_RENDER_HOST = String(process.env.ALLOW_RENDER_HOST || "false") === "true";
const KEEPALIVE_URL = clean(process.env.KEEPALIVE_URL || `${PUBLIC_BASE_URL || "https://cadastro.sgfibra.com.br"}/health`, 300);
const sessions = new Map();
const rates = new Map();
const inFlightCadastros = new Map();
const adminEvents = [];
const queueJobs = [];
let queueRunning = false;
let queueTimer = null;
const logoPath = path.join(__dirname, "..", "imagens", "logo-transparent.png");
const MAX_UPLOAD_BYTES = Number(process.env.MAX_UPLOAD_BYTES || 5 * 1024 * 1024);
const MAX_REQUEST_BYTES = Number(process.env.MAX_REQUEST_BYTES || 14 * 1024 * 1024);
const allowedDocumentTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

const internetOnlyPlans = {
  "300": { id: 1, name: "300 Mega" },
  "500": { id: 3, name: "500 Mega" },
  "700": { id: 4, name: "700 Mega" }
};

const contractConfig = {
  popId: Number(process.env.CONTRACT_POP_ID || 1),
  nasId: Number(process.env.CONTRACT_NAS_ID || 1),
  portadorId: Number(process.env.CONTRACT_PORTADOR_ID || 1),
  formacobrancaId: Number(process.env.CONTRACT_FORMACOBRANCA_ID || process.env.CONTRACT_FORMA_COBRANCA_CODIGO || 6),
  formaCobrancaCodigo: Number(process.env.CONTRACT_FORMA_COBRANCA_CODIGO || 6),
  vencimentoDia: Number(process.env.CONTRACT_VENCIMENTO_DIA || 10),
  modoAquisicao: Number(process.env.CONTRACT_MODOAQUISICAO || 1),
  osInstalacao: String(process.env.CONTRACT_OS_INSTALACAO || "true") === "true",
  plans: parsePlans(process.env.PLANS_JSON || "{}")
};

const emailConfig = {
  enabled: String(process.env.CONFIRMATION_EMAIL_ENABLED || "false") === "true",
  brevoApiKey: String(process.env.BREVO_API_KEY || ""),
  brevoSenderEmail: clean(process.env.BREVO_SENDER_EMAIL || "", 180),
  brevoSenderName: clean(process.env.BREVO_SENDER_NAME || "SG Fibra", 80),
  host: clean(process.env.SMTP_HOST || "", 180),
  port: Number(process.env.SMTP_PORT || 465),
  secure: String(process.env.SMTP_SECURE || "true") === "true",
  user: clean(process.env.SMTP_USER || "", 180),
  pass: String(process.env.SMTP_PASS || ""),
  from: clean(process.env.SMTP_FROM || process.env.SMTP_USER || "", 220),
  replyTo: clean(process.env.SMTP_REPLY_TO || process.env.SMTP_FROM || process.env.SMTP_USER || "", 220)
};

const installationDescriptionTemplate = clean(process.env.INSTALLATION_SERVICE_DESCRIPTION || "", 1500);

const knownPlanIds = {
  "300": 1,
  "300-mega": 1,
  "300-mega-internet": 1,
  "500": 3,
  "500-mega": 3,
  "500-mega-internet": 3,
  "700": 4,
  "700-mega": 4,
  "700-mega-internet": 4
};

const vencimentoIdByDay = {
  5: 1,
  10: 2,
  20: 4,
  30: 6
};

function parsePlans(value) {
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function isInternetOnlyPlan(key, plan) {
  const text = `${key} ${plan?.name || ""}`.toLowerCase();
  const blocked = ["tv", "globo", "globoplay", "premiere", "telecine", "sportv", "espn", "voip", "telefone"];
  return !blocked.some((term) => text.includes(term));
}

function publicPlanEntries() {
  const merged = { ...internetOnlyPlans };
  Object.entries(contractConfig.plans).forEach(([key, plan]) => {
    if (internetOnlyPlans[key]) {
      merged[key] = plan;
    } else if (!knownPlanIds[key]) {
      merged[key] = plan;
    }
  });
  const entries = Object.entries(merged).filter(([key, plan]) => isInternetOnlyPlan(key, plan));
  return entries.length ? entries : Object.entries(internetOnlyPlans);
}

function planIdFor(key) {
  const planKey = clean(key, 60);
  const plan = contractConfig.plans[planKey] || internetOnlyPlans[planKey];
  return Number(plan?.id || knownPlanIds[planKey] || 0);
}

function planLabelFor(key) {
  const planKey = clean(key, 60);
  const plan = contractConfig.plans[planKey] || internetOnlyPlans[planKey];
  return clean(plan?.name || planKey || "Plano nao informado", 100);
}

function vencimentoId(day = 0) {
  if (day > 0) return vencimentoIdByDay[day] || day;
  const explicit = Number(process.env.CONTRACT_VENCIMENTO_ID || 0);
  if (explicit > 0) return explicit;
  return vencimentoIdByDay[contractConfig.vencimentoDia] || contractConfig.vencimentoDia;
}

function vencimentoDayFor(value) {
  const day = Number(onlyDigits(value));
  return vencimentoIdByDay[day] ? day : 0;
}

function availabilityLabelFor(value) {
  const options = {
    manha: "Manhã das 9h às 12h",
    tarde: "Tarde das 12h às 17h",
    total: "Disponibilidade total"
  };
  return options[clean(value, 20).toLowerCase()] || "";
}

function clean(value, max = 180) {
  return String(value || "").replace(/<[^>]*>/g, "").trim().slice(0, max);
}

function supportCode() {
  return crypto.randomBytes(4).toString("hex").toUpperCase();
}

function parseJsonSafe(text) {
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return {};
  }
}

function errorSummary(error) {
  return clean(error?.message || error, 500);
}

function normalizedErrorSummary(error) {
  return errorSummary(error)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function fillTemplate(template, values) {
  return String(template).replace(/\{(\w+)\}/g, (_, key) => values[key] || "");
}

function contractSignatureUrl(contractId) {
  const id = clean(contractId, 40);
  if (!SIGNATURE_CONTRACT_URL_TEMPLATE || !id || id === "em analise") return "";
  return fillTemplate(SIGNATURE_CONTRACT_URL_TEMPLATE, {
    id,
    contrato: id,
    contractId: id,
    contrato_id: id
  });
}

function firstMatch(text, pattern) {
  return String(text || "").match(pattern)?.[1] || "";
}

function publicBaseUrl(req = null) {
  const configured = clean(PUBLIC_BASE_URL, 220).replace(/\/$/, "");
  if (configured) return configured;
  if (req?.headers?.host) return `https://${req.headers.host}`;
  return "";
}

function termSignature(contractId) {
  return crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(`contrato-termo:${contractId}`)
    .digest("hex")
    .slice(0, 32);
}

function validTermSignature(contractId, signature) {
  const expected = termSignature(contractId);
  const received = clean(signature, 80);
  return received.length === expected.length && crypto.timingSafeEqual(Buffer.from(received), Buffer.from(expected));
}

function contractTermUrl(contractId) {
  const id = clean(contractId, 40);
  const base = publicBaseUrl();
  if (!base || !id || id === "em analise") return "";
  return `${base}/contrato/${encodeURIComponent(id)}/termo?assinatura=${termSignature(id)}`;
}

async function contractTermHtml(contractId) {
  const data = await sgpGetJson(`/api/contrato/termoaceite/${encodeURIComponent(contractId)}/`, {
    app: SGP_APP,
    token: SGP_TOKEN
  }, "o termo do contrato");
  return typeof data?.html === "string" ? data.html : "";
}

async function waitForContractTerm(contractId) {
  const id = clean(contractId, 40);
  if (!id || id === "em analise") return false;
  let lastError = "";
  for (let attempt = 1; attempt <= TERM_READY_ATTEMPTS; attempt += 1) {
    try {
      const html = await contractTermHtml(id);
      if (html.trim()) return true;
      lastError = "SGP ainda nao retornou o HTML do contrato.";
    } catch (error) {
      lastError = errorSummary(error);
    }
    if (attempt < TERM_READY_ATTEMPTS) {
      await new Promise((resolve) => setTimeout(resolve, TERM_READY_INTERVAL_MS));
    }
  }
  addEvent("email", "contrato-ainda-nao-gerado", {
    contrato: id,
    error: lastError
  });
  return false;
}

function isDuplicateCpfError(error) {
  const message = normalizedErrorSummary(error);
  return /ja\s*existe.*cpf|cpf.*ja\s*existe|cliente.*cpf informado/i.test(message);
}

function isDuplicatePreCadastroError(error) {
  const message = normalizedErrorSummary(error);
  return /ja\s*existe.*pre-?cadastro.*cpf|pre-?cadastro.*cpf informado/i.test(message);
}

function onlyDigits(value) {
  return String(value || "").replace(/\D+/g, "");
}

function formatCpfDisplay(value) {
  const cpf = onlyDigits(value).slice(0, 11);
  if (cpf.length !== 11) return cpf;
  return `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`;
}

function formatCepDisplay(value) {
  const cep = onlyDigits(value).slice(0, 8);
  if (cep.length <= 5) return cep;
  return `${cep.slice(0, 5)}-${cep.slice(5)}`;
}

function sgpFieldError(error) {
  const errors = error?.data?.errors;
  if (!errors || typeof errors !== "object") return "";
  const first = Object.entries(errors)[0];
  if (!first) return "";
  const [field, message] = first;
  const label = {
    celular: "Celular",
    email: "E-mail",
    cpfcnpj: "CPF",
    datanasc: "Data de nascimento",
    rg: "RG",
    endereco: "Endereco"
  }[field] || clean(field, 40);
  return `${label}: ${clean(Array.isArray(message) ? message.join(" ") : message, 180)}`;
}

function normalizePhone(value) {
  const digits = onlyDigits(value);
  if (digits.length === 11) return digits;
  if (digits.length === 10) return `${digits.slice(0, 2)}9${digits.slice(2)}`;
  return digits;
}

function formatPhoneBr(value) {
  const phone = normalizePhone(value);
  if (phone.length !== 11) return phone;
  return `(${phone.slice(0, 2)}) ${phone.slice(2, 7)}-${phone.slice(7)}`;
}

function validCpf(value) {
  const cpf = onlyDigits(value);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  for (let t = 9; t < 11; t += 1) {
    let sum = 0;
    for (let i = 0; i < t; i += 1) sum += Number(cpf[i]) * ((t + 1) - i);
    const digit = ((10 * sum) % 11) % 10;
    if (Number(cpf[t]) !== digit) return false;
  }
  return true;
}

function parseBirthDate(value) {
  const text = String(value || "").trim();
  let day;
  let month;
  let year;
  const br = text.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (br) {
    day = Number(br[1]);
    month = Number(br[2]);
    year = Number(br[3]);
  } else if (iso) {
    year = Number(iso[1]);
    month = Number(iso[2]);
    day = Number(iso[3]);
  } else {
    return null;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date;
}

function validBirthDate(value) {
  const date = parseBirthDate(value);
  if (!date) return false;
  const now = new Date();
  const age = now.getUTCFullYear() - date.getUTCFullYear();
  return age >= 16 && age <= 120;
}

function formatBirthDate(value) {
  const date = parseBirthDate(value);
  if (!date) return "";
  const day = String(date.getUTCDate()).padStart(2, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${day}/${month}/${date.getUTCFullYear()}`;
}

function formatDateTime(value) {
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo",
      dateStyle: "short",
      timeStyle: "medium"
    }).format(new Date(value));
  } catch {
    return String(value || "");
  }
}

function formatBirthDateIso(value) {
  const date = parseBirthDate(value);
  if (!date) return "";
  const day = String(date.getUTCDate()).padStart(2, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${date.getUTCFullYear()}-${month}-${day}`;
}

function parseCookies(header = "") {
  return Object.fromEntries(header.split(";").map((item) => {
    const [key, ...rest] = item.trim().split("=");
    return [key, decodeURIComponent(rest.join("=") || "")];
  }).filter(([key]) => key));
}

function sign(value) {
  return crypto.createHmac("sha256", SESSION_SECRET).update(value).digest("hex");
}

function signedCookieValue(value) {
  return `${value}.${sign(value)}`;
}

function readSignedCookie(req, name) {
  const cookie = parseCookies(req.headers.cookie || "")[name] || "";
  const [value, signature] = cookie.split(".");
  if (!value || !signature || signature !== sign(value)) return "";
  return value;
}

function cookieSecurity(req) {
  const host = String(req.headers.host || "");
  return !/^localhost(:|$)|^127\.0\.0\.1(:|$)/.test(host);
}

function setCookie(res, values) {
  const current = res.getHeader("Set-Cookie");
  const list = Array.isArray(current) ? current : current ? [current] : [];
  res.setHeader("Set-Cookie", [...list, ...values]);
}

function makeSession(req, res) {
  const sid = crypto.randomBytes(24).toString("hex");
  const csrf = crypto.randomBytes(24).toString("hex");
  const deviceId = readSignedCookie(req, "sg_device") || crypto.randomBytes(24).toString("hex");
  const secure = cookieSecurity(req);
  sessions.set(sid, { csrf, createdAt: Date.now() });
  setCookie(res, [
    `sg_cadastro=${signedCookieValue(sid)}; Path=/; HttpOnly; ${secure ? "Secure; " : ""}SameSite=Lax; Max-Age=7200`,
    `sg_device=${signedCookieValue(deviceId)}; Path=/; HttpOnly; ${secure ? "Secure; " : ""}SameSite=Lax; Max-Age=2592000`
  ]);
  return { sid, csrf };
}

function getSession(req) {
  const sid = readSignedCookie(req, "sg_cadastro");
  if (!sid) return null;
  const session = sessions.get(sid);
  if (!session || Date.now() - session.createdAt > 7200000) return null;
  return { sid, ...session };
}

function cadastroCsp(nonce = "") {
  const styleSrc = nonce ? `'self' 'nonce-${nonce}'` : "'self' 'unsafe-inline'";
  const scriptSrc = nonce ? `'self' 'nonce-${nonce}'` : "'self' 'unsafe-inline'";
  return [
    "default-src 'self'",
    "connect-src 'self' https://viacep.com.br",
    "img-src 'self' data: blob:",
    `style-src ${styleSrc}`,
    `script-src ${scriptSrc}`,
    "base-uri 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'"
  ].join("; ");
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    "Content-Security-Policy": cadastroCsp(),
    "Cache-Control": "no-store",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    "Referrer-Policy": "no-referrer",
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    "Cross-Origin-Opener-Policy": "same-origin",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "X-Permitted-Cross-Domain-Policies": "none",
    "X-Robots-Tag": "noindex, nofollow",
    ...headers
  });
  res.end(body);
}

function json(res, status, payload) {
  send(res, status, JSON.stringify(payload), { "Content-Type": "application/json; charset=utf-8" });
}

function maskCpf(value) {
  const cpf = onlyDigits(value);
  if (cpf.length !== 11) return "***";
  return `${cpf.slice(0, 3)}.***.***-${cpf.slice(9)}`;
}

function addEvent(type, status, details = {}) {
  const event = {
    id: crypto.randomBytes(6).toString("hex").toUpperCase(),
    at: new Date().toISOString(),
    type,
    status,
    details
  };
  adminEvents.unshift(event);
  adminEvents.splice(200);
  console.log(`[SG ${type} ${status}]`, JSON.stringify(details));
  return event;
}

function publicJob(job) {
  return {
    id: job.id,
    at: job.at,
    updatedAt: job.updatedAt,
    scheduledAt: job.scheduledAt,
    type: job.type,
    status: job.status,
    attempts: job.attempts,
    maxAttempts: job.maxAttempts,
    summary: job.summary,
    error: job.error
  };
}

function enqueueJob(type, summary, run, maxAttempts = 3, delayMs = 0) {
  const now = Date.now();
  const job = {
    id: crypto.randomBytes(6).toString("hex").toUpperCase(),
    at: new Date(now).toISOString(),
    updatedAt: new Date(now).toISOString(),
    scheduledAt: new Date(now + Math.max(0, delayMs)).toISOString(),
    type,
    status: "pendente",
    attempts: 0,
    maxAttempts,
    summary,
    error: "",
    run
  };
  queueJobs.unshift(job);
  queueJobs.splice(100);
  addEvent("fila", "pendente", { job: job.id, type, summary, scheduledAt: job.scheduledAt });
  scheduleQueue();
  return job;
}

function scheduleQueue() {
  if (queueTimer) clearTimeout(queueTimer);
  const now = Date.now();
  const pending = queueJobs
    .filter((item) => item.status === "pendente")
    .map((item) => Date.parse(item.scheduledAt || item.at || new Date().toISOString()))
    .filter((time) => Number.isFinite(time));
  if (!pending.length) return;
  const wait = Math.max(0, Math.min(...pending) - now);
  queueTimer = setTimeout(() => {
    queueTimer = null;
    processQueue();
  }, wait);
}

async function processQueue() {
  if (queueRunning) return;
  queueRunning = true;
  try {
    while (true) {
      const now = Date.now();
      const job = [...queueJobs].reverse().find((item) => (
        item.status === "pendente" && Date.parse(item.scheduledAt || item.at) <= now
      ));
      if (!job) break;
      job.status = "processando";
      job.attempts += 1;
      job.updatedAt = new Date().toISOString();
      job.error = "";
      addEvent("fila", "processando", { job: job.id, type: job.type, attempt: job.attempts });
      try {
        await job.run();
        job.status = "concluido";
        job.updatedAt = new Date().toISOString();
        addEvent("fila", "concluido", { job: job.id, type: job.type });
      } catch (error) {
        job.error = errorSummary(error);
        job.updatedAt = new Date().toISOString();
        job.status = job.attempts < job.maxAttempts ? "pendente" : "falhou";
        if (job.status === "pendente") {
          job.scheduledAt = new Date(Date.now() + EMAIL_RETRY_DELAY_MS).toISOString();
        }
        addEvent("fila", job.status, { job: job.id, type: job.type, error: job.error });
      }
    }
  } finally {
    queueRunning = false;
    scheduleQueue();
  }
}

function adminCredentialsValid(user, pass) {
  if (!ADMIN_PASSWORD) return false;
  const passBuffer = Buffer.from(pass);
  const expectedBuffer = Buffer.from(ADMIN_PASSWORD);
  return user === ADMIN_USER && passBuffer.length === expectedBuffer.length && crypto.timingSafeEqual(passBuffer, expectedBuffer);
}

function adminAuthorized(req) {
  const sid = readSignedCookie(req, "sg_admin");
  if (!sid) return false;
  const session = sessions.get(`admin:${sid}`);
  return Boolean(session && Date.now() - session.createdAt <= 21600000);
}

function requireAdmin(req, res) {
  if (adminAuthorized(req)) return true;
  send(res, 200, adminLoginPage(), { "Content-Type": "text/html; charset=utf-8" });
  return false;
}

function makeAdminSession(req, res) {
  const sid = crypto.randomBytes(24).toString("hex");
  sessions.set(`admin:${sid}`, { createdAt: Date.now() });
  setCookie(res, [
    `sg_admin=${signedCookieValue(sid)}; Path=/admin; HttpOnly; ${cookieSecurity(req) ? "Secure; " : ""}SameSite=Lax; Max-Age=21600`
  ]);
}

function clearAdminSession(req, res) {
  const sid = readSignedCookie(req, "sg_admin");
  if (sid) sessions.delete(`admin:${sid}`);
  setCookie(res, [
    `sg_admin=; Path=/admin; HttpOnly; ${cookieSecurity(req) ? "Secure; " : ""}SameSite=Lax; Max-Age=0`
  ]);
}

function adminLoginPage(error = "") {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Login - Painel SG Fibra</title><style>body{font-family:Arial,sans-serif;background:linear-gradient(135deg,#06172f,#0b3b78);display:grid;min-height:100vh;margin:0;place-items:center;color:#102033}.card{background:#fff;border-radius:10px;box-shadow:0 24px 70px rgba(0,0,0,.3);display:grid;gap:16px;max-width:390px;padding:28px;width:calc(100% - 28px)}img{height:auto;margin:auto;max-width:160px}h1{font-size:24px;margin:0;text-align:center}label{display:grid;gap:7px;font-weight:800}input{border:1px solid #d9e4f2;border-radius:8px;font:inherit;font-size:16px;min-height:48px;padding:12px}button{background:#006cff;border:0;border-radius:8px;color:#fff;cursor:pointer;font:inherit;font-weight:900;min-height:50px}.error{background:#fee2e2;border-radius:8px;color:#991b1b;font-weight:800;padding:12px;text-align:center}.muted{color:#607086;font-size:13px;text-align:center}</style></head><body><form class="card" method="post" action="/admin/login"><img src="/logo.png" alt="SG Fibra"><h1>Painel operacional</h1>${error ? `<div class="error">${escapeHtml(error)}</div>` : ""}<label>Login<input name="user" autocomplete="username" required autofocus></label><label>Senha<input name="password" type="password" autocomplete="current-password" required></label><button type="submit">Entrar</button><div class="muted">Acesso restrito SG Fibra</div></form></body></html>`;
}

function adminPage() {
  const rows = queueJobs.map((job) => {
    const retry = job.status === "falhou" ? `<form method="post" action="/admin/retry?id=${escapeHtml(job.id)}"><button>Tentar de novo</button></form>` : "";
    return `<tr><td>${escapeHtml(job.status)}</td><td>${escapeHtml(job.type)}</td><td>${escapeHtml(job.summary)}</td><td>${escapeHtml(formatDateTime(job.scheduledAt || job.at))}</td><td>${job.attempts}/${job.maxAttempts}</td><td>${escapeHtml(job.error || "-")}</td><td>${retry}</td></tr>`;
  }).join("") || `<tr><td colspan="7">Nenhuma tarefa registrada.</td></tr>`;
  const logs = adminEvents.map((event) => (
    `<tr><td>${escapeHtml(formatDateTime(event.at))}</td><td>${escapeHtml(event.type)}</td><td>${escapeHtml(event.status)}</td><td><pre>${escapeHtml(JSON.stringify(event.details, null, 2))}</pre></td></tr>`
  )).join("") || `<tr><td colspan="4">Nenhum log registrado desde o ultimo reinicio.</td></tr>`;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Painel SG Fibra</title><style>body{font-family:Arial,sans-serif;background:#f4f8fc;color:#102033;margin:0;padding:24px}main{max-width:1180px;margin:auto}h1,h2{margin:0 0 14px}.top{display:flex;gap:12px;justify-content:space-between;align-items:center;margin-bottom:20px}.card{background:#fff;border:1px solid #d9e4f2;border-radius:8px;margin:0 0 18px;padding:18px;box-shadow:0 10px 28px rgba(7,27,54,.08)}table{width:100%;border-collapse:collapse;font-size:14px}th,td{border-bottom:1px solid #d9e4f2;padding:10px;text-align:left;vertical-align:top}th{background:#f8fbff}pre{white-space:pre-wrap;margin:0;max-width:520px}button,a.btn{background:#006cff;border:0;border-radius:6px;color:#fff;display:inline-block;font-weight:700;padding:9px 12px;text-decoration:none}form{margin:0}.muted{color:#607086;font-size:13px}@media(max-width:760px){body{padding:12px}table{display:block;overflow:auto;white-space:nowrap}}</style></head><body><main><div class="top"><div><h1>Painel operacional</h1><div class="muted">Dados em memoria. Reinicio do Render limpa fila e logs.</div></div><a class="btn" href="/admin">Atualizar</a></div><section class="card"><h2>Fila de processamento</h2><table><thead><tr><th>Status</th><th>Tipo</th><th>Resumo</th><th>Tentativas</th><th>Erro</th><th>Ação</th></tr></thead><tbody>${rows}</tbody></table></section><section class="card"><h2>Logs recentes</h2><table><thead><tr><th>Data</th><th>Tipo</th><th>Status</th><th>Detalhes</th></tr></thead><tbody>${logs}</tbody></table></section></main></body></html>`;
}

function retryJob(id) {
  const job = queueJobs.find((item) => item.id === id && item.status === "falhou");
  if (!job) return false;
  job.status = "pendente";
  job.error = "";
  job.updatedAt = new Date().toISOString();
  addEvent("fila", "reprocessar", { job: job.id, type: job.type });
  processQueue();
  return true;
}

function htmlPage(csrf, nonce = "") {
  const now = Date.now();
  const christmas = now >= Date.parse("2026-12-01T00:00:00-03:00") &&
    now < Date.parse("2027-01-01T00:00:00-03:00");
  const suggestions = {
    "300": "Para navegar, estudar e usar redes sociais.",
    "500": "Para assistir a filmes e fazer videochamadas.",
    "700": "Para vários aparelhos conectados ao mesmo tempo."
  };
  const planOptions = publicPlanEntries().map(([key, plan]) => {
    const name = plan.name || key;
    const tip = internetOnlyPlans[key]?.name === name ? suggestions[key] : "";
    return `<label class="plan-option">
      <input type="radio" name="plan" value="${escapeHtml(key)}" required>
      <span class="technology">Fibra óptica</span>
      <strong>${escapeHtml(name)}</strong>
      ${tip ? `<span>${tip}</span>` : ""}
      <span class="choice">Selecionar plano</span>
    </label>`;
  }).join("");

  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>&Aacute;rea de cadastro</title>
  <link rel="icon" href="/logo.png" type="image/png">
  <link rel="shortcut icon" href="/favicon.ico">
  <style nonce="${escapeHtml(nonce)}">
    :root{--navy:#06172f;--blue:#006cff;--gold:#ffb31a;--soft:#f4f8fc;--line:#d9e4f2;--muted:#607086}
    *{box-sizing:border-box}body{margin:0;background:linear-gradient(140deg,#06172f,#0b2447 48%,#f4f8fc 48%);color:#102033;font-family:Arial,Helvetica,sans-serif;line-height:1.45}
    main{min-height:100vh;padding:30px 5%;display:grid;place-items:center}.wrap{width:min(100%,980px);background:#fff;border:1px solid var(--line);border-radius:10px;box-shadow:0 24px 60px rgba(7,27,54,.22);overflow:hidden}
    header{background:linear-gradient(120deg,var(--navy),#0b3b78);color:#fff;padding:34px}.header-brand{align-items:center;display:flex;gap:14px;margin-bottom:18px}.header-brand img{background:#fff;border-radius:8px;box-shadow:0 12px 28px rgba(0,0,0,.18);height:72px;object-fit:contain;padding:6px;width:112px}.header-brand span{color:var(--gold);font-weight:900;text-transform:uppercase;font-size:12px;letter-spacing:1.4px}.header-brand strong{display:block;color:#fff;font-size:22px;letter-spacing:0;text-transform:none}h1{font-size:clamp(30px,5vw,52px);line-height:1.05;margin:10px 0}header p{color:#d7e6f8;max-width:720px;margin:0}
    form{display:grid;gap:18px;padding:28px}.grid{display:grid;gap:14px;grid-template-columns:repeat(2,minmax(0,1fr))}label{display:grid;gap:7px;color:#263f5c;font-weight:800;font-size:14px}input,select,textarea{border:1px solid var(--line);border-radius:8px;font:inherit;font-size:16px;min-height:46px;padding:12px;background:#f8fbff;color:#102033}textarea{min-height:86px;resize:vertical}.full{grid-column:1/-1}.uppercase-input{text-transform:uppercase}
    .wrap,form,.grid,label,input,select,textarea,.documents,.plans{min-width:0}
    form,.grid,.documents,label{grid-template-columns:minmax(0,1fr)}
    @media(min-width:721px){.grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
    header.christmas{background:url("/natal.svg") repeat-x center top,linear-gradient(120deg,var(--navy),#0b3b78);padding-top:84px}
    h2,legend{font-size:20px;color:var(--navy);margin:8px 0 0;font-weight:800;padding:0}
    h2{border-left:4px solid var(--gold);padding-left:10px}
    .plans{margin:10px 0;border:0;padding:0}
    .plan-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr));gap:14px}
    .plans p,#cep-status{color:#475f7a;font-size:15px;margin:6px 0 14px}
    .plan-option{position:relative;display:flex;flex-direction:column;gap:8px;padding:18px;cursor:pointer;
      background:linear-gradient(145deg,#fff,#f1f7ff);border:2px solid var(--line);border-radius:14px;
      box-shadow:0 6px 16px #06172f0a;color:#415875;font-weight:400;overflow-wrap:anywhere}
    .technology{font-size:12px;font-weight:800;letter-spacing:1px;text-transform:uppercase;color:#075abd}
    .plan-option strong{color:var(--navy);font-size:27px;line-height:1.1}
    .plan-option input{position:absolute;right:14px;top:14px;margin:0;width:21px;height:21px;min-height:0;accent-color:#075abd}
    .choice{margin-top:auto;padding-top:10px;color:#075abd;font-weight:bold}
    .plan-option:has(:checked){border-color:var(--blue);background:#eaf4ff;box-shadow:0 6px 18px #006cff1c}
    .plan-option:focus-within{outline:3px solid var(--gold);outline-offset:2px}
    .plan-option input:checked ~ .choice{font-size:0}
    .plan-option input:checked ~ .choice::after{content:"Plano selecionado";font-size:14px}
    input:focus,select:focus,textarea:focus{outline:2px solid var(--blue);outline-offset:1px}
    .documents input{width:100%}
    .documents{background:#fff8e8;border:1px solid #ffd98a;border-radius:8px;display:grid;gap:12px;padding:16px}.documents p{color:#5f3a00;margin:0}.documents input[type=file]{background:#fff;border-style:dashed;padding:10px}
    .success-modal{position:fixed;inset:0;background:rgba(3,12,26,.94);display:none;z-index:20;align-items:center;justify-content:center;padding:18px;overflow:auto}.success-modal.is-open{display:flex}
    .consent{display:flex;align-items:flex-start;gap:10px;font-weight:700;color:#39536f}.consent input{min-height:auto;margin-top:4px}.hidden{display:none}
    button{background:var(--blue);border:0;border-radius:8px;color:#fff;cursor:pointer;font-size:16px;font-weight:900;min-height:52px;padding:14px 18px}button:disabled{opacity:.65;cursor:wait}.result{border-radius:8px;display:none;font-weight:800;padding:14px}.result.error{background:#fee2e2;color:#991b1b;display:block}.success-card{background:#fff;border:1px solid rgba(255,255,255,.2);border-radius:12px;box-shadow:0 24px 70px rgba(0,0,0,.35);color:#102033;display:grid;gap:14px;justify-items:center;max-width:440px;padding:26px;text-align:center;width:min(100%,440px)}.success-card img{height:auto;max-width:190px;width:58%}.success-card strong{font-size:24px;line-height:1.15}.success-card p{color:#39536f;margin:0}.protocol{display:inline-block;background:#fff8e8;border:1px solid #ffd98a;border-radius:8px;color:#5f3a00;font-size:20px;font-weight:900;margin-top:2px;padding:10px 12px}.success-close{width:100%}
    @media(max-width:720px){body{background:#f4f8fc}.grid{grid-template-columns:1fr}main{display:block;padding:0}.wrap{border:0;border-radius:0;min-height:100vh;width:100%;box-shadow:none}header{padding:22px}.header-brand img{height:60px;width:96px}.header-brand strong{font-size:19px}form{gap:14px;padding:18px}.success-modal{align-items:flex-start;padding:12px}.success-card{margin-top:26px;padding:22px 16px}}
  </style>
</head>
<body>
<main>
  <section class="wrap">
    <header class="${christmas ? "christmas" : ""}">
      <div class="header-brand">
        <img src="/logo.png" alt="SG Fibra">
        <div>
          <span>SG Fibra</span>
          <strong>Cadastro oficial</strong>
        </div>
      </div>
      <h1>Cadastro para instalação</h1>
      <p>Preencha seus dados para a equipe consultar a disponibilidade, criar seu cadastro e continuar o atendimento.</p>
    </header>
    <form id="cadastro-form" enctype="multipart/form-data">
      <input type="hidden" name="csrf" value="${escapeHtml(csrf)}">
      <input class="hidden" name="website" tabindex="-1" autocomplete="off">
      <div class="grid">
        <h2 class="full">Dados pessoais</h2>
        <label>Nome completo<input name="nome" autocomplete="name" autocapitalize="characters" class="uppercase-input" required></label>
        <label>CPF<input name="cpfcnpj" placeholder="000.000.000-00" minlength="14" inputmode="numeric" autocomplete="off" required></label>
        <label>RG<input name="rg" autocomplete="off" required></label>
        <label>Data de nascimento<input name="datanasc" inputmode="numeric" autocomplete="bday" placeholder="DD/MM/AAAA" maxlength="10" required></label>
        <label>Sexo<select name="sexo" required><option value="">Selecione</option><option value="F">Feminino</option><option value="M">Masculino</option></select></label>
        <label>Estado civil<select name="estadocivil" required><option value="">Selecione</option><option value="S">Solteiro(a)</option><option value="C">Casado(a)</option><option value="D">Divorciado(a)</option><option value="V">Viúvo(a)</option></select></label>
        <label>Celular/WhatsApp<input name="celular" type="tel" placeholder="(11) 90000-0000" minlength="15" autocomplete="tel" required></label>
        <label class="full">E-mail<input name="email" type="email" autocomplete="email" required></label>
        <h2 class="full">Pagamento e instalação</h2>
        <label>Dia de vencimento da fatura<select name="vencimento" required><option value="">Selecione</option><option value="5">Dia 5</option><option value="10">Dia 10</option><option value="20">Dia 20</option><option value="30">Dia 30</option></select></label>
        <label>Disponibilidade para instalação<select name="disponibilidade" required><option value="">Selecione</option><option value="manha">Manhã, das 9h às 12h</option><option value="tarde">Tarde, das 12h às 17h</option><option value="total">Manhã ou tarde</option></select></label>
        <h2 class="full">Endereço de instalação</h2>
        <label>CEP<input aria-describedby="cep-status" minlength="9" placeholder="00000-000" name="cep" inputmode="numeric" autocomplete="postal-code" required></label>
        <label>Número<input name="numero" required></label>
        <div class="full" id="cep-status" role="status">Digite o CEP para buscar o endereço automaticamente.</div>
        <label class="full">Rua ou avenida<input name="logradouro" autocomplete="address-line1" required></label>
        <label>Bairro<input name="bairro" required></label>
        <label>Cidade<input name="cidade" required></label>
        <label>UF<input name="uf" maxlength="2" required></label>
        <label>Complemento (opcional)<input name="complemento"></label>
        <label class="full">Ponto de referência (opcional)<textarea name="pontoreferencia"></textarea></label>
      </div>
      ${planOptions ? `<fieldset class="plans">
        <legend>Escolha seu plano de internet</legend>
        <p>Toque ou clique no plano que deseja contratar.</p>
        <div class="plan-list">${planOptions}</div>
      </fieldset>` : ""}
      <div class="documents">
        <strong>Documento com foto</strong>
        <p>Para confirmar o cadastro, envie duas fotos legíveis, uma da frente e outra do verso. Mostre o documento inteiro, sem reflexos. Use JPG, PNG ou WebP de até ${MAX_UPLOAD_BYTES / 1048576} MB por foto.</p>
        <label>Frente do documento<input name="documento_frente" type="file" accept="image/jpeg,image/png,image/webp" required></label>
        <label>Verso do documento<input name="documento_verso" type="file" accept="image/jpeg,image/png,image/webp" required></label>
      </div>
      <label class="consent"><input type="checkbox" name="consent" value="1" required> Autorizo a SG Fibra a usar estes dados para cadastro, atendimento e consulta de disponibilidade.</label>
      <button type="submit">Enviar cadastro</button>
      <div id="result" role="alert" class="result"></div>
    </form>
  </section>
</main>
<div class="success-modal" id="success-modal" aria-hidden="true">
  <div class="success-card">
    <img src="/logo.png" alt="SG Fibra">
    <strong id="success-title">Dados enviados com sucesso</strong>
    <span class="protocol" id="success-protocol">ID do contrato: -</span>
    <p id="success-help">Guarde o número acima para acompanhar seu atendimento.</p>
    <button class="success-close" type="button" id="success-close">Fechar</button>
  </div>
</div>
<script nonce="${escapeHtml(nonce)}">
  const form = document.querySelector("#cadastro-form");
  const result = document.querySelector("#result");
  const successModal = document.querySelector("#success-modal");
  const successTitle = document.querySelector("#success-title");
  const successProtocol = document.querySelector("#success-protocol");
  const successHelp = document.querySelector("#success-help");
  const successClose = document.querySelector("#success-close");
  const digits = (value) => value.replace(/\\D+/g, "");
  const formatCpf = (value) => {
    const cleanValue = digits(value).slice(0, 11);
    return cleanValue
      .replace(/(\\d{3})(\\d)/, "$1.$2")
      .replace(/(\\d{3})(\\d)/, "$1.$2")
      .replace(/(\\d{3})(\\d{1,2})$/, "$1-$2");
  };
  const formatRg = (value) => {
    const cleanValue = String(value).replace(/[^0-9xX]/g, "").toUpperCase().slice(0, 9);
    return cleanValue
      .replace(/(\\d{2})(\\d)/, "$1.$2")
      .replace(/(\\d{3})(\\d)/, "$1.$2")
      .replace(/(\\d{3})([0-9X])$/, "$1-$2");
  };
  const formatPhone = (value) => {
    const cleanValue = digits(value).slice(0, 11);
    if (cleanValue.length <= 2) return cleanValue ? "(" + cleanValue : "";
    if (cleanValue.length <= 7) return "(" + cleanValue.slice(0, 2) + ") " + cleanValue.slice(2);
    return "(" + cleanValue.slice(0, 2) + ") " + cleanValue.slice(2, 7) + "-" + cleanValue.slice(7);
  };
  const formatCep = (value) => {
    const cleanValue = digits(value).slice(0, 8);
    if (cleanValue.length <= 5) return cleanValue;
    return cleanValue.slice(0, 5) + "-" + cleanValue.slice(5);
  };
  form.nome.addEventListener("input", () => {
    form.nome.value = form.nome.value.toLocaleUpperCase("pt-BR");
  });
  form.cpfcnpj.addEventListener("input", () => {
    form.cpfcnpj.value = formatCpf(form.cpfcnpj.value);
  });
  form.rg.addEventListener("input", () => {
    form.rg.value = formatRg(form.rg.value);
  });
  form.celular.addEventListener("input", () => {
    form.celular.value = formatPhone(form.celular.value);
  });
  form.cep.addEventListener("input", () => {
    form.cep.value = formatCep(form.cep.value);
  });
  form.datanasc.addEventListener("input", () => {
    const value = digits(form.datanasc.value).slice(0, 8);
    const parts = [value.slice(0, 2), value.slice(2, 4), value.slice(4, 8)].filter(Boolean);
    form.datanasc.value = parts.join("/");
  });
  successClose.addEventListener("click", () => {
    successModal.classList.remove("is-open");
    successModal.setAttribute("aria-hidden", "true");
  });
  const cepStatus = document.querySelector("#cep-status");
  const addressFields = { logradouro: "logradouro", bairro: "bairro", cidade: "localidade", uf: "uf" };
  const filled = new Map();
  let lookup = 0;
  form.cep.addEventListener("input", () => {
    lookup++;
    cepStatus.textContent = "Digite o CEP para buscar o endereço automaticamente.";
    for (const [field, value] of filled) {
      if (field.value === value) field.value = "";
    }
    filled.clear();
  });
  form.cep.addEventListener("blur", async () => {
    const cep = digits(form.cep.value);
    if (cep.length !== 8) return;
    const request = ++lookup;
    cepStatus.textContent = "Buscando endereço…";
    try {
      const response = await fetch("https://viacep.com.br/ws/" + cep + "/json/");
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (request !== lookup) return;
      if (data.erro) {
        cepStatus.textContent = "CEP não encontrado. Confira o número ou preencha o endereço manualmente.";
        return;
      }
      for (const [name, key] of Object.entries(addressFields)) {
        const field = form.elements[name];
        if (!field.value && data[key]) {
          field.value = data[key];
          filled.set(field, field.value);
        }
      }
      cepStatus.textContent = "Confira o endereço e complete os campos que faltam.";
    } catch {
      if (request === lookup) cepStatus.textContent = "Não foi possível consultar o CEP. Preencha o endereço manualmente.";
    }
  });
  form.querySelectorAll('input[type="file"]').forEach((field) => {
    field.addEventListener("change", () => {
      const file = field.files[0];
      field.setCustomValidity(file && file.size > ${MAX_UPLOAD_BYTES} ? "Escolha uma foto de até ${MAX_UPLOAD_BYTES / 1048576} MB." : "");
      field.reportValidity();
    });
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    result.className = "result";
    const button = form.querySelector("button");
    button.disabled = true;
    button.textContent = "Enviando...";
    try {
      const payload = new FormData(form);
      const response = await fetch("/api/cadastro", {
        method: "POST",
        body: payload
      });
      const data = await response.json();
      if (!response.ok) {
        const suffix = data.support ? " Código: " + data.support : "";
        throw new Error((data.error || "Não foi possível enviar.") + suffix);
      }
      result.className = "result";
      result.innerHTML = "";
      successTitle.textContent = data.message || "Cadastro concluído";
      successProtocol.textContent = data.protocol ? (data.protocolLabel || "ID do contrato") + ": " + data.protocol : "Cadastro recebido pela SG Fibra";
      successHelp.textContent = data.documentMessage || "Tire um print desta tela e envie para um atendente no WhatsApp para continuar o atendimento.";
      successModal.classList.add("is-open");
      successModal.setAttribute("aria-hidden", "false");
      form.reset();
      form.cep.dispatchEvent(new Event("input"));
      successClose.focus();
    } catch (error) {
      result.className = "result error";
      result.textContent = error.message;
    } finally {
      button.disabled = false;
      button.textContent = "Enviar cadastro";
    }
  });
</script>
</body>
</html>`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  }[char]));
}

async function readRawBody(req, maxBytes) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) {
      const error = new Error("Cadastro muito grande.");
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function parseMultipart(buffer, contentType) {
  const boundary = contentType.match(/boundary=([^;]+)/i)?.[1]?.replace(/^"|"$/g, "");
  if (!boundary) {
    const error = new Error("Envio de arquivos inválido.");
    error.status = 400;
    throw error;
  }
  const data = {};
  const files = {};
  const raw = buffer.toString("latin1");
  raw.split(`--${boundary}`).forEach((part) => {
    let item = part;
    if (!item || item === "--" || item === "--\r\n") return;
    if (item.startsWith("\r\n")) item = item.slice(2);
    if (item.endsWith("--")) item = item.slice(0, -2);
    if (item.endsWith("\r\n")) item = item.slice(0, -2);
    const headerEnd = item.indexOf("\r\n\r\n");
    if (headerEnd < 0) return;
    const headerText = item.slice(0, headerEnd);
    const body = Buffer.from(item.slice(headerEnd + 4), "latin1");
    const name = headerText.match(/name="([^"]+)"/i)?.[1];
    if (!name) return;
    const filename = headerText.match(/filename="([^"]*)"/i)?.[1] || "";
    const type = headerText.match(/content-type:\s*([^\r\n]+)/i)?.[1]?.trim().toLowerCase() || "application/octet-stream";
    if (filename) {
      files[name] = {
        field: name,
        filename: clean(filename.replace(/[\\/]/g, "-"), 120) || `${name}.jpg`,
        type,
        buffer: body
      };
      return;
    }
    data[name] = body.toString("utf8").trim();
  });
  return { data, files };
}

async function readRequestData(req) {
  const contentType = String(req.headers["content-type"] || "");
  if (contentType.toLowerCase().includes("multipart/form-data")) {
    return parseMultipart(await readRawBody(req, MAX_REQUEST_BYTES), contentType);
  }
  const raw = await readRawBody(req, 128 * 1024);
  return { data: raw.length ? JSON.parse(raw.toString("utf8")) : {}, files: {} };
}

async function readUrlEncoded(req) {
  const raw = await readRawBody(req, 32 * 1024);
  return Object.fromEntries(new URLSearchParams(raw.toString("utf8")));
}

function clientIp(req) {
  const forwarded = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  return forwarded || req.socket.remoteAddress || "unknown";
}

function rateKey(scope, value) {
  return crypto.createHash("sha256").update(`${new Date().toISOString().slice(0, 10)}|${scope}|${value}`).digest("hex");
}

function overLimit(key) {
  const today = new Date().toISOString().slice(0, 10);
  const item = rates.get(key) || { date: today, count: 0 };
  if (item.date !== today) item.count = 0;
  return item.count >= DAILY_LIMIT;
}

function incrementLimit(key) {
  const today = new Date().toISOString().slice(0, 10);
  const item = rates.get(key) || { date: today, count: 0 };
  if (item.date !== today) item.count = 0;
  item.count += 1;
  rates.set(key, item);
}

function rateLimitKeys(req, data) {
  const deviceId = readSignedCookie(req, "sg_device") || "sem-device";
  const userAgent = clean(req.headers["user-agent"] || "sem-navegador", 220);
  const phone = normalizePhone(data.celular);
  const identifiers = [
    ["ip", clientIp(req)],
    ["dispositivo", deviceId],
    ["navegador", `${clientIp(req)}|${userAgent}`],
    ["cpf", onlyDigits(data.cpfcnpj)],
    ["telefone", phone]
  ].filter(([, value]) => value);
  return identifiers.map(([scope, value]) => rateKey(scope, value));
}

function submissionLockKey(scope, value) {
  return crypto.createHash("sha256").update(`cadastro-em-andamento|${scope}|${value}`).digest("hex");
}

function cadastroSubmissionLockKeys(cpf, phone) {
  return [
    ["cpf", onlyDigits(cpf)],
    ["telefone", normalizePhone(phone)]
  ].filter(([, value]) => value).map(([scope, value]) => submissionLockKey(scope, value));
}

function cleanupSubmissionLocks(now = Date.now()) {
  for (const [key, expiresAt] of inFlightCadastros.entries()) {
    if (expiresAt <= now) inFlightCadastros.delete(key);
  }
}

function acquireCadastroSubmissionLock(cpf, phone) {
  const now = Date.now();
  cleanupSubmissionLocks(now);
  const keys = cadastroSubmissionLockKeys(cpf, phone);
  const activeUntil = keys
    .map((key) => inFlightCadastros.get(key) || 0)
    .filter((expiresAt) => expiresAt > now)
    .sort((a, b) => b - a)[0];
  if (activeUntil) {
    return {
      ok: false,
      waitSeconds: Math.max(20, Math.ceil((activeUntil - now) / 1000))
    };
  }
  const expiresAt = now + SUBMISSION_LOCK_MS;
  keys.forEach((key) => inFlightCadastros.set(key, expiresAt));
  return { ok: true, keys };
}

function releaseCadastroSubmissionLock(lock) {
  if (!lock?.keys) return;
  lock.keys.forEach((key) => inFlightCadastros.delete(key));
}

function shouldKeepSubmissionLockAfterError(error) {
  const status = Number(error?.status || 0);
  return !status || status >= 500;
}

function rateAllowed(keys) {
  if (keys.some(overLimit)) return false;
  return true;
}

function registerSuccessfulCadastro(keys) {
  keys.forEach(incrementLimit);
}

async function sgpPost(path, payload) {
  const response = await fetch(`${SGP_URL.replace(/\/$/, "")}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Accept": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(25000)
  });
  const text = await response.text();
  const data = parseJsonSafe(text);
  if (!response.ok) {
    const detail = clean(text || JSON.stringify(data), 500);
    const error = new Error(`SGP recusou o cadastro (${response.status}). ${detail}`);
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

async function sgpMultipart(path, fields, files, method = "PUT", actionLabel = "requisicao") {
  const form = new FormData();
  Object.entries(fields).forEach(([key, value]) => {
    form.append(key, String(value ?? ""));
  });
  files.forEach((file) => {
    form.append(file.field || "file", new Blob([file.buffer], { type: file.type }), file.filename);
  });
  const response = await fetch(`${SGP_URL.replace(/\/$/, "")}${path}`, {
    method,
    headers: { "Accept": "application/json" },
    body: form,
    signal: AbortSignal.timeout(30000)
  });
  const text = await response.text();
  const data = parseJsonSafe(text);
  if (!response.ok) {
    const detail = clean(text || JSON.stringify(data), 500);
    const error = new Error(`SGP recusou ${actionLabel} (${response.status}). ${detail}`);
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

async function sgpForm(path, fields, method = "POST") {
  return sgpMultipart(path, fields, [], method, "a consulta");
}

async function sgpGetJson(path, params = {}, actionLabel = "a consulta") {
  const url = new URL(`${SGP_URL.replace(/\/$/, "")}${path}`);
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
  });
  const response = await fetch(url, {
    method: "GET",
    headers: { "Accept": "application/json" },
    signal: AbortSignal.timeout(20000)
  });
  const text = await response.text();
  const data = parseJsonSafe(text);
  if (!response.ok) {
    const detail = clean(text || JSON.stringify(data), 500);
    const error = new Error(`SGP recusou ${actionLabel} (${response.status}). ${detail}`);
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

async function sgpWebRequest(path, options = {}, jar = { value: "" }) {
  const headers = { ...(options.headers || {}) };
  if (jar.value) headers.cookie = jar.value;
  const response = await fetch(`${SGP_URL.replace(/\/$/, "")}${path}`, {
    ...options,
    headers,
    redirect: "manual",
    signal: AbortSignal.timeout(options.timeout || 25000)
  });
  const setCookie = response.headers.get("set-cookie");
  if (setCookie) {
    const cookies = setCookie
      .split(/,(?=\s*[^;=]+=[^;]+)/)
      .map((cookie) => cookie.split(";")[0].trim())
      .filter(Boolean)
      .join("; ");
    jar.value = jar.value ? `${jar.value}; ${cookies}` : cookies;
  }
  return response;
}

async function sgpWebLogin() {
  if (!SGP_WEB_USER || !SGP_WEB_PASSWORD) throw new Error("Login web do SGP nao configurado.");
  const jar = { value: "" };
  const loginPage = await sgpWebRequest("/accounts/login?next=/admin/", {}, jar);
  const loginHtml = await loginPage.text();
  const csrf = firstMatch(loginHtml, /name=['"]csrfmiddlewaretoken['"] value=['"]([^'"]+)/);
  if (!csrf) throw new Error("Nao foi possivel abrir o login web do SGP.");
  const body = new URLSearchParams({
    csrfmiddlewaretoken: csrf,
    username: SGP_WEB_USER,
    password: SGP_WEB_PASSWORD,
    next: "/admin/"
  });
  const response = await sgpWebRequest("/accounts/login/", {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      referer: `${SGP_URL.replace(/\/$/, "")}/accounts/login?next=/admin/`
    },
    body
  }, jar);
  const location = response.headers.get("location") || "";
  if (response.status < 300 || response.status >= 400 || !location.includes("/admin/")) {
    throw new Error("Login web do SGP recusado.");
  }
  return jar;
}

function signaturePublicLinkFromHtml(html) {
  return firstMatch(html, /href=["'](https?:\/\/[^"']+\/public\/assinatura_eletronica\/[^"']+)["']/i).replace(/&amp;/g, "&");
}

async function sgpGenerateSignatureContractUrl(contractId) {
  const id = clean(contractId, 40);
  if (!id || id === "em analise") return "";
  const jar = await sgpWebLogin();
  const detailPath = `/admin/contrato/${encodeURIComponent(id)}/gateway/detail/contrato?gateway_html_id=gateway_${encodeURIComponent(id)}_contrato`;
  const detailResponse = await sgpWebRequest(detailPath, {}, jar);
  let detailHtml = await detailResponse.text();
  let publicLink = signaturePublicLinkFromHtml(detailHtml);
  if (publicLink) return publicLink;

  const addPath = `/admin/contrato/${encodeURIComponent(id)}/gateway/add/contrato/noauth`;
  const addResponse = await sgpWebRequest(addPath, {}, jar);
  const addHtml = await addResponse.text();
  const csrf = firstMatch(addHtml, /name=['"]csrfmiddlewaretoken['"] value=['"]([^'"]+)/);
  const dpbToken = firstMatch(addHtml, /name=['"]dpb_token['"] value=['"]([^'"]+)/);
  if (!csrf || !dpbToken) throw new Error("Formulario de assinatura eletronica nao encontrado.");
  const body = new URLSearchParams({
    csrfmiddlewaretoken: csrf,
    dpb_token: dpbToken,
    solicitar_geolocalizacao: "on",
    data_expiracao: ""
  });
  await sgpWebRequest(addPath, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      referer: `${SGP_URL.replace(/\/$/, "")}${detailPath}`
    },
    body,
    timeout: 30000
  }, jar);
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, attempt === 1 ? 3000 : 6000));
    const refreshed = await sgpWebRequest(detailPath, {}, jar);
    detailHtml = await refreshed.text();
    publicLink = signaturePublicLinkFromHtml(detailHtml);
    if (publicLink) return publicLink;
  }
  throw new Error("Assinatura eletronica gerada, mas o link ainda nao apareceu no SGP.");
}

async function resolveSignatureContractUrl(contractId) {
  const templateUrl = contractSignatureUrl(contractId);
  if (templateUrl) return templateUrl;
  if (!SGP_WEB_USER || !SGP_WEB_PASSWORD) return "";
  try {
    const url = await sgpGenerateSignatureContractUrl(contractId);
    addEvent("contrato", "assinatura-gerada", { contrato: clean(contractId, 40), url: url ? "ok" : "vazio" });
    return url;
  } catch (error) {
    addEvent("contrato", "assinatura-erro", { contrato: clean(contractId, 40), error: errorSummary(error) });
    return "";
  }
}

function normalizeCpfText(value) {
  return onlyDigits(value).slice(-11);
}

function collectObjects(value, items = []) {
  if (!value || typeof value !== "object") return items;
  if (Array.isArray(value)) {
    value.forEach((item) => collectObjects(item, items));
    return items;
  }
  items.push(value);
  Object.values(value).forEach((item) => {
    if (item && typeof item === "object") collectObjects(item, items);
  });
  return items;
}

function clienteIdsFromUra(data, cpf) {
  const targetCpf = normalizeCpfText(cpf);
  const objects = collectObjects(data);
  const exact = objects
    .filter((item) => !targetCpf || normalizeCpfText(item.cpfcnpj || item.cpf || item.documento || "") === targetCpf)
    .map((item) => Number(item.cliente_id || item.clienteid || item.id || 0))
    .filter((id) => id > 0);
  if (exact.length) return exact;
  return objects
    .filter((item) => item.razaosocial || item.nome || item.nomefantasia || item.contratos || item.contrato)
    .map((item) => Number(item.cliente_id || item.clienteid || item.id || 0))
    .filter((id) => id > 0);
}

async function clienteIdFor(cpf, contractId) {
  const queries = [
    { cpfcnpj: cpf, limit: 5 },
    contractId ? { contrato: contractId, limit: 5 } : null
  ].filter(Boolean);
  for (const query of queries) {
    try {
      const data = await sgpForm("/api/ura/clientes/", {
        app: SGP_APP,
        token: SGP_TOKEN,
        ...query
      });
      const ids = clienteIdsFromUra(data, cpf);
      if (ids.length) return Math.max(...ids);
    } catch (error) {
      console.error("[SG cliente consulta]", errorSummary(error));
    }
  }
  return 0;
}

function isoDateOnly(date) {
  return date.toISOString().slice(0, 10);
}

async function existingPreCadastroFor(cpf) {
  try {
    const now = new Date();
    const start = new Date(now);
    start.setFullYear(start.getFullYear() - 2);
    const end = new Date(now);
    end.setFullYear(end.getFullYear() + 1);
    const data = await sgpForm("/api/precadastro/list", {
      app: SGP_APP,
      token: SGP_TOKEN,
      data_cadastro_inicial: isoDateOnly(start),
      data_cadastro_final: isoDateOnly(end),
      cpfcnpj: cpf,
      limit: 1000
    });
    const items = Array.isArray(data) ? data : (Array.isArray(data?.results) ? data.results : []);
    const target = normalizeCpfText(cpf);
    return items.find((item) => normalizeCpfText(item.cliente_cpfcnpj || item.cpfcnpj || item.cpf || "") === target) || null;
  } catch (error) {
    addEvent("precadastro", "consulta-erro", {
      cpf: maskCpf(cpf),
      error: errorSummary(error)
    });
    return null;
  }
}

function duplicatePreCadastroMessage(item) {
  if (!item) return "Ja existe um pre-cadastro com este CPF no SGP. Verifique a tela de pre-cadastros antes de tentar novamente.";
  const parts = [
    "Ja existe um pre-cadastro com este CPF no SGP",
    item.id ? `ID ${clean(item.id, 20)}` : "",
    item.cliente ? `cliente ${clean(item.cliente, 80)}` : "",
    item.plano ? `plano ${clean(item.plano, 80)}` : "",
    item.data ? `criado em ${clean(item.data, 40)}` : ""
  ].filter(Boolean);
  return `${parts.join(", ")}. Localize esse pre-cadastro no SGP para ativar, excluir ou ajustar antes de tentar novamente.`;
}

function osIdsFromList(data, contractId) {
  const target = String(contractId || "");
  return collectObjects(data)
    .filter((item) => {
      const itemContract = String(item.contrato || item.contrato_id || item.clientecontrato_id || "");
      return !target || itemContract === target;
    })
    .map((item) => Number(item.os || item.os_id || item.id || 0))
    .filter((id) => id > 0);
}

async function latestOsIdForContract(contractId) {
  if (!contractId) return 0;
  try {
    const data = await sgpForm("/api/os/list/", {
      app: SGP_APP,
      token: SGP_TOKEN,
      contrato_id: contractId
    });
    const ids = osIdsFromList(data, contractId);
    return ids.length ? Math.max(...ids) : 0;
  } catch (error) {
    console.error("[SG OS consulta]", errorSummary(error));
    return 0;
  }
}

async function updateOccurrenceContent(osId, cpf, serviceDescription) {
  await sgpForm(`/api/central/chamado/update/${osId}/`, {
    app: SGP_APP,
    token: SGP_TOKEN,
    cpfcnpj: cpf,
    senha: "sgfibra",
    ocorrencia_conteudo: serviceDescription
  });
}

async function updateInstallationOs(contractId, serviceDescription, cpf) {
  const osId = await latestOsIdForContract(contractId);
  if (!osId) return 0;
  await sgpForm(`/api/os/update/id/${osId}/`, {
    app: SGP_APP,
    token: SGP_TOKEN,
    os_observacao: serviceDescription,
    os_servicoprestado: serviceDescription
  });
  await updateOccurrenceContent(osId, cpf, serviceDescription);
  return osId;
}

async function latestContractIdFor(cpf) {
  try {
    const data = await sgpPost("/api/central/contratos", {
      cpfcnpj: cpf,
      senha: "sgfibra"
    });
    const contracts = Array.isArray(data?.contratos) ? data.contratos : [];
    const ids = contracts
      .map((contract) => Number(contract?.contrato || contract?.contrato_id || contract?.id || 0))
      .filter((id) => id > 0);
    return ids.length ? String(Math.max(...ids)) : "";
  } catch (error) {
    console.error("[SG contrato consulta]", errorSummary(error));
    return "";
  }
}

function confirmationEmailReady() {
  return emailConfig.enabled && (brevoEmailReady() || smtpEmailReady());
}

function brevoEmailReady() {
  return emailConfig.brevoApiKey && emailConfig.brevoSenderEmail;
}

function smtpEmailReady() {
  return emailConfig.host && emailConfig.port && emailConfig.user && emailConfig.pass && emailConfig.from;
}

function validateDocumentFile(file, label) {
  if (!file || !file.buffer?.length) return `${label}: envie a foto do documento.`;
  if (file.buffer.length > MAX_UPLOAD_BYTES) return `${label}: arquivo maior que ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)} MB.`;
  if (!allowedDocumentTypes.has(file.type)) return `${label}: envie JPG, PNG ou WEBP.`;
  const detected = detectImageType(file.buffer);
  if (!detected) return `${label}: arquivo de imagem inválido.`;
  if (detected.mime !== file.type) return `${label}: o tipo do arquivo não confere com o conteúdo enviado.`;
  const dimensions = imageDimensions(file.buffer, detected.ext);
  if (!dimensions) return `${label}: não foi possível validar as dimensões da imagem.`;
  if (dimensions.width < 300 || dimensions.height < 200) return `${label}: imagem muito pequena para conferência do documento.`;
  if (dimensions.width > 8000 || dimensions.height > 8000) return `${label}: imagem grande demais.`;
  return "";
}

function detectImageType(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: "image/jpeg", ext: "jpg" };
  }
  if (
    buffer.length >= 24 &&
    buffer[0] === 0x89 &&
    buffer.toString("ascii", 1, 4) === "PNG" &&
    buffer.toString("ascii", 12, 16) === "IHDR"
  ) {
    return { mime: "image/png", ext: "png" };
  }
  if (buffer.length >= 30 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") {
    return { mime: "image/webp", ext: "webp" };
  }
  return null;
}

function imageDimensions(buffer, ext) {
  if (ext === "png" && buffer.length >= 24) {
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  }
  if (ext === "jpg") return jpegDimensions(buffer);
  if (ext === "webp") return webpDimensions(buffer);
  return null;
}

function jpegDimensions(buffer) {
  let offset = 2;
  while (offset + 9 < buffer.length) {
    if (buffer[offset] !== 0xff) return null;
    const marker = buffer[offset + 1];
    const length = buffer.readUInt16BE(offset + 2);
    if (length < 2) return null;
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
    }
    offset += 2 + length;
  }
  return null;
}

function readUInt24LE(buffer, offset) {
  if (offset + 2 >= buffer.length) return 0;
  return buffer[offset] | (buffer[offset + 1] << 8) | (buffer[offset + 2] << 16);
}

function webpDimensions(buffer) {
  const chunk = buffer.toString("ascii", 12, 16);
  if (chunk === "VP8X" && buffer.length >= 30) {
    return { width: readUInt24LE(buffer, 24) + 1, height: readUInt24LE(buffer, 27) + 1 };
  }
  if (chunk === "VP8L" && buffer.length >= 25 && buffer[20] === 0x2f) {
    const b1 = buffer[21];
    const b2 = buffer[22];
    const b3 = buffer[23];
    const b4 = buffer[24];
    return {
      width: 1 + (((b2 & 0x3f) << 8) | b1),
      height: 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6))
    };
  }
  if (chunk === "VP8 " && buffer.length >= 30 && buffer[23] === 0x9d && buffer[24] === 0x01 && buffer[25] === 0x2a) {
    return {
      width: buffer.readUInt16LE(26) & 0x3fff,
      height: buffer.readUInt16LE(28) & 0x3fff
    };
  }
  return null;
}

function documentUploads(files) {
  const front = files.documento_frente;
  const back = files.documento_verso;
  const errors = [
    validateDocumentFile(front, "Frente do documento"),
    validateDocumentFile(back, "Verso do documento")
  ].filter(Boolean);
  return {
    errors,
    uploads: [
      front ? { ...front, description: "Documento frente - cadastro online SG Fibra" } : null,
      back ? { ...back, description: "Documento verso - cadastro online SG Fibra" } : null
    ].filter(Boolean)
  };
}

async function attachClientDocuments(clienteId, uploads) {
  if (!clienteId || !uploads.length) return { sent: 0, total: uploads.length };
  let sent = 0;
  for (const upload of uploads) {
    await sgpMultipart(`/api/suporte/cliente/${clienteId}/documento/add/`, {
      app: SGP_APP,
      token: SGP_TOKEN,
      descricao: upload.description
    }, [{
      field: "file",
      filename: upload.filename,
      type: upload.type,
      buffer: upload.buffer
    }], "PUT", "o anexo");
    sent += 1;
  }
  return { sent, total: uploads.length };
}

function installationServiceDescription({ name, cpf, phone, email, rg, planLabel, vencimentoDay, availabilityLabel, address }) {
  const values = {
    nome: clean(name, 120),
    cpf,
    telefone: phone,
    email: clean(email, 150),
    rg: clean(rg, 30),
    plano: clean(planLabel, 100),
    vencimento: String(vencimentoDay),
    disponibilidade: clean(availabilityLabel, 80),
    endereco: `${address.logradouro}, ${address.numero}${address.complemento ? `, ${address.complemento}` : ""} - ${address.bairro}, ${address.cidade}/${address.uf}`,
    cep: address.cep,
    referencia: clean(address.pontoreferencia, 180)
  };
  if (installationDescriptionTemplate) return fillTemplate(installationDescriptionTemplate, values);
  return [
    "📌 Novo cadastro recebido pelo site SG Fibra",
    "",
    `📶 Plano escolhido: ${values.plano}`,
    `⏰ Disponibilidade para instalacao: ${values.disponibilidade}`,
    "",
    `👤 Cliente: ${values.nome}`,
    `🪪 CPF: ${values.cpf}`,
    `📱 WhatsApp: ${values.telefone}`,
    "",
    `🏠 Endereco completo: ${values.endereco}`,
    `📮 CEP: ${values.cep}`,
    `📍 Ponto de referencia: ${values.referencia || "Nao informado"}`,
    "",
    "✅ Conferir disponibilidade, documentos e seguir com a ativacao/instalacao."
  ].join("\n");
}

let mailTransporter = null;

function getMailTransporter() {
  if (mailTransporter) return mailTransporter;
  const nodemailer = require("nodemailer");
  mailTransporter = nodemailer.createTransport({
    host: emailConfig.host,
    port: emailConfig.port,
    secure: emailConfig.secure,
    auth: {
      user: emailConfig.user,
      pass: emailConfig.pass
    }
  });
  return mailTransporter;
}

async function sendConfirmationEmail({ to, name, contractId, planLabel, vencimentoDay }) {
  if (!confirmationEmailReady()) return;
  const safeName = clean(name, 120) || "cliente";
  const safePlan = clean(planLabel, 100) || "plano escolhido";
  const safeContract = clean(contractId, 40) || "em analise";
  const safeVencimento = clean(vencimentoDay, 2) || "informado";
  const signatureUrl = await resolveSignatureContractUrl(safeContract);
  const subject = "Cadastro recebido - SG Fibra";
  const text = [
    `Ola, ${safeName}.`,
    "",
    "Seja bem-vindo(a) a SG Fibra.",
    "Recebemos seu cadastro e vamos dar continuidade com a contratacao do novo ponto.",
    "",
    `ID do contrato: ${safeContract}`,
    `Plano escolhido: ${safePlan}`,
    `Vencimento escolhido: dia ${safeVencimento}`,
    `Atendimento: ${CONTACT_WHATSAPP}`,
    `Site: ${SITE_URL}`,
    `E-mail: ${CONTACT_EMAIL}`,
    `Aplicativo SG Fibra: ${APP_PLAY_STORE_URL}`,
    "",
    signatureUrl
      ? `Acesse o contrato para conferencia e assinatura eletronica: ${signatureUrl}`
      : "O link correto da assinatura eletronica do contrato sera enviado pela equipe SG Fibra assim que estiver disponivel.",
    "",
    `Avalie nosso atendimento no Google: ${GOOGLE_REVIEW_URL}`,
    "",
    "Se ainda nao enviou o print da tela de conclusao para o atendimento, envie pelo WhatsApp para facilitar a localizacao do cadastro.",
    "",
    "Atenciosamente,",
    "SG Fibra"
  ].join("\n");
  const html = `
    <div style="font-family:Arial,sans-serif;color:#102033;line-height:1.5;max-width:620px;margin:0 auto">
      <div style="background:#06172f;border-radius:14px 14px 0 0;padding:22px;text-align:center">
        <img src="${escapeHtml(publicBaseUrl())}/logo.png" alt="SG Fibra" style="display:block;height:auto;margin:0 auto;max-width:170px">
      </div>
      <div style="border:1px solid #d7e6ff;border-top:0;border-radius:0 0 14px 14px;padding:24px">
      <h2 style="color:#0066ff;margin:0 0 12px">Bem-vindo(a) a SG Fibra</h2>
      <p>Ola, <strong>${escapeHtml(safeName)}</strong>.</p>
      <p>Seja bem-vindo(a) a SG Fibra. Recebemos seu cadastro e vamos dar continuidade com a contratacao do novo ponto.</p>
      <div style="background:#f4f8ff;border:1px solid #d7e6ff;border-radius:8px;margin:18px 0;padding:14px">
        <p style="margin:0 0 8px"><strong>ID do contrato:</strong> ${escapeHtml(safeContract)}</p>
        <p style="margin:0 0 8px"><strong>Plano escolhido:</strong> ${escapeHtml(safePlan)}</p>
        <p style="margin:0 0 8px"><strong>Vencimento escolhido:</strong> dia ${escapeHtml(safeVencimento)}</p>
        <p style="margin:0 0 8px"><strong>Atendimento:</strong> ${escapeHtml(CONTACT_WHATSAPP)}</p>
        <p style="margin:0 0 8px"><strong>Site:</strong> <a href="${escapeHtml(SITE_URL)}" style="color:#006cff">${escapeHtml(SITE_URL)}</a></p>
        <p style="margin:0"><strong>E-mail:</strong> <a href="mailto:${escapeHtml(CONTACT_EMAIL)}" style="color:#006cff">${escapeHtml(CONTACT_EMAIL)}</a></p>
      </div>
      <div style="background:#edf8ff;border:1px solid #b8dcff;border-radius:10px;margin:18px 0;padding:14px;text-align:center">
        <p style="font-size:16px;font-weight:800;margin:0 0 6px;color:#102033">Acompanhe tudo pelo app SG Fibra</p>
        <p style="font-size:13px;margin:0 0 12px;color:#30445f">Instale o aplicativo para acessar informacoes do seu atendimento e servicos da SG Fibra.</p>
        <a href="${escapeHtml(APP_PLAY_STORE_URL)}" style="background:#006cff;border-radius:8px;color:#ffffff;display:inline-block;font-size:14px;font-weight:800;max-width:250px;padding:12px 16px;text-decoration:none;width:auto">Instalar app SG Fibra</a>
      </div>
      ${signatureUrl ? `<p>Confira seu contrato e finalize a assinatura eletronica pelo link abaixo:</p>
      <p style="margin:22px 0;text-align:center"><a href="${escapeHtml(signatureUrl)}" style="background:#006cff;border-radius:8px;color:#ffffff;display:inline-block;font-weight:700;padding:13px 18px;text-decoration:none">Assinar contrato</a></p>
      <p style="font-size:13px;color:#607086;word-break:break-all">Se o botao nao abrir, copie este link: ${escapeHtml(signatureUrl)}</p>` : "<p>O link correto da assinatura eletronica do contrato sera enviado pela equipe SG Fibra assim que estiver disponivel.</p>"}
      <div style="background:#fff8df;border:1px solid #ffd166;border-radius:10px;margin:18px 0;padding:14px;text-align:center">
        <p style="font-size:16px;font-weight:800;margin:0 0 6px;color:#102033">Avalie a SG Fibra no Google</p>
        <p style="font-size:13px;margin:0 0 12px;color:#30445f">Sua avaliacao ajuda outros clientes.</p>
        <a href="${escapeHtml(GOOGLE_REVIEW_URL)}" style="background:#f5b400;border-radius:8px;color:#06172f;display:inline-block;font-size:14px;font-weight:800;max-width:220px;padding:10px 14px;text-decoration:none;width:auto">Avaliar no Google</a>
      </div>
      <p>Se ainda nao enviou o print da tela de conclusao para o atendimento, envie pelo WhatsApp para facilitar a localizacao do cadastro.</p>
      <p>Atenciosamente,<br><strong>SG Fibra</strong></p>
      </div>
    </div>
  `;

  if (brevoEmailReady()) {
    await sendBrevoEmail({ to, name: safeName, subject, text, html });
    return;
  }

  if (smtpEmailReady()) {
    await getMailTransporter().sendMail({
      from: emailConfig.from,
      to,
      replyTo: emailConfig.replyTo || undefined,
      subject,
      text,
      html
    });
  }
}

async function sendBrevoEmail({ to, name, subject, text, html }) {
  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "Accept": "application/json",
      "Content-Type": "application/json",
      "api-key": emailConfig.brevoApiKey
    },
    body: JSON.stringify({
      sender: {
        name: emailConfig.brevoSenderName || "SG Fibra",
        email: emailConfig.brevoSenderEmail
      },
      to: [{ email: to, name }],
      replyTo: emailConfig.replyTo
        ? { email: emailConfig.replyTo, name: emailConfig.brevoSenderName || "SG Fibra" }
        : undefined,
      subject,
      textContent: text,
      htmlContent: html
    }),
    signal: AbortSignal.timeout(12000)
  });
  const body = await response.text();
  if (!response.ok) {
    throw new Error(`Brevo recusou o envio (${response.status}): ${body.slice(0, 300)}`);
  }
}

async function geocodeAddress(address) {
  if (DEFAULT_MAP_LL) return DEFAULT_MAP_LL;
  const parts = [
    address.logradouro,
    address.numero,
    address.bairro,
    address.cidade,
    address.uf,
    address.cep,
    "Brasil"
  ].filter(Boolean);
  const query = parts.join(", ");
  if (!query.trim()) return "";
  try {
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("limit", "1");
    url.searchParams.set("countrycodes", "br");
    url.searchParams.set("q", query);
    const response = await fetch(url, {
      headers: {
        "Accept": "application/json",
        "User-Agent": "SGFibraCadastro/1.0 contato@sgfibra.com.br"
      },
      signal: AbortSignal.timeout(6000)
    });
    if (!response.ok) return "";
    const results = await response.json();
    const first = Array.isArray(results) ? results[0] : null;
    const lat = Number(first?.lat);
    const lon = Number(first?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return "";
    return `${lat.toFixed(7)},${lon.toFixed(7)}`;
  } catch {
    return "";
  }
}

async function handleContractTerm(req, res, url) {
  const match = url.pathname.match(/^\/contrato\/([^/]+)\/termo$/);
  if (!match) return false;
  const contractId = clean(decodeURIComponent(match[1] || ""), 40);
  if (!contractId || !validTermSignature(contractId, url.searchParams.get("assinatura") || "")) {
    send(res, 403, "Link do contrato invalido ou expirado.", { "Content-Type": "text/plain; charset=utf-8" });
    return true;
  }
  try {
    const termHtml = await contractTermHtml(contractId);
    if (!termHtml.trim()) {
      send(res, 404, "Contrato ainda nao disponivel. Fale com a SG Fibra pelo WhatsApp.", { "Content-Type": "text/plain; charset=utf-8" });
      return true;
    }
    send(res, 200, termHtml, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'self' https://sgfibra.sgp.tsmx.app; img-src 'self' data: blob: https:; style-src 'self' 'unsafe-inline' https://sgfibra.sgp.tsmx.app; script-src 'self' 'unsafe-inline' https://sgfibra.sgp.tsmx.app; connect-src 'self' https://sgfibra.sgp.tsmx.app; form-action 'self' https://sgfibra.sgp.tsmx.app; base-uri 'self'; frame-ancestors 'none'"
    });
    return true;
  } catch (error) {
    addEvent("contrato", "termo-erro", {
      contrato: contractId,
      error: errorSummary(error)
    });
    send(res, 502, "Nao foi possivel abrir o contrato agora. Tente novamente ou fale com a SG Fibra.", { "Content-Type": "text/plain; charset=utf-8" });
    return true;
  }
}

function ensureOrigin(req) {
  if (!PUBLIC_BASE_URL || !req.headers.origin) return true;
  try {
    return new URL(req.headers.origin).origin === new URL(PUBLIC_BASE_URL).origin;
  } catch {
    return false;
  }
}

function enforceOfficialHost(req, res, url) {
  if (ALLOW_RENDER_HOST || !PUBLIC_HOST) return false;
  const host = String(req.headers.host || "").split(":")[0].toLowerCase();
  if (!host || host === PUBLIC_HOST || host === "localhost" || host === "127.0.0.1") return false;

  if (req.method === "GET" || req.method === "HEAD") {
    const target = new URL(`${url.pathname}${url.search}`, `https://${PUBLIC_HOST}`);
    res.writeHead(301, {
      Location: target.toString(),
      "Cache-Control": "no-store",
      "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY"
    });
    res.end();
    return true;
  }

  json(res, 403, { error: "Use o domínio oficial do cadastro." });
  return true;
}

async function handleCadastro(req, res) {
  if (!SGP_APP || !SGP_TOKEN) return json(res, 503, { error: "Cadastro aguardando configuração da SG Fibra." });
  if (!ensureOrigin(req)) return json(res, 403, { error: "Origem não autorizada." });
  const session = getSession(req);
  if (!session) return json(res, 403, { error: "Sessão expirada. Atualize a página." });

  let parsedRequest;
  try {
    parsedRequest = await readRequestData(req);
  } catch (error) {
    return json(res, error.status || 400, { error: errorSummary(error) || "Envio inválido." });
  }
  const { data, files } = parsedRequest;
  if (session.csrf !== String(data.csrf || "")) return json(res, 403, { error: "Sessão expirada. Atualize a página." });
  if (data.website) return json(res, 400, { error: "Cadastro inválido." });

  const required = ["nome", "cpfcnpj", "rg", "datanasc", "sexo", "estadocivil", "celular", "email", "vencimento", "disponibilidade", "cep", "logradouro", "numero", "bairro", "cidade", "uf", "plan", "consent"];
  if (required.some((field) => !data[field])) return json(res, 422, { error: "Preencha todos os campos obrigatórios." });
  const cpf = onlyDigits(data.cpfcnpj);
  const formattedCpf = formatCpfDisplay(cpf);
  const phone = normalizePhone(data.celular);
  if (!validCpf(cpf)) return json(res, 422, { error: "Informe um CPF válido." });
  if (!validBirthDate(data.datanasc)) return json(res, 422, { error: "Informe a data de nascimento no formato DD/MM/AAAA." });
  if (!["F", "M"].includes(String(data.sexo))) return json(res, 422, { error: "Escolha o sexo." });
  if (!["S", "C", "D", "V"].includes(String(data.estadocivil))) return json(res, 422, { error: "Escolha o estado civil." });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(data.email))) return json(res, 422, { error: "Informe um e-mail válido." });
  if (!/^\d{2}9\d{8}$/.test(phone)) return json(res, 422, { error: "Informe um celular válido com DDD." });
  const selectedVencimentoDay = vencimentoDayFor(data.vencimento);
  if (!selectedVencimentoDay) return json(res, 422, { error: "Escolha uma data de vencimento válida." });
  const selectedAvailabilityLabel = availabilityLabelFor(data.disponibilidade);
  if (!selectedAvailabilityLabel) return json(res, 422, { error: "Escolha a disponibilidade para instalação." });
  const documents = documentUploads(files);
  if (documents.errors.length) return json(res, 422, { error: documents.errors.join(" ") });
  const dailyLimitKeys = rateLimitKeys(req, data);
  if (!rateAllowed(dailyLimitKeys)) {
    addEvent("seguranca", "limite", { cpf: maskCpf(cpf), ip: clientIp(req), telefone: phone });
    return json(res, 429, { error: "Limite diário atingido. Para evitar cadastros repetidos, permitimos no máximo 2 cadastros concluídos por dia." });
  }

  const address = {
    logradouro: clean(data.logradouro),
    numero: clean(data.numero, 10),
    complemento: clean(data.complemento, 80),
    bairro: clean(data.bairro, 100),
    cidade: clean(data.cidade, 100),
    cep: formatCepDisplay(data.cep),
    uf: clean(data.uf, 2).toUpperCase(),
    pais: "BR",
    pontoreferencia: clean(data.pontoreferencia)
  };
  const selectedPlanId = planIdFor(data.plan);
  const selectedPlanLabel = planLabelFor(data.plan);
  const mapLl = await geocodeAddress(address);
  const serviceDescription = installationServiceDescription({
    name: clean(data.nome, 120).toLocaleUpperCase("pt-BR"),
    cpf: formattedCpf,
    phone,
    email: data.email,
    rg: data.rg,
    planLabel: selectedPlanLabel,
    vencimentoDay: selectedVencimentoDay,
    availabilityLabel: selectedAvailabilityLabel,
    address
  });
  const observation = [
    "Pre-cadastro realizado pelo formulario publico da SG Fibra.",
    `Plano escolhido: ${selectedPlanLabel}${selectedPlanId ? ` (ID SGP: ${selectedPlanId})` : ""}.`,
    `PPPoE: login ${cpf}, senha sgfibra, aquisicao comodato. CPF informado: ${formattedCpf}.`,
    `Vencimento escolhido: dia ${selectedVencimentoDay}.`,
    `Disponibilidade para instalacao: ${selectedAvailabilityLabel}.`,
    `RG: ${clean(data.rg, 30)}.`,
    `WhatsApp: ${phone}.`,
    `E-mail: ${clean(data.email, 150)}.`,
    `Endereco informado: ${address.logradouro}, ${address.numero}${address.complemento ? `, ${address.complemento}` : ""} - ${address.bairro}, ${address.cidade}/${address.uf}, CEP ${address.cep}.`,
    address.pontoreferencia ? `Referencia: ${address.pontoreferencia}.` : ""
  ].filter(Boolean).join(" ");

  const clientPayload = {
    app: SGP_APP,
    token: SGP_TOKEN,
    nome: clean(data.nome, 120).toLocaleUpperCase("pt-BR"),
    cpfcnpj: formattedCpf,
    rg: clean(data.rg, 30),
    rg_emissor: "SSP",
    identidade: clean(data.rg, 30),
    email: clean(data.email, 150),
    celular: phone,
    datanasc: formatBirthDateIso(data.datanasc),
    sexo: clean(data.sexo, 1).toUpperCase(),
    estadocivil: clean(data.estadocivil, 1).toUpperCase(),
    logradouro: address.logradouro,
    numero: address.numero,
    complemento: address.complemento,
    bairro: address.bairro,
    cidade: address.cidade,
    uf: address.uf,
    cep: address.cep,
    pais: address.pais,
    pontoreferencia: address.pontoreferencia,
    map_ll: mapLl,
    vencimento_id: vencimentoId(selectedVencimentoDay),
    login: cpf,
    senha: "sgfibra",
    central_senha: "sgfibra",
    modoaquisicao: 1,
    precadastro_ativar: PRECADASTRO_ATIVAR ? 1 : 0,
    servicodesc: serviceDescription,
    observacao: observation
  };

  if (selectedPlanId) {
    clientPayload.plano_id = selectedPlanId;
    clientPayload.planointernet_id = selectedPlanId;
  }
  if (contractConfig.popId) clientPayload.pop_id = contractConfig.popId;
  if (contractConfig.nasId) clientPayload.nas_id = contractConfig.nasId;
  if (contractConfig.portadorId) clientPayload.portador_id = contractConfig.portadorId;
  if (contractConfig.formacobrancaId) clientPayload.formacobranca_id = contractConfig.formacobrancaId;
  if (contractConfig.modoAquisicao || contractConfig.modoAquisicao === 0) clientPayload.modoaquisicao = contractConfig.modoAquisicao;
  clientPayload.os_instalacao = contractConfig.osInstalacao;

  let submissionLock = null;
  try {
    submissionLock = acquireCadastroSubmissionLock(cpf, phone);
    if (!submissionLock.ok) {
      return json(res, 429, {
        error: `Cadastro em processamento. Aguarde cerca de ${submissionLock.waitSeconds} segundos antes de tentar novamente.`
      });
    }
    const client = await sgpPost("/api/precadastro/F", clientPayload);
    const clientId = Number(client.id || client.precadastro_id || client.cliente_id || client?.precadastro?.id || client?.cliente?.id || 0);
    const directClienteId = Number(client.cliente_id || client?.cliente?.id || 0);
    registerSuccessfulCadastro(dailyLimitKeys);
    const contractId = await latestContractIdFor(cpf);
    addEvent("cadastro", "criado", {
      cpf: maskCpf(cpf),
      contrato: contractId || "",
      preCadastro: clientId || "",
      plano: selectedPlanLabel,
      vencimento: selectedVencimentoDay
    });
    if (contractId) {
      enqueueJob("os", `Contrato ${contractId} - atualizar texto da OS`, async () => {
        const osId = await updateInstallationOs(contractId, serviceDescription, cpf);
        if (!osId) throw new Error("OS nao localizada para o contrato.");
      });
    }
    enqueueJob("documentos", `Contrato ${contractId || "-"} - anexar documentos de ${maskCpf(cpf)}`, async () => {
      const clienteId = await clienteIdFor(cpf, contractId) || directClienteId;
      if (!clienteId) throw new Error("Cliente nao localizado para anexar documentos.");
      const attached = await attachClientDocuments(clienteId, documents.uploads);
      if (attached.sent !== attached.total) {
        throw new Error(`Anexos incompletos: ${attached.sent}/${attached.total}.`);
      }
    });
    if (confirmationEmailReady()) {
      enqueueJob("email", `Contrato ${contractId || "-"} - confirmacao para ${clean(data.email, 150)}`, async () => {
        await sendConfirmationEmail({
          to: clean(data.email, 150),
          name: clean(data.nome, 120).toLocaleUpperCase("pt-BR"),
          contractId: String(contractId || clientId || ""),
          planLabel: selectedPlanLabel,
          vencimentoDay: selectedVencimentoDay
        });
      }, 5, EMAIL_INITIAL_DELAY_MS);
    }
    const responsePayload = {
      ok: true,
      message: contractId
        ? "Dados enviados com sucesso."
        : "Dados enviados com sucesso.",
      protocolLabel: contractId ? "ID do contrato" : "ID do pré-cadastro",
      protocol: String(contractId || clientId || ""),
      documentMessage: !confirmationEmailReady()
        ? "Guarde este número e aguarde o contato da SG Fibra para continuar o atendimento."
        : contractId
        ? "Verifique seu e-mail para receber o contrato digital. Ele precisa ser assinado antes da chegada do técnico."
        : "Verifique seu e-mail e aguarde o contato da SG Fibra para continuar o atendimento."
    };
    json(res, 200, responsePayload);
  } catch (error) {
    if (!shouldKeepSubmissionLockAfterError(error)) releaseCadastroSubmissionLock(submissionLock);
    addEvent("cadastro", "erro", { cpf: maskCpf(cpf), error: errorSummary(error) });
    if (isDuplicatePreCadastroError(error)) {
      const existing = await existingPreCadastroFor(cpf);
      return json(res, 409, { error: duplicatePreCadastroMessage(existing) });
    }
    if (isDuplicateCpfError(error)) {
      return json(res, 409, {
        error: "Este CPF já possui cadastro na SG Fibra. Fale com um atendente para localizar ou atualizar o cadastro."
      });
    }
    const fieldError = sgpFieldError(error);
    if (fieldError) {
      return json(res, 422, { error: fieldError });
    }
    const code = supportCode();
    console.error(`[SG cadastro ${code}]`, errorSummary(error));
    json(res, 502, {
      error: "Não foi possível concluir agora. Envie o código para a SG Fibra verificar.",
      support: code
    });
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `https://${req.headers.host || "localhost"}`);
    if (req.method === "GET" && url.pathname === "/health") return json(res, 200, { ok: true });
    if (enforceOfficialHost(req, res, url)) return;
    if (req.method === "POST" && url.pathname === "/admin/login") {
      const data = await readUrlEncoded(req);
      if (adminCredentialsValid(String(data.user || ""), String(data.password || ""))) {
        makeAdminSession(req, res);
        res.writeHead(303, { Location: "/admin", "Cache-Control": "no-store" });
        res.end();
        return;
      }
      addEvent("admin", "login-negado", { user: clean(data.user || "", 80), ip: clientIp(req) });
      return send(res, 200, adminLoginPage("Login ou senha invalidos."), { "Content-Type": "text/html; charset=utf-8" });
    }
    if (req.method === "POST" && url.pathname === "/admin/logout") {
      clearAdminSession(req, res);
      res.writeHead(303, { Location: "/admin", "Cache-Control": "no-store" });
      res.end();
      return;
    }
    if (url.pathname === "/admin") {
      if (!requireAdmin(req, res)) return;
      return send(res, 200, adminPage(), { "Content-Type": "text/html; charset=utf-8" });
    }
    if (req.method === "POST" && url.pathname === "/admin/retry") {
      if (!requireAdmin(req, res)) return;
      retryJob(clean(url.searchParams.get("id") || "", 40));
      res.writeHead(303, { Location: "/admin", "Cache-Control": "no-store" });
      res.end();
      return;
    }
    if (req.method === "GET" && url.pathname === "/natal.svg") {
      const decoration = fs.readFileSync(path.join(__dirname, "..", "imagens", "natal.svg"));
      return send(res, 200, decoration, { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=86400" });
    }
    if (req.method === "GET" && (url.pathname === "/logo.png" || url.pathname === "/favicon.ico")) {
      const logo = fs.readFileSync(logoPath);
      return send(res, 200, logo, { "Content-Type": "image/png", "Cache-Control": "public, max-age=86400" });
    }
    if (req.method === "GET" && /^\/contrato\/[^/]+\/termo$/.test(url.pathname)) {
      if (await handleContractTerm(req, res, url)) return;
    }
    if (req.method === "GET" && url.pathname === "/") {
      const session = makeSession(req, res);
      const nonce = crypto.randomBytes(16).toString("base64");
      return send(res, 200, htmlPage(session.csrf, nonce), {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": cadastroCsp(nonce)
      });
    }
    if (req.method === "POST" && url.pathname === "/api/cadastro") return handleCadastro(req, res);
    return send(res, 404, "Pagina nao encontrada.", { "Content-Type": "text/plain; charset=utf-8" });
  } catch (error) {
    console.error("[SG cadastro]", error);
    return json(res, 500, { error: "Erro interno." });
  }
});

server.listen(PORT, () => {
  console.log(`Cadastro SG Fibra rodando na porta ${PORT}`);
  startKeepAlive();
});

function startKeepAlive() {
  if (!KEEPALIVE_ENABLED || !KEEPALIVE_URL || KEEPALIVE_INTERVAL_MS < 60000) return;
  const ping = async () => {
    try {
      const response = await fetch(KEEPALIVE_URL, {
        headers: { "User-Agent": "SGFibraCadastro-KeepAlive/1.0" },
        signal: AbortSignal.timeout(12000)
      });
      if (!response.ok) console.warn(`[SG keepalive] status ${response.status}`);
    } catch (error) {
      console.warn(`[SG keepalive] ${errorSummary(error)}`);
    }
  };
  setInterval(ping, KEEPALIVE_INTERVAL_MS).unref?.();
  setTimeout(ping, 30000).unref?.();
  console.log(`Keepalive ativo: ${KEEPALIVE_URL} a cada ${Math.round(KEEPALIVE_INTERVAL_MS / 60000)} min`);
}
