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
/* Geteilte Sammlungen: Einkaufslisten und Kochbücher funktionieren gleich */
const KIND = {
  list: { coll: "lists", hash: "liste", pref: "lists", mine: "Meine Liste", what: "Liste", whatA: "die Liste", el: "#listPanel", sel: "#curList" },
  book: { coll: "cookbooks", hash: "kochbuch", pref: "books", mine: "Meine Rezepte", what: "Kochbuch", whatA: "das Kochbuch", el: "#bookPanel", sel: "#curBook" }
};
const fresh = kind => ({ mine: { name: KIND[kind].mine, docs: [], shared: false } });
const S = { foods: [], list: fresh("list"), book: fresh("book"), prefs: { lists: [], books: [] } };
let user = null, uid = null, editing = null;
const panel = { list: "", book: "" };
const cur = { list: "mine", book: "mine" };
try { Object.assign(cur, JSON.parse(localStorage.getItem("rezepte-cur2") || "{}")); } catch (e) {}
const $ = s => document.querySelector(s);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clone = v => JSON.parse(JSON.stringify(v ?? null));
const uidGen = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const low = s => String(s || "").trim().toLowerCase();
const fmt = n => (Math.round(n * 10) / 10).toLocaleString("de-DE");
const fmtA = n => n.toLocaleString("de-DE", { maximumFractionDigits: n < 10 ? 2 : n < 100 ? 1 : 0 });
const unitOpts = sel => UNITS.map(u => `<option${u === sel ? " selected" : ""}>${u}</option>`).join("");
const C = kind => S[kind][cur[kind]] || S[kind].mine;
const L = () => C("list"), B = () => C("book");
const allRecipes = () => Object.values(S.book).flatMap(b => b.docs);
const status = t => { $("#status").textContent = t; };
const remember = () => { try { localStorage.setItem("rezepte-cur2", JSON.stringify(cur)); } catch (e) {} };
const IMG = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const safeImg = s => typeof s === "string" && IMG.test(s) ? s : "";
$("#liUnit").innerHTML = `<option value="">–</option>` + unitOpts("");

/* Einladungslinks: …/#liste=CODE oder …/#kochbuch=CODE */
let invite = null;
{ const m = location.hash.match(/(liste|kochbuch)=([a-z0-9]{4,12})/i);
  if (m) invite = { kind: m[1].toLowerCase() === "liste" ? "list" : "book", code: m[2].toLowerCase() }; }
if (invite) $("#authText").textContent = `Du wurdest zu einem gemeinsamen ${invite.kind === "list" ? "Einkaufszettel" : "Kochbuch"} eingeladen. Einen Moment …`;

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
  docs: (kind, k) => kind === "list"
    ? (k === "mine" ? FS.collection(db, "users", uid, "shop") : FS.collection(db, "lists", k, "items"))
    : (k === "mine" ? FS.collection(db, "users", uid, "recipes") : FS.collection(db, "cookbooks", k, "recipes")),
  photos: k => k === "mine" ? FS.collection(db, "users", uid, "photos") : FS.collection(db, "cookbooks", k, "photos"),
  meta: (kind, k) => FS.doc(db, KIND[kind].coll, k),
  foods: () => FS.doc(db, "users", uid, "meta", "foods"),
  prefs: () => FS.doc(db, "users", uid, "meta", "prefs")
};
const w = p => p.catch(e => { console.error(e); status(e && e.code === "permission-denied" ? "Keine Berechtigung zum Speichern – sind die Firestore-Regeln aktuell?" : "Speichern fehlgeschlagen" + (e && e.code ? " (" + e.code + ")" : "") + "."); });
const putDoc = (kind, k, d) => { const v = clone(d); delete v.id; return w(FS.setDoc(FS.doc(R.docs(kind, k), d.id), v)); };
const delDoc = (kind, k, id) => w(FS.deleteDoc(FS.doc(R.docs(kind, k), id)));
const put = (k, it) => putDoc("list", k, it), del = (k, id) => delDoc("list", k, id);
const saveFoods = () => w(FS.setDoc(R.foods(), { items: clone(S.foods) }));
const savePrefs = () => w(FS.setDoc(R.prefs(), clone(S.prefs)));
const savePhoto = (k, id, data) => w(FS.setDoc(FS.doc(R.photos(k), id), { data }));
const delPhoto = (k, id) => w(FS.deleteDoc(FS.doc(R.photos(k), id)));
const photoCache = {};
async function loadPhoto(k, id) {
  const key = k + "/" + id; if (photoCache[key]) return photoCache[key];
  try { const s = await FS.getDoc(FS.doc(R.photos(k), id)); const d = s.exists() ? safeImg(s.data().data) : ""; if (d) photoCache[key] = d; return d; }
  catch (e) { return ""; }
}

let subs = {}, mainSubs = [];
function stopAll() { mainSubs.forEach(f => f()); mainSubs = []; Object.values(subs).forEach(f => f()); subs = {}; }
function subShared(kind, k) {
  const key = kind + ":" + k; if (subs[key]) return;
  S[kind][k] = S[kind][k] || { name: k === "mine" ? KIND[kind].mine : "…", docs: [], shared: k !== "mine" };
  const u = [FS.onSnapshot(R.docs(kind, k), s => {
    if (!S[kind][k]) return;
    S[kind][k].docs = s.docs.map(d => ({ ...clone(d.data()), id: d.id })); loaded(key); render();
  }, e => { console.error(e); if (S[kind][k]) { S[kind][k].gone = k !== "mine"; render(); } loaded(key); })];
  if (k !== "mine") u.push(FS.onSnapshot(R.meta(kind, k), s => {
    const c = S[kind][k]; if (!c) return;
    if (s.exists()) { const d = s.data(); c.name = String(d.name || KIND[kind].what); c.owner = d.owner; c.gone = false; }
    else if (!s.metadata.fromCache) c.gone = true;
    render();
  }, () => {}));
  subs[key] = () => u.forEach(f => f());
}
function unsubShared(kind, k) { const key = kind + ":" + k; if (subs[key]) { subs[key](); delete subs[key]; } delete S[kind][k]; }

let waiting = new Set(), loadTimer = null;
function loaded(k) {
  waiting.delete(k);
  if (!waiting.size && loadTimer) { clearTimeout(loadTimer); loadTimer = null; showSaved(); }
}
function showSaved() {
  if (!navigator.onLine) return status("Offline – Änderungen werden gespeichert und später synchronisiert.");
  status(user && user.isAnonymous ? "Als Gast angemeldet: Deine Daten sind an dieses Gerät gebunden. Melde dich mit Google an, um sie überall zu haben." : "Synchronisiert. Eigene Rezepte sind privat – Geteiltes sieht jeder mit dem Code.");
}
function start() {
  stopAll();
  S.foods = []; S.prefs = { lists: [], books: [] }; S.list = fresh("list"); S.book = fresh("book");
  waiting = new Set(["f", "list:mine", "book:mine"]);
  status("Lade deine Daten …");
  loadTimer = setTimeout(() => { loadTimer = null; status(navigator.onLine ? "Daten noch nicht erreichbar – Anzeige ist evtl. nicht aktuell." : "Offline – du siehst den zuletzt gespeicherten Stand."); }, 10000);
  mainSubs.push(FS.onSnapshot(R.foods(), s => { S.foods = s.exists() ? clone(s.data().items || []) : []; loaded("f"); render(); }, () => loaded("f")));
  mainSubs.push(FS.onSnapshot(R.prefs(), s => {
    const d = s.exists() ? clone(s.data()) : {};
    S.prefs = { lists: Array.isArray(d.lists) ? d.lists : [], books: Array.isArray(d.books) ? d.books : [] };
    for (const kind of ["list", "book"]) {
      const keep = new Set(S.prefs[KIND[kind].pref].map(p => p.code));
      for (const c of keep) subShared(kind, c);
      for (const k of Object.keys(S[kind])) if (k !== "mine" && !keep.has(k)) unsubShared(kind, k);
    }
    render();
  }, () => {}));
  subShared("list", "mine"); subShared("book", "mine");
  render();
}

/* geteilte Listen & Kochbücher */
function createShared(kind, name) {
  const code = Array.from({ length: 6 }, () => "abcdefghjkmnpqrstuvwxyz23456789"[Math.floor(Math.random() * 31)]).join("");
  w(FS.setDoc(R.meta(kind, code), { name, owner: uid, created: Date.now() }));
  S.prefs[KIND[kind].pref].push({ code, name }); savePrefs();
  subShared(kind, code); Object.assign(S[kind][code], { name, owner: uid });
  return code;
}
async function joinShared(kind, code) {
  const s = await FS.getDoc(R.meta(kind, code));
  if (!s.exists()) return false;
  const arr = S.prefs[KIND[kind].pref];
  if (!arr.some(p => p.code === code)) { arr.push({ code, name: String(s.data().name || "") }); savePrefs(); subShared(kind, code); }
  return true;
}
function leaveShared(kind, code) { S.prefs[KIND[kind].pref] = S.prefs[KIND[kind].pref].filter(p => p.code !== code); savePrefs(); unsubShared(kind, code); }
function deleteShared(kind, code) {
  for (const d of (S[kind][code]?.docs || [])) { delDoc(kind, code, d.id); if (kind === "book" && d.thumb) delPhoto(code, d.id); }
  w(FS.deleteDoc(R.meta(kind, code))); leaveShared(kind, code);
}
const inviteLink = (kind, code) => location.origin + location.pathname + "#" + KIND[kind].hash + "=" + code;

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
          try { localStorage.setItem("rezepte-pending2", JSON.stringify(S.prefs)); } catch (x) {}
          await FA.signInWithCredential(auth, FA.GoogleAuthProvider.credentialFromError(e));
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
  const todo = [];
  try {
    const p = JSON.parse(localStorage.getItem("rezepte-pending2") || "null"); localStorage.removeItem("rezepte-pending2");
    if (p) for (const kind of ["list", "book"]) for (const x of (p[KIND[kind].pref] || [])) todo.push({ kind, code: x.code });
  } catch (e) {}
  if (invite) todo.push(invite);
  for (const t of todo) {
    const isInv = t === invite;
    try {
      if (await joinShared(t.kind, t.code)) { if (isInv) { cur[t.kind] = t.code; remember(); showTab(t.kind === "list" ? "liste" : "rezepte"); } }
      else if (isInv) status(`${KIND[t.kind].what} aus dem Einladungslink gibt es nicht (mehr).`);
    } catch (e) { if (isInv) status("Beitreten fehlgeschlagen – bitte mit Internet erneut öffnen."); }
  }
  if (invite) { invite = null; history.replaceState(null, "", location.pathname + location.search); }
  render();
});

/* ---------- Ansicht ---------- */
function render() {
  for (const kind of ["list", "book"]) if (!S[kind][cur[kind]]) cur[kind] = "mine";
  $("#nR").textContent = B().docs.length; $("#nL").textContent = L().docs.filter(i => !i.done).length; $("#nF").textContent = S.foods.length;
  renderRecipes(); renderShared("list"); renderShared("book"); renderShop(); renderFoods();
  if (editing === null && $("#dlg").open && $("#dlg").dataset.view) showRecipe($("#dlg").dataset.view, true);
}
function opts(kind, sel) { return Object.entries(S[kind]).map(([k, c]) => `<option value="${esc(k)}"${k === sel ? " selected" : ""}>${esc(c.name)}${c.shared ? " (geteilt)" : ""}</option>`).join(""); }
function renderShared(kind) {
  const K = KIND[kind], c = C(kind), p = panel[kind]; let h = "";
  $(K.sel).innerHTML = opts(kind, cur[kind]);
  if (p === "create") h = `<form class="panel" data-form="create" data-k="${kind}"><h3>${kind === "list" ? "Neue geteilte Liste" : "Neues geteiltes Kochbuch"}</h3><p class="note" style="margin:0">Alle, die den Link oder Code haben, sehen und bearbeiten ${K.whatA} live mit – ohne eigenes Konto.</p>
    <div class="row"><input name="n" required placeholder="${kind === "list" ? "z. B. Familie Einkauf" : "z. B. Familienrezepte"}" style="flex:1 1 200px" aria-label="Name"><button class="btn">Erstellen</button><button type="button" class="btn g" data-act="closePanel" data-k="${kind}">Abbrechen</button></div></form>`;
  else if (p === "join") h = `<form class="panel" data-form="join" data-k="${kind}"><h3>${kind === "list" ? "Einer Liste beitreten" : "Einem Kochbuch beitreten"}</h3>
    <div class="row"><input name="c" required placeholder="Code, z. B. k7m2xq" style="flex:1 1 160px" aria-label="Code" autocapitalize="off" autocomplete="off"><button class="btn">Beitreten</button><button type="button" class="btn g" data-act="closePanel" data-k="${kind}">Abbrechen</button></div><span class="note" data-msg></span></form>`;
  else if (c.shared) h = `<div class="panel">${c.gone ? `<p style="margin:0">${K.what === "Liste" ? "Diese Liste" : "Dieses Kochbuch"} wurde gelöscht oder ist nicht erreichbar.</p>` : `<div class="row"><span>Code:</span><span class="code">${esc(cur[kind])}</span><button class="btn s" data-act="share" data-k="${kind}">Einladungslink teilen</button><span class="note" data-msg></span></div>
    <p class="note" style="margin:0">Wer den Link öffnet, ist sofort dabei – ohne Anmeldung. Behandle Link und Code wie ein Passwort.</p>`}
    <div class="row" data-acts><span class="sp"></span>${c.owner === uid && !c.gone ? `<button class="btn d s" data-act="askDelShared" data-k="${kind}">Für alle löschen</button>` : ""}<button class="btn g s" data-act="leave" data-k="${kind}">${kind === "list" ? "Liste" : "Kochbuch"} verlassen</button></div></div>`;
  const el = $(K.el); if (el.dataset.h !== h) { el.innerHTML = h; el.dataset.h = h; }
}
function renderRecipes() {
  const q = low($("#q").value), all = B().docs;
  const list = all.filter(r => !q || low(r.name).includes(q) || r.ingredients.some(i => low(i.name).includes(q))).sort((a, b) => String(a.name).localeCompare(String(b.name), "de"));
  if (!all.length) { $("#rList").innerHTML = `<div class="empty"><h3>${B().shared ? "Dieses Kochbuch ist noch leer" : "Noch keine Rezepte"}</h3><p>Lege ein Rezept mit Zutaten an – Nährwerte und Einkaufsliste folgen von selbst.${B().shared ? " Alle Mitglieder sehen es sofort." : ""}</p><button class="btn" data-act="new">+ Rezept anlegen</button></div>`; return; }
  if (!list.length) { $("#rList").innerHTML = `<div class="empty">Kein Rezept passt zu „${esc(q)}“.</div>`; return; }
  $("#rList").innerHTML = `<div class="grid">${list.map(r => { const t = totals(r), sv = r.servings || 1, th = safeImg(r.thumb);
    return `<button class="rc${th ? " has-ph" : ""}" data-open="${esc(r.id)}">${th ? `<span class="ph"><img src="${th}" alt=""></span>` : ""}<h3>${esc(r.name)}</h3>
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
  const all = L().docs;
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
  for (const r of allRecipes()) for (const i of r.ingredients) { const k = low(i.name); if (k && !known.has(k) && !miss.has(k)) miss.set(k, i.name.trim()); }
  $("#missing").innerHTML = miss.size ? `<p class="note" style="margin:16px 0 6px">Zutaten aus deinen Rezepten ohne Nährwerte – antippen zum Eintragen:</p><div class="chips">${[...miss.values()].map(n => `<button class="btn g s" data-fill="${esc(n)}">${esc(n)}</button>`).join("")}</div>` : "";
  if (!S.foods.length) { $("#fList").innerHTML = `<div class="empty">Noch keine Lebensmittel eingetragen. Beispiel: Haferflocken – pro 100 g – 370 kcal – 13,5 g Protein.</div>`; return; }
  const list = [...S.foods].sort((a, b) => String(a.name).localeCompare(String(b.name), "de"));
  $("#fList").innerHTML = `<table><thead><tr><th>Lebensmittel</th><th class="hm">Angabe pro</th><th class="r">kcal</th><th class="r">Protein</th><th></th></tr></thead><tbody>${list.map(f => `<tr>
    <td>${esc(f.name)}<span class="note" style="display:block">${f.base === "Stk" ? "pro Stück" : "pro 100 " + esc(f.base)}</span></td><td class="hm">${f.base === "Stk" ? "1 Stück" : "100 " + esc(f.base)}</td>
    <td class="r">${fmt(f.kcal)}</td><td class="r">${fmt(f.protein)} g</td>
    <td class="r"><button class="btn g s" data-fedit="${esc(f.id)}">Ändern</button> <button class="btn d s" data-fdel="${esc(f.id)}">Löschen</button></td></tr>`).join("")}</tbody></table>`;
}
function showTab(t) {
  document.querySelectorAll("nav button").forEach(x => x.setAttribute("aria-selected", x.dataset.t === t));
  for (const v of ["rezepte", "liste", "lebensmittel"]) $("#v-" + v).hidden = v !== t;
}

/* ---------- Artikel zu einer Liste ---------- */
function addItems(k, list, src) {
  const l = S.list[k]; if (!l) return 0; let n = 0;
  for (const i of list) {
    if (!String(i.name || "").trim()) continue;
    let a = i.amount === "" || i.amount == null ? "" : +i.amount, u = i.unit || "";
    if (a !== "" && u === "kg") { a *= 1000; u = "g"; } if (a !== "" && u === "l") { a *= 1000; u = "ml"; }
    const ex = l.docs.find(s => !s.done && low(s.name) === low(i.name) && s.unit === u && (a === "") === (s.amount === ""));
    if (ex) { if (a !== "") ex.amount = Math.round((+ex.amount + a) * 100) / 100; if (src) { ex.src = Array.isArray(ex.src) ? ex.src : []; if (!ex.src.includes(src)) ex.src.push(src); } put(k, ex); }
    else { const it = { id: uidGen(), name: i.name.trim(), amount: a === "" ? "" : Math.round(a * 100) / 100, unit: u, done: false, src: src ? [src] : [] }; l.docs.push(it); put(k, it); }
    n++;
  }
  render(); return n;
}

/* ---------- Rezept ansehen (mit Portionen-Umrechnung) ---------- */
const dlg = $("#dlg");
let viewSv = null;
function showRecipe(id, refresh) {
  const r = B().docs.find(x => x.id === id); if (!r) { if (refresh) dlg.close(); return; }
  const keepMsg = refresh && $("#shopMsg") ? $("#shopMsg").textContent : "", keepTo = refresh && $("#addTo") ? $("#addTo").value : cur.list;
  const keepCp = refresh && $("#cpMsg") ? $("#cpMsg").textContent : "";
  if (!refresh || dlg.dataset.view !== id) viewSv = r.servings || 1;
  editing = null; dlg.dataset.view = id;
  const fm = foodMap(), t = totals(r), sv = r.servings || 1, f = viewSv / sv, th = safeImg(r.thumb), book = cur.book;
  const others = Object.entries(S.book).filter(([k, b]) => k !== book && !b.gone);
  dlg.innerHTML = `<div class="dh"><h2>${esc(r.name)}</h2><button class="x" data-act="close" aria-label="Schließen">×</button></div><div class="db">
  ${th ? `<div class="hero"><img id="vImg" src="${th}" alt="Foto: ${esc(r.name)}"></div>` : ""}
  ${t.n ? `<div class="tot"><div><b>${fmt(t.k / sv)}</b><span>kcal pro Portion</span></div><div><b>${fmt(t.p / sv)} g</b><span>Protein pro Portion</span></div><div><b>${fmt(t.k * f)}</b><span>kcal für ${fmtA(viewSv)} ${viewSv == 1 ? "Portion" : "Portionen"}</span></div><div><b>${fmt(t.p * f)} g</b><span>Protein für ${fmtA(viewSv)}</span></div></div>
  ${t.n < t.of ? `<p class="note" style="margin:0">Berechnet aus ${t.n} von ${t.of} Zutaten. Fehlende Werte kannst du unter „Lebensmittel“ eintragen.</p>` : ""}` : `<p class="note" style="margin:0">Noch keine Nährwerte – trage die Zutaten unter „Lebensmittel“ ein.</p>`}
  <div class="ihead"><h3>Zutaten für</h3><span class="step"><button data-act="svMinus" aria-label="Weniger Portionen">−</button><output id="svOut">${fmtA(viewSv)}</output><button data-act="svPlus" aria-label="Mehr Portionen">+</button></span><h3>${viewSv == 1 ? "Portion" : "Portionen"}</h3>${f !== 1 ? `<button class="btn g s" data-act="svReset">Original: ${esc(sv)}</button>` : ""}</div>
  <ul class="il">${r.ingredients.map(i => { const a = i.amount === "" || i.amount == null ? "" : +i.amount * f, v = nut({ ...i, amount: a }, fm);
    return `<li><span class="am">${a !== "" && a ? esc(fmtA(a)) + " " + esc(i.unit) : esc(i.unit || "")}</span><span>${esc(i.name)}</span><span class="nv">${v ? fmt(v.k) + " kcal · " + fmt(v.p) + " g P" : ""}</span></li>`; }).join("")}</ul>
  ${r.steps ? `<h3>Zubereitung</h3><div class="steps">${esc(r.steps)}</div>` : ""}
  <div class="row" style="background:var(--soft);padding:12px;border-radius:12px">
    <div style="flex:1 1 160px"><label for="addTo">Zutaten für ${fmtA(viewSv)} ${viewSv == 1 ? "Portion" : "Portionen"} auf</label><select id="addTo">${opts("list", S.list[keepTo] ? keepTo : cur.list)}</select></div>
    <button class="btn" data-act="toShop" style="align-self:end">Auf die Einkaufsliste</button><span id="shopMsg" class="note" style="flex-basis:100%">${esc(keepMsg)}</span></div>
  ${others.length ? `<div class="row"><div style="flex:1 1 160px"><label for="cpTo">In anderes Kochbuch kopieren</label><select id="cpTo">${others.map(([k, b]) => `<option value="${esc(k)}">${esc(b.name)}${b.shared ? " (geteilt)" : ""}</option>`).join("")}</select></div><button class="btn g" data-act="copyTo" style="align-self:end">Kopieren</button><span id="cpMsg" class="note" style="flex-basis:100%">${esc(keepCp)}</span></div>` : ""}
  <div class="row" id="rAct"><button class="btn g" data-act="edit">Bearbeiten</button><span class="sp"></span><button class="btn d" data-act="askDel">Rezept löschen</button></div></div>`;
  if (!dlg.open) dlg.showModal();
  if (th) loadPhoto(book, id).then(d => { const im = $("#vImg"); if (d && im && dlg.dataset.view === id) im.src = d; });
}

/* ---------- Fotos ---------- */
async function resizeImage(file, max, quality) {
  let src;
  try { src = await createImageBitmap(file); }
  catch (e) { src = await new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = URL.createObjectURL(file); }); }
  const w0 = src.width, h0 = src.height, s = Math.min(1, max / Math.max(w0, h0));
  const c = document.createElement("canvas"); c.width = Math.round(w0 * s); c.height = Math.round(h0 * s);
  c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", quality);
}

/* ---------- Rezept bearbeiten ---------- */
function editRecipe(id) {
  const r = id ? clone(B().docs.find(x => x.id === id)) : { id: uidGen(), name: "", servings: 2, steps: "", thumb: "", ingredients: [{ name: "", amount: "", unit: "g" }] };
  r.thumb = safeImg(r.thumb);
  editing = r; delete dlg.dataset.view;
  dlg.innerHTML = `<form id="rForm"><div class="dh"><h2>${id ? "Rezept bearbeiten" : "Neues Rezept"}</h2><button type="button" class="x" data-act="close" aria-label="Schließen">×</button></div><div class="db">
  ${B().shared ? `<p class="note" style="margin:0">Wird im geteilten Kochbuch „${esc(B().name)}“ gespeichert – alle Mitglieder sehen es.</p>` : ""}
  <div class="row"><div style="flex:3 1 240px"><label for="eName">Name</label><input id="eName" required value="${esc(r.name)}" placeholder="z. B. Linsen-Bolognese"></div>
  <div style="flex:1 1 100px"><label for="eSv">Portionen</label><input id="eSv" type="number" min="1" step="1" value="${esc(r.servings)}"></div></div>
  <div><label>Foto</label><div class="photo" id="photoBox"></div></div>
  <div><label>Zutaten</label><div id="ings" style="display:grid;gap:8px;margin-top:4px"></div>
  <button type="button" class="btn g s" data-act="addIng" style="margin-top:8px">+ Zutat</button></div>
  <div id="live" class="note"></div>
  <div><label for="eSteps">Zubereitung</label><textarea id="eSteps" placeholder="Schritt für Schritt …">${esc(r.steps)}</textarea></div>
  <div class="row"><button class="btn" id="saveR">Rezept speichern</button><button type="button" class="btn g" data-act="close">Abbrechen</button></div></div></form>
  <datalist id="foodNames">${S.foods.map(f => `<option value="${esc(f.name)}">`).join("")}</datalist>`;
  drawPhoto(); drawIngs(); if (!dlg.open) dlg.showModal(); $("#eName").focus();
}
function drawPhoto() {
  const th = editing._photo || editing.thumb;
  $("#photoBox").innerHTML = `${th ? `<img src="${safeImg(th)}" alt="Vorschau">` : ""}
    <label class="btn g s" for="ePhoto">${th ? "Foto ändern" : "+ Foto hinzufügen"}</label><input type="file" id="ePhoto" accept="image/*" hidden>
    ${th ? `<button type="button" class="btn d s" data-act="rmPhoto">Foto entfernen</button>` : ""}<span class="note" id="phMsg"></span>`;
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
dlg.addEventListener("change", async e => {
  if (e.target.id !== "ePhoto" || !editing) return;
  const file = e.target.files && e.target.files[0]; if (!file) return;
  $("#phMsg").textContent = "Foto wird verkleinert …"; $("#saveR").disabled = true;
  try {
    const full = await resizeImage(file, 1200, 0.72), thumb = await resizeImage(file, 480, 0.6);
    if (!editing) return;
    editing._photo = full; editing.thumb = thumb; editing._photoDel = false; drawPhoto();
  } catch (x) { $("#phMsg").textContent = "Dieses Bild konnte nicht gelesen werden."; }
  finally { if ($("#saveR")) $("#saveR").disabled = false; }
});

function saveRecipe(book, r) {
  const v = clone(r); delete v._photo; delete v._photoDel; delete v.id;
  w(FS.setDoc(FS.doc(R.docs("book", book), r.id), v));
  if (r._photo) { savePhoto(book, r.id, r._photo); photoCache[book + "/" + r.id] = r._photo; }
  if (r._photoDel) { delPhoto(book, r.id); delete photoCache[book + "/" + r.id]; }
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
  preview(); const n = addItems(cur.list, parsed);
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

/* ---------- Import / Export (eigene Rezepte) ---------- */
const exportData = () => JSON.stringify({ app: "meine-rezepte", version: 1, recipes: S.book.mine.docs, foods: S.foods }, null, 1);
$("#expFile").onclick = () => {
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([exportData()], { type: "application/json" }));
  a.download = "rezepte-" + new Date().toLocaleDateString("sv-SE") + ".json"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  $("#expMsg").textContent = "Gespeichert (ohne große Fotos).";
};
$("#expCopy").onclick = () => navigator.clipboard.writeText(exportData()).then(() => $("#expMsg").textContent = "Kopiert.", () => $("#expMsg").textContent = "Kopieren nicht möglich.");
$("#impBtn").onclick = () => {
  let d; try { d = JSON.parse($("#impText").value); } catch (e) { $("#impMsg").textContent = "Das ist kein gültiger Export."; return; }
  const recs = Array.isArray(d.recipes) ? d.recipes : [], foods = Array.isArray(d.foods) ? d.foods : [];
  let nr = 0, nf = 0; const mine = S.book.mine.docs;
  for (const r of recs) {
    if (!r || !r.name) continue;
    const x = { id: String(r.id || "").replace(/[^a-zA-Z0-9_-]/g, "") || uidGen(), name: String(r.name), servings: Math.max(1, +r.servings || 1), steps: String(r.steps || ""), thumb: safeImg(r.thumb),
      ingredients: (Array.isArray(r.ingredients) ? r.ingredients : []).filter(i => i && i.name).map(i => ({ name: String(i.name), amount: i.amount === "" || i.amount == null ? "" : +i.amount || "", unit: UNITS.includes(i.unit) ? i.unit : "" })) };
    const k = mine.findIndex(y => y.id === x.id); if (k < 0) mine.push(x); else mine[k] = x;
    saveRecipe("mine", x); nr++;
  }
  for (const f of foods) {
    if (!f || !f.name) continue;
    const v = { name: String(f.name), base: ["g", "ml", "Stk"].includes(f.base) ? f.base : "g", kcal: +f.kcal || 0, protein: +f.protein || 0 };
    const ex = S.foods.find(y => low(y.name) === low(v.name)); if (ex) Object.assign(ex, v); else S.foods.push({ id: uidGen(), ...v }); nf++;
  }
  if (nf) saveFoods();
  render(); $("#impText").value = ""; $("#impMsg").textContent = `✓ ${nr} Rezepte und ${nf} Lebensmittel in „Meine Rezepte“ importiert.`;
};

/* ---------- Ereignisse ---------- */
document.querySelectorAll("nav button").forEach(b => b.onclick = () => showTab(b.dataset.t));
$("#q").oninput = renderRecipes;
$("#newR").onclick = () => editRecipe(null);
$("#curList").onchange = e => { cur.list = e.target.value; panel.list = ""; remember(); render(); };
$("#curBook").onchange = e => { cur.book = e.target.value; panel.book = ""; remember(); render(); };

dlg.addEventListener("input", e => {
  const el = e.target;
  if (el.dataset.i !== undefined) { editing.ingredients[+el.dataset.i][el.dataset.f] = el.value; live(); }
  if (el.id === "eSv") live();
});
dlg.addEventListener("submit", e => {
  e.preventDefault(); if (!editing) return;
  const r = editing; r.name = $("#eName").value.trim(); r.servings = Math.max(1, +$("#eSv").value || 1); r.steps = $("#eSteps").value;
  r.ingredients = r.ingredients.filter(i => i.name.trim()).map(i => ({ name: i.name.trim(), amount: i.amount === "" ? "" : +i.amount, unit: i.unit }));
  const docs = B().docs, k = docs.findIndex(x => x.id === r.id);
  saveRecipe(cur.book, r);
  const shown = clone(r); delete shown._photo; delete shown._photoDel;
  if (k < 0) docs.push(shown); else docs[k] = shown;
  render(); showRecipe(r.id);
});
dlg.addEventListener("click", async e => {
  if (e.target === dlg) { dlg.close(); return; }
  const dx = e.target.closest("[data-dx]");
  if (dx) { editing.ingredients.splice(+dx.dataset.dx, 1); if (!editing.ingredients.length) editing.ingredients.push({ name: "", amount: "", unit: "g" }); drawIngs(); return; }
  const b = e.target.closest("[data-act]"); if (!b) return;
  const a = b.dataset.act, id = dlg.dataset.view, book = cur.book, r = B().docs.find(x => x.id === id);
  if (a === "close") dlg.close();
  if (a === "addIng") { editing.ingredients.push({ name: "", amount: "", unit: "g" }); drawIngs(); $("#ings").lastElementChild.querySelector("input").focus(); }
  if (a === "rmPhoto") { editing._photo = null; editing.thumb = ""; editing._photoDel = true; drawPhoto(); }
  if (a === "edit") editRecipe(id);
  if (a === "svMinus" || a === "svPlus" || a === "svReset") {
    const step = viewSv <= 1 ? 0.5 : 1;
    viewSv = a === "svReset" ? (r.servings || 1) : Math.max(0.5, Math.min(99, viewSv + (a === "svPlus" ? step : -step)));
    if (a === "svMinus" && viewSv > 1 && viewSv % 1) viewSv = Math.floor(viewSv);
    showRecipe(id, true);
  }
  if (a === "toShop" && r) {
    const k = $("#addTo").value, f = viewSv / (r.servings || 1);
    const n = addItems(k, r.ingredients.map(i => ({ ...i, amount: i.amount === "" ? "" : +i.amount * f })), r.name);
    $("#shopMsg").textContent = `✓ ${n} Zutaten (für ${fmtA(viewSv)} ${viewSv == 1 ? "Portion" : "Portionen"}) zu „${S.list[k]?.name || ""}“ hinzugefügt`;
  }
  if (a === "copyTo" && r) {
    const to = $("#cpTo").value, x = clone(r); x.id = uidGen();
    if (r.thumb) { const full = await loadPhoto(book, r.id); if (full) x._photo = full; }
    saveRecipe(to, x); const c = clone(x); delete c._photo; S.book[to]?.docs.push(c);
    $("#cpMsg").textContent = `✓ In „${S.book[to]?.name || ""}“ kopiert`;
  }
  if (a === "askDel") $("#rAct").innerHTML = `<span class="confirm"><span>„${esc(r.name)}“ wirklich löschen?${B().shared ? " (für alle Mitglieder)" : ""}</span><button class="btn d" data-act="del">Ja, löschen</button><button class="btn g" data-act="noDel">Nein</button></span>`;
  if (a === "noDel") showRecipe(id, true);
  if (a === "del" && r) { B().docs = B().docs.filter(x => x.id !== id); delDoc("book", book, id); if (r.thumb) delPhoto(book, id); dlg.close(); render(); }
});
dlg.addEventListener("close", () => { editing = null; delete dlg.dataset.view; });

document.addEventListener("click", e => {
  const t = e.target.closest("button,input"); if (!t || dlg.contains(t)) return; const d = t.dataset, l = L(), kind = d.k;
  if (d.open) showRecipe(d.open);
  if (d.act === "new") editRecipe(null);
  if (d.act === "google") googleLogin();
  if (d.act === "logout") FA.signOut(auth);
  if (d.vx !== undefined) { const p = parsed.slice(); p.splice(+d.vx, 1); $("#vText").value = p.map(x => (x.amount !== "" ? fmt(x.amount) + " " + x.unit + " " : "") + x.name).join(", "); preview(); }
  if (d.chk) { const i = l.docs.find(x => x.id === d.chk); if (i) { i.done = t.checked; put(cur.list, i); render(); } }
  if (d.rm) { l.docs = l.docs.filter(x => x.id !== d.rm); del(cur.list, d.rm); render(); }
  if (d.act === "clearDone") { const gone = l.docs.filter(x => x.done); l.docs = l.docs.filter(x => !x.done); for (const i of gone) del(cur.list, i.id); render(); }
  if (d.act === "clearAll") { if (t.dataset.sure) { const gone = l.docs; l.docs = []; for (const i of gone) del(cur.list, i.id); render(); } else { t.dataset.sure = 1; t.textContent = "Wirklich leeren?"; } }
  if (!kind || !KIND[kind]) { /* keine Sammlungs-Aktion */ }
  else {
    const box = $(KIND[kind].el);
    if (d.act === "showCreate") { panel[kind] = "create"; render(); box.querySelector("input").focus(); }
    if (d.act === "showJoin") { panel[kind] = "join"; render(); box.querySelector("input").focus(); }
    if (d.act === "closePanel") { panel[kind] = ""; box.dataset.h = ""; render(); }
    if (d.act === "share") {
      const url = inviteLink(kind, cur[kind]), text = kind === "list" ? `Unsere Einkaufsliste „${C(kind).name}“:` : `Unser Kochbuch „${C(kind).name}“:`;
      const msg = box.querySelector("[data-msg]");
      if (navigator.share) navigator.share({ title: KIND[kind].what, text, url }).catch(() => {});
      else navigator.clipboard.writeText(url).then(() => msg.textContent = "Link kopiert", () => msg.textContent = url);
    }
    if (d.act === "leave") { const k = cur[kind]; cur[kind] = "mine"; remember(); leaveShared(kind, k); render(); }
    if (d.act === "askDelShared") box.querySelector("[data-acts]").innerHTML = `<span class="confirm"><span>${kind === "list" ? "Liste und alle Artikel" : "Kochbuch und alle Rezepte"} für alle Mitglieder löschen?</span><button class="btn d s" data-act="delShared" data-k="${kind}">Ja, löschen</button><button class="btn g s" data-act="closePanel" data-k="${kind}">Nein</button></span>`;
    if (d.act === "delShared") { const k = cur[kind]; cur[kind] = "mine"; remember(); deleteShared(kind, k); render(); }
  }
  if (d.fill) { $("#fName").value = d.fill; $("#fK").focus(); }
  if (d.fedit) { const f = S.foods.find(x => x.id === d.fedit); $("#fName").value = f.name; $("#fBase").value = f.base; $("#fK").value = f.kcal; $("#fP").value = f.protein; $("#fName").scrollIntoView({ block: "center" }); $("#fK").focus(); }
  if (d.fdel) { if (t.dataset.sure) { S.foods = S.foods.filter(x => x.id !== d.fdel); saveFoods(); render(); } else { t.dataset.sure = 1; t.textContent = "Sicher?"; } }
});
document.addEventListener("submit", async e => {
  const f = e.target, kind = f.dataset.k; if (!f.dataset.form || !KIND[kind]) return;
  e.preventDefault();
  if (f.dataset.form === "create") {
    const n = f.elements.n.value.trim(); if (!n) return;
    cur[kind] = createShared(kind, n); panel[kind] = ""; remember(); render();
  }
  if (f.dataset.form === "join") {
    const c = low(f.elements.c.value).replace(/[^a-z0-9]/g, ""), msg = f.querySelector("[data-msg]"); if (!c) return;
    msg.textContent = "Suche …";
    try { if (await joinShared(kind, c)) { cur[kind] = c; panel[kind] = ""; remember(); render(); } else msg.textContent = `Kein${kind === "list" ? "e Liste" : " Kochbuch"} mit diesem Code gefunden.`; }
    catch (x) { msg.textContent = navigator.onLine ? "Beitreten fehlgeschlagen – sind die Firestore-Regeln aktuell?" : "Zum Beitreten brauchst du Internet."; }
  }
});
$("#addItem").onsubmit = e => {
  e.preventDefault(); const n = $("#liName").value.trim(); if (!n) return;
  addItems(cur.list, [{ name: n, amount: $("#liAm").value === "" ? "" : +$("#liAm").value, unit: $("#liUnit").value }]);
  e.target.reset(); $("#liName").focus();
};
$("#foodForm").onsubmit = e => {
  e.preventDefault(); const n = $("#fName").value.trim(); if (!n) return;
  const v = { name: n, base: $("#fBase").value, kcal: +$("#fK").value, protein: +$("#fP").value };
  const ex = S.foods.find(f => low(f.name) === low(n)); if (ex) Object.assign(ex, v); else S.foods.push({ id: uidGen(), ...v });
  saveFoods(); render(); e.target.reset(); $("#fName").focus();
};

/* ---------- Offline & Installation ---------- */
addEventListener("online", () => { if (user) showSaved(); });
addEventListener("offline", () => status("Offline – Änderungen werden gespeichert und später synchronisiert."));
let installEvt = null;
addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvt = e; $("#installBtn").hidden = false; });
$("#installBtn").onclick = async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice; installEvt = null; $("#installBtn").hidden = true; };
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
render();
