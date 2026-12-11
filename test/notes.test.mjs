import assert from "node:assert/strict";
import { once } from "node:events";
import { after, before, test } from "node:test";

process.env.PORT = "0";
process.env.PRODUCER_PASSWORD = "producer-test";
process.env.UNDERWRITER_PASSWORD = "underwriter-test";
const { server } = await import("../server.mjs");
after(() => new Promise((resolve) => server.close(resolve)));
if (!server.listening) await once(server, "listening");
const base = `http://localhost:${server.address().port}/api`;

async function request(method, path, cookie, data, expected = 200) {
  const response = await fetch(base + path, {
    method, headers: { ...(cookie && { cookie }), ...(data && { "content-type": "application/json" }) },
    body: data && JSON.stringify(data),
  });
  const json = await response.json();
  assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(json)}`);
  return { json, cookie: response.headers.get("set-cookie")?.split(";")[0] };
}

let producer, underwriter;
before(async () => {
  producer = (await request("POST", "/login", null, { username: "qa-producer", password: "producer-test" })).cookie;
  underwriter = (await request("POST", "/login", null, { username: "qa-underwriter", password: "underwriter-test" })).cookie;
});
const create = async () => (await request("POST", "/submissions", producer, undefined, 201)).json;
const add = async (notes, as, text, visibility) => (await request("POST", notes, as, { text, visibility }, 201)).json.note;

test("submission views and paged note responses only disclose visible notes", async () => {
  const { id } = await create();
  const submission = `/submissions/${id}`;
  const notes = `${submission}/notes`;
  await request("GET", notes, null, undefined, 401);
  await request("POST", notes, producer, { text: "private", visibility: "internal" }, 403);
  const shared = await add(notes, producer, "  <b>Literal</b>\nSecond line  ");
  const internal = await add(notes, underwriter, "Internal decision", "internal");
  assert.equal(shared.text, "<b>Literal</b>\nSecond line");
  assert.equal(shared.author, "Pat Producer");
  assert.equal(shared.role, "producer");
  assert.match(shared.createdAt, /Z$/);
  const a = (await request("GET", notes, producer)).json;
  const b = (await request("GET", notes, underwriter)).json;
  assert.deepEqual(a.notes.map((n) => n.id), [shared.id]);
  assert.deepEqual(b.notes.map((n) => n.id), [internal.id, shared.id]);
  assert.equal(a.noteCount, 1);
  assert.equal(b.noteCount, 2);
  for (const [as, count] of [[producer, 1], [underwriter, 2]]) {
    const view = (await request("GET", submission, as)).json;
    assert.equal(view.noteCount, count);
    assert.equal(view.notes, undefined);
    assert.equal((await request("GET", "/submissions", as)).json.find((s) => s.id === id).noteCount, count);
  }
  await request("GET", `${notes}/${internal.id}/history`, producer, undefined, 404);
  await request("GET", `${notes}?before=${internal.id}`, producer, undefined, 404);
  await request("DELETE", `${notes}/${internal.id}`, producer, undefined, 404);
});

test("validation, author and role permissions, history, and deletion records", async (t) => {
  const notes = `/submissions/${(await create()).id}/notes`;
  const other = `/submissions/${(await create()).id}/notes`;
  for (const [text, error] of [["   ", "Enter a note"], ["x".repeat(1001), "Notes can be at most 1,000 characters"]]) {
    assert.equal((await request("POST", notes, producer, { text }, 400)).json.error, error);
  }
  assert.equal((await request("GET", notes, producer)).json.noteCount, 0);
  const a = await add(notes, producer, "x".repeat(1000));
  const b = await add(notes, underwriter, "Underwriter's shared note");
  await request("PUT", `${other}/${a.id}`, producer, { text: "Wrong submission" }, 404);
  await request("PUT", `${notes}/${a.id}`, underwriter, { text: "Not the author" }, 403);
  await request("DELETE", `${notes}/${b.id}`, producer, undefined, 403);
  await request("PUT", `${notes}/${a.id}`, producer, { text: " ", visibility: "internal" }, 400);
  const edited = (await request("PUT", `${notes}/${a.id}`, producer, { text: "Edited" })).json.note;
  assert.equal(edited.text, "Edited");
  assert.match(edited.editedAt, /Z$/);
  assert.equal(edited.hasHistory, false);
  await request("GET", `${notes}/${a.id}/history`, producer, undefined, 403);
  assert.deepEqual((await request("GET", `${notes}/${a.id}/history`, underwriter)).json, [{ text: a.text, at: a.createdAt }]);
  await request("DELETE", `${notes}/${(await add(notes, producer, "Delete my own note")).id}`, producer);
  t.mock.method(Date, "now", () => Date.parse(a.createdAt) + 15 * 60 * 1000 + 1000);
  await request("PUT", `${notes}/${a.id}`, producer, { text: "Too late" }, 403);
  await request("DELETE", `${notes}/${a.id}`, producer, undefined, 403);
  const stale = (await request("GET", notes, producer)).json.notes.find((n) => n.id === a.id);
  assert.equal(stale.text, "Edited");
  assert.equal(stale.canEdit, false);
  assert.equal(stale.canDelete, false);
  const deleted = (await request("DELETE", `${notes}/${a.id}`, underwriter)).json;
  assert.equal(deleted.noteCount, 1);
  assert.equal(deleted.note.deleted.by, "Uma Underwriter");
  assert.equal(deleted.note.text, undefined);
  await request("GET", `${notes}/${a.id}/history`, underwriter, undefined, 404);
  const listed = (await request("GET", notes, producer)).json;
  assert.deepEqual(listed.notes.find((n) => n.id === a.id), deleted.note);
});

test("cursor paging loads older notes without skipping when another note is added", async () => {
  const notes = `/submissions/${(await create()).id}/notes`;
  const original = await add(notes, producer, "first");
  for (let i = 0; i < 50; i++) await add(notes, producer, `Note ${i}`);
  const first = (await request("GET", notes, producer)).json;
  assert.equal(first.noteCount, 51);
  assert.equal(first.notes.length, 50);
  assert.equal(first.notes[0].text, "Note 49");
  await add(notes, producer, "just added");
  const second = (await request("GET", `${notes}?before=${first.next}`, producer)).json;
  assert.deepEqual(second.notes.map((n) => n.id), [original.id]);
  assert.equal(second.next, null);
  assert.equal(second.noteCount, 52);
});

const L = await import("../public/logic.mjs");
async function bindPolicy(submission, overrides = {}) {
  const date = L.todayIso();
  const address = { street: "10 Main St", city: "Austin", state: "TX", zip: "78701" };
  const values = {
    applicant: { ...address, namedInsured: "Test Office", entityType: "Sole proprietor", yearsInBusiness: "10", description: "Professional office operations" },
    ownership: { owners: [{ name: "Test Owner", title: "Owner", pct: "100" }] },
    terms: { effectiveDate: date, primaryState: "TX", includeWc: "No" },
    locations: { locations: [{ ...address, occupancy: "Office" }] },
    buildings: { buildings: [{ location: "1", limit: "500000", construction: "Joisted masonry", yearBuilt: "2010", stories: "1", sqft: "1500" }] },
    protection: { protection: [{ protectionClass: "4", sprinklered: true, alarm: "Central station", hydrantFeet: "100" }] },
    bpp: { bpp: [{ limit: "0", stockPct: "0", equipmentPct: "0", furniturePct: "0" }] },
    businessIncome: { netIncome: "0", continuingExpenses: "0", limit: "0" },
    glClasses: { classes: [{ location: "1", classCode: "41650", exposure: "1500" }] },
    forms: { terrorism: "Reject" },
    producer: { agency: "Test Agency", agencyCode: "LM-12345", license: "1234", licenseState: "TX", email: "producer@example.test" },
    bindConditions: { bindDate: date, signer: "Test Owner" },
  };
  let state;
  for (const screen of L.SCREENS.filter((s) => s.key !== "workersComp")) {
    if (screen.key === "bind") await request("POST", `${submission}/quote`, underwriter);
    for (const section of screen.sections.filter((s) => !s.auto)) {
      const defaults = Object.fromEntries(section.fields.map((f) => [f.key, f.default ?? (f.type === "checkbox" ? true : f.options?.[0]?.value === "Yes" ? "No" : "")]));
      if (section.key === "glEndorsements") Object.assign(defaults, { ebl: false, liquor: false });
      state = (await request("PUT", `${submission}/sections/${section.key}`, underwriter, { values: { ...defaults, ...values[section.key], ...overrides[section.key] } })).json;
      assert.deepEqual(state.sections[section.key].errors, [], section.key);
    }
  }
  for (const referral of state.referrals) await request("POST", `${submission}/referrals/${referral.id}/approve`, underwriter, {});
  return (await request("POST", `${submission}/bind`, underwriter)).json;
}

test("binding freezes existing and new notes for editing and deletion, but still allows adding", async () => {
  const submission = `/submissions/${(await create()).id}`;
  const notes = `${submission}/notes`;
  const existing = await add(notes, underwriter, "Before binding");
  await bindPolicy(submission);
  await request("PUT", `${notes}/${existing.id}`, underwriter, { text: "Cannot edit" }, 403);
  await request("DELETE", `${notes}/${existing.id}`, underwriter, undefined, 403);
  const added = await add(notes, producer, "After binding");
  assert.equal(added.canEdit, false);
  assert.equal(added.canDelete, false);
  await request("PUT", `${notes}/${added.id}`, producer, { text: "Cannot edit" }, 403);
  await request("DELETE", `${notes}/${added.id}`, producer, undefined, 403);
  assert.deepEqual((await request("GET", notes, producer)).json.notes.map((n) => n.text), [added.text, existing.text]);
});


test("endorsements validate on the server and advance the bound policy without changing the quote", async () => {
  const submission = `/submissions/${(await create()).id}`;
  const path = `${submission}/endorsements`;
  const date = L.todayIso();
  const input = { effectiveDate: date, limits: [1_000_000], reason: "  Renovated building  ", version: 0 };
  await request("POST", path, producer, input, 403);
  await request("POST", path, underwriter, input, 409);
  const bound = await bindPolicy(submission, { scheduleProperty: { management: "5", reason: "Well maintained" } });
  await request("POST", path, producer, input, 403);
  for (const [patch, error] of [
    [{ effectiveDate: "" }, "Endorsement effective date must fall within the policy term and not be in the past"],
    [{ effectiveDate: "2020-01-01" }, "Endorsement effective date must fall within the policy term and not be in the past"],
    [{ effectiveDate: "9999-01-01" }, "Endorsement effective date must fall within the policy term and not be in the past"],
    [{ limits: ["500,000"] }, "Change at least one building limit"],
    [{ limits: [1.5] }, "New building limit must be a whole-dollar amount from $1 to $50,000,000"],
    [{ limits: [50_000_001] }, "New building limit must be a whole-dollar amount from $1 to $50,000,000"],
    [{ limits: [1, 2] }, "Enter a new building limit for each building"],
    [{ reason: "  no " }, "Reason must be 5 to 500 characters"],
    [{ reason: "x".repeat(501) }, "Reason must be 5 to 500 characters"],
  ]) {
    assert.equal((await request("POST", path, underwriter, { ...input, ...patch }, 400)).json.error, error);
  }
  assert.deepEqual((await request("GET", submission, producer)).json.policy.endorsements, []);
  const first = (await request("POST", path, underwriter, input, 201)).json;
  const [e1] = first.policy.endorsements;
  assert.equal(e1.number, `${bound.policy.number}-E1`);
  assert.equal(e1.reason, "Renovated building");
  assert.equal(e1.by, "Uma Underwriter");
  assert.match(e1.at, /Z$/);
  assert.deepEqual(e1.changes, [{ building: 1, oldLimit: 500_000, newLimit: 1_000_000 }]);
  assert.equal(e1.annualPremium, L.rate(first).totalPremium);
  assert.notEqual(e1.annualPremium, L.rate({ ...first, data: { ...first.data, scheduleProperty: {} } }).totalPremium);
  assert.equal(L.sectionByKey("locations").calc(first.data.locations, first)[0].table.rows[0][2], "$1,000,000");
  assert.equal((await request("GET", "/submissions", producer)).json.find((s) => s.id === first.id).premium, e1.annualPremium);
  assert.equal(e1.proRataPremium, e1.annualPremium - bound.quote.totalPremium);
  assert.equal(first.data.buildings.buildings[0].limit, "1000000");
  assert.deepEqual(first.quote, bound.quote);
  assert.equal(first.screens.find((s) => s.key === "bind").accessible, true);
  const reduce = { ...input, limits: [500_000], reason: "Reduce coverage" };
  await request("POST", path, underwriter, reduce, 409);
  const second = (await request("POST", path, underwriter, { ...reduce, version: 1 }, 201)).json;
  const [e2] = second.policy.endorsements;
  assert.equal(e2.number, `${bound.policy.number}-E2`);
  assert.equal(e2.changes[0].oldLimit, 1_000_000);
  assert.ok(e2.proRataPremium < 0);
  for (const key of ["proRataPremium", "premiumTax", "stampingFee"]) assert.equal(e2[key], -e1[key]);
  assert.deepEqual((await request("GET", submission, producer)).json.policy.endorsements, [e2, e1]);
  await request("DELETE", `${path}/${e1.number}`, underwriter, undefined, 409);
  await request("PUT", `${submission}/sections/buildings`, underwriter, { values: {} }, 409);
});

test("proration uses calendar days, rounds half cents both ways, and taxes only the rounded change", () => {
  const data = {
    terms: { effectiveDate: "2027-01-31", term: "6 months", primaryState: "TX" },
    buildings: { buildings: [{ location: "1", construction: "Joisted masonry", limit: "500000" }] },
    scheduleProperty: { management: "5" },
  };
  const current = { data };
  const input = { effectiveDate: "2027-04-15", limits: [499_500], reason: "Corrected valuation" };
  const today = "2027-01-31";
  const { endorsement: change, buildings, errors } = L.calculateEndorsement(current, input, today);
  assert.deepEqual(errors, {});
  assert.equal(change.proRataPremium, -Math.round(-change.annualPremiumChange * 107 / 181 * 100) / 100);
  assert.equal(change.premiumTax, -Math.round(-change.proRataPremium * 4.85) / 100);
  assert.equal(change.stampingFee, 0);
  const updated = { data: { ...data, buildings: { buildings } } };
  assert.equal(L.calculateEndorsement(updated, { ...input, limits: [500_000] }, today).endorsement.proRataPremium, -change.proRataPremium);
  for (const effectiveDate of ["2027-02-29", "2027-07-31", "2027-01-30"]) {
    assert.ok(L.calculateEndorsement(current, { ...input, effectiveDate }, "2027-01-01").errors.effectiveDate);
  }
  // A $1 annual change with one eighth of a 184-day term left yields 12.5 cents.
  const half = { data: { ...data, terms: { ...data.terms, effectiveDate: "2027-03-01" } } };
  const halfway = { ...input, effectiveDate: "2027-08-09" };
  const limit = Array.from({ length: 600 }, (_, i) => 500_001 + i).find((n) =>
    L.calculateEndorsement(half, { ...halfway, limits: [n] }, today).annualPremiumChange === 1);
  assert.ok(limit);
  const up = L.calculateEndorsement(half, { ...halfway, limits: [limit] }, today);
  assert.equal(up.endorsement.proRataPremium, 0.13);
  assert.equal(L.calculateEndorsement({ data: { ...half.data, buildings: { buildings: up.buildings } } },
    { ...halfway, limits: [500_000] }, today).endorsement.proRataPremium, -0.13);
});
