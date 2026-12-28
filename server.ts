import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from "node:fs";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { join, extname, normalize } from "node:path";

type Signup = { id: string; slot: number; name: string; contact: string; createdAt: string };

const PORT = Number(process.env.PORT ?? 8080);
const DATA_DIR = process.env.DATA_DIR ?? "./data";
const CAPACITY = Number(process.env.SLOT_CAPACITY ?? 20);
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
const SLOTS: readonly number[] = [11, 12, 13, 14, 15, 16, 17, 18, 19]; // 1h courses, 11:00–20:00
const DB_FILE = join(DATA_DIR, "signups.json");
const PUBLIC_DIR = join(import.meta.dirname, "public");

if (!ADMIN_PASSWORD) throw new Error("ADMIN_PASSWORD must be set");
mkdirSync(DATA_DIR, { recursive: true });

let signups: Signup[] = existsSync(DB_FILE) ? (JSON.parse(readFileSync(DB_FILE, "utf8")) as Signup[]) : [];

function save(): void {
  writeFileSync(DB_FILE + ".tmp", JSON.stringify(signups, null, 2));
  renameSync(DB_FILE + ".tmp", DB_FILE);
}

const sha = (s: string): Buffer => createHash("sha256").update(s).digest();
const SESSION = sha("jht-admin:" + ADMIN_PASSWORD).toString("hex");
const passwordOk = (p: string): boolean => timingSafeEqual(sha(p), sha(ADMIN_PASSWORD));
const isAdmin = (req: IncomingMessage): boolean =>
  (req.headers.cookie ?? "").split(/;\s*/).includes(`jht_admin=${SESSION}`);

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
const slotLabel = (h: number): string => `${h}:00 – ${h + 1}:00`;
const taken = (slot: number): number => signups.filter((s) => s.slot === slot).length;
// Slots whose start hour has passed (Berlin time) can no longer be booked.
const berlinHour = (): number =>
  Number(new Date().toLocaleString("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", hourCycle: "h23" }));
const isPast = (slot: number): boolean => berlinHour() >= slot;

async function readForm(req: IncomingMessage): Promise<URLSearchParams> {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 10_000) break;
  }
  return new URLSearchParams(body);
}

function page(title: string, body: string): string {
  return `<!doctype html><html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><link rel="icon" href="/logo.svg"><link rel="stylesheet" href="/style.css">
</head><body><main>
<header><img src="/logo.svg" alt="40C3" class="logo"><div><p class="kicker">40C3 · JungHackerTag</p><h1>${esc(title)}</h1></div></header>
${body}
</main></body></html>`;
}

function send(res: ServerResponse, status: number, html: string, headers: Record<string, string> = {}): void {
  res.writeHead(status, { "content-type": "text/html; charset=utf-8", ...headers });
  res.end(html);
}
const redirect = (res: ServerResponse, to: string, headers: Record<string, string> = {}): void => {
  res.writeHead(303, { location: to, ...headers });
  res.end();
};

function signupPage(msg = "", ok = false): string {
  const options = SLOTS.map((h) => {
    const free = CAPACITY - taken(h);
    const off = isPast(h) || free <= 0;
    const status = isPast(h) ? "vorbei / over" : free <= 0 ? "voll / full" : `${free} frei / free`;
    return `<label class="slot${off ? " full" : ""}"><input type="radio" name="slot" value="${h}" required${off ? " disabled" : ""}>
<span class="time">${slotLabel(h)}</span><span class="free">${status}</span></label>`;
  }).join("");
  return page(
    "Lötkurs",
    `<p class="intro">Lerne löten! Jeder Kurs dauert 1&nbsp;Stunde. Such dir einen Slot aus und trag dich ein.<br>
<span class="en">Learn to solder! Each course takes 1 hour. Pick a slot and sign up.</span></p>
${msg ? `<p class="msg ${ok ? "ok" : "err"}">${msg}</p>` : ""}
<form method="post" action="/signup">
<fieldset><legend>Slot</legend><div class="slots">${options}</div></fieldset>
<label class="field">Name / Nickname<input name="name" required maxlength="80" autocomplete="nickname"></label>
<label class="field">Kontakt (DECT, Telefon, optional) <span class="en">/ contact, optional</span><input name="contact" maxlength="120"></label>
<button type="submit">Anmelden / Sign up</button>
</form>
<p class="foot">Bitte sei 5 Minuten vorher da. <span class="en">Please be there 5 minutes early.</span></p>`,
  );
}

function adminPage(): string {
  const sections = SLOTS.map((h) => {
    const rows = signups
      .filter((s) => s.slot === h)
      .map(
        (s) => `<tr><td>${esc(s.name)}</td><td>${esc(s.contact)}</td><td>${new Date(s.createdAt).toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin" })}</td>
<td><form method="post" action="/admin/delete" onsubmit="return confirm('Löschen?')"><input type="hidden" name="id" value="${s.id}"><button class="small">✕</button></form></td></tr>`,
      )
      .join("");
    return `<section class="card"><h2>${slotLabel(h)} <span class="count">${taken(h)}/${CAPACITY}</span></h2>
${rows ? `<table><thead><tr><th>Name</th><th>Kontakt</th><th>Angemeldet</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : `<p class="empty">Noch niemand.</p>`}</section>`;
  }).join("");
  return page(
    "Lötkurs Admin",
    `<p class="intro">${signups.length} Anmeldungen gesamt · <a href="/admin">neu laden</a> · <a href="/admin/logout">logout</a></p>${sections}`,
  );
}

const loginPage = (err = false): string =>
  page(
    "Admin Login",
    `${err ? `<p class="msg err">Falsches Passwort.</p>` : ""}<form method="post" action="/admin/login">
<label class="field">Passwort<input type="password" name="password" required autofocus></label><button type="submit">Login</button></form>`,
  );

const MIME: Record<string, string> = { ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2" };

createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", "http://x");
    const path = url.pathname;

    if (req.method === "GET" && path === "/healthz") return void res.end("ok");
    if (req.method === "GET" && path === "/") return send(res, 200, signupPage());

    if (req.method === "POST" && path === "/signup") {
      const f = await readForm(req);
      const slot = Number(f.get("slot"));
      const name = (f.get("name") ?? "").trim().slice(0, 80);
      const contact = (f.get("contact") ?? "").trim().slice(0, 120);
      if (!SLOTS.includes(slot) || !name || isPast(slot)) return send(res, 400, signupPage("Bitte Slot und Name angeben.<br>Please pick a slot and enter a name."));
      if (taken(slot) >= CAPACITY) return send(res, 409, signupPage(`Der Slot ${slotLabel(slot)} ist leider schon voll. / This slot is full.`));
      signups.push({ id: randomUUID(), slot, name, contact, createdAt: new Date().toISOString() });
      save();
      return send(res, 200, signupPage(`Du bist angemeldet, ${esc(name)}! Bis um ${slot}:00. 🔥<br>You're signed up — see you at ${slot}:00!`, true));
    }

    if (path === "/admin/login" && req.method === "POST") {
      const f = await readForm(req);
      if (!passwordOk(f.get("password") ?? "")) return send(res, 401, loginPage(true));
      return redirect(res, "/admin", { "set-cookie": `jht_admin=${SESSION}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=86400` });
    }
    if (path === "/admin/logout") return redirect(res, "/", { "set-cookie": "jht_admin=; Path=/; Max-Age=0" });
    if (path === "/admin" && req.method === "GET") return isAdmin(req) ? send(res, 200, adminPage()) : send(res, 200, loginPage());
    if (path === "/admin/delete" && req.method === "POST") {
      if (!isAdmin(req)) return redirect(res, "/admin");
      const id = (await readForm(req)).get("id");
      signups = signups.filter((s) => s.id !== id);
      save();
      return redirect(res, "/admin");
    }

    if (req.method === "GET") {
      const file = normalize(join(PUBLIC_DIR, path));
      if (file.startsWith(PUBLIC_DIR) && existsSync(file) && MIME[extname(file)]) {
        res.writeHead(200, { "content-type": MIME[extname(file)], "cache-control": "public, max-age=3600" });
        return void res.end(readFileSync(file));
      }
    }
    send(res, 404, page("404", `<p><a href="/">zurück</a></p>`));
  } catch (e) {
    console.error(e);
    send(res, 500, "error");
  }
}).listen(PORT, () => console.log(`listening on :${PORT}, ${signups.length} signups loaded`));
