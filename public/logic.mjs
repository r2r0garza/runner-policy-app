// Larkspur Mutual commercial package quoting: screens, fields, rules and rating.
// Shared by the server (authoritative: validation, gating, rating, binding) and the browser (live figures).
// Deliberate-break hooks read globalThis.BREAK, which the server sets from its BREAK env var and passes to the page.

const brk = (name) => (globalThis.BREAK ?? "") === name;

// ---------- values ----------
export const num = (x) => {
  if (typeof x === "number") return x;
  const n = parseFloat(String(x ?? "").replace(/[$,%\s]/g, ""));
  return Number.isFinite(n) ? n : 0;
};
const isNum = (x) => /^-?\d+(\.\d+)?$/.test(String(x ?? "").replace(/[$,%\s]/g, ""));
const filled = (x) => x !== undefined && x !== null && String(x).trim() !== "" && !(Array.isArray(x) && x.length === 0);
const dollars = (n) => Math.round(n);
const cents = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
export const fmtMoney = (n, whole = false) =>
  (n < 0 ? "-$" : "$") + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 });
export const fmtPct = (n) => `${n.toLocaleString("en-US", { maximumFractionDigits: 3 })}%`;

// ---------- dates (ISO yyyy-mm-dd, UTC) ----------
const parseIso = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s ?? "");
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN;
};
const iso = (t) => new Date(t).toISOString().slice(0, 10);
export const todayIso = () => iso(Date.now());
const addDays = (s, n) => iso(parseIso(s) + n * 86_400_000);
const addMonths = (s, n) => {
  const d = new Date(parseIso(s));
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d.getUTCDate(), last));
  return iso(t.getTime());
};
export const fmtDate = (s) => (Number.isNaN(parseIso(s)) ? "" : `${s.slice(5, 7)}/${s.slice(8, 10)}/${s.slice(0, 4)}`);
const expirationDate = (terms) => addMonths(terms.effectiveDate, terms.term === "6 months" ? 6 : 12);

// ---------- reference tables ----------
const o = (...xs) => xs.map((x) => (typeof x === "string" ? { value: x, label: x } : x));
export const STATES = o(
  { value: "AZ", label: "Arizona" }, { value: "CA", label: "California" }, { value: "FL", label: "Florida" }, { value: "GA", label: "Georgia" },
  { value: "IL", label: "Illinois" }, { value: "NY", label: "New York" }, { value: "OH", label: "Ohio" }, { value: "TX", label: "Texas" },
);
const stateName = (code) => STATES.find((s) => s.value === code)?.label ?? code;
// Premium tax and stamping fee, percent of taxable premium.
const TAX = { AZ: [3.0, 0], CA: [3.0, 0.18], FL: [4.94, 0.06], GA: [4.0, 0], IL: [3.5, 0], NY: [3.6, 0.15], OH: [5.0, 0], TX: [4.85, 0.075] };
const WC_STATE_FACTOR = { AZ: 0.85, CA: 1.45, FL: 1.1, GA: 0.95, IL: 1.15, NY: 1.3, OH: 1.0, TX: 0.9 };
const CONSTRUCTION = { Frame: 0.45, "Joisted masonry": 0.35, "Non-combustible": 0.28, "Masonry non-combustible": 0.22, "Fire resistive": 0.18 };
const pcFactor = (pc) => (pc <= 3 ? 0.85 : pc <= 6 ? 1.0 : pc <= 8 ? 1.2 : pc === 9 ? (brk("protection-class") ? 1.9 : 1.5) : 1.9);
const ALARM = { None: 1, Local: 0.95, "Central station": 0.9 };
const DEDUCTIBLE = { "$500": 1.05, "$1,000": 1.0, "$2,500": 0.93, "$5,000": 0.87, "$10,000": 0.8 };
const WIND_HAIL = { "1%": 1.0, "2%": 0.95, "5%": 0.88 };
const PROPERTY_COINSURANCE = { "80%": 1.0, "90%": 0.95, "100%": 0.9 };
const BI_COINSURANCE = { "50%": 1.3, "60%": 1.15, "80%": 1.0, "100%": 0.9 };
const BI_WAITING = { "24 hours": 1.05, "72 hours": 1.0 };
export const GL_CLASSES = [
  { code: "41650", label: "41650 Offices – professional", basis: "area", rate: 32.5 },
  { code: "10100", label: "10100 Hardware stores", basis: "sales", rate: 2.1 },
  { code: "16910", label: "16910 Restaurants – with sale of alcohol", basis: "sales", rate: 3.85, liquor: true },
  { code: "16911", label: "16911 Restaurants – no sale of alcohol", basis: "sales", rate: 2.95 },
  { code: "91342", label: "91342 Carpentry – interior", basis: "payroll", rate: 12.4 },
  { code: "98483", label: "98483 Plumbing – commercial", basis: "payroll", rate: 9.75 },
  { code: "68500", label: "68500 Warehouses", basis: "area", rate: 18.0 },
  { code: "51896", label: "51896 Metal goods manufacturing", basis: "sales", rate: 1.65 },
];
const BASIS = { area: "square feet", sales: "gross sales", payroll: "payroll" };
export const WC_CLASSES = [
  { code: "8810", label: "8810 Clerical office employees", rate: 0.15 },
  { code: "8742", label: "8742 Salespersons – outside", rate: 0.35 },
  { code: "5183", label: "5183 Plumbing", rate: 4.1 },
  { code: "5403", label: "5403 Carpentry", rate: 6.85 },
  { code: "9082", label: "9082 Restaurants", rate: 1.95 },
  { code: "8017", label: "8017 Retail stores", rate: 1.2 },
  { code: "2003", label: "2003 Bakeries", rate: 2.8 },
  { code: "7380", label: "7380 Drivers", rate: 5.2 },
];
const OCC = { "$300,000": 0.8, "$500,000": 0.9, "$1,000,000": 1.0, "$2,000,000": 1.25 };
const AGG_OPTIONS = ["$600,000", "$1,000,000", "$2,000,000", "$4,000,000"];
const MED = { None: 0.98, "$5,000": 1.0, "$10,000": 1.02 };
const CYBER = { None: 0, "$25,000": 175, "$50,000": 275, "$100,000": 425 };
const EL_LIMITS = { "$100,000 / $500,000 / $100,000": 1.0, "$500,000 / $500,000 / $500,000": 1.012, "$1,000,000 / $1,000,000 / $1,000,000": 1.02 };
const PLANS = { "Pay in full": 1, "2 payments": 2, "4 payments": 4, "10 payments": 10 };
const SCHEDULE_FACTORS = [
  ["management", "Management"], ["location", "Location"], ["buildingFeatures", "Building features"],
  ["premises", "Premises and equipment"], ["employees", "Employees"], ["protection", "Protection"],
];
export const UW_QUESTIONS = [
  ["bankruptcy", "Has the applicant filed for bankruptcy in the past 5 years?"],
  ["cancelled", "Has any policy been cancelled or non-renewed in the past 3 years?"],
  ["otherStates", "Does the applicant operate in states not listed on this submission?"],
  ["uninsuredSubs", "Is any work subcontracted to uninsured parties?"],
  ["aircraft", "Does the applicant own or lease aircraft or watercraft?"],
  ["litigation", "Is there any pending litigation against the applicant?"],
  ["vacancy", "Is any building vacant or under renovation?"],
  ["osha", "Has the applicant received OSHA citations in the past 3 years?"],
];

// ---------- field helpers ----------
const f = (key, label, type, more = {}) => ({ key, label, type, ...more });
const yesNo = (key, label, more = {}) => f(key, label, "radio", { options: o("Yes", "No"), required: true, ...more });
const sec = (s, key) => s.data?.[key] ?? {};
const rowsOf = (s, section, table) => sec(s, section)[table] ?? [];
export const locationOptions = (s) =>
  rowsOf(s, "locations", "locations").map((l, i) => ({ value: String(i + 1), label: `Location ${i + 1}${l.street ? `: ${l.street}` : ""}` }));
const ownersOf = (s) => rowsOf(s, "ownership", "owners");
const wcIncluded = (s) => sec(s, "terms").includeWc === "Yes";
const primaryState = (s) => sec(s, "terms").primaryState ?? "";

// ---------- screens ----------
// Field types: text, textarea, number, money, percent, date, select, radio, checkbox, checkboxes, table.
// showIf(values, s) hides a field (hidden fields are neither validated nor rated). Table columns get showIf(row, s).
// rules(values, s, r) -> [[path, message]] for cross-field checks; calc(values, s, r) -> figures shown beside the form.
// auto sections have no form to save: they are complete when their rules pass.
export const SCREENS = [
  {
    key: "account", title: "Account",
    sections: [
      {
        key: "applicant", title: "Applicant",
        fields: [
          f("namedInsured", "Named insured", "text", { required: true }),
          f("dba", "Doing business as", "text"),
          f("entityType", "Entity type", "select", { required: true, options: o("Corporation", "LLC", "Partnership", "Sole proprietor", "Nonprofit") }),
          f("fein", "FEIN", "text", { required: true, placeholder: "12-3456789", pattern: [/^\d{2}-\d{7}$/, "FEIN must look like 12-3456789"], showIf: (v) => v.entityType !== "Sole proprietor" }),
          f("yearsInBusiness", "Years in business", "number", { required: true, min: 0, max: 200 }),
          f("street", "Mailing street", "text", { required: true }),
          f("city", "Mailing city", "text", { required: true }),
          f("state", "Mailing state", "select", { required: true, options: STATES }),
          f("zip", "Mailing ZIP", "text", { required: true, pattern: [/^\d{5}$/, "Mailing ZIP must be 5 digits"] }),
          f("description", "Description of operations", "textarea", { required: true, minLength: 20 }),
        ],
      },
      {
        key: "ownership", title: "Ownership",
        fields: [
          f("owners", "Owners and officers", "table", {
            rowName: "owner", minRows: 1,
            columns: [
              f("name", "Name", "text", { required: true }),
              f("title", "Title", "select", { required: true, options: o("Owner", "President", "Vice president", "Secretary", "Treasurer", "Member", "Partner") }),
              f("pct", "Ownership", "percent", { required: true, min: 0, max: 100 }),
            ],
          }),
        ],
        rules: (v) => {
          const total = cents((v.owners ?? []).reduce((a, r) => a + num(r.pct), 0));
          const ok = brk("ownership-sum") ? total > 0 : total === 100;
          return ok || !(v.owners ?? []).length ? [] : [["owners", `Ownership must total 100% (now ${fmtPct(total)})`]];
        },
        calc: (v) => [{ label: "Total ownership", value: fmtPct(cents((v.owners ?? []).reduce((a, r) => a + num(r.pct), 0))) }],
      },
      {
        key: "terms", title: "Policy terms",
        fields: [
          f("effectiveDate", "Effective date", "date", { required: true, help: "No more than 30 days back or 120 days ahead." }),
          f("term", "Policy term", "select", { required: true, options: o("12 months", "6 months"), default: "12 months" }),
          f("primaryState", "Primary rating state", "select", { required: true, options: STATES }),
          yesNo("includeWc", "Include workers' compensation?"),
        ],
        rules: (v) => {
          const t = parseIso(v.effectiveDate), today = parseIso(todayIso());
          if (Number.isNaN(t)) return [];
          if (t < today - 30 * 86_400_000) return [["effectiveDate", "Effective date can be at most 30 days in the past"]];
          if (t > today + 120 * 86_400_000) return [["effectiveDate", "Effective date can be at most 120 days ahead"]];
          return [];
        },
        calc: (v) => [{ label: "Expiration date", value: v.effectiveDate && !Number.isNaN(parseIso(v.effectiveDate)) ? fmtDate(expirationDate(v)) : "—" }],
      },
      {
        key: "history", title: "Prior insurance and losses",
        fields: [
          f("priorCarrier", "Prior carrier", "text"),
          f("priorPremium", "Prior annual premium", "money", { min: 0 }),
          yesNo("hadLosses", "Any losses in the past 5 years?"),
          f("losses", "Losses", "table", {
            rowName: "loss", minRows: 1, showIf: (v) => v.hadLosses === "Yes",
            columns: [
              f("date", "Date of loss", "date", { required: true }),
              f("line", "Line", "select", { required: true, options: o("Property", "General liability", "Workers' compensation") }),
              f("paid", "Paid", "money", { required: true, min: 0 }),
              f("reserve", "Reserve", "money", { required: true, min: 0 }),
              f("status", "Status", "select", { required: true, options: o("Open", "Closed") }),
            ],
          }),
        ],
        rules: (v, s) => {
          if (v.hadLosses !== "Yes") return [];
          const eff = parseIso(sec(s, "terms").effectiveDate);
          return (v.losses ?? []).flatMap((l, i) => [
            ...(l.status === "Closed" && num(l.reserve) > 0 ? [[`losses.${i}.reserve`, `Loss ${i + 1}: a closed loss cannot have a reserve`]] : []),
            ...(!Number.isNaN(eff) && parseIso(l.date) < parseIso(addMonths(iso(eff), -60)) ? [[`losses.${i}.date`, `Loss ${i + 1}: only losses in the 5 years before the effective date`]] : []),
            ...(!Number.isNaN(eff) && parseIso(l.date) > eff ? [[`losses.${i}.date`, `Loss ${i + 1}: date of loss is after the effective date`]] : []),
          ]);
        },
        calc: (v) => {
          const losses = v.hadLosses === "Yes" ? (v.losses ?? []) : [];
          return [
            { label: "Number of losses", value: String(losses.length) },
            { label: "Total incurred", value: fmtMoney(losses.reduce((a, l) => a + num(l.paid) + num(l.reserve), 0)) },
          ];
        },
      },
    ],
  },
  {
    key: "property", title: "Property",
    sections: [
      {
        key: "locations", title: "Locations",
        fields: [
          f("locations", "Locations", "table", {
            rowName: "location", minRows: 1,
            columns: [
              f("street", "Street", "text", { required: true }),
              f("city", "City", "text", { required: true }),
              f("state", "State", "select", { required: true, options: STATES }),
              f("zip", "ZIP", "text", { required: true, pattern: [/^\d{5}$/, "ZIP must be 5 digits"] }),
              f("occupancy", "Occupancy", "select", { required: true, options: o("Office", "Retail store", "Restaurant", "Warehouse", "Light manufacturing", "Contractor yard") }),
            ],
          }),
        ],
        calc: (v, s) => {
          if (!s.policy) return [];
          const locations = locationOptions(s);
          return [{ table: {
            caption: "Current building limits", columns: ["Building", "Location", "Building limit"],
            rows: rowsOf(s, "buildings", "buildings").map((b, i) => {
              const limit = num(b.limit);
              return [`Building ${i + 1}`, locations[Number(b.location) - 1]?.label ?? b.location, fmtMoney(limit, Number.isInteger(limit))];
            }),
          } }];
        },
      },
      {
        key: "buildings", title: "Buildings",
        fields: [
          f("buildings", "Buildings", "table", {
            rowName: "building", minRows: 1,
            columns: [
              f("location", "Location", "select", { required: true, options: (s) => locationOptions(s) }),
              f("limit", "Building limit", "money", { required: true, min: 1 }),
              f("construction", "Construction", "select", { required: true, options: o(...Object.keys(CONSTRUCTION)) }),
              f("yearBuilt", "Year built", "number", { required: true, min: 1850, max: new Date().getUTCFullYear() }),
              f("stories", "Stories", "number", { required: true, min: 1, max: 60 }),
              f("sqft", "Square feet", "number", { required: true, min: 100 }),
            ],
          }),
        ],
        rules: (v, s) => (v.buildings ?? []).flatMap((b, i) =>
          filled(b.location) && num(b.location) > locationOptions(s).length ? [[`buildings.${i}.location`, `Building ${i + 1}: location ${b.location} no longer exists`]] : []),
        calc: (v, s, r) => [{ label: "Total building limit", value: fmtMoney(r.property.buildingTotal, true) }],
      },
      {
        key: "protection", title: "Protection",
        fields: [
          f("protection", "Protection by location", "table", {
            rowName: "location", rowsFrom: (s) => locationOptions(s).map((l) => l.label),
            columns: [
              f("protectionClass", "Protection class", "select", { required: true, options: o(...Array.from({ length: 10 }, (_, i) => String(i + 1))) }),
              f("sprinklered", "Sprinklered", "checkbox"),
              f("alarm", "Burglar alarm", "select", { required: true, options: o(...Object.keys(ALARM)) }),
              f("hydrantFeet", "Feet to nearest hydrant", "number", { required: true, min: 0, max: 10000 }),
            ],
          }),
        ],
        rules: (v) => (v.protection ?? []).flatMap((p, i) =>
          num(p.hydrantFeet) > 1000 && filled(p.protectionClass) && num(p.protectionClass) < 9
            ? [[`protection.${i}.protectionClass`, `Location ${i + 1}: protection class must be 9 or 10 when the nearest hydrant is over 1,000 feet away`]] : []),
      },
      {
        key: "bpp", title: "Business personal property",
        fields: [
          f("bpp", "Business personal property by location", "table", {
            rowName: "location", rowsFrom: (s) => locationOptions(s).map((l) => l.label),
            columns: [
              f("limit", "Contents limit", "money", { required: true, min: 0 }),
              f("stockPct", "Stock", "percent", { required: true, min: 0, max: 100 }),
              f("equipmentPct", "Equipment", "percent", { required: true, min: 0, max: 100 }),
              f("furniturePct", "Furniture and fixtures", "percent", { required: true, min: 0, max: 100 }),
            ],
          }),
        ],
        rules: (v) => (v.bpp ?? []).flatMap((b, i) => {
          const sum = cents(num(b.stockPct) + num(b.equipmentPct) + num(b.furniturePct));
          return num(b.limit) > 0 && sum !== 100 ? [[`bpp.${i}.stockPct`, `Location ${i + 1}: stock, equipment and furniture must total 100% (now ${fmtPct(sum)})`]] : [];
        }),
        calc: (v, s, r) => [{ label: "Total contents limit", value: fmtMoney(r.property.bppTotal, true) }],
      },
      {
        key: "businessIncome", title: "Business income",
        fields: [
          f("netIncome", "Annual net income", "money", { required: true, min: 0 }),
          f("continuingExpenses", "Annual continuing expenses", "money", { required: true, min: 0 }),
          f("coinsurance", "Business income coinsurance", "select", { required: true, options: o(...Object.keys(BI_COINSURANCE)), default: "80%" }),
          f("waitingPeriod", "Waiting period", "select", { required: true, options: o(...Object.keys(BI_WAITING)), default: "72 hours" }),
          f("extendedDays", "Extended period of indemnity (days)", "number", { required: true, min: 0, max: 365, default: "0" }),
          f("limit", "Business income limit", "money", { required: true, min: 0 }),
        ],
        rules: (v) => {
          const need = biRequired(v);
          return filled(v.limit) && num(v.limit) < need ? [["limit", `Business income limit must be at least ${fmtMoney(need, true)} to meet coinsurance`]] : [];
        },
        calc: (v) => [{ label: "Coinsurance requirement", value: fmtMoney(biRequired(v), true) }],
      },
      {
        key: "propertyOptions", title: "Deductibles and options",
        fields: [
          f("deductible", "Property deductible", "select", { required: true, options: o(...Object.keys(DEDUCTIBLE)), default: "$1,000" }),
          f("windHail", "Wind and hail deductible", "select", { required: true, options: o(...Object.keys(WIND_HAIL)), default: "1%" }),
          f("coinsurance", "Property coinsurance", "select", { required: true, options: o(...Object.keys(PROPERTY_COINSURANCE)), default: "80%" }),
          f("valuation", "Valuation", "radio", { required: true, options: o("Replacement cost", "Actual cash value"), default: "Replacement cost" }),
          f("inflationGuard", "Inflation guard", "percent", { required: true, min: 0, max: 10, default: "0" }),
        ],
        calc: (v, s, r) => [
          { label: "Total insured value", value: fmtMoney(r.property.tiv, true) },
          { label: "Property premium (before schedule rating)", value: fmtMoney(r.property.premium, true) },
        ],
      },
    ],
  },
  {
    key: "liability", title: "General liability",
    sections: [
      {
        key: "glClasses", title: "Classifications",
        fields: [
          f("classes", "Classifications", "table", {
            rowName: "classification", minRows: 1,
            columns: [
              f("classCode", "Class code", "select", { required: true, options: GL_CLASSES.map((c) => ({ value: c.code, label: c.label })) }),
              f("location", "Location", "select", { required: true, options: (s) => locationOptions(s) }),
              f("exposure", "Exposure", "money", { required: true, min: 1, help: "Square feet, gross sales or payroll, per the class code." }),
            ],
          }),
        ],
        calc: (v, s, r) => [
          ...r.liability.rows.map((row, i) => ({ label: `Classification ${i + 1} (${row.basis})`, value: fmtMoney(row.premium) })),
          { label: "Base premium", value: fmtMoney(r.liability.base) },
        ],
      },
      {
        key: "glLimits", title: "Limits",
        fields: [
          f("occurrence", "Each occurrence", "select", { required: true, options: o(...Object.keys(OCC)), default: "$1,000,000" }),
          f("aggregate", "General aggregate", "select", { required: true, options: o(...AGG_OPTIONS), default: "$2,000,000" }),
          f("productsAggregate", "Products-completed operations aggregate", "select", { required: true, options: o(...AGG_OPTIONS), default: "$2,000,000" }),
          f("personalInjury", "Personal and advertising injury", "select", { required: true, options: o(...Object.keys(OCC)), default: "$1,000,000" }),
          f("rentedPremises", "Damage to rented premises", "select", { required: true, options: o("$100,000", "$300,000"), default: "$100,000" }),
          f("medical", "Medical expense", "select", { required: true, options: o(...Object.keys(MED)), default: "$5,000" }),
        ],
        rules: (v) => {
          const occ = num(v.occurrence), agg = num(v.aggregate);
          return [
            ...(agg && occ && agg < occ ? [["aggregate", "General aggregate must be at least the each occurrence limit"]] : []),
            ...(agg && occ && agg > 2 * occ ? [["aggregate", "General aggregate can be at most twice the each occurrence limit"]] : []),
            ...(num(v.productsAggregate) > agg ? [["productsAggregate", "Products-completed operations aggregate cannot exceed the general aggregate"]] : []),
            ...(num(v.personalInjury) > occ ? [["personalInjury", "Personal and advertising injury cannot exceed the each occurrence limit"]] : []),
          ];
        },
        calc: (v, s, r) => [{ label: "Limits factor", value: r.liability.limitsFactor.toFixed(3) }],
      },
      {
        key: "additionalInsureds", title: "Additional insureds",
        fields: [
          f("insureds", "Additional insureds", "table", {
            rowName: "additional insured",
            columns: [
              f("name", "Name", "text", { required: true }),
              f("relationship", "Relationship", "select", { required: true, options: o("Landlord", "Lender", "Client", "Vendor", "Government entity") }),
              f("coverage", "Coverage", "select", { required: true, options: o("Ongoing operations", "Completed operations", "Both") }),
              f("waiver", "Waiver of subrogation", "checkbox"),
            ],
          }),
        ],
        calc: (v, s, r) => [{ label: "Additional insured charges", value: fmtMoney(r.liability.insuredCharges) }],
      },
      {
        key: "glHazards", title: "Operations and hazards",
        fields: [
          yesNo("usesSubs", "Does the applicant use subcontractors?"),
          f("subsPct", "Share of work subcontracted", "percent", { required: true, min: 0, max: 100, showIf: (v) => v.usesSubs === "Yes" }),
          yesNo("certificates", "Are certificates of insurance collected from every subcontractor?", { showIf: (v) => v.usesSubs === "Yes" }),
          yesNo("hazmat", "Does the applicant handle hazardous materials?"),
          yesNo("ownLabel", "Are products sold under the applicant's own label?"),
          yesNo("heights", "Is any work done above three stories?"),
        ],
        calc: (v, s, r) => [{ label: "Hazard factor", value: r.liability.hazardFactor.toFixed(2) }],
      },
      {
        key: "glEndorsements", title: "Endorsements",
        fields: [
          f("hnoa", "Hired and non-owned auto liability", "checkbox"),
          f("ebl", "Employee benefits liability", "checkbox"),
          f("eblEmployees", "Number of employees", "number", { required: true, min: 1, showIf: (v) => !!v.ebl }),
          f("cyber", "Cyber incident sublimit", "select", { required: true, options: o(...Object.keys(CYBER)), default: "None" }),
          f("liquor", "Liquor liability", "checkbox", { showIf: (v, s) => liquorEligible(s), help: "Only for class 16910." }),
          f("liquorSales", "Annual liquor sales", "money", { required: true, min: 1, showIf: (v, s) => liquorEligible(s) && !!v.liquor }),
        ],
        calc: (v, s, r) => [
          { label: "Endorsement charges", value: fmtMoney(r.liability.endorsementCharges) },
          { label: "Liability premium (before schedule rating)", value: fmtMoney(r.liability.premium, true) },
        ],
      },
    ],
  },
  {
    key: "workersComp", title: "Workers' compensation", applies: wcIncluded,
    sections: [
      {
        key: "wcStates", title: "Rating states",
        fields: [
          f("states", "States with employees", "checkboxes", { required: true, options: STATES }),
          f("fullTime", "Full-time employees", "number", { required: true, min: 0 }),
          f("partTime", "Part-time employees", "number", { required: true, min: 0 }),
        ],
        rules: (v, s) => (primaryState(s) && !(v.states ?? []).includes(primaryState(s)) ? [["states", `States with employees must include the primary rating state (${stateName(primaryState(s))})`]] : []),
      },
      {
        key: "wcPayroll", title: "Payroll by class",
        fields: [
          f("payroll", "Payroll by class", "table", {
            rowName: "class", minRows: 1,
            columns: [
              f("state", "State", "select", { required: true, options: (s) => STATES.filter((x) => (sec(s, "wcStates").states ?? []).includes(x.value)) }),
              f("classCode", "Class code", "select", { required: true, options: WC_CLASSES.map((c) => ({ value: c.code, label: c.label })) }),
              f("payroll", "Annual payroll", "money", { required: true, min: 1 }),
              f("employees", "Employees", "number", { required: true, min: 1 }),
            ],
          }),
        ],
        rules: (v, s) => (sec(s, "wcStates").states ?? [])
          .filter((st) => !(v.payroll ?? []).some((p) => p.state === st))
          .map((st) => ["payroll", `Add payroll for ${stateName(st)}`]),
        calc: (v, s, r) => [{ label: "Manual premium", value: fmtMoney(r.wc?.manual ?? 0) }],
      },
      {
        key: "wcExperience", title: "Experience rating",
        fields: [
          yesNo("hasEmod", "Does the applicant have an experience modification?"),
          f("emod", "Experience modification factor", "number", { required: true, min: 0.5, max: 2, step: "0.01", showIf: (v) => v.hasEmod === "Yes" }),
          f("emodDate", "Rating effective date", "date", { required: true, showIf: (v) => v.hasEmod === "Yes" }),
          f("bureau", "Rating bureau", "select", { required: true, options: o("NCCI", "State bureau"), showIf: (v) => v.hasEmod === "Yes" }),
        ],
        calc: (v, s, r) => [{ label: "Modified premium", value: fmtMoney(r.wc?.modified ?? 0) }],
      },
      {
        key: "wcOfficers", title: "Officers",
        fields: [
          f("officers", "Owners and officers", "table", {
            rowName: "officer", rowsFrom: (s) => ownersOf(s).map((x) => `${x.name || "(no name)"}, ${x.title || "no title"}`),
            columns: [
              f("status", "Coverage", "select", { required: true, options: o("Included", "Excluded") }),
              f("payroll", "Annual payroll", "money", { required: true, min: 1, showIf: (row) => row.status === "Included" }),
            ],
          }),
        ],
        rules: (v, s) => (v.officers ?? []).flatMap((x, i) =>
          x.status === "Excluded" && num(ownersOf(s)[i]?.pct) < 10 ? [[`officers.${i}.status`, `${ownersOf(s)[i]?.name || `Officer ${i + 1}`}: only owners of 10% or more can be excluded`]] : []),
        help: "Included officers' payroll is rated as class 8810 in the primary rating state.",
      },
      {
        key: "wcLimits", title: "Limits and credits",
        fields: [
          f("elLimits", "Employer's liability limits", "select", { required: true, options: o(...Object.keys(EL_LIMITS)), default: "$100,000 / $500,000 / $100,000" }),
          f("drugFree", "Drug-free workplace credit (5%)", "checkbox"),
          f("safety", "Safety committee credit (2%)", "checkbox"),
          f("blanketWaiver", "Blanket waiver of subrogation (3% charge)", "checkbox"),
        ],
        calc: (v, s, r) => r.wc ? [
          { label: "Manual premium", value: fmtMoney(r.wc.manual) },
          { label: "Modified premium", value: fmtMoney(r.wc.modified) },
          { label: "Standard premium", value: fmtMoney(r.wc.standard) },
          { label: "Premium discount", value: fmtMoney(-r.wc.discount) },
          { label: "Expense constant", value: fmtMoney(250) },
          { label: "Workers' compensation premium", value: fmtMoney(r.wc.premium, true) },
        ] : [],
      },
    ],
  },
  {
    key: "pricing", title: "Pricing",
    sections: [
      {
        key: "premiumSummary", title: "Premium by line", auto: true,
        calc: (v, s, r) => [
          { label: "Property", value: fmtMoney(r.property.premium, true) },
          { label: "General liability", value: fmtMoney(r.liability.premium, true) },
          ...(r.wc ? [{ label: "Workers' compensation", value: fmtMoney(r.wc.premium, true) }] : []),
          { label: "Total before schedule rating", value: fmtMoney(r.property.premium + r.liability.premium + (r.wc?.premium ?? 0), true) },
        ],
      },
      scheduleSection("scheduleProperty", "Schedule rating – property", "property"),
      scheduleSection("scheduleLiability", "Schedule rating – liability", "liability"),
      {
        key: "uwAdjustment", title: "Underwriter adjustment",
        fields: [
          f("adjustment", "Underwriter adjustment", "percent", { required: true, min: -15, max: 15, default: "0", underwriterOnly: true, help: "Applies to property and liability. Underwriters only." }),
          f("reason", "Reason for adjustment", "textarea", { required: true, underwriterOnly: true, showIf: (v) => num(v.adjustment) !== 0 }),
        ],
        calc: (v, s, r) => [
          { label: "Property after adjustments", value: fmtMoney(r.lines.property, true) },
          { label: "Liability after adjustments", value: fmtMoney(r.lines.liability, true) },
          { label: "Minimum premiums", value: "Property $500, liability $750" },
        ],
      },
      {
        key: "taxesFees", title: "Taxes and fees",
        fields: [f("policyFee", "Policy fee", "money", { required: true, min: 0, max: 250, default: "150" })],
        calc: (v, s, r) => [
          { label: "Tax state", value: stateName(primaryState(s)) || "—" },
          { label: "Premium tax", value: fmtMoney(r.taxes.premiumTax) },
          { label: "Stamping fee", value: fmtMoney(r.taxes.stampingFee) },
          { label: "Inspection fee", value: fmtMoney(r.taxes.inspectionFee) },
          { label: "Total taxes and fees", value: fmtMoney(r.taxes.total) },
        ],
      },
      {
        key: "commission", title: "Commission",
        fields: [f("pct", "Producer commission", "percent", { required: true, min: 10, max: 20, default: "15", help: "Workers' compensation commission is capped at 10%." })],
        calc: (v, s, r) => [{ label: "Commission", value: fmtMoney(r.commission) }, { label: "Net premium to company", value: fmtMoney(r.totalPremium - r.commission) }],
      },
      {
        key: "paymentPlan", title: "Payment plan",
        fields: [
          f("plan", "Payment plan", "select", { required: true, options: o(...Object.keys(PLANS)), default: "Pay in full" }),
          f("downPct", "Down payment", "percent", { required: true, min: 20, max: 50, default: "25", showIf: (v) => v.plan === "10 payments" }),
        ],
        rules: (v, s) => (sec(s, "terms").term === "6 months" && (v.plan === "4 payments" || v.plan === "10 payments") ? [["plan", `${v.plan} needs a 12-month policy term`]] : []),
        calc: (v, s, r) => [
          { label: "Total payable", value: fmtMoney(r.totalPayable) },
          { table: { caption: "Installments", columns: ["Installment", "Due", "Premium", "Taxes and fees", "Installment fee", "Amount"], rows: r.installments.map((x) => [String(x.n), fmtDate(x.due), fmtMoney(x.premium), fmtMoney(x.taxesFees), fmtMoney(x.fee), fmtMoney(x.amount)]) } },
        ],
      },
      {
        key: "quote", title: "Quote", auto: true,
        rules: (v, s) => (!s.quote ? [["", "Generate a quote to continue"]] : !quoteCurrent(s) ? [["", "The quote is out of date: generate it again"]] : []),
        calc: (v, s, r) => [
          { label: "Total premium", value: fmtMoney(r.totalPremium, true) },
          { label: "Taxes and fees", value: fmtMoney(r.taxes.total) },
          { label: "Total payable", value: fmtMoney(r.totalPayable) },
        ],
      },
    ],
  },
  {
    key: "bind", title: "Review and bind",
    sections: [
      {
        key: "uwQuestions", title: "Underwriting questions",
        fields: UW_QUESTIONS.flatMap(([k, q]) => [
          yesNo(k, q),
          f(`${k}Explain`, "Explain", "textarea", { required: true, showIf: (v) => v[k] === "Yes", labelFor: q }),
        ]),
      },
      {
        key: "referrals", title: "Referrals", auto: true,
        rules: (v, s, r) => {
          const pending = r.referrals.filter((x) => !s.approvals?.[x.id]);
          return pending.length ? [["", `${pending.length} referral${pending.length > 1 ? "s" : ""} awaiting underwriter approval`]] : [];
        },
      },
      {
        key: "forms", title: "Forms",
        fields: [f("terrorism", "Terrorism coverage (TRIA)", "radio", { required: true, options: o("Accept", "Reject") })],
        calc: (v, s, r) => [{ table: { caption: "Forms schedule", columns: ["Form", "Title"], rows: formsFor(s, r) } }],
      },
      {
        key: "subjectivities", title: "Subjectivities",
        fields: [
          f("items", "Subjectivities", "table", {
            rowName: "subjectivity",
            columns: [
              f("description", "Description", "text", { required: true }),
              f("dueDays", "Due within (days)", "number", { required: true, min: 1, max: 90 }),
              f("received", "Received", "checkbox"),
            ],
          }),
        ],
        calc: (v) => [{ label: "Outstanding", value: String((v.items ?? []).filter((x) => !x.received).length) }],
      },
      {
        key: "inspection", title: "Inspection",
        fields: [
          f("contactName", "Inspection contact", "text", { required: true, showIf: (v, s) => inspectionRequired(s) }),
          f("contactPhone", "Contact phone", "text", { required: true, placeholder: "(555) 123-4567", pattern: [/^\(\d{3}\) \d{3}-\d{4}$/, "Contact phone must look like (555) 123-4567"], showIf: (v, s) => inspectionRequired(s) }),
          f("preferredDate", "Preferred inspection date", "date", { required: true, showIf: (v, s) => inspectionRequired(s) }),
        ],
        rules: (v, s) => (inspectionRequired(s) && filled(v.preferredDate) && v.preferredDate < todayIso() ? [["preferredDate", "Preferred inspection date cannot be in the past"]] : []),
        calc: (v, s, r) => [{ label: "Inspection", value: inspectionRequired(s) ? `Required: total insured value ${fmtMoney(r.property.tiv, true)} is over $5,000,000` : "Not required" }],
      },
      {
        key: "producer", title: "Producer",
        fields: [
          f("agency", "Agency name", "text", { required: true }),
          f("agencyCode", "Agency code", "text", { required: true, placeholder: "LM-12345", pattern: [/^LM-\d{5}$/, "Agency code must look like LM-12345"] }),
          f("license", "Producer license number", "text", { required: true }),
          f("licenseState", "License state", "select", { required: true, options: STATES }),
          f("email", "Producer email", "text", { required: true, pattern: [/^[^@\s]+@[^@\s]+\.[^@\s]+$/, "Producer email is not a valid address"] }),
        ],
        rules: (v, s) => (filled(v.licenseState) && primaryState(s) && v.licenseState !== primaryState(s) ? [["licenseState", `Producer must be licensed in the primary rating state (${stateName(primaryState(s))})`]] : []),
      },
      {
        key: "documents", title: "Documents",
        fields: [
          f("application", "Signed application", "checkbox", { required: true }),
          f("lossRuns", "Loss runs for the past 5 years", "checkbox", { required: true, showIf: (v, s) => sec(s, "history").hadLosses === "Yes" || filled(sec(s, "history").priorCarrier) }),
          f("financials", "Financial statements", "checkbox", { required: true, showIf: (v, s, r) => rate(s).property.tiv > 10_000_000 }),
          f("payrollReports", "Payroll reports", "checkbox", { required: true, showIf: (v, s) => wcIncluded(s) }),
          f("subCertificates", "Subcontractor certificates", "checkbox", { required: true, showIf: (v, s) => sec(s, "glHazards").usesSubs === "Yes" }),
        ],
      },
      {
        key: "bindConditions", title: "Bind conditions",
        fields: [
          f("bindDate", "Bind date", "date", { required: true }),
          f("signer", "Signed by", "text", { required: true, help: "Must be one of the owners or officers." }),
          f("accurate", "I confirm the application is complete and accurate", "checkbox", { required: true }),
          f("accepted", "The applicant has reviewed the quote and accepts the premium", "checkbox", { required: true }),
          f("noLosses", "The applicant reports no losses since the quote was generated", "checkbox", { required: true }),
        ],
        rules: (v, s) => {
          const eff = sec(s, "terms").effectiveDate;
          return [
            ...(filled(v.bindDate) && v.bindDate < todayIso() ? [["bindDate", "Bind date cannot be in the past"]] : []),
            ...(filled(v.bindDate) && eff && v.bindDate > eff ? [["bindDate", "Bind date cannot be after the effective date"]] : []),
            ...(filled(v.signer) && !ownersOf(s).some((x) => x.name?.trim().toLowerCase() === v.signer.trim().toLowerCase()) ? [["signer", "Signed by must match an owner or officer on the Ownership tab"]] : []),
          ];
        },
      },
      {
        key: "issue", title: "Issue policy", auto: true,
        rules: (v, s) => (s.policy ? [] : [["", "Bind the policy to finish"]]),
      },
    ],
  },
];

function scheduleSection(key, title, line) {
  return {
    key, title,
    fields: [
      ...SCHEDULE_FACTORS.map(([k, label]) => f(k, label, "percent", { required: true, min: -10, max: 10, default: "0" })),
      f("reason", "Reason for schedule rating", "textarea", { required: true, showIf: (v) => scheduleTotal(v) !== 0 }),
    ],
    rules: (v) => (!brk("schedule-cap-off") && Math.abs(scheduleTotal(v)) > 25 ? [["", `Schedule rating total must be between -25% and +25% (now ${fmtPct(scheduleTotal(v))})`]] : []),
    calc: (v, s, r) => [
      { label: "Schedule rating total", value: fmtPct(scheduleTotal(v)) },
      { label: "Premium after schedule rating", value: fmtMoney(r.scheduled[line], true) },
      ...(Math.abs(scheduleTotal(v)) > 10 ? [{ label: "Authority", value: "Over 10%: needs underwriter approval" }] : []),
    ],
  };
}

const scheduleTotal = (v) => cents(SCHEDULE_FACTORS.reduce((a, [k]) => a + num(v[k]), 0));
const biRequired = (v) => dollars((num(v.netIncome) + num(v.continuingExpenses)) * num(v.coinsurance || "80%") / 100);
const liquorEligible = (s) => rowsOf(s, "glClasses", "classes").some((c) => GL_CLASSES.find((g) => g.code === c.classCode)?.liquor);
const inspectionRequired = (s) => rate(s).property.tiv > 5_000_000;

function formsFor(s, r) {
  const forms = [["IL 00 17", "Common policy conditions"], ["CP 00 10", "Building and personal property coverage form"], ["CP 00 30", "Business income coverage form"], ["CG 00 01", "Commercial general liability coverage form"]];
  if (rowsOf(s, "additionalInsureds", "insureds").length) forms.push(["CG 20 10", "Additional insured – owners, lessees or contractors"]);
  if (rowsOf(s, "additionalInsureds", "insureds").some((x) => x.waiver)) forms.push(["CG 24 04", "Waiver of transfer of rights of recovery"]);
  const e = sec(s, "glEndorsements");
  if (e.hnoa) forms.push(["CG 24 25", "Hired and non-owned auto liability"]);
  if (e.ebl) forms.push(["EB 00 01", "Employee benefits liability"]);
  if (liquorEligible(s) && e.liquor) forms.push(["CG 00 33", "Liquor liability coverage form"]);
  if (r.wc) forms.push(["WC 00 00", "Workers' compensation and employers' liability policy"]);
  if (sec(s, "forms").terrorism === "Reject") forms.push(["IL 09 85", "Disclosure – terrorism coverage rejected"]);
  return forms;
}

// ---------- rating ----------
export function rate(s) {
  const terms = sec(s, "terms");
  const locs = rowsOf(s, "locations", "locations");
  const prot = rowsOf(s, "protection", "protection");
  const locFactor = (i) => {
    const p = prot[i] ?? {};
    return pcFactor(num(p.protectionClass) || 10) * (p.sprinklered ? 0.75 : 1) * (ALARM[p.alarm] ?? 1);
  };
  const buildings = rowsOf(s, "buildings", "buildings");
  const buildingRows = buildings.map((b) => {
    const li = num(b.location) - 1;
    return { limit: num(b.limit), premium: (num(b.limit) / 100) * (CONSTRUCTION[b.construction] ?? 0.45) * locFactor(li) };
  });
  const bppRows = rowsOf(s, "bpp", "bpp").slice(0, locs.length).map((b, i) => {
    const rates = buildings.filter((x) => num(x.location) - 1 === i).map((x) => CONSTRUCTION[x.construction] ?? 0.45);
    const base = rates.length ? Math.max(...rates) : 0.4;
    return { limit: num(b.limit), premium: (num(b.limit) / 100) * base * 1.1 * locFactor(i) * (num(b.stockPct) > 50 ? 1.1 : 1) };
  });
  const bi = sec(s, "businessIncome");
  const biPremium = (num(bi.limit) / 100) * 0.2 * (BI_COINSURANCE[bi.coinsurance] ?? 1) * (BI_WAITING[bi.waitingPeriod] ?? 1) * (1 + (num(bi.extendedDays) / 30) * 0.01);
  const po = sec(s, "propertyOptions");
  const propertyFactor = (DEDUCTIBLE[po.deductible] ?? 1) * (WIND_HAIL[po.windHail] ?? 1) * (PROPERTY_COINSURANCE[po.coinsurance] ?? 1) *
    (po.valuation === "Actual cash value" ? 0.9 : 1) * (1 + num(po.inflationGuard) / 200);
  const buildingTotal = buildingRows.reduce((a, b) => a + b.limit, 0);
  const bppTotal = bppRows.reduce((a, b) => a + b.limit, 0);
  const property = {
    buildingTotal, bppTotal,
    tiv: buildingTotal + bppTotal + num(bi.limit),
    premium: dollars((buildingRows.reduce((a, b) => a + b.premium, 0) + bppRows.reduce((a, b) => a + b.premium, 0) + biPremium) * propertyFactor),
  };

  // General liability
  const classRows = rowsOf(s, "glClasses", "classes").map((c) => {
    const g = GL_CLASSES.find((x) => x.code === c.classCode);
    return { basis: g ? `${BASIS[g.basis]}, ${g.rate} per 1,000` : "no class", premium: cents(g ? (num(c.exposure) / 1000) * g.rate : 0) };
  });
  const base = cents(classRows.reduce((a, r) => a + r.premium, 0));
  const lim = sec(s, "glLimits");
  const occ = lim.occurrence ?? "$1,000,000", agg = lim.aggregate ?? "$2,000,000";
  const limitsFactor = (OCC[occ] ?? 1) * (num(agg) >= 2 * num(occ) ? 1 : 0.95) * (MED[lim.medical ?? "$5,000"] ?? 1);
  const hz = sec(s, "glHazards");
  const subs = hz.usesSubs === "Yes";
  const hazardFactor = 1 + (subs && num(hz.subsPct) > 25 ? 0.1 : 0) + (subs && hz.certificates === "No" ? 0.15 : 0) + (hz.hazmat === "Yes" ? 0.15 : 0) + (hz.heights === "Yes" ? 0.2 : 0);
  const insureds = rowsOf(s, "additionalInsureds", "insureds");
  const insuredCharges = cents(insureds.length * 50 + insureds.filter((x) => x.waiver).length * 0.02 * base);
  const e = sec(s, "glEndorsements");
  const endorsementCharges = cents((e.hnoa ? 150 : 0) + (e.ebl ? Math.max(100, 2 * num(e.eblEmployees)) : 0) + (CYBER[e.cyber] ?? 0) +
    (liquorEligible(s) && e.liquor ? (num(e.liquorSales) / 1000) * 6.5 : 0) + (lim.rentedPremises === "$300,000" ? 75 : 0));
  const liability = { rows: classRows, base, limitsFactor, hazardFactor, insuredCharges, endorsementCharges, premium: dollars(base * limitsFactor * hazardFactor + insuredCharges + endorsementCharges) };

  // Workers' compensation
  let wc = null;
  if (wcIncluded(s)) {
    const officerPayroll = rowsOf(s, "wcOfficers", "officers").slice(0, ownersOf(s).length).filter((x) => x.status === "Included").reduce((a, x) => a + num(x.payroll), 0);
    const clerical = WC_CLASSES.find((c) => c.code === "8810").rate;
    const manual = cents(rowsOf(s, "wcPayroll", "payroll").reduce((a, p) => {
      const c = WC_CLASSES.find((x) => x.code === p.classCode);
      return a + (c ? (num(p.payroll) / 100) * c.rate * (WC_STATE_FACTOR[p.state] ?? 1) : 0);
    }, 0) + (officerPayroll / 100) * clerical * (WC_STATE_FACTOR[primaryState(s)] ?? 1));
    const ex = sec(s, "wcExperience");
    const emod = ex.hasEmod === "Yes" && !brk("emod-ignored") ? num(ex.emod) || 1 : 1;
    const wl = sec(s, "wcLimits");
    const modified = cents(manual * (EL_LIMITS[wl.elLimits] ?? 1) * emod);
    const standard = cents(modified * (1 + (wl.drugFree ? -0.05 : 0) + (wl.safety ? -0.02 : 0) + (wl.blanketWaiver ? 0.03 : 0)));
    const tier = (lo, hi, pct) => Math.max(0, Math.min(standard, hi) - lo) * pct;
    const discount = cents(tier(10_000, 200_000, 0.091) + tier(200_000, 1_750_000, 0.113) + tier(1_750_000, Infinity, 0.12));
    wc = { manual, emod, modified, standard, discount, premium: dollars(standard - discount + 250) };
  }

  // Pricing
  const scheduled = {
    property: dollars(property.premium * (1 + scheduleTotal(sec(s, "scheduleProperty")) / 100)),
    liability: dollars(liability.premium * (1 + scheduleTotal(sec(s, "scheduleLiability")) / 100)),
  };
  const adj = 1 + num(sec(s, "uwAdjustment").adjustment) / 100;
  const lines = {
    property: Math.max(500, dollars(scheduled.property * adj)),
    liability: Math.max(750, dollars(scheduled.liability * adj)),
    wc: wc?.premium ?? 0,
  };
  const totalPremium = lines.property + lines.liability + lines.wc;
  const [taxPct, stampPct] = TAX[primaryState(s)] ?? [0, 0];
  const tf = sec(s, "taxesFees");
  const policyFee = num(tf.policyFee ?? 150);
  const taxable = lines.property + lines.liability + (brk("tax-on-wc") ? lines.wc : 0) + policyFee;
  const taxes = {
    premiumTax: cents((taxable * taxPct) / 100),
    stampingFee: cents(((lines.property + lines.liability) * stampPct) / 100),
    policyFee,
    inspectionFee: property.tiv > 5_000_000 ? 250 : 0,
  };
  taxes.total = cents(taxes.premiumTax + taxes.stampingFee + taxes.policyFee + taxes.inspectionFee);
  const pct = num(sec(s, "commission").pct ?? 15);
  const commission = cents(((lines.property + lines.liability) * pct) / 100 + (lines.wc * Math.min(pct, 10)) / 100);
  const totalPayable = cents(totalPremium + taxes.total);

  // Installments: taxes and fees are due with the first payment; $10 fee on each later one; the last absorbs rounding.
  const pp = sec(s, "paymentPlan");
  const n = PLANS[pp.plan ?? "Pay in full"] ?? 1;
  const downShare = n === 1 ? 1 : n === 10 ? num(pp.downPct ?? 25) / 100 : 1 / n;
  const down = cents(totalPremium * downShare);
  const each = n > 1 ? Math.floor(((totalPremium - down) / (n - 1)) * 100) / 100 : 0;
  const eff = terms.effectiveDate && !Number.isNaN(parseIso(terms.effectiveDate)) ? terms.effectiveDate : todayIso();
  const step = n === 2 ? 6 : n === 4 ? 3 : 1;
  const installments = Array.from({ length: n }, (_, i) => {
    const premium = i === 0 ? down : i === n - 1 && !brk("installment-rounding") ? cents(totalPremium - down - each * (n - 2)) : each;
    const taxesFees = i === 0 ? taxes.total : 0;
    const fee = i === 0 ? 0 : 10;
    return { n: i + 1, due: i === 0 ? eff : addMonths(eff, step * i), premium, taxesFees, fee, amount: cents(premium + taxesFees + fee) };
  });

  // Referrals: anything outside producer authority needs an underwriter.
  const history = sec(s, "history");
  const incurred = history.hadLosses === "Yes" ? (history.losses ?? []).reduce((a, l) => a + num(l.paid) + num(l.reserve), 0) : 0;
  const referrals = [
    ...(incurred > 100_000 && !brk("referral-skip") ? [{ id: "losses", reason: `Losses incurred ${fmtMoney(incurred, true)} exceed $100,000` }] : []),
    ...(property.tiv > 10_000_000 ? [{ id: "tiv", reason: `Total insured value ${fmtMoney(property.tiv, true)} exceeds $10,000,000` }] : []),
    ...(buildings.some((b) => b.construction === "Frame" && num(b.yearBuilt) && num(b.yearBuilt) < 1950) ? [{ id: "old-frame", reason: "Frame building built before 1950" }] : []),
    ...(hz.hazmat === "Yes" || hz.heights === "Yes" ? [{ id: "hazards", reason: "Hazardous materials or work above three stories" }] : []),
    ...(wc && wc.emod > 1.25 ? [{ id: "emod", reason: `Experience modification ${wc.emod} is above 1.25` }] : []),
    ...(Math.abs(scheduleTotal(sec(s, "scheduleProperty"))) > 10 ? [{ id: "schedule-property", reason: "Property schedule rating beyond ±10%" }] : []),
    ...(Math.abs(scheduleTotal(sec(s, "scheduleLiability"))) > 10 ? [{ id: "schedule-liability", reason: "Liability schedule rating beyond ±10%" }] : []),
    ...(UW_QUESTIONS.some(([k]) => sec(s, "uwQuestions")[k] === "Yes") ? [{ id: "uw-questions", reason: "One or more underwriting questions answered Yes" }] : []),
  ];

  return { property, liability, wc, scheduled, lines, totalPremium, taxes, commission, totalPayable, installments, referrals };
}

// Work in integer cents and round half away from zero so equivalent returns reverse charges.
const roundRatio = (amount, divisor) => {
  const rounded = Math.floor((Math.abs(amount) * 2 + divisor) / (2 * divisor));
  return amount < 0 && rounded ? -rounded : rounded;
};

export function calculateEndorsement(s, input, today = todayIso()) {
  const errors = {};
  const { effectiveDate, limits, reason: rawReason } = input ?? {};
  const terms = sec(s, "terms");
  const expiration = expirationDate(terms);
  const date = typeof effectiveDate === "string" ? parseIso(effectiveDate) : NaN;
  if (Number.isNaN(date) || iso(date) !== effectiveDate || effectiveDate < today || effectiveDate < terms.effectiveDate || effectiveDate >= expiration) {
    errors.effectiveDate = "Endorsement effective date must fall within the policy term and not be in the past";
  }
  const reason = typeof rawReason === "string" ? rawReason.trim() : "";
  if (reason.length < 5 || reason.length > 500) errors.reason = "Reason must be 5 to 500 characters";

  const current = rowsOf(s, "buildings", "buildings");
  if (!Array.isArray(limits) || limits.length !== current.length) {
    errors.limits = "Enter a new building limit for each building";
    return { errors };
  }
  const changes = [];
  const buildings = current.map((b, i) => {
    const raw = limits[i];
    const text = typeof raw === "string" ? raw.trim() : "";
    const limit = typeof raw === "number" ? raw : /^\$?(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(text) ? num(text) : NaN;
    if (!Number.isInteger(limit) || limit < 1 || limit > 50_000_000) {
      errors[`limit-${i}`] = "New building limit must be a whole-dollar amount from $1 to $50,000,000";
      return b;
    }
    const oldLimit = num(b.limit);
    if (limit === oldLimit) return b;
    changes.push({ building: i + 1, oldLimit, newLimit: limit });
    return { ...b, limit: String(limit) };
  });
  if (Object.keys(errors).some((key) => key.startsWith("limit-"))) return { errors };
  if (!changes.length) errors.limits = "Change at least one building limit";

  const annualPremium = rate({ ...s, data: { ...s.data, buildings: { ...s.data.buildings, buildings } } }).totalPremium;
  const annualPremiumChange = annualPremium - rate(s).totalPremium;
  if (errors.effectiveDate) return { errors, annualPremiumChange };

  const remainingDays = (parseIso(expiration) - date) / 86_400_000;
  const termDays = (parseIso(expiration) - parseIso(terms.effectiveDate)) / 86_400_000;
  const proratedCents = roundRatio(annualPremiumChange * 100 * remainingDays, termDays);
  const [taxPct, stampPct] = TAX[primaryState(s)] ?? [0, 0];
  const charge = (pct) => roundRatio(proratedCents * Math.round(pct * 1000), 100_000) / 100;
  return {
    errors, buildings,
    endorsement: { effectiveDate, reason, changes, annualPremium, annualPremiumChange, proRataPremium: proratedCents / 100,
      premiumTax: charge(taxPct), stampingFee: charge(stampPct) },
    annualPremiumChange,
  };
}

// ---------- validation and gating ----------
const allSections = () => SCREENS.flatMap((sc) => sc.sections.map((x) => ({ ...x, screen: sc })));
export const sectionByKey = (key) => allSections().find((x) => x.key === key);

export function visibleFields(section, v, s) {
  return (section.fields ?? []).filter((fd) => !fd.showIf || fd.showIf(v, s));
}
export const optionsOf = (fd, s) => (typeof fd.options === "function" ? fd.options(s) : fd.options ?? []);

function fieldError(fd, value, s) {
  const label = fd.labelFor ? `Explanation for "${fd.labelFor}"` : fd.label;
  if (fd.type === "checkbox") return fd.required && !value ? `${label} is required` : null;
  if (fd.type === "checkboxes") return fd.required && !(value ?? []).length ? `Select at least one: ${label}` : null;
  if (!filled(value)) return fd.required ? `${label} is required` : null;
  if (["number", "money", "percent"].includes(fd.type)) {
    if (!isNum(value)) return `${label} must be a number`;
    const n = num(value);
    if (fd.min !== undefined && n < fd.min) return `${label} must be at least ${fd.type === "money" ? fmtMoney(fd.min, true) : fd.type === "percent" ? fmtPct(fd.min) : fd.min}`;
    if (fd.max !== undefined && n > fd.max) return `${label} must be at most ${fd.type === "money" ? fmtMoney(fd.max, true) : fd.type === "percent" ? fmtPct(fd.max) : fd.max}`;
  }
  if (fd.type === "date" && Number.isNaN(parseIso(value))) return `${label} must be a date`;
  if ((fd.type === "select" || fd.type === "radio") && !optionsOf(fd, s).some((x) => x.value === value)) return `${label}: choose one of the options`;
  if (fd.pattern && !fd.pattern[0].test(String(value).trim())) return fd.pattern[1];
  if (fd.minLength && String(value).trim().length < fd.minLength) return `${label} must be at least ${fd.minLength} characters`;
  return null;
}

export function tableRows(fd, v, s) {
  const rows = v[fd.key] ?? [];
  if (!fd.rowsFrom) return rows;
  return fd.rowsFrom(s).map((_, i) => rows[i] ?? {});
}

/** [[path, message]] for a section's current values. */
export function validateSection(section, s, r) {
  const v = sec(s, section.key);
  const errors = [];
  for (const fd of visibleFields(section, v, s)) {
    if (fd.type === "table") {
      const rows = tableRows(fd, v, s);
      if (fd.minRows && rows.length < fd.minRows) errors.push([fd.key, `Add at least one ${fd.rowName}`]);
      const names = fd.rowsFrom?.(s);
      rows.forEach((row, i) => {
        for (const col of fd.columns) {
          if (col.showIf && !col.showIf(row, s)) continue;
          const msg = fieldError(col, row[col.key], s);
          if (msg) errors.push([`${fd.key}.${i}.${col.key}`, `${names ? names[i] : `${cap(fd.rowName)} ${i + 1}`}: ${msg}`]);
        }
      });
    } else {
      const msg = fieldError(fd, v[fd.key], s);
      if (msg) errors.push([fd.key, msg]);
    }
  }
  if (section.rules) errors.push(...section.rules(v, s, r));
  return errors;
}
const cap = (x) => x[0].toUpperCase() + x.slice(1);

/** Stable JSON of everything a quote depends on (screens 1-5). */
export function quoteBasis(s) {
  const keys = SCREENS.filter((sc) => sc.key !== "bind").flatMap((sc) => sc.sections.map((x) => x.key)).filter((k) => k !== "quote");
  return JSON.stringify(keys.map((k) => [k, s.data?.[k] ?? null]), (_, val) => (val && typeof val === "object" && !Array.isArray(val) ? Object.fromEntries(Object.entries(val).sort()) : val));
}
export const quoteCurrent = (s) => !!s.quote && (brk("quote-stale-ignored") || s.quote.basis === quoteBasis(s));

/**
 * Status of every section and screen. A screen opens only when every screen before it is complete
 * (or does not apply); a section is complete once saved with no errors (auto sections: no errors).
 */
export function evaluate(s) {
  const r = rate(s);
  const sections = {};
  const screens = [];
  let open = true;
  for (const sc of SCREENS) {
    const applies = !sc.applies || sc.applies(s);
    let complete = applies;
    for (const x of sc.sections) {
      const errors = applies && !s.policy ? validateSection(x, s, r) : [];
      const saved = x.auto || s.data?.[x.key] !== undefined;
      const done = applies && saved && errors.length === 0;
      sections[x.key] = { applies, saved, complete: done, errors };
      complete &&= done;
    }
    screens.push({ key: sc.key, title: sc.title, applies, accessible: applies && open, complete });
    if (applies && !complete) open = false;
  }
  return { rating: r, sections, screens };
}

/** What blocks binding, if anything. */
export function bindBlockers(s, ev = evaluate(s)) {
  const out = [];
  for (const sc of SCREENS) for (const x of sc.sections) {
    if (x.key === "issue") continue;
    const st = ev.sections[x.key];
    if (st.applies && !st.complete) out.push(`${sc.title} › ${x.title} is not complete`);
  }
  if (!quoteCurrent(s)) out.push("The quote is out of date");
  return out;
}
