// Larkspur Mutual workbench UI: renders every tab from the field definitions in logic.mjs.
import * as L from "/logic.mjs";
import { openNotes } from "/notes.js";

const root = document.getElementById("app");
let me = null;
let sub = null; // the submission as the server last returned it
const drafts = {}; // section key -> unsaved values, kept while moving between tabs
let showErrors = {}; // section key -> true once a save was attempted
let flash = { text: "", kind: "status" };

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const clone = (x) => JSON.parse(JSON.stringify(x));

async function api(method, path, body) {
  const res = await fetch(path, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== "/api/login") { me = null; renderLogin(); throw new Error("signed out"); }
  if (!res.ok) throw Object.assign(new Error(data.error ?? `HTTP ${res.status}`), { status: res.status, errors: data.errors });
  return data;
}
const go = (path) => { history.pushState(null, "", path); route(); };
window.addEventListener("popstate", () => route());
document.addEventListener("click", (e) => {
  const a = e.target.closest("a[data-link]");
  if (a && !e.metaKey && !e.ctrlKey) { e.preventDefault(); go(a.getAttribute("href")); }
});

async function start() {
  try { me = await api("GET", "/api/me"); } catch { return; }
  route();
}

function renderLogin(error = "") {
  sub = null;
  document.title = "Sign in – Larkspur Mutual";
  root.innerHTML = `<main class="login"><h1>Larkspur Mutual</h1><h2>Sign in to the commercial package workbench</h2>
  <form id="login"><label for="username">Username</label><input id="username" autocomplete="username">
  <label for="password">Password</label><input id="password" type="password" autocomplete="current-password">
  <button>Sign in</button><p role="alert" class="error">${esc(error)}</p></form></main>`;
  document.getElementById("login").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      me = await api("POST", "/api/login", { username: e.target.username.value, password: e.target.password.value });
      route();
    } catch (err) { renderLogin(err.message); }
  });
}

const header = () => `<header class="top"><a href="/" data-link class="brand">Larkspur Mutual</a><span class="product">Commercial package workbench</span>
  <span class="who">${esc(me.name)} (${esc(me.role)})</span><button type="button" id="logout" class="link">Sign out</button></header>`;
function wireHeader() {
  document.getElementById("logout").addEventListener("click", async () => { await api("POST", "/api/logout"); me = null; history.pushState(null, "", "/"); renderLogin(); });
}

async function route() {
  if (!me) return renderLogin();
  const parts = location.pathname.split("/").filter(Boolean);
  if (parts[0] !== "submissions" || !parts[1]) return renderList();
  if (!sub || sub.id !== parts[1]) {
    try { sub = await api("GET", `/api/submissions/${parts[1]}`); } catch (e) { if (e.status === 404) return renderList("That submission does not exist."); throw e; }
    for (const k of Object.keys(drafts)) delete drafts[k];
    showErrors = {};
  }
  const screen = L.SCREENS.find((x) => x.key === parts[2]);
  const section = screen?.sections.find((x) => x.key === parts[3]);
  if (!screen || !section) {
    const target = firstOpen();
    return go(`/submissions/${sub.id}/${target.screen}/${target.section}`);
  }
  renderSubmission(screen, section);
}

/** The first incomplete section of the last open screen, or the very first section. */
function firstOpen() {
  for (const sc of L.SCREENS) {
    const st = sub.screens.find((x) => x.key === sc.key);
    if (!st.accessible) continue;
    const next = sc.sections.find((x) => !sub.sections[x.key].complete);
    if (next) return { screen: sc.key, section: next.key };
  }
  return { screen: "bind", section: "issue" };
}

async function renderList(notice = "") {
  const list = await api("GET", "/api/submissions");
  document.title = "Submissions – Larkspur Mutual";
  root.innerHTML = `${header()}<main><h1>Submissions</h1>${notice ? `<p role="alert">${esc(notice)}</p>` : ""}
  <p><button type="button" id="new">New submission</button></p>
  ${list.length ? `<table class="grid"><caption class="sr-only">Submissions</caption><thead><tr><th scope="col">Submission</th><th scope="col">Named insured</th><th scope="col">Status</th><th scope="col">Premium</th><th scope="col">Policy</th><th scope="col">Notes</th><th scope="col">Updated</th></tr></thead><tbody>
  ${list.map((s) => `<tr><td><a href="/submissions/${s.id}" data-link>${s.number}</a></td><td>${esc(s.namedInsured)}</td><td>${s.status}</td><td>${s.premium == null ? "—" : L.fmtMoney(s.premium, true)}</td><td>${s.policyNumber ?? "—"}</td><td>${s.noteCount}</td><td>${new Date(s.updatedAt).toLocaleString("en-US")}</td></tr>`).join("")}
  </tbody></table>` : `<p>No submissions yet.</p>`}</main>`;
  wireHeader();
  document.getElementById("new").addEventListener("click", async () => {
    sub = await api("POST", "/api/submissions");
    go(`/submissions/${sub.id}`);
  });
}

// ---------- submission ----------
function defaults(section) {
  const v = {};
  for (const fd of section.fields ?? []) {
    if (fd.type === "table") v[fd.key] = [];
    else if (fd.default !== undefined) v[fd.key] = fd.default;
    else v[fd.key] = fd.type === "checkbox" ? false : fd.type === "checkboxes" ? [] : "";
  }
  return v;
}
const draftOf = (section) => sub.policy ? sub.data[section.key] ?? defaults(section) : (drafts[section.key] ??= clone(sub.data[section.key] ?? defaults(section)));
const withDraft = (section) => (section.auto ? sub : { ...sub, data: { ...sub.data, [section.key]: draftOf(section) } });

function renderSubmission(screen, section) {
  const stScreen = sub.screens.find((x) => x.key === screen.key);
  const name = sub.data.applicant?.namedInsured;
  document.title = `${section.title} – ${sub.number} – Larkspur Mutual`;
  const steps = sub.screens.map((st, i) => {
    const state = !st.applies ? "Not included" : st.complete ? "Complete" : st.accessible ? "In progress" : "Locked";
    const label = `${i + 1}. ${esc(st.title)}`;
    const inner = st.accessible
      ? `<a href="/submissions/${sub.id}/${st.key}/${L.SCREENS[i].sections[0].key}" data-link${st.key === screen.key ? ' aria-current="step"' : ""}>${label}</a>`
      : `<span aria-disabled="true">${label}</span>`;
    return `<li class="step ${state.toLowerCase().replace(" ", "-")}">${inner}<span class="state">${state}</span></li>`;
  }).join("");
  const locked = !stScreen.accessible;
  root.innerHTML = `${header()}<main class="workbench">
  <p class="crumbs"><a href="/" data-link>All submissions</a></p>
  <div class="submission-heading"><h1>${sub.number}${name ? `: ${esc(name)}` : ""}</h1>
  <button type="button" id="open-notes" class="secondary" aria-haspopup="dialog">Notes (${sub.noteCount})</button></div>
  <p class="status">Status: <strong>${sub.status}</strong>${sub.quote ? ` · Quote ${sub.quote.number}` : ""}${sub.policy ? ` · Policy ${sub.policy.number}` : ""}</p>
  <nav aria-label="Quote steps"><ol class="steps">${steps}</ol></nav>
  ${locked ? `<section class="panel"><h2>${esc(screen.title)}</h2><p role="alert">${stScreen.applies ? `${esc(screen.title)} is locked until the earlier steps are complete.` : `${esc(screen.title)} is not included in this submission.`}</p></section>` : `
  <div role="tablist" aria-label="${esc(screen.title)} sections" class="tabs">${screen.sections.map((x) => {
    const st = sub.sections[x.key];
    const mark = st.complete ? "complete" : drafts[x.key] && !x.auto && JSON.stringify(drafts[x.key]) !== JSON.stringify(sub.data[x.key] ?? null) ? "unsaved" : st.saved && !x.auto ? "has problems" : "";
    return `<a role="tab" id="tab-${x.key}" href="/submissions/${sub.id}/${screen.key}/${x.key}" data-link aria-selected="${x.key === section.key}" aria-controls="panel"${mark ? ` title="${mark}"` : ""}>${esc(x.title)}<span class="mark mark-${mark.replace(" ", "-")}" aria-hidden="true"></span></a>`;
  }).join("")}</div>
  <section role="tabpanel" id="panel" aria-labelledby="tab-${section.key}" class="panel"></section>`}
  </main>`;
  wireHeader();
  const notesButton = document.getElementById("open-notes");
  const submission = sub;
  notesButton.addEventListener("click", () => openNotes(notesButton, submission, me, api, esc));
  if (!locked) renderPanel(screen, section);
}

function renderPanel(screen, section, focusId) {
  const panel = document.getElementById("panel");
  const s = withDraft(section);
  const ev = L.evaluate(s);
  const v = section.auto ? {} : draftOf(section);
  const errors = showErrors[section.key] || section.auto ? ev.sections[section.key].errors : [];
  const byPath = Object.fromEntries(errors.map(([p, m]) => [p, m]));
  const bound = !!sub.policy;
  panel.classList.toggle("policy-issue", bound && section.key === "issue");
  panel.innerHTML = `<h2>${esc(section.title)}</h2>
  ${section.help ? `<p class="help">${esc(section.help)}</p>` : ""}
  ${errors.length && !section.auto ? `<div role="alert" class="summary"><p>Fix ${errors.length} problem${errors.length > 1 ? "s" : ""} on this tab:</p><ul>${errors.map(([, m]) => `<li>${esc(m)}</li>`).join("")}</ul></div>` : ""}
  <div class="cols"><div class="main">
  ${section.auto ? autoBody(section, s, ev, errors) : `<form id="form" novalidate>${(section.fields ?? []).map((fd) => field(fd, v, s, byPath, bound)).join("")}</form>`}
  </div><aside aria-label="Figures" class="figures" id="figures">${figures(section, s, ev)}</aside></div>
  <div class="actions">${section.auto || bound ? "" : `<button type="button" id="save" class="secondary">Save</button>`}${nextButton(screen, section)}</div>
  <p role="status" class="flash ${flash.kind}" id="flash">${esc(flash.text)}</p>`;
  flash = { text: "", kind: "status" };
  wirePanel(screen, section);
  if (focusId) document.getElementById(focusId)?.focus();
}

function nextButton(screen, section) {
  const i = screen.sections.indexOf(section);
  if (section.key === "issue") return "";
  const last = i === screen.sections.length - 1;
  const label = sub.policy || section.auto ? (last ? "Continue to next step" : "Next tab") : last ? "Save and continue to next step" : "Save and next tab";
  return `<button type="button" id="next">${label}</button>`;
}

function figures(section, s, ev) {
  const items = section.calc ? section.calc(s.data[section.key] ?? {}, s, ev.rating) : [];
  if (!items.length) return "";
  const pairs = items.filter((x) => !x.table);
  return `<h3>Figures</h3>${pairs.length ? `<dl>${pairs.map((x) => `<div><dt>${esc(x.label)}</dt><dd data-figure="${esc(x.label)}">${esc(x.value)}</dd></div>`).join("")}</dl>` : ""}
  ${items.filter((x) => x.table).map(({ table: t }) => `<table class="grid"><caption>${esc(t.caption)}</caption><thead><tr>${t.columns.map((c) => `<th scope="col">${esc(c)}</th>`).join("")}</tr></thead><tbody>${t.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`).join("")}`;
}

const describedBy = (id, help, err) => [help && `h-${id}`, err && `e-${id}`].filter(Boolean).join(" ");
const req = (fd) => (fd.required ? `<span class="req" aria-hidden="true"> *</span>` : "");
const helpP = (id, fd) => (fd.help ? `<p class="help" id="h-${id}">${esc(fd.help)}</p>` : "");
const errP = (id, err) => (err ? `<p class="error" id="e-${id}">${esc(err)}</p>` : "");

function control(fd, id, path, value, s, aria, disabled) {
  const common = `id="${id}" data-path="${path}"${aria}${disabled ? " disabled" : ""}`;
  switch (fd.type) {
    case "textarea": return `<textarea ${common} rows="3">${esc(value)}</textarea>`;
    case "select": return `<select ${common}><option value="">Select…</option>${L.optionsOf(fd, s).map((x) => `<option value="${esc(x.value)}"${x.value === value ? " selected" : ""}>${esc(x.label)}</option>`).join("")}</select>`;
    case "date": return `<input type="date" ${common} value="${esc(value)}">`;
    case "checkbox": return `<input type="checkbox" ${common}${value ? " checked" : ""}>`;
    default: {
      const kind = ["money", "number", "percent"].includes(fd.type) ? ` inputmode="decimal" data-kind="${fd.type}"` : "";
      const input = `<input type="text" ${common}${kind} value="${esc(value)}"${fd.placeholder ? ` placeholder="${esc(fd.placeholder)}"` : ""} autocomplete="off">`;
      return fd.type === "money" ? `<span class="affix"><span aria-hidden="true">$</span>${input}</span>` : fd.type === "percent" ? `<span class="affix">${input}<span aria-hidden="true">%</span></span>` : input;
    }
  }
}

// Every field is rendered; showIf only toggles `hidden`, so typing never loses its element.
function field(fd, v, s, byPath, bound) {
  const shown = !fd.showIf || fd.showIf(v, s);
  return fieldHtml(fd, v, s, byPath, bound).replace(/^<(\w+)/, `<$1 data-field="${fd.key}"${shown ? "" : " hidden"}`);
}

function fieldHtml(fd, v, s, byPath, bound) {
  const id = `f-${fd.key}`;
  const err = byPath[fd.key];
  const disabled = bound || (fd.underwriterOnly && me.role !== "underwriter");
  const invalid = err ? ` aria-invalid="true"` : "";
  if (fd.type === "radio" || fd.type === "checkboxes") {
    const opts = L.optionsOf(fd, s);
    const inputs = opts.map((x, i) => {
      const checked = fd.type === "radio" ? v[fd.key] === x.value : (v[fd.key] ?? []).includes(x.value);
      return `<label class="choice"><input type="${fd.type === "radio" ? "radio" : "checkbox"}" name="${fd.key}" id="${id}-${i}" data-path="${fd.key}" value="${esc(x.value)}"${checked ? " checked" : ""}${disabled ? " disabled" : ""}> ${esc(x.label)}</label>`;
    }).join("");
    return `<fieldset class="field" id="${id}"${err ? ` aria-describedby="e-${id}"` : ""}${invalid}><legend>${esc(fd.label)}${req(fd)}</legend>${helpP(id, fd)}<div class="choices">${inputs}</div>${errP(id, err)}</fieldset>`;
  }
  if (fd.type === "table") return table(fd, v, s, byPath, bound);
  const aria = `${describedBy(id, fd.help, err) ? ` aria-describedby="${describedBy(id, fd.help, err)}"` : ""}${invalid}`;
  const label = fd.labelFor ? `Explain<span class="sr-only"> (${esc(fd.labelFor)})</span>` : esc(fd.label);
  if (fd.type === "checkbox") return `<div class="field check">${control(fd, id, fd.key, v[fd.key], s, aria, disabled)}<label for="${id}">${label}${req(fd)}</label>${helpP(id, fd)}${errP(id, err)}</div>`;
  return `<div class="field"><label for="${id}">${label}${req(fd)}</label>${helpP(id, fd)}${control(fd, id, fd.key, v[fd.key] ?? "", s, aria, disabled)}${errP(id, err)}</div>`;
}

function table(fd, v, s, byPath, bound) {
  const rows = L.tableRows(fd, v, s);
  const names = fd.rowsFrom?.(s);
  const rowName = (i) => (names ? names[i] : `${fd.rowName[0].toUpperCase()}${fd.rowName.slice(1)} ${i + 1}`);
  const tableErr = byPath[fd.key];
  const body = rows.map((row, i) => `<tr><th scope="row">${esc(rowName(i))}</th>${fd.columns.map((c) => {
    const id = `f-${fd.key}-${i}-${c.key}`, path = `${fd.key}.${i}.${c.key}`, err = byPath[path];
    const shown = !c.showIf || c.showIf(row, s);
    const aria = ` aria-label="${esc(`${c.label}, ${rowName(i)}`)}"${err ? ` aria-invalid="true" aria-describedby="e-${id}"` : ""}`;
    return `<td><div data-cell="${path}"${shown ? "" : " hidden"}>${control(c, id, path, row[c.key] ?? (c.type === "checkbox" ? false : ""), s, aria, bound)}${errP(id, err)}</div><span class="na" data-na="${path}"${shown ? " hidden" : ""}>—</span></td>`;
  }).join("")}${fd.rowsFrom || bound ? "" : `<td><button type="button" class="link" data-remove="${fd.key}" data-index="${i}">Remove ${esc(rowName(i).toLowerCase())}</button></td>`}</tr>`).join("");
  return `<fieldset class="field table-field" id="f-${fd.key}"${tableErr ? ` aria-describedby="e-f-${fd.key}" aria-invalid="true"` : ""}><legend>${esc(fd.label)}</legend>${helpP(`f-${fd.key}`, fd)}
  ${rows.length ? `<div class="scroll"><table class="grid"><thead><tr><th scope="col">${fd.rowsFrom ? "" : "#"}</th>${fd.columns.map((c) => `<th scope="col">${esc(c.label)}${req(c)}</th>`).join("")}${fd.rowsFrom || bound ? "" : "<th></th>"}</tr></thead><tbody>${body}</tbody></table></div>` : `<p class="empty">${fd.rowsFrom ? "Add locations on the Locations tab first." : `No ${fd.rowName}s yet.`}</p>`}
  ${fd.rowsFrom || bound ? "" : `<button type="button" class="secondary" data-add="${fd.key}">Add ${esc(fd.rowName)}</button>`}${errP(`f-${fd.key}`, tableErr)}</fieldset>`;
}

function autoBody(section, s, ev, errors) {
  const problems = errors.length ? `<div role="alert" class="summary"><ul>${errors.map(([, m]) => `<li>${esc(m)}</li>`).join("")}</ul></div>` : "";
  if (section.key === "quote") {
    const q = sub.quote;
    return `${problems}${q ? `<p>${sub.policy?.endorsements.length ? "Original quote" : "Quote"} <strong>${q.number}</strong> generated ${new Date(q.at).toLocaleString("en-US")}: total premium ${L.fmtMoney(q.totalPremium, true)}, total payable ${L.fmtMoney(q.totalPayable)}.</p>` : `<p>No quote yet.</p>`}
    ${sub.policy ? "" : `<button type="button" id="quote">${q ? "Generate quote again" : "Generate quote"}</button>`}`;
  }
  if (section.key === "referrals") {
    if (!sub.referrals.length) return `<p>No referrals: this submission is within producer authority.</p>`;
    return `${problems}<ul class="referrals">${sub.referrals.map((r) => `<li><p><strong>${esc(r.reason)}</strong></p>${r.approval
      ? `<p>Approved by ${esc(r.approval.by)} on ${new Date(r.approval.at).toLocaleDateString("en-US")}${r.approval.note ? `: ${esc(r.approval.note)}` : ""}</p>`
      : me.role === "underwriter" && !sub.policy
        ? `<label for="note-${r.id}">Approval note<span class="sr-only"> for ${esc(r.reason)}</span></label><input id="note-${r.id}"><button type="button" data-approve="${r.id}" aria-label="Approve: ${esc(r.reason)}">Approve</button>`
        : `<p>Awaiting underwriter approval</p>`}</li>`).join("")}</ul>`;
  }
  if (section.key === "issue") {
    if (sub.policy) return `<p>Policy <strong>${sub.policy.number}</strong> was bound by ${esc(sub.policy.by)} on ${new Date(sub.policy.at).toLocaleString("en-US")}.</p>
    <p>Current annual premium: <strong>${L.fmtMoney(ev.rating.totalPremium, true)}</strong></p>
    ${me.role === "underwriter" ? endorsementForm(s) : ""}${endorsementHistory(s.policy.endorsements)}`;
    const blockers = L.bindBlockers(sub);
    return `${blockers.length ? `<p>Before binding:</p><ul>${blockers.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>` : `<p>Everything is ready to bind.</p>`}
    <button type="button" id="bind"${blockers.length ? " disabled" : ""}>Bind policy</button>`;
  }
  return problems;
}

function endorsementForm(s) {
  return `<button type="button" id="endorse-policy" aria-controls="endorsement" aria-expanded="false">Endorse policy</button>
    <form id="endorsement" class="endorsement" aria-labelledby="endorsement-title" hidden novalidate>
      <h3 id="endorsement-title">Endorsement</h3>
      <fieldset class="field table-field" aria-describedby="endorsement-error-limits">
        <legend>Building limits</legend>
        ${s.data.buildings.buildings.map((b, i) => `<div class="field">
          <label for="endorsement-limit-${i}">New building limit — Building ${i + 1}</label>
          <p class="help" id="endorsement-current-${i}">Current limit: ${L.fmtMoney(L.num(b.limit), Number.isInteger(L.num(b.limit)))}</p>
          <span class="affix"><span aria-hidden="true">$</span><input type="text" inputmode="numeric" data-endorsement-limit id="endorsement-limit-${i}" value="${esc(L.num(b.limit))}" aria-describedby="endorsement-current-${i} endorsement-error-limit-${i}"></span>
          <p class="error" id="endorsement-error-limit-${i}"></p>
        </div>`).join("")}
        <p class="error" id="endorsement-error-limits"></p>
      </fieldset>
      <div class="field"><label for="endorsement-date">Endorsement effective date</label>
        <input id="endorsement-date" name="effectiveDate" type="date" required aria-describedby="endorsement-error-effectiveDate">
        <p class="error" id="endorsement-error-effectiveDate"></p></div>
      <div class="field"><label for="endorsement-reason">Reason</label>
        <textarea id="endorsement-reason" name="reason" rows="3" required aria-describedby="endorsement-reason-help endorsement-error-reason"></textarea>
        <p class="help" id="endorsement-reason-help">Enter 5 to 500 characters.</p>
        <p class="error" id="endorsement-error-reason"></p></div>
      <div class="figures" role="status" aria-atomic="true"><dl id="endorsement-preview"></dl></div>
      <p class="error" role="alert" id="endorsement-alert"></p>
      <div class="actions"><button>Issue endorsement</button><button type="button" id="cancel-endorsement" class="secondary">Cancel</button></div>
    </form>`;
}

function endorsementHistory(history) {
  const money = (value) => L.fmtMoney(value, Number.isInteger(value));
  return `<div class="scroll endorsement-history"><table class="grid">
    <caption>Endorsement history</caption><thead><tr>${["Number", "Effective date", "Reason", "Building limit changes", "Pro-rata premium", "Taxes", "Issued by", "Issued at"].map((heading) => `<th scope="col">${heading}</th>`).join("")}</tr></thead>
    <tbody>${history.map((e) => `<tr><th scope="row">${esc(e.number)}</th><td>${L.fmtDate(e.effectiveDate)}</td><td>${esc(e.reason)}</td>
      <td>${e.changes.map((b) => `Building ${b.building}: ${money(b.oldLimit)} to ${money(b.newLimit)}`).join("<br>")}</td>
      <td>${L.fmtMoney(e.proRataPremium)}</td><td>Premium tax: ${L.fmtMoney(e.premiumTax)}<br>Stamping fee: ${L.fmtMoney(e.stampingFee)}</td>
      <td>${esc(e.by)}</td><td><time datetime="${esc(e.at)}">${new Date(e.at).toLocaleString("en-US")}</time></td></tr>`).join("") || `<tr><td colspan="8">No endorsements have been issued.</td></tr>`}</tbody>
  </table></div>`;
}

function wireEndorsement(onIssued) {
  const form = document.getElementById("endorsement");
  if (!form) return;
  const policy = sub;
  const open = document.getElementById("endorse-policy");
  const cancel = document.getElementById("cancel-endorsement");
  const issue = form.querySelector("button:not([type])");
  const date = form.elements.effectiveDate;
  const reason = form.elements.reason;
  const limits = [...form.querySelectorAll("[data-endorsement-limit]")];
  const preview = document.getElementById("endorsement-preview");
  const alert = document.getElementById("endorsement-alert");
  const fields = { effectiveDate: date, reason, limits: form.querySelector("fieldset"), ...Object.fromEntries(limits.map((el, i) => [`limit-${i}`, el])) };
  const input = () => ({ effectiveDate: date.value, reason: reason.value, limits: limits.map((el) => el.value), version: policy.policy.endorsements.length });
  const showErrors = (errors, message = "") => {
    for (const [key, el] of Object.entries(fields)) {
      form.querySelector(`#endorsement-error-${key}`).textContent = errors[key] ?? "";
      if (errors[key]) el.setAttribute("aria-invalid", "true");
      else el.removeAttribute("aria-invalid");
    }
    alert.textContent = message || Object.values(errors).join(". ");
  };
  const update = () => {
    const { annualPremiumChange, endorsement } = L.calculateEndorsement(policy, input());
    const figures = [["Annual premium change", annualPremiumChange], ["Pro-rata premium", endorsement?.proRataPremium],
      ["Premium tax", endorsement?.premiumTax], ["Stamping fee", endorsement?.stampingFee]];
    const html = figures.map(([label, amount]) => `<div><dt>${label}</dt><dd>${amount == null ? "—" : L.fmtMoney(amount)}</dd></div>`).join("");
    if (preview.innerHTML !== html) preview.innerHTML = html;
  };
  open.addEventListener("click", () => {
    if (!form.hidden) return;
    form.hidden = false;
    open.setAttribute("aria-expanded", "true");
    update();
    limits[0]?.focus();
  });
  cancel.addEventListener("click", () => {
    form.reset();
    showErrors({});
    form.hidden = true;
    open.setAttribute("aria-expanded", "false");
    open.focus();
  });
  form.addEventListener("input", update);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (issue.disabled) return;
    const data = input();
    const { errors } = L.calculateEndorsement(policy, data);
    const [first] = Object.keys(errors);
    if (first) {
      showErrors(errors);
      (first === "limits" ? limits[0] : fields[first])?.focus();
      return;
    }
    showErrors({});
    for (const el of [issue, cancel, date, reason, ...limits]) el.disabled = true;
    try {
      const updated = await api("POST", `/api/submissions/${policy.id}/endorsements`, data);
      if (sub?.id === policy.id) {
        sub = updated;
        if (form.isConnected) onIssued(updated.policy.endorsements[0].number);
        else route();
      }
    } catch (error) {
      if (form.isConnected) showErrors(error.errors ?? {}, error.errors ? "" : error.message);
    } finally {
      for (const el of [issue, cancel, date, reason, ...limits]) el.disabled = false;
    }
  });
}

// ---------- events ----------
function readInput(el, v) {
  const path = el.dataset.path.split(".");
  let target = v;
  if (path.length === 3) { target = ((v[path[0]] ??= [])[Number(path[1])] ??= {}); path.splice(0, 2); }
  const key = path[0];
  if (el.type === "checkbox" && el.name) {
    // checkbox group: the value is the list of checked options
    target[key] = [...document.querySelectorAll(`input[type=checkbox][name="${el.name}"]`)].filter((x) => x.checked).map((x) => x.value);
  } else if (el.type === "checkbox") target[key] = el.checked;
  else target[key] = el.value;
}

function formatMoney(el) {
  if (el.dataset.kind !== "money" || !/^\s*\$?[\d,]+(\.\d+)?\s*$/.test(el.value)) return;
  const n = L.num(el.value);
  el.value = n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function wirePanel(screen, section) {
  if (section.key === "issue") wireEndorsement((number) => {
    renderSubmission(screen, section);
    document.getElementById("flash").textContent = `Endorsement ${number} issued`;
    document.getElementById("endorse-policy").focus();
  });
  const form = document.getElementById("form");
  const refreshFigures = () => {
    const s = withDraft(section);
    document.getElementById("figures").innerHTML = figures(section, s, L.evaluate(s));
  };
  if (form) {
    const v = draftOf(section);
    const update = (e, formatted) => {
      if (!e.target.dataset.path) return;
      if (formatted) formatMoney(e.target);
      readInput(e.target, v);
      applyVisibility(section, v, withDraft(section));
      refreshFigures();
    };
    form.addEventListener("input", (e) => update(e, false));
    form.addEventListener("change", (e) => update(e, true));
    form.addEventListener("click", (e) => {
      const add = e.target.closest("[data-add]"), rm = e.target.closest("[data-remove]");
      if (add) {
        const rows = (v[add.dataset.add] ??= []);
        rows.push({});
        const fd = section.fields.find((x) => x.key === add.dataset.add);
        renderPanel(screen, section, `f-${fd.key}-${rows.length - 1}-${fd.columns[0].key}`);
      } else if (rm) {
        v[rm.dataset.remove].splice(Number(rm.dataset.index), 1);
        renderPanel(screen, section);
      }
    });
    form.addEventListener("submit", (e) => e.preventDefault());
  }
  document.getElementById("save")?.addEventListener("click", () => save(screen, section, false));
  document.getElementById("next")?.addEventListener("click", () => (section.auto || sub.policy ? advance(screen, section) : save(screen, section, true)));
  document.getElementById("quote")?.addEventListener("click", async () => {
    try { sub = await api("POST", `/api/submissions/${sub.id}/quote`); flash = { text: `Quote ${sub.quote.number} generated`, kind: "status" }; }
    catch (e) { flash = { text: e.message, kind: "error" }; }
    renderSubmission(screen, section);
  });
  document.querySelectorAll("[data-approve]").forEach((b) => b.addEventListener("click", async () => {
    try {
      sub = await api("POST", `/api/submissions/${sub.id}/referrals/${b.dataset.approve}/approve`, { note: document.getElementById(`note-${b.dataset.approve}`).value });
      flash = { text: "Referral approved", kind: "status" };
    } catch (e) { flash = { text: e.message, kind: "error" }; }
    renderSubmission(screen, section);
  }));
  document.getElementById("bind")?.addEventListener("click", async () => {
    try { sub = await api("POST", `/api/submissions/${sub.id}/bind`); flash = { text: `Policy ${sub.policy.number} bound`, kind: "status" }; }
    catch (e) { flash = { text: e.message, kind: "error" }; }
    renderSubmission(screen, section);
  });
}

function applyVisibility(section, v, s) {
  for (const fd of section.fields ?? []) {
    const el = document.querySelector(`[data-field="${fd.key}"]`);
    if (el && fd.showIf) el.hidden = !fd.showIf(v, s);
    if (fd.type !== "table") continue;
    L.tableRows(fd, v, s).forEach((row, i) => fd.columns.forEach((c) => {
      if (!c.showIf) return;
      const shown = c.showIf(row, s), path = `${fd.key}.${i}.${c.key}`;
      const cell = document.querySelector(`[data-cell="${path}"]`);
      if (cell) { cell.hidden = !shown; document.querySelector(`[data-na="${path}"]`).hidden = shown; }
    }));
  }
}

async function save(screen, section, thenNext) {
  try {
    sub = await api("PUT", `/api/submissions/${sub.id}/sections/${section.key}`, { values: draftOf(section) });
  } catch (e) {
    flash = { text: e.message, kind: "error" };
    return renderSubmission(screen, section);
  }
  drafts[section.key] = clone(sub.data[section.key]);
  const st = sub.sections[section.key];
  showErrors[section.key] = true;
  if (!st.complete) {
    flash = { text: `Saved, with ${st.errors.length} problem${st.errors.length > 1 ? "s" : ""} to fix`, kind: "error" };
    return renderSubmission(screen, section);
  }
  if (thenNext) return advance(screen, section, "Saved");
  flash = { text: "Saved", kind: "status" };
  renderSubmission(screen, section);
}

function advance(screen, section, prefix = "") {
  const i = screen.sections.indexOf(section);
  if (i < screen.sections.length - 1) {
    flash = { text: prefix, kind: "status" };
    return go(`/submissions/${sub.id}/${screen.key}/${screen.sections[i + 1].key}`);
  }
  const stScreen = sub.screens.find((x) => x.key === screen.key);
  if (!stScreen.complete) {
    const open = screen.sections.filter((x) => !sub.sections[x.key].complete).map((x) => x.title);
    flash = { text: `${prefix ? `${prefix}. ` : ""}Finish these tabs to continue: ${open.join(", ")}`, kind: "error" };
    return renderSubmission(screen, section);
  }
  const next = sub.screens.slice(sub.screens.indexOf(stScreen) + 1).find((x) => x.applies);
  flash = { text: prefix, kind: "status" };
  go(`/submissions/${sub.id}/${next.key}/${L.SCREENS.find((x) => x.key === next.key).sections[0].key}`);
}

start();
