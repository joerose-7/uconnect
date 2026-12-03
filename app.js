/* UConsulting Network — website version (Supabase + GitHub Pages) */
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
let contacts = {}, settings = {about:'', goals:[]}, links = [], alumni = [], members = [], usage = {briefs:0, cap:CFG.cap || 30}, stats = null;
const S = {view:(location.hash || '#today').slice(1), sel:null, filter:'all', q:'', goalFilter:'', cq:'', fq:''};
if (!VIEWS.includes(S.view)) S.view = 'today';
const queue = {};

function setStatus(t) { const el = $('#status'); if (el) el.textContent = t; }
let toastT;
function toast(t) { clearTimeout(toastT); let el = $('.toast'); if (!el) { el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); } el.textContent = t; toastT = setTimeout(() => el.remove(), 4500); }

/* ---------- auth + loading ---------- */
function screen(html) { document.body.classList.add('out'); $('#main').innerHTML = html; }
function signInScreen(msg) {
  screen(`<div class="gate"><div class="brand big"><i></i>UConsulting Network</div><h1>Your networking, organized.</h1><p class="sub">Prep briefs for every coffee chat, follow-ups that don't slip, and a map of who in the club knows whom. For UConsulting members.</p>${msg ? `<div class="banner err">${esc(msg)}</div>` : ''}<button class="btn pri" data-act="signin">Sign in with Google</button><p class="hint">Use the email your officers added to the member list.</p></div>`);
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
const month = () => new Date().toISOString().slice(0, 7);
async function loadAll() {
  const [c, p, l, a, mb, u] = await Promise.all([
    sb.from('contacts').select('id,data,shared'),
    sb.from('profiles').select('*').eq('user_id', me.user.id).maybeSingle(),
    sb.from('shared_links').select('*'),
    sb.from('alumni').select('*').order('name'),
    sb.from('members').select('email,name,role').order('email'),
    sb.from('usage').select('briefs').eq('user_id', me.user.id).eq('month', month()).maybeSingle(),
  ]);
  if (c.error) toast("Couldn't load your contacts: " + c.error.message);
  contacts = {}; (c.data || []).forEach(r => { contacts[r.id] = {...(r.data || {}), id:r.id, shared:!!r.shared}; });
  if (p.data) settings = {about:p.data.about || '', goals:Array.isArray(p.data.goals) ? p.data.goals : []};
  else await sb.from('profiles').upsert({user_id:me.user.id, email:me.email, display_name:me.name, about:'', goals:[]});
  links = l.data || []; alumni = a.data || []; members = mb.data || [];
  usage.briefs = (u.data && u.data.briefs) || 0;
}
async function reloadClub() {
  const [l, a, mb] = await Promise.all([sb.from('shared_links').select('*'), sb.from('alumni').select('*').order('name'), sb.from('members').select('email,name,role').order('email')]);
  links = l.data || links; alumni = a.data || alumni; members = mb.data || members; render();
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
const firmKey = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const knowsAt = co => { const k = firmKey(co); return k ? links.filter(l => firmKey(l.company) === k) : []; };

/* ---------- links (no Google approval needed) ---------- */
const stamp = (d, t) => d.replace(/-/g, '') + (t ? 'T' + t.replace(':', '') + '00' : '');
function endOf(o) { const d = new Date(o.date + 'T' + (o.time || '09:00')); d.setMinutes(d.getMinutes() + (o.mins || 30)); return {date:ymd(d), time:pad(d.getHours()) + ':' + pad(d.getMinutes())}; }
function gcalLink(o) {
  const e = endOf(o); const dates = o.allDay ? stamp(o.date) + '/' + stamp(addDays(o.date, 1)) : stamp(o.date, o.time || '09:00') + '/' + stamp(e.date, e.time);
  return 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + enc(o.summary) + '&dates=' + dates + (o.allDay ? '' : '&ctz=' + enc(TZ)) + '&details=' + enc(String(o.description || '').slice(0, 1500)) + (o.location ? '&location=' + enc(o.location) : '') + (o.invite && o.email ? '&add=' + enc(o.email) : '');
}
const gmailLink = (to, su, body) => 'https://mail.google.com/mail/?view=cm&fs=1&to=' + enc(to || '') + '&su=' + enc(su || '') + '&body=' + enc(String(body || '').slice(0, 1800));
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
  $('#use').textContent = 'Briefs this month: ' + usage.briefs + ' of ' + usage.cap;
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
  return `<h1>Who are you meeting?</h1><p class="sub">Type a name. You'll get a background brief, questions to ask and a calendar invite.</p>
  ${!settings.about ? `<div class="banner">Add a few lines about yourself (year, major, interests) so briefs can find common ground. <button class="btn sm" data-act="settings">Add now</button></div>` : ''}
  <form class="quick" data-form="quick"><input id="qname" placeholder="e.g. Jane Doe, Bain & Company" autocomplete="off" aria-label="Name and company"><button class="btn pri">Add meeting</button></form>
  ${all.length ? `<div class="stats"><span><b>${all.length}</b> contacts</span><span><b>${wk}</b> chats this week</span><span><b>${deb.length}</b> to debrief</span><span><b>${cold.length}</b> going cold</span><span><b>${openAsks}</b> open asks</span></div>` : ''}
  <div class="grid2"><div>
   <section class="sec"><h2>Upcoming</h2>${up.length ? `<ul class="agenda">${up.slice(0, 12).map((x, i) => `<li class="${i === 0 ? 'next' : ''}"><div class="when"><div class="t">${esc(fmtT(x.m.time) || 'Any time')}</div><div class="d">${esc(fmtD(x.m.date))} · ${esc(rel(x.m.date))}</div></div><div><button class="who" data-act="open" data-id="${esc(x.c.id)}">${esc(x.c.name)}</button><div class="meta">${esc([x.c.role, x.c.company].filter(Boolean).join(', ') || TYPES[x.c.type] || '')}${x.m.location ? ' · ' + esc(x.m.location) : ''}</div></div><div>${x.c.briefStatus === 'ready' ? `<button class="btn sm" data-act="open" data-id="${esc(x.c.id)}">Open prep</button>` : x.c.briefStatus === 'researching' && Date.now() - (x.c.briefStarted || 0) < 180000 ? '<span class="chip"><span class="spin"></span> Researching</span>' : `<button class="btn sm" data-act="research" data-id="${esc(x.c.id)}">Build brief</button>`}</div></li>`).join('')}</ul>` : `<div class="empty">No chats scheduled. Add one above and it shows up here, with its prep brief one click away.</div>`}</section>
  </div><div>
   <section class="sec"><h2>Debrief</h2>${deb.length ? `<ul class="mini">${deb.map(x => `<li><span><strong>${esc(x.c.name)}</strong><br><span class="meta">${esc(fmtD(x.m.date))}</span></span><button class="btn sm pri" data-act="debrief" data-id="${esc(x.c.id)}" data-m="${esc(x.m.id)}">Debrief</button></li>`).join('')}</ul>` : `<div class="empty">After each chat, log what you learned here. You'll get a thank-you draft and a check-in reminder.</div>`}</section>
   <section class="sec"><h2>Going cold</h2>${cold.length ? `<ul class="mini">${cold.slice(0, 8).map(c => `<li><span>${hchip(c)} <button class="who" style="font-size:15px" data-act="open" data-id="${esc(c.id)}">${esc(c.name)}</button><br><span class="meta">Last talked ${esc(rel(c.lastContact || today()))}</span></span><button class="btn sm" data-act="checkin" data-id="${esc(c.id)}">Draft check-in</button></li>`).join('')}</ul>` : `<div class="empty">Nobody is going cold. Contacts show up here when it's been too long since you talked.</div>`}</section>
  </div></div>`;
}
function vPeople() {
  const q = S.q.toLowerCase();
  const rows = list().filter(c => (S.filter === 'all' || c.type === S.filter) && (!q || [c.name, c.company, c.role].join(' ').toLowerCase().includes(q)));
  return `<h1>People</h1><p class="sub">Everyone in your network, with how warm each relationship is. Only you can see this list.</p>
  <div class="tools"><input id="psearch" placeholder="Search name, company, role" value="${esc(S.q)}" aria-label="Search"><div class="seg">${[['all', 'All'], ...Object.entries(TYPES)].map(([k, v]) => `<button data-act="filter" data-f="${k}" class="${S.filter === k ? 'on' : ''}">${esc(v)}</button>`).join('')}</div><button class="btn pri" data-act="add">Add meeting</button></div>
  ${rows.length ? `<table class="stack"><thead><tr><th>Name</th><th>Company</th><th>Type</th><th>Health</th><th>Last talked</th><th>Next chat</th><th>Shared</th></tr></thead><tbody>${rows.map(c => { const u = upcoming(c)[0]; return `<tr class="click" data-act="open" data-id="${esc(c.id)}"><td><strong>${esc(c.name)}</strong>${c.role ? `<div class="meta">${esc(c.role)}</div>` : ''}</td><td>${esc(c.company)}</td><td>${tchip(c.type)}</td><td>${hchip(c)}</td><td class="nowrap">${c.lastContact ? esc(rel(c.lastContact)) : '—'}</td><td class="nowrap">${u ? esc(fmtD(u.date)) : '—'}</td><td>${c.shared ? 'With club' : ''}</td></tr>`; }).join('')}</tbody></table>` : `<div class="empty">${Object.keys(contacts).length ? 'No one matches that search.' : 'No contacts yet. Add your first meeting to start your network.'}</div>`}`;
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
  return `<button class="btn sm ghost back" data-act="back">← Back</button>
  <div class="phead"><div><h1>${esc(c.name)}</h1><div class="meta" style="font-size:16px">${esc([c.role, c.company].filter(Boolean).join(' at '))}</div>
   <div class="tags" style="margin-top:10px">${tchip(c.type)} ${hchip(c)} ${https(c.linkedin) ? `<a class="chip" href="${esc(https(c.linkedin))}" target="_blank" rel="noopener">LinkedIn ↗</a>` : ''} ${c.email ? `<span class="chip">${esc(c.email)}</span>` : ''}</div></div>
   <div class="acts"><button class="btn" data-act="research" data-id="${esc(c.id)}" ${c.briefStatus === 'researching' && Date.now() - (c.briefStarted || 0) < 180000 ? 'disabled' : ''}>${c.brief ? 'Regenerate brief' : 'Build brief'}</button><button class="btn pri" data-act="add" data-id="${esc(c.id)}">Schedule chat</button></div></div>
  ${mates.length ? `<div class="banner">${mates.length === 1 ? esc(mates[0].owner_name || mates[0].owner_email) + ' also knows someone' : mates.length + ' club members know people'} at ${esc(c.company)}. <a href="#club" data-act="firm" data-f="${esc(c.company)}">See who</a></div>` : ''}
  <div class="grid2"><div>
   <section class="sec"><h2>Background</h2>${vBrief(c)}</section>
  </div><div>
   <section class="sec"><h2>Questions to ask</h2>${c.qs && c.qs.length ? `<ul class="qs">${c.qs.map((q, i) => `<li class="${q.done ? 'done' : ''}"><input type="checkbox" data-act="qdone" data-id="${esc(c.id)}" data-i="${i}" ${q.done ? 'checked' : ''} aria-label="Asked"><div><div class="q">${esc(q.q)}</div>${q.why ? `<div class="why">${esc(q.why)}</div>` : ''}</div></li>`).join('')}</ul><div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm" data-act="copyq" data-id="${esc(c.id)}">Copy questions</button><button class="btn sm ghost" data-act="addq" data-id="${esc(c.id)}">+ Add my own</button></div>` : '<div class="empty">Questions appear here with the brief.</div>'}</section>
   <section class="sec"><h2>Chats</h2>${ms.length ? `<ul class="mini">${ms.map(m => `<li><span><strong>${esc(fmtD(m.date))}</strong> ${esc(fmtT(m.time))}<br><span class="meta">${m.status === 'done' ? 'Done' + (m.debrief ? ' · ' + esc(m.debrief.slice(0, 80)) + (m.debrief.length > 80 ? '…' : '') : '') : mDate(m) < new Date() ? 'Needs debrief' : 'Scheduled'}</span></span><span class="inline" style="flex:none">${m.status !== 'done' && mDate(m) >= new Date() ? `<a class="btn sm" href="${esc(gcalLink(meetEvent(c, m)))}" target="_blank" rel="noopener">Add to Google Calendar ↗</a>` : ''}${m.status !== 'done' && mDate(m) < new Date() ? `<button class="btn sm pri" data-act="debrief" data-id="${esc(c.id)}" data-m="${esc(m.id)}">Debrief</button>` : ''}</span></li>`).join('')}</ul>` : '<div class="empty">No chats yet.</div>'}
    ${c.pendingReminder ? `<div class="banner" style="margin-top:10px">Check-in reminder for ${esc(fmtD(c.pendingReminder))}: <a class="btn sm" href="${esc(gcalLink({summary:'Check in with ' + c.name, date:c.pendingReminder, allDay:true, description:'Reach out to ' + c.name + (c.company ? ' (' + c.company + ')' : '') + '.\n\n' + SITE}))}" target="_blank" rel="noopener">Add to Google Calendar ↗</a> <button class="btn sm ghost" data-act="remdone" data-id="${esc(c.id)}">Done</button></div>` : ''}
    <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm" data-act="thanks" data-id="${esc(c.id)}">Draft thank-you</button><button class="btn sm" data-act="checkin" data-id="${esc(c.id)}">Draft check-in</button><button class="btn sm ghost" data-act="logtouch" data-id="${esc(c.id)}">Log a quick touchpoint</button></div></section>
   <section class="sec"><h2>Asks and referrals</h2>${(c.asks || []).map((a, i) => `<div class="ask ${a.done ? 'done' : ''}"><input type="checkbox" style="width:20px;height:20px;min-height:0" data-act="askdone" data-id="${esc(c.id)}" data-i="${i}" ${a.done ? 'checked' : ''} aria-label="Done"><span class="tx"><span class="chip">${esc(a.type)}</span> ${esc(a.text)}</span><button class="btn sm ghost" data-act="askdel" data-id="${esc(c.id)}" data-i="${i}" aria-label="Remove">✕</button></div>`).join('')}
    <form data-form="ask" data-id="${esc(c.id)}" class="inline" style="margin-top:10px"><select name="type" aria-label="Kind"><option>Referral</option><option>Intro</option><option>Advice</option><option>Favor I owe</option></select><input name="text" placeholder="e.g. Offered intro to their PM" aria-label="Details" required><button class="btn sm">Add</button></form></section>
   <section class="sec"><h2>Details</h2>
    <label class="check card" style="margin-bottom:14px"><input type="checkbox" data-act="share" data-id="${esc(c.id)}" ${c.shared ? 'checked' : ''}> <span>Share with the club<br><span class="hint">Other members see only that you know ${esc(c.name)}, plus their firm and role, so they can ask you for an intro. Notes and briefs stay private.</span></span></label>
    <div class="field"><label for="notes">My notes</label><textarea id="notes" data-blur="notes" data-id="${esc(c.id)}" placeholder="How you met, what they care about, personal details to remember">${esc(c.notes)}</textarea></div>
    <div class="row"><div class="field"><label for="pco">Company</label><input id="pco" data-blur="company" data-id="${esc(c.id)}" value="${esc(c.company)}"></div><div class="field"><label for="prole">Role</label><input id="prole" data-blur="role" data-id="${esc(c.id)}" value="${esc(c.role)}"></div></div>
    <div class="field"><label>Goals</label><div class="tags">${settings.goals.length ? settings.goals.map(g => `<button class="tag ${(c.goals || []).includes(g.id) ? 'on' : ''}" data-act="tg" data-id="${esc(c.id)}" data-g="${esc(g.id)}">${esc(g.name)}</button>`).join('') : '<span class="hint">Create goals on the Goals page to tag people.</span>'}</div></div>
    <div class="row"><div class="field"><label for="intro">Introduced by</label><select id="intro" data-chg="introducedBy" data-id="${esc(c.id)}"><option value="">No one / met directly</option>${others.map(o => `<option value="${esc(o.id)}" ${c.introducedBy === o.id ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select></div>
    <div class="field"><label for="cad">Check in every</label><select id="cad" data-chg="cadence" data-id="${esc(c.id)}">${[[14, '2 weeks'], [28, '4 weeks'], [42, '6 weeks'], [56, '8 weeks'], [84, '12 weeks'], [180, '6 months']].map(([d, l]) => `<option value="${d}" ${(c.cadence || 42) == d ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
    <div class="row"><div class="field"><label for="ptype">Type</label><select id="ptype" data-chg="type" data-id="${esc(c.id)}">${Object.entries(TYPES).map(([k, v]) => `<option value="${k}" ${c.type === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></div><div class="field"><label for="pemail">Email</label><input id="pemail" type="email" data-blur="email" data-id="${esc(c.id)}" value="${esc(c.email)}"></div></div>
    ${intro ? `<p class="meta">Introduced by <button class="who" style="font-size:15px" data-act="open" data-id="${esc(intro.id)}">${esc(intro.name)}</button></p>` : ''}
    <button class="btn sm ghost" style="color:var(--cold)" data-act="del" data-id="${esc(c.id)}">Delete contact</button>
   </section>
  </div></div>`;
}
function vGoals() {
  const gs = settings.goals;
  return `<h1>Goals</h1><p class="sub">Tie people to what you're working toward, and track the asks and referrals that move each goal.</p>
  <form data-form="goal" class="inline" style="max-width:720px;margin-bottom:26px"><input name="name" placeholder="e.g. Summer 2027 consulting internship" required aria-label="Goal"><input name="deadline" type="date" aria-label="Target date" style="flex:0 1 180px"><button class="btn pri" style="flex:0 0 auto">Add goal</button></form>
  ${gs.length ? gs.map(g => { const ppl = list().filter(c => (c.goals || []).includes(g.id)); const open = []; ppl.forEach(c => (c.asks || []).forEach(a => { if (!a.done) open.push({c, a}); })); return `<article class="goal"><header><h2>${esc(g.name)}</h2><span class="meta">${g.deadline ? 'Target ' + esc(fmtD(g.deadline)) + ' · ' : ''}${ppl.length} people · ${open.length} open asks <button class="btn sm ghost" data-act="gdel" data-g="${esc(g.id)}">Remove</button></span></header>
   ${ppl.length ? `<div class="tags">${ppl.map(c => `<button class="tag" data-act="open" data-id="${esc(c.id)}"><span class="dot h-${health(c).k}"></span> ${esc(c.name)}${c.company ? ' · ' + esc(c.company) : ''}</button>`).join('')}</div>` : '<p class="hint">No one tagged yet. Open a contact and tap this goal under Details.</p>'}
   ${open.length ? `<h3>Open asks</h3><ul class="mini">${open.map(x => `<li><span><span class="chip">${esc(x.a.type)}</span> ${esc(x.a.text)} <span class="meta">· ${esc(x.c.name)}</span></span></li>`).join('')}</ul>` : ''}</article>`; }).join('') : '<div class="empty">No goals yet. Add one, like an internship target or a client to land.</div>'}`;
}
function vNetwork() {
  return `<h1>Network map</h1><p class="sub">You in the middle. Lines show who introduced you to whom; bigger dots mean more chats.</p>
  <div class="tools"><select id="gfilter" aria-label="Highlight goal" style="max-width:280px"><option value="">Highlight a goal…</option>${settings.goals.map(g => `<option value="${esc(g.id)}" ${S.goalFilter === g.id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></div>
  <div class="fig" id="fig"><svg id="graph" role="img" aria-label="Network map of your contacts"></svg></div>
  <div class="legend">${Object.entries(TYPES).map(([k, v]) => `<span><span class="dot t-${k}" style="width:11px;height:11px"></span>${esc(v)}</span>`).join('')}<span>Ring colour: <span class="dot h-warm"></span>warm <span class="dot h-cooling"></span>cooling <span class="dot h-cold"></span>cold</span></div>`;
}
function vClub() {
  const q = S.cq.toLowerCase(), fq = firmKey(S.fq);
  const al = alumni.filter(a => !q || [a.name, a.company, a.role, a.grad_year].join(' ').toLowerCase().includes(q));
  const groups = {}; links.forEach(l => { const k = firmKey(l.company) || '_'; (groups[k] = groups[k] || {name:l.company || 'No firm listed', items:[]}).items.push(l); });
  const firms = Object.entries(groups).filter(([k]) => !fq || k.includes(fq)).sort((a, b) => b[1].items.length - a[1].items.length);
  return `<h1>Club network</h1><p class="sub">The UConsulting alumni directory, and which members know someone at each firm.</p>
  <section class="sec"><h2>Who knows whom</h2><p class="hint" style="margin-top:-6px">Built from contacts members chose to share. Ask the member for a warm intro instead of cold emailing.</p>
   <div class="tools"><input id="fsearch" placeholder="Search a firm, e.g. Deloitte" value="${esc(S.fq)}" aria-label="Search firms"></div>
   ${firms.length ? firms.slice(0, 30).map(([k, g]) => `<div class="card"><strong>${esc(g.name)}</strong> <span class="meta">· ${g.items.length} ${g.items.length === 1 ? 'connection' : 'connections'}</span><ul class="mini">${g.items.map(l => { const mine = l.owner === me.user.id; const first = String(l.owner_name || l.owner_email).split(' ')[0]; return `<li><span>${mine ? 'You' : esc(l.owner_name || l.owner_email)} know${mine ? '' : 's'} <strong>${esc(l.name)}</strong>${l.role ? ', ' + esc(l.role) : ''}</span>${mine ? '' : `<a class="btn sm" target="_blank" rel="noopener" href="${esc(gmailLink(l.owner_email, 'Intro to ' + l.name + (l.company ? ' at ' + l.company : '') + '?', 'Hey ' + first + ',\n\nI saw on the UConsulting Network that you know ' + l.name + (l.company ? ' at ' + l.company : '') + '. I\'m interested in ' + (l.company || 'their work') + ' and would love a quick intro if you\'re comfortable with it.\n\nThanks!\n' + me.first))}">Ask ${esc(first)} for an intro ↗</a>`}</li>`; }).join('')}</ul></div>`).join('') : `<div class="empty">${links.length ? 'No members know someone at that firm yet.' : 'No shared connections yet. Open a contact and turn on "Share with the club" to add yours.'}</div>`}
  </section>
  <section class="sec"><h2>Alumni directory</h2>
   <div class="tools"><input id="csearch" placeholder="Search alumni, firm, class year" value="${esc(S.cq)}" aria-label="Search alumni"><button class="btn pri" data-act="alumadd">Add an alum</button></div>
   ${al.length ? `<table class="stack"><thead><tr><th>Name</th><th>Firm</th><th>Role</th><th>Class</th><th>Members who know someone there</th><th></th></tr></thead><tbody>${al.map(a => { const n = knowsAt(a.company).length; const canEdit = a.added_by === me.user.id || me.role === 'officer'; return `<tr><td><strong>${esc(a.name)}</strong>${https(a.linkedin) ? ` <a href="${esc(https(a.linkedin))}" target="_blank" rel="noopener" class="meta">LinkedIn ↗</a>` : ''}</td><td>${esc(a.company)}</td><td>${esc(a.role)}</td><td>${esc(a.grad_year)}</td><td>${n ? `<a href="#club" data-act="firm" data-f="${esc(a.company)}">${n}</a>` : '—'}</td><td class="nowrap"><button class="btn sm" data-act="alumnet" data-a="${esc(a.id)}">Add to my network</button>${canEdit ? ` <button class="btn sm ghost" data-act="alumedit" data-a="${esc(a.id)}">Edit</button>` : ''}</td></tr>`; }).join('')}</tbody></table>` : `<div class="empty">${alumni.length ? 'No alumni match that search.' : 'No alumni yet. Add the alums you know about so every member can find them.'}</div>`}
  </section>`;
}
function vOfficers() {
  const st = stats || [];
  const tot = st.reduce((t, r) => ({contacts:t.contacts + r.contacts, chats:t.chats + r.chats_done, briefs:t.briefs + r.briefs_this_month, active:t.active + (r.last_active && (Date.now() - new Date(r.last_active)) < 30 * 864e5 ? 1 : 0)}), {contacts:0, chats:0, briefs:0, active:0});
  return `<h1>Officer dashboard</h1><p class="sub">Club-wide activity. Counts only: members' notes, briefs and contact names stay private.</p>
  ${stats ? `<div class="stats" style="margin-top:0"><span><b>${members.length}</b> members</span><span><b>${tot.active}</b> active in the last 30 days</span><span><b>${tot.chats}</b> chats logged</span><span><b>${tot.contacts}</b> contacts</span><span><b>${tot.briefs}</b> briefs this month</span><span><b>${alumni.length}</b> alumni in directory</span></div>
  <table class="stack"><thead><tr><th>Member</th><th>Signed in</th><th>Contacts</th><th>Shared</th><th>Firms</th><th>Chats done</th><th>Upcoming</th><th>Briefs (month)</th><th>Last active</th></tr></thead><tbody>${st.map(r => `<tr><td><strong>${esc(r.name || r.email)}</strong><div class="meta">${esc(r.email)}${r.role === 'officer' ? ' · officer' : ''}</div></td><td>${r.signed_in ? 'Yes' : 'Not yet'}</td><td>${r.contacts}</td><td>${r.shared}</td><td>${r.firms}</td><td>${r.chats_done}</td><td>${r.chats_upcoming}</td><td>${r.briefs_this_month} / ${usage.cap}</td><td class="nowrap">${r.last_active ? esc(new Date(r.last_active).toLocaleDateString()) : '—'}</td></tr>`).join('')}</tbody></table>` : '<p><span class="spin"></span> Loading club stats…</p>'}
  <section class="sec" style="margin-top:34px"><h2>Member list</h2><p class="hint" style="margin-top:-6px">Only these emails can sign in. Use the email each member signs in to Google with.</p>
   <form data-form="members" class="card"><label for="memails">Add members (one email per line, or separated by commas)</label><textarea id="memails" name="emails" placeholder="bruin1@g.ucla.edu&#10;bruin2@g.ucla.edu"></textarea><div class="inline" style="margin-top:10px"><select name="role" aria-label="Role" style="flex:0 1 200px"><option value="member">As members</option><option value="officer">As officers</option></select><button class="btn pri" style="flex:0 0 auto">Add to list</button></div></form>
   <table class="stack"><thead><tr><th>Email</th><th>Role</th><th></th></tr></thead><tbody>${members.map(m => `<tr><td>${esc(m.email)}</td><td><select data-chg="mrole" data-e="${esc(m.email)}" aria-label="Role" ${m.email === me.email ? 'disabled' : ''}><option value="member" ${m.role === 'member' ? 'selected' : ''}>Member</option><option value="officer" ${m.role === 'officer' ? 'selected' : ''}>Officer</option></select></td><td>${m.email === me.email ? '<span class="meta">You</span>' : `<button class="btn sm ghost" data-act="mdel" data-e="${esc(m.email)}">Remove</button>`}</td></tr>`).join('')}</tbody></table>
  </section>`;
}
async function loadStats() {
  const { data, error } = await sb.rpc('club_stats');
  if (error) { toast("Couldn't load stats: " + error.message); stats = []; } else stats = data || [];
  if (S.view === 'officers') render();
}
let graphRO = null;
function mountGraph() {
  const s = $('#graph'); if (!s) return; if (graphRO) graphRO.disconnect();
  const draw = () => {
    const W = s.clientWidth, H = s.clientHeight; if (!W || !H) return;
    const cs = list();
    if (!cs.length) { s.innerHTML = `<text x="${W / 2}" y="${H / 2}" text-anchor="middle">Add contacts to see your network</text>`; return; }
    const nodes = [{id:'me', x:W / 2, y:H / 2, fixed:true}]; const idx = {me:0}; const types = Object.keys(TYPES);
    cs.forEach((c, i) => { const ti = Math.max(0, types.indexOf(c.type)); const ang = (ti / types.length) * Math.PI * 2 + (i * 0.7); idx[c.id] = nodes.length; nodes.push({id:c.id, c, x:W / 2 + Math.cos(ang) * Math.min(W, H) * .32, y:H / 2 + Math.sin(ang) * Math.min(W, H) * .32, r:7 + Math.min(10, (c.meetings || []).filter(m => m.status === 'done').length * 2.5)}); });
    const edges = cs.map(c => [c.introducedBy && idx[c.introducedBy] != null ? idx[c.introducedBy] : 0, idx[c.id]]);
    const L = Math.max(70, Math.min(W, H) / (cs.length > 12 ? 5 : 3.6));
    for (let it = 0; it < 320; it++) {
      const a = .9 * (1 - it / 320) + .05;
      for (let i = 1; i < nodes.length; i++) for (let j = 0; j < nodes.length; j++) { if (i === j) continue; const p = nodes[i], q = nodes[j]; const dx = p.x - q.x, dy = p.y - q.y, d2 = dx * dx + dy * dy || 1; const f = 2600 / d2; const d = Math.sqrt(d2); p.x += dx / d * f * a; p.y += dy / d * f * a; }
      edges.forEach(([u, v]) => { const p = nodes[u], q = nodes[v]; const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 1; const f = (d - L) * .05 * a; if (!p.fixed) { p.x += dx / d * f; p.y += dy / d * f; } q.x -= dx / d * f; q.y -= dy / d * f; });
      for (let i = 1; i < nodes.length; i++) { const p = nodes[i]; p.x += (W / 2 - p.x) * .004; p.y += (H / 2 - p.y) * .004; p.x = Math.max(30, Math.min(W - 30, p.x)); p.y = Math.max(24, Math.min(H - 30, p.y)); }
    }
    const small = W < 520, gf = S.goalFilter;
    const col = t => `var(--${{alum:'alum', client:'client', biz:'biz'}[t] || 'oth'})`;
    const hc = k => `var(--${{warm:'warm', steady:'steady', cooling:'cool', cold:'cold'}[k] || 'mut'})`;
    let out = edges.map(([u, v]) => `<line x1="${nodes[u].x}" y1="${nodes[u].y}" x2="${nodes[v].x}" y2="${nodes[v].y}" stroke="var(--plane2)" stroke-width="${u === 0 ? 1.2 : 2}"/>`).join('');
    out += `<circle cx="${W / 2}" cy="${H / 2}" r="16" fill="var(--hi)" stroke="var(--ink)" stroke-width="2"/><text x="${W / 2}" y="${H / 2 + 34}" text-anchor="middle" style="font-weight:700">You</text>`;
    nodes.slice(1).forEach(n => { const c = n.c, h = health(c); const dim = gf && !(c.goals || []).includes(gf); const nm = small ? String(c.name).split(' ')[0] : c.name;
      out += `<g class="node" data-act="open" data-id="${esc(c.id)}" opacity="${dim ? .25 : 1}"><circle cx="${n.x}" cy="${n.y}" r="${n.r + 4}" fill="none" stroke="${hc(h.k)}" stroke-width="2.5"/><circle cx="${n.x}" cy="${n.y}" r="${n.r}" fill="${col(c.type)}"/><title>${esc(c.name)}${c.company ? ' · ' + esc(c.company) : ''} · ${esc(h.l)}</title></g><text x="${n.x}" y="${n.y + n.r + 18}" text-anchor="middle" opacity="${dim ? .3 : 1}">${esc(nm)}</text>`; });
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
  dialog(`<h2>About me</h2><p class="hint" style="margin-top:-6px">Used to find common ground and to write questions and emails that sound like you. Only you and the AI see this.</p><form data-form="settings"><div class="field"><textarea name="about" style="min-height:160px" aria-label="About me" placeholder="e.g. Second-year Econ major from San Diego. UConsulting member since fall 2026, worked on a healthcare client project. Interested in strategy consulting and private equity.">${esc(settings.about)}</textarea></div><p class="hint">Signed in as ${esc(me.email)}.</p><div class="foot"><button type="button" class="btn ghost" data-act="signout">Sign out</button><button type="button" class="btn" data-act="close">Cancel</button><button class="btn pri">Save</button></div></form>`);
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
  else if (a === 'alumadd') alumDialog();
  else if (a === 'alumedit') alumDialog(alumni.find(x => x.id === t.dataset.a));
  else if (a === 'alumnet') { const al = alumni.find(x => x.id === t.dataset.a); addDialog({name:al.name, company:al.company, role:al.role, email:al.email, linkedin:al.linkedin, notes:'UConsulting alum' + (al.grad_year ? ', class of ' + al.grad_year : '') + (al.notes ? '. ' + al.notes : '')}); }
  else if (a === 'alumdel') { const { error } = await sb.from('alumni').delete().eq('id', t.dataset.a); closeDlg(); if (error) toast("Couldn't delete: " + error.message); reloadClub(); }
  else if (a === 'mdel') { const em = t.dataset.e; const { error } = await sb.from('members').delete().eq('email', em); if (error) toast("Couldn't remove: " + error.message); else { members = members.filter(m => m.email !== em); stats = null; render(); toast(em + ' removed'); } }
});
document.addEventListener('submit', async e => {
  const f = e.target; e.preventDefault(); const k = f.dataset.form;
  if (k === 'quick') { const v = $('#qname').value.trim(); const [n, ...co] = v.split(','); addDialog({name:n.trim(), company:co.join(',').trim()}); }
  else if (k === 'add') submitAdd(f);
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
});
document.addEventListener('change', async e => {
  const t = e.target;
  if (t.id === 'gfilter') { S.goalFilter = t.value; render(); return; }
  if (t.dataset.chg === 'mrole') { const { error } = await sb.from('members').update({role:t.value}).eq('email', t.dataset.e); if (error) toast("Couldn't change role: " + error.message); else { const m = members.find(x => x.email === t.dataset.e); if (m) m.role = t.value; stats = null; toast('Role updated'); } return; }
  if (t.dataset.chg) { const k = t.dataset.chg; const v = k === 'cadence' ? +t.value : t.value; mutate(t.dataset.id, c => { c[k] = v; }); }
});
document.addEventListener('focusout', e => { const t = e.target; if (t.dataset && t.dataset.blur) { const k = t.dataset.blur, id = t.dataset.id; if (contacts[id] && (contacts[id][k] || '') !== t.value.trim()) mutate(id, c => { c[k] = t.value.trim(); }); } });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#layer').innerHTML) closeDlg(); });
window.addEventListener('hashchange', () => { const v = location.hash.slice(1); if (VIEWS.includes(v)) { S.view = v; S.sel = null; if (v === 'officers') stats = null; render(); } });
boot();
}
