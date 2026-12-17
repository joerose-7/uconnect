/* UConnect — website version (Supabase + GitHub Pages) */
{
const CFG = window.UC_CONFIG || {};
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const https = u => /^https:\/\//i.test(String(u || '')) ? String(u) : '';
const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Los_Angeles';
const TYPES = {alum:'Alumni / professional', client:'Client / project', biz:'Business owner', other:'Other'};
const VIEWS = ['today','people','network','goals','club','officers'];
const SITE = location.origin + location.pathname;
const uidGen = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const enc = encodeURIComponent;

/* ---------- dates ---------- */
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const today = () => ymd(new Date());
const pd = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return ymd(d); };
const daysBetween = (a, b) => Math.round((pd(b) - pd(a)) / 864e5);
const mDate = m => new Date(m.date + 'T' + (m.time || '09:00'));
const fmtD = s => pd(s).toLocaleDateString(undefined, {weekday:'short', month:'short', day:'numeric'});
const fmtT = t => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return ((h % 12) || 12) + ':' + pad(m) + (h < 12 ? ' AM' : ' PM'); };
const rel = s => { const n = daysBetween(today(), s); return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n === -1 ? 'Yesterday' : n > 0 ? 'In ' + n + ' days' : (-n) + ' days ago'; };

/* ---------- state ---------- */
let sb = null, me = {user:null, email:'', name:'', first:'', role:'member'};
let contacts = {}, settings = {about:'', goals:[]}, links = [], alumni = [], members = [], intros = [], appSettings = {model:'standard'}, usage = {briefs:0, cap:CFG.cap || 30}, stats = null;
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : (many || one + 's'));
const S = {view:(location.hash || '#today').slice(1), sel:null, filter:'all', q:'', goalFilter:'', cq:'', fq:''};
if (!VIEWS.includes(S.view)) S.view = 'today';
const queue = {};

function setStatus(t) { const el = $('#status'); if (el) el.textContent = t; }
let toastT;
function toast(t) { clearTimeout(toastT); let el = $('.toast'); if (!el) { el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); } el.textContent = t; toastT = setTimeout(() => el.remove(), 4500); }

/* ---------- auth + loading ---------- */
function screen(html) { document.body.classList.add('out'); $('#main').innerHTML = html; }
function signInScreen(msg) {
  screen(`<div class="gate"><div class="brand big"><i></i>UConnect</div><h1>Your networking, organized.</h1><p class="sub">Prep briefs for every coffee chat, follow-ups that don't slip, and a map of who in the club knows whom. For UConsulting members.</p>${msg ? `<div class="banner err">${esc(msg)}</div>` : ''}<button class="btn pri" data-act="signin">Sign in with Google</button><p class="hint">Use the email your officers added to the member list.</p></div>`);
}
async function boot() {
  if (!CFG.supabaseUrl || !window.supabase) { screen(`<div class="gate"><h1>Almost ready</h1><p class="sub">This site isn't connected to its database yet. If you're an officer, finish the setup steps in the README.</p></div>`); return; }
  sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey);
  let started = false;
  sb.auth.onAuthStateChange((ev, session) => { if (session && !started) { started = true; start(session); } if (ev === 'SIGNED_OUT') location.replace(SITE); });
  const { data: { session } } = await sb.auth.getSession();
  if (session && !started) { started = true; start(session); } else if (!session) signInScreen();
}
async function start(session) {
  me.user = session.user; me.email = (session.user.email || '').toLowerCase();
  const md = session.user.user_metadata || {};
  me.name = md.full_name || md.name || me.email.split('@')[0]; me.first = String(me.name).split(' ')[0];
  const { data: m, error } = await sb.from('members').select('role').eq('email', me.email).maybeSingle();
  if (error || !m) { screen(`<div class="gate"><h1>You're not on the member list yet</h1><p class="sub">You signed in as <strong>${esc(me.email)}</strong>. Ask a UConsulting officer to add this email, then sign in again.</p><button class="btn" data-act="signout">Sign out</button></div>`); return; }
  me.role = m.role;
  document.body.classList.remove('out');
  document.body.classList.toggle('officer', me.role === 'officer');
  $('#who').textContent = me.name;
  setStatus('Loading…');
  await loadAll();
  setStatus('Saved to your account');
  render();
}
const month = () => new Intl.DateTimeFormat('en-CA', {timeZone:'America/Los_Angeles', year:'numeric', month:'2-digit'}).format(new Date()).slice(0, 7);
async function loadAll() {
  const [c, p, l, a, mb, u, ir, st] = await Promise.all([
    sb.from('contacts').select('id,data,shared'),
    sb.from('profiles').select('*').eq('user_id', me.user.id).maybeSingle(),
    sb.from('shared_links').select('*'),
    sb.from('alumni').select('*').order('name'),
    sb.from('members').select('email,name,role').order('email'),
    sb.from('usage').select('briefs').eq('user_id', me.user.id).eq('month', month()).maybeSingle(),
    sb.from('intro_requests').select('*').order('created_at', {ascending:false}),
    sb.from('app_settings').select('key,value'),
  ]);
  if (c.error) toast("Couldn't load your contacts: " + c.error.message);
  contacts = {}; (c.data || []).forEach(r => { contacts[r.id] = {...(r.data || {}), id:r.id, shared:!!r.shared}; });
  if (p.data) settings = {about:p.data.about || '', goals:Array.isArray(p.data.goals) ? p.data.goals : []};
  else await sb.from('profiles').upsert({user_id:me.user.id, email:me.email, display_name:me.name, about:'', goals:[]});
  links = l.data || []; alumni = a.data || []; members = mb.data || [];
  usage.briefs = (u.data && u.data.briefs) || 0;
  intros = ir.data || []; (st.data || []).forEach(r => { appSettings[r.key] = r.value; });
}
async function reloadClub() {
  const [l, a, mb, ir] = await Promise.all([sb.from('shared_links').select('*'), sb.from('alumni').select('*').order('name'), sb.from('members').select('email,name,role').order('email'), sb.from('intro_requests').select('*').order('created_at', {ascending:false})]);
  links = l.data || links; alumni = a.data || alumni; members = mb.data || members; intros = ir.data || intros; render();
}

/* ---------- saving ---------- */
function writeDoc(id, obj) {
  const data = JSON.parse(JSON.stringify(obj)); delete data.id; delete data.shared;
  const row = {id, owner:me.user.id, data, shared:!!obj.shared, updated_at:new Date().toISOString()};
  const p = (queue[id] || Promise.resolve()).then(async () => {
    const { error } = await sb.from('contacts').upsert(row); if (error) throw error;
    if (obj.shared) {
      const lk = {contact_id:id, owner:me.user.id, owner_email:me.email, owner_name:me.name, name:obj.name, company:obj.company || '', role:obj.role || '', type:obj.type || 'other', updated_at:row.updated_at};
      const r = await sb.from('shared_links').upsert(lk); if (r.error) throw r.error;
      links = links.filter(x => x.contact_id !== id).concat(lk);
    } else if (links.some(x => x.contact_id === id)) {
      await sb.from('shared_links').delete().eq('contact_id', id); links = links.filter(x => x.contact_id !== id);
    }
    setStatus('Saved to your account');
  }).catch(e => { setStatus('Not saved'); toast("Couldn't save: " + (e.message || 'error')); });
  queue[id] = p; return p;
}
function mutate(id, fn) { const c = JSON.parse(JSON.stringify(contacts[id] || {})); fn(c); c.updatedAt = Date.now(); contacts[id] = {...c, id}; render(); return writeDoc(id, contacts[id]); }
function quietSave(id, k, v) {
  if (!contacts[id] || (contacts[id][k] || '') === v || (k === 'name' && !v)) return;
  contacts[id] = {...contacts[id], [k]:v, updatedAt:Date.now()}; setStatus('Saving…'); writeDoc(id, contacts[id]);
}
async function saveSettings() { render(); const { error } = await sb.from('profiles').upsert({user_id:me.user.id, email:me.email, display_name:me.name, about:settings.about, goals:settings.goals, updated_at:new Date().toISOString()}); if (error) toast("Couldn't save: " + error.message); }
async function removeContact(id) { delete contacts[id]; links = links.filter(x => x.contact_id !== id); render(); const { error } = await sb.from('contacts').delete().eq('id', id); if (error) toast("Couldn't delete: " + error.message); }

/* ---------- derived ---------- */
const list = () => Object.values(contacts).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
const upcoming = c => (c.meetings || []).filter(m => m.date && m.status !== 'done' && mDate(m) >= new Date(Date.now() - 36e5)).sort((a, b) => mDate(a) - mDate(b));
const needsDebrief = c => (c.meetings || []).filter(m => m.date && m.status !== 'done' && mDate(m) < new Date(Date.now() - 36e5));
function health(c) {
  const done = (c.meetings || []).filter(m => m.status === 'done').length;
  if (!c.lastContact) return upcoming(c).length ? {k:'new', l:'New', s:55} : {k:'new', l:'Not met yet', s:35};
  const days = Math.max(0, daysBetween(c.lastContact, today())), cad = c.cadence || 42, r = days / cad;
  const s = Math.max(0, Math.min(100, Math.round(100 - r * 55 + Math.min(15, done * 4))));
  const k = r <= .5 ? 'warm' : r <= 1 ? 'steady' : r <= 1.5 ? 'cooling' : 'cold';
  return {k, l:{warm:'Warm', steady:'Steady', cooling:'Cooling', cold:'Cold'}[k], s, days};
}
const goalName = id => (settings.goals.find(g => g.id === id) || {}).name || '';
const hchip = c => { const h = health(c); return `<span class="chip" title="Relationship score ${h.s}/100"><span class="dot h-${h.k}"></span>${esc(h.l)}</span>`; };
const tchip = t => `<span class="chip"><span class="dot t-${esc(TYPES[t] ? t : 'other')}"></span>${esc(TYPES[t] || TYPES.other)}</span>`;
const introAge = r => Math.max(0, Math.floor((Date.now() - new Date(r.created_at || Date.now())) / 864e5));
const introStatus = r => r.status === 'pending' && introAge(r) >= 30 ? 'expired' : r.status;
const pendingForMe = () => intros.filter(r => r.owner === me.user.id && introStatus(r) === 'pending');
const firmKey = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const knowsAt = co => { const k = firmKey(co); return k ? links.filter(l => firmKey(l.company) === k) : []; };

/* ---------- links (no Google approval needed) ---------- */
const stamp = (d, t) => d.replace(/-/g, '') + (t ? 'T' + t.replace(':', '') + '00' : '');
function endOf(o) { const d = new Date(o.date + 'T' + (o.time || '09:00')); d.setMinutes(d.getMinutes() + (o.mins || 30)); return {date:ymd(d), time:pad(d.getHours()) + ':' + pad(d.getMinutes())}; }
function gcalLink(o) {
  const e = endOf(o); const dates = o.allDay ? stamp(o.date) + '/' + stamp(addDays(o.date, 1)) : stamp(o.date, o.time || '09:00') + '/' + stamp(e.date, e.time);
  return 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + enc(o.summary) + '&dates=' + dates + (o.allDay ? '' : '&ctz=' + enc(TZ)) + '&details=' + enc(String(o.description || '').slice(0, 1500)) + (o.location ? '&location=' + enc(o.location) : '') + (o.invite && o.email ? '&add=' + enc(o.email) : '');
}
const gmailLink = (to, su, body, cc) => 'https://mail.google.com/mail/?view=cm&fs=1&to=' + enc(to || '') + (cc ? '&cc=' + enc(cc) : '') + '&su=' + enc(su || '') + '&body=' + enc(String(body || '').slice(0, 1800));
const calSearch = c => 'https://calendar.google.com/calendar/r/search?q=' + enc('Coffee chat: ' + c.name);
const searchLinks = (name, co) => { const q = [name, co].filter(Boolean).join(' '); return {li:'https://www.linkedin.com/search/results/people/?keywords=' + enc(q), g:'https://www.google.com/search?q=' + enc('"' + (name || '') + '" ' + (co || '') + ' linkedin')}; };
function briefText(c) {
  const b = c.brief || {}; const L = [];
  L.push('Coffee chat with ' + c.name + (c.company ? ' (' + c.company + ')' : ''));
  if (b.headline) L.push(b.headline);
  if (c.qs && c.qs.length) L.push('', 'Questions:', ...c.qs.slice(0, 8).map((q, i) => (i + 1) + '. ' + q.q));
  if (c.notes) L.push('', 'My notes: ' + c.notes);
  L.push('', 'Full prep brief: ' + SITE);
  return L.join('\n');
}
const meetEvent = (c, m) => ({summary:'Coffee chat: ' + c.name + (c.company ? ' (' + c.company + ')' : ''), date:m.date, time:m.time || '09:00', mins:Math.max(15, +m.dur || 30), description:briefText(c), location:m.location, invite:!!(m.invite && c.email), email:c.email});

/* ---------- AI (club server function) ---------- */
async function ai(body) {
  const { data, error } = await sb.functions.invoke('ai', {body});
  if (error) { let msg = error.message || 'The AI request failed.'; try { const j = await error.context.json(); msg = j.error || msg; if (j.used != null) usage.briefs = j.used; } catch (e) {} throw {message:msg}; }
  if (!data || data.error) throw {message:(data && data.error) || 'No answer from the AI.'};
  if (data.used != null) { usage.briefs = data.used; if (data.cap) usage.cap = data.cap; }
  return data;
}
function contactPayload(c) {
  return {name:c.name, company:c.company, role:c.role, type:c.type, linkedin:c.linkedin,
    introducedBy:c.introducedBy && contacts[c.introducedBy] ? contacts[c.introducedBy].name : '',
    goals:(c.goals || []).map(goalName).filter(Boolean).join(', '), notes:c.notes, profileText:c.profileText,
    summary:c.brief ? c.brief.summary : '', asks:(c.asks || []).filter(a => !a.done),
    past:(c.meetings || []).filter(m => m.status === 'done').map(m => ({date:m.date, notes:m.debrief, next:m.nextSteps}))};
}
async function research(id) {
  if (!contacts[id]) return;
  await mutate(id, c => { c.briefStatus = 'researching'; c.briefStarted = Date.now(); c.briefError = ''; });
  const c = contacts[id];
  try {
    const d = await ai({kind:'brief', about:settings.about, firstName:me.first, contact:contactPayload(c)});
    const b = d.result;
    if (!b || !Array.isArray(b.questions)) throw {message:'The brief came back in an unexpected shape. Try again.'};
    if ((!b.sources || !b.sources.length) && d.sources && d.sources.length) b.sources = d.sources.slice(0, 6);
    await mutate(id, x => { x.brief = b; x.qs = b.questions.slice(0, 10).map(q => ({q:String(q.q || q), why:String(q.why || ''), done:false})); x.briefStatus = 'ready'; x.briefAt = Date.now(); x.briefSource = [d.searches ? 'web search' : '', c.profileText ? 'the profile you pasted' : ''].filter(Boolean).join(' + ') || 'your notes'; });
  } catch (e) { await mutate(id, x => { x.briefStatus = 'error'; x.briefError = (e && e.message) || "Couldn't write the brief."; }); }
}

/* ---------- render ---------- */
function render() {
  if (!me.user || document.body.classList.contains('out')) return;
  document.querySelectorAll('.nav[data-v]').forEach(a => a.classList.toggle('on', a.dataset.v === S.view && !S.sel));
  $('#nPeople').textContent = Object.keys(contacts).length || '';
  const ni = $('#nIntro'); if (ni) ni.textContent = pendingForMe().length || '';
  $('#use').textContent = usage.briefs + ' of ' + usage.cap + ' briefs used this month';
  const m = $('#main');
  const ae = document.activeElement, keep = ae && ae.id, pos = keep && ae.selectionStart;
  const v = S.view === 'officers' && me.role !== 'officer' ? 'today' : S.view;
  m.innerHTML = S.sel && contacts[S.sel] ? vPerson(contacts[S.sel]) : v === 'people' ? vPeople() : v === 'network' ? vNetwork() : v === 'goals' ? vGoals() : v === 'club' ? vClub() : v === 'officers' ? vOfficers() : vToday();
  if (v === 'network' && !S.sel) mountGraph();
  if (v === 'officers' && !S.sel && !stats) loadStats();
  if (keep) { const el = document.getElementById(keep); if (el) { el.focus(); try { if (pos != null) el.setSelectionRange(pos, pos); } catch (e) {} } }
}
function vToday() {
  const all = list(); const up = []; all.forEach(c => upcoming(c).forEach(mt => up.push({c, m:mt}))); up.sort((a, b) => mDate(a.m) - mDate(b.m));
  const deb = []; all.forEach(c => needsDebrief(c).forEach(mt => deb.push({c, m:mt})));
  const cold = all.filter(c => { const h = health(c); return (h.k === 'cooling' || h.k === 'cold' || (c.nextCheckIn && c.nextCheckIn <= today())) && !upcoming(c).length; });
  const wk = up.filter(x => daysBetween(today(), x.m.date) <= 7).length;
  const openAsks = all.reduce((n, c) => n + (c.asks || []).filter(a => !a.done).length, 0);
  const n2 = n => String(n).padStart(2, '0');
  return `<section class="head"><div><h1>Who are you <em>meeting?</em></h1><p class="sub">Type a name. You'll get a background brief, questions to ask and a calendar invite.</p></div>
  ${pendingForMe().length ? `<div class="note"><span class="label">${pendingForMe().length === 1 ? 'Intro request' : 'Intro requests'}</span>${pendingForMe().length === 1 ? esc(pendingForMe()[0].requester_name || pendingForMe()[0].requester_email) + ' asked you for an intro to ' + esc(pendingForMe()[0].contact_name) + '.' : pendingForMe().length + ' members asked you for intros.'} <a class="lnk" href="#club">Review</a></div>` : ''}</section>
  ${!settings.about ? `<div class="banner">Add a few lines about yourself (year, major, interests) so briefs can find common ground. <button class="btn sm" data-act="settings">Add now</button></div>` : ''}
  <form class="quick" data-form="quick"><label for="qname">Add meeting</label><input id="qname" placeholder="Jane Doe, Bain & Company" autocomplete="off"><button class="btn pri">Add to book</button></form>
  ${all.length ? `<div class="tally"><div><span class="n">${n2(all.length)}</span><span class="label">${all.length === 1 ? 'Contact' : 'Contacts'}</span></div><div><span class="n">${n2(wk)}</span><span class="label">${wk === 1 ? 'Chat' : 'Chats'} this week</span></div><div class="${deb.length ? 'hot' : ''}"><span class="n">${n2(deb.length)}</span><span class="label">To debrief</span></div><div><span class="n">${n2(cold.length)}</span><span class="label">Going cold</span></div><div><span class="n">${n2(openAsks)}</span><span class="label">Open ${openAsks === 1 ? 'ask' : 'asks'}</span></div></div>` : ''}
  <div class="grid2"><div>
   <section class="sec"><h2>Upcoming</h2>${up.length ? `<ul class="agenda">${up.slice(0, 12).map((x, i) => `<li class="${i === 0 ? 'next' : ''}"><div class="when"><div class="t">${esc(fmtT(x.m.time) || 'Any time')}</div><div class="d">${esc(fmtD(x.m.date))} · ${esc(rel(x.m.date))}</div></div><div><button class="who" data-act="open" data-id="${esc(x.c.id)}">${esc(x.c.name)}</button><div class="meta">${esc([x.c.role, x.c.company].filter(Boolean).join(', ') || TYPES[x.c.type] || '')}${x.m.location ? ' · <i>' + esc(x.m.location) + '</i>' : ''}</div></div><div class="act">${x.c.briefStatus === 'ready' ? `<button class="lnk" data-act="open" data-id="${esc(x.c.id)}">Open prep</button>` : x.c.briefStatus === 'researching' && Date.now() - (x.c.briefStarted || 0) < 180000 ? '<span class="busy"><span class="spin"></span> Researching…</span>' : `<button class="lnk quiet" data-act="research" data-id="${esc(x.c.id)}">Build brief</button>`}</div></li>`).join('')}</ul>` : `<div class="empty">No chats scheduled. Add one above and it shows up here, with its prep brief one click away.</div>`}</section>
  </div><div>
   <section class="sec"><h2>Debrief</h2>${deb.length ? `<ul class="mini">${deb.map(x => `<li><span><strong>${esc(x.c.name)}</strong><br><span class="meta">Chat on ${esc(fmtD(x.m.date))}</span></span><button class="btn sm pri" data-act="debrief" data-id="${esc(x.c.id)}" data-m="${esc(x.m.id)}">Debrief</button></li>`).join('')}</ul>` : `<div class="empty">After each chat, log what you learned here. You'll get a thank-you draft and a check-in reminder.</div>`}</section>
   <section class="sec"><h2>Going cold</h2>${cold.length ? `<ul class="mini">${cold.slice(0, 8).map(c => `<li><span><button class="who" data-act="open" data-id="${esc(c.id)}">${esc(c.name)}</button><br><span class="meta">${hchip(c)} &nbsp;Last talked ${esc(rel(c.lastContact || today()))}</span></span><button class="btn sm" data-act="checkin" data-id="${esc(c.id)}">Draft check-in</button></li>`).join('')}</ul>` : `<div class="empty">Nobody is going cold. Contacts show up here when it's been too long since you talked.</div>`}</section>
  </div></div>`;
}
function vPeople() {
  const q = S.q.toLowerCase();
  const rows = list().filter(c => (S.filter === 'all' || c.type === S.filter) && (!q || [c.name, c.company, c.role].join(' ').toLowerCase().includes(q)));
  return `<div class="pagehead"><div><h1>People</h1><p class="sub">Everyone in your network, with how warm each relationship is. Only you can see this list.</p></div><div class="acts"><button class="btn pri" data-act="add">Add meeting</button><button class="btn" data-act="importli">Import LinkedIn</button><button class="btn" data-act="export">Download</button></div></div>
  <div class="tools"><input id="psearch" placeholder="Search name, company, role" value="${esc(S.q)}" aria-label="Search"><div class="seg">${[['all', 'All'], ...Object.entries(TYPES)].map(([k, v]) => `<button data-act="filter" data-f="${k}" class="${S.filter === k ? 'on' : ''}">${esc(v)}</button>`).join('')}</div><span class="label count">${rows.length} ${rows.length === 1 ? 'person' : 'people'}</span></div>
  ${rows.length ? `<table class="stack"><thead><tr><th>Name</th><th>Company</th><th>Type</th><th>Health</th><th>Last talked</th><th>Next chat</th><th>Shared</th></tr></thead><tbody>${rows.map(c => { const u = upcoming(c)[0]; return `<tr class="click" data-act="open" data-id="${esc(c.id)}"><td class="nm">${esc(c.name)}${c.role ? `<div class="meta">${esc(c.role)}</div>` : ''}</td><td>${esc(c.company)}</td><td>${tchip(c.type)}</td><td>${hchip(c)}</td><td class="nowrap mono">${c.lastContact ? esc(rel(c.lastContact)) : '<span class="dash">—</span>'}</td><td class="nowrap mono">${u ? `<span style="color:var(--red)">${esc(fmtD(u.date))}</span>` : '<span class="dash">—</span>'}</td><td class="kind">${c.shared ? 'With club' : ''}</td></tr>`; }).join('')}</tbody></table>` : `<div class="empty">${Object.keys(contacts).length ? 'No one matches that search.' : 'No contacts yet. Add your first meeting to start your network.'}</div>`}`;
}
function vBrief(c) {
  const b = c.brief; const sl = searchLinks(c.name, c.company);
  if (c.briefStatus === 'researching' && Date.now() - (c.briefStarted || 0) < 180000) return `<div class="banner"><span class="spin"></span> Searching the web and writing the brief. This takes about 30 to 60 seconds.</div>`;
  let html = '';
  if (c.briefStatus === 'error' || c.briefStatus === 'researching') html += `<div class="banner err">${esc(c.briefError || 'The brief stopped partway.')} <button class="btn sm" data-act="research" data-id="${esc(c.id)}">Try again</button></div>`;
  const weak = b && (b.match === 'unsure' || b.match === 'none') && !c.profileText;
  html += `<details class="card" ${weak ? 'open' : ''}><summary style="cursor:pointer;font-weight:600">${c.profileText ? 'Edit the profile you pasted' : 'Paste their LinkedIn or bio for a sharper brief'}</summary>
   <p class="hint">Search didn't find the right person, or want more detail? Copy their About and Experience sections and paste them here.</p>
   <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px"><a class="btn sm" href="${esc(sl.li)}" target="_blank" rel="noopener">Find on LinkedIn ↗</a><a class="btn sm" href="${esc(sl.g)}" target="_blank" rel="noopener">Search Google ↗</a></div>
   <form data-form="profile" data-id="${esc(c.id)}"><textarea name="text" aria-label="Profile text" placeholder="Paste here">${esc(c.profileText)}</textarea><div style="margin-top:8px"><button class="btn sm pri">Rebuild brief with this</button></div></form></details>`;
  if (!b) return html + (c.briefStatus === 'error' ? '' : `<div class="empty">No brief yet. <button class="btn sm pri" data-act="research" data-id="${esc(c.id)}">Build brief</button></div>`);
  const ul = a => Array.isArray(a) && a.length ? `<ul>${a.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
  const mt = {confident:'Matched with confidence', likely:'Likely the right person', unsure:'Not sure the results are the right person', none:'No matching public info found'}[b.match] || '';
  html += `<div class="brief">
   <p class="meta">${esc(mt)}${mt ? ' · ' : ''}From ${esc(c.briefSource || '')} · ${c.briefAt ? esc(new Date(c.briefAt).toLocaleDateString()) : ''}</p>
   ${b.headline ? `<p><strong>${esc(b.headline)}</strong></p>` : ''}${b.summary ? `<p>${esc(b.summary)}</p>` : ''}
   ${b.career && b.career.length ? `<h3>Career</h3>${ul(b.career)}` : ''}
   ${b.company && (b.company.about || (b.company.news || []).length) ? `<h3>${esc(c.company || 'Company')}</h3>${b.company.about ? `<p>${esc(b.company.about)}</p>` : ''}${(b.company.news || []).length ? `<ul>${b.company.news.map(n => `<li>${https(n.url) ? `<a href="${esc(https(n.url))}" target="_blank" rel="noopener">${esc(n.title)}</a>` : esc(n.title)}${n.why ? ` <span class="meta">— ${esc(n.why)}</span>` : ''}</li>`).join('')}</ul>` : ''}` : ''}
   ${b.commonGround && b.commonGround.length ? `<h3>Common ground</h3>${ul(b.commonGround)}` : ''}
   ${b.talkingPoints && b.talkingPoints.length ? `<h3>Openers</h3>${ul(b.talkingPoints)}` : ''}
   ${b.avoid && b.avoid.length ? `<h3>Avoid</h3>${ul(b.avoid)}` : ''}
   ${b.sources && b.sources.length ? `<h3>Sources</h3><ul>${b.sources.filter(s => https(s.url)).map(s => `<li><a href="${esc(https(s.url))}" target="_blank" rel="noopener">${esc(s.title || s.url)}</a></li>`).join('')}</ul>` : ''}
  </div>`;
  return html;
}
function vPerson(c) {
  const intro = c.introducedBy && contacts[c.introducedBy];
  const ms = (c.meetings || []).slice().sort((a, b) => mDate(b) - mDate(a));
  const others = list().filter(x => x.id !== c.id);
  const mates = knowsAt(c.company).filter(l => l.owner !== me.user.id);
  const nx = upcoming(c)[0];
  return `<button class="lnk quiet back" data-act="back">← Back</button>
  ${nx ? `<p class="nextline">Next chat · ${esc(fmtD(nx.date))}${nx.time ? ' · ' + esc(fmtT(nx.time)) : ''}</p>` : ''}
  <div class="phead"><div><h1 id="ph-name">${esc(c.name)}</h1><div class="psub" id="ph-sub">${esc([c.role, c.company].filter(Boolean).join(' at '))}</div>
   <div class="facts"><span><b>Type</b>${tchip(c.type)}</span><span><b>Health</b>${hchip(c)}</span>${c.lastContact ? `<span><b>Last talked</b>${esc(rel(c.lastContact))}</span>` : ''}${c.email ? `<span><b>Email</b>${esc(c.email)}</span>` : ''}${https(c.linkedin) ? `<a class="lnk quiet" href="${esc(https(c.linkedin))}" target="_blank" rel="noopener">LinkedIn ↗</a>` : ''}</div></div>
   <div class="acts"><button class="btn" data-act="research" data-id="${esc(c.id)}" ${c.briefStatus === 'researching' && Date.now() - (c.briefStarted || 0) < 180000 ? 'disabled' : ''}>${c.brief ? 'Regenerate brief' : 'Build brief'}</button><button class="btn pri" data-act="add" data-id="${esc(c.id)}">Schedule chat</button></div></div>
  ${mates.length ? `<div class="note"><span class="label">Club network</span>${mates.length === 1 ? esc(mates[0].owner_name || mates[0].owner_email) + ' also knows someone' : mates.length + ' club members know people'} at ${esc(c.company)}. <a class="lnk" href="#club" data-act="firm" data-f="${esc(c.company)}">See who</a></div>` : ''}
  <div class="grid2"><div>
   <section class="sec"><h2>Background</h2>${vBrief(c)}</section>
  </div><div>
   <section class="sec"><h2>Questions to ask</h2>${c.qs && c.qs.length ? `<ul class="qs">${c.qs.map((q, i) => `<li class="${q.done ? 'done' : ''}"><input type="checkbox" data-act="qdone" data-id="${esc(c.id)}" data-i="${i}" ${q.done ? 'checked' : ''} aria-label="Asked"><div><div class="q">${esc(q.q)}</div>${q.why ? `<div class="why">${esc(q.why)}</div>` : ''}</div></li>`).join('')}</ul><div class="rowacts"><button class="lnk" data-act="copyq" data-id="${esc(c.id)}">Copy questions</button><button class="lnk quiet" data-act="addq" data-id="${esc(c.id)}">+ Add my own</button></div>` : '<div class="empty">Questions appear here with the brief.</div>'}</section>
   <section class="sec"><h2>Chats</h2>${ms.length ? `<ul class="mini chats">${ms.map(m => `<li class="${m.status !== 'done' && mDate(m) >= new Date() ? 'up' : ''}"><span class="dt">${esc(fmtD(m.date))}<br>${esc(fmtT(m.time))}</span><span class="tx">${m.status === 'done' ? 'Done' + (m.debrief ? ' · ' + esc(m.debrief.slice(0, 80)) + (m.debrief.length > 80 ? '…' : '') : '') : mDate(m) < new Date() ? '<b>Needs debrief</b>' : 'Scheduled'}</span><span class="ma">${m.status !== 'done' && mDate(m) >= new Date() ? `<a class="lnk quiet" href="${esc(gcalLink(meetEvent(c, m)))}" target="_blank" rel="noopener">Add to Google Calendar ↗</a>` : ''}${m.status !== 'done' && mDate(m) < new Date() ? `<button class="btn sm pri" data-act="debrief" data-id="${esc(c.id)}" data-m="${esc(m.id)}">Debrief</button>` : ''}<button class="lnk quiet" data-act="medit" data-id="${esc(c.id)}" data-m="${esc(m.id)}">Edit</button></span></li>`).join('')}</ul>` : '<div class="empty">No chats yet.</div>'}
    ${c.pendingReminder ? `<div class="note" style="margin-top:14px"><span class="label">Check-in reminder</span>${esc(fmtD(c.pendingReminder))} &nbsp;<a class="lnk" href="${esc(gcalLink({summary:'Check in with ' + c.name, date:c.pendingReminder, allDay:true, description:'Reach out to ' + c.name + (c.company ? ' (' + c.company + ')' : '') + '.\n\n' + SITE}))}" target="_blank" rel="noopener">Add to Google Calendar ↗</a> &nbsp;<button class="lnk quiet" data-act="remdone" data-id="${esc(c.id)}">Done</button></div>` : ''}
    <div class="rowacts"><button class="btn sm" data-act="thanks" data-id="${esc(c.id)}">Draft thank-you</button><button class="btn sm" data-act="checkin" data-id="${esc(c.id)}">Draft check-in</button><button class="lnk quiet" data-act="logtouch" data-id="${esc(c.id)}">Log a quick touchpoint</button></div></section>
   <section class="sec"><h2>Asks and referrals</h2>${(c.asks || []).map((a, i) => `<div class="ask ${a.done ? 'done' : ''}"><input type="checkbox" data-act="askdone" data-id="${esc(c.id)}" data-i="${i}" ${a.done ? 'checked' : ''} aria-label="Done"><span class="tx"><span class="kind">${esc(a.type)}</span> <span>${esc(a.text)}</span></span><button class="btn sm ghost" data-act="askdel" data-id="${esc(c.id)}" data-i="${i}" aria-label="Remove">✕</button></div>`).join('')}
    <form data-form="ask" data-id="${esc(c.id)}" class="inline" style="margin-top:10px"><select name="type" aria-label="Kind"><option>Referral</option><option>Intro</option><option>Advice</option><option>Favor I owe</option></select><input name="text" placeholder="e.g. Offered intro to their PM" aria-label="Details" required><button class="btn sm">Add</button></form></section>
   <section class="sec"><h2>Details</h2>
    <label class="check card" style="margin-bottom:14px"><input type="checkbox" data-act="share" data-id="${esc(c.id)}" ${c.shared ? 'checked' : ''}> <span>Share with the club<br><span class="hint">Other members see only that you know ${esc(c.name)}, plus their firm and role, so they can ask you for an intro. Notes and briefs stay private.</span></span></label>
    <div class="field"><label for="notes">My notes</label><textarea id="notes" data-blur="notes" data-id="${esc(c.id)}" placeholder="How you met, what they care about, personal details to remember">${esc(c.notes)}</textarea></div>
    <div class="row"><div class="field"><label for="pnm">Name</label><input id="pnm" data-blur="name" data-id="${esc(c.id)}" value="${esc(c.name)}"></div><div class="field"><label for="pco">Company</label><input id="pco" data-blur="company" data-id="${esc(c.id)}" value="${esc(c.company)}"></div><div class="field"><label for="prole">Role</label><input id="prole" data-blur="role" data-id="${esc(c.id)}" value="${esc(c.role)}"></div></div>
    <p class="hint" style="margin-top:-6px">Changes save automatically as you type.</p>
    <div class="field"><label>Goals</label><div class="tags">${settings.goals.length ? settings.goals.map(g => `<button class="tag ${(c.goals || []).includes(g.id) ? 'on' : ''}" data-act="tg" data-id="${esc(c.id)}" data-g="${esc(g.id)}">${esc(g.name)}</button>`).join('') : '<span class="hint">Create goals on the Goals page to tag people.</span>'}</div></div>
    <div class="row"><div class="field"><label for="intro">Introduced by</label><select id="intro" data-chg="introducedBy" data-id="${esc(c.id)}"><option value="">No one / met directly</option>${others.map(o => `<option value="${esc(o.id)}" ${c.introducedBy === o.id ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select></div>
    <div class="field"><label for="cad">Check in every</label><select id="cad" data-chg="cadence" data-id="${esc(c.id)}">${[[14, '2 weeks'], [28, '4 weeks'], [42, '6 weeks'], [56, '8 weeks'], [84, '12 weeks'], [180, '6 months']].map(([d, l]) => `<option value="${d}" ${(c.cadence || 42) == d ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
    <div class="row"><div class="field"><label for="ptype">Type</label><select id="ptype" data-chg="type" data-id="${esc(c.id)}">${Object.entries(TYPES).map(([k, v]) => `<option value="${k}" ${c.type === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></div><div class="field"><label for="pemail">Email</label><input id="pemail" type="email" data-blur="email" data-id="${esc(c.id)}" value="${esc(c.email)}"></div></div>
    ${intro ? `<p class="meta">Introduced by <button class="who" style="font-size:15px" data-act="open" data-id="${esc(intro.id)}">${esc(intro.name)}</button></p>` : ''}
    <button class="lnk quiet" style="color:var(--cold);margin-top:6px" data-act="del" data-id="${esc(c.id)}">Delete contact</button>
   </section>
  </div></div>`;
}
function vGoals() {
  const gs = settings.goals;
  return `<div class="pagehead"><div><h1>Goals</h1><p class="sub">Tie people to what you're working toward, and track the asks and referrals that move each goal.</p></div></div>
  <form data-form="goal" class="quick"><label for="gname">New goal</label><input id="gname" name="name" placeholder="Summer 2027 consulting internship" required><input name="deadline" type="date" aria-label="Target date"><button class="btn pri">Add goal</button></form>
  ${gs.length ? gs.map(g => { const ppl = list().filter(c => (c.goals || []).includes(g.id)); const open = []; ppl.forEach(c => (c.asks || []).forEach(a => { if (!a.done) open.push({c, a}); })); const met = ppl.filter(c => c.lastContact || (c.meetings || []).some(m => m.status === 'done')).length; const left = g.deadline ? daysBetween(today(), g.deadline) : null; return `<article class="goal"><div><div class="label">${g.deadline ? 'Target ' + esc(fmtD(g.deadline)) : 'No target date'}</div><h2>${esc(g.name)}</h2>${ppl.length ? `<div class="bar" title="${met} of ${ppl.length} met"><i style="width:${Math.round(met / ppl.length * 100)}%"></i></div>` : ''}<div class="gm">${left != null ? `<span class="mono">${left > 0 ? left + (left === 1 ? ' day left' : ' days left') : left === 0 ? 'Due today' : 'Past target'}</span> · ` : ''}${ppl.length ? `${met} of ${ppl.length} met` : '0 people'} · ${open.length} open ${open.length === 1 ? 'ask' : 'asks'}</div><div class="gx"><button class="lnk quiet" data-act="gdel" data-g="${esc(g.id)}">Remove</button></div></div>
   <div><div class="label">People</div>${ppl.length ? `<ul class="names">${ppl.map(c => `<li><span class="dot h-${health(c).k}"></span><button class="who" data-act="open" data-id="${esc(c.id)}">${esc(c.name)}</button>${c.company ? `<span class="f">· ${esc(c.company)}</span>` : ''}</li>`).join('')}</ul>` : '<p class="empty">No one tagged yet. Open a contact and tap this goal under Details.</p>'}</div>
   <div><div class="label">Open asks</div>${open.length ? `<ul class="gasks">${open.map(x => `<li><span class="kind">${esc(x.a.type)}</span><span>${esc(x.a.text)}<br><span class="by">${esc(x.c.name)}</span></span></li>`).join('')}</ul>` : '<p class="empty">No open asks.</p>'}</div></article>`; }).join('') : '<div class="empty">No goals yet. Add one, like an internship target or a client to land.</div>'}`;
}
function vClub() {
  const q = S.cq.toLowerCase(), fq = firmKey(S.fq);
  const al = alumni.filter(a => !q || [a.name, a.company, a.role, a.grad_year].join(' ').toLowerCase().includes(q));
  const groups = {}; links.forEach(l => { const k = firmKey(l.company) || '_'; (groups[k] = groups[k] || {name:l.company || 'No firm listed', items:[]}).items.push(l); });
  const firms = Object.entries(groups).filter(([k]) => !fq || k.includes(fq)).sort((a, b) => b[1].items.length - a[1].items.length);
  return `<h1>Club network</h1><p class="sub">The UConsulting alumni directory, and which members know someone at each firm.</p>
  ${vIntros()}
  <section class="sec"><h2>Who knows whom</h2><p class="hint" style="margin-top:-6px">Built from contacts members chose to share. Ask the member for a warm intro instead of cold emailing.</p>
   <div class="tools"><input id="fsearch" placeholder="Search a firm, e.g. Deloitte" value="${esc(S.fq)}" aria-label="Search firms"></div>
   ${firms.length ? firms.slice(0, 30).map(([k, g]) => `<div class="card"><strong>${esc(g.name)}</strong> <span class="meta">· ${g.items.length} ${g.items.length === 1 ? 'connection' : 'connections'}</span><ul class="mini">${g.items.map(l => { const mine = l.owner === me.user.id; const first = String(l.owner_name || l.owner_email).split(' ')[0]; return `<li><span>${mine ? 'You' : esc(l.owner_name || l.owner_email)} know${mine ? '' : 's'} <strong>${esc(l.name)}</strong>${l.role ? ', ' + esc(l.role) : ''}</span>${mine ? '' : (() => { const r = intros.find(x => x.requester === me.user.id && x.contact_id === l.contact_id && !['declined', 'expired'].includes(introStatus(x))); return r ? `<span class="chip"><span class="dot ${introStatus(r) === 'pending' ? 'h-new' : 'h-warm'}"></span>${esc(ISTAT[introStatus(r)])}</span>` : `<button class="btn sm" data-act="introreq" data-c="${esc(l.contact_id)}">Ask ${esc(first)} for an intro</button>`; })()}</li>`; }).join('')}</ul></div>`).join('') : `<div class="empty">${links.length ? 'No members know someone at that firm yet.' : 'No shared connections yet. Open a contact and turn on "Share with the club" to add yours.'}</div>`}
  </section>
  <section class="sec"><h2>Alumni directory</h2>
   <div class="tools"><input id="csearch" placeholder="Search alumni, firm, class year" value="${esc(S.cq)}" aria-label="Search alumni"><button class="btn pri" data-act="alumadd">Add an alum</button>${me.role === 'officer' ? '<button class="btn" data-act="alumimport">Import spreadsheet</button>' : ''}</div>
   ${al.length ? `<table class="stack"><thead><tr><th>Name</th><th>Firm</th><th>Role</th><th>Class</th><th>Members who know someone there</th><th></th></tr></thead><tbody>${al.map(a => { const n = knowsAt(a.company).length; const canEdit = a.added_by === me.user.id || me.role === 'officer'; return `<tr><td><strong>${esc(a.name)}</strong>${https(a.linkedin) ? ` <a href="${esc(https(a.linkedin))}" target="_blank" rel="noopener" class="meta">LinkedIn ↗</a>` : ''}</td><td>${esc(a.company)}</td><td>${esc(a.role)}</td><td>${esc(a.grad_year)}</td><td>${n ? `<a href="#club" data-act="firm" data-f="${esc(a.company)}">${n}</a>` : '—'}</td><td class="nowrap"><button class="btn sm" data-act="alumnet" data-a="${esc(a.id)}">Add to my network</button>${canEdit ? ` <button class="btn sm ghost" data-act="alumedit" data-a="${esc(a.id)}">Edit</button>` : ''}</td></tr>`; }).join('')}</tbody></table>` : `<div class="empty">${alumni.length ? 'No alumni match that search.' : 'No alumni yet. Add the alums you know about so every member can find them.'}</div>`}
  </section>`;
}
function vOfficers() {
  const st = stats || [];
  const tot = st.reduce((t, r) => ({contacts:t.contacts + r.contacts, chats:t.chats + r.chats_done, briefs:t.briefs + r.briefs_this_month, intros:t.intros + (r.intros_made || 0), active:t.active + (r.last_active && (Date.now() - new Date(r.last_active)) < 30 * 864e5 ? 1 : 0)}), {contacts:0, chats:0, briefs:0, intros:0, active:0});
  return `<h1>Officer dashboard</h1><p class="sub">Club-wide activity. Counts only: members' notes, briefs and contact names stay private.</p>
  ${stats ? `<div class="stats" style="margin-top:0"><span><b>${members.length}</b> members</span><span><b>${tot.active}</b> active in the last 30 days</span><span><b>${tot.chats}</b> chats logged</span><span><b>${tot.contacts}</b> contacts</span><span><b>${tot.briefs}</b> briefs this month</span><span><b>${tot.intros}</b> intros made</span><span><b>${alumni.length}</b> alumni in directory</span></div>
  <table class="stack"><thead><tr><th>Member</th><th>Signed in</th><th>Contacts</th><th>Shared</th><th>Firms</th><th>Chats done</th><th>Upcoming</th><th>Briefs (month)</th><th>Intros made</th><th>Last active</th></tr></thead><tbody>${st.map(r => `<tr><td><strong>${esc(r.name || r.email)}</strong>${r.name || r.role === 'officer' ? `<div class="meta">${r.name ? esc(r.email) : ''}${r.name && r.role === 'officer' ? ' · ' : ''}${r.role === 'officer' ? 'officer' : ''}</div>` : ''}</td><td>${r.signed_in ? 'Yes' : 'Not yet'}</td><td>${r.contacts}</td><td>${r.shared}</td><td>${r.firms}</td><td>${r.chats_done}</td><td>${r.chats_upcoming}</td><td>${r.briefs_this_month} / ${usage.cap}</td><td>${r.intros_made || 0}</td><td class="nowrap">${r.last_active ? esc(new Date(r.last_active).toLocaleDateString()) : '—'}</td></tr>`).join('')}</tbody></table>` : '<p><span class="spin"></span> Loading club stats…</p>'}
  <section class="sec" style="margin-top:34px"><h2>AI quality</h2><p class="hint" style="margin-top:-6px">Applies to every member's briefs and email drafts.</p>
   <div class="cols-ai">
    <label class="card check ${appSettings.model !== 'economy' ? 'picked' : ''}"><input type="radio" name="model" value="standard" data-chg="model" ${appSettings.model !== 'economy' ? 'checked' : ''}> <span><strong>Standard</strong><br><span class="hint">Most polished briefs and questions. Roughly 5–15¢ per brief.</span></span></label>
    <label class="card check ${appSettings.model === 'economy' ? 'picked' : ''}"><input type="radio" name="model" value="economy" data-chg="model" ${appSettings.model === 'economy' ? 'checked' : ''}> <span><strong>Economy</strong><br><span class="hint">A smaller, faster model. Briefs cost about a third as much (web search fees stay the same), but are shorter and less polished.</span></span></label>
   </div></section>
  <section class="sec"><h2>Member list</h2><p class="hint" style="margin-top:-6px">Only these emails can sign in. Use the email each member signs in to Google with.</p>
   <form data-form="members" class="card"><label for="memails">Add members (one email per line, or separated by commas)</label><textarea id="memails" name="emails" placeholder="bruin1@g.ucla.edu&#10;bruin2@g.ucla.edu"></textarea><div class="inline" style="margin-top:10px"><select name="role" aria-label="Role" style="flex:0 1 200px"><option value="member">As members</option><option value="officer">As officers</option></select><button class="btn pri" style="flex:0 0 auto">Add to list</button></div></form>
   <table class="stack"><thead><tr><th>Email</th><th>Role</th><th></th></tr></thead><tbody>${members.map(m => `<tr><td>${esc(m.email)}</td><td><select data-chg="mrole" data-e="${esc(m.email)}" aria-label="Role"><option value="member" ${m.role === 'member' ? 'selected' : ''}>Member</option><option value="officer" ${m.role === 'officer' ? 'selected' : ''}>Officer</option></select></td><td>${m.email === me.email ? '<span class="meta">You</span>' : `<button class="btn sm ghost" data-act="memask" data-e="${esc(m.email)}">Remove</button>`}</td></tr>`).join('')}</tbody></table>
  </section>`;
}
async function loadStats() {
  const { data, error } = await sb.rpc('club_stats');
  if (error) { toast("Couldn't load stats: " + error.message); stats = []; } else stats = data || [];
  if (S.view === 'officers') render();
}
const mapPeople = () => { const all = list(); const introducers = new Set(all.map(c => c.introducedBy).filter(Boolean)); return all.filter(c => (c.meetings || []).length || c.introducedBy || introducers.has(c.id)); };
function vNetwork() {
  const shown = mapPeople().length, hidden = Object.keys(contacts).length - shown;
  const k = (bg, bd) => `<span class="k" style="background:${bg};border:${bd}"></span>`;
  return `<div class="pagehead"><div><h1>Network map</h1><p class="sub">You in the middle. Lines show who introduced you to whom; bigger dots mean more chats.</p></div></div>
  <div class="tools"><select id="gfilter" aria-label="Highlight goal"><option value="">Highlight a goal…</option>${settings.goals.map(g => `<option value="${esc(g.id)}" ${S.goalFilter === g.id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select>${hidden ? `<span class="hint">${plural(hidden, 'contact')} with no chats yet ${hidden === 1 ? 'isn’t' : 'aren’t'} shown.</span>` : ''}</div>
  <div class="mapwrap"><div class="fig" id="fig"><svg id="graph" role="img" aria-label="Network map of your contacts"></svg></div>
  <aside class="legend"><h3>Dot colour</h3><ul><li>${k('var(--ink)', '0')}${esc(TYPES.alum)}</li><li>${k('var(--green)', '0')}${esc(TYPES.client)}</li><li>${k('var(--ochre)', '0')}${esc(TYPES.biz)}</li><li>${k('transparent', '1.5px solid var(--ink)')}${esc(TYPES.other)}</li></ul>
  <h3>Ring colour</h3><ul><li>${k('transparent', '2.5px solid var(--green)')}Warm</li><li>${k('transparent', '2.5px solid var(--mut)')}Steady</li><li>${k('transparent', '2.5px solid var(--ochre)')}Cooling</li><li>${k('transparent', '2.5px solid var(--red)')}Cold</li></ul>
  <h3>Reading it</h3><p>Lines show who introduced you to whom. Bigger dots mean more chats. Tap a dot to open their page.</p></aside></div>`;
}
let graphRO = null;
function mountGraph() {
  const s = $('#graph'); if (!s) return; if (graphRO) graphRO.disconnect();
  const draw = () => {
    const W = s.clientWidth, H = s.clientHeight; if (!W || !H) return;
    const cs = mapPeople().slice(0, 150);
    if (!cs.length) { s.innerHTML = `<text x="${W / 2}" y="${H / 2}" text-anchor="middle">Your network appears here after your first chat</text>`; return; }
    const cx = W / 2, cy = H / 2, n = cs.length;
    const nodes = [{id:'me', x:cx, y:cy, fixed:true, r:16}]; const idx = {me:0};
    cs.forEach((c, i) => { const ang = (i / n) * Math.PI * 2; idx[c.id] = nodes.length; nodes.push({id:c.id, c, x:cx + Math.cos(ang) * W * .32, y:cy + Math.sin(ang) * H * .32, r:7 + Math.min(10, (c.meetings || []).filter(m => m.status === 'done').length * 2.5)}); });
    const edges = cs.map(c => [c.introducedBy && idx[c.introducedBy] != null ? idx[c.introducedBy] : 0, idx[c.id]]);
    const k = Math.sqrt((W * H) / (n + 1)) * 0.42;
    let temp = Math.min(W, H) / 6;
    for (let it = 0; it < 260; it++) {
      const d = nodes.map(() => ({x:0, y:0}));
      for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
        let dx = nodes[i].x - nodes[j].x, dy = nodes[i].y - nodes[j].y; let dist = Math.hypot(dx, dy) || .01;
        const f = (k * k) / dist; dx /= dist; dy /= dist;
        d[i].x += dx * f; d[i].y += dy * f; d[j].x -= dx * f; d[j].y -= dy * f;
      }
      edges.forEach(([u, v]) => { let dx = nodes[u].x - nodes[v].x, dy = nodes[u].y - nodes[v].y; const dist = Math.hypot(dx, dy) || .01; const f = (dist * dist) / k; dx /= dist; dy /= dist; d[u].x -= dx * f; d[u].y -= dy * f; d[v].x += dx * f; d[v].y += dy * f; });
      for (let i = 1; i < nodes.length; i++) {
        const p = nodes[i]; d[i].x += (cx - p.x) * .06 * k / 50; d[i].y += (cy - p.y) * .06 * k / 50;
        const len = Math.hypot(d[i].x, d[i].y) || 1; const step = Math.min(len, temp);
        p.x += d[i].x / len * step; p.y += d[i].y / len * step;
        p.x = Math.max(60, Math.min(W - 60, p.x)); p.y = Math.max(30, Math.min(H - 40, p.y));
      }
      temp *= 0.985;
    }
    const small = W < 520, gf = S.goalFilter, many = n > 40;
    const col = t => `var(--${{alum:'alum', client:'client', biz:'biz'}[t] || 'oth'})`;
    const hc = k2 => `var(--${{warm:'warm', steady:'steady', cooling:'cool', cold:'cold'}[k2] || 'mut'})`;
    let out = [.18, .32, .46].map(f => `<circle cx="${cx}" cy="${cy}" r="${Math.min(W, H) * f}" fill="none" stroke="var(--rule)" stroke-dasharray="2 5"/>`).join('');
    out += edges.map(([u, v]) => `<line x1="${nodes[u].x}" y1="${nodes[u].y}" x2="${nodes[v].x}" y2="${nodes[v].y}" stroke="var(--rule)" stroke-width="${u === 0 ? 1 : 1.6}"/>`).join('');
    out += `<circle cx="${cx}" cy="${cy}" r="18" fill="var(--red)"/><text class="you" x="${cx}" y="${cy + 4}" text-anchor="middle">YOU</text>`;
    nodes.slice(1).forEach(nd => { const c = nd.c, h = health(c); const dim = gf && !(c.goals || []).includes(gf); const nm = small || many ? String(c.name).split(' ')[0] : c.name;
      out += `<g class="node" data-act="open" data-id="${esc(c.id)}" opacity="${dim ? .25 : 1}"><circle cx="${nd.x}" cy="${nd.y}" r="${nd.r + 4}" fill="none" stroke="${hc(h.k)}" stroke-width="2.5"/><circle cx="${nd.x}" cy="${nd.y}" r="${nd.r}" fill="${col(c.type)}"${['alum', 'client', 'biz'].includes(c.type) ? '' : ' stroke="var(--ink)" stroke-width="1.5"'}/><title>${esc(c.name)}${c.company ? ' · ' + esc(c.company) : ''} · ${esc(h.l)}</title></g><text x="${nd.x}" y="${nd.y + nd.r + 18}" text-anchor="middle" opacity="${dim ? .3 : 1}">${esc(nm)}</text>`; });
    s.innerHTML = out;
  };
  graphRO = new ResizeObserver(draw); graphRO.observe(s);
}

/* ---------- dialogs ---------- */
function dialog(html) { $('#layer').innerHTML = `<div class="ov" data-act="ovclose"><div class="dlg" role="dialog" aria-modal="true">${html}</div></div>`; const f = $('#layer input:not([type=checkbox]),#layer textarea'); if (f) f.focus(); }
const closeDlg = () => { $('#layer').innerHTML = ''; };
function addDialog(prefill = {}, cid = null) {
  const c = cid ? contacts[cid] : null; const others = list(); const sl = searchLinks(prefill.name, prefill.company);
  dialog(`<h2>${c ? 'Schedule a chat with ' + esc(c.name) : 'Add a meeting'}</h2><p class="hint" style="margin-top:-6px">Only the name is required. The brief and questions are written when you save.</p>
  <form data-form="add" data-cid="${esc(cid || '')}">
   ${c ? '' : `<div class="row"><div class="field"><label for="f-name">Name *</label><input id="f-name" name="name" required value="${esc(prefill.name || '')}"></div><div class="field"><label for="f-co">Company</label><input id="f-co" name="company" value="${esc(prefill.company || '')}"></div></div>
   <div class="row"><div class="field"><label for="f-role">Role</label><input id="f-role" name="role" placeholder="e.g. Analyst" value="${esc(prefill.role || '')}"></div><div class="field"><label for="f-type">Type</label><select id="f-type" name="type">${Object.entries(TYPES).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></div></div>
   <div class="row"><div class="field"><label for="f-email">Email <span class="hint">(for invites and drafts)</span></label><input id="f-email" name="email" type="email" value="${esc(prefill.email || '')}"></div><div class="field"><label for="f-li">LinkedIn URL <span class="hint">(optional)</span></label><input id="f-li" name="linkedin" type="url" placeholder="https://linkedin.com/in/…" value="${esc(prefill.linkedin || '')}"></div></div>
   <div class="field"><label for="f-intro">Introduced by</label><select id="f-intro" name="introducedBy"><option value="">No one / met directly</option>${others.map(o => `<option value="${esc(o.id)}">${esc(o.name)}</option>`).join('')}</select></div>`}
   <div class="row"><div class="field"><label for="f-date">Date</label><input id="f-date" name="date" type="date" value="${addDays(today(), 1)}"></div><div class="field"><label for="f-time">Time</label><input id="f-time" name="time" type="time" value="15:00"></div><div class="field"><label for="f-dur">Length</label><select id="f-dur" name="dur"><option>15</option><option selected>30</option><option>45</option><option>60</option><option>90</option></select></div></div>
   <div class="field"><label for="f-loc">Where</label><input id="f-loc" name="location" placeholder="Coffee shop, Zoom link, office…"></div>
   ${c ? '' : `<div class="field"><label for="f-notes">Why you're meeting / what you know</label><textarea id="f-notes" name="notes" placeholder="e.g. UConsulting alum, spoke at alumni night">${esc(prefill.notes || '')}</textarea></div>
   <details class="field"><summary style="cursor:pointer;font-weight:600;font-size:14px">Paste their LinkedIn or bio (optional, makes the brief sharper)</summary>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0"><a class="btn sm" id="sl-li" href="${esc(sl.li)}" target="_blank" rel="noopener">Find on LinkedIn ↗</a><a class="btn sm" id="sl-g" href="${esc(sl.g)}" target="_blank" rel="noopener">Search Google ↗</a></div>
    <textarea name="profileText" aria-label="Pasted profile" placeholder="Copy their About and Experience sections and paste here"></textarea></details>`}
   <label class="check"><input type="checkbox" name="invite"> Invite them on the calendar event <span class="hint">(Google Calendar will offer to email them)</span></label>
   <p class="hint">Clear the date to save the contact without a meeting.</p>
   <div class="foot"><button type="button" class="btn" data-act="close">Cancel</button><button class="btn pri">Save</button></div></form>`);
}
async function submitAdd(f) {
  const fd = Object.fromEntries(new FormData(f)); const cid = f.dataset.cid; let id = cid;
  if (!id) {
    const name = String(fd.name || '').trim(); if (!name) return;
    const ex = list().find(c => c.name.toLowerCase() === name.toLowerCase());
    if (ex) id = ex.id;
    else { id = uidGen('c-'); contacts[id] = {id, name, company:String(fd.company || '').trim(), role:String(fd.role || '').trim(), type:fd.type || 'alum', email:String(fd.email || '').trim(), linkedin:String(fd.linkedin || '').trim(), introducedBy:fd.introducedBy || '', notes:String(fd.notes || '').trim(), profileText:String(fd.profileText || '').trim(), goals:[], asks:[], meetings:[], cadence:42, createdAt:Date.now(), briefStatus:'idle', shared:false}; }
  }
  let mt = null;
  if (fd.date) { mt = {id:uidGen('m-'), date:fd.date, time:fd.time || '', dur:+fd.dur || 30, location:String(fd.location || '').trim(), status:'scheduled', invite:!!fd.invite}; const m = mt; await mutate(id, c => { c.meetings = (c.meetings || []).concat(m); }); }
  else await mutate(id, () => {});
  S.sel = id; render(); window.scrollTo(0, 0);
  const c = contacts[id];
  if (mt) dialog(`<h2>Saved</h2><p>Your brief for ${esc(c.name)} is being written now. Add the chat to your calendar:</p><div class="foot"><button class="btn" data-act="close">Skip</button><a class="btn pri" data-act="close" href="${esc(gcalLink(meetEvent(c, mt)))}" target="_blank" rel="noopener">Add to Google Calendar ↗</a></div>`);
  else closeDlg();
  if (!c.brief || Date.now() - (c.briefAt || 0) > 30 * 864e5) research(id);
}
function debriefDialog(id, mid) {
  const c = contacts[id];
  dialog(`<h2>Debrief: ${esc(c.name)}</h2><form data-form="debrief" data-id="${esc(id)}" data-m="${esc(mid)}">
   <div class="field"><label for="d-n">What did you talk about? What stood out?</label><textarea id="d-n" name="debrief" required placeholder="Their path, advice they gave, personal details to remember"></textarea></div>
   <div class="field"><label for="d-x">Next steps</label><input id="d-x" name="next" placeholder="e.g. Send resume, follow up after finals"></div>
   <div class="row"><div class="field"><label for="d-at">Did they offer anything?</label><select id="d-at" name="askType"><option value="">Nothing specific</option><option>Referral</option><option>Intro</option><option>Advice</option></select></div><div class="field"><label for="d-a">Details</label><input id="d-a" name="askText" placeholder="e.g. Intro to their recruiter"></div></div>
   <div class="field"><label for="d-c">Check in again in</label><select id="d-c" name="cad">${[[14, '2 weeks'], [28, '4 weeks'], [42, '6 weeks'], [56, '8 weeks'], [84, '12 weeks']].map(([d, l]) => `<option value="${d}" ${(c.cadence || 42) == d ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
   <label class="check"><input type="checkbox" name="thanks" checked> Write a thank-you email draft</label>
   <div class="foot"><button type="button" class="btn" data-act="close">Cancel</button><button class="btn pri">Save debrief</button></div></form>`);
}
async function submitDebrief(f) {
  const fd = Object.fromEntries(new FormData(f)); const id = f.dataset.id, mid = f.dataset.m;
  const cad = +fd.cad || 42; const due = addDays(today(), cad);
  await mutate(id, c => { const m = c.meetings.find(x => x.id === mid); if (m) { m.status = 'done'; m.debrief = String(fd.debrief || ''); m.nextSteps = String(fd.next || ''); } c.lastContact = m && m.date <= today() ? m.date : today(); c.cadence = cad; c.nextCheckIn = due; c.pendingReminder = due; if (fd.askType && fd.askText) c.asks = (c.asks || []).concat({type:fd.askType, text:String(fd.askText), done:false, date:today()}); });
  if (fd.thanks) draftEmail(id, 'thanks'); else { closeDlg(); toast('Debrief saved. Add the check-in reminder from their page.'); }
}
async function draftEmail(id, kind) {
  const c = contacts[id];
  dialog(`<h2>${kind === 'thanks' ? 'Thank-you' : 'Check-in'} for ${esc(c.name)}</h2><p><span class="spin"></span> Writing a draft…</p>`);
  const last = (c.meetings || []).filter(m => m.status === 'done').sort((a, b) => mDate(b) - mDate(a))[0];
  try {
    const d = await ai({kind:'email', type:kind, about:settings.about, firstName:me.first, contact:contactPayload(c), last:last ? {date:last.date, debrief:last.debrief, nextSteps:last.nextSteps} : null});
    const r = d.result || {};
    const rem = c.pendingReminder ? `<a class="btn" href="${esc(gcalLink({summary:'Check in with ' + c.name, date:c.pendingReminder, allDay:true, description:'Reach out to ' + c.name + (c.company ? ' (' + c.company + ')' : '') + '.\n\n' + SITE}))}" target="_blank" rel="noopener">Add check-in reminder ↗</a>` : '';
    dialog(`<h2>${kind === 'thanks' ? 'Thank-you' : 'Check-in'} for ${esc(c.name)}</h2><form data-form="draft" data-id="${esc(id)}">
     <div class="field"><label for="e-to">To</label><input id="e-to" name="to" type="email" value="${esc(c.email)}" placeholder="Their email"></div>
     <div class="field"><label for="e-s">Subject</label><input id="e-s" name="subject" value="${esc(r.subject)}"></div>
     <div class="field"><label for="e-b">Message</label><textarea id="e-b" name="body" style="min-height:220px">${esc(r.body)}</textarea></div>
     <p class="hint">Edit it here, then open it in Gmail. Nothing is sent until you send it yourself.</p>
     <div class="foot">${rem}<button type="button" class="btn" data-act="copydraft">Copy</button><a class="btn pri" id="gm-link" href="${esc(gmailLink(c.email, r.subject, r.body))}" target="_blank" rel="noopener">Open in Gmail ↗</a></div></form>`);
  } catch (e) { dialog(`<h2>Couldn't write the draft</h2><p>${esc(e.message || 'Try again.')}</p><div class="foot"><button class="btn" data-act="close">Close</button></div>`); }
}
function settingsDialog() {
  dialog(`<h2>About me</h2><p class="hint" style="margin-top:-6px">Used to find common ground and to write questions and emails that sound like you. Only you and the AI see this.</p><form data-form="settings"><div class="field"><textarea name="about" style="min-height:160px" aria-label="About me" placeholder="e.g. Second-year Econ major from San Diego. UConsulting member since fall 2026, worked on a healthcare client project. Interested in strategy consulting and private equity.">${esc(settings.about)}</textarea></div><p class="hint">Signed in as ${esc(me.email)}. <button type="button" class="btn sm ghost" style="color:var(--cold);padding:0 6px" data-act="delacct">Delete my account and data</button></p><div class="foot"><button type="button" class="btn ghost" data-act="signout">Sign out</button><button type="button" class="btn" data-act="close">Cancel</button><button class="btn pri">Save</button></div></form>`);
}
function alumDialog(a) {
  a = a || {};
  dialog(`<h2>${a.id ? 'Edit alum' : 'Add an alum'}</h2><form data-form="alum" data-a="${esc(a.id || '')}">
   <div class="row"><div class="field"><label for="a-n">Name *</label><input id="a-n" name="name" required value="${esc(a.name)}"></div><div class="field"><label for="a-c">Firm</label><input id="a-c" name="company" value="${esc(a.company)}"></div></div>
   <div class="row"><div class="field"><label for="a-r">Role</label><input id="a-r" name="role" value="${esc(a.role)}"></div><div class="field"><label for="a-y">UCLA class year</label><input id="a-y" name="grad_year" value="${esc(a.grad_year)}" placeholder="e.g. 2022"></div></div>
   <div class="row"><div class="field"><label for="a-l">LinkedIn URL</label><input id="a-l" name="linkedin" type="url" value="${esc(a.linkedin)}"></div><div class="field"><label for="a-e">Email (if they're happy to be contacted)</label><input id="a-e" name="email" type="email" value="${esc(a.email)}"></div></div>
   <div class="field"><label for="a-t">Notes for members</label><textarea id="a-t" name="notes" placeholder="e.g. Spoke at alumni night, happy to do coffee chats">${esc(a.notes)}</textarea></div>
   <p class="hint">Every member can see this entry.</p>
   <div class="foot">${a.id ? `<button type="button" class="btn ghost" style="color:var(--cold)" data-act="alumdel" data-a="${esc(a.id)}">Delete</button>` : ''}<button type="button" class="btn" data-act="close">Cancel</button><button class="btn pri">Save</button></div></form>`);
}

/* ---------- meetings: edit, reschedule, delete ---------- */
function meetingDialog(id, mid) {
  const c = contacts[id], m = (c.meetings || []).find(x => x.id === mid); if (!m) return;
  const done = m.status === 'done';
  dialog(`<h2>Edit chat with ${esc(c.name)}</h2><form data-form="medit" data-id="${esc(id)}" data-m="${esc(mid)}">
   <div class="row"><div class="field"><label for="me-d">Date</label><input id="me-d" name="date" type="date" required value="${esc(m.date)}"></div><div class="field"><label for="me-t">Time</label><input id="me-t" name="time" type="time" value="${esc(m.time)}"></div><div class="field"><label for="me-u">Length</label><select id="me-u" name="dur">${[15, 30, 45, 60, 90].map(n => `<option ${(+m.dur || 30) === n ? 'selected' : ''}>${n}</option>`).join('')}</select></div></div>
   <div class="field"><label for="me-l">Where</label><input id="me-l" name="location" value="${esc(m.location)}"></div>
   ${done ? `<div class="field"><label for="me-n">Debrief notes</label><textarea id="me-n" name="debrief">${esc(m.debrief)}</textarea></div><div class="field"><label for="me-x">Next steps</label><input id="me-x" name="next" value="${esc(m.nextSteps)}"></div>` : ''}
   <div class="foot"><button type="button" class="btn ghost" style="color:var(--cold);margin-right:auto" data-act="mdelask" data-id="${esc(id)}" data-m="${esc(mid)}">Delete chat</button><button type="button" class="btn" data-act="close">Cancel</button><button class="btn pri">Save</button></div></form>`);
}
function calendarFollowup(c, m, kind) {
  const find = `<a class="btn" href="${esc(calSearch(c))}" target="_blank" rel="noopener">1. Find the old event ↗</a>`;
  if (kind === 'deleted') return dialog(`<h2>Chat deleted</h2><p>If it was on your Google Calendar, remove it there too. UConnect can't change events already in your calendar.</p><div class="foot">${find}<button class="btn pri" data-act="close">Done</button></div>`);
  dialog(`<h2>Update your calendar</h2><p>The chat with ${esc(c.name)} is now <strong>${esc(fmtD(m.date))}${m.time ? ' at ' + esc(fmtT(m.time)) : ''}</strong>. UConnect can't change events already in your Google Calendar, so delete the old one and add the new time.</p><div class="foot">${find}<a class="btn pri" href="${esc(gcalLink(meetEvent(c, m)))}" target="_blank" rel="noopener">2. Add the new time ↗</a><button class="btn ghost" data-act="close">Skip</button></div>`);
}
async function submitMeeting(f) {
  const fd = Object.fromEntries(new FormData(f)); const id = f.dataset.id, mid = f.dataset.m;
  const before = {...contacts[id].meetings.find(x => x.id === mid)};
  await mutate(id, c => { const m = c.meetings.find(x => x.id === mid); if (!m) return; m.date = fd.date; m.time = fd.time || ''; m.dur = +fd.dur || 30; m.location = String(fd.location || '').trim(); if (m.status === 'done') { m.debrief = String(fd.debrief || ''); m.nextSteps = String(fd.next || ''); } });
  const after = contacts[id].meetings.find(x => x.id === mid);
  const moved = before.date !== after.date || (before.time || '') !== after.time || (+before.dur || 30) !== after.dur || (before.location || '') !== after.location;
  if (after.status !== 'done' && moved) calendarFollowup(contacts[id], after, 'moved'); else { closeDlg(); toast('Chat updated'); }
}

/* ---------- CSV / spreadsheet parsing ---------- */
function parseTable(text) {
  text = String(text || '').replace(/^\uFEFF/, '');
  const firstLine = text.split(/\r?\n/).find(l => l.trim()) || '';
  const delim = firstLine.includes('\t') && !firstLine.includes(',') ? '\t' : (firstLine.split('\t').length > firstLine.split(',').length ? '\t' : ',');
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"' && cell === '') q = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.map(r => r.map(x => x.trim())).filter(r => r.some(Boolean));
}
function tableObjects(rows, needs) {
  const hi = rows.findIndex(r => needs.some(n => r.map(x => x.toLowerCase()).includes(n)));
  if (hi < 0) return null;
  const head = rows[hi].map(h => h.toLowerCase().replace(/[^a-z]/g, ''));
  return rows.slice(hi + 1).map(r => { const o = {}; head.forEach((h, i) => { o[h] = r[i] || ''; }); return o; });
}
const pick = (o, keys) => { for (const k of keys) if (o[k]) return o[k]; return ''; };
let pendingImport = null;

/* ---------- LinkedIn import, export ---------- */
function importLinkedInDialog() {
  pendingImport = null;
  dialog(`<h2>Import LinkedIn connections</h2>
   <p class="hint" style="margin-top:-6px">Bring your LinkedIn connections into UConnect so you can prep for and track any of them.</p>
   <ol class="hint" style="font-size:14px;line-height:1.6;padding-left:20px"><li>On LinkedIn, click <strong>Me</strong> → <strong>Settings &amp; Privacy</strong> → <strong>Data privacy</strong> → <strong>Get a copy of your data</strong>.</li><li>Choose <strong>Connections</strong> only and click <strong>Request archive</strong>. LinkedIn emails you a download link, usually within about 10 minutes.</li><li>Download it, open the zip, and choose the <strong>Connections.csv</strong> file below.</li></ol>
   <div class="field"><label for="li-file">Connections.csv</label><input id="li-file" type="file" accept=".csv,text/csv"></div>
   <div id="li-preview"></div>
   <div class="foot"><button type="button" class="btn" data-act="close">Cancel</button><button type="button" class="btn pri" id="li-go" data-act="importgo" disabled>Import</button></div>`);
}
function previewLinkedIn(text) {
  const objs = tableObjects(parseTable(text), ['first name', 'firstname']);
  const box = $('#li-preview'), go = $('#li-go');
  if (!objs) { box.innerHTML = `<div class="banner err">That file doesn't look like LinkedIn's Connections.csv. It needs "First Name" and "Last Name" columns.</div>`; go.disabled = true; return; }
  const have = new Set(list().map(c => c.name.toLowerCase()));
  const people = objs.map(o => ({name:(pick(o, ['firstname']) + ' ' + pick(o, ['lastname'])).trim(), company:pick(o, ['company']), role:pick(o, ['position', 'title']), email:pick(o, ['emailaddress', 'email']), linkedin:https(pick(o, ['url', 'profileurl'])), connected:pick(o, ['connectedon'])})).filter(p => p.name);
  const fresh = people.filter(p => !have.has(p.name.toLowerCase()));
  pendingImport = {kind:'linkedin', rows:fresh};
  box.innerHTML = `<div class="banner">Found ${plural(people.length, 'connection')}. ${plural(fresh.length, 'new contact')} will be added${people.length - fresh.length ? `; ${people.length - fresh.length} already in UConnect will be skipped` : ''}.</div>
   <div class="field"><label for="li-type">Add them as</label><select id="li-type">${Object.entries(TYPES).map(([k, v]) => `<option value="${k}" ${k === 'other' ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></div>
   <p class="hint">Imported people show in People and Club search, but not on your network map until you have a chat with them.</p>`;
  go.disabled = !fresh.length; go.textContent = fresh.length ? 'Import ' + plural(fresh.length, 'contact') : 'Nothing new to import';
}
async function runLinkedInImport() {
  const rows = (pendingImport && pendingImport.rows) || []; if (!rows.length) return;
  const type = ($('#li-type') || {}).value || 'other'; const go = $('#li-go'); go.disabled = true;
  const now = new Date().toISOString(); const made = [];
  rows.forEach(p => { const id = uidGen('c-'); const data = {name:p.name, company:p.company, role:p.role, email:p.email, linkedin:p.linkedin, type, notes:p.connected ? 'LinkedIn connection since ' + p.connected + '.' : 'Imported from LinkedIn.', goals:[], asks:[], meetings:[], cadence:42, createdAt:Date.now(), briefStatus:'idle', source:'linkedin'}; made.push({id, owner:me.user.id, data, shared:false, updated_at:now}); });
  for (let i = 0; i < made.length; i += 200) {
    go.textContent = 'Importing ' + Math.min(i + 200, made.length) + ' of ' + made.length + '…';
    const { error } = await sb.from('contacts').upsert(made.slice(i, i + 200));
    if (error) { toast("Import stopped: " + error.message); break; }
    made.slice(i, i + 200).forEach(r => { contacts[r.id] = {...r.data, id:r.id, shared:false}; });
  }
  pendingImport = null; closeDlg(); S.view = 'people'; S.sel = null; history.replaceState(null, '', '#people'); render(); toast('Imported ' + plural(made.length, 'contact'));
}
function download(name, text, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], {type})); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
const csvCell = v => { const t = String(v ?? ''); return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
function exportDialog() {
  dialog(`<h2>Download your data</h2><p>Keep a copy of your network, or open it in Excel or Google Sheets.</p>
   <div class="foot" style="justify-content:flex-start"><button class="btn pri" data-act="exportcsv">Spreadsheet (.csv)</button><button class="btn" data-act="exportjson">Full backup (.json)</button></div>
   <p class="hint">The spreadsheet has one row per contact. The backup also includes briefs, chats, asks and goals.</p><div class="foot"><button class="btn ghost" data-act="close">Close</button></div>`);
}
function exportCSV() {
  const head = ['Name', 'Company', 'Role', 'Type', 'Email', 'LinkedIn', 'Health', 'Last talked', 'Next chat', 'Chats done', 'Open asks', 'Goals', 'Shared with club', 'Notes'];
  const rows = list().map(c => { const u = upcoming(c)[0]; return [c.name, c.company, c.role, TYPES[c.type] || '', c.email, c.linkedin, health(c).l, c.lastContact || '', u ? u.date : '', (c.meetings || []).filter(m => m.status === 'done').length, (c.asks || []).filter(a => !a.done).map(a => a.type + ': ' + a.text).join('; '), (c.goals || []).map(goalName).filter(Boolean).join('; '), c.shared ? 'Yes' : 'No', c.notes]; });
  download('uconnect-contacts-' + today() + '.csv', '\uFEFF' + [head, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n'), 'text/csv'); toast('Spreadsheet downloaded');
}
function exportJSON() { download('uconnect-backup-' + today() + '.json', JSON.stringify({exported:new Date().toISOString(), email:me.email, about:settings.about, goals:settings.goals, contacts:list()}, null, 2), 'application/json'); toast('Backup downloaded'); }

/* ---------- officers: alumni spreadsheet import ---------- */
function importAlumniDialog() {
  pendingImport = null;
  dialog(`<h2>Import alumni from a spreadsheet</h2>
   <p class="hint" style="margin-top:-6px">The first row must be column names. UConnect looks for: <strong>Name</strong> (or First name + Last name), <strong>Firm</strong> or Company, <strong>Role</strong> or Title, <strong>Class</strong> or Grad year, <strong>LinkedIn</strong>, <strong>Email</strong>, <strong>Notes</strong>. Other columns are ignored.</p>
   <div class="field"><label for="al-file">Upload a .csv file (in Excel: File → Save As → CSV; in Google Sheets: File → Download → .csv)</label><input id="al-file" type="file" accept=".csv,.tsv,.txt,text/csv"></div>
   <div class="field"><label for="al-paste">Or copy the cells, header row included, and paste them here</label><textarea id="al-paste" placeholder="Name&#9;Firm&#9;Role&#9;Class"></textarea></div>
   <div id="al-preview"></div>
   <div class="foot"><button type="button" class="btn" data-act="close">Cancel</button><button type="button" class="btn pri" id="al-go" data-act="alumgo" disabled>Import</button></div>`);
}
function previewAlumni(text) {
  const box = $('#al-preview'), go = $('#al-go');
  const objs = tableObjects(parseTable(text), ['name', 'full name', 'first name', 'firstname']);
  if (!objs) { box.innerHTML = text.trim() ? `<div class="banner err">Couldn't find a header row with a Name column.</div>` : ''; go.disabled = true; return; }
  const have = new Set(alumni.map(a => (a.name + '|' + (a.company || '')).toLowerCase()));
  const all = objs.map(o => ({name:pick(o, ['name', 'fullname']) || (pick(o, ['firstname']) + ' ' + pick(o, ['lastname'])).trim(), company:pick(o, ['firm', 'company', 'employer', 'organization']), role:pick(o, ['role', 'title', 'position', 'jobtitle']), grad_year:pick(o, ['class', 'classyear', 'gradyear', 'graduationyear', 'year']), linkedin:https(pick(o, ['linkedin', 'linkedinurl', 'url', 'profile'])), email:pick(o, ['email', 'emailaddress']), notes:pick(o, ['notes', 'note', 'comments'])})).filter(a => a.name);
  const fresh = all.filter(a => !have.has((a.name + '|' + a.company).toLowerCase()));
  pendingImport = {kind:'alumni', rows:fresh};
  box.innerHTML = `<div class="banner">Found ${plural(all.length, 'alum', 'alumni')}. ${plural(fresh.length, 'new entry', 'new entries')}${all.length - fresh.length ? `; ${all.length - fresh.length} already in the directory will be skipped` : ''}.</div>${fresh.length ? `<table class="stack"><thead><tr><th>Name</th><th>Firm</th><th>Role</th><th>Class</th></tr></thead><tbody>${fresh.slice(0, 5).map(a => `<tr><td>${esc(a.name)}</td><td>${esc(a.company)}</td><td>${esc(a.role)}</td><td>${esc(a.grad_year)}</td></tr>`).join('')}</tbody></table>${fresh.length > 5 ? `<p class="hint">…and ${fresh.length - 5} more.</p>` : ''}` : ''}`;
  go.disabled = !fresh.length; go.textContent = fresh.length ? 'Import ' + plural(fresh.length, 'alum', 'alumni') : 'Nothing new to import';
}
async function runAlumniImport() {
  const rows = (pendingImport && pendingImport.rows) || []; if (!rows.length) return;
  const go = $('#al-go'); go.disabled = true; let n = 0;
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await sb.from('alumni').insert(rows.slice(i, i + 200).map(a => ({...a, added_by:me.user.id, added_by_email:me.email})));
    if (error) { toast('Import stopped: ' + error.message); break; }
    n += Math.min(200, rows.length - i);
  }
  pendingImport = null; closeDlg(); toast('Added ' + plural(n, 'alum', 'alumni') + ' to the directory'); reloadClub();
}

/* ---------- intro requests ---------- */
function introDialog(contactId) {
  const l = links.find(x => x.contact_id === contactId); if (!l) return;
  const first = String(l.owner_name || l.owner_email).split(' ')[0];
  dialog(`<h2>Ask ${esc(first)} for an intro</h2><p class="hint" style="margin-top:-6px">${esc(first)} will see your request on their Club network page and can accept or decline.</p>
   <form data-form="introreq" data-c="${esc(contactId)}"><div class="field"><label for="ir-m">Message to ${esc(first)}</label><textarea id="ir-m" name="message" required style="min-height:140px">Hi ${esc(first)}! I saw you know ${esc(l.name)}${l.company ? ' at ' + esc(l.company) : ''}. I'm interested in ${esc(l.company || 'their work')} and would really appreciate an intro if you're comfortable with it. Happy to send a short blurb about me to forward.</textarea></div>
   <div class="foot"><button type="button" class="btn" data-act="close">Cancel</button><button class="btn pri">Send request</button></div></form>`);
}
async function submitIntro(f) {
  const l = links.find(x => x.contact_id === f.dataset.c); if (!l) return;
  const row = {requester:me.user.id, requester_email:me.email, requester_name:me.name, owner:l.owner, owner_email:l.owner_email, owner_name:l.owner_name, contact_id:l.contact_id, contact_name:l.name, company:l.company, message:String(new FormData(f).get('message') || '').trim(), status:'pending'};
  const { error } = await sb.from('intro_requests').insert(row);
  if (error) return toast("Couldn't send: " + error.message);
  const first = String(l.owner_name || l.owner_email).split(' ')[0];
  dialog(`<h2>Request sent</h2><p>${esc(first)} will see it the next time they open UConnect. Want to give them a heads-up?</p><div class="foot"><a class="btn" target="_blank" rel="noopener" href="${esc(gmailLink(l.owner_email, 'Intro request on UConnect', 'Hey ' + first + ',\n\nI just sent you an intro request on UConnect for ' + l.name + '. No pressure at all, thanks for considering it!\n\n' + SITE + '#club\n\n' + me.first))}">Email ${esc(first)} ↗</a><button class="btn pri" data-act="close">Done</button></div>`);
  reloadClub();
}
async function setIntro(id, status, response) {
  const patch = {status, updated_at:new Date().toISOString()}; if (response != null) patch.response = response;
  const { error } = await sb.from('intro_requests').update(patch).eq('id', id);
  if (error) return toast("Couldn't update: " + error.message);
  const r = intros.find(x => x.id === id); if (r) Object.assign(r, patch); render();
}
function introEmail(r) {
  const c = contacts[r.contact_id]; const cf = String(r.contact_name).split(' ')[0]; const rf = String(r.requester_name || r.requester_email).split(' ')[0];
  return gmailLink(c && c.email ? c.email : '', 'Intro: ' + r.contact_name + ' <> ' + (r.requester_name || rf), 'Hi ' + cf + ',\n\nI\'d like to introduce you to ' + (r.requester_name || rf) + ', a fellow member of UConsulting at UCLA who is interested in ' + (r.company || 'your work') + '. I think you two would have a great conversation.\n\n' + rf + ', meet ' + cf + '. I\'ll let you take it from here!\n\nBest,\n' + me.first, r.requester_email);
}
const ISTAT = {pending:'Waiting for a reply', accepted:'Accepted', declined:'Declined', done:'Intro made', expired:'Expired: no reply in 30 days'};
function vIntros() {
  const mine = intros.filter(r => r.owner === me.user.id && ['pending', 'accepted'].includes(introStatus(r)));
  const sent = intros.filter(r => r.requester === me.user.id);
  if (!mine.length && !sent.length) return '';
  return `<section class="sec"><h2>Intro requests</h2>
   ${mine.length ? `<h3>For you to handle</h3>${mine.map(r => `<div class="card"><p style="margin:0 0 6px"><strong>${esc(r.requester_name || r.requester_email)}</strong> would like an intro to <strong>${esc(r.contact_name)}</strong>${r.company ? ' at ' + esc(r.company) : ''}.${r.status === 'pending' && introAge(r) >= 14 ? ` <span class="chip"><span class="dot h-cooling"></span>Waiting ${introAge(r)} days</span>` : ''}</p>${r.message ? `<p class="meta" style="margin:0 0 10px;white-space:pre-wrap">${esc(r.message)}</p>` : ''}
     <div style="display:flex;gap:8px;flex-wrap:wrap">${r.status === 'pending' ? `<button class="btn sm pri" data-act="introaccept" data-r="${esc(r.id)}">Accept</button><button class="btn sm" data-act="introdecline" data-r="${esc(r.id)}">Decline</button>` : `<a class="btn sm pri" target="_blank" rel="noopener" href="${esc(introEmail(r))}">Draft intro email ↗</a><button class="btn sm" data-act="introdone" data-r="${esc(r.id)}">Mark intro made</button>`}<a class="btn sm ghost" target="_blank" rel="noopener" href="${esc(gmailLink(r.requester_email, 'Your intro request: ' + r.contact_name, ''))}">Email ${esc(String(r.requester_name || r.requester_email).split(' ')[0])} ↗</a></div></div>`).join('')}` : ''}
   ${sent.length ? `<h3>Your requests</h3><ul class="mini">${sent.map(r => `<li><span><strong>${esc(r.contact_name)}</strong>${r.company ? ' · ' + esc(r.company) : ''}<br><span class="meta">Asked ${esc(r.owner_name || r.owner_email)} ${esc(rel(ymd(new Date(r.created_at || Date.now()))).toLowerCase())}${r.response ? ' · "' + esc(r.response) + '"' : ''}</span></span><span style="display:flex;gap:8px;align-items:center">${(() => { const st = introStatus(r); return `<span class="chip"><span class="dot ${st === 'done' || st === 'accepted' ? 'h-warm' : st === 'declined' || st === 'expired' ? 'h-cold' : 'h-new'}"></span>${esc(ISTAT[st] || st)}</span>${st === 'pending' && introAge(r) >= 14 ? `<a class="btn sm" target="_blank" rel="noopener" href="${esc(gmailLink(r.owner_email, 'Quick reminder: intro to ' + r.contact_name, 'Hey ' + String(r.owner_name || '').split(' ')[0] + ',\n\nJust following up on my UConnect intro request for ' + r.contact_name + '. No pressure at all if now isn\'t a good time!\n\n' + SITE + '#club\n\n' + me.first))}">Send a reminder ↗</a>` : ''}${st === 'pending' ? `<button class="btn sm ghost" data-act="introcancel" data-r="${esc(r.id)}">Cancel</button>` : ''}`; })()}</span></li>`).join('')}</ul>` : ''}
  </section>`;
}

/* ---------- officers: AI setting ---------- */
async function setModel(v) {
  const { error } = await sb.from('app_settings').upsert({key:'model', value:v, updated_at:new Date().toISOString()});
  if (error) { toast("Couldn't change the setting: " + error.message); return; }
  appSettings.model = v; render(); toast(v === 'economy' ? 'Briefs now use Economy mode' : 'Briefs now use Standard mode');
}

/* ---------- events ---------- */
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act]'); if (!t) return; const a = t.dataset.act, id = t.dataset.id;
  if (a === 'ovclose' && e.target !== t) return;
  if (a === 'ovclose' || a === 'close') { if (t.tagName !== 'A') e.preventDefault(); return closeDlg(); }
  if (a === 'signin') { const { error } = await sb.auth.signInWithOAuth({provider:'google', options:{redirectTo:SITE, queryParams:{prompt:'select_account'}}}); if (error) signInScreen(error.message); return; }
  if (a === 'signout') { await sb.auth.signOut(); location.replace(SITE); return; }
  if (a === 'open') { S.sel = id; closeDlg(); render(); window.scrollTo(0, 0); }
  else if (a === 'back') { S.sel = null; render(); }
  else if (a === 'add') addDialog({}, id || null);
  else if (a === 'research') research(id);
  else if (a === 'debrief') debriefDialog(id, t.dataset.m);
  else if (a === 'thanks') draftEmail(id, 'thanks');
  else if (a === 'checkin') draftEmail(id, 'checkin');
  else if (a === 'remdone') mutate(id, c => { c.pendingReminder = ''; });
  else if (a === 'logtouch') { mutate(id, c => { c.lastContact = today(); c.nextCheckIn = addDays(today(), c.cadence || 42); }); toast('Logged. Relationship refreshed.'); }
  else if (a === 'share') mutate(id, c => { c.shared = t.checked; });
  else if (a === 'qdone') { const i = +t.dataset.i; mutate(id, c => { c.qs[i].done = t.checked; }); }
  else if (a === 'addq') dialog(`<h2>Add a question</h2><form data-form="addq" data-id="${esc(id)}"><div class="field"><input name="q" required aria-label="Question"></div><div class="foot"><button type="button" class="btn" data-act="close">Cancel</button><button class="btn pri">Add</button></div></form>`);
  else if (a === 'copyq') { const c = contacts[id]; navigator.clipboard.writeText(c.qs.map((q, i) => (i + 1) + '. ' + q.q).join('\n')).then(() => toast('Questions copied'), () => toast("Couldn't copy")); }
  else if (a === 'copydraft') { const f = t.closest('form'); navigator.clipboard.writeText(f.subject.value + '\n\n' + f.body.value).then(() => toast('Copied'), () => toast("Couldn't copy")); }
  else if (a === 'askdone') { const i = +t.dataset.i; mutate(id, c => { c.asks[i].done = t.checked; }); }
  else if (a === 'askdel') { const i = +t.dataset.i; mutate(id, c => { c.asks.splice(i, 1); }); }
  else if (a === 'tg') { const g = t.dataset.g; mutate(id, c => { c.goals = c.goals || []; c.goals = c.goals.includes(g) ? c.goals.filter(x => x !== g) : c.goals.concat(g); }); }
  else if (a === 'del') dialog(`<h2>Delete ${esc(contacts[id].name)}?</h2><p>This removes the contact, brief and notes. Events already on your calendar stay there.</p><div class="foot"><button class="btn" data-act="close">Cancel</button><button class="btn pri" style="background:var(--cold);border-color:var(--cold)" data-act="delgo" data-id="${esc(id)}">Delete</button></div>`);
  else if (a === 'delgo') { closeDlg(); S.sel = null; Object.values(contacts).filter(c => c.introducedBy === id).forEach(c => mutate(c.id, x => { x.introducedBy = ''; })); removeContact(id); }
  else if (a === 'filter') { S.filter = t.dataset.f; render(); }
  else if (a === 'gdel') { const g = t.dataset.g; settings.goals = settings.goals.filter(x => x.id !== g); saveSettings(); }
  else if (a === 'settings') settingsDialog();
  else if (a === 'firm') { e.preventDefault(); S.view = 'club'; S.sel = null; S.fq = t.dataset.f || ''; history.replaceState(null, '', '#club'); render(); window.scrollTo(0, 0); }
  else if (a === 'medit') meetingDialog(id, t.dataset.m);
  else if (a === 'mdelask') { const c = contacts[id], m = c.meetings.find(x => x.id === t.dataset.m); dialog(`<h2>Delete this chat?</h2><p>The ${esc(fmtD(m.date))} chat with ${esc(c.name)}${m.debrief ? ' and its debrief notes' : ''} will be removed. This can't be undone.</p><div class="foot"><button class="btn" data-act="close">Cancel</button><button class="btn pri" style="background:var(--cold);border-color:var(--cold)" data-act="mdelgo" data-id="${esc(id)}" data-m="${esc(m.id)}">Delete chat</button></div>`); }
  else if (a === 'mdelgo') { const c = contacts[id], m = c.meetings.find(x => x.id === t.dataset.m); const wasUpcoming = m && m.status !== 'done' && mDate(m) >= new Date(); await mutate(id, x => { x.meetings = x.meetings.filter(y => y.id !== t.dataset.m); }); if (wasUpcoming) calendarFollowup(contacts[id], m, 'deleted'); else { closeDlg(); toast('Chat deleted'); } }
  else if (a === 'importli') importLinkedInDialog();
  else if (a === 'importgo') runLinkedInImport();
  else if (a === 'export') exportDialog();
  else if (a === 'exportcsv') exportCSV();
  else if (a === 'exportjson') exportJSON();
  else if (a === 'alumimport') importAlumniDialog();
  else if (a === 'alumgo') runAlumniImport();
  else if (a === 'introreq') introDialog(t.dataset.c);
  else if (a === 'introaccept') setIntro(t.dataset.r, 'accepted');
  else if (a === 'introdone') { await setIntro(t.dataset.r, 'done'); toast('Marked as made. Nice work.'); }
  else if (a === 'introdecline') dialog(`<h2>Decline this intro?</h2><form data-form="introdecline" data-r="${esc(t.dataset.r)}"><div class="field"><label for="idn">Optional note (they'll see it)</label><input id="idn" name="note" placeholder="e.g. I don't know them well enough to make an intro"></div><div class="foot"><button type="button" class="btn" data-act="close">Cancel</button><button class="btn pri">Decline</button></div></form>`);
  else if (a === 'introcancel') { const { error } = await sb.from('intro_requests').delete().eq('id', t.dataset.r); if (error) toast("Couldn't cancel: " + error.message); else { intros = intros.filter(x => x.id !== t.dataset.r); render(); toast('Request cancelled'); } }
  else if (a === 'alumadd') alumDialog();
  else if (a === 'alumedit') alumDialog(alumni.find(x => x.id === t.dataset.a));
  else if (a === 'alumnet') { const al = alumni.find(x => x.id === t.dataset.a); addDialog({name:al.name, company:al.company, role:al.role, email:al.email, linkedin:al.linkedin, notes:'UConsulting alum' + (al.grad_year ? ', class of ' + al.grad_year : '') + (al.notes ? '. ' + al.notes : '')}); }
  else if (a === 'alumdel') { const { error } = await sb.from('alumni').delete().eq('id', t.dataset.a); closeDlg(); if (error) toast("Couldn't delete: " + error.message); reloadClub(); }
  else if (a === 'memask') { const em = t.dataset.e; dialog(`<h2>Remove ${esc(em)}?</h2><p>They won't be able to sign in to UConnect. Their shared contacts disappear from "who knows whom", and open intro requests they were part of are closed.</p><label class="check"><input type="checkbox" id="mdel-data"> <span>Also delete their account and everything in it<br><span class="hint">Contacts, notes, briefs and goals. This can't be undone. Leave unticked to keep their data in case they rejoin.</span></span></label><div class="foot"><button class="btn" data-act="close">Cancel</button><button class="btn pri" style="background:var(--cold);border-color:var(--cold)" data-act="memdel" data-e="${esc(em)}">Remove</button></div>`); }
  else if (a === 'memdel') {
    const em = t.dataset.e; const wipe = !!($('#mdel-data') && $('#mdel-data').checked); t.disabled = true;
    const { data, error } = await sb.rpc('remove_member', {p_email:em, p_delete_data:wipe});
    if (error) { t.disabled = false; return toast("Couldn't remove: " + error.message); }
    closeDlg(); members = members.filter(m => m.email !== em); stats = null; reloadClub();
    const bits = [data && data.links_hidden ? plural(data.links_hidden, 'shared contact') + ' hidden' : '', data && data.intros_closed ? plural(data.intros_closed, 'intro request') + ' closed' : '', data && data.data_deleted ? 'their data deleted' : ''].filter(Boolean);
    toast(em + ' removed' + (bits.length ? ': ' + bits.join(', ') : '') + '.');
  }
  else if (a === 'roleselfgo') {
    const { error } = await sb.from('members').update({role:'member'}).eq('email', me.email);
    if (error) { closeDlg(); render(); return toast(error.message.includes('at least one officer') ? 'UConnect needs at least one officer. Make someone else an officer first.' : "Couldn't change role: " + error.message); }
    closeDlg(); me.role = 'member'; document.body.classList.remove('officer'); const m = members.find(x => x.email === me.email); if (m) m.role = 'member'; stats = null;
    location.hash = '#today'; S.view = 'today'; render(); toast("You're now a member. Another officer can make you an officer again.");
  }
  else if (a === 'delacct') dialog(`<h2>Delete my account and data</h2><p>This permanently deletes your UConnect account and everything in it: contacts, notes, briefs, chats, goals and shared contacts. Intro requests you're part of are closed. It can't be undone.</p><p class="hint">Want a copy first? Close this, go to People and click Download.</p><form data-form="delacct"><div class="field"><label for="delacct-t">Type DELETE to confirm</label><input id="delacct-t" name="confirm" autocomplete="off" required></div><div class="foot"><button type="button" class="btn" data-act="close">Cancel</button><button class="btn pri" style="background:var(--cold);border-color:var(--cold)">Delete everything</button></div></form>`);
});
document.addEventListener('submit', async e => {
  const f = e.target; e.preventDefault(); const k = f.dataset.form;
  if (k === 'quick') { const v = $('#qname').value.trim(); const [n, ...co] = v.split(','); addDialog({name:n.trim(), company:co.join(',').trim()}); }
  else if (k === 'add') submitAdd(f);
  else if (k === 'medit') submitMeeting(f);
  else if (k === 'introreq') submitIntro(f);
  else if (k === 'delacct') {
    if (String(new FormData(f).get('confirm') || '').trim() !== 'DELETE') return toast('Type DELETE in capital letters to confirm.');
    const b = f.querySelector('.btn.pri'); b.disabled = true; b.textContent = 'Deleting…';
    const { error } = await sb.rpc('delete_my_account');
    if (error) { b.disabled = false; b.textContent = 'Delete everything'; return toast("Couldn't delete your account: " + error.message); }
    await sb.auth.signOut(); location.replace(SITE);
  }
  else if (k === 'introdecline') { closeDlg(); setIntro(f.dataset.r, 'declined', String(new FormData(f).get('note') || '').trim() || null); }
  else if (k === 'debrief') submitDebrief(f);
  else if (k === 'ask') { const fd = Object.fromEntries(new FormData(f)); mutate(f.dataset.id, c => { c.asks = (c.asks || []).concat({type:fd.type, text:String(fd.text), done:false, date:today()}); }); }
  else if (k === 'goal') { const fd = Object.fromEntries(new FormData(f)); settings.goals = settings.goals.concat({id:uidGen('g-'), name:String(fd.name).trim(), deadline:fd.deadline || ''}); saveSettings(); }
  else if (k === 'profile') { const t = String(new FormData(f).get('text') || '').trim(); const id = f.dataset.id; mutate(id, c => { c.profileText = t; }).then(() => research(id)); }
  else if (k === 'addq') { const q = String(new FormData(f).get('q') || '').trim(); if (q) mutate(f.dataset.id, c => { c.qs = (c.qs || []).concat({q, why:'Your question', done:false}); }); closeDlg(); }
  else if (k === 'settings') { settings.about = String(new FormData(f).get('about') || '').trim(); closeDlg(); saveSettings(); toast('Saved'); }
  else if (k === 'alum') {
    const fd = Object.fromEntries(new FormData(f)); const row = {name:String(fd.name).trim(), company:String(fd.company || '').trim(), role:String(fd.role || '').trim(), grad_year:String(fd.grad_year || '').trim(), linkedin:https(fd.linkedin), email:String(fd.email || '').trim(), notes:String(fd.notes || '').trim()};
    const aid = f.dataset.a; const { error } = aid ? await sb.from('alumni').update(row).eq('id', aid) : await sb.from('alumni').insert({...row, added_by:me.user.id, added_by_email:me.email});
    if (error) return toast("Couldn't save: " + error.message); closeDlg(); toast('Saved to the directory'); reloadClub();
  }
  else if (k === 'members') {
    const fd = Object.fromEntries(new FormData(f));
    const emails = [...new Set(String(fd.emails || '').split(/[\s,;]+/).map(x => x.trim().toLowerCase()).filter(x => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x)))];
    if (!emails.length) return toast('Enter at least one valid email.');
    const { error } = await sb.from('members').upsert(emails.map(em => ({email:em, role:fd.role === 'officer' ? 'officer' : 'member', added_by:me.email})), {onConflict:'email'});
    if (error) return toast("Couldn't add: " + error.message);
    toast(emails.length + ' added. They can sign in now.'); stats = null; reloadClub();
  }
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'psearch') { S.q = t.value; render(); return; }
  if (t.id === 'csearch') { S.cq = t.value; render(); return; }
  if (t.id === 'fsearch') { S.fq = t.value; render(); return; }
  if (t.id === 'f-name' || t.id === 'f-co') { const sl = searchLinks($('#f-name') && $('#f-name').value, $('#f-co') && $('#f-co').value); const x = $('#sl-li'), y = $('#sl-g'); if (x) x.href = sl.li; if (y) y.href = sl.g; }
  const f = t.closest && t.closest('form[data-form="draft"]'); if (f) { const g = $('#gm-link'); if (g) g.href = gmailLink(f.to.value, f.subject.value, f.body.value); }
  if (t.id === 'al-paste') { previewAlumni(t.value); return; }
  if (t.dataset && t.dataset.blur) {
    const k = t.dataset.blur, id = t.dataset.id, v = t.value.trim();
    if (k === 'name' && v) { const h = $('#ph-name'); if (h) h.textContent = v; }
    if (k === 'company' || k === 'role') { const sub = $('#ph-sub'); if (sub) sub.textContent = [k === 'role' ? v : (contacts[id] || {}).role, k === 'company' ? v : (contacts[id] || {}).company].filter(Boolean).join(' at '); }
    const key = id + '|' + k; clearTimeout(autoTimers[key]);
    autoTimers[key] = setTimeout(() => { delete autoTimers[key]; quietSave(id, k, v); }, 700);
    autoFlush[key] = () => quietSave(id, k, v);
  }
});
const autoTimers = {}, autoFlush = {};
function flushAutosave() { Object.keys(autoTimers).forEach(key => { clearTimeout(autoTimers[key]); delete autoTimers[key]; if (autoFlush[key]) autoFlush[key](); }); }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushAutosave(); });
window.addEventListener('pagehide', flushAutosave);
document.addEventListener('change', async e => {
  const t = e.target;
  if (t.id === 'gfilter') { S.goalFilter = t.value; render(); return; }
  if (t.id === 'li-file' || t.id === 'al-file') { const file = t.files && t.files[0]; if (!file) return; if (file.size > 5e6) { toast('That file is too large (over 5 MB).'); return; } const text = await file.text(); if (t.id === 'li-file') previewLinkedIn(text); else { const pa = $('#al-paste'); if (pa) pa.value = ''; previewAlumni(text); } return; }
  if (t.dataset.chg === 'model') { setModel(t.value); return; }
  if (t.dataset.chg === 'mrole') {
    if (t.dataset.e === me.email && t.value === 'member') { t.value = 'officer'; dialog(`<h2>Stop being an officer?</h2><p>You'll lose access to the Officers page, the member list and the AI setting. Another officer can make you an officer again.</p><div class="foot"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="roleselfgo">Make me a member</button></div>`); return; }
    const { error } = await sb.from('members').update({role:t.value}).eq('email', t.dataset.e);
    if (error) { render(); toast(error.message.includes('at least one officer') ? 'UConnect needs at least one officer. Make someone else an officer first.' : "Couldn't change role: " + error.message); }
    else { const m = members.find(x => x.email === t.dataset.e); if (m) m.role = t.value; stats = null; toast('Role updated'); }
    return;
  }
  if (t.dataset.chg) { const k = t.dataset.chg; const v = k === 'cadence' ? +t.value : t.value; mutate(t.dataset.id, c => { c[k] = v; }); }
});
document.addEventListener('focusout', e => { const t = e.target; if (t.dataset && t.dataset.blur) { const key = t.dataset.id + '|' + t.dataset.blur; if (autoTimers[key]) { clearTimeout(autoTimers[key]); delete autoTimers[key]; quietSave(t.dataset.id, t.dataset.blur, t.value.trim()); } } });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#layer').innerHTML) closeDlg(); });
window.addEventListener('hashchange', () => { const v = location.hash.slice(1); if (VIEWS.includes(v)) { S.view = v; S.sel = null; if (v === 'officers') stats = null; render(); } });
boot();
}
