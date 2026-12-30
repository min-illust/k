// キャラぷ用素材（表情・スチル）のページと画像を作る
// 出力：_site/<作品>/<キャラ>-<素材>.webp と、素材ページ（作品ごと）
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const OUT = path.join(ROOT, "_site");
const BASE = "https://k.minillust.com"; // 画像URLの頭（Cloudflare R2。旧URL https://min-illust.github.io/k/ も当面そのまま使えます）
const ADMIN = "https://min-illust.netlify.app/admin-sozai/";
const MAX = 1200;

let sharp = null;
try { sharp = (await import("sharp")).default; } catch { console.warn("sharp がないので画像はそのままコピーします"); }

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ok = (s, max) => new RegExp(`^[a-z]{1,${max}}$`).test(String(s || ""));

await fs.rm(OUT, { recursive: true, force: true });
await fs.mkdir(OUT, { recursive: true });
const cacheDir = path.join(ROOT, ".cache/img");
await fs.mkdir(cacheDir, { recursive: true });

// 画像を WebP・長い辺1200pxまで にして出す（同じ画像は前回の結果を使う）
async function putImage(src, dest) {
  const buf = await fs.readFile(src);
  const key = crypto.createHash("sha1").update(buf).digest("hex");
  const cached = path.join(cacheDir, key + ".webp");
  try { await fs.copyFile(cached, dest); return true; } catch {}
  if (sharp) {
    await sharp(buf).rotate().resize({ width: MAX, height: MAX, fit: "inside", withoutEnlargement: true }).webp({ quality: 85 }).toFile(cached);
    await fs.copyFile(cached, dest);
  } else {
    await fs.writeFile(dest, buf);
  }
  return true;
}

// ── 作品を読む ──
const dir = path.join(ROOT, "content/works");
const files = (await fs.readdir(dir).catch(() => [])).filter((f) => f.endsWith(".json"));
const works = [];
for (const f of files) {
  let raw;
  try { raw = JSON.parse(await fs.readFile(path.join(dir, f), "utf8")); } catch (e) { console.warn("読めませんでした:", f, e.message); continue; }
  const code = String(raw.code || "").trim();
  const title = String(raw.title || "").trim() || code;
  const problems = [];
  if (!ok(code, 12)) { console.warn("作品の呼び名が英字ではないので飛ばしました:", f); continue; }
  const charas = [];
  const used = new Map();
  for (const c of Array.isArray(raw.charas) ? raw.charas : []) {
    const cname = String((c && c.name) || "").trim();
    const ccode = String((c && c.code) || "").trim();
    if (ccode && !ok(ccode, 12)) { problems.push(`${cname}：キャラの呼び名は英字の小文字だけにしてください`); continue; }
    const items = [];
    for (const it of Array.isArray(c && c.items) ? c.items : []) {
      const icode = String((it && it.code) || "").trim();
      const name = String((it && it.name) || "").trim() || icode;
      if (!ok(icode, 16)) { problems.push(`${cname}「${name}」：素材の呼び名は英字の小文字だけにしてください`); continue; }
      const file = (ccode ? `${ccode}-` : "") + icode + ".webp";
      const url = `${BASE}/${code}/${file}`;
      if (used.has(file)) { problems.push(`「${used.get(file)}」と「${cname} ${name}」が同じURL（${file}）になっています。呼び名を変えてください`); continue; }
      const img = String((it && it.image) || "").trim().replace(/^\/+/, "");
      let has = false;
      if (img) {
        try {
          await fs.mkdir(path.join(OUT, code), { recursive: true });
          has = await putImage(path.join(ROOT, img), path.join(OUT, code, file));
        } catch (e) { problems.push(`${cname}「${name}」：画像が見つかりません（${img}）`); }
      } else problems.push(`${cname}「${name}」：画像がまだ入っていません`);
      used.set(file, `${cname} ${name}`);
      items.push({ name, code: icode, kind: String((it && it.kind) || "表情"), when: String((it && it.when) || "").trim(), memo: String((it && it.memo) || "").trim(), file, url, has });
    }
    charas.push({ name: cname, code: ccode, items });
  }
  works.push({ title, code, memo: String(raw.memo || "").trim(), charas, problems });
}
works.sort((a, b) => a.title.localeCompare(b.title, "ja"));

// ── 素材ページは https://min-illust.github.io/sozai/ に引っ越しました。ここは転送だけ（画像は旧URL用にそのまま出す） ──
const go = (to) => `<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>移動しました</title><meta http-equiv="refresh" content="0;url=${to}"><a href="${to}">素材のページは移動しました</a>`;
await fs.writeFile(path.join(OUT, "index.html"), go("https://min-illust.github.io/sozai/"));
for (const w of works) { await fs.mkdir(path.join(OUT, w.code), { recursive: true }); await fs.writeFile(path.join(OUT, w.code, "index.html"), go(`https://min-illust.github.io/sozai/${w.code}/`)); }
await fs.mkdir(path.join(OUT, "admin"), { recursive: true });
await fs.writeFile(path.join(OUT, "admin", "index.html"), go("https://min-illust.netlify.app/admin/edit/#/collections/sozai"));
await fs.writeFile(path.join(OUT, "robots.txt"), "User-agent: *\nDisallow: /\n");
await fs.writeFile(path.join(OUT, ".nojekyll"), "");
console.log("転送ページを作りました");
