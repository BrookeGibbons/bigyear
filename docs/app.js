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
let D, S = {region: "", org: "", who: "", metric: "species", show: "all", sort: "tax", find: "", open: "", col: "species"}, map, dots, mapKey, V;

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
  for (const k of ["region", "org", "who"]) if (h.get(k)) S[k] = h.get(k);
  const inUse = new Set(D.checklists.flatMap(c => [c.c, c.r]));
  const countries = [...inUse].filter(r => r && !r.includes("-") && r !== "AU").sort((a, b) => name(a).localeCompare(name(b)));
  const opt = (v, t) => `<option value="${esc(v)}">${esc(t)}</option>`;
  const other = [...inUse].filter(r => r && r.includes("-") && !r.startsWith("AU-")).sort();
  $("#region").innerHTML = opt("", "Choose…") + `<optgroup label="Australia">${Object.keys(AU).filter(r => r !== "AU-WA").map(r => opt(r, name(r))).join("")}</optgroup>` +
    (countries.length ? `<optgroup label="Countries">${countries.map(r => opt(r, name(r))).join("")}</optgroup>` : "") +
    (other.length ? `<optgroup label="States and provinces overseas">${other.map(r => opt(r, `${name(r)}, ${name(r.split("-")[0])}`)).join("")}</optgroup>` : "");
  $("#org").innerHTML = opt("", "Everyone") + D.orgs.map(o => opt(o, o)).join("");
  $("#who").innerHTML = opt("", "Nobody") + D.people.filter(p => p.joined).map(p => opt(p.id, p.name)).join("");
  if (S.region && ![...$("#region").options].some(o => o.value === S.region) && !["AU", "AU-WA"].includes(S.region)) S.region = "";
  if (!D.orgs.includes(S.org)) S.org = ""; if (!D.byId[S.who]) S.who = "";
  seg("#quick", [["", "Everywhere"], ["AU", "Australia"], ["AU-WA", "Western Australia"]], "region");
  seg("#metric", [["species", "Species"], ["lists", "Checklists"]], "metric");
  for (const k of ["region", "org", "who", "show", "sort"]) $("#" + k).onchange = e => set({[k]: e.target.value});
  $("#find").oninput = e => { S.find = e.target.value; matrix(); };
  let w = innerWidth; addEventListener("resize", () => { if (innerWidth !== w) { w = innerWidth; race(); } });
  render();
}
function seg(sel, items, key) {
  $(sel).innerHTML = items.map(([v, t]) => `<button type="button" data-v="${v}">${t}</button>`).join("");
  $(sel).onclick = e => { const b = e.target.closest("button"); if (b) set({[key]: b.dataset.v}); };
}
function set(o) {
  Object.assign(S, o);
  const h = new URLSearchParams(); for (const k of ["region", "org", "who"]) if (S[k]) h.set(k, S[k]);
  try { history.replaceState(null, "", "#" + h); } catch {}
  render();
}
const name = r => r === "AU" ? "Australia" : AU[r] || D.regions[r] || r;
const colour = org => { const i = D.orgs.indexOf(org); return i < 0 || i > 3 ? "var(--o0)" : `var(--o${i + 1})`; };
const inRegion = c => !S.region || c.c === S.region || c.r === S.region;

/* Work out everything for the chosen region. */
function compute() {
  const per = {};
  for (const p of D.people) per[p.id] = {p, first: new Map(), lists: [], days: new Set(), hrs: 0, km: 0, full: 0};
  for (const c of D.checklists) {  // already in date order
    const s = per[c.p]; if (!s || !inRegion(c)) continue;
    s.lists.push(c); s.days.add(c.d); s.hrs += c.hrs; s.km += c.km; s.full += c.full;
    for (const b of c.sp) if (!s.first.has(b)) s.first.set(b, c);
  }
  const all = Object.values(per), last = Math.max(num(`${D.season}-01-01`), num(D.scannedTo || `${D.season}-01-01`));
  for (const s of all) {
    s.n = s.first.size; s.reached = [...s.first.values()].reduce((m, c) => c.d + c.t > m ? c.d + c.t : m, "");
    const ds = [...s.days].map(num).sort((a, b) => a - b); let run = 0; s.streak = 0;
    ds.forEach((d, i) => { run = i && d === ds[i - 1] + 1 ? run + 1 : 1; s.streak = Math.max(s.streak, run); });
    s.now = ds.length && last - ds[ds.length - 1] <= 1 ? run : 0;
  }
  const seenBy = new Map();
  for (const s of all) for (const [b, c] of s.first) { if (!seenBy.has(b)) seenBy.set(b, []); seenBy.get(b).push([s.p.id, c]); }
  for (const s of all) s.only = [...s.first.keys()].filter(b => seenBy.get(b).length === 1).length;
  const shown = all.filter(s => !S.org || s.p.org === S.org);
  const ranked = shown.filter(s => s.lists.length).sort((a, b) => b.n - a.n || a.reached.localeCompare(b.reached));
  ranked.forEach((s, i) => s.rank = i && ranked[i - 1].n === s.n ? ranked[i - 1].rank : i + 1);
  const d0 = num(`${D.season}-01-01`), e = new Date(last * DAY), d1 = Date.UTC(e.getUTCFullYear(), e.getUTCMonth() + 1, 1) / DAY;
  V = {all, shown, ranked, seenBy, d0, d1, last};
}
function render() {
  compute();
  for (const [s, k] of [["#quick", "region"], ["#metric", "metric"]]) document.querySelectorAll(s + " button").forEach(b => b.setAttribute("aria-pressed", b.dataset.v === S[k]));
  $("#region").value = ["", "AU", "AU-WA"].includes(S.region) ? "" : S.region; $("#org").value = S.org; $("#who").value = S.who;
  lead(); board(); teams(); race(); numbers(); showOptions(); matrix(); places(); latest();
  $("#updated").textContent = D.updated ? `Last updated ${new Date(D.updated).toLocaleString("en-AU", {dateStyle: "long", timeStyle: "short"})}.` : "";
}
const where = () => S.region ? (S.region === "AU-ACT" || S.region === "AU-NT" ? "the " : "") + name(S.region) : "the world";
function lead() {
  const r = V.ranked, species = new Set(r.flatMap(s => [...s.first.keys()])).size;
  $("#board-h").textContent = S.region ? `Leaderboard for ${where()}` : "Leaderboard";
  if (!r.length) { $("#lead").textContent = D.checklists.length ? `Nobody has a checklist in ${where()} yet.` : "No sightings yet. The first ones will appear after the next daily update."; return; }
  const top = r.filter(s => s.n === r[0].n), next = r.find(s => s.n < r[0].n);
  $("#lead").textContent = (top.length > 1 ? `${andList(top.map(s => s.p.name))} are tied on ${plural(top[0].n, "species", "species")}`
    : `${top[0].p.name} leads with ${plural(top[0].n, "species", "species")}` + (next ? `, ${top[0].n - next.n} ahead of ${next.p.name}` : "")) +
    (r.length > 1 ? `. Together these ${r.length} birders have seen ${species} species${S.region ? ` in ${where()}` : ""}.` : ".");
}
const months = () => { const a = []; for (let m = 0; m < 12; m++) { const d = Date.UTC(D.season, m, 1) / DAY; if (d < V.d1) a.push([d, MON[m]]); } return a; };
const orgTag = p => `<span class="org"><i class="dot" style="background:${colour(p.org)}"></i>${esc(p.org || "No organisation")}</span>`;
function board() {
  const r = V.ranked, span = V.d1 - V.d0;
  const ax = `<div class="axis" aria-hidden="true"><svg>${months().map(([d, m]) => `<text x="${(d - V.d0) / span * 100}%" y="13">${m}</text>`).join("")}</svg></div>`;
  $("#rows").innerHTML = r.length ? ax + r.map(s => {
    const per = {}; for (const c of s.first.values()) per[c.d] = (per[c.d] || 0) + 1;
    // Spread each day's new species across that day's slot, so a big day reads as a dense block.
    const ticks = Object.entries(per).map(([d, n]) => Array.from({length: n}, (_, i) => { const x = ((num(d) - V.d0 + (i + .5) / n) / span * 1000).toFixed(1); return `M${x} 0V40`; }).join("")).join("");
    const open = S.open === s.p.id, lead = r[0].n - s.n;
    return `<button type="button" class="row${S.who === s.p.id ? " on" : ""}" data-p="${s.p.id}" aria-expanded="${open}">
      <span class="rank">${s.rank}</span><span class="who"><b>${esc(s.p.name)}</b>${orgTag(s.p)}</span>
      <svg class="strip" viewBox="0 0 1000 40" preserveAspectRatio="none" aria-hidden="true"><path d="${ticks}" stroke="${colour(s.p.org)}" stroke-width="1.2" vector-effect="non-scaling-stroke"/></svg>
      <span class="total">${s.n}</span><span class="gap">${lead ? lead + " behind" : "in front"}</span></button>${open ? detail(s) : ""}`;
  }).join("") : `<p class="empty">${D.checklists.length ? "No checklists here yet. Try another region or organisation." : "The leaderboard fills in once the first checklists are collected."}</p>`;
  $("#rows").onclick = e => { const b = e.target.closest(".row"); if (!b) return; const id = b.dataset.p; set({open: S.open === id ? "" : id, who: S.open === id ? "" : id}); document.querySelector(`.row[data-p="${CSS.escape(id)}"]`).focus({preventScroll: true}); };
  const idle = V.shown.filter(s => s.p.joined && !s.lists.length).map(s => s.p.name), out = V.shown.filter(s => !s.p.joined).map(s => s.p.name);
  $("#waiting").textContent = [idle.length && `No checklists here yet: ${andList(idle)}.`, out.length && `Waiting on eBird names for ${andList(out)}.`].filter(Boolean).join(" ");
}
function detail(s) {
  const newest = [...s.first].sort((a, b) => (b[1].d + b[1].t).localeCompare(a[1].d + a[1].t)).slice(0, 6).map(([b]) => D.species[b].n);
  const big = s.lists.reduce((m, c) => c.sp.length > m.sp.length ? c : m);
  const f = [["checklists", s.lists.length], ["days out", s.days.size], ["current streak", plural(s.now, "day")], ["longest streak", plural(s.streak, "day")], ["hours birding", Math.round(s.hrs)], ["kilometres", Math.round(s.km)], ["birds only they have", s.only]];
  return `<div class="detail"><dl class="facts">${f.map(([t, v]) => `<div><dt>${t}</dt><dd>${v}</dd></div>`).join("")}</dl>
  <p>Newest birds: ${esc(newest.join(", ") || "none yet")}.</p><p>Biggest checklist: ${plural(big.sp.length, "species", "species")} on ${nice(big.d)}${big.hs ? " at " + esc(big.loc) : ""}.</p></div>`;
}
function teams() {
  const t = D.orgs.filter(o => !S.org || o === S.org).map(o => { const m = V.all.filter(s => s.p.org === o && s.lists.length); return {o, m: m.length, n: new Set(m.flatMap(s => [...s.first.keys()])).size, avg: m.length ? m.reduce((a, s) => a + s.n, 0) / m.length : 0}; }).sort((a, b) => b.n - a.n);
  const max = Math.max(1, ...t.map(x => x.n));
  $("#teamrows").innerHTML = t.map(x => `<div class="team"><b>${esc(x.o)}</b><div class="barw"><div class="bar" style="width:${x.n / max * 82}%;background:${colour(x.o)}"></div><b>${x.n}</b></div>
    <span class="gap" style="display:block">${x.m ? `${plural(x.m, "birder")}, averaging ${Math.round(x.avg)} each` : "No checklists here yet"}</span></div>`).join("");
}
function race() {
  const el = $("#chart"), r = V.ranked;
  $("#legend").innerHTML = [...new Set(r.map(s => s.p.org))].map(o => `<span><i class="dot" style="background:${colour(o)}"></i>${esc(o || "No organisation")}</span>`).join("");
  if (!r.length) { el.innerHTML = `<p class="empty">The race starts with the first checklist.</p>`; return; }
  const W = el.clientWidth || 900, H = Math.max(360, r.length * 19 + 60), L = 38, R = 112, T = 12, B = 28, days = V.last - V.d0 + 1;
  const series = r.map(s => { const a = new Array(days).fill(0); const add = d => { const i = num(d) - V.d0; if (i < days) a[i]++; };
    S.metric === "species" ? s.first.forEach(c => add(c.d)) : s.lists.forEach(c => add(c.d));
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
const COLS = [["species", "Species", s => s.n], ["only", "Only they have", s => s.only], ["lists", "Checklists", s => s.lists.length], ["full", "Complete checklists", s => s.full], ["days", "Days out", s => s.days.size], ["now", "Streak now", s => s.now], ["streak", "Longest streak", s => s.streak], ["hrs", "Hours", s => s.hrs], ["km", "Km", s => s.km], ["avg", "Species per checklist", s => s.lists.reduce((a, c) => a + c.sp.length, 0) / s.lists.length]];
function numbers() {
  const f = COLS.find(c => c[0] === S.col)[2], r = [...V.ranked].sort((a, b) => f(b) - f(a));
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
  const firstSeen = x => [...x.a.values()].map(c => c.d).sort()[0];
  rows.sort((a, b) => (S.sort === "new" ? firstSeen(b).localeCompare(firstSeen(a)) : S.sort === "few" ? a.a.size - b.a.size : 0) || a.sp.o - b.sp.o);
  $("#count").textContent = `${rows.length === total ? plural(total, "species", "species") : `${rows.length} of ${total} species`}. Dates show when each person first saw the bird this year.`;
  const on = s => S.who === s.p.id ? "on" : "";
  $("#matrix").innerHTML = `<thead><tr><th>Species</th>${r.map(s => `<th class="${on(s)}" title="${esc(s.p.name)}">${esc(s.p.short)}</th>`).join("")}</tr></thead><tbody>` +
    (rows.map(x => `<tr><td title="${esc(x.sp.s)}">${esc(x.sp.n)}</td>${r.map(s => { const c = x.a.get(s.p.id); return `<td class="${on(s)}${c && x.a.size === 1 ? " only" : ""}">${c ? nice(c.d) : ""}</td>`; }).join("")}</tr>`).join("") || `<tr><td>No birds match</td></tr>`) + "</tbody>";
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
  dots.clearLayers(); const g = new Map();
  for (const s of V.ranked) for (const c of s.lists) { if (c.lat == null) continue; const k = c.lat + "," + c.lng + c.loc; if (!g.has(k)) g.set(k, {c, sp: new Set(), by: new Map(), orgs: new Set()}); const x = g.get(k); c.sp.forEach(b => x.sp.add(b)); x.orgs.add(s.p.org); if (!x.by.has(s.p.name)) x.by.set(s.p.name, new Set()); c.sp.forEach(b => x.by.get(s.p.name).add(b)); }
  const style = getComputedStyle(document.documentElement);
  for (const x of [...g.values()].sort((a, b) => b.sp.size - a.sp.size)) {
    const one = x.orgs.size === 1 ? colour([...x.orgs][0]) : "var(--ink)";
    L.circleMarker([x.c.lat, x.c.lng], {pane: "dots", renderer: L.svg({pane: "dots"}), radius: 5 + Math.sqrt(x.sp.size) * 1.1, weight: 2, color: style.getPropertyValue("--sheet"), fillColor: style.getPropertyValue(one.slice(4, -1)).trim(), fillOpacity: .85})
      .bindPopup(`<b>${esc(x.c.hs ? x.c.loc : "Personal location near here")}</b><br>${[...x.by].sort((a, b) => b[1].size - a[1].size).map(([n, s]) => `${esc(n)}: ${s.size} species`).join("<br>")}`).addTo(dots);
  }
  const key = S.region + "|" + S.org, pts = [...g.values()].map(x => [x.c.lat, x.c.lng]);
  if (key !== mapKey && pts.length) { mapKey = key; map.fitBounds(pts, {padding: [30, 30], maxZoom: 9, animate: false}); }
}
function latest() {
  const ev = []; for (const s of V.ranked) { const by = new Map(); for (const [b, c] of s.first) { if (!by.has(c)) by.set(c, []); by.get(c).push(b); } for (const [c, b] of by) ev.push({s, c, b}); }
  ev.sort((a, b) => (b.c.d + b.c.t).localeCompare(a.c.d + a.c.t));
  $("#latest").innerHTML = ev.slice(0, 30).map(({s, c, b}) => { const names = b.sort((x, y) => V.seenBy.get(x).length - V.seenBy.get(y).length).map(x => D.species[x].n), more = names.length - 4;
    const link = c.hs && /^S\d+$/.test(c.id) ? `<a href="https://ebird.org/checklist/${c.id}">${esc(c.loc)}</a>` : c.hs ? esc(c.loc) : "a personal location";
    return `<li><b>${esc(s.p.name)}</b> added ${more > 1 ? esc(names.slice(0, 4).join(", ")) + ` and ${more} more` : esc(andList(names))}<small>${nice(c.d)}, ${link}, ${esc(name(c.r || c.c))}</small></li>`; }).join("") || `<li>Nothing yet.</li>`;
}
