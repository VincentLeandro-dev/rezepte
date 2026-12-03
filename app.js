/* Meine Rezepte – Web-App mit Firebase (Firestore + Authentication) */
const FIREBASE_VERSION = "13.4.0";
const firebaseConfig = {
  apiKey: "AIzaSyCsa0tEzT24KM6NfrRp2r0Xo02vXFUyZ8Q",
  authDomain: "einkaufsliste-99def.firebaseapp.com",
  projectId: "einkaufsliste-99def",
  storageBucket: "einkaufsliste-99def.firebasestorage.app",
  messagingSenderId: "704601911720",
  appId: "1:704601911720:web:6938dccadd8580a8ea6d9d"
};

const CDN = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/`;
const [FB, FA, FS] = await Promise.all([
  import(CDN + "firebase-app.js"),
  import(CDN + "firebase-auth.js"),
  import(CDN + "firebase-firestore.js")
]);
window.__appStarted = true;

const app = FB.initializeApp(firebaseConfig);
const auth = FA.getAuth(app);
let db;
try {
  db = FS.initializeFirestore(app, { localCache: FS.persistentLocalCache({ tabManager: FS.persistentMultipleTabManager() }) });
} catch (e) { db = FS.getFirestore(app); }

/* ---------- Hilfen ---------- */
const UNITS = ["g","kg","ml","l","Stk","EL","TL","Prise","Pck","Bund","Dose","Fl","Glas","Becher"];
const S = { recipes: [], foods: [], lists: { mine: { name: "Meine Liste", items: [], shared: false } }, prefs: [] };
let user = null, uid = null, tab = "rezepte", editing = null, panel = "";
let cur = "mine"; try { cur = localStorage.getItem("rezepte-cur") || "mine"; } catch (e) {}
const $ = s => document.querySelector(s);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clone = v => JSON.parse(JSON.stringify(v ?? null));
const uidGen = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const low = s => String(s || "").trim().toLowerCase();
const fmt = n => (Math.round(n * 10) / 10).toLocaleString("de-DE");
const unitOpts = sel => UNITS.map(u => `<option${u === sel ? " selected" : ""}>${u}</option>`).join("");
const L = () => S.lists[cur] || S.lists.mine;
const status = t => { $("#status").textContent = t; };
const remember = k => { try { localStorage.setItem("rezepte-cur", k); } catch (e) {} };
$("#liUnit").innerHTML = `<option value="">–</option>` + unitOpts("");

/* Einladungslink: …/#liste=CODE */
let invite = (location.hash.match(/liste=([a-z0-9]{4,12})/i) || [])[1]?.toLowerCase() || null;
if (invite) { $("#authText").textContent = "Du wurdest zu einer gemeinsamen Einkaufsliste eingeladen. Einen Moment …"; }

/* ---------- Nährwerte ---------- */
const foodMap = () => Object.fromEntries(S.foods.map(f => [low(f.name), f]));
function nut(ing, fm) {
  const f = fm[low(ing.name)], a = +ing.amount;
  if (!f || !a) return null;
  let q = null; const u = ing.unit;
  if (f.base === "Stk") { if (u === "Stk") q = a; }
  else {
    const m = { g: 1, kg: 1000, ml: 1, l: 1000, EL: 15, TL: 5 }[u];
    if (m && (u === "EL" || u === "TL" || (f.base === "g" ? (u === "g" || u === "kg") : (u === "ml" || u === "l")))) q = a * m / 100;
  }
  return q == null ? null : { k: q * f.kcal, p: q * f.protein };
}
function totals(r) {
  const fm = foodMap(); let k = 0, p = 0, n = 0;
  for (const i of r.ingredients) { const v = nut(i, fm); if (v) { k += v.k; p += v.p; n++; } }
  return { k, p, n, of: r.ingredients.length };
}

/* ---------- Sprache → Artikel ---------- */
const NUM = { ein:1, eine:1, einen:1, einer:1, eins:1, zwei:2, drei:3, vier:4, "fünf":5, sechs:6, sieben:7, acht:8, neun:9, zehn:10, elf:11, "zwölf":12, zwanzig:20, "dreißig":30, "fünfzig":50, hundert:100, einhundert:100, zweihundert:200, dreihundert:300, "fünfhundert":500, tausend:1000, halb:.5, halbe:.5, halben:.5, halbes:.5, anderthalb:1.5, eineinhalb:1.5 };
const UW = { g:"g", gr:"g", gramm:"g", kg:"kg", kilo:"kg", kilogramm:"kg", ml:"ml", milliliter:"ml", l:"l", liter:"l", "stück":"Stk", stk:"Stk", el:"EL", "esslöffel":"EL", tl:"TL", "teelöffel":"TL", prise:"Prise", prisen:"Prise", packung:"Pck", packungen:"Pck", "päckchen":"Pck", pck:"Pck", pack:"Pck", dose:"Dose", dosen:"Dose", bund:"Bund", flasche:"Fl", flaschen:"Fl", glas:"Glas", "gläser":"Glas", becher:"Becher" };
const FILL = new Set(["bitte","noch","auch","dann","außerdem","und","wir","brauchen","ich","brauche","kaufen","von","vom"]);
function parseSpeech(text) {
  return String(text).split(/,(?!\d)|;|\.(?!\d)|\n|\bund\b|\bsowie\b/i).map(p => {
    let w = p.trim().split(/\s+/).filter(Boolean);
    while (w.length && FILL.has(w[0].toLowerCase())) w.shift();
    if (!w.length) return null;
    let amount = "", unit = "", m = w[0].match(/^(\d+(?:[.,]\d+)?)([a-zäöü]+)?$/i);
    if (m) { amount = +m[1].replace(",", "."); if (m[2] && UW[m[2].toLowerCase()]) unit = UW[m[2].toLowerCase()]; w.shift(); }
    else if (NUM[w[0].toLowerCase()] !== undefined && w.length > 1) { amount = NUM[w[0].toLowerCase()]; w.shift(); }
    if (!unit && w.length > 1 && UW[w[0].toLowerCase()]) { unit = UW[w[0].toLowerCase()]; w.shift(); }
    while (w.length > 1 && FILL.has(w[0].toLowerCase())) w.shift();
    let name = w.join(" ").replace(/[.!?]+$/, "").trim();
    if (!name) return null;
    name = name[0].toUpperCase() + name.slice(1);
    if (amount !== "" && !unit) unit = "Stk";
    return { name, amount, unit };
  }).filter(Boolean);
}

/* ---------- Firestore ---------- */
const R = {
  recipes: () => FS.collection(db, "users", uid, "recipes"),
  foods: () => FS.doc(db, "users", uid, "meta", "foods"),
  prefs: () => FS.doc(db, "users", uid, "meta", "prefs"),
  items: k => k === "mine" ? FS.collection(db, "users", uid, "shop") : FS.collection(db, "lists", k, "items"),
  list: k => FS.doc(db, "lists", k)
};
const w = p => p.catch(e => { console.error(e); status(e && e.code === "permission-denied" ? "Keine Berechtigung zum Speichern." : "Speichern fehlgeschlagen" + (e && e.code ? " (" + e.code + ")" : "") + "."); });
const store = {
  saveRecipe: r => w(FS.setDoc(FS.doc(R.recipes(), r.id), clone(r))),
  delRecipe: id => w(FS.deleteDoc(FS.doc(R.recipes(), id))),
  saveFoods: () => w(FS.setDoc(R.foods(), { items: clone(S.foods) })),
  savePrefs: () => w(FS.setDoc(R.prefs(), { lists: clone(S.prefs) })),
  putItem: (k, it) => { const v = clone(it); delete v.id; return w(FS.setDoc(FS.doc(R.items(k), it.id), v)); },
  delItem: (k, id) => w(FS.deleteDoc(FS.doc(R.items(k), id)))
};
const put = (k, it) => store.putItem(k, it), del = (k, id) => store.delItem(k, id);

let subs = {}, mainSubs = [];
function stopAll() { mainSubs.forEach(f => f()); mainSubs = []; Object.values(subs).forEach(f => f()); subs = {}; }
function subList(k) {
  if (subs[k]) return;
  S.lists[k] = S.lists[k] || { name: k === "mine" ? "Meine Liste" : "…", items: [], shared: k !== "mine" };
  const u = [FS.onSnapshot(R.items(k), s => {
    if (!S.lists[k]) return;
    S.lists[k].items = s.docs.map(d => ({ ...clone(d.data()), id: d.id })); loaded("items" + k); render();
  }, e => { console.error(e); if (S.lists[k]) { S.lists[k].gone = true; render(); } })];
  if (k !== "mine") u.push(FS.onSnapshot(R.list(k), s => {
    const l = S.lists[k]; if (!l) return;
    if (s.exists()) { const d = s.data(); l.name = String(d.name || "Geteilte Liste"); l.owner = d.owner; l.gone = false; }
    else if (!s.metadata.fromCache) l.gone = true;
    render();
  }, () => {}));
  subs[k] = () => u.forEach(f => f());
}
let waiting = new Set(), loadTimer = null;
function loaded(k) {
  waiting.delete(k);
  if (!waiting.size && loadTimer) { clearTimeout(loadTimer); loadTimer = null; showSaved(); }
}
function showSaved() {
  if (!navigator.onLine) return status("Offline – Änderungen werden gespeichert und später synchronisiert.");
  status(user && user.isAnonymous ? "Als Gast angemeldet: Deine Daten sind an dieses Gerät gebunden. Melde dich mit Google an, um sie überall zu haben." : "Synchronisiert. Rezepte sind privat, geteilte Listen sieht jeder mit dem Code.");
}
function start() {
  stopAll();
  S.recipes = []; S.foods = []; S.prefs = []; S.lists = { mine: { name: "Meine Liste", items: [], shared: false } };
  waiting = new Set(["r", "f", "itemsmine"]);
  status("Lade deine Daten …");
  loadTimer = setTimeout(() => { loadTimer = null; status(navigator.onLine ? "Daten noch nicht erreichbar – Anzeige ist evtl. nicht aktuell." : "Offline – du siehst den zuletzt gespeicherten Stand."); }, 10000);
  mainSubs.push(FS.onSnapshot(R.recipes(), s => { S.recipes = s.docs.map(d => ({ ...clone(d.data()), id: d.id })); loaded("r"); render(); }, e => status("Fehler beim Laden der Rezepte (" + e.code + ").")));
  mainSubs.push(FS.onSnapshot(R.foods(), s => { S.foods = s.exists() ? clone(s.data().items || []) : []; loaded("f"); render(); }, () => {}));
  mainSubs.push(FS.onSnapshot(R.prefs(), s => {
    S.prefs = s.exists() ? clone(s.data().lists || []) : [];
    const keep = new Set(S.prefs.map(p => p.code));
    for (const p of S.prefs) subList(p.code);
    for (const k in subs) if (k !== "mine" && !keep.has(k)) { subs[k](); delete subs[k]; delete S.lists[k]; }
    render();
  }, () => {}));
  subList("mine");
  render();
}

/* geteilte Listen */
async function createList(name) {
  const code = Array.from({ length: 6 }, () => "abcdefghjkmnpqrstuvwxyz23456789"[Math.floor(Math.random() * 31)]).join("");
  w(FS.setDoc(R.list(code), { name, owner: uid, created: Date.now() }));
  S.prefs.push({ code, name }); store.savePrefs(); subList(code); S.lists[code].name = name; S.lists[code].owner = uid;
  return code;
}
async function joinList(code) {
  const s = await FS.getDoc(R.list(code));
  if (!s.exists()) return false;
  if (!S.prefs.some(p => p.code === code)) { S.prefs.push({ code, name: String(s.data().name || "") }); store.savePrefs(); subList(code); }
  return true;
}
function leaveList(code) { S.prefs = S.prefs.filter(p => p.code !== code); store.savePrefs(); if (subs[code]) { subs[code](); delete subs[code]; } delete S.lists[code]; }
function deleteList(code) {
  for (const it of (S.lists[code]?.items || [])) del(code, it.id);
  w(FS.deleteDoc(R.list(code))); leaveList(code);
}
const inviteLink = code => location.origin + location.pathname + "#liste=" + code;

/* ---------- Anmeldung ---------- */
const provider = new FA.GoogleAuthProvider();
function authError(e) {
  if (!e || ["auth/popup-closed-by-user", "auth/cancelled-popup-request"].includes(e.code)) return;
  const m = { "auth/unauthorized-domain": "Diese Adresse ist in Firebase noch nicht freigegeben (Authentication → Einstellungen → Autorisierte Domains).",
    "auth/popup-blocked": "Das Anmeldefenster wurde blockiert. Bitte Pop-ups erlauben und erneut versuchen.",
    "auth/operation-not-allowed": "Diese Anmeldeart ist in Firebase nicht aktiviert.",
    "auth/network-request-failed": "Keine Internetverbindung." }[e.code] || ("Anmeldung fehlgeschlagen (" + (e.code || e.message) + ").");
  $("#authErr").textContent = m; if (user) status(m);
}
async function googleLogin() {
  $("#authErr").textContent = "";
  try {
    if (user && user.isAnonymous) {
      try { await FA.linkWithPopup(user, provider); await user.reload(); renderAccount(); showSaved(); }
      catch (e) {
        if (e.code === "auth/credential-already-in-use") {
          try { localStorage.setItem("rezepte-pending", JSON.stringify(S.prefs.map(p => p.code))); } catch (x) {}
          const cred = FA.GoogleAuthProvider.credentialFromError(e);
          await FA.signInWithCredential(auth, cred);
        } else throw e;
      }
    } else await FA.signInWithPopup(auth, provider);
  } catch (e) { authError(e); }
}
$("#gLogin").onclick = googleLogin;
$("#guest").onclick = () => { $("#authErr").textContent = ""; FA.signInAnonymously(auth).catch(authError); };

function renderAccount() {
  if (!user) { $("#acct").innerHTML = ""; return; }
  $("#acct").innerHTML = user.isAnonymous
    ? `<span>Gast</span><button class="btn s" data-act="google">Mit Google anmelden</button>`
    : `<span>${esc(user.displayName || user.email || "Angemeldet")}</span><button class="btn s" data-act="logout">Abmelden</button>`;
}

FA.onAuthStateChanged(auth, async u => {
  user = u; uid = u ? u.uid : null; renderAccount();
  if (!u) {
    stopAll();
    if (invite) { FA.signInAnonymously(auth).catch(e => { $("#auth").hidden = false; authError(e); }); return; }
    $("#auth").hidden = false; status("Bitte anmelden."); return;
  }
  $("#auth").hidden = true;
  start();
  let codes = [];
  try { codes = JSON.parse(localStorage.getItem("rezepte-pending") || "[]"); localStorage.removeItem("rezepte-pending"); } catch (e) {}
  if (invite) codes.push(invite);
  for (const c of codes) {
    try {
      if (await joinList(c)) { if (c === invite) { cur = c; remember(c); showTab("liste"); } }
      else if (c === invite) status("Die Liste aus dem Einladungslink gibt es nicht (mehr).");
    } catch (e) { if (c === invite) status("Beitreten fehlgeschlagen – bitte mit Internet erneut öffnen."); }
  }
  if (invite) { invite = null; history.replaceState(null, "", location.pathname + location.search); }
  render();
});

/* ---------- Ansicht ---------- */
function render() {
  if (!S.lists[cur]) cur = "mine";
  $("#nR").textContent = S.recipes.length; $("#nL").textContent = L().items.filter(i => !i.done).length; $("#nF").textContent = S.foods.length;
  renderRecipes(); renderLists(); renderShop(); renderFoods();
  if (editing === null && $("#dlg").open && $("#dlg").dataset.view) showRecipe($("#dlg").dataset.view, true);
}
function listOpts(sel) { return Object.entries(S.lists).map(([k, l]) => `<option value="${esc(k)}"${k === sel ? " selected" : ""}>${esc(l.name)}${l.shared ? " (geteilt)" : ""}</option>`).join(""); }
function renderLists() {
  $("#curList").innerHTML = listOpts(cur);
  const l = L(); let h = "";
  if (panel === "create") h = `<form class="panel" id="pCreate"><h3>Neue geteilte Liste</h3><p class="note" style="margin:0">Alle, die den Link oder Code haben, sehen und bearbeiten diese Liste live mit – ohne eigenes Konto.</p>
    <div class="row"><input id="nlName" required placeholder="z. B. Familie Einkauf" style="flex:1 1 200px" aria-label="Name der Liste"><button class="btn">Erstellen</button><button type="button" class="btn g" data-act="closePanel">Abbrechen</button></div></form>`;
  else if (panel === "join") h = `<form class="panel" id="pJoin"><h3>Einer Liste beitreten</h3>
    <div class="row"><input id="jCode" required placeholder="Code, z. B. k7m2xq" style="flex:1 1 160px" aria-label="Code" autocapitalize="off" autocomplete="off"><button class="btn">Beitreten</button><button type="button" class="btn g" data-act="closePanel">Abbrechen</button></div><span class="note" id="jMsg"></span></form>`;
  else if (l.shared) h = `<div class="panel">${l.gone ? `<p style="margin:0">Diese Liste wurde gelöscht.</p>` : `<div class="row"><span>Code:</span><span class="code">${esc(cur)}</span><button class="btn s" data-act="share">Einladungslink teilen</button><span class="note" id="cMsg"></span></div>
    <p class="note" style="margin:0">Wer den Link öffnet, ist sofort in der Liste – ohne Anmeldung. Behandle Link und Code wie ein Passwort.</p>`}
    <div class="row" id="lAct"><span class="sp"></span>${l.owner === uid && !l.gone ? `<button class="btn d s" data-act="askDelList">Liste für alle löschen</button>` : ""}<button class="btn g s" data-act="leave">Liste verlassen</button></div></div>`;
  if ($("#listPanel").dataset.h !== h) { $("#listPanel").innerHTML = h; $("#listPanel").dataset.h = h; }
}
function renderRecipes() {
  const q = low($("#q").value);
  const list = S.recipes.filter(r => !q || low(r.name).includes(q) || r.ingredients.some(i => low(i.name).includes(q))).sort((a, b) => String(a.name).localeCompare(String(b.name), "de"));
  if (!S.recipes.length) { $("#rList").innerHTML = `<div class="empty"><h3>Noch keine Rezepte</h3><p>Lege dein erstes Rezept mit Zutaten an – Nährwerte und Einkaufsliste folgen von selbst.</p><button class="btn" data-act="new">+ Erstes Rezept anlegen</button></div>`; return; }
  if (!list.length) { $("#rList").innerHTML = `<div class="empty">Kein Rezept passt zu „${esc(q)}“.</div>`; return; }
  $("#rList").innerHTML = `<div class="grid">${list.map(r => { const t = totals(r), sv = r.servings || 1;
    return `<button class="rc" data-open="${esc(r.id)}"><h3>${esc(r.name)}</h3>
    <span class="note">${r.ingredients.length} Zutaten · ${esc(sv)} ${sv == 1 ? "Portion" : "Portionen"}</span>
    <span class="chips">${t.n ? `<span class="chip k">${fmt(t.k / sv)} kcal</span><span class="chip">${fmt(t.p / sv)} g Protein</span><span class="chip">pro Portion</span>` : `<span class="chip">Keine Nährwerte erfasst</span>`}</span></button>`; }).join("")}</div>`;
}
function shopAmount(i) {
  if (i.amount === "" || i.amount == null) return i.unit || "";
  let a = +i.amount, u = i.unit;
  if (u === "g" && a >= 1000) { a /= 1000; u = "kg"; } if (u === "ml" && a >= 1000) { a /= 1000; u = "l"; }
  return fmt(a) + (u ? " " + u : "");
}
function renderShop() {
  const all = L().items;
  if (!all.length) { $("#sList").innerHTML = `<div class="empty" style="max-width:640px">„${esc(L().name)}“ ist leer. Sprich oder tippe oben Artikel ein – oder öffne ein Rezept und tippe auf „Auf die Einkaufsliste“.</div>`; return; }
  const items = [...all].sort((a, b) => (a.done - b.done) || String(a.name).localeCompare(String(b.name), "de"));
  const done = all.filter(i => i.done).length;
  $("#sList").innerHTML = `<div class="slip"><ul>${items.map(i => `<li class="${i.done ? "done" : ""}">
    <input type="checkbox" data-chk="${esc(i.id)}" ${i.done ? "checked" : ""} aria-label="${esc(i.name)} erledigt">
    <span class="am">${esc(shopAmount(i))}</span>
    <span style="flex:1"><span class="nm">${esc(i.name)}</span>${Array.isArray(i.src) && i.src.length ? `<br><span class="src">für ${esc(i.src.join(", "))}</span>` : ""}</span>
    <button class="x" data-rm="${esc(i.id)}" aria-label="Entfernen">×</button></li>`).join("")}</ul></div>
    <div class="row" style="margin-top:12px;max-width:640px"><span class="note">${done} von ${all.length} erledigt</span><span class="sp"></span>
    <button class="btn g s" data-act="clearDone" ${done ? "" : "disabled"}>Erledigte entfernen</button><button class="btn d s" data-act="clearAll">Liste leeren</button></div>`;
}
function renderFoods() {
  const known = new Set(S.foods.map(f => low(f.name))); const miss = new Map();
  for (const r of S.recipes) for (const i of r.ingredients) { const k = low(i.name); if (k && !known.has(k) && !miss.has(k)) miss.set(k, i.name.trim()); }
  $("#missing").innerHTML = miss.size ? `<p class="note" style="margin:16px 0 6px">Zutaten aus deinen Rezepten ohne Nährwerte – antippen zum Eintragen:</p><div class="chips">${[...miss.values()].map(n => `<button class="btn g s" data-fill="${esc(n)}">${esc(n)}</button>`).join("")}</div>` : "";
  if (!S.foods.length) { $("#fList").innerHTML = `<div class="empty">Noch keine Lebensmittel eingetragen. Beispiel: Haferflocken – pro 100 g – 370 kcal – 13,5 g Protein.</div>`; return; }
  const list = [...S.foods].sort((a, b) => String(a.name).localeCompare(String(b.name), "de"));
  $("#fList").innerHTML = `<table><thead><tr><th>Lebensmittel</th><th class="hm">Angabe pro</th><th class="r">kcal</th><th class="r">Protein</th><th></th></tr></thead><tbody>${list.map(f => `<tr>
    <td>${esc(f.name)}<span class="note" style="display:block">${f.base === "Stk" ? "pro Stück" : "pro 100 " + esc(f.base)}</span></td><td class="hm">${f.base === "Stk" ? "1 Stück" : "100 " + esc(f.base)}</td>
    <td class="r">${fmt(f.kcal)}</td><td class="r">${fmt(f.protein)} g</td>
    <td class="r"><button class="btn g s" data-fedit="${esc(f.id)}">Ändern</button> <button class="btn d s" data-fdel="${esc(f.id)}">Löschen</button></td></tr>`).join("")}</tbody></table>`;
}
function showTab(t) {
  tab = t;
  document.querySelectorAll("nav button").forEach(x => x.setAttribute("aria-selected", x.dataset.t === t));
  for (const v of ["rezepte", "liste", "lebensmittel"]) $("#v-" + v).hidden = v !== t;
}

/* ---------- Artikel zu einer Liste ---------- */
function addItems(k, list, src) {
  const l = S.lists[k]; if (!l) return 0; let n = 0;
  for (const i of list) {
    if (!String(i.name || "").trim()) continue;
    let a = i.amount === "" || i.amount == null ? "" : +i.amount, u = i.unit || "";
    if (a !== "" && u === "kg") { a *= 1000; u = "g"; } if (a !== "" && u === "l") { a *= 1000; u = "ml"; }
    const ex = l.items.find(s => !s.done && low(s.name) === low(i.name) && s.unit === u && (a === "") === (s.amount === ""));
    if (ex) { if (a !== "") ex.amount = Math.round((+ex.amount + a) * 100) / 100; if (src) { ex.src = Array.isArray(ex.src) ? ex.src : []; if (!ex.src.includes(src)) ex.src.push(src); } put(k, ex); }
    else { const it = { id: uidGen(), name: i.name.trim(), amount: a === "" ? "" : Math.round(a * 100) / 100, unit: u, done: false, src: src ? [src] : [] }; l.items.push(it); put(k, it); }
    n++;
  }
  render(); return n;
}

/* ---------- Rezept ansehen ---------- */
const dlg = $("#dlg");
function showRecipe(id, refresh) {
  const r = S.recipes.find(x => x.id === id); if (!r) { if (refresh) dlg.close(); return; }
  const keepMsg = refresh && $("#shopMsg") ? $("#shopMsg").textContent : "", keepSv = refresh && $("#addSv") ? $("#addSv").value : null, keepTo = refresh && $("#addTo") ? $("#addTo").value : cur;
  editing = null; dlg.dataset.view = id; const fm = foodMap(), t = totals(r), sv = r.servings || 1;
  dlg.innerHTML = `<div class="dh"><h2>${esc(r.name)}</h2><button class="x" data-act="close" aria-label="Schließen">×</button></div><div class="db">
  ${t.n ? `<div class="tot"><div><b>${fmt(t.k / sv)}</b><span>kcal pro Portion</span></div><div><b>${fmt(t.p / sv)} g</b><span>Protein pro Portion</span></div><div><b>${fmt(t.k)}</b><span>kcal gesamt</span></div><div><b>${fmt(t.p)} g</b><span>Protein gesamt</span></div></div>
  ${t.n < t.of ? `<p class="note" style="margin:0">Berechnet aus ${t.n} von ${t.of} Zutaten. Fehlende Werte kannst du unter „Lebensmittel“ eintragen.</p>` : ""}` : `<p class="note" style="margin:0">Noch keine Nährwerte – trage die Zutaten unter „Lebensmittel“ ein.</p>`}
  <h3>Zutaten für ${esc(sv)} ${sv == 1 ? "Portion" : "Portionen"}</h3>
  <ul class="il">${r.ingredients.map(i => { const v = nut(i, fm); return `<li><span class="am">${i.amount ? esc(fmt(+i.amount)) + " " + esc(i.unit) : esc(i.unit || "")}</span><span>${esc(i.name)}</span><span class="nv">${v ? fmt(v.k) + " kcal · " + fmt(v.p) + " g P" : ""}</span></li>`; }).join("")}</ul>
  ${r.steps ? `<h3>Zubereitung</h3><div class="steps">${esc(r.steps)}</div>` : ""}
  <div class="row" style="background:var(--soft);padding:12px;border-radius:12px">
    <div style="flex:0 0 90px"><label for="addSv">Portionen</label><input id="addSv" type="number" min="0.5" step="0.5" value="${esc(keepSv ?? sv)}"></div>
    <div style="flex:1 1 160px"><label for="addTo">Liste</label><select id="addTo">${listOpts(S.lists[keepTo] ? keepTo : cur)}</select></div>
    <button class="btn" data-act="toShop" style="align-self:end">Auf die Einkaufsliste</button><span id="shopMsg" class="note" style="flex-basis:100%">${esc(keepMsg)}</span></div>
  <div class="row" id="rAct"><button class="btn g" data-act="edit">Bearbeiten</button><span class="sp"></span><button class="btn d" data-act="askDel">Rezept löschen</button></div></div>`;
  if (!dlg.open) dlg.showModal();
}

/* ---------- Rezept bearbeiten ---------- */
function editRecipe(id) {
  const r = id ? clone(S.recipes.find(x => x.id === id)) : { id: uidGen(), name: "", servings: 2, steps: "", ingredients: [{ name: "", amount: "", unit: "g" }] };
  editing = r; delete dlg.dataset.view;
  dlg.innerHTML = `<form id="rForm"><div class="dh"><h2>${id ? "Rezept bearbeiten" : "Neues Rezept"}</h2><button type="button" class="x" data-act="close" aria-label="Schließen">×</button></div><div class="db">
  <div class="row"><div style="flex:3 1 240px"><label for="eName">Name</label><input id="eName" required value="${esc(r.name)}" placeholder="z. B. Linsen-Bolognese"></div>
  <div style="flex:1 1 100px"><label for="eSv">Portionen</label><input id="eSv" type="number" min="1" step="1" value="${esc(r.servings)}"></div></div>
  <div><label>Zutaten</label><div id="ings" style="display:grid;gap:8px;margin-top:4px"></div>
  <button type="button" class="btn g s" data-act="addIng" style="margin-top:8px">+ Zutat</button></div>
  <div id="live" class="note"></div>
  <div><label for="eSteps">Zubereitung</label><textarea id="eSteps" placeholder="Schritt für Schritt …">${esc(r.steps)}</textarea></div>
  <div class="row"><button class="btn">Rezept speichern</button><button type="button" class="btn g" data-act="close">Abbrechen</button></div></div></form>
  <datalist id="foodNames">${S.foods.map(f => `<option value="${esc(f.name)}">`).join("")}</datalist>`;
  drawIngs(); if (!dlg.open) dlg.showModal(); $("#eName").focus();
}
function drawIngs() {
  $("#ings").innerHTML = editing.ingredients.map((i, n) => `<div class="ing">
    <input data-i="${n}" data-f="name" list="foodNames" value="${esc(i.name)}" placeholder="Zutat" aria-label="Zutat ${n + 1}">
    <input data-i="${n}" data-f="amount" type="number" step="any" min="0" value="${esc(i.amount)}" placeholder="Menge" aria-label="Menge">
    <select data-i="${n}" data-f="unit" aria-label="Einheit">${unitOpts(i.unit)}</select>
    <button type="button" class="x" data-dx="${n}" aria-label="Zutat entfernen">×</button></div>`).join("");
  live();
}
function live() {
  const t = totals({ ingredients: editing.ingredients.filter(i => i.name.trim()) }); const sv = +$("#eSv").value || 1;
  $("#live").textContent = t.n ? `Nährwerte: ${fmt(t.k)} kcal · ${fmt(t.p)} g Protein gesamt (≈ ${fmt(t.k / sv)} kcal pro Portion), aus ${t.n} von ${t.of} Zutaten.` : "Nährwerte erscheinen, sobald Zutaten unter „Lebensmittel“ erfasst sind.";
}

/* ---------- Spracheingabe (Web Speech API) ---------- */
let parsed = [], rec = null;
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
function preview() {
  parsed = parseSpeech($("#vText").value);
  $("#vPrev").innerHTML = parsed.map((p, n) => `<span class="chip"><b>${esc(p.amount !== "" ? fmt(p.amount) + " " + p.unit : "")}</b>${esc(p.name)}<button class="x" style="min-width:28px;min-height:28px;font-size:18px" data-vx="${n}" aria-label="${esc(p.name)} entfernen">×</button></span>`).join("");
  $("#vAdd").disabled = !parsed.length; $("#vAdd").textContent = parsed.length > 1 ? `${parsed.length} Artikel hinzufügen` : "Hinzufügen";
}
$("#vText").oninput = preview;
$("#vAdd").onclick = () => {
  if (rec) rec.stop();
  preview(); const n = addItems(cur, parsed);
  $("#vText").value = ""; preview(); $("#partial").textContent = n ? `✓ ${n} Artikel zu „${L().name}“ hinzugefügt` : "";
};
if (SR) {
  $("#mic").hidden = false;
  $("#vHint").textContent = "Tippe auf das Mikrofon und sprich, z. B. „zwei Liter Milch, 500 Gramm Mehl und Eier“. Danach prüfen und hinzufügen.";
  $("#mic").onclick = () => {
    if (rec) { rec.stop(); return; }
    try {
      rec = new SR(); rec.lang = "de-DE"; rec.interimResults = true; rec.continuous = false;
      rec.onresult = e => {
        let interim = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const t = e.results[i][0].transcript;
          if (e.results[i].isFinal) { const v = $("#vText"); v.value = v.value.trim() ? v.value.trim() + ", " + t.trim() : t.trim(); preview(); }
          else interim += t;
        }
        $("#partial").textContent = interim;
      };
      rec.onerror = e => {
        if (e.error === "not-allowed" || e.error === "service-not-allowed") { $("#mic").hidden = true; $("#vHint").textContent = "Mikrofon nicht erlaubt. Tipp: Nutze das Mikrofon deiner Handytastatur."; }
        else if (e.error === "no-speech") $("#partial").textContent = "Nichts gehört – bitte nochmal.";
        else if (e.error === "network") $("#partial").textContent = "Spracheingabe braucht Internet.";
      };
      rec.onend = () => { rec = null; $("#mic").classList.remove("on"); $("#mic").setAttribute("aria-label", "Spracheingabe starten"); if (!$("#partial").textContent.startsWith("Nichts")) $("#partial").textContent = ""; };
      rec.start(); $("#mic").classList.add("on"); $("#mic").setAttribute("aria-label", "Spracheingabe beenden"); $("#partial").textContent = "Ich höre zu …";
    } catch (e) { rec = null; $("#partial").textContent = "Spracheingabe konnte nicht gestartet werden."; }
  };
}

/* ---------- Import / Export ---------- */
const exportData = () => JSON.stringify({ app: "meine-rezepte", version: 1, recipes: S.recipes, foods: S.foods }, null, 1);
$("#expFile").onclick = () => {
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([exportData()], { type: "application/json" }));
  a.download = "rezepte-" + new Date().toLocaleDateString("sv-SE") + ".json"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  $("#expMsg").textContent = "Gespeichert.";
};
$("#expCopy").onclick = () => navigator.clipboard.writeText(exportData()).then(() => $("#expMsg").textContent = "Kopiert.", () => $("#expMsg").textContent = "Kopieren nicht möglich.");
$("#impBtn").onclick = () => {
  let d; try { d = JSON.parse($("#impText").value); } catch (e) { $("#impMsg").textContent = "Das ist kein gültiger Export."; return; }
  const recs = Array.isArray(d.recipes) ? d.recipes : [], foods = Array.isArray(d.foods) ? d.foods : [];
  let nr = 0, nf = 0;
  for (const r of recs) {
    if (!r || !r.name) continue;
    const x = { id: String(r.id || uidGen()).replace(/[^a-zA-Z0-9_-]/g, "") || uidGen(), name: String(r.name), servings: Math.max(1, +r.servings || 1), steps: String(r.steps || ""),
      ingredients: (Array.isArray(r.ingredients) ? r.ingredients : []).filter(i => i && i.name).map(i => ({ name: String(i.name), amount: i.amount === "" || i.amount == null ? "" : +i.amount || "", unit: UNITS.includes(i.unit) ? i.unit : "" })) };
    const k = S.recipes.findIndex(y => y.id === x.id); if (k < 0) S.recipes.push(x); else S.recipes[k] = x;
    store.saveRecipe(x); nr++;
  }
  for (const f of foods) {
    if (!f || !f.name) continue;
    const v = { name: String(f.name), base: ["g", "ml", "Stk"].includes(f.base) ? f.base : "g", kcal: +f.kcal || 0, protein: +f.protein || 0 };
    const ex = S.foods.find(y => low(y.name) === low(v.name)); if (ex) Object.assign(ex, v); else S.foods.push({ id: uidGen(), ...v }); nf++;
  }
  if (nf) store.saveFoods();
  render(); $("#impText").value = ""; $("#impMsg").textContent = `✓ ${nr} Rezepte und ${nf} Lebensmittel importiert.`;
};

/* ---------- Ereignisse ---------- */
document.querySelectorAll("nav button").forEach(b => b.onclick = () => showTab(b.dataset.t));
$("#q").oninput = renderRecipes;
$("#newR").onclick = () => editRecipe(null);
$("#curList").onchange = e => { cur = e.target.value; panel = ""; remember(cur); render(); };

dlg.addEventListener("input", e => {
  const el = e.target;
  if (el.dataset.i !== undefined) { editing.ingredients[+el.dataset.i][el.dataset.f] = el.value; live(); }
  if (el.id === "eSv") live();
});
dlg.addEventListener("submit", e => {
  e.preventDefault(); if (!editing) return;
  const r = editing; r.name = $("#eName").value.trim(); r.servings = Math.max(1, +$("#eSv").value || 1); r.steps = $("#eSteps").value;
  r.ingredients = r.ingredients.filter(i => i.name.trim()).map(i => ({ name: i.name.trim(), amount: i.amount === "" ? "" : +i.amount, unit: i.unit }));
  const k = S.recipes.findIndex(x => x.id === r.id); if (k < 0) S.recipes.push(r); else S.recipes[k] = r;
  store.saveRecipe(r); render(); showRecipe(r.id);
});
dlg.addEventListener("click", e => {
  if (e.target === dlg) { dlg.close(); return; }
  const dx = e.target.closest("[data-dx]");
  if (dx) { editing.ingredients.splice(+dx.dataset.dx, 1); if (!editing.ingredients.length) editing.ingredients.push({ name: "", amount: "", unit: "g" }); drawIngs(); return; }
  const b = e.target.closest("[data-act]"); if (!b) return;
  const a = b.dataset.act, id = dlg.dataset.view, r = S.recipes.find(x => x.id === id);
  if (a === "close") dlg.close();
  if (a === "addIng") { editing.ingredients.push({ name: "", amount: "", unit: "g" }); drawIngs(); $("#ings").lastElementChild.querySelector("input").focus(); }
  if (a === "edit") editRecipe(id);
  if (a === "toShop" && r) {
    const p = +$("#addSv").value || r.servings, k = $("#addTo").value, f = p / (r.servings || 1);
    const n = addItems(k, r.ingredients.map(i => ({ ...i, amount: i.amount === "" ? "" : +i.amount * f })), r.name);
    $("#shopMsg").textContent = `✓ ${n} Zutaten zu „${S.lists[k]?.name || ""}“ hinzugefügt`;
  }
  if (a === "askDel") $("#rAct").innerHTML = `<span class="confirm"><span>„${esc(r.name)}“ wirklich löschen?</span><button class="btn d" data-act="del">Ja, löschen</button><button class="btn g" data-act="noDel">Nein</button></span>`;
  if (a === "noDel") showRecipe(id);
  if (a === "del" && r) { S.recipes = S.recipes.filter(x => x.id !== id); store.delRecipe(id); dlg.close(); render(); }
});
dlg.addEventListener("close", () => { editing = null; delete dlg.dataset.view; });

document.addEventListener("click", e => {
  const t = e.target.closest("button,input"); if (!t || dlg.contains(t)) return; const d = t.dataset, l = L();
  if (d.open) showRecipe(d.open);
  if (d.act === "new") editRecipe(null);
  if (d.act === "google") googleLogin();
  if (d.act === "logout") FA.signOut(auth);
  if (d.vx !== undefined) { const p = parsed.slice(); p.splice(+d.vx, 1); $("#vText").value = p.map(x => (x.amount !== "" ? fmt(x.amount) + " " + x.unit + " " : "") + x.name).join(", "); preview(); }
  if (d.chk) { const i = l.items.find(x => x.id === d.chk); if (i) { i.done = t.checked; put(cur, i); render(); } }
  if (d.rm) { l.items = l.items.filter(x => x.id !== d.rm); del(cur, d.rm); render(); }
  if (d.act === "clearDone") { const gone = l.items.filter(x => x.done); l.items = l.items.filter(x => !x.done); for (const i of gone) del(cur, i.id); render(); }
  if (d.act === "clearAll") { if (t.dataset.sure) { const gone = l.items; l.items = []; for (const i of gone) del(cur, i.id); render(); } else { t.dataset.sure = 1; t.textContent = "Wirklich leeren?"; } }
  if (d.act === "showCreate") { panel = "create"; render(); $("#nlName").focus(); }
  if (d.act === "showJoin") { panel = "join"; render(); $("#jCode").focus(); }
  if (d.act === "closePanel") { panel = ""; render(); }
  if (d.act === "share") {
    const url = inviteLink(cur), text = `Unsere Einkaufsliste „${L().name}“:`;
    if (navigator.share) navigator.share({ title: "Einkaufsliste", text, url }).catch(() => {});
    else navigator.clipboard.writeText(url).then(() => $("#cMsg").textContent = "Link kopiert", () => $("#cMsg").textContent = url);
  }
  if (d.act === "leave") { const k = cur; cur = "mine"; remember(cur); leaveList(k); render(); }
  if (d.act === "askDelList") $("#lAct").innerHTML = `<span class="confirm"><span>Liste und alle Artikel für alle Mitglieder löschen?</span><button class="btn d s" data-act="delList">Ja, löschen</button><button class="btn g s" data-act="closePanel">Nein</button></span>`;
  if (d.act === "delList") { const k = cur; cur = "mine"; remember(cur); deleteList(k); render(); }
  if (d.fill) { $("#fName").value = d.fill; $("#fK").focus(); }
  if (d.fedit) { const f = S.foods.find(x => x.id === d.fedit); $("#fName").value = f.name; $("#fBase").value = f.base; $("#fK").value = f.kcal; $("#fP").value = f.protein; $("#fName").scrollIntoView({ block: "center" }); $("#fK").focus(); }
  if (d.fdel) { if (t.dataset.sure) { S.foods = S.foods.filter(x => x.id !== d.fdel); store.saveFoods(); render(); } else { t.dataset.sure = 1; t.textContent = "Sicher?"; } }
});
document.addEventListener("submit", async e => {
  const f = e.target;
  if (f.id === "pCreate") {
    e.preventDefault(); const n = $("#nlName").value.trim(); if (!n) return;
    const code = await createList(n); cur = code; panel = ""; remember(cur); render();
  }
  if (f.id === "pJoin") {
    e.preventDefault(); const c = low($("#jCode").value).replace(/[^a-z0-9]/g, ""); if (!c) return;
    $("#jMsg").textContent = "Suche Liste …";
    try { if (await joinList(c)) { cur = c; panel = ""; remember(cur); render(); } else $("#jMsg").textContent = "Keine Liste mit diesem Code gefunden."; }
    catch (x) { $("#jMsg").textContent = navigator.onLine ? "Beitreten fehlgeschlagen." : "Zum Beitreten brauchst du Internet."; }
  }
});
$("#addItem").onsubmit = e => {
  e.preventDefault(); const n = $("#liName").value.trim(); if (!n) return;
  addItems(cur, [{ name: n, amount: $("#liAm").value === "" ? "" : +$("#liAm").value, unit: $("#liUnit").value }]);
  e.target.reset(); $("#liName").focus();
};
$("#foodForm").onsubmit = e => {
  e.preventDefault(); const n = $("#fName").value.trim(); if (!n) return;
  const v = { name: n, base: $("#fBase").value, kcal: +$("#fK").value, protein: +$("#fP").value };
  const ex = S.foods.find(f => low(f.name) === low(n)); if (ex) Object.assign(ex, v); else S.foods.push({ id: uidGen(), ...v });
  store.saveFoods(); render(); e.target.reset(); $("#fName").focus();
};

/* ---------- Offline & Installation ---------- */
addEventListener("online", () => { if (user) showSaved(); });
addEventListener("offline", () => status("Offline – Änderungen werden gespeichert und später synchronisiert."));
let installEvt = null;
addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvt = e; $("#installBtn").hidden = false; });
$("#installBtn").onclick = async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice; installEvt = null; $("#installBtn").hidden = true; };
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
render();
