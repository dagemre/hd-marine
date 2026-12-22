/**
 * Statik site üretimi (Cloudflare).
 *
 * 1. Admin paneli, middleware ve [...rest] geçici olarak kenara alınır
 *    (sunucu ister; admin yalnızca yerelde "Siteyi Başlat" ile çalışır).
 * 2. Supabase okumaları tek seferlik yerel önbellekten geçer; okuma hatası
 *    olursa build DURUR — eksik ürünlü site asla yayınlanmaz.
 * 3. Çıktı gerçek adreslere taşınır (/urunler, /en/products ...).
 * 4. Görseller siteye indirilir, _redirects yazılır, bütünlük denetlenir.
 */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
process.chdir(root);

// .env.production / .env.local (varsa) — ortam değişkeni önceliklidir
for (const f of [".env.local", ".env.production"]) {
  if (!fs.existsSync(f)) continue;
  for (const line of fs.readFileSync(f, "utf8").split("\n")) {
    const m = line.match(/^(NEXT_PUBLIC_\w+)=(.*)$/);
    if (m) process.env[m[1]] ??= m[2].trim().replace(/^["']|["']$/g, "");
  }
}
const SUPA = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!SUPA || !KEY) throw new Error("NEXT_PUBLIC_SUPABASE_URL / ANON_KEY eksik");
const OUT = "out";
const IMG = "/gorsel";

async function retry(fn, n = 4) {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= n) throw e;
      await new Promise((r) => setTimeout(r, 1000 * i));
    }
  }
}

/* ---------- 1) önbellekli okuma sunucusu ---------- */
const cache = new Map();
const failures = [];
const proxy = createServer(async (req, res) => {
  const accept = req.headers.accept ?? "*/*";
  const id = `${accept} ${req.url}`;
  if (!cache.has(id)) {
    cache.set(
      id,
      retry(async () => {
        const r = await fetch(SUPA + req.url, {
          headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, Accept: accept },
          signal: AbortSignal.timeout(30000),
        });
        const body = Buffer.from(await r.arrayBuffer());
        // 406 = maybeSingle() için "kayıt yok"
        if (!r.ok && r.status !== 406) throw new Error(`HTTP ${r.status} ${req.url}`);
        return { status: r.status, type: r.headers.get("content-type") ?? "application/json", body };
      }).catch((e) => {
        failures.push(String(e.message ?? e));
        return { status: 500, type: "application/json", body: Buffer.from("{}") };
      })
    );
  }
  const hit = await cache.get(id);
  res.writeHead(hit.status, { "Content-Type": hit.type });
  res.end(hit.body);
});
await new Promise((r) => proxy.listen(0, "127.0.0.1", r));

/* ---------- 2) next build ---------- */
const stash = path.join(root, ".static-stash");
const moved = [];
const aside = ["src/app/admin", "src/middleware.ts", "src/app/[locale]/[...rest]"];
function restore() {
  while (moved.length) {
    const p = moved.pop();
    fs.renameSync(path.join(stash, p.replaceAll("/", "__")), p);
  }
  fs.rmSync(stash, { recursive: true, force: true });
}
process.on("SIGINT", () => { restore(); process.exit(1); });
fs.rmSync(OUT, { recursive: true, force: true });
fs.rmSync(".next", { recursive: true, force: true });
fs.mkdirSync(stash, { recursive: true });
try {
  for (const p of aside) {
    fs.renameSync(p, path.join(stash, p.replaceAll("/", "__")));
    moved.push(p);
  }
  await new Promise((ok, fail) => {
    const c = spawn(process.execPath, ["node_modules/next/dist/bin/next", "build"], {
      stdio: "inherit",
      env: {
        ...process.env,
        STATIC_EXPORT: "1",
        NEXT_PUBLIC_IMAGE_BASE: IMG,
        SUPABASE_READ_URL: `http://127.0.0.1:${proxy.address().port}`,
      },
    });
    c.on("exit", (code) => (code === 0 ? ok() : fail(new Error(`next build: ${code}`))));
  });
} finally {
  restore();
  proxy.close();
}
if (failures.length) {
  throw new Error(`Veritabanı okuma hatası (${failures.length}):\n${[...new Set(failures)].slice(0, 5).join("\n")}`);
}

/* ---------- 3) gerçek adreslere taşı ---------- */
const EN = {
  urunler: "products", hakkimizda: "about", sektorler: "sectors",
  iletisim: "contact", "teklif-alin": "get-a-quote", kataloglar: "catalogs",
};
const mv = (a, b) => {
  if (fs.existsSync(b)) throw new Error(`Çakışma: ${b}`);
  fs.mkdirSync(path.dirname(b), { recursive: true });
  fs.renameSync(a, b);
};
fs.rmSync(`${OUT}/404.html`, { force: true });
fs.rmSync(`${OUT}/404`, { recursive: true, force: true });
for (const ext of ["html", "txt"]) {
  mv(`${OUT}/tr.${ext}`, `${OUT}/index.${ext}`);
}
mv(`${OUT}/tr/bulunamadi.html`, `${OUT}/404.html`);
mv(`${OUT}/en/bulunamadi.html`, `${OUT}/en/404.html`);
for (const l of ["tr", "en"]) fs.rmSync(`${OUT}/${l}/bulunamadi.txt`, { force: true });
for (const f of fs.readdirSync(`${OUT}/tr`)) mv(`${OUT}/tr/${f}`, `${OUT}/${f}`);
fs.rmdirSync(`${OUT}/tr`);
for (const [tr, en] of Object.entries(EN)) {
  for (const suffix of ["", ".html", ".txt"]) {
    const a = `${OUT}/en/${tr}${suffix}`;
    if (fs.existsSync(a)) mv(a, `${OUT}/en/${en}${suffix}`);
  }
}

/* ---------- 4) görseller ---------- */
const files = fs.readdirSync(OUT, { recursive: true }).filter((f) => /\.(html|txt|xml)$/.test(f) && fs.statSync(path.join(OUT, f)).isFile());
const images = new Set();
const remote = `${SUPA}/storage/v1/object/public/`;
const imgRe = /\/gorsel\/[^"'\\\s<>?&]+/g;
for (const f of files) {
  const p = path.join(OUT, f);
  const s = fs.readFileSync(p, "utf8");
  for (const m of s.match(imgRe) ?? []) images.add(decodeURI(m.slice(IMG.length + 1)));
}
const list = [...images];
const missing = [];
let bytes = 0;
async function worker() {
  while (list.length) {
    const rel = list.pop();
    const dest = path.join(OUT, IMG, rel);
    try {
      const buf = await retry(async () => {
        const r = await fetch(remote + rel.split("/").map(encodeURIComponent).join("/"), {
          signal: AbortSignal.timeout(60000),
        });
        if (r.status === 400 || r.status === 404) return null;
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return Buffer.from(await r.arrayBuffer());
      });
      if (!buf) { missing.push(rel); continue; }
      bytes += buf.length;
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, buf);
    } catch (e) {
      throw new Error(`Görsel indirilemedi: ${rel} (${e.message})`);
    }
  }
}
if (process.env.SKIP_IMAGES) console.warn("UYARI: görseller atlandı (yalnızca test)");
else await Promise.all(Array.from({ length: 8 }, worker));
console.log(`Görsel: ${images.size - missing.length} indirildi (${(bytes / 1e6).toFixed(1)} MB)`);
if (missing.length) console.warn(`Depoda bulunmayan görsel (${missing.length}):\n${missing.join("\n")}`);
if (!process.env.SKIP_IMAGES && missing.length > images.size * 0.05) throw new Error("Çok fazla görsel eksik");

/* ---------- 5) yönlendirmeler ---------- */
const rows = await retry(async () => {
  const r = await fetch(`${SUPA}/rest/v1/redirects?select=old_path,new_path,status_code`, {
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}` },
  });
  if (!r.ok) throw new Error(`redirects HTTP ${r.status}`);
  return r.json();
});
const trim = (p) => (p.length > 1 ? p.replace(/\/+$/, "") : p);
const rules = [];
for (const r of rows) {
  const from = trim(r.old_path), to = trim(r.new_path), code = r.status_code || 301;
  if (from === to) continue;
  // Adreste gerçek bir sayfa varsa yönlendirme onu gölgelemesin
  if (fs.existsSync(`${OUT}${from}.html`)) { console.warn(`Yönlendirme atlandı (sayfa var): ${from}`); continue; }
  rules.push(`${from} ${to} ${code}`, `${from}/ ${to} ${code}`);
}
rules.push("/tr / 301", "/admin / 302");
for (const [tr, en] of Object.entries(EN)) rules.push(`/en/${tr} /en/${en} 301`);
rules.push("/tr/* /:splat 301", "/admin/* / 302");
fs.writeFileSync(`${OUT}/_redirects`, rules.join("\n") + "\n");
fs.writeFileSync(
  `${OUT}/_headers`,
  `/_next/static/*\n  Cache-Control: public, max-age=31536000, immutable\n${IMG}/*\n  Cache-Control: public, max-age=604800\n`
);

/* ---------- 6) bütünlük ---------- */
const sitemap = fs.readFileSync(`${OUT}/sitemap.xml`, "utf8");
const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => decodeURI(new URL(m[1]).pathname));
const lost = locs.filter((l) => !fs.existsSync(`${OUT}${l === "/" ? "/index" : l}.html`));
if (locs.length < 100 || lost.length) {
  throw new Error(`Site haritasında ${locs.length} adres, ${lost.length} sayfa eksik:\n${lost.slice(0, 10).join("\n")}`);
}
console.log(`Hazır: ${locs.length} adres, tümünün sayfası var.`);
