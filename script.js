/* d0xxx console — renders window.REPORT (built by build-data.js) as a terminal. */
(function () {
  "use strict";

  const R = window.REPORT;
  const out = document.getElementById("out");
  const screenEl = document.getElementById("screen");
  const input = document.getElementById("cmd");
  const CMDS = ["help", "overview", "ls", "open", "search", "stats", "sources", "connections", "contact", "embed", "visits", "banner", "export", "clear", "whoami"];
  const history = [];
  let hPos = 0;
  let skip = false;

  const TOTAL = {
    records: R.subjects.reduce((n, s) => n + s.records, 0),
    groups: R.subjects.reduce((n, s) => n + s.groups.length, 0)
  };

  /* single source of truth for the contact block — sidebar, header, commands */
  const CONTACTS = (() => {
    const c = R.contact || {};
    return [["discord", c.discord], ["telegram", c.telegram], ["telegram", c.telegram2]].filter((p) => p[1]);
  })();

  /* ---------- helpers ---------- */
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const add = (n) => { out.appendChild(n); return n; };
  const line = (text, cls) => add(el("div", "ln" + (cls ? " " + cls : ""), text == null ? "" : text));
  const scroll = () => { screenEl.scrollTop = screenEl.scrollHeight; };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const tick = (ms) => (skip ? sleep(0) : sleep(ms));
  const pad = (s, n) => {
    s = String(s);
    if (s.length > n) return s.slice(0, n - 1) + "…";
    return s + " ".repeat(n - s.length);
  };
  const esc = (s) => String(s);

  /* ---------- field rendering ---------- */
  function fillValue(host, text) {
    String(text).split(" · ").forEach((part, i) => {
      if (i) host.appendChild(el("span", "sep", " · "));
      if (/^https?:\/\/\S+$/.test(part)) {
        const a = el("a", null, part);
        a.href = part;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        host.appendChild(a);
      } else {
        host.appendChild(document.createTextNode(part));
      }
    });
  }

  function renderFields(parent, fields, depth) {
    const LIMIT = 60;
    for (const f of fields) {
      const row = el("div", "fld");
      row.appendChild(el("span", "k", f.k));
      const v = el("span", "v");
      fillValue(v, f.v);
      row.appendChild(v);
      parent.appendChild(row);

      if (f.c && f.c.length) {
        const kids = el("div", "kids");
        renderFields(kids, f.c.slice(0, LIMIT), depth + 1);
        if (f.c.length > LIMIT) {
          const rest = f.c.slice(LIMIT);
          const more = el("button", "more", "… " + rest.length + " more — show all");
          more.type = "button";
          more.onclick = () => { more.remove(); renderFields(kids, rest, depth + 1); scroll(); };
          kids.appendChild(more);
        }
        parent.appendChild(kids);
      }
    }
  }

  function recordNode(r) {
    const d = el("details", "rec");
    let label = r.id ? "Record " + r.id : "Record";
    if (r.meta) label += " · " + r.meta;
    d.appendChild(el("summary", null, label));
    const box = el("div", "rbox");
    renderFields(box, r.fields, 0);
    d.appendChild(box);
    return d;
  }

  function setActive(idx) {
    document.querySelectorAll("#subjects li").forEach((li) => {
      li.classList.toggle("active", Number(li.dataset.idx) === idx);
    });
  }

  /* ---------- subject view ---------- */
  function openSubject(n) {
    const s = R.subjects.find((x) => x.idx === n);
    if (!s) { line("no such subject: " + n, "red"); scroll(); return; }

    setActive(s.idx);
    line("");
    line("═".repeat(72), "rule");
    const head = el("div", "shead");
    head.appendChild(el("div", "s-title", "SUBJECT " + s.idx + "/" + R.subjects.length + "  ·  " + s.type.toUpperCase() + ": " + s.value));
    head.appendChild(el("div", "s-sub", s.records + " records · " + s.sources + " sources · " + s.groups.length + " source groups"));
    const st = el("div", "s-tiles");
    const facts = [
      ["records", s.records],
      ["sources", s.sources],
      ["groups", s.groups.length],
      ["identifiers", s.identifiers.length]
    ];
    for (const [k, v] of facts) {
      const chip = el("span");
      chip.appendChild(el("b", null, k + " "));
      chip.appendChild(document.createTextNode(String(v)));
      st.appendChild(chip);
    }
    head.appendChild(st);
    add(head);

    if (s.identifiers.length) {
      line("identifiers", "amber");
      const box = el("div", "idents");
      for (const it of s.identifiers) {
        const row = el("div", "ident");
        row.appendChild(el("span", "i-label", it.label.toLowerCase() + " (" + it.count + ")"));
        row.appendChild(el("span", "i-raw", it.raw));
        box.appendChild(row);
      }
      add(box);
    }

    line("records by source", "amber");
    s.groups.forEach((g, gi) => {
      const d = el("details", "src");
      if (gi === 0) d.open = true;
      d.appendChild(el("summary", null, g.name + " (" + (g.count || g.records.length) + ")"));
      g.records.forEach((r, ri) => {
        const rec = recordNode(r);
        if (ri === 0) rec.open = true;
        d.appendChild(rec);
      });
      add(d);
    });

    line("");
    line("subject " + s.idx + " loaded — open another with 'open <n>'", "dim");
    scroll();
  }

  /* ---------- search ---------- */
  let index = null;
  function buildIndex() {
    if (index) return index;
    index = [];
    for (const s of R.subjects) {
      for (const it of s.identifiers) {
        const text = it.label + " (" + it.count + "): " + it.raw;
        index.push({ s, where: "S" + s.idx + " identifiers", text, hay: text.toLowerCase() });
      }
      for (const g of s.groups) {
        for (const r of g.records) {
          const parts = [g.name, r.id ? "record " + r.id : "", r.meta];
          const walk = (fs) => {
            for (const f of fs) {
              parts.push(f.k, f.v);
              if (f.c && f.c.length) walk(f.c);
            }
          };
          walk(r.fields);
          const text = parts.filter(Boolean).join(" · ");
          index.push({
            s,
            where: "S" + s.idx + " " + g.name + (r.id ? " #" + r.id : ""),
            text,
            hay: text.toLowerCase()
          });
        }
      }
    }
    return index;
  }

  function snippet(text, needle) {
    const frag = document.createDocumentFragment();
    const i = text.toLowerCase().indexOf(needle);
    if (i < 0) { frag.appendChild(document.createTextNode(text.slice(0, 150)) + (text.length > 150 ? "…" : "")); return frag; }
    const start = Math.max(0, i - 45);
    const end = Math.min(text.length, i + needle.length + 75);
    if (start > 0) frag.appendChild(document.createTextNode("…"));
    frag.appendChild(document.createTextNode(text.slice(start, i)));
    const m = el("mark", null, text.slice(i, i + needle.length));
    frag.appendChild(m);
    frag.appendChild(document.createTextNode(text.slice(i + needle.length, end)));
    if (end < text.length) frag.appendChild(document.createTextNode("…"));
    return frag;
  }

  function cmdSearch(q) {
    if (!q) { line("usage: search <term> — sweeps every record, field and identifier", "dim"); return; }
    const needle = q.toLowerCase();
    const idx = buildIndex();
    const hits = [];
    for (const e of idx) if (e.hay.indexOf(needle) !== -1) hits.push(e);

    line("");
    line(hits.length + " hit(s) for '" + q + "' across " + idx.length + " indexed entries", "amber");
    if (!hits.length) { line("nothing. try a username, email, ip, password or source name.", "dim"); return; }

    const CAP = 40;
    for (const e of hits.slice(0, CAP)) {
      const box = el("div", "hit");
      const where = el("span", "h-where", e.where);
      box.appendChild(where);
      const what = el("span", "h-what");
      what.appendChild(snippet(e.text, needle));
      box.appendChild(what);
      box.onclick = () => openSubject(e.s.idx);
      box.title = "open subject " + e.s.idx;
      add(box);
    }
    if (hits.length > CAP) line("… " + (hits.length - CAP) + " more not shown — narrow the term", "dim");
  }

  /* ---------- commands ---------- */
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
    } else {
      fallbackCopy(text);
    }
  }
  function fallbackCopy(text) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); } catch (e) { /* clipboard blocked — value stays visible */ }
    ta.remove();
  }

  function flash(node, doneText) {
    const prev = node.textContent;
    node.textContent = doneText;
    node.classList.add("ok");
    setTimeout(() => { node.textContent = prev; node.classList.remove("ok"); }, 1200);
  }

  function cmdContact() {
    line("");
    line("contact", "amber");
    line("─".repeat(46), "rule");
    for (const [k, v] of CONTACTS) {
      const n = el("div", "ln contact-row");
      n.appendChild(el("span", "k", pad(k, 12)));
      const val = el("span", "v", v);
      n.appendChild(val);
      n.title = "click to copy";
      n.style.cursor = "pointer";
      n.onclick = () => { copyText(v); flash(val, "copied ✓"); };
      add(n);
    }
    line("");
    line("click a row to copy", "dim");
  }

  function cmdOverview() {
    const biggest = R.subjects.slice().sort((a, b) => b.records - a.records)[0];
    const agg = {};
    for (const s of R.subjects) {
      for (const g of s.groups) {
        if (!agg[g.name]) agg[g.name] = { n: 0, subs: 0 };
        agg[g.name].n += g.count || g.records.length;
        agg[g.name].subs += 1;
      }
    }
    const top = Object.entries(agg).sort((a, b) => b[1].n - a[1].n);

    line("");
    line("═".repeat(72), "rule");
    line("OVERVIEW  ·  " + R.title, "amber");
    line("═".repeat(72), "rule");

    const tiles = el("div", "tiles");
    const tileData = [
      ["subjects", R.subjects.length],
      ["records", TOTAL.records],
      ["sources", top.length],
      ["links", R.connections.length]
    ];
    for (const [label, value] of tileData) {
      const t = el("div", "tile");
      t.appendChild(el("span", "t-val", String(value)));
      t.appendChild(el("span", "t-key", label));
      tiles.appendChild(t);
    }
    add(tiles);

    line("");
    line("subjects", "amber");
    line(pad("#", 3) + pad("type", 11) + pad("value", 40) + pad("rec", 6) + "src");
    line("─".repeat(72), "rule");
    for (const s of R.subjects) {
      const l = line(pad(s.idx, 3) + pad(s.type, 11) + pad(s.value, 40) + pad(s.records, 6) + s.sources);
      l.style.cursor = "pointer";
      l.title = "open subject " + s.idx;
      l.onclick = () => openSubject(s.idx);
    }

    line("");
    line("biggest  S" + biggest.idx + " " + biggest.type + ": " + biggest.value + " — " + biggest.records + " records / " + biggest.sources + " sources", "dim");
    line("sources  " + top.slice(0, 8).map(([k, v]) => k + " " + v.n).join(" · "), "dim");

    line("");
    line("connections (" + R.connections.length + ")", "amber");
    R.connections.forEach((c, i) => {
      const parts = c.split(" ↔ ");
      const n = el("div", "ln");
      n.appendChild(el("span", "dim", pad(String(i + 1).padStart(2, "0"), 4)));
      n.appendChild(el("span", "", parts[0]));
      n.appendChild(el("span", "amber", "  ↔  "));
      n.appendChild(el("span", "", parts[1] || ""));
      add(n);
    });

    line("");
    line("contact", "amber");
    for (const [k, v] of CONTACTS) {
      if (!v) continue;
      const n = el("div", "ln contact-row");
      n.appendChild(el("span", "k", pad(k, 12)));
      n.appendChild(el("span", "v", v));
      n.title = "click to copy";
      n.style.cursor = "pointer";
      n.onclick = () => { copyText(v); flash(n.querySelector(".v"), "copied ✓"); };
      add(n);
    }

    line("");
    line("open <n> for a subject · search <term> to sweep · help for all commands", "dim");
  }

  function cmdEmbed() {
    line("");
    line("share embed", "amber");
    line("─".repeat(46), "rule");

    const card = el("div", "emb");
    const head = el("div", "emb-head");
    const title = el("a", "emb-title", "FULL WEEDHACK LEAK !!");
    title.href = "https://weedhackleak.github.io/";
    title.target = "_blank";
    title.rel = "noopener noreferrer";
    head.appendChild(title);
    card.appendChild(head);

    const desc = el("div", "emb-desc");
    const names = new Set();
    for (const s of R.subjects) for (const g of s.groups) names.add(g.name);
    const stats = el("strong", null, R.subjects.length + " subjects · " + TOTAL.records + " records");
    desc.appendChild(stats);
    desc.appendChild(document.createTextNode(" · " + names.size + " sources"));
    desc.appendChild(el("br"));
    const cta = el("a", null, "OPEN THE LEAK →");
    cta.href = "https://weedhackleak.github.io/";
    cta.target = "_blank";
    cta.rel = "noopener noreferrer";
    desc.appendChild(cta);
    card.appendChild(desc);

    const img = el("img", "emb-img");
    img.src = "og.png";
    img.alt = "FULL WEEDHACK LEAK !!";
    img.loading = "lazy";
    card.appendChild(img);

    const foot = el("div", "emb-foot");
    foot.appendChild(el("span", "emb-dot"));
    foot.appendChild(el("span", null, "by payIoadd & bocco_backup"));
    card.appendChild(foot);

    add(card);
    line("");
    line("og tags are live — paste the url anywhere and the card comes with it", "dim");
  }

  function cmdHelp() {
    line("");
    line("commands", "amber");
    const rows = [
      ["help", "this list"],
      ["overview", "dashboard — totals, subjects, links, contact"],
      ["ls", "every subject in a table"],
      ["open <n|text>", "load a subject and dump its records"],
      ["search <term>", "sweep all records for a term"],
      ["stats", "report totals and top sources"],
      ["sources", "every source with record counts"],
      ["connections", "subject-to-subject links"],
      ["contact", "discord + telegram, click to copy"],
      ["embed", "the share card — title, picture, credits"],
      ["visits", "hit counter — global + this machine"],
      ["banner", "reprint the ascii header"],
      ["export", "download the parsed report as json"],
      ["clear", "wipe the screen"],
      ["whoami", "session identity"]
    ];
    for (const [c, d] of rows) line("  " + pad(c, 18) + d, "");
    line("");
    line("click a subject in the sidebar, or a hit, to jump to it.", "dim");
  }

  function cmdLs() {
    line("");
    line(pad("#", 3) + pad("type", 12) + pad("value", 42) + pad("rec", 6) + "src", "amber");
    line("─".repeat(72), "rule");
    for (const s of R.subjects) {
      const l = line(pad(s.idx, 3) + pad(s.type, 12) + pad(s.value, 42) + pad(s.records, 6) + s.sources);
      l.style.cursor = "pointer";
      l.title = "open subject " + s.idx;
      l.onclick = () => openSubject(s.idx);
    }
    line("");
    line("open <n> loads a subject · search <term> sweeps everything", "dim");
  }

  function cmdOpen(arg) {
    if (!arg) { line("usage: open <n|type|value>", "dim"); return; }
    if (/^\d+$/.test(arg)) { openSubject(Number(arg)); return; }
    const q = arg.toLowerCase();
    const hits = R.subjects.filter((s) => (s.type + " " + s.value).toLowerCase().indexOf(q) !== -1);
    if (hits.length === 1) { openSubject(hits[0].idx); return; }
    if (hits.length > 1) {
      line("ambiguous — " + hits.length + " subjects match:", "amber");
      for (const s of hits) line("  " + s.idx + " · " + s.type + ": " + s.value, "dim");
      return;
    }
    line("no subject matches '" + arg + "'", "red");
  }

  function cmdStats() {
    const agg = {};
    for (const s of R.subjects) {
      for (const g of s.groups) {
        const k = g.name;
        if (!agg[k]) agg[k] = { n: 0, subs: 0 };
        agg[k].n += g.count || g.records.length;
        agg[k].subs += 1;
      }
    }
    const top = Object.entries(agg).sort((a, b) => b[1].n - a[1].n);
    const biggest = R.subjects.slice().sort((a, b) => b.records - a.records)[0];

    line("");
    line("report", "amber");
    line("  title        " + R.title);
    line("  file         d0xxx-owner-weedhack.md");
    for (const s of R.stats) line("  header       " + s);
    line("  subjects     " + R.subjects.length);
    line("  records      " + TOTAL.records);
    line("  source nodes " + TOTAL.groups);
    line("  connections  " + R.connections.length);
    line("  biggest      S" + biggest.idx + " " + biggest.type + ": " + biggest.value + " — " + biggest.records + " records / " + biggest.sources + " sources");
    line("  top sources  " + top.slice(0, 6).map(([k, v]) => k + " " + v.n).join(" · "), "dim");
  }

  function cmdSources() {
    const agg = {};
    for (const s of R.subjects) {
      for (const g of s.groups) {
        if (!agg[g.name]) agg[g.name] = { n: 0, subs: 0 };
        agg[g.name].n += g.count || g.records.length;
        agg[g.name].subs += 1;
      }
    }
    const rows = Object.entries(agg).sort((a, b) => b[1].n - a[1].n);
    line("");
    line(pad("source", 26) + pad("records", 10) + "subjects", "amber");
    line("─".repeat(50), "rule");
    for (const [name, v] of rows) line(pad(name, 26) + pad(v.n, 10) + v.subs);
    line("");
    line(rows.length + " distinct sources", "dim");
  }

  function cmdConnections() {
    line("");
    line("connections (" + R.connections.length + ")", "amber");
    R.connections.forEach((c, i) => {
      const parts = c.split(" ↔ ");
      const n = el("div", "ln");
      n.appendChild(el("span", "dim", pad(String(i + 1).padStart(2, "0"), 4)));
      const a = el("span", "", parts[0]);
      n.appendChild(a);
      n.appendChild(el("span", "amber", "  ↔  "));
      n.appendChild(el("span", "", parts[1] || ""));
      add(n);
    });
    line("");
    line("click a link in the sidebar to open the left side of a pair", "dim");
  }

  function cmdBanner() {
    const pre = add(el("pre", "ascii", ""));
    animateBanner(pre, R.banner.join("\n"));
    line(R.title + " — " + R.stats.join(" · "), "dim");
  }

  function cmdExport() {
    try {
      const blob = new Blob([JSON.stringify(R, null, 1)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "d0xxx-owner-weedhack.json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      line("exported d0xxx-owner-weedhack.json (" + Math.round(blob.size / 1024) + " KB)", "cyan");
    } catch (e) {
      line("export failed: " + e.message, "red");
    }
  }

  function cmdWhoami() {
    line("operator — local session, report mounted read-only", "dim");
  }

  /* ---------- visit counter ---------- */
  const VISIT_API = "https://tallywire.cronpulse.workers.dev/hit/weedhackleak/visits";
  let visitTotal = null;
  let yourCount = 0;

  function bumpLocal() {
    try {
      const n = Number(localStorage.getItem("wh_visits") || 0) + 1;
      localStorage.setItem("wh_visits", String(n));
      return n;
    } catch (e) { return 1; }
  }

  function renderLed(host, n) {
    host.textContent = "";
    host.className = "led";
    const s = String(Math.max(0, n)).padStart(6, "0");
    let leading = true;
    for (const ch of s) {
      const d = el("span", "led-d", ch);
      if (leading && ch === "0") d.classList.add("z");
      else leading = false;
      host.appendChild(d);
    }
  }

  async function bumpVisits() {
    yourCount = bumpLocal();
    const you = document.getElementById("visit-you");
    const led = document.getElementById("visit-led");
    if (you) you.textContent = "this machine: " + yourCount;
    if (!led) return;
    /* paint the cached total immediately so the digits never sit empty */
    let cached = null;
    try { cached = Number(localStorage.getItem("wh_visits_total") || 0) || null; } catch (e0) {}
    if (cached) renderLed(led, cached);
    try {
      const r = await fetch(VISIT_API, { cache: "no-store" });
      const j = await r.json();
      if (!j || typeof j.value !== "number") throw new Error("bad payload");
      visitTotal = j.value;
      renderLed(led, visitTotal);
    } catch (e) {
      /* backend unreachable — shield badge counts instead, cached total shows if it exists */
      if (cached) {
        renderLed(led, cached);
        led.title = "cached — backend unreachable";
        return;
      }
      led.textContent = "";
      const img = el("img", "visit-badge");
      img.src = "https://hits.sh/weedhackleak.github.io.svg?label=visits";
      img.alt = "visits";
      img.onload = () => { try { localStorage.setItem("wh_visits_total", String(Number((img.alt.match(/\d+/) || [0])[0]) || 0)); } catch (e3) {} };
      img.onerror = () => { led.textContent = "--"; led.className = "led led-off"; };
      led.appendChild(img);
    }
    try { if (visitTotal != null) localStorage.setItem("wh_visits_total", String(visitTotal)); } catch (e4) {}
  }

  function cmdVisits() {
    line("");
    line("visits", "amber");
    line("  global        " + (visitTotal == null ? "backend unreachable — badge fallback" : visitTotal));
    line("  this machine  " + yourCount);
    line("  backend       tallywire · /hit/weedhackleak/visits", "dim");
  }

  /* ---------- shell ---------- */
  function echo(text) {
    const n = el("div", "ln");
    n.appendChild(el("span", "dim", "d0xx@ransmware:~$ "));
    n.appendChild(el("span", "", text));
    add(n);
  }

  function run(raw) {
    const text = String(raw || "").trim();
    if (!text) return;
    echo(text);
    const sp = text.split(/\s+/);
    const c = sp[0].toLowerCase();
    const arg = text.slice(sp[0].length).trim();

    switch (c) {
      case "help": case "?": case "commands": cmdHelp(); break;
      case "overview": case "dashboard": case "home": cmdOverview(); break;
      case "ls": case "dir": case "subjects": cmdLs(); break;
      case "open": case "load": case "cat": cmdOpen(arg); break;
      case "search": case "find": case "grep": cmdSearch(arg); break;
      case "stats": case "stat": case "info": cmdStats(); break;
      case "sources": case "source": cmdSources(); break;
      case "connections": case "links": case "link": cmdConnections(); break;
      case "contact": case "cc": case "dm": cmdContact(); break;
      case "embed": case "card": case "og": cmdEmbed(); break;
      case "visits": case "visit": case "hits": cmdVisits(); break;
      case "banner": case "art": cmdBanner(); break;
      case "export": case "dump": case "save": cmdExport(); break;
      case "clear": case "cls": out.innerHTML = ""; break;
      case "whoami": cmdWhoami(); break;
      default: line("command not found: " + c + " — try 'help'", "red");
    }
    scroll();
  }

  function complete() {
    const v = input.value;
    const parts = v.split(/\s+/);
    if (parts.length <= 1) {
      const m = CMDS.filter((x) => x.indexOf(v.toLowerCase()) === 0);
      if (m.length === 1) input.value = m[0] + " ";
      else if (m.length > 1) { echo(v); line(m.join("   "), "dim"); scroll(); }
      return;
    }
    if (/^(open|load|cat)$/i.test(parts[0])) {
      const q = parts.slice(1).join(" ").toLowerCase();
      const m = R.subjects.filter((s) => String(s.idx).indexOf(q) === 0 || s.value.toLowerCase().indexOf(q) === 0);
      if (m.length >= 1) input.value = parts[0] + " " + (m.length === 1 ? m[0].idx : q);
    }
  }

  /* ---------- boot ---------- */
  async function boot() {
    const seq = [
      ["d0xxx console // firmware 6.1", "amber"],
      ["mounting report ............... d0xxx-owner-weedhack.md", "dim"],
      ["parsing markdown .............. ok", "dim"],
      ["indexing ..................... " + TOTAL.records + " records · " + R.subjects.length + " subjects · " + R.connections.length + " links", "dim"],
      ["crisper online. type 'help' for commands.", ""]
    ];
    for (const [t, c] of seq) { line(t, c); await tick(85); }
    await animateBanner(document.getElementById("banner"), R.banner.join("\n"));
    const pre = add(el("pre", "ascii", ""));
    await animateBanner(pre, R.banner.join("\n"));
    await tick(160);
    cmdOverview();
    scroll();
  }

  /* ---------- banner animation ----------
     types the block art in over ~0.65s; any keypress skips to the full art.
     progression is time-based, not frame-based, so a throttled background
     tab still finishes on schedule instead of crawling. */
  function animateBanner(pre, text) {
    pre.classList.add("typing");
    const finish = () => {
      pre.textContent = text;
      pre.classList.remove("typing");
    };
    if (skip) { finish(); return Promise.resolve(); }
    const chars = text.split("");
    const DURATION = 650;
    return new Promise((resolve) => {
      const start = Date.now();
      const step = () => {
        if (skip) { finish(); resolve(); return; }
        const t = Math.min(1, (Date.now() - start) / DURATION);
        pre.textContent = chars.slice(0, Math.ceil(t * chars.length)).join("");
        if (t >= 1) { finish(); resolve(); return; }
        setTimeout(step, 16);
      };
      setTimeout(step, 16);
    });
  }

  /* ---------- wiring ---------- */
  document.getElementById("banner").textContent = "";
  document.getElementById("stats").textContent = R.stats.join("   ·   ");
  document.getElementById("subj-count").textContent = "(" + R.subjects.length + ")";

  /* contact: header line + sidebar rows, click to copy */
  const contactPairs = CONTACTS;

  const hc = document.getElementById("head-contact");
  for (const [k, v] of contactPairs) {
    const chip = el("span", "hc-chip");
    chip.appendChild(el("span", "hc-k", k));
    chip.appendChild(el("span", "hc-v", v));
    chip.title = "click to copy";
    chip.onclick = () => { copyText(v); flash(chip.querySelector(".hc-v"), "copied ✓"); };
    hc.appendChild(chip);
  }

  const cl = document.getElementById("contact");
  for (const [k, v] of contactPairs) {
    const li = el("li");
    li.appendChild(el("span", "c-k", k));
    li.appendChild(el("span", "c-v", v));
    li.title = "click to copy";
    li.onclick = () => { copyText(v); flash(li.querySelector(".c-v"), "copied ✓"); };
    cl.appendChild(li);
  }

  const ul = document.getElementById("subjects");
  for (const s of R.subjects) {
    const li = el("li");
    li.dataset.idx = s.idx;
    li.appendChild(el("span", "s-type", s.idx + " · " + s.type));
    li.appendChild(el("span", "s-val", s.value));
    li.appendChild(el("span", "s-meta", s.records + " rec · " + s.sources + " src"));
    li.onclick = () => { run("open " + s.idx); input.focus(); };
    ul.appendChild(li);
  }

  const lk = document.getElementById("links");
  for (const c of R.connections) {
    const li = el("li", null, c);
    li.style.cursor = "pointer";
    li.title = "open the left side of this pair";
    li.onclick = () => {
      const left = c.split(" ↔ ")[0];
      const hit = R.subjects.find((s) => (s.type + ": " + s.value) === left);
      if (hit) run("open " + hit.idx);
      input.focus();
    };
    lk.appendChild(li);
  }

  document.querySelectorAll(".quick button").forEach((b) => {
    b.onclick = () => { run(b.dataset.cmd); input.focus(); };
  });

  bumpVisits();

  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      const v = input.value;
      if (v.trim()) { history.push(v); hPos = history.length; }
      input.value = "";
      run(v);
    } else if (e.key === "ArrowUp") {
      if (history.length) { e.preventDefault(); hPos = Math.max(0, hPos - 1); input.value = history[hPos] || ""; }
    } else if (e.key === "ArrowDown") {
      if (history.length) { e.preventDefault(); hPos = Math.min(history.length, hPos + 1); input.value = history[hPos] || ""; }
    } else if (e.key === "Tab") {
      e.preventDefault();
      complete();
    } else if (e.key === "l" && e.ctrlKey) {
      out.innerHTML = "";
    }
  });

  screenEl.addEventListener("click", () => input.focus());

  /* first keypress skips the boot/banner animations to their final frame */
  window.addEventListener("keydown", () => { skip = true; }, { once: true });

  boot();
  input.focus();
})();
