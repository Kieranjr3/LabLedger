const state = {
  user: null,
  page: "dashboard",
  assets: [],
  dashboard: null,
  findings: [],
  labStatus: { completed: false, completed_at: null },
  walkthroughActive: false,
  walkthroughStartedAt: null,
  filters: { q: "", severity: "", status: "", asset_id: "" },
  searchTimer: null,
};

const authScreen = document.querySelector("#auth-screen");
const authContent = document.querySelector("#auth-content");
const appShell = document.querySelector("#app-shell");
const pageContent = document.querySelector("#main-content");
const dialog = document.querySelector("#app-dialog");
const dialogContent = document.querySelector("#dialog-content");
const toastRegion = document.querySelector("#toast-region");
const SEVERITIES = ["Critical", "High", "Medium", "Low", "Info"];
const STATUSES = ["Open", "In Progress", "Resolved"];
const ASSET_TYPES = ["Lab machine", "Web application", "CTF target", "Network service", "Other"];
const ENVIRONMENTS = ["Home lab", "Isolated VM", "Hosted CTF", "Local container", "Other"];

class ApiError extends Error {
  constructor(status, payload) {
    super(typeof payload?.detail === "string" ? payload.detail : "Please check the information and try again.");
    this.status = status;
    this.payload = payload;
  }
}

async function api(path, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  const headers = { Accept: "application/json", ...(options.headers || {}) };
  const request = { ...options, method, headers, credentials: "same-origin" };
  if (options.body && typeof options.body !== "string") {
    headers["Content-Type"] = "application/json";
    request.body = JSON.stringify(options.body);
  }
  if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) headers["X-LabLedger-Request"] = "1";
  let response;
  try {
    response = await fetch(path, request);
  } catch {
    throw new Error("Could not reach LabLedger. Check that the app is running and try again.");
  }
  const payload = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, payload);
  return payload;
}

function element(tag, className = "", text = null) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (text !== null) item.textContent = text;
  return item;
}

function button(text, className, onClick, ariaLabel = "") {
  const item = element("button", className, text);
  item.type = "button";
  if (ariaLabel) item.setAttribute("aria-label", ariaLabel);
  item.addEventListener("click", onClick);
  return item;
}

function makeField(labelText, control, hint = "") {
  const wrap = element("div", "field");
  const label = element("label", "field-label", labelText);
  label.htmlFor = control.id;
  wrap.append(label, control);
  if (hint) wrap.append(element("span", "field-hint", hint));
  const error = element("span", "field-error");
  error.dataset.errorFor = control.name;
  error.setAttribute("aria-live", "polite");
  wrap.append(error);
  return wrap;
}

let fieldSequence = 0;
function textInput(name, label, { type = "text", value = "", placeholder = "", required = false, maxLength, minLength, autocomplete, hint = "" } = {}) {
  const control = document.createElement("input");
  control.type = type;
  control.name = name;
  control.id = `field-${++fieldSequence}`;
  control.value = value || "";
  control.placeholder = placeholder;
  control.required = required;
  if (maxLength) control.maxLength = maxLength;
  if (minLength) control.minLength = minLength;
  if (autocomplete) control.autocomplete = autocomplete;
  return makeField(label, control, hint);
}

function textArea(name, label, { value = "", placeholder = "", required = false, maxLength, tall = false, hint = "" } = {}) {
  const control = document.createElement("textarea");
  control.name = name;
  control.id = `field-${++fieldSequence}`;
  control.value = value || "";
  control.placeholder = placeholder;
  control.required = required;
  control.maxLength = maxLength || 10000;
  if (tall) control.classList.add("tall");
  return makeField(label, control, hint);
}

function selectField(name, label, choices, value = "", placeholder = "Select an option") {
  const control = document.createElement("select");
  control.name = name;
  control.id = `field-${++fieldSequence}`;
  control.required = true;
  const first = element("option", "", placeholder);
  first.value = "";
  first.disabled = true;
  first.selected = !value;
  control.append(first);
  choices.forEach((choice) => {
    const option = element("option", "", choice);
    option.value = choice;
    option.selected = choice === value;
    control.append(option);
  });
  return makeField(label, control);
}

function setFormErrors(form, payload) {
  const errors = payload?.detail;
  if (Array.isArray(errors)) {
    errors.forEach((error) => {
      const name = error.loc?.at(-1);
      const target = [...form.querySelectorAll("[data-error-for]")].find((item) => item.dataset.errorFor === name);
      if (target) target.textContent = error.msg?.replace(/^Value error, /, "") || "Check this value.";
    });
  }
  let alert = form.querySelector(".form-alert");
  const message = typeof errors === "string" ? errors : "Some fields need your attention. Check the highlighted inputs and try again.";
  if (!alert) {
    alert = element("div", "form-alert");
    alert.setAttribute("role", "alert");
    form.prepend(alert);
  }
  alert.textContent = message;
}

function clearFormErrors(form) {
  form.querySelectorAll(".field-error").forEach((item) => { item.textContent = ""; });
  form.querySelector(".form-alert")?.remove();
}

function setBusy(buttonNode, busy, label) {
  buttonNode.disabled = busy;
  buttonNode.classList.toggle("is-loading", busy);
  if (busy) {
    buttonNode.dataset.originalLabel = buttonNode.textContent;
    buttonNode.textContent = label;
  } else if (buttonNode.dataset.originalLabel) {
    buttonNode.textContent = buttonNode.dataset.originalLabel;
    delete buttonNode.dataset.originalLabel;
  }
}

function renderAuth(mode = "login", message = "") {
  authScreen.hidden = false;
  appShell.hidden = true;
  authContent.replaceChildren();

  const intro = element("section", "auth-intro");
  intro.append(element("span", "eyebrow", "YOUR SECURITY WORKSPACE"));
  const headline = element("h1");
  headline.append(document.createTextNode("Findings worth "), element("em", "", "remembering"), document.createTextNode("."));
  intro.append(headline, element("p", "", "Keep your authorized lab and CTF discoveries organized, from first observation to a fix you can verify."));
  const features = element("ul", "feature-list");
  ["A tidy home for assets and findings", "See severity and status at a glance", "Your notes stay in your own workspace"].forEach((label) => {
    const item = element("li");
    item.append(element("span", "feature-check", "✓"), document.createTextNode(label));
    features.append(item);
  });
  intro.append(features);

  const card = element("section", "auth-card");
  const registering = mode === "register";
  card.append(element("h2", "", registering ? "Create your workspace" : "Welcome back"));
  card.append(element("p", "", registering ? "Start a private log for your lab work." : "Sign in to pick up where you left off."));
  const form = element("form", "form-stack");
  form.noValidate = false;
  if (message) {
    const alert = element("div", "form-alert", message);
    alert.setAttribute("role", "alert");
    form.append(alert);
  }
  form.append(textInput("email", "Email address", { type: "email", required: true, maxLength: 254, autocomplete: "email", placeholder: "you@example.com" }));
  form.append(textInput("password", "Password", { type: "password", required: true, minLength: registering ? 12 : 1, maxLength: 128, autocomplete: registering ? "new-password" : "current-password", placeholder: registering ? "At least 12 characters" : "Your password", hint: registering ? "Use 12–128 characters. A passphrase works well." : "" }));
  const submit = element("button", "primary-button wide-button");
  submit.type = "submit";
  submit.append(document.createTextNode(registering ? "Create account " : "Sign in "), element("span", "button-arrow", "→"));
  form.append(submit);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearFormErrors(form);
    if (!form.reportValidity()) return;
    const values = new FormData(form);
    setBusy(submit, true, registering ? "Creating workspace…" : "Signing in…");
    try {
      await api(`/api/auth/${registering ? "register" : "login"}`, {
        method: "POST",
        body: { email: values.get("email"), password: values.get("password") },
      });
      await boot();
    } catch (error) {
      if (error.status === 409 && registering) setFormErrors(form, { detail: "An account with that email already exists. Try signing in instead." });
      else if (error.status === 422) setFormErrors(form, error.payload);
      else setFormErrors(form, { detail: error.message || "Could not sign in. Please try again." });
    } finally {
      setBusy(submit, false);
    }
  });
  const switchLine = element("p", "auth-switch");
  switchLine.append(document.createTextNode(registering ? "Already have an account? " : "New to LabLedger? "));
  switchLine.append(button(registering ? "Sign in" : "Create an account", "text-button", () => renderAuth(registering ? "login" : "register")));
  card.append(form, switchLine);
  const assurance = element("div", "auth-assurance");
  assurance.append(element("span", "online-dot"), document.createTextNode(" Private account · Passwords are securely hashed"));
  card.append(assurance);
  authContent.append(intro, card);
}

function showToast(message, error = false) {
  const toast = element("div", `toast${error ? " error" : ""}`, message);
  toastRegion.append(toast);
  window.setTimeout(() => toast.remove(), 4200);
}

function showWorkspace() {
  authScreen.hidden = true;
  appShell.hidden = false;
  const email = state.user.email;
  document.querySelector("#user-email").textContent = email;
  document.querySelector("#user-avatar").textContent = email.slice(0, 1).toUpperCase();
  document.querySelectorAll("[data-page]").forEach((item) => {
    const active = item.dataset.page === state.page || (["lab", "walkthrough"].includes(state.page) && item.dataset.page === "labs");
    item.classList.toggle("active", active);
    item.setAttribute("aria-current", active ? "page" : "false");
  });
  document.querySelector("#current-page-label").textContent = ({ dashboard: "Overview", findings: "Findings", assets: "Assets", labs: "Labs", lab: "The Forgotten Backup", walkthrough: "Walkthrough session" })[state.page];
  document.querySelector("#finding-nav-count").textContent = state.dashboard?.total_findings ?? "0";
  document.querySelector("#asset-nav-count").textContent = state.dashboard?.total_assets ?? "0";
}

async function loadAssets() {
  state.assets = await api("/api/assets");
}

async function loadDashboard() {
  state.dashboard = await api("/api/dashboard");
}

async function loadLabStatus() {
  state.labStatus = await api("/api/labs/easy-red-team/status");
}

async function loadFindings() {
  const params = new URLSearchParams();
  if (state.filters.q.trim()) params.set("q", state.filters.q.trim());
  if (state.filters.severity) params.set("severity", state.filters.severity);
  if (state.filters.status) params.set("status", state.filters.status);
  if (state.filters.asset_id) params.set("asset_id", state.filters.asset_id);
  const suffix = params.size ? `?${params.toString()}` : "";
  state.findings = await api(`/api/findings${suffix}`);
}

async function refreshPage() {
  try {
    if (state.page === "dashboard") await Promise.all([loadAssets(), loadDashboard()]);
    else if (state.page === "findings") await Promise.all([loadAssets(), loadDashboard(), loadFindings()]);
    else if (["labs", "lab", "walkthrough"].includes(state.page)) await Promise.all([loadAssets(), loadDashboard(), loadLabStatus()]);
    else await Promise.all([loadAssets(), loadDashboard()]);
    showWorkspace();
    renderPage();
  } catch (error) {
    if (error.status === 401) {
      state.user = null;
      renderAuth("login", "Your session has expired. Sign in again to continue.");
    } else showToast(error.message, true);
  }
}

async function boot() {
  try {
    const response = await api("/api/auth/me");
    state.user = response.user;
    restoreWalkthroughSession();
    await refreshPage();
  } catch {
    state.user = null;
    renderAuth("login");
  }
}

function formatDate(value, withTime = false) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return "—";
  return new Intl.DateTimeFormat(undefined, withTime
    ? { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }
    : { month: "short", day: "numeric", year: "numeric" }).format(date);
}

function slug(value) {
  return value.toLowerCase().replaceAll(" ", "-");
}

function badge(text, kind) {
  const className = kind === "severity" ? `severity-badge sev-${slug(text)}` : `status-badge status-${text === "In Progress" ? "progress" : slug(text)}`;
  return element("span", className, text);
}

function pageHeading(title, description, actionText, action) {
  const header = element("div", "page-heading");
  const titleBlock = element("div");
  titleBlock.append(element("h1", "", title), element("p", "", description));
  header.append(titleBlock);
  if (actionText) {
    const actions = element("div", "heading-actions");
    actions.append(button(actionText, "primary-button", action));
    header.append(actions);
  }
  return header;
}

function emptyState(kicker, title, description, actionText = "", action = () => {}) {
  const block = element("section", "empty-state");
  block.append(element("div", "empty-symbol", "↗"), element("span", "empty-kicker", kicker), element("h3", "", title), element("p", "", description));
  if (actionText) block.append(button(`${actionText}  →`, "secondary-button", action));
  return block;
}

function metricCard(label, number, foot, extra = "", mark = "◌") {
  const card = element("article", `metric-card ${extra}`);
  card.append(element("div", "stat-label", label));
  const row = element("div", "stat-row");
  row.append(element("strong", "stat-number", String(number)), element("span", "metric-mark", mark));
  card.append(row, element("div", "stat-foot", foot));
  return card;
}

function dashboardFindingRow(finding) {
  const row = element("div", "finding-row");
  row.tabIndex = 0;
  row.setAttribute("role", "button");
  row.setAttribute("aria-label", `View finding: ${finding.title}`);
  const main = element("div", "finding-main");
  main.append(element("span", "finding-title", finding.title), element("span", "finding-meta", finding.asset_name));
  row.append(main, badge(finding.severity, "severity"), badge(finding.status, "status"), element("span", "row-date", formatDate(finding.updated_at)));
  row.addEventListener("click", () => openFinding(finding.id));
  row.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openFinding(finding.id); }
  });
  return row;
}

function renderDashboard() {
  const data = state.dashboard;
  pageContent.replaceChildren();
  pageContent.append(pageHeading("Overview", "A quick read on the work in your lab notebook.", "＋  New finding", () => openFindingForm()));
  const cards = element("section", "metric-grid");
  cards.setAttribute("aria-label", "Workspace totals");
  const criticalCount = data.severity_counts.Critical;
  cards.append(
    metricCard("TOTAL FINDINGS", data.total_findings, "Across your recorded lab work", "green", "▤"),
    metricCard("NEEDS ATTENTION", data.open_findings, "Open or currently in progress", "", "◷"),
    metricCard("CRITICAL", criticalCount, criticalCount ? "Review these findings first" : "No critical findings recorded", criticalCount ? "critical" : "", "⬡"),
    metricCard("TRACKED ASSETS", data.total_assets, "Machines, apps & CTF targets", "", "◈"),
  );
  pageContent.append(cards);

  const summaries = element("section", "dashboard-grid");
  const severityPanel = element("article", "panel");
  const severityHead = element("div", "panel-heading");
  const severityTitle = element("div");
  severityTitle.append(element("h2", "", "Severity breakdown"), element("p", "", "Findings grouped by impact"));
  severityHead.append(severityTitle);
  severityPanel.append(severityHead);
  const severityList = element("div", "severity-list");
  const colors = { Critical: "#ff727b", High: "#ffad62", Medium: "#e9d76c", Low: "#61c2e3", Info: "#94a8b0" };
  SEVERITIES.forEach((severity) => {
    const count = data.severity_counts[severity];
    const line = element("div", "severity-line");
    line.append(element("span", "sev-name", severity));
    const track = element("div", "severity-track");
    const fill = element("div", "severity-fill");
    fill.style.width = `${data.total_findings ? Math.max((count / data.total_findings) * 100, count ? 4 : 0) : 0}%`;
    fill.style.backgroundColor = colors[severity];
    track.append(fill);
    line.append(track, element("span", "severity-value", String(count)));
    severityList.append(line);
  });
  severityPanel.append(severityList);

  const statusPanel = element("article", "panel");
  const statusHead = element("div", "panel-heading");
  const statusTitle = element("div");
  statusTitle.append(element("h2", "", "Status overview"), element("p", "", "Where each finding stands"));
  statusHead.append(statusTitle);
  statusPanel.append(statusHead);
  const statusList = element("div", "status-summary");
  STATUSES.forEach((status) => {
    const row = element("div", "status-row");
    row.append(element("span", `status-indicator${status === "In Progress" ? " progress" : status === "Resolved" ? " resolved" : ""}`), element("span", "status-label", status), element("strong", "status-count", String(data.status_counts[status])));
    statusList.append(row);
  });
  statusPanel.append(statusList);
  summaries.append(severityPanel, statusPanel);
  pageContent.append(summaries);

  const recentPanel = element("section", "panel recent-panel");
  const recentHead = element("div", "panel-heading");
  const recentTitle = element("div");
  recentTitle.append(element("h2", "", "Recently updated"), element("p", "", "The latest notes from your workspace"));
  recentHead.append(recentTitle, button("View all →", "panel-link", () => navigate("findings")));
  recentPanel.append(recentHead);
  const recentList = element("div", "finding-list");
  if (data.recent_findings.length) data.recent_findings.forEach((finding) => recentList.append(dashboardFindingRow(finding)));
  else recentList.append(emptyState("A FRESH START", "Your notebook is ready", "Add an authorized lab asset, then record a finding to see your progress here.", state.assets.length ? "Add your first finding" : "Add your first asset", () => state.assets.length ? openFindingForm() : openAssetForm()));
  recentPanel.append(recentList);
  pageContent.append(recentPanel);
}

function filterSelect(label, value, values, onChange) {
  const select = document.createElement("select");
  select.className = "filter-select";
  select.setAttribute("aria-label", label);
  const first = element("option", "", `All ${label.toLowerCase()}`);
  first.value = "";
  select.append(first);
  values.forEach(({ value: choice, label: choiceLabel }) => {
    const option = element("option", "", choiceLabel);
    option.value = choice;
    option.selected = choice === value;
    select.append(option);
  });
  select.value = value;
  select.addEventListener("change", onChange);
  return select;
}

function findingItem(finding) {
  const row = element("article", "finding-item");
  const main = element("div", "finding-main");
  main.append(button(finding.title, "text-button finding-title", () => openFinding(finding.id), `View ${finding.title}`), element("span", "finding-meta", `Updated ${formatDate(finding.updated_at)}`));
  const actions = element("div", "item-actions");
  actions.append(button("↗", "small-action", () => openFinding(finding.id), `View ${finding.title}`));
  actions.append(button("✎", "small-action", () => openFindingForm(finding), `Edit ${finding.title}`));
  actions.append(button("×", "small-action delete", () => deleteFinding(finding), `Delete ${finding.title}`));
  row.append(main, badge(finding.severity, "severity"), badge(finding.status, "status"), element("span", "item-asset", finding.asset_name), element("span", "item-date", formatDate(finding.updated_at)), actions);
  return row;
}

function renderFindings() {
  pageContent.replaceChildren();
  pageContent.append(pageHeading("Findings", "Search, sort through, and update your lab notes.", "＋  New finding", () => openFindingForm()));
  const toolbar = element("section", "toolbar");
  const searchWrap = element("label", "toolbar-search");
  searchWrap.append(element("span", "search-icon", "⌕"));
  const search = document.createElement("input");
  search.type = "search";
  search.placeholder = "Search findings or assets…";
  search.value = state.filters.q;
  search.setAttribute("aria-label", "Search findings or assets");
  search.addEventListener("input", () => {
    state.filters.q = search.value;
    window.clearTimeout(state.searchTimer);
    state.searchTimer = window.setTimeout(() => refreshPage(), 250);
  });
  searchWrap.append(search);
  toolbar.append(searchWrap);
  toolbar.append(filterSelect("severity", state.filters.severity, SEVERITIES.map((value) => ({ value, label: value })), (event) => { state.filters.severity = event.target.value; refreshPage(); }));
  toolbar.append(filterSelect("status", state.filters.status, STATUSES.map((value) => ({ value, label: value })), (event) => { state.filters.status = event.target.value; refreshPage(); }));
  toolbar.append(filterSelect("asset", state.filters.asset_id, state.assets.map((asset) => ({ value: String(asset.id), label: asset.name })), (event) => { state.filters.asset_id = event.target.value; refreshPage(); }));
  toolbar.append(element("span", "results-count", `${state.findings.length} ${state.findings.length === 1 ? "RESULT" : "RESULTS"}`));
  const exportButton = button("↓  Export CSV", "secondary-button export-button", exportVisibleFindings, "Export the visible findings as a CSV file");
  exportButton.disabled = state.findings.length === 0;
  toolbar.append(exportButton);
  pageContent.append(toolbar);

  const panel = element("section", "panel list-panel");
  panel.setAttribute("aria-label", "Findings list");
  if (!state.findings.length) {
    const hasFilters = Object.values(state.filters).some(Boolean);
    panel.append(emptyState(hasFilters ? "NO MATCHES" : "YOUR NOTEBOOK", hasFilters ? "No findings match these filters" : "Nothing recorded yet", hasFilters ? "Try another search or clear a filter to see more findings." : "Capture a finding from an authorized lab or CTF to start building your history.", hasFilters ? "Clear filters" : (state.assets.length ? "Add your first finding" : "Add an asset first"), () => {
      if (hasFilters) { state.filters = { q: "", severity: "", status: "", asset_id: "" }; refreshPage(); }
      else if (state.assets.length) openFindingForm(); else openAssetForm();
    }));
  } else {
    const head = element("div", "list-head");
    ["Finding", "Severity", "Status", "Asset", "Updated"].forEach((label) => head.append(element("span", "", label)));
    panel.append(head);
    state.findings.forEach((finding) => panel.append(findingItem(finding)));
  }
  pageContent.append(panel);
}

function exportVisibleFindings() {
  if (!state.findings.length) return;
  const columns = [
    ["ID", (item) => item.id],
    ["Title", (item) => item.title],
    ["Severity", (item) => item.severity],
    ["Status", (item) => item.status],
    ["Asset", (item) => item.asset_name],
    ["Description", (item) => item.description],
    ["Evidence notes", (item) => item.evidence_notes],
    ["Remediation notes", (item) => item.remediation_notes],
    ["Created at (UTC)", (item) => item.created_at],
    ["Updated at (UTC)", (item) => item.updated_at],
  ];
  const cell = (value) => {
    let text = String(value ?? "");
    if (/^[\u0000-\u0020]*[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
  };
  const csv = [
    columns.map(([label]) => cell(label)).join(","),
    ...state.findings.map((finding) => columns.map(([, getValue]) => cell(getValue(finding))).join(",")),
  ].join("\r\n");
  const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = element("a");
  link.href = url;
  link.download = `labledger-findings-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(`Exported ${state.findings.length} ${state.findings.length === 1 ? "finding" : "findings"}.`);
}

function assetCard(asset) {
  const card = element("article", "asset-card");
  const head = element("div", "asset-card-head");
  head.append(element("span", "asset-symbol", asset.asset_type === "Web application" ? "⌘" : asset.asset_type === "CTF target" ? "⚑" : "◈"));
  const menu = element("div", "asset-menu");
  menu.append(button("✎", "small-action", () => openAssetForm(asset), `Edit ${asset.name}`), button("×", "small-action delete", () => deleteAsset(asset), `Delete ${asset.name}`));
  head.append(menu);
  card.append(head, element("h2", "", asset.name), element("div", "asset-kind", asset.asset_type));
  card.append(element("p", "asset-notes", asset.notes || "No notes added yet."));
  const footer = element("div", "asset-card-footer");
  footer.append(element("span", "asset-env", asset.environment), element("span", "asset-count", `${asset.finding_count} ${asset.finding_count === 1 ? "finding" : "findings"}`));
  card.append(footer);
  return card;
}

function walkthroughStorageKey() {
  return `labledger-walkthrough-${state.user?.id || "guest"}`;
}

function restoreWalkthroughSession() {
  state.walkthroughActive = false;
  state.walkthroughStartedAt = null;
  if (!state.user) return;
  try {
    const saved = JSON.parse(sessionStorage.getItem(walkthroughStorageKey()) || "null");
    if (saved?.lab === "easy-red-team-forgotten-backup-v1" && Number.isFinite(Date.parse(saved.startedAt))) {
      state.walkthroughActive = true;
      state.walkthroughStartedAt = saved.startedAt;
    }
  } catch {
    // The session can still run in memory when browser storage is unavailable.
  }
}

function startWalkthrough() {
  if (!state.walkthroughActive) {
    state.walkthroughActive = true;
    state.walkthroughStartedAt = new Date().toISOString();
    try {
      sessionStorage.setItem(walkthroughStorageKey(), JSON.stringify({
        lab: "easy-red-team-forgotten-backup-v1",
        startedAt: state.walkthroughStartedAt,
      }));
    } catch {
      // Continue without browser persistence if storage is unavailable.
    }
  }
  state.page = "walkthrough";
  refreshPage();
  pageContent.focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function endWalkthrough() {
  try { sessionStorage.removeItem(walkthroughStorageKey()); } catch { /* Continue without browser storage. */ }
  state.walkthroughActive = false;
  state.walkthroughStartedAt = null;
  state.page = "lab";
  refreshPage();
  pageContent.focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function challengeSolvedBanner() {
  const celebration = element("section", "congrats-banner");
  celebration.setAttribute("role", "status");
  celebration.setAttribute("aria-live", "polite");
  celebration.append(element("span", "congrats-mark", "✓"));
  const congratsText = element("div");
  congratsText.append(element("h2", "", "Challenge cleared!"), element("p", "", "Flag accepted. Your solve is saved to this account."));
  celebration.append(congratsText);
  return celebration;
}

function renderAssets() {
  pageContent.replaceChildren();
  pageContent.append(pageHeading("Assets", "A scoped inventory of the lab machines and CTF targets you work with.", "＋  Add asset", () => openAssetForm()));
  if (!state.assets.length) {
    const panel = element("section", "panel");
    panel.append(emptyState("YOUR LAB INVENTORY", "Add your first asset", "Give each machine or target a clear name and environment. Findings can then be linked back to it.", "Add an asset", () => openAssetForm()));
    pageContent.append(panel);
    return;
  }
  const note = element("p", "section-note", `${state.assets.length} ${state.assets.length === 1 ? "asset" : "assets"} in your workspace. Assets with findings must be cleared before deletion.`);
  const grid = element("section", "assets-grid");
  grid.setAttribute("aria-label", "Your assets");
  state.assets.forEach((asset) => grid.append(assetCard(asset)));
  pageContent.append(note, grid);
}

function renderLabs() {
  pageContent.replaceChildren();
  pageContent.append(pageHeading("Labs", "Choose a scoped exercise. Walkthrough sessions are separate from the lab catalog."));
  if (state.labStatus.completed) pageContent.append(challengeSolvedBanner());

  const card = element("article", "panel lab-catalog-card");
  const cardHead = element("div", "lab-catalog-head");
  cardHead.append(element("span", "lab-icon", "⌁"));
  const tags = element("div", "lab-tags");
  tags.append(element("span", "lab-tag", "WEB"), element("span", "lab-tag easy", "EASY"), element("span", "lab-tag points", "100 PTS"), element("span", `lab-tag${state.labStatus.completed ? " solved" : ""}`, state.labStatus.completed ? "SOLVED" : "OFFLINE"));
  cardHead.append(tags);
  card.append(cardHead, element("p", "lab-eyebrow", "RED TEAM PRACTICE · CHALLENGE 001"), element("h2", "", "The Forgotten Backup"));
  card.append(element("p", "lab-summary", "Review fictional deployment notes and web logs. Trace a misplaced backup, assess the evidence, and submit the flag."));
  const scope = element("div", "lab-scope");
  scope.append(element("span", "online-dot"), element("span", "", "Fictional artifacts only · No network access · No real credentials"));
  card.append(scope);
  const actions = element("div", "lab-catalog-actions");
  const open = button("Open lab  →", "primary-button", openLab);
  actions.append(open);
  card.append(actions);
  pageContent.append(card);

  const note = element("p", "lab-catalog-note", "Open a challenge to submit a flag or launch its separate walkthrough session.");
  pageContent.append(note);
}

function openLab() {
  state.page = "lab";
  refreshPage();
  pageContent.focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function renderFlagSubmissionPanel() {
  const submitPanel = element("section", "panel lab-submit-panel");
  const submitCopy = element("div", "lab-submit-copy");
  submitCopy.append(element("span", "lab-section-kicker", "FLAG SUBMISSION"), element("h3", "", state.labStatus.completed ? "Challenge solved" : "Found the flag?"));
  submitCopy.append(element("p", "", state.labStatus.completed ? `Accepted${state.labStatus.completed_at ? ` · ${formatDate(state.labStatus.completed_at, true)}` : ""}. Your completion is saved to your account.` : "Enter the flag from the evidence bundle to check your answer and save your completion."));
  const flagForm = element("form", "lab-flag-form");
  const flagLabel = element("label", "field-label", "FLAG VALUE");
  const flagInput = document.createElement("input");
  flagInput.type = "text";
  flagInput.name = "flag";
  flagInput.className = "lab-flag-input";
  flagInput.id = "lab-flag-input";
  flagInput.required = true;
  flagInput.maxLength = 128;
  flagInput.pattern = "FLAG\\{[A-Za-z0-9_-]{1,120}\\}";
  flagInput.title = "Use the format FLAG{your_answer_here} with letters, numbers, underscores, or hyphens.";
  flagInput.autocomplete = "off";
  flagInput.autocapitalize = "off";
  flagInput.spellcheck = false;
  flagInput.placeholder = "FLAG{...}";
  flagInput.setAttribute("aria-describedby", "lab-flag-format lab-flag-feedback");
  flagLabel.htmlFor = flagInput.id;
  const feedback = element("p", `lab-flag-feedback${state.labStatus.completed ? " accepted" : ""}`, state.labStatus.completed ? "Flag accepted." : "");
  feedback.id = "lab-flag-feedback";
  feedback.setAttribute("role", "status");
  feedback.setAttribute("aria-live", "polite");
  const flagFormat = element("span", "lab-flag-format", "Format: FLAG{...} · surrounding spaces are ignored");
  flagFormat.id = "lab-flag-format";
  const submitFlag = element("button", "primary-button lab-submit-button", state.labStatus.completed ? "✓  Solved" : "Submit flag");
  submitFlag.type = "submit";
  submitFlag.disabled = state.labStatus.completed;
  flagInput.disabled = state.labStatus.completed;
  flagForm.append(flagLabel, flagInput, submitFlag, flagFormat, feedback);
  flagForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    flagInput.value = flagInput.value.trim();
    if (!flagForm.reportValidity()) return;
    feedback.textContent = "Checking flag…";
    feedback.className = "lab-flag-feedback";
    submitFlag.disabled = true;
    try {
      const result = await api("/api/labs/easy-red-team/submit", { method: "POST", body: { flag: flagInput.value } });
      if (!result.correct) {
        feedback.textContent = "That flag does not match. Check the evidence and try again.";
        feedback.classList.add("incorrect");
        submitFlag.disabled = false;
        flagInput.focus();
        return;
      }
      state.labStatus = { completed: true, completed_at: result.completed_at };
      await refreshPage();
      showCongratulations();
      showToast("Flag accepted. Challenge solved.");
    } catch (error) {
      feedback.textContent = error.message || "Could not check the flag. Try again.";
      feedback.classList.add("incorrect");
      submitFlag.disabled = false;
    }
  });
  submitPanel.append(submitCopy, flagForm);
  return submitPanel;
}

function renderLab() {
  pageContent.replaceChildren();
  const labAssetName = "Northstar Portal (offline simulation)";
  const existingAsset = state.assets.find((asset) => asset.name === labAssetName);
  if (state.labStatus.completed) pageContent.append(challengeSolvedBanner());
  pageContent.append(pageHeading("The Forgotten Backup", "Challenge 001 · Web · Easy · 100 points", "←  Back to labs", () => navigate("labs")));

  const hero = element("section", "lab-hero");
  const heroTop = element("div", "lab-hero-top");
  heroTop.append(element("span", "lab-icon", "⌁"));
  const tags = element("div", "lab-tags");
  tags.append(element("span", "lab-tag", "WEB"), element("span", "lab-tag easy", "EASY"), element("span", "lab-tag points", "100 PTS"), element("span", `lab-tag${state.labStatus.completed ? " solved" : ""}`, state.labStatus.completed ? "SOLVED" : "OFFLINE"));
  heroTop.append(tags);
  hero.append(heroTop, element("p", "lab-eyebrow", "RED TEAM PRACTICE · CHALLENGE 001"), element("h2", "", "Northstar Portal"));
  hero.append(element("p", "lab-summary", "Review fictional deployment notes and web logs. Trace a misplaced backup, assess the evidence, and submit the flag."));
  const scope = element("div", "lab-scope");
  scope.append(element("span", "online-dot"), element("span", "", "Fictional artifacts only · No network access · No real credentials"));
  hero.append(scope);
  const downloadLink = element("a", "secondary-button lab-download", "↓  Download challenge pack");
  downloadLink.href = "/api/labs/easy-red-team/download";
  downloadLink.download = "labledger-forgotten-backup.zip";
  downloadLink.setAttribute("aria-label", "Download the Forgotten Backup player brief and evidence as a ZIP");
  const heroActions = element("div", "lab-hero-actions");
  heroActions.append(downloadLink, element("span", "lab-download-note", "PLAYER BRIEF + EVIDENCE"));
  hero.append(heroActions);
  pageContent.append(hero);

  const brief = element("section", "panel lab-open-brief");
  brief.append(element("span", "lab-section-kicker", "THE BRIEF"), element("h3", "", "Your authorized scope"));
  brief.append(element("p", "lab-copy", "The supplied evidence bundle is the entire scope for this exercise. Follow the deployment clue to the simulated web log, inspect the backup configuration, and report only what the evidence supports."));
  brief.append(element("div", "lab-callout", "This offline simulation makes no network connections. Its credential value is a training placeholder, not a real secret."));
  pageContent.append(brief, renderFlagSubmissionPanel());

  const actions = element("section", "panel lab-next-steps");
  const walkCopy = element("div");
  walkCopy.append(element("span", "lab-section-kicker", "NEED GUIDANCE?"), element("h3", "", "Open a separate walkthrough"), element("p", "", "Step-by-step prompts and hints are in the walkthrough session. Submit your flag here on the lab page."));
  const walkActions = element("div", "lab-report-actions");
  walkActions.append(button(state.walkthroughActive ? "Resume walkthrough  →" : "Start walkthrough  →", "primary-button", startWalkthrough));
  actions.append(walkCopy, walkActions);
  pageContent.append(actions);

  const report = element("section", "panel lab-report");
  const reportText = element("div");
  reportText.append(element("span", "lab-section-kicker", "TAKE IT INTO YOUR NOTEBOOK"), element("h3", "", "Record the exercise in LabLedger"), element("p", "", "Create the lab asset and start a draft finding with suggested evidence notes."));
  const reportActions = element("div", "lab-report-actions");
  reportActions.append(button(existingAsset ? "＋  Suggested finding" : "＋  Create lab asset", "primary-button", () => {
    if (!existingAsset) {
      openAssetForm({ name: labAssetName, asset_type: "CTF target", environment: "Home lab", notes: "Offline, fictional evidence review. No network target or real credentials. Exercise: The Forgotten Backup." });
      return;
    }
    openFindingForm({
      title: "Public backup exposes configuration data",
      severity: "High",
      status: "Open",
      asset_id: existingAsset.id,
      description: "In this offline exercise, the simulated access log records a successful request for a backup archive under a public assets path. The archive contains configuration data. The included credential value is clearly marked as a training placeholder, so this evidence does not show a real credential was exposed.",
      evidence_notes: "Fictional evidence: evidence/app/access.log records status 200 for /assets/portal-backup-2026-11-28.zip. The matching evidence/backup/portal.env contains TRAINING_ONLY_NOT_A_REAL_SECRET.",
      remediation_notes: "Remove backup archives from the web root, deny requests to backup paths, keep real secrets out of archives where possible, and rotate genuine secrets if exposure is confirmed.",
    });
  }));
  report.append(reportText, reportActions);
  pageContent.append(report);
}

function renderWalkthrough() {
  pageContent.replaceChildren();
  if (state.labStatus.completed) pageContent.append(challengeSolvedBanner());
  pageContent.append(pageHeading("Walkthrough session", "The Forgotten Backup · Challenge 001", "↩  End session", endWalkthrough));
  const sessionBar = element("div", "walkthrough-session-bar");
  sessionBar.append(element("span", "session-pulse"), element("strong", "", "SESSION ACTIVE"), element("span", "", `Started ${formatDate(state.walkthroughStartedAt, true)}`));
  pageContent.append(sessionBar);

  const hero = element("section", "lab-hero");
  const heroTop = element("div", "lab-hero-top");
  heroTop.append(element("span", "lab-icon", "⌁"));
  const tags = element("div", "lab-tags");
  tags.append(element("span", "lab-tag", "WEB"), element("span", "lab-tag easy", "EASY"), element("span", "lab-tag points", "100 PTS"), element("span", `lab-tag${state.labStatus.completed ? " solved" : ""}`, state.labStatus.completed ? "SOLVED" : "OFFLINE"));
  heroTop.append(tags);
  hero.append(heroTop, element("p", "lab-eyebrow", "RED TEAM PRACTICE · CHALLENGE 001"), element("h2", "", "The Forgotten Backup"));
  hero.append(element("p", "lab-summary", "Follow a trail through fictional deployment notes and web logs. Decide whether a misplaced backup exposes sensitive configuration, then write a useful finding."));
  const scope = element("div", "lab-scope");
  scope.append(element("span", "online-dot"), element("span", "", "Fictional artifacts only · No network access · No real credentials"));
  hero.append(scope);
  const heroActions = element("div", "lab-hero-actions");
  const downloadLink = element("a", "secondary-button lab-download", "↓  Download challenge pack");
  downloadLink.href = "/api/labs/easy-red-team/download";
  downloadLink.download = "labledger-forgotten-backup.zip";
  downloadLink.setAttribute("aria-label", "Download the Forgotten Backup lab guide and evidence as a ZIP");
  heroActions.append(downloadLink, element("span", "lab-download-note", "PLAYER BRIEF + EVIDENCE"));
  hero.append(heroActions);
  pageContent.append(hero);

  const overview = element("section", "lab-overview-grid");
  const brief = element("article", "panel lab-panel");
  brief.append(element("span", "lab-section-kicker", "THE BRIEF"), element("h3", "", "Northstar Portal"));
  brief.append(element("p", "lab-copy", "Your team has written authorization to review the supplied training evidence for a fictional portal. The evidence bundle is the entire scope for this exercise."));
  brief.append(element("div", "lab-callout", "Goal: confirm what the logs and backup files support, find the training flag, and explain a practical fix. Be precise about what is simulated."));
  overview.append(brief);

  const objectives = element("article", "panel lab-panel");
  objectives.append(element("span", "lab-section-kicker", "WHAT YOU'LL PRACTICE"), element("h3", "", "A simple assessment flow"));
  const objectiveList = element("ul", "lab-objectives");
  ["Confirm scope before reviewing evidence", "Trace a clue from deployment notes to a log entry", "Separate a training placeholder from a real secret", "Write a clear finding and remediation"].forEach((label) => {
    const item = element("li");
    item.append(element("span", "feature-check", "✓"), document.createTextNode(label));
    objectiveList.append(item);
  });
  objectives.append(objectiveList);
  overview.append(objectives);
  pageContent.append(overview);

  const guide = element("section", "panel lab-guide");
  const guideHeading = element("div", "lab-guide-heading");
  guideHeading.append(element("div", "", ""));
  guideHeading.firstChild.append(element("span", "lab-section-kicker", "YOUR MISSION"), element("h3", "", "Work through the evidence"));
  guideHeading.append(element("span", "lab-file-label", "LOCAL FILES ONLY"));
  guide.append(guideHeading);
  const steps = element("ol", "lab-steps");
  const stepData = [
    ["Map the evidence", "List the supplied files and read the fictional handoff note for the scope and initial clue.", "find evidence -maxdepth 3 -type f -print"],
    ["Trace the request", "Search the simulated app log for a backup request. Note the path, response status, and what that response means.", "grep -n 'backup' evidence/app/access.log"],
    ["Inspect the backup", "Read the matching configuration file. Decide whether its value is a genuine credential or a training-only placeholder.", "cat evidence/backup/portal.env"],
    ["Capture proof and report", "Find the training flag, then draft a finding with a clear impact statement and a practical remediation.", "cat evidence/exports/flag.txt"],
  ];
  stepData.forEach(([title, description, command], index) => {
    const item = element("li", "lab-step");
    item.append(element("span", "lab-step-number", String(index + 1)));
    const content = element("div", "lab-step-content");
    content.append(element("h4", "", title), element("p", "", description));
    const code = element("code", "lab-command", command);
    content.append(code);
    item.append(content);
    steps.append(item);
  });
  guide.append(steps);

  const hints = element("div", "lab-reveals");
  const hintOne = document.createElement("details");
  hintOne.className = "lab-reveal";
  hintOne.append(element("summary", "", "Hint 1 · Where should I start?"), element("p", "", "Start with evidence/ops/handoff.txt, then search the app log for a successful request."));
  const hintTwo = document.createElement("details");
  hintTwo.className = "lab-reveal";
  hintTwo.append(element("summary", "", "Hint 2 · Which files are connected?"), element("p", "", "The log names /assets/portal-backup-2026-11-28.zip. The matching configuration is in evidence/backup/."));
  hints.append(hintOne, hintTwo);
  guide.append(hints);
  pageContent.append(guide);
}

function showCongratulations() {
  const banner = document.querySelector(".congrats-banner");
  if (!banner) return;
  banner.classList.add("celebrating");
  const confetti = element("div", "congrats-confetti");
  confetti.setAttribute("aria-hidden", "true");
  const colors = ["#c0fa67", "#56d4d7", "#ffbd6e", "#a8edbd", "#8bc8ff"];
  for (let index = 0; index < 26; index += 1) {
    const piece = element("span", "confetti-piece");
    piece.style.left = `${(index * 37) % 100}%`;
    piece.style.backgroundColor = colors[index % colors.length];
    piece.style.animationDelay = `${(index % 8) * 45}ms`;
    piece.style.setProperty("--confetti-drift", `${((index % 5) - 2) * 16}px`);
    confetti.append(piece);
  }
  banner.append(confetti);
  window.setTimeout(() => confetti.remove(), 1700);
}

function renderPage() {
  if (!state.user) return;
  if (state.page === "findings") renderFindings();
  else if (state.page === "assets") renderAssets();
  else if (state.page === "labs") renderLabs();
  else if (state.page === "lab") renderLab();
  else if (state.page === "walkthrough") renderWalkthrough();
  else renderDashboard();
}

function navigate(page) {
  state.page = page;
  if (page !== "findings") state.filters = { q: "", severity: "", status: "", asset_id: "" };
  refreshPage();
  pageContent.focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function openDialog(title, description, builder) {
  dialogContent.replaceChildren();
  const header = element("header", "dialog-header");
  const text = element("div");
  const heading = element("h2", "", title);
  heading.id = "dialog-title";
  text.append(heading, element("p", "", description));
  header.append(text, button("×", "dialog-close", () => dialog.close(), "Close dialog"));
  const body = element("div", "dialog-body");
  dialogContent.append(header, body);
  builder(body);
  if (!dialog.open) dialog.showModal();
}

function openFindingForm(finding = null) {
  const editing = Boolean(finding?.id);
  if (!state.assets.length) {
    showToast("Add an asset before creating a finding.", true);
    if (state.page !== "assets") navigate("assets"); else openAssetForm();
    return;
  }
  openDialog(editing ? "Edit finding" : "New finding", "Record a discovery from an authorized lab or CTF.", (body) => {
    const form = element("form", "dialog-form");
    form.noValidate = false;
    form.append(textInput("title", "Finding title", { value: finding?.title, required: true, maxLength: 160, placeholder: "e.g. Missing authorization check on profile route" }));
    const topRow = element("div", "dialog-two");
    topRow.append(selectField("severity", "Severity", SEVERITIES, finding?.severity || ""), selectField("status", "Status", STATUSES, finding?.status || "Open"));
    form.append(topRow);
    const assetOptions = state.assets.map((asset) => {
      const selected = String(asset.id) === String(finding?.asset_id || "");
      return { id: String(asset.id), name: asset.name, selected };
    });
    const assetSelect = document.createElement("select");
    assetSelect.name = "asset_id";
    assetSelect.id = `field-${++fieldSequence}`;
    assetSelect.required = true;
    const placeholder = element("option", "", "Choose an asset");
    placeholder.value = "";
    placeholder.disabled = true;
    assetSelect.append(placeholder);
    assetOptions.forEach((asset) => {
      const option = element("option", "", asset.name);
      option.value = asset.id;
      option.selected = asset.selected;
      assetSelect.append(option);
    });
    if (!finding?.asset_id) assetSelect.value = "";
    form.append(makeField("Associated asset", assetSelect));
    form.append(textArea("description", "Description", { value: finding?.description, required: true, maxLength: 10000, tall: true, placeholder: "What did you observe, and why does it matter?" }));
    form.append(textArea("evidence_notes", "Evidence notes", { value: finding?.evidence_notes, maxLength: 10000, placeholder: "Add safe notes about what you observed. Avoid recording real secrets." }));
    form.append(textArea("remediation_notes", "Remediation notes", { value: finding?.remediation_notes, maxLength: 10000, placeholder: "How could the issue be fixed or verified?" }));
    const actions = element("div", "dialog-actions");
    actions.append(button("Cancel", "secondary-button", () => dialog.close()));
    const submit = element("button", "primary-button", editing ? "Save changes" : "Save finding");
    submit.type = "submit";
    actions.append(submit);
    form.append(actions);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      clearFormErrors(form);
      if (!form.reportValidity()) return;
      const values = new FormData(form);
      const bodyData = Object.fromEntries(values.entries());
      bodyData.asset_id = Number(bodyData.asset_id);
      setBusy(submit, true, "Saving…");
      try {
        await api(editing ? `/api/findings/${finding.id}` : "/api/findings", { method: editing ? "PUT" : "POST", body: bodyData });
        dialog.close();
        await refreshPage();
        showToast(editing ? "Finding updated." : "Finding saved.");
      } catch (error) {
        if (error.status === 422) setFormErrors(form, error.payload);
        else setFormErrors(form, { detail: error.message });
      } finally {
        setBusy(submit, false);
      }
    });
    body.append(form);
    if (editing) {
      const deleteButton = button("Delete finding", "text-button", async () => {
        dialog.close();
        await deleteFinding(finding);
      });
      deleteButton.style.color = "var(--red)";
      const row = element("div");
      row.style.marginTop = "12px";
      row.append(deleteButton);
      body.append(row);
    }
    window.setTimeout(() => form.querySelector("input")?.focus(), 30);
  });
}

function openAssetForm(asset = null) {
  const editing = Boolean(asset?.id);
  openDialog(editing ? "Edit asset" : "Add an asset", "Keep the inventory limited to your own lab and CTF scope.", (body) => {
    const form = element("form", "dialog-form");
    form.append(textInput("name", "Asset name", { value: asset?.name, required: true, maxLength: 120, placeholder: "e.g. Ubuntu practice VM" }));
    const pair = element("div", "dialog-two");
    pair.append(selectField("asset_type", "Type", ASSET_TYPES, asset?.asset_type || ""), selectField("environment", "Environment", ENVIRONMENTS, asset?.environment || ""));
    form.append(pair, textArea("notes", "Notes", { value: asset?.notes, maxLength: 3000, placeholder: "Optional context, boundaries, or setup notes." }));
    const actions = element("div", "dialog-actions");
    actions.append(button("Cancel", "secondary-button", () => dialog.close()));
    const submit = element("button", "primary-button", editing ? "Save changes" : "Add asset");
    submit.type = "submit";
    actions.append(submit);
    form.append(actions);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      clearFormErrors(form);
      if (!form.reportValidity()) return;
      const bodyData = Object.fromEntries(new FormData(form).entries());
      setBusy(submit, true, "Saving…");
      try {
        await api(editing ? `/api/assets/${asset.id}` : "/api/assets", { method: editing ? "PUT" : "POST", body: bodyData });
        dialog.close();
        await refreshPage();
        showToast(editing ? "Asset updated." : "Asset added.");
      } catch (error) {
        if (error.status === 422) setFormErrors(form, error.payload);
        else setFormErrors(form, { detail: error.message });
      } finally {
        setBusy(submit, false);
      }
    });
    body.append(form);
    window.setTimeout(() => form.querySelector("input")?.focus(), 30);
  });
}

function detailBlock(label, value, full = false) {
  const block = element("section", `detail-block${full ? " full" : ""}`);
  block.append(element("div", "detail-label", label), element("p", "detail-value", value || "Not added."));
  return block;
}

async function openFinding(id) {
  try {
    const finding = await api(`/api/findings/${id}`);
    openDialog(finding.title, `${finding.asset_name} · Updated ${formatDate(finding.updated_at, true)}`, (body) => {
      const badges = element("div");
      badges.style.display = "flex";
      badges.style.gap = "8px";
      badges.append(badge(finding.severity, "severity"), badge(finding.status, "status"));
      const grid = element("div", "detail-grid");
      grid.append(detailBlock("Description", finding.description, true));
      grid.append(detailBlock("Evidence notes", finding.evidence_notes));
      grid.append(detailBlock("Remediation notes", finding.remediation_notes));
      const date = element("p", "detail-updated", `Created ${formatDate(finding.created_at, true)} · Last updated ${formatDate(finding.updated_at, true)}`);
      const actions = element("div", "dialog-actions");
      actions.append(button("Close", "secondary-button", () => dialog.close()), button("Edit finding", "primary-button", () => openFindingForm(finding)));
      body.append(badges, grid, date, actions);
    });
  } catch (error) {
    showToast(error.message, true);
  }
}

async function deleteFinding(finding) {
  if (!window.confirm(`Delete “${finding.title}”? This cannot be undone.`)) return;
  try {
    await api(`/api/findings/${finding.id}`, { method: "DELETE" });
    await refreshPage();
    showToast("Finding deleted.");
  } catch (error) {
    showToast(error.message, true);
  }
}

async function deleteAsset(asset) {
  if (asset.finding_count > 0) {
    showToast("This asset has findings. Move or delete them before deleting the asset.", true);
    return;
  }
  if (!window.confirm(`Delete asset “${asset.name}”? This cannot be undone.`)) return;
  try {
    await api(`/api/assets/${asset.id}`, { method: "DELETE" });
    await refreshPage();
    showToast("Asset deleted.");
  } catch (error) {
    showToast(error.message, true);
  }
}

async function logOut() {
  try { await api("/api/auth/logout", { method: "POST" }); }
  catch { /* The local UI is cleared even when the session has already expired. */ }
  try { sessionStorage.removeItem(walkthroughStorageKey()); } catch { /* Continue without browser storage. */ }
  state.user = null;
  state.assets = [];
  state.dashboard = null;
  state.findings = [];
  state.labStatus = { completed: false, completed_at: null };
  state.walkthroughActive = false;
  state.walkthroughStartedAt = null;
  state.page = "dashboard";
  renderAuth("login");
}

document.querySelectorAll("[data-page]").forEach((item) => item.addEventListener("click", () => navigate(item.dataset.page)));
document.querySelector("#logout-button").addEventListener("click", logOut);
document.querySelector("#mobile-logout-button").addEventListener("click", logOut);
dialog.addEventListener("click", (event) => {
  if (event.target === dialog) dialog.close();
});

boot();
