// Larkspur Mutual commercial package quoting: third demo target, much deeper than notes or conduit.
// In-memory, so restarting the process is a full reset. Two built-in accounts: a producer and an underwriter.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";

globalThis.BREAK = process.env.BREAK ?? "";
const L = await import("./public/logic.mjs");

const USERS = {
  "qa-producer": { password: process.env.PRODUCER_PASSWORD ?? "qa-producer-pass", role: "producer", name: "Pat Producer" },
  "qa-underwriter": { password: process.env.UNDERWRITER_PASSWORD ?? "qa-underwriter-pass", role: "underwriter", name: "Uma Underwriter" },
};
const sessions = new Map(); // sid -> username
const submissions = new Map(); // id -> submission
let nextNumber = 1001;

const underwriter = (user) => user.role === "underwriter";
const canSeeNote = (note, user) => note.visibility === "shared" || underwriter(user);
const noteCount = (s, user) => s.notes.reduce((count, note) => count + Number(!note.deleted && canSeeNote(note, user)), 0);
function validateNote(input) {
  const text = typeof input?.text === "string" ? input.text.trim() : "";
  return { text, error: !text ? "Enter a note" : text.length > 1000 ? "Notes can be at most 1,000 characters" : null };
}
const noteWindow = 15 * 60 * 1000;
const ownRecentNote = (note, user) => note.username === user.username && Date.now() < Date.parse(note.createdAt) + noteWindow;
function noteView(s, note, user) {
  const { id, author, role, visibility, createdAt, editedAt, text, deleted, history } = note;
  if (deleted) return { id, author, role, visibility, createdAt, deleted };
  const canEdit = !s.policy && ownRecentNote(note, user);
  return { id, author, role, visibility, createdAt, editedAt, text, canEdit,
    canDelete: !s.policy && (underwriter(user) || canEdit),
    ...(canEdit ? { editableUntil: new Date(Date.parse(createdAt) + noteWindow).toISOString() } : {}),
    hasHistory: underwriter(user) && history.length > 0 };
}

const submissionStatus = (s) => s.policy ? "Bound" : L.quoteCurrent(s) ? "Quoted" : "Draft";
const view = (s, user) => {
  const ev = L.evaluate(s);
  const { notes, ...submission } = s;
  return {
    ...submission,
    noteCount: noteCount(s, user),
    status: submissionStatus(s),
    screens: ev.screens,
    sections: Object.fromEntries(Object.entries(ev.sections).map(([k, x]) => [k, { ...x, errors: x.errors.map(([path, message]) => ({ path, message })) }])),
    referrals: ev.rating.referrals.map((r) => ({ ...r, approval: s.approvals[r.id] ?? null })),
  };
};

/** Keeps only the section's own fields, as strings, booleans or arrays; underwriter-only fields stay as they were for producers. */
function clean(section, input, prev, role) {
  const out = {};
  for (const fd of section.fields ?? []) {
    let v = input?.[fd.key];
    if (fd.underwriterOnly && role !== "underwriter") v = prev?.[fd.key] ?? fd.default;
    if (fd.type === "table") {
      out[fd.key] = (Array.isArray(v) ? v : []).slice(0, 50).map((row) => Object.fromEntries(fd.columns.map((c) => [c.key, scalar(c, row?.[c.key])])));
    } else out[fd.key] = scalar(fd, v);
  }
  return out;
}
const scalar = (fd, v) =>
  fd.type === "checkbox" ? v === true : fd.type === "checkboxes" ? (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []) : typeof v === "string" ? v.slice(0, 2000) : v == null ? "" : String(v);

const STATIC = { "/app.js": "text/javascript", "/notes.js": "text/javascript", "/logic.mjs": "text/javascript", "/styles.css": "text/css" };
const body = async (req) => { let s = ""; for await (const c of req) s += c; try { return JSON.parse(s || "{}"); } catch { return {}; } };

export const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  const p = url.pathname;
  const send = (code, data, type = "application/json", headers = {}) => {
    res.writeHead(code, { "content-type": type, "cache-control": "no-store", ...headers });
    res.end(type === "application/json" ? JSON.stringify(data) : data);
  };
  const fail = (code, error) => send(code, { error });
  try {
    if (p === "/health") return send(200, "ok", "text/plain");
    if (STATIC[p]) return send(200, await readFile(new URL(`./public${p}`, import.meta.url)), STATIC[p]);
    if (p === "/config.js") return send(200, `globalThis.BREAK = ${JSON.stringify(globalThis.BREAK)};`, "text/javascript");
    if (!p.startsWith("/api/")) return send(200, await readFile(new URL("./public/index.html", import.meta.url)), "text/html");

    if (req.method === "POST" && p === "/api/login") {
      const { username, password } = await body(req);
      const u = USERS[username];
      if (!u || u.password !== password) return fail(401, "Wrong username or password");
      const sid = randomUUID();
      sessions.set(sid, username);
      return send(200, { username, role: u.role, name: u.name }, "application/json", { "set-cookie": `sid=${sid}; HttpOnly; Path=/; SameSite=Lax` });
    }
    const username = sessions.get(/sid=([\w-]+)/.exec(req.headers.cookie ?? "")?.[1]);
    if (!username) return fail(401, "Sign in first");
    const user = { username, ...USERS[username] };
    if (req.method === "POST" && p === "/api/logout") {
      sessions.delete(/sid=([\w-]+)/.exec(req.headers.cookie ?? "")?.[1]);
      return send(200, {});
    }
    if (req.method === "GET" && p === "/api/me") return send(200, { username, role: user.role, name: user.name });

    if (p === "/api/submissions" && req.method === "GET") {
      return send(200, [...submissions.values()].reverse().map((s) => {
        return { id: s.id, number: s.number, namedInsured: s.data.applicant?.namedInsured || "(untitled)", status: submissionStatus(s), noteCount: noteCount(s, user), premium: s.policy?.endorsements[0]?.annualPremium ?? s.quote?.totalPremium ?? null, updatedAt: s.updatedAt, policyNumber: s.policy?.number ?? null };
      }));
    }
    if (p === "/api/submissions" && req.method === "POST") {
      const s = { id: randomUUID(), number: `SUB-${nextNumber++}`, createdBy: username, data: {}, approvals: {}, notes: [], quote: null, policy: null, updatedAt: new Date().toISOString() };
      submissions.set(s.id, s);
      return send(201, view(s, user));
    }
    const m = /^\/api\/submissions\/([\w-]+)(\/.*)?$/.exec(p);
    const s = m && submissions.get(m[1]);
    if (!s) return fail(404, "No such submission");
    const rest = m[2] ?? "";
    if (req.method === "GET" && rest === "") return send(200, view(s, user));
    if (rest === "/notes" && req.method === "GET") {
      const cursor = url.searchParams.get("before");
      const start = cursor ? s.notes.findIndex((n) => n.id === cursor && canSeeNote(n, user)) : s.notes.length;
      if (start < 0) return fail(404, "No such note");
      const notes = [];
      for (let i = start - 1; i >= 0 && notes.length < 51; i--) {
        if (canSeeNote(s.notes[i], user)) notes.push(s.notes[i]);
      }
      const page = notes.slice(0, 50);
      return send(200, { notes: page.map((n) => noteView(s, n, user)), noteCount: noteCount(s, user), next: notes.length > 50 ? page.at(-1).id : null });
    }
    if (rest === "/notes" && req.method === "POST") {
      const input = await body(req);
      const visibility = input?.visibility ?? "shared";
      if (visibility === "internal" && !underwriter(user)) return fail(403, "Only underwriters can add internal notes");
      if (!["shared", "internal"].includes(visibility)) return fail(400, "Choose a visibility");
      const { text, error } = validateNote(input);
      if (error) return fail(400, error);
      const note = { id: randomUUID(), username, author: user.name, role: user.role, visibility, text,
        createdAt: new Date().toISOString(), editedAt: null, history: [] };
      s.notes.push(note);
      return send(201, { note: noteView(s, note, user), noteCount: noteCount(s, user) });
    }
    const nm = /^\/notes\/([\w-]+)(\/history)?$/.exec(rest);
    if (nm) {
      const input = req.method === "PUT" ? await body(req) : null;
      const note = s.notes.find((n) => n.id === nm[1]);
      if (!note || !canSeeNote(note, user)) return fail(404, "No such note");
      if (nm[2] && req.method === "GET") {
        if (!underwriter(user)) return fail(403, "Only underwriters can see note history");
        if (note.deleted) return fail(404, "No such note");
        return send(200, note.history);
      }
      if (!nm[2] && (req.method === "PUT" || req.method === "DELETE")) {
        const deleting = req.method === "DELETE";
        if (s.policy || note.deleted || !(ownRecentNote(note, user) || (deleting && underwriter(user)))) {
          return fail(403, `You cannot ${deleting ? "delete" : "edit"} this note`);
        }
        if (deleting) note.deleted = { by: user.name, at: new Date().toISOString() };
        else {
          const { text, error } = validateNote(input);
          if (error) return fail(400, error);
          note.history.unshift({ text: note.text, at: note.editedAt ?? note.createdAt });
          note.text = text;
          note.editedAt = new Date().toISOString();
        }
        return send(200, { note: noteView(s, note, user), noteCount: noteCount(s, user) });
      }
      return fail(404, "Not found");
    }
    if (rest === "/endorsements" && req.method === "POST") {
      if (!underwriter(user)) return fail(403, "Only underwriters can issue endorsements");
      if (!s.policy) return fail(409, "Endorsements require a bound policy");
      const input = await body(req);
      const { errors, buildings, endorsement } = L.calculateEndorsement(s, input);
      const [error] = Object.values(errors);
      if (error) return send(400, { error, errors });
      if (input.version !== undefined && input.version !== s.policy.endorsements.length) {
        return fail(409, "The policy changed. Reload it before issuing an endorsement");
      }
      const at = new Date().toISOString();
      const number = `${s.policy.number}-E${s.policy.endorsements.length + 1}`;
      s.policy.endorsements.unshift({ ...endorsement, number, by: user.name, at });
      s.data.buildings = { ...s.data.buildings, buildings };
      s.updatedAt = at;
      return send(201, view(s, user));
    }
    if (s.policy && req.method !== "GET") return fail(409, `Policy ${s.policy.number} is bound; the submission can no longer change`);

    const sm = /^\/sections\/(\w+)$/.exec(rest);
    if (req.method === "PUT" && sm) {
      const section = L.sectionByKey(sm[1]);
      if (!section || section.auto) return fail(404, "No such section");
      const screen = L.evaluate(s).screens.find((x) => x.key === section.screen.key);
      if (!screen.accessible) return fail(409, `${screen.title} is locked until the earlier steps are complete`);
      const input = await body(req);
      if (s.policy) return fail(409, `Policy ${s.policy.number} is bound; the submission can no longer change`);
      s.data[section.key] = clean(section, input?.values, s.data[section.key], user.role);
      s.updatedAt = new Date().toISOString();
      return send(200, view(s, user));
    }
    if (req.method === "POST" && rest === "/quote") {
      const ev = L.evaluate(s);
      const missing = L.SCREENS.filter((x) => x.key !== "bind").flatMap((sc) => sc.sections.filter((x) => x.key !== "quote" && ev.sections[x.key].applies && !ev.sections[x.key].complete).map((x) => `${sc.title} › ${x.title}`));
      if (missing.length) return fail(409, `Complete these first: ${missing.join("; ")}`);
      const r = ev.rating;
      s.quote = { number: `Q-${s.number.slice(4)}-${Date.now().toString().slice(-5)}`, at: new Date().toISOString(), by: username, basis: L.quoteBasis(s), totalPremium: r.totalPremium, totalPayable: r.totalPayable };
      s.updatedAt = s.quote.at;
      return send(200, view(s, user));
    }
    const am = /^\/referrals\/([\w-]+)\/approve$/.exec(rest);
    if (req.method === "POST" && am) {
      if (user.role !== "underwriter") return fail(403, "Only underwriters can approve referrals");
      const ev = L.evaluate(s);
      if (!ev.screens.find((x) => x.key === "bind").accessible) return fail(409, "Review and bind is locked until the earlier steps are complete");
      if (!ev.rating.referrals.some((r) => r.id === am[1])) return fail(404, "No such referral");
      const { note } = await body(req);
      s.approvals[am[1]] = { by: user.name, at: new Date().toISOString(), note: typeof note === "string" ? note.slice(0, 500) : "" };
      return send(200, view(s, user));
    }
    if (req.method === "POST" && rest === "/bind") {
      const blockers = L.bindBlockers(s);
      if (blockers.length) return fail(409, `Cannot bind: ${blockers.join("; ")}`);
      s.policy = { number: `${globalThis.BREAK === "policy-number-prefix" ? "POL" : "LMP"}-${String(Math.floor(Math.random() * 9e6) + 1e6)}`, at: new Date().toISOString(), by: user.name, endorsements: [] };
      s.updatedAt = s.policy.at;
      return send(200, view(s, user));
    }
    return fail(404, "Not found");
  } catch (e) {
    console.error(e);
    return fail(500, "Something went wrong");
  }
}).listen(Number(process.env.PORT ?? 3000));
