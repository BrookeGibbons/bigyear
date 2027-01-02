"use strict";
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const AU = {"AU-ACT":"Australian Capital Territory","AU-NSW":"New South Wales","AU-NT":"Northern Territory","AU-QLD":"Queensland","AU-SA":"South Australia","AU-TAS":"Tasmania","AU-VIC":"Victoria","AU-WA":"Western Australia"};
const MON = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const DAY = 864e5, num = d => Date.parse(d + "T00:00Z") / DAY;
const iso = n => new Date(n * DAY).toISOString().slice(0, 10);
const nice = d => `${+d.slice(8)} ${MON[+d.slice(5, 7) - 1]}`;
const plural = (n, one, many = one + "s") => `${n.toLocaleString("en-AU")} ${n === 1 ? one : many}`;
const andList = a => a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1];
let D, S = {view: "board", region: "", org: "", who: "", metric: "species", show: "all", sort: "tax", find: "", open: "", col: "species"}, map, dots, mapKey, V;

const demo = /[?&]demo\b/.test(location.search) || window.DEMO;
(window.DATA ? Promise.resolve(window.DATA) : fetch(demo ? "demo.json" : "data.json", {cache: "no-cache"}).then(r => { if (!r.ok) throw r.status; return r.json(); }))
  .then(start).catch(e => { console.error(e); $("#lead").textContent = "The sightings file couldn’t be loaded. Check that the “Update leaderboard” action has finished on GitHub, then reload."; });

function start(d) {
  D = d; D.byId = Object.fromEntries(D.people.map(p => [p.id, p]));
  D.orgs = [...new Set(D.people.map(p => p.org).filter(Boolean))];
  // First names where they're unique, otherwise first name and initial.
  const firsts = D.people.map(p => p.name.split(" ")[0]);
  D.people.forEach((p, i) => p.short = firsts.filter(f => f === firsts[i]).length > 1 ? p.name.split(" ").slice(0, 2).map((w, j) => j ? w[0] : w).join(" ") : firsts[i]);
  document.title = $("#title").textContent = D.title;
  $("#demo").hidden = !demo;
  const h = new URLSearchParams(location.hash.slice(1));
  for (const k of ["view", "region", "org", "who"]) if (h.get(k)) S[k] = h.get(k);
  const inUse = new Set(D.summary.flatMap(c => [c.c, c.r]));
  const countries = [...inUse].filter(r => r && !r.includes("-") && r !== "AU").sort((a, b) => name(a).localeCompare(name(b)));
  const opt = (v, t) => `<option value="${esc(v)}">${esc(t)}</option>`;
  const other = [...inUse].filter(r => r && r.includes("-") && !r.startsWith("AU-")).sort();
  $("#region").innerHTML = opt("", "Other places") + `<optgroup label="Australia">${Object.keys(AU).filter(r => r !== "AU-WA").map(r => opt(r, name(r))).join("")}</optgroup>` +
    (countries.length ? `<optgroup label="Countries">${countries.map(r => opt(r, name(r))).join("")}</optgroup>` : "") +
    (other.length ? `<optgroup label="States and provinces overseas">${other.map(r => opt(r, `${name(r)}, ${name(r.split("-")[0])}`)).join("")}</optgroup>` : "");
  $("#org").innerHTML = opt("", "All organisations") + D.orgs.map(o => opt(o, o)).join("");
  $("#who").innerHTML = opt("", "Highlight someone") + D.people.filter(p => p.joined).map(p => opt(p.id, p.name)).join("");
  if (S.region && ![...$("#region").options].some(o => o.value === S.region) && !["AU", "AU-WA"].includes(S.region)) S.region = "";
  if (!D.orgs.includes(S.org)) S.org = ""; if (!D.byId[S.who]) S.who = "";
  seg("#quick", [["", "World"], ["AU", "Australia"], ["AU-WA", "WA"]], "region");
  seg("#metric", [["species", "Species"], ["lists", "Checklists"]], "metric");
  if (!document.getElementById("v-" + S.view)) S.view = "board";
  $("#tabs").onclick = e => { const b = e.target.closest("button"); if (b) { set({view: b.dataset.v}); const y = $("main").getBoundingClientRect().top + scrollY - 60; if (scrollY > y) scrollTo(0, y); } };
  for (const k of ["region", "org", "who", "show", "sort"]) $("#" + k).onchange = e => set({[k]: e.target.value});
  $("#find").oninput = e => { S.find = e.target.value; matrix(); };
  $("#me").innerHTML = opt("", "Who are you?") + D.people.filter(p => p.joined).sort((a, b) => a.name.localeCompare(b.name)).map(p => opt(p.id, p.name)).join("");
  $("#yearlist").href = `https://ebird.org/lifelist?r=world&time=year&year=${D.season}`;
  $("#yearlist").textContent = `your ${D.season} year list`;
  $("#me").onchange = check; $("#file").onchange = async e => { const f = e.target.files[0]; if (!f) return; myFile = await f.text(); e.target.value = ""; check(); };
  let w = innerWidth; addEventListener("resize", () => { if (innerWidth !== w) { w = innerWidth; if (S.view === "race") race(); } });
  render();
}
function seg(sel, items, key) {
  $(sel).innerHTML = items.map(([v, t]) => `<button type="button" data-v="${v}">${t}</button>`).join("");
  $(sel).onclick = e => { const b = e.target.closest("button"); if (b) set({[key]: b.dataset.v}); };
}
function set(o) {
  Object.assign(S, o);
  const h = new URLSearchParams(); for (const k of ["view", "region", "org", "who"]) if (S[k] && S[k] !== "board") h.set(k, S[k]);
  try { history.replaceState(null, "", "#" + h); } catch {}
  render();
}
const name = r => r === "AU" ? "Australia" : AU[r] || D.regions[r] || r;
const colour = org => { const i = D.orgs.indexOf(org); return i < 0 || i > 3 ? "var(--o0)" : `var(--o${i + 1})`; };
const inRegion = c => !S.region || c.c === S.region || c.r === S.region;

/* Work out everything for the chosen region. */
function compute() {
  const per = {};
  for (const p of D.people) per[p.id] = {p, first: new Map(), days: new Map(), lists: 0, full: 0, hrs: 0, km: 0, sum: 0, big: [0, ""]};
  for (const g of D.summary) {
    const s = per[g.p]; if (!s || !inRegion(g)) continue;
    for (const k of ["lists", "full", "hrs", "km", "sum"]) s[k] += g[k];
    if (g.big[0] > s.big[0]) s.big = g.big;
    for (const [d, n] of Object.entries(g.days)) s.days.set(d, (s.days.get(d) || 0) + n);
    for (const [b, d] of Object.entries(g.first)) if (!s.first.has(b) || d < s.first.get(b)) s.first.set(b, d);
  }
  const all = Object.values(per), last = Math.max(num(`${D.season}-01-01`), num(D.scannedTo || `${D.season}-01-01`));
  for (const s of all) {
    s.n = s.first.size; s.reached = [...s.first.values()].reduce((m, d) => d > m ? d : m, "");
    const ds = [...s.days.keys()].map(num).sort((a, b) => a - b); let run = 0; s.streak = 0;
    ds.forEach((d, i) => { run = i && d === ds[i - 1] + 1 ? run + 1 : 1; s.streak = Math.max(s.streak, run); });
    s.now = ds.length && last - ds[ds.length - 1] <= 1 ? run : 0;
  }
  const seenBy = new Map();
  for (const s of all) for (const [b, c] of s.first) { if (!seenBy.has(b)) seenBy.set(b, []); seenBy.get(b).push([s.p.id, c]); }
  for (const s of all) s.only = [...s.first.keys()].filter(b => seenBy.get(b).length === 1).length;
  const shown = all.filter(s => !S.org || s.p.org === S.org);
  const ranked = shown.filter(s => s.lists).sort((a, b) => b.n - a.n || a.reached.localeCompare(b.reached) || a.p.name.localeCompare(b.p.name));
  ranked.forEach((s, i) => s.rank = i && ranked[i - 1].n === s.n ? ranked[i - 1].rank : i + 1);
  // Everyone else on eBird is listed on zero, tied for last.
  const zero = shown.filter(s => s.p.joined && !s.lists).sort((a, b) => a.p.name.localeCompare(b.p.name));
  const tied = ranked.find(s => !s.n); zero.forEach(s => s.rank = tied ? tied.rank : ranked.length + 1);
  const listed = [...ranked, ...zero];
  const d0 = num(`${D.season}-01-01`), e = new Date(last * DAY), d1 = Date.UTC(e.getUTCFullYear(), e.getUTCMonth() + 1, 1) / DAY;
  V = {all, shown, ranked, listed, seenBy, d0, d1, last};
}
function render() {
  compute();
  for (const [s, k] of [["#quick", "region"], ["#metric", "metric"]]) document.querySelectorAll(s + " button").forEach(b => b.setAttribute("aria-pressed", b.dataset.v === S[k]));
  $("#region").value = ["", "AU", "AU-WA"].includes(S.region) ? "" : S.region; $("#org").value = S.org; $("#who").value = S.who;
  document.body.dataset.view = S.view;
  for (const v of document.querySelectorAll(".view")) v.hidden = v.id !== "v-" + S.view;
  document.querySelectorAll("#tabs button").forEach(b => b.dataset.v === S.view ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"));
  lead();
  ({board() { board(); latest(); }, race() { teams(); race(); numbers(); }, birds() { showOptions(); matrix(); }, map: places, check, trips: tripsTab})[S.view]();
  fresh();
}
const where = () => S.region ? (S.region === "AU-ACT" || S.region === "AU-NT" ? "the " : "") + name(S.region) : "the world";
function lead() {
  $("#lead").hidden = true;  // only used for loading and error messages
  $("#board-h").textContent = S.region ? `Leaderboard for ${where()}` : "Leaderboard";
}
const months = () => { const a = []; for (let m = 0; m < 12; m++) { const d = Date.UTC(D.season, m, 1) / DAY; if (d < V.d1) a.push([d, MON[m]]); } return a; };
const profile = p => /^https:\/\/ebird\.org\/profile\/[\w=\/-]+$/.test(p.profile || "") ? p.profile : "";
// A bird's name, linked to its eBird page. The example data has no real species codes, so it links to Explore.
const bird = b => `<a class="bird" href="https://ebird.org/${demo ? "explore" : "species/" + encodeURIComponent(b)}" target="_blank" rel="noopener">${esc(D.species[b].n)}</a>`;
const thumb = b => { const p = D.species[b].ph, n = esc(D.species[b].n); return p ? `<button type="button" class="th" data-b="${esc(b)}" aria-label="Photo of ${n}"><img src="${esc(p.u)}" width="42" height="42" loading="lazy" alt=""></button>` : ""; };
const thumbs = list => { const t = list.map(thumb).join(""); return t ? `<div class="ths">${t}</div>` : ""; };
function showPhoto(b) {
  const sp = D.species[b], p = sp.ph, seen = (V.seenBy.get(b) || []).map(([id, d]) => [D.byId[id].short, d]).sort((x, y) => x[1].localeCompare(y[1]));
  $("#photo-body").innerHTML = `<img src="${esc(p.u.replace("/square.", "/medium."))}" alt="${esc(sp.n)}"><h2 id="photo-h">${esc(sp.n)}</h2><p class="sci">${esc(sp.s)}</p>
    ${seen.length ? `<p>Seen by ${andList(seen.map(([n, d]) => `${esc(n)} (${nice(d)})`))}.</p>` : ""}
    <a class="pill solid" href="https://ebird.org/species/${encodeURIComponent(b)}" target="_blank" rel="noopener">See it on eBird</a>
    <p class="note">Photo: <a href="https://www.inaturalist.org/photos/${Number(p.id)}" target="_blank" rel="noopener">${esc(p.by)}</a>, via iNaturalist</p>`;
  $("#photo").showModal();
}
document.addEventListener("click", e => { const t = e.target.closest(".th"); if (t) showPhoto(t.dataset.b); });
$("#photo").onclick = e => { if (e.target.id === "photo") e.target.close(); };
const ini = p => p.name.split(" ").map(w => w[0]).slice(0, 2).join("");
function board() {
  const r = V.listed, span = V.d1 - V.d0;
  $("#rows").innerHTML = r.length ? r.map(s => {
    const per = {}; for (const d of s.first.values()) per[d] = (per[d] || 0) + 1;
    // One line per species, on the day it was first seen. Big days read as solid blocks.
    const ticks = Object.entries(per).map(([d, n]) => Array.from({length: n}, (_, i) => `M${((num(d) - V.d0 + (i + .5) / n) / span * 1000).toFixed(1)} 0V40`).join("")).join("");
    const open = S.open === s.p.id, url = profile(s.p), nm = esc(s.p.name);
    return `<div class="p${s.rank === 1 && s.n ? " first" : ""}"><div class="row" data-p="${s.p.id}">
      <span class="rank">${s.rank}</span><span class="av${D.orgs.indexOf(s.p.org) === 2 ? " dk" : ""}" style="background:${colour(s.p.org)}" aria-hidden="true">${esc(ini(s.p))}</span>
      <span class="nm"><b>${url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${nm}</a>` : nm}</b><small>${esc([s.p.org, r[0].n > s.n ? `${r[0].n - s.n} behind` : ""].filter(Boolean).join(", "))}</small></span>
      <svg class="strip" viewBox="0 0 1000 40" preserveAspectRatio="none" role="img" aria-label="When ${nm} first saw each species"><path d="${ticks}" stroke="${colour(s.p.org)}" stroke-width="1.4" vector-effect="non-scaling-stroke"/></svg>
      <span class="total">${s.n}</span><button type="button" class="more" aria-expanded="${open}" aria-label="Stats for ${nm}"><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></button></div>${open ? detail(s) : ""}</div>`;
  }).join("") : `<p class="empty">${D.summary.length ? "No checklists here yet. Try another region or organisation." : "The leaderboard fills in once the first checklists are collected."}</p>`;
  $("#rows").onclick = e => { const b = e.target.closest(".row"); if (!b || e.target.closest("a")) return; const id = b.dataset.p; S.open = S.open === id ? "" : id; board(); document.querySelector(`.row[data-p="${CSS.escape(id)}"] .more`).focus({preventScroll: true}); };
  const out = V.shown.filter(s => !s.p.joined).map(s => s.p.name);
  $("#waiting").textContent = ["The lines show when each new species was added. eBird takes about an hour to release new checklists. Birds saved only in Merlin don’t count, so log them in eBird.", out.length && `Waiting on eBird names for ${andList(out)}.`].filter(Boolean).join(" ");
}
function detail(s) {
  const newest = [...s.first].sort((a, b) => b[1].localeCompare(a[1])).slice(0, 6).map(([b]) => b);
  const f = [["checklists", s.lists], ["days out", s.days.size], ["current streak", plural(s.now, "day")], ["longest streak", plural(s.streak, "day")], ["hours birding", Math.round(s.hrs)], ["kilometres", Math.round(s.km)], ["birds only they have", s.only]];
  return `<div class="detail"><dl class="facts">${f.map(([t, v]) => `<div><dt>${t}</dt><dd>${v}</dd></div>`).join("")}</dl>
  <p>Newest birds: ${newest.map(bird).join(", ") || "none yet"}.</p>${thumbs(newest)}<p>Biggest checklist: ${plural(s.big[0], "species", "species")}${s.big[1] ? " on " + nice(s.big[1]) : ""}.</p>${profile(s.p) ? `<a class="pill" href="${esc(profile(s.p))}" target="_blank" rel="noopener">${esc(s.p.short)}’s eBird profile</a>` : ""}</div>`;
}
function teams() {
  const t = D.orgs.filter(o => !S.org || o === S.org).map(o => { const m = V.all.filter(s => s.p.org === o && s.lists); return {o, m: m.length, n: new Set(m.flatMap(s => [...s.first.keys()])).size, avg: m.length ? m.reduce((a, s) => a + s.n, 0) / m.length : 0}; }).sort((a, b) => b.n - a.n);
  const max = Math.max(1, ...t.map(x => x.n));
  $("#teamrows").innerHTML = t.map(x => `<div class="team"><b class="t">${esc(x.o)}</b><div class="barw"><div class="fill" style="width:${x.n / max * 82}%;background:${colour(x.o)}"></div><b>${x.n}</b></div>
    <span class="soft">${x.m ? `${plural(x.m, "birder")}, averaging ${Math.round(x.avg)} each` : "No checklists here yet"}</span></div>`).join("");
}
function race() {
  const el = $("#chart"), r = V.ranked;
  $("#legend").innerHTML = [...new Set(r.map(s => s.p.org))].map(o => `<span><i class="dot" style="background:${colour(o)}"></i>${esc(o || "No organisation")}</span>`).join("");
  if (!r.length) { el.innerHTML = `<p class="empty">The race starts with the first checklist.</p>`; return; }
  const W = el.clientWidth || 900, H = Math.max(360, r.length * 19 + 60), L = 38, R = W < 500 ? 92 : 112, T = 12, B = 28, days = V.last - V.d0 + 1;
  const series = r.map(s => { const a = new Array(days).fill(0); const add = (d, n) => { const i = num(d) - V.d0; if (i < days) a[i] += n; };
    S.metric === "species" ? s.first.forEach(d => add(d, 1)) : s.days.forEach((n, d) => add(d, n));
    for (let i = 1; i < days; i++) a[i] += a[i - 1]; return {s, a, end: a[days - 1]}; }).sort((a, b) => b.end - a.end);
  const top = Math.max(1, series[0].end), step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].find(x => top / x <= 5) || 2000, ymax = Math.ceil(top / step) * step;
  const x = i => L + i / days * (W - L - R), y = v => H - B - v / ymax * (H - T - B);
  let g = ""; for (let v = 0; v <= ymax; v += step) g += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--grid)"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
  for (const [d, m] of months()) if (d - V.d0 < days) g += `<text x="${x(d - V.d0)}" y="${H - 6}">${m}</text>`;
  const ly = series.map(q => y(q.end)); for (let i = 1; i < ly.length; i++) ly[i] = Math.max(ly[i], ly[i - 1] + 17);
  const over = ly[ly.length - 1] - (H - B); if (over > 0) { ly[ly.length - 1] -= over; for (let i = ly.length - 2; i >= 0; i--) ly[i] = Math.min(ly[i], ly[i + 1] - 17); }
  series.forEach((q, i) => { const hi = S.who === q.s.p.id, dim = S.who && !hi && r.includes(r.find(s => s.p.id === S.who));
    let p = `M${x(0)} ${y(0)}`; q.a.forEach((v, j) => p += `V${y(v).toFixed(1)}H${x(j + 1).toFixed(1)}`);
    g += `<g opacity="${dim ? .3 : 1}"><path d="${p}" fill="none" stroke="${colour(q.s.p.org)}" stroke-width="${hi ? 4 : 2}" stroke-linejoin="round"/>
      <path d="M${x(days) + 2} ${y(q.end)}L${x(days) + 12} ${ly[i]}" stroke="var(--line)" fill="none"/></g><text class="nm" x="${x(days) + 16}" y="${ly[i] + 4}" ${hi ? 'font-weight="700"' : ""}>${esc(q.s.p.short)} ${q.end}</text>`; });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="Running total of ${S.metric === "species" ? "species" : "checklists"} for each birder. The same totals are in the table below.">${g}<line id="cross" y1="${T}" y2="${H - B}" stroke="var(--ink)" visibility="hidden"/></svg>`;
  const svg = el.firstChild, tip = $("#tip"), cross = svg.querySelector("#cross");
  const off = () => { tip.hidden = true; cross.setAttribute("visibility", "hidden"); };
  svg.onpointerleave = off; svg.onpointermove = svg.onpointerdown = e => {
    const px = e.clientX - svg.getBoundingClientRect().left, i = Math.floor((px - L) / (W - L - R) * days); if (i < 0 || i >= days) return off();
    cross.setAttribute("visibility", "visible"); cross.setAttribute("x1", x(i + .5)); cross.setAttribute("x2", x(i + .5));
    tip.innerHTML = `<b>${nice(iso(V.d0 + i))}</b><br>` + [...series].sort((a, b) => b.a[i] - a.a[i]).slice(0, 15).map(q => `${esc(q.s.p.short)} ${q.a[i]}`).join("<br>"); tip.hidden = false;
    tip.style.left = Math.max(4, Math.min(innerWidth - tip.offsetWidth - 8, e.clientX + 16)) + "px"; tip.style.top = Math.max(8, Math.min(innerHeight - tip.offsetHeight - 8, e.clientY - 30)) + "px"; };
}
const COLS = [["species", "Species", s => s.n], ["only", "Only they have", s => s.only], ["lists", "Checklists", s => s.lists], ["full", "Complete checklists", s => s.full], ["days", "Days out", s => s.days.size], ["now", "Streak now", s => s.now], ["streak", "Longest streak", s => s.streak], ["hrs", "Hours", s => s.hrs], ["km", "Km", s => s.km], ["avg", "Species per checklist", s => s.lists ? s.sum / s.lists : 0]];
function numbers() {
  const f = COLS.find(c => c[0] === S.col)[2], r = [...V.listed].sort((a, b) => f(b) - f(a));
  $("#numbers").innerHTML = `<thead><tr><th>Birder</th>${COLS.map(([k, t]) => `<th aria-sort="${S.col === k ? "descending" : "none"}"><button type="button" data-k="${k}" aria-pressed="${S.col === k}">${t}</button></th>`).join("")}</tr></thead><tbody>` +
    (r.map(s => `<tr><td>${esc(s.p.name)}</td>${COLS.map(c => `<td>${Math.round(c[2](s)).toLocaleString("en-AU")}</td>`).join("")}</tr>`).join("") || `<tr><td>No checklists here yet</td></tr>`) + "</tbody>";
  $("#numbers").onclick = e => { const b = e.target.closest("button"); if (b) { S.col = b.dataset.k; numbers(); $(`#numbers button[data-k="${S.col}"]`).focus(); } };
}
function showOptions() {
  const r = [...V.ranked].sort((a, b) => a.p.name.localeCompare(b.p.name)), g = (k, t) => `<optgroup label="${t}">${r.map(s => `<option value="${k}:${s.p.id}">${esc(s.p.name)}</option>`).join("")}</optgroup>`;
  $("#show").innerHTML = `<option value="all">Every bird</option><option value="one">Birds only one person has</option>` + (r.length ? g("need", "Birds missing from…") + g("has", "Birds seen by…") + g("only", "Birds only seen by…") : "");
  $("#show").value = S.show; if ($("#show").selectedIndex < 0) $("#show").value = S.show = "all";
}
function matrix() {
  const r = V.ranked, ids = new Set(r.map(s => s.p.id)), [k, id] = S.show.split(":"), q = S.find.trim().toLowerCase();
  let rows = [...V.seenBy].map(([b, a]) => ({b, sp: D.species[b], a: new Map(a.filter(([p]) => ids.has(p)))})).filter(x => x.a.size);
  const total = rows.length;
  rows = rows.filter(x => (k === "all" || (k === "one" && x.a.size === 1) || (k === "need" && !x.a.has(id)) || (k === "has" && x.a.has(id)) || (k === "only" && x.a.has(id) && x.a.size === 1)) && (!q || (x.sp.n + " " + x.sp.s).toLowerCase().includes(q)));
  const firstSeen = x => [...x.a.values()].sort()[0];
  rows.sort((a, b) => (S.sort === "new" ? firstSeen(b).localeCompare(firstSeen(a)) : S.sort === "few" ? a.a.size - b.a.size : 0) || a.sp.o - b.sp.o);
  $("#count").textContent = `${rows.length === total ? plural(total, "species", "species") : `${rows.length} of ${total} species`}. Dates show when each person first saw the bird this year.`;
  const on = s => S.who === s.p.id ? "on" : "";
  $("#matrix").innerHTML = `<thead><tr><th>Species</th>${r.map(s => `<th class="${on(s)}" title="${esc(s.p.name)}">${esc(s.p.short)}</th>`).join("")}</tr></thead><tbody>` +
    (rows.map(x => `<tr><td title="${esc(x.sp.s)}"><div class="bn">${thumb(x.b) || '<span class="th none"></span>'}<span>${bird(x.b)}</span></div></td>${r.map(s => { const c = x.a.get(s.p.id); return `<td class="${on(s)}${c && x.a.size === 1 ? " only" : ""}">${c ? nice(c) : ""}</td>`; }).join("")}</tr>`).join("") || `<tr><td>No birds match</td></tr>`) + "</tbody>";
}
function places() {
  const el = $("#map"); if (!window.L) { el.innerHTML = "<p class='empty'>The map couldn’t be loaded.</p>"; return; }
  if (!map) {
    map = L.map(el, {scrollWheelZoom: false, worldCopyJump: true, zoomSnap: .5}).setView([-27, 134], 3.5);
    const css = k => getComputedStyle(document.documentElement).getPropertyValue(k).trim();
    const land = g => L.geoJSON(g, {interactive: false, style: {fillColor: css("--land"), fillOpacity: 1, color: css("--line"), weight: 1}}).addTo(map).bringToBack();
    map.createPane("streets").style.zIndex = 450; map.createPane("dots").style.zIndex = 500;
    if (window.LAND) land(window.LAND); else fetch("vendor/land.json").then(r => r.json()).then(land).catch(() => {});
    if (!window.DEMO) L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {pane: "streets", maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map);
    dots = L.layerGroup().addTo(map);
  }
  dots.clearLayers(); const g = new Map(), ids = new Set(V.ranked.map(s => s.p.id));
  for (const c of D.cells) { if (!inRegion(c) || !ids.has(c.p)) continue; const k = c.lat + "," + c.lng, p = D.byId[c.p]; if (!g.has(k)) g.set(k, {c, n: 0, by: new Map(), orgs: new Set()}); const x = g.get(k); x.n = Math.max(x.n, c.n); x.orgs.add(p.org); x.by.set(p.name, Math.max(c.n, x.by.get(p.name) || 0)); }
  const style = getComputedStyle(document.documentElement);
  for (const x of [...g.values()].sort((a, b) => b.n - a.n)) {
    const one = x.orgs.size === 1 ? colour([...x.orgs][0]) : "var(--ink)";
    L.circleMarker([x.c.lat, x.c.lng], {pane: "dots", renderer: L.svg({pane: "dots"}), radius: 5 + Math.sqrt(x.n) * 1.1, weight: 2, color: style.getPropertyValue("--sheet"), fillColor: style.getPropertyValue(one.slice(4, -1)).trim(), fillOpacity: .85})
      .bindPopup(`<b>Most species seen around here</b><br>${[...x.by].sort((a, b) => b[1] - a[1]).map(([n, s]) => `${esc(n)}: ${s} species`).join("<br>")}`).addTo(dots);
  }
  map.invalidateSize();
  const key = S.region + "|" + S.org, pts = [...g.values()].map(x => [x.c.lat, x.c.lng]);
  if (key !== mapKey && pts.length) { mapKey = key; map.fitBounds(pts, {padding: [30, 30], maxZoom: 9, animate: false}); }
}
function latest() {
  const ev = new Map(), ids = new Set(V.ranked.map(s => s.p.id)), done = new Set();
  for (const g of D.summary) { if (!inRegion(g) || !ids.has(g.p)) continue;
    for (const [b, d] of Object.entries(g.first)) { const once = g.p + b; if (V.all.find(s => s.p.id === g.p).first.get(b) !== d || done.has(once)) continue; done.add(once);
      const k = [d, g.p, g.r].join("|"); if (!ev.has(k)) ev.set(k, {g, d, b: []}); ev.get(k).b.push(b); } }
  $("#latest").innerHTML = [...ev.values()].sort((a, b) => b.d.localeCompare(a.d)).slice(0, 30).map(({g, d, b}) => { b.sort((x, y) => V.seenBy.get(x).length - V.seenBy.get(y).length); const names = b.map(bird), more = names.length - 4;
    return `<li><b>${esc(D.byId[g.p].name)}</b> added ${more > 1 ? names.slice(0, 4).join(", ") + ` and ${more} more` : andList(names)}<small>${nice(d)}, ${esc(name(g.r || g.c))}</small>${thumbs(b.slice(0, 4))}</li>`; }).join("") || `<li>Nothing yet.</li>`;
}

/* When the data was last collected, e.g. "Updated 25 min ago". */
function fresh() {
  if (!D || !D.updated) return;
  const t = new Date(D.updated), now = new Date(), min = Math.max(0, Math.round((now - t) / 6e4));
  const at = t.toLocaleString("en-AU", {day: "numeric", month: "short", hour: "numeric", minute: "2-digit"});
  const ago = demo || min >= 1440 ? at : min < 1 ? "just now" : min < 60 ? `${min} min ago` : plural(Math.round(min / 60), "hour") + " ago";
  $("#updated").innerHTML = `<span>Updated ${ago}.</span> <span>Checks every 3 hours.</span>`; $("#updated").title = at;
}
setInterval(fresh, 6e4);
// Reopening the app from the home screen after a while gets the newest data.
const opened = Date.now();
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { if (Date.now() - opened > 18e5 && !window.DATA) location.reload(); else fresh(); } });

$("#refresh").onclick = () => location.reload();

/* Check my list: compares someone's own eBird download with the leaderboard, all inside their browser. */
let myFile = "";
function csv(text) {
  const rows = [[]]; let cell = "", quoted = false; text = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += c; i++; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === ",") { rows[rows.length - 1].push(cell); cell = ""; }
    else if (c === "\n") { rows[rows.length - 1].push(cell.replace(/\r$/, "")); cell = ""; rows.push([]); }
    else cell += c;
  }
  rows[rows.length - 1].push(cell.replace(/\r$/, "")); return rows.filter(r => r.length > 1);
}
function isoDate(s) {  // "2027-01-31" or "31 Jan 2027"
  const m = /^(\d{1,2}) ([A-Za-z]{3})[a-z]* (\d{4})/.exec(s.trim());
  return m ? `${m[3]}-${String(MON.findIndex(x => x.toLowerCase() === m[2].toLowerCase()) + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}` : s.trim().slice(0, 10);
}
function check() {
  const out = $("#result"), p = D.byId[$("#me").value];
  if (!myFile) { out.innerHTML = ""; return; }
  if (!p) { out.innerHTML = "<p><b>Now choose your name.</b></p>"; return; }
  const [head, ...rows] = csv(myFile), col = (...n) => head.findIndex(h => n.includes(h.trim().toLowerCase()));
  const cn = col("common name"), sn = col("scientific name"), dt = col("date"), id = col("subid", "submission id"), cat = col("category");
  if (cn < 0 || sn < 0 || dt < 0) { out.innerHTML = "<p><b>That doesn’t look like an eBird list.</b> Download it from eBird as a CSV file and try again.</p>"; return; }
  const year = String(D.season), dated = rows.map(r => ({n: r[cn], s: (r[sn] || "").trim(), d: isoDate(r[dt] || ""), id: id < 0 ? "" : r[id], cat: cat < 0 ? "" : (r[cat] || "").toLowerCase()}));
  // A life list shows only the first-ever date for each bird, so it can't show this year's birds.
  if (col("submission id") < 0 && dated.some(r => /^\d{4}/.test(r.d) && !r.d.startsWith(year))) { out.innerHTML = `<p><b>That looks like your life list.</b> Use your ${year} year list instead, or this year’s repeat birds will be missed.</p>`; return; }
  const mine = new Map(), sci = s => s.split(/\s+/).slice(0, 2).join(" ").toLowerCase(), plain = s => s.replace(/\s*\(.*$/, "").trim().toLowerCase();
  for (const r of dated) {
    if (!r.d.startsWith(year) || /\bsp\.|\/| x |hybrid/i.test(r.s + " " + r.n) || /spuh|slash|hybrid/.test(r.cat)) continue;
    const k = sci(r.s) || plain(r.n); if (!mine.has(k) || r.d < mine.get(k).d) mine.set(k, r);
  }
  const have = new Set(), names = new Set();
  for (const g of D.summary) if (g.p === p.id) for (const b of Object.keys(g.first)) { have.add(sci(D.species[b].s)); names.add(D.species[b].n.toLowerCase()); }
  const missing = [...mine].filter(([k, r]) => !have.has(k) && !names.has(plain(r.n))).map(([, r]) => r), n = mine.size;
  if (!n) { out.innerHTML = `<p><b>There are no ${year} birds in that file.</b></p>`; return; }
  out.innerHTML = !missing.length ? `<p class="ok"><b>All ${n} of your ${year} birds are on the leaderboard.</b></p>`
    : `<p><b>${plural(missing.length, "bird")} not on the leaderboard yet</b>, out of ${n} in your file:</p><ul>${missing.map(r => `<li><b>${esc(plain(r.n) ? r.n : r.s)}</b> ${nice(r.d)}${/^S\d+$/.test(r.id) ? `, <a href="https://ebird.org/checklist/${r.id}" target="_blank" rel="noopener">see the sighting</a>` : ""}</li>`).join("")}</ul>
      <p>If you saved it in Merlin, log it again in eBird with the same date and place. If it’s already in eBird, check the checklist isn’t hidden. New checklists can take up to 4 hours to show here.</p>`;
}

/* Trips: kept by a small Google script, and only readable with the group code. */
const T = {regions: null, counties: {}, list: null, ready: false};
const MUST = ["US", "CA", "AU", "GB", "IN", "ES", "MX", "BR", "CO"];  // too busy to check as a whole
const keep = (k, v) => { try { if (v === undefined) return localStorage.getItem(k) || ""; localStorage.setItem(k, v); } catch { return ""; } };
const opts = (first, pairs) => `<option value="">${esc(first)}</option>` + pairs.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join("");
const byName = o => Object.entries(o).sort((a, b) => a[1].localeCompare(b[1]));
async function tripsTab() {
  if (T.ready) return; T.ready = true;
  if (!D.tripsUrl) { $("#tripform").innerHTML = "<h2>Add a trip</h2><p>Trips aren’t switched on yet.</p>"; $("#t-list").innerHTML = `<p class="empty">Nothing to show yet.</p>`; return; }
  $("#t-who").innerHTML = opts("Who are you?", byName(Object.fromEntries(D.people.map(p => [p.id, p.name])))); $("#t-who").value = keep("me"); if ($("#t-who").selectedIndex < 0) $("#t-who").value = "";
  $("#t-code").value = keep("code");
  const year = D.season; for (const k of ["#t-from", "#t-to"]) { $(k).min = `${year}-01-01`; $(k).max = `${year}-12-31`; }
  $("#t-from").onchange = () => { $("#t-to").min = $("#t-from").value; };
  $("#t-country").onchange = country; $("#t-state").onchange = county; $("#trip").onsubmit = addTrip; $("#t-code").onchange = () => loadTrips();
  $("#t-list").onclick = e => { const b = e.target.closest("button"); if (b && confirm("Remove this trip?")) ask({action: "remove", id: b.dataset.id}, "Trip removed. Birds already counted stay on the board."); };
  try { T.regions = await (await fetch("regions.json")).json(); } catch { T.ready = false; say("The country list couldn’t be loaded. Refresh to try again.", true); return; }
  try { T.counties = await (await fetch("counties.json")).json(); } catch {}
  $("#t-country").innerHTML = opts("Choose a country", Object.entries(T.regions).map(([k, v]) => [k, v.n]));
  country(); loadTrips();
}
function country() {
  const c = $("#t-country").value, s = c ? T.regions[c].s : {}, must = MUST.includes(c);
  $("#t-state-l").hidden = !Object.keys(s).length; $("#t-state").required = must;
  $("#t-state").innerHTML = opts(must ? "Choose a state or province" : "Anywhere in the country", byName(s)); county();
}
function county() {
  const s = $("#t-state").value, all = T.counties[$("#t-country").value] || {}, mine = s ? Object.entries(all).filter(([k]) => k.startsWith(s + "-")) : [];
  $("#t-county-l").hidden = !mine.length; $("#t-county").innerHTML = opts("Anywhere in the state", mine.sort((a, b) => a[1].localeCompare(b[1])));
}
function say(t, bad) { $("#t-msg").textContent = t; $("#t-msg").className = t ? bad ? "bad" : "good" : ""; }
async function ask(body, done) {
  const btn = $("#trip button"), saving = body.action !== "list"; if (saving) { btn.disabled = true; say("Saving…"); }
  try {
    // Plain text keeps this a simple request, which Google's scripts accept from another site.
    const r = await (await fetch(D.tripsUrl, {method: "POST", body: JSON.stringify({...body, code: $("#t-code").value.trim()})})).json();
    if (!r.ok) { say({"wrong code": "That group code isn’t right. Check it with whoever runs the site.", "bad trip": "Something’s missing. Check the place and dates."}[r.error] || "That didn’t save. Try again in a minute.", true); if (r.error === "wrong code") { T.list = null; showTrips(); } return false; }
    keep("code", $("#t-code").value.trim()); T.list = r.trips; showTrips(); if (saving) say(done); else if ($("#t-msg").className === "bad") say(""); return true;
  } catch { say("Couldn’t reach the trips list. Check your connection and try again.", true); return false; }
  finally { if (saving) btn.disabled = false; }
}
const loadTrips = () => $("#t-code").value.trim() ? ask({action: "list"}) : showTrips();
function addTrip(e) {
  e.preventDefault(); const text = s => $(s).selectedOptions[0].textContent, c = $("#t-country").value, s = $("#t-state").value, k = $("#t-county").value, from = $("#t-from").value, to = $("#t-to").value;
  if (to < from) { say("The last day is before the first day.", true); return; }
  keep("me", $("#t-who").value);
  ask({action: "add", trip: {who: text("#t-who"), place: [k && text("#t-county"), s && text("#t-state"), text("#t-country")].filter(Boolean).join(", "), code: k || s || c, from, to}}, "Trip added. Your birds there will show after the next few checks.");
}
function showTrips() {
  const el = $("#t-list"); if (!T.list) { el.innerHTML = `<p class="empty">Enter the group code to see trips.</p>`; return; }
  const today = new Date().toLocaleDateString("en-CA"), rows = [...T.list].sort((a, b) => (a.to < today) - (b.to < today) || a.from.localeCompare(b.from));
  el.innerHTML = rows.length ? `<ul class="trips">${rows.map(t => `<li${t.to < today ? ' class="past"' : ""}><div><b>${esc(t.who)}</b> ${esc(t.place)}<small>${nice(t.from)} to ${nice(t.to)}${t.to < today ? ", finished" : t.from <= today ? ", there now" : ""}</small></div><button type="button" data-id="${esc(t.id)}" aria-label="Remove ${esc(t.who)}’s trip">Remove</button></li>`).join("")}</ul>` : `<p class="empty">No trips yet.</p>`;
}

/* Adding the site to a phone's home screen. */
const STEPS = {
  iphone: ["Open this page in <b>Safari</b>.", "Tap the <b>Share</b> button (a square with an arrow pointing up). If you can’t see it, tap <b>⋯</b> first.", "Scroll down and tap <b>Add to Home Screen</b>.", "Tap <b>Add</b>. The galah is now on your home screen."],
  android: ["Open this page in <b>Chrome</b>.", "Tap the <b>⋮</b> menu at the top right.", "Tap <b>Add to Home screen</b> or <b>Install app</b>.", "Tap <b>Install</b> or <b>Add</b> to finish."]};
let installer;
addEventListener("beforeinstallprompt", e => { e.preventDefault(); installer = e; $("#prompt").hidden = false; });
addEventListener("appinstalled", () => { installer = null; $("#prompt").hidden = true; $("#sheet").close(); });
function phone(k) {
  $("#steps").innerHTML = STEPS[k].map(t => `<li>${t}</li>`).join("");
  document.querySelectorAll("#phone button").forEach(b => b.setAttribute("aria-pressed", b.dataset.v === k));
}
$("#phone").innerHTML = `<button type="button" data-v="iphone">iPhone</button><button type="button" data-v="android">Android</button>`;
$("#phone").onclick = e => { const b = e.target.closest("button"); if (b) phone(b.dataset.v); };
phone(/Android/i.test(navigator.userAgent) ? "android" : "iphone");
$("#install").onclick = () => $("#sheet").showModal();
$("#sheet").onclick = e => { if (e.target.id === "sheet") e.target.close(); };
$("#prompt").onclick = async () => { if (installer) { installer.prompt(); await installer.userChoice; installer = null; $("#prompt").hidden = true; } };
if (navigator.standalone) $("#install").hidden = true;
