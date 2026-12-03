#!/usr/bin/env node
/* Parses the d0xxx-owner-weedhack OSINT markdown report into data.js (window.REPORT).
   Usage: node build-data.js [source.md] [out.js] */
const fs = require("fs");
const path = require("path");

const SRC = process.argv[2] || path.join("C:", "Users", "1COM", "Downloads", "d0xxx-owner-weedhack.md");
const OUT = process.argv[3] || path.join(__dirname, "data.js");

const lines = fs.readFileSync(SRC, "utf8").split(/\r?\n/);
const clean = (s) => s.replace(/\\(.)/g, "$1").replace(/`/g, "").trim();

/* --- block-font banner: column indices per row, rendered with full blocks --- */
const GLYPHS = {
  A: [[1, 2, 3], [0, 4], [0, 1, 2, 3, 4], [0, 4], [0, 4]],
  C: [[1, 2, 3], [0, 4], [0], [0, 4], [1, 2, 3]],
  D: [[0, 1, 2, 3], [0, 4], [0, 4], [0, 4], [0, 1, 2, 3]],
  E: [[0, 1, 2, 3, 4], [0], [0, 1, 2, 3], [0], [0, 1, 2, 3, 4]],
  H: [[0, 4], [0, 4], [0, 1, 2, 3, 4], [0, 4], [0, 4]],
  K: [[0, 3], [0, 2], [0, 1], [0, 2], [0, 3]],
  L: [[0], [0], [0], [0], [0, 1, 2, 3, 4]],
  W: [[0, 3, 6], [0, 3, 6], [1, 3, 4, 6], [2, 4, 5], [2, 5]],
  " ": [[], [], [], [], []]
};

function blockBanner(text) {
  const rows = ["", "", "", "", ""];
  text.split(" ").forEach((word, wi) => {
    if (wi) for (let r = 0; r < 5; r++) rows[r] += "   ";
    for (const ch of word) {
      const g = GLYPHS[ch] || GLYPHS[" "];
      const w = Math.max(1, ...g.map((cols) => (cols.length ? Math.max(...cols) + 1 : 1)));
      for (let r = 0; r < 5; r++) {
        let row = "";
        for (let c = 0; c < w; c++) row += g[r].includes(c) ? "#" : " ";
        rows[r] += row + " ";
      }
    }
  });
  return rows.map((r) => r.replace(/#/g, "\u2588").replace(/\s+$/, ""));
}

const report = {
  banner: blockBanner("WEEDHACK LEAK"),
  contact: { discord: "wp8u.", telegram: "@bocco_backup", telegram2: "payIoadd" },
  title: "",
  stats: [],
  index: [],
  subjects: [],
  connections: []
};

/* --- preamble: skip the source ascii banner, keep h1 + stat bullets --- */
let i = 0;
while (i < lines.length && !lines[i].startsWith("# ")) i++;
report.title = clean((lines[i++] || "").replace(/^#\s*/, ""));

while (i < lines.length && !lines[i].startsWith("#")) {
  const m = lines[i].match(/^-\s+(.*)$/);
  if (m) report.stats.push(clean(m[1]));
  i++;
}

/* --- split the rest into ## sections --- */
const heads = [];
for (let j = i; j < lines.length; j++) if (lines[j].startsWith("## ")) heads.push(j);
heads.push(lines.length);

const splitBy = (arr, marker) => {
  const out = [];
  let cur = null;
  for (const l of arr) {
    if (l.startsWith(marker)) { cur = { head: l.slice(marker.length), lines: [] }; out.push(cur); }
    else if (cur) cur.lines.push(l);
  }
  return out;
};

const parseField = (line) => {
  const indent = (line.match(/^ */)[0] || "").length;
  const body = line.trim().replace(/^-\s*/, "");
  const m = body.match(/^([^:]+):\s*([\s\S]*)$/);
  return { d: Math.floor(indent / 2), k: m ? m[1].trim() : body, v: m ? clean(m[2]) : "", c: [] };
};

const toTree = (fields) => {
  const roots = [];
  const stack = [];
  for (const f of fields) {
    while (stack.length && stack[stack.length - 1].d >= f.d) stack.pop();
    (stack.length ? stack[stack.length - 1].c : roots).push(f);
    stack.push(f);
  }
  return roots;
};

for (let s = 0; s < heads.length - 1; s++) {
  const start = heads[s];
  const heading = lines[start].slice(3);
  const body = lines.slice(start + 1, heads[s + 1]);

  if (heading === "Subjects") {
    for (const l of body) {
      const m = l.match(/^\d+\.\s+(.*)$/);
      if (m) report.index.push(clean(m[1]));
    }
    continue;
  }

  if (heading === "Connections") {
    for (const l of body) {
      const m = l.match(/^-\s+(.*)$/);
      if (m) report.connections.push(clean(m[1]));
    }
    continue;
  }

  const hm = heading.match(/^(\d+)\.\s*(.*)$/);
  if (!hm) continue;

  const rest = hm[2];
  const colon = rest.indexOf(": ");
  const subject = {
    idx: Number(hm[1]),
    type: colon === -1 ? rest : rest.slice(0, colon),
    value: colon === -1 ? "" : rest.slice(colon + 2),
    records: 0,
    sources: 0,
    identifiers: [],
    groups: [],
  };

  const summary = body.find((l) => /^\d+\s+records from\s+\d+\s+sources/.test(l.trim()));
  if (summary) {
    const sm = summary.trim().match(/^(\d+)\s+records from\s+(\d+)\s+sources/);
    subject.records = Number(sm[1]);
    subject.sources = Number(sm[2]);
  }

  for (const sec of splitBy(body, "### ")) {
    if (sec.head.startsWith("Identifiers found")) {
      for (const l of sec.lines) {
        const m = l.match(/^-\s+\*\*(.+?)\s*\((\d+)\):\*\*\s*(.*)$/);
        if (m) subject.identifiers.push({ label: m[1], count: Number(m[2]), raw: clean(m[3]) });
      }
    }

    if (sec.head.startsWith("Records")) {
      for (const g of splitBy(sec.lines, "#### ")) {
        const gm = g.head.match(/^(.*?)\s*\((\d+)\)\s*$/);
        const group = { name: gm ? gm[1] : g.head.trim(), count: gm ? Number(gm[2]) : 0, records: [] };
        let rec = null;

        for (const l of g.lines) {
          if (!l.trim()) continue;
          const rm = l.match(/^\*\*Record\s*(\d+)\*\*(?:\s*·\s*(.*))?$/);
          if (rm) {
            rec = { id: rm[1], meta: rm[2] ? clean(rm[2]) : "", fields: [] };
            group.records.push(rec);
            continue;
          }
          if (/^\s*- /.test(l)) {
            if (!rec) { rec = { id: "", meta: "", fields: [] }; group.records.push(rec); }
            rec.fields.push(parseField(l));
          }
        }

        for (const r of group.records) r.fields = toTree(r.fields);
        subject.groups.push(group);
      }
    }
  }

  report.subjects.push(subject);
}

const totalRecords = report.subjects.reduce((n, s) => n + s.records, 0);
const totalGroups = report.subjects.reduce((n, s) => n + s.groups.length, 0);
fs.writeFileSync(OUT, "window.REPORT=" + JSON.stringify(report) + ";\n", "utf8");

console.log(`subjects: ${report.subjects.length}`);
console.log(`records:  ${totalRecords}`);
console.log(`sources:  ${totalGroups}`);
console.log(`links:    ${report.connections.length}`);
console.log(`wrote     ${OUT} (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB)`);
