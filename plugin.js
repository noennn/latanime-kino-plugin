const BASE = "https://latanime.org";

async function fetchText(pathOrUrl, waitFor) {
  const url = pathOrUrl.startsWith("http") ? pathOrUrl : BASE + pathOrUrl;
  try {
    const r = await kino.fetch(url, { maxBytes: 2000000, headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36", "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8", "Accept-Language": "es-ES,es;q=0.9,en;q=0.8" } });
    if (r.ok) {
      const text = r.text();
      if (!/<title>[^<]*just a moment[^<]*<\/title>/i.test(text)) return text;
    }
  } catch (e) {}
  try {
    if (kino.browser && typeof kino.browser.page === "function") {
      const page = await kino.browser.page(url, { waitFor: waitFor || "", timeoutMs: 12000 });
      if (page && page.html) return page.html;
    }
  } catch (e) {}
  throw kino.error("unavailable", "page read failed");
}

function parseCards(html) {
  const out = [];
  const seen = new Set();
  const blocks = html.match(/<div class="col-md-4[^>]*>([\s\S]*?)<\/a>\s*(?:<\/article>\s*)?<\/div>/g) || [];
  for (const block of blocks) {
    const hrefM = block.match(/href="(https:\/\/latanime\.org\/anime\/[^"]+)"/);
    if (!hrefM) continue;
    const url = hrefM[1];
    const slug = url.split("/").pop();
    if (seen.has(slug)) continue;
    seen.add(slug);
    const titleM = block.match(/<h[23][^>]*>([^<]+)<\/h[23]>/);
    const title = titleM ? titleM[1].trim() : slug;
    const imgM = block.match(/src="(https:\/\/latanime\.org\/thumbs\/[^"]+)"/);
    const poster = imgM ? imgM[1] : undefined;
    const typeM = block.match(/<span class="opacity-75">([^<]+)<\/span>/);
    const typeText = typeM ? typeM[1] : "";
    const kind = /pel[ií]cula/i.test(typeText) ? "movie" : "series";
    const version = /castellano/i.test(slug) ? "Castellano"
      : /redoblaje/i.test(slug) ? "Redoblaje"
      : /latino/i.test(slug) ? "Latino"
      : /sub/i.test(typeText) ? "SUB"
      : (typeText && typeText.length <= 20 ? typeText : "");
    const item = { id: slug, ref: slug, title, poster, kind };
    if (version) item.badges = [version.slice(0, 20)];
    if (kind === "series") item.open = { screen: { route: "anime", args: { slug } } };
    out.push(item);
  }
  return out;
}

export async function search(query) {
  const q = (query && typeof query === "object") ? (query.q || "") : query;
  if (!q || !String(q).trim()) return [];
  const html = await fetchText("/buscar?q=" + encodeURIComponent(q), "anime");
  return parseCards(html);
}

export async function home() {
  const rows = [];
  try {
    const html = await fetchText("/animes", "anime");
    const items = parseCards(html).slice(0, 24);
    if (items.length) rows.push({ id: "animes", title: "Animes", ref: "/animes", items });
  } catch (e) {}
  try {
    const html = await fetchText("/emision", "anime");
    const items = parseCards(html).slice(0, 24);
    if (items.length) rows.push({ id: "emision", title: "En emisión", ref: "/emision", items });
  } catch (e) {}
  return rows;
}

export async function categories() {
  return [
    { id: "animes", title: "Animes", ref: "/animes" },
    { id: "emision", title: "En emisión", ref: "/emision" },
  ];
}

export async function browse(ref, cursor) {
  const base = (typeof ref === "string" && ref) ? ref : "/animes";
  const p = cursor ? Math.max(1, parseInt(cursor)) : 1;
  const url = base + (base.indexOf("?") === -1 ? "?" : "&") + "p=" + p;
  const html = await fetchText(url, "anime");
  const items = parseCards(html);
  let next = null;
  const nums = Array.from(html.matchAll(/[?&]p=(\d+)/g)).map((x) => parseInt(x[1]));
  if (nums.length) {
    const max = Math.max.apply(null, nums);
    if (p < max) next = String(p + 1);
  }
  return { items, next };
}

function relatedVersionItems(html) {
  const out = [];
  const seen = new Set();
  const re = /<a href="https:\/\/latanime\.org\/anime\/([^"]+)" class="badge[^>]*>([\s\S]*?)<\/a>/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    const name = m[2].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    if (!name || seen.has(m[1])) continue;
    seen.add(m[1]);
    out.push({ slug: m[1], name });
    if (out.length >= 8) break;
  }
  return out;
}

function relatedVersions(html) {
  return relatedVersionItems(html).map((v) => v.name);
}

function parseSeriesInfo(html, ref) {
  const titleM = html.match(/<h1[^>]*>([^<]+)<\/h1>/);
  const title = titleM ? titleM[1].trim() : ref;
  const posterM = html.match(/src="(https:\/\/latanime\.org\/thumbs\/imagen\/[^"]+)"/);
  const poster = posterM ? posterM[1] : undefined;
  const versions = relatedVersions(html);
  const overview = versions.length ? "🔗 Versiones relacionadas: " + versions.join(", ") : undefined;
  return { title, poster, overview };
}

function parseServers(html) {
  const out = [];
  const re = /<a class="play-video repro-item cap" data-player="([^"]+)">\s*([^<]+)</g;
  let m;
  while ((m = re.exec(html)) !== null) {
    out.push({ enc: m[1], name: m[2].trim() });
  }
  return out.map((s, i) => ({ id: String(i), enc: s.enc, name: s.name || ("Servidor " + (i + 1)) }));
}

export async function episodes(ref) {
  const html = await fetchText("/anime/" + encodeURIComponent(ref), "episodio-");
  const series = parseSeriesInfo(html, ref);
  const nums = Array.from(new Set((html.match(/episodio-(\d+)/g) || []).map((x) => x.split("-").pop())));
  const episodes = nums
    .map((n) => parseInt(n))
    .filter((n) => !isNaN(n))
    .sort((a, b) => a - b)
    .map((n) => ({
      season: 1,
      number: n,
      ref: BASE + "/ver/" + ref + "-episodio-" + n,
      title: "Capítulo " + n,
    }));
  return { series, episodes };
}

export async function details(ref) {
  const slug = String(ref || "").replace(/^https?:\/\/latanime\.org\/anime\//, "").replace(/^\//, "").split("/")[0];
  const html = await fetchText("/anime/" + encodeURIComponent(slug), "episodio-");
  const info = parseSeriesInfo(html, slug);
  const out = { title: info.title, poster: info.poster };
  if (info.overview) out.overview = info.overview;
  try {
    const meta = await kino.meta({ type: "series", title: info.title });
    if (meta && meta.ids) {
      const ids = {};
      for (const k of ["tmdb", "imdb", "mal", "anilist", "kitsu"]) {
        if (meta.ids[k] !== undefined && meta.ids[k] !== null && meta.ids[k] !== "") ids[k] = meta.ids[k];
      }
      if (Object.keys(ids).length) out.ids = ids;
    }
    if (meta && Array.isArray(meta.cast) && meta.cast.length && !info.overview) {
      const names = meta.cast.map((c) => c && c.name).filter(Boolean).slice(0, 5);
      if (names.length) out.overview = "⭐ " + names.join(", ");
    }
  } catch (e) {}
  return out;
}

export async function screen({ route, args } = {}) {
  const p = (route && route.params) || {};
  const slug =
    p.slug || p.ref ||
    (p.args && (p.args.slug || p.args.ref)) ||
    (args && (args.slug || args.ref)) ||
    ((route && route.args && (route.args.slug || route.args.ref)) || "") || "";
  const html = await fetchText("/anime/" + encodeURIComponent(slug), "episodio-").catch(() => "");
  const fallbackTitle = slug ? slug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) : "Latanime";
  const info = html ? parseSeriesInfo(html, slug) : { title: fallbackTitle, poster: undefined, overview: undefined };
  const versions = html ? relatedVersionItems(html) : [];
  const children = [{ type: "Text", text: info.title, style: "h1" }];
  if (info.poster) children.push({ type: "Image", url: info.poster, width: 200, height: 320, borderRadius: "small" });
  children.push({
    type: "Button",
    label: "▶ Ver episodios",
    variant: "primary",
    onTap: { go: { title: { ref: slug, kind: "series", id: slug, title: info.title } } },
  });
  if (info.overview) children.push({ type: "Text", text: info.overview });
  if (versions.length) {
    const railItems = [];
    for (const v of versions.slice(0, 4)) {
      let poster = "";
      try {
        const vh = await fetchText("/anime/" + encodeURIComponent(v.slug), "episodio-");
        const pm = vh.match(/src="(https:\/\/latanime\.org\/thumbs\/imagen\/[^"]+)"/);
        if (pm) poster = pm[1];
      } catch (e) {}
      railItems.push({
        id: v.slug,
        ref: v.slug,
        title: v.name,
        kind: "series",
        poster: poster || undefined,
        open: { screen: { route: "anime", args: { slug: v.slug } } },
      });
    }
    children.push({ type: "titleRail", title: "Franquicia · Versiones", items: railItems });
  }
  return { type: "SingleChildScrollView", children: [{ type: "Column", padding: 16, gap: 12, children }] };
}

export async function screenEvent() {
  return null;
}

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
const CAPTURE_MATCH = "m3u8|mpd|mp4|master\\.txt|videoplayback|/hls/|\\.ts(?:[?#]|$)";

function unpack(p, a, c, k) {
  while (c--) {
    if (k[c]) {
      p = p.replace(new RegExp("\\b" + c.toString(a) + "\\b", "g"), k[c]);
    }
  }
  return p;
}

async function fetchEmbed(url) {
  const r = await kino.fetch(url, { maxBytes: 2000000, headers: { "User-Agent": UA, "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8", "Accept-Language": "es-ES,es;q=0.9,en;q=0.8" } });
  if (!r.ok) throw kino.error("unavailable", "embed http " + r.status);
  return r.text();
}

function rot13(s) {
  return s.replace(/[a-zA-Z]/g, (c) => {
    const o = c.charCodeAt(0);
    const b = o <= 90 ? 65 : 97;
    return String.fromCharCode(((o - b + 13) % 26) + b);
  });
}

function b64utf8(s) {
  const bin = atob(s);
  try { return decodeURIComponent(escape(bin)); } catch (e) { return bin; }
}

function voeDecode(raw) {
  let obf = raw;
  try {
    const d = JSON.parse(raw);
    if (Array.isArray(d) && typeof d[0] === "string") obf = d[0];
    else return d;
  } catch (e) {}
  let s = rot13(obf);
  const pats = ["@$", "^^", "~@", "%?", "*~", "!!", "#&"];
  for (const p of pats) s = s.split(p).join("");
  s = b64utf8(s);
  s = Array.from(s).map((c) => String.fromCharCode(c.charCodeAt(0) - 3)).join("");
  s = s.split("").reverse().join("");
  s = b64utf8(s);
  try { return JSON.parse(s); } catch (e) { return s; }
}

async function voeExtract(embedUrl) {
  let html = await fetchEmbed(embedUrl);
  const redir = html.match(/window\.location(?:\.href)?\s*=\s*["']([^"']+)["']/i) || html.match(/window\.location\.replace\(\s*["']([^"']+)["']/i);
  if (redir) {
    let target = redir[1];
    if (target.indexOf("//") === 0) target = "https:" + target;
    if (target.indexOf("http") !== 0) target = "https://voe.sx/" + target.replace(/^\/+/, "");
    html = await fetchEmbed(target);
  }
  let raw = null;
  const m = html.match(/<script[^>]*type="application\/json"[^>]*>([\s\S]*?)<\/script>/i);
  if (m) raw = m[1].trim();
  else {
    const m2 = html.match(/\["([^"]{40,})"\]/);
    if (m2) raw = '["' + m2[1] + '"]';
  }
  if (!raw) return null;
  const data = voeDecode(raw);
  if (data && typeof data === "object") {
    const u = data.source || data.direct_access_url || (data.sources && data.sources[0] && data.sources[0].url);
    if (u) return { url: u, headers: { "Referer": embedUrl, "User-Agent": UA } };
  }
  return null;
}

async function directExtract(name, embedUrl) {
  const n = (name || "").toLowerCase();
  if (n.indexOf("voe") !== -1) return await voeExtract(embedUrl);
  if (n.indexOf("mp4upload") !== -1) {
    const html = await fetchEmbed(embedUrl);
    const og = html.match(/property="og:video"\s+content="([^"]+)"/i);
    if (og && /^https?:\/\/[^/"'\s]+\/[^"'\s]*\.mp4/i.test(og[1])) {
      return { url: og[1], headers: { "Referer": "https://www.mp4upload.com/", "User-Agent": UA }, mime: "video/mp4" };
    }
    const m = html.match(/https?:\/\/[^"'<>\\\s/]+\/[^"'<>\\\s]*?\.mp4(?:\?[^"'<>\\\s]*)?/i);
    if (m) return { url: m[0], headers: { "Referer": "https://www.mp4upload.com/", "User-Agent": UA }, mime: "video/mp4" };
  }
  if (n.indexOf("puj") !== -1 || /mojon\.latanime\.org/i.test(embedUrl)) {
    const html = await fetchEmbed(embedUrl);
    const srcM = html.match(/<source[^>]+src="([^"]+)"/i) || html.match(/https?:\/\/[^"'<>\\\s]+\.mp4(?:\?[^"'<>\\\s]*)?/i);
    if (srcM) {
      const u = srcM[1] || srcM[0];
      return { url: u, headers: { "Referer": BASE + "/", "User-Agent": UA }, mime: "video/mp4" };
    }
  }
  if (n.indexOf("mixdrop") !== -1) {
    const html = await fetchEmbed(embedUrl);
    const packed = html.match(/\}\('([^']*)',(\d+),(\d+),'([^']*)'\.split\('\|'\)/);
    if (packed) {
      const out = unpack(packed[1], parseInt(packed[2]), parseInt(packed[3]), packed[4].split("|"));
      const w = out.match(/MDCore\.wurl="([^"]+)"/);
      if (w) {
        let u = w[1];
        if (u.indexOf("//") === 0) u = "https:" + u;
        return { url: u, headers: { "Referer": "https://mixdrop.top/", "User-Agent": UA } };
      }
    }
  }
  if (n.indexOf("byse") === -1 && n.indexOf("filemoon") === -1) {
    try {
      const html = await fetchEmbed(embedUrl);
      const srcM = html.match(/<source[^>]+src="([^"]+)"/i);
      const cand = srcM ? srcM[1] : null;
      const mp4 = cand && /\.mp4($|\?)/i.test(cand) ? cand : (html.match(/https?:\/\/[^"'<>\\\s]+\.mp4(?:\?[^"'<>\\\s]*)?/i) || [])[0];
      if (mp4) return { url: mp4, headers: { "Referer": embedUrl, "User-Agent": UA }, mime: "video/mp4" };
      const hls = html.match(/https?:\/\/[^"'<>\\\s]+(?:\.m3u8|master\.txt)(?:\?[^"'<>\\\s]*)?/i);
      if (hls) return { url: hls[0], headers: { "Referer": embedUrl, "User-Agent": UA }, mime: "application/x-mpegURL" };
    } catch (e) {}
  }
  return null;
}

function mediaScore(item) {
  const u = ((item && item.url) || "").toLowerCase();
  if (u.indexOf("master.m3u8") !== -1) return 0;
  if (u.indexOf(".m3u8") !== -1) return 1;
  if (u.indexOf(".mpd") !== -1) return 2;
  if (u.indexOf("master.txt") !== -1 || u.indexOf("videoplayback") !== -1 || u.indexOf("/hls/") !== -1) return 3;
  if (u.indexOf(".mp4") !== -1) return 4;
  if (u.indexOf(".ts") !== -1) return 5;
  return 6;
}

function mediaStream(page) {
  const media = (page && page.media) ? page.media : [];
  if (!media.length) throw kino.error("timeout", "no media");
  const first = media.slice().sort((a, b) => mediaScore(a) - mediaScore(b))[0];
  const stream = { url: first.url, headers: first.headers || {} };
  if (first.mime) stream.mime = first.mime;
  if (page.subtitles && page.subtitles.length) {
    stream.subtitles = page.subtitles.map((s) => ({ url: s.url, lang: "es" }));
  }
  return stream;
}

async function resolveServer(srv) {
  let embedUrl = "";
  try { embedUrl = atob(srv.enc); } catch (e) {}
  if (embedUrl) {
    try {
      const direct = await directExtract(srv.name, embedUrl);
      if (direct) return direct;
    } catch (e) {}
  }
  const reproductorUrl = BASE + "/reproductor?url=" + srv.enc;
  if (embedUrl) {
    try {
      return mediaStream(await kino.browser.capture(embedUrl, { timeoutMs: 25000, match: CAPTURE_MATCH, headers: { "Referer": reproductorUrl } }));
    } catch (e) {
      if (e.code !== "blocked" && e.code !== "unavailable") throw e;
    }
  }
  return mediaStream(await kino.browser.capture(reproductorUrl, { timeoutMs: 25000, match: CAPTURE_MATCH }));
}

export async function resolve(ref) {
  let chosen = null;
  let episodeUrl = ref;
  if (typeof ref === "string" && ref.indexOf("|") !== -1) {
    const idx = ref.indexOf("|");
    episodeUrl = ref.slice(0, idx);
    chosen = ref.slice(idx + 1);
  }
  if (typeof episodeUrl === "string" && !episodeUrl.startsWith("http")) {
    const epData = await episodes(episodeUrl);
    const eps = (epData && epData.episodes) ? epData.episodes : [];
    if (!eps.length) throw kino.error("unavailable", "no episodes");
    episodeUrl = eps[0].ref;
  }

  const html = await fetchText(episodeUrl, "play-video");
  const servers = parseServers(html);
  if (!servers.length) throw kino.error("unavailable", "no servers");

  if (chosen !== null) {
    const srv = servers[parseInt(chosen)] || servers[0];
    return await resolveServer(srv);
  }

  const priority = (s) => {
    const n = (s.name || "").toLowerCase();
    if (n.indexOf("byse") !== -1) return 0;
    if (n.indexOf("mp4upload") !== -1) return 1;
    if (n.indexOf("mixdrop") !== -1) return 2;
    if (n.indexOf("voe") !== -1) return 3;
    if (n.indexOf("hexload") !== -1) return 4;
    if (n.indexOf("savefiles") !== -1) return 5;
    if (n.indexOf("dsvplay") !== -1) return 6;
    if (n.indexOf("mega") !== -1) return 7;
    return 8;
  };
  const ordered = servers.slice().sort((a, b) => priority(a) - priority(b));

  for (let i = 0; i < ordered.length; i++) {
    try {
      const stream = await resolveServer(ordered[i]);
      const alternatives = servers
        .filter((s) => s.id !== ordered[i].id)
        .slice(0, 8)
        .map((s) => ({ label: s.name, ref: episodeUrl + "|" + s.id }));
      const ret = {
        url: stream.url,
        headers: stream.headers,
        label: ordered[i].name,
        alternatives,
      };
      if (stream.mime) ret.mime = stream.mime;
      if (stream.subtitles) ret.subtitles = stream.subtitles;
      return ret;
    } catch (e) {
      if (e.code === "blocked" || e.code === "timeout" || e.code === "unavailable") continue;
      throw e;
    }
  }
  throw kino.error("unavailable", "no server answered");
}
