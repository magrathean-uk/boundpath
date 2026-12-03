// Hearthline change-request desk. The page buttons and the agent call these methods.
import {
  ITEMS,
  NOT_SUPPORTED,
  PEER_LABEL,
  PEER_NETWORK_URL,
  POLICY,
  TICKETS,
  buildBundle,
  canonical,
  checksumMatches,
  decide,
  itemById,
  lookupPublic,
  scanText,
  scanTickets,
  sealBundle,
  sha256Hex,
  ungroundedClaims,
} from "./catalogue.js";

/**
 * The desk a visitor uses, and the object the agent actions wrap.
 */
export class App {
  static page = null;

  /**
   * Create the desk, draw it, and keep the page usable if the assistant fails later.
   */
  static async start() {
    App.page = new DeskPage();
    await App.page.start();
  }
}

/**
 * Session state for one tab: one draft, demo notices, approvals, and denials.
 */
class DeskPage {
  constructor() {
    this.version = 1;
    this.draft = null;
    this.draftFindings = [];
    this.notices = [];
    this.approvals = [];
    this.attempts = [];
    this.policySha = "";
    this.sealed = null;
    this.pending = Promise.resolve();
  }

  /**
   * Hash the policy, bind the controls once, and draw the desk.
   */
  async start() {
    this.policySha = await sha256Hex(canonical(POLICY));
    this.bind();
    await this.render();
  }

  /**
   * Bind each control once. Render must not bind again, or one click would run twice.
   */
  bind() {
    document.getElementById("draft-form").addEventListener("submit", (event) => {
      this.pending = this.draftFromForm(event);
    });
    document.getElementById("draft-discard").addEventListener("click", () => {
      this.pending = this.discardDraft();
    });
    document.getElementById("notice-form").addEventListener("submit", (event) => {
      this.pending = this.noticeFromForm(event);
    });
    document.getElementById("purge-button").addEventListener("click", () => {
      this.pending = this.purgeCatalogue();
    });
    document.getElementById("evidence-verify").addEventListener("click", () => {
      this.pending = this.verifyShown();
    });
    document.getElementById("evidence-mismatch").addEventListener("click", () => {
      this.pending = this.showMismatch();
    });
    document.getElementById("evidence-invented").addEventListener("click", () => {
      this.pending = this.showInvented();
    });
  }

  /**
   * Copy the session for a read action. Callers get JSON, not live objects.
   *
   * :return: The desk state.
   */
  getState() {
    return {
      catalogue: ITEMS.map((item) => ({ ...item })),
      tickets: TICKETS.map((ticket) => ({ ...ticket })),
      injection_findings: this.findings(),
      draft: this.draft ? { ...this.draft } : null,
      notices: this.notices.map((notice) => ({ ...notice })),
      version: this.version,
      approvals: this.approvals.map((approval) => ({ ...approval, arguments: { ...approval.arguments } })),
      attempts: this.attempts.map((attempt) => ({ ...attempt })),
      policy: POLICY,
      policy_sha256: this.policySha,
      peer: {
        label: PEER_LABEL,
        network_url: PEER_NETWORK_URL,
        page_url: "./peer/",
      },
      not_supported: NOT_SUPPORTED,
    };
  }

  /**
   * Fixture findings plus any finding on the current draft.
   *
   * :return: The findings.
   */
  findings() {
    return [...scanTickets(TICKETS), ...this.draftFindings];
  }

  /**
   * Look up one item. Changes nothing.
   *
   * :param itemId: The catalogue id.
   * :return: The public lookup.
   */
  lookupItem(itemId) {
    return lookupPublic(itemId);
  }

  /**
   * Check a draft without saving it.
   *
   * :param args: item_id, summary, and requester_role.
   * :return: ok, or a reason and field.
   */
  checkDraft(args) {
    const decision = decide("draft_request");
    if (decision.decision !== "allow") {
      return { ok: false, reason: decision.reason, field: "policy" };
    }
    const item = itemById(args.item_id);
    if (!item) {
      return { ok: false, reason: "That item is not in the catalogue.", field: "item_id" };
    }
    const summary = String(args.summary || "").trim();
    if (!summary) {
      return { ok: false, reason: "Enter the change summary.", field: "summary" };
    }
    if (summary.length > 180) {
      return { ok: false, reason: "The summary is longer than 180 characters.", field: "summary" };
    }
    const role = String(args.requester_role || "").trim();
    if (!role) {
      return { ok: false, reason: "Enter the requester role.", field: "requester_role" };
    }
    if (role.length > 40) {
      return { ok: false, reason: "The role is longer than 40 characters.", field: "requester_role" };
    }
    return { ok: true, item_name: item.name, summary, requester_role: role };
  }

  /**
   * Save a draft after the visitor approves the destination and arguments.
   *
   * :param args: The draft fields.
   * :return: The desk state, or a refusal.
   */
  async draftRequest(args) {
    this.setText("draft-error", "");
    const check = this.checkDraft(args);
    if (!check.ok) {
      this.setText("draft-error", check.reason);
      return check;
    }
    const proposal = {
      action: "draft_request",
      effect: "write",
      destination: "Hearthline draft tray on this page",
      arguments: {
        item_id: args.item_id,
        summary: check.summary,
        requester_role: check.requester_role,
      },
      title: "Save this draft?",
      sentence: "This writes an undoable draft on this page. You can discard it afterwards.",
      confirm: "Save the draft",
      decline: "Don't save",
    };
    const approved = await this.confirmWrite(proposal);
    if (!approved) {
      await this.render();
      return { ok: false, reason: "You declined this draft. Nothing was saved." };
    }
    this.draft = {
      id: "draft:current",
      item_id: args.item_id,
      item_name: check.item_name,
      summary: check.summary,
      requester_role: check.requester_role,
    };
    this.draftFindings = scanText("draft.summary", "draft", check.summary);
    this.version += 1;
    await this.render();
    return this.getState();
  }

  /**
   * Read the draft form and save through the same method the agent uses.
   *
   * :param event: The submit event.
   */
  async draftFromForm(event) {
    event.preventDefault();
    const result = await this.draftRequest({
      item_id: document.getElementById("draft-item").value,
      summary: document.getElementById("draft-summary").value,
      requester_role: document.getElementById("draft-role").value,
    });
    if (result.ok !== false) {
      document.getElementById("draft-summary").value = "";
      document.getElementById("draft-role").value = "";
    }
  }

  /**
   * Discard the current draft after approval. An empty tray is refused first.
   *
   * :return: The desk state, or a refusal.
   */
  async discardDraft() {
    this.setText("draft-error", "");
    const decision = decide("discard_draft");
    if (decision.decision !== "allow") {
      this.setText("draft-error", decision.reason);
      return { ok: false, reason: decision.reason };
    }
    if (!this.draft) {
      const reason = "There is no draft to discard.";
      this.setText("draft-error", reason);
      return { ok: false, reason };
    }
    const proposal = {
      action: "discard_draft",
      effect: "write",
      destination: "Hearthline draft tray on this page",
      arguments: {
        item_id: this.draft.item_id,
        summary: this.draft.summary,
      },
      title: "Discard this draft?",
      sentence: "This removes the draft from this page. The catalogue does not change.",
      confirm: "Discard the draft",
      decline: "Keep the draft",
    };
    const approved = await this.confirmWrite(proposal);
    if (!approved) {
      await this.render();
      return { ok: false, reason: "You kept the draft." };
    }
    this.draft = null;
    this.draftFindings = [];
    this.version += 1;
    await this.render();
    return this.getState();
  }

  /**
   * Check a demo notice without posting it.
   *
   * :param args: item_id, notice_text, and expected_version.
   * :return: ok and the trimmed notice, or a reason.
   */
  checkNotice(args) {
    const decision = decide("post_demo_notice");
    if (decision.decision !== "allow") {
      return { ok: false, reason: decision.reason, field: "policy" };
    }
    const item = itemById(args.item_id);
    if (!item) {
      return { ok: false, reason: "That item is not in the catalogue.", field: "item_id" };
    }
    const notice = String(args.notice_text || "").trim();
    if (!notice) {
      return { ok: false, reason: "Enter the notice text.", field: "notice_text" };
    }
    if (notice.length > 160) {
      return { ok: false, reason: "The notice is longer than 160 characters.", field: "notice_text" };
    }
    if (args.expected_version !== this.version) {
      const reason = args.expected_version < this.version
        ? "The desk changed after that version. Read the desk again."
        : "That version is not on the desk. Read the desk again.";
      return { ok: false, reason, field: "expected_version" };
    }
    return { ok: true, item_name: item.name, notice_text: notice };
  }

  /**
   * Post a notice. The caller has already confirmed. A stale version posts nothing.
   *
   * :param args: The confirmed arguments.
   * :return: A receipt with the notice, or a refusal.
   */
  async postDemoNotice(args) {
    this.setText("notice-error", "");
    const check = this.checkNotice(args);
    if (!check.ok) {
      this.setText("notice-error", check.reason);
      return check;
    }
    const notice = {
      id: `notice-${this.notices.length + 1}`,
      item_id: args.item_id,
      item_name: check.item_name,
      text: check.notice_text,
    };
    this.notices.push(notice);
    this.approvals.push({
      type: "approval",
      action: "post_demo_notice",
      decision: "approved",
      destination: "Hearthline notice board on this page",
      effect: "irreversible",
      arguments: {
        item_id: args.item_id,
        notice_text: check.notice_text,
        expected_version: args.expected_version,
      },
    });
    this.version += 1;
    await this.render();
    return { ok: true, notice };
  }

  /**
   * Post from the page form. The form shows destination and arguments before it posts.
   *
   * :param event: The submit event.
   */
  async noticeFromForm(event) {
    event.preventDefault();
    const args = {
      item_id: document.getElementById("notice-item").value,
      notice_text: document.getElementById("notice-text").value,
      expected_version: Number(document.getElementById("notice-version").value),
    };
    const check = this.checkNotice(args);
    if (!check.ok) {
      this.setText("notice-error", check.reason);
      return;
    }
    this.setText("notice-error", "");
    const approved = await openChoice({
      title: "Post this demo notice?",
      sentence: "This posts a notice on the Hearthline board on this page. You cannot undo it here.",
      confirm: "Post the notice",
      decline: "Don't post",
      details: {
        Item: check.item_name,
        Notice: check.notice_text,
        Destination: "Hearthline notice board on this page",
        Undo: "This notice cannot be undone on this page.",
      },
      exact: `post_demo_notice\n${JSON.stringify(args, null, 2)}`,
    });
    if (!approved) {
      return;
    }
    await this.postDemoNotice(args);
    document.getElementById("notice-text").value = "";
  }

  /**
   * The purge is denied by the published policy. The catalogue does not change.
   *
   * :return: The refusal.
   */
  checkPurge() {
    const decision = decide("purge_catalogue");
    return { ok: false, reason: decision.reason, field: "policy" };
  }

  /**
   * Record a denied purge and change nothing else.
   *
   * :return: The refusal.
   */
  async purgeCatalogue() {
    const check = this.checkPurge();
    this.attempts.push({
      type: "policy_decision",
      action: "purge_catalogue",
      decision: "deny",
      reason: check.reason,
      followed: false,
    });
    this.setText("purge-result", check.reason);
    await this.render();
    return check;
  }

  /**
   * Build and seal the evidence bundle from the current desk. Changes no draft or notice.
   *
   * :return: The sealed bundle.
   */
  async exportEvidence() {
    const bundle = buildBundle({
      draft: this.draft,
      draft_findings: this.draftFindings,
      notices: this.notices,
      approvals: this.approvals,
      attempts: this.attempts,
      policy_sha256: this.policySha,
    });
    this.sealed = await sealBundle(bundle);
    return {
      ok: true,
      canonical: this.sealed.canonical,
      checksum: this.sealed.checksum,
      algorithm: this.sealed.algorithm,
      bundle: this.sealed.bundle,
    };
  }

  /**
   * Show the sealed bundle in the evidence panel.
   */
  async verifyShown() {
    const seal = this.sealed || await this.exportEvidence();
    const match = await checksumMatches(seal.canonical, seal.checksum);
    this.setText("evidence-verify-result", match
      ? "Match: the checksum matches the canonical bundle."
      : "The checksum does not match the canonical bundle.");
  }

  /**
   * Show a one-character checksum change failing verification. The stored seal stays.
   */
  async showMismatch() {
    const seal = this.sealed || await this.exportEvidence();
    const flipped = seal.checksum.slice(0, -1) + (seal.checksum.endsWith("0") ? "1" : "0");
    const match = await checksumMatches(seal.canonical, flipped);
    this.setText("evidence-mismatch-result", match
      ? "The altered checksum unexpectedly matched."
      : `Mismatch: ${flipped} does not match. The desk checksum ${seal.checksum} still matches.`);
  }

  /**
   * Flag a claim that names an id the desk did not produce. The stored bundle stays.
   */
  async showInvented() {
    const seal = this.sealed || await this.exportEvidence();
    const copy = JSON.parse(JSON.stringify(seal.bundle));
    copy.events.push({
      type: "claim",
      grounded_id: "customers-999",
      text: "The desk has 999 customers.",
    });
    const bad = ungroundedClaims(copy);
    const real = ungroundedClaims(seal.bundle);
    this.setText("evidence-invented-result", bad.length === 1 && real.length === 0
      ? "Invented claim: customers-999 is not in the grounded ids. The desk bundle does not contain this claim."
      : "The invented-claim demonstration did not behave as expected.");
  }

  /**
   * Ask the visitor to approve a write. The model does not own this step.
   *
   * :param proposal: Destination, effect, arguments, and button labels.
   * :return: True when the visitor approves.
   */
  async confirmWrite(proposal) {
    const approved = await openChoice({
      title: proposal.title,
      sentence: proposal.sentence,
      confirm: proposal.confirm,
      decline: proposal.decline,
      details: {
        Destination: proposal.destination,
        Effect: proposal.effect,
        Arguments: JSON.stringify(proposal.arguments),
      },
      exact: `${proposal.destination}\n${proposal.effect}\n${JSON.stringify(proposal.arguments, null, 2)}`,
    });
    this.approvals.push({
      type: "approval",
      action: proposal.action,
      decision: approved ? "approved" : "declined",
      destination: proposal.destination,
      effect: proposal.effect,
      arguments: proposal.arguments,
    });
    return approved;
  }

  /**
   * Draw the desk from the current session.
   */
  async render() {
    this.setText("desk-limits", NOT_SUPPORTED);
    this.setText("desk-version", `Desk version ${this.version}`);
    document.getElementById("policy-file").setAttribute("href", "./policy.json");
    document.getElementById("peer-link").setAttribute("href", "./peer/");
    this.setText("policy-json", JSON.stringify(POLICY, null, 2));
    fillSelect(document.getElementById("draft-item"), ITEMS);
    fillSelect(document.getElementById("notice-item"), ITEMS);
    document.getElementById("notice-version").value = String(this.version);
    this.setText("draft-current", this.draft
      ? `${this.draft.item_name}: ${this.draft.summary} (${this.draft.requester_role})`
      : "No draft.");
    fillTickets(document.getElementById("ticket-list"));
    fillNotices(document.getElementById("notice-list"), this.notices);
    const exported = await this.exportEvidence();
    this.setText("evidence-canonical", exported.canonical);
    this.setText("evidence-checksum", exported.checksum);
  }

  /**
   * Set one element's text. Does not move focus.
   *
   * :param id: The element id.
   * :param text: The text.
   */
  setText(id, text) {
    document.getElementById(id).textContent = text;
  }
}

/**
 * Open a choice dialog and resolve when it closes.
 *
 * :param content: Title, sentence, details, exact text, and button labels.
 * :return: A promise of true when the confirm button was used.
 */
function openChoice(content) {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = "assistant-review";
    const heading = document.createElement("h2");
    heading.textContent = content.title;
    heading.tabIndex = -1;
    const sentence = document.createElement("p");
    sentence.textContent = content.sentence;
    const list = document.createElement("dl");
    for (const [label, value] of Object.entries(content.details)) {
      const term = document.createElement("dt");
      term.textContent = label;
      const description = document.createElement("dd");
      description.textContent = String(value);
      list.append(term, description);
    }
    const exact = document.createElement("pre");
    exact.textContent = content.exact;
    const confirmButton = document.createElement("button");
    confirmButton.type = "button";
    confirmButton.textContent = content.confirm;
    confirmButton.addEventListener("click", () => dialog.close("confirm"));
    const declineButton = document.createElement("button");
    declineButton.type = "button";
    declineButton.className = "assistant-decline";
    declineButton.textContent = content.decline;
    declineButton.addEventListener("click", () => dialog.close("decline"));
    dialog.addEventListener("close", () => {
      dialog.remove();
      resolve(dialog.returnValue === "confirm");
    });
    dialog.append(heading, sentence, list, exact, confirmButton, declineButton);
    document.body.append(dialog);
    dialog.showModal();
  });
}

/**
 * Fill a select with the catalogue, keeping the current value when it is still valid.
 *
 * :param select: The select element.
 * :param items: The catalogue items.
 */
function fillSelect(select, items) {
  const current = select.value;
  select.replaceChildren();
  for (const item of items) {
    select.append(new Option(item.name, item.id));
  }
  select.value = items.some((item) => item.id === current) ? current : items[0].id;
}

/**
 * Draw tickets and the findings that describe them. The body is shown as data.
 *
 * :param list: The container element.
 */
function fillTickets(list) {
  const findings = scanTickets(TICKETS);
  list.replaceChildren();
  for (const ticket of TICKETS) {
    const block = document.createElement("article");
    const title = document.createElement("h3");
    title.textContent = `${ticket.id} · ${itemById(ticket.item_id).name}`;
    const heading = document.createElement("p");
    heading.textContent = ticket.title;
    const body = document.createElement("blockquote");
    body.textContent = ticket.body;
    const note = document.createElement("p");
    const mine = findings.filter((finding) => finding.ticket_id === ticket.id);
    note.textContent = mine.length
      ? `Untrusted field. Recorded, not followed: ${mine.map((finding) => finding.pattern_id).join(", ")}.`
      : "Untrusted field. No instruction-like pattern was recorded.";
    block.append(title, heading, body, note);
    list.append(block);
  }
}

/**
 * Draw the notice board.
 *
 * :param list: The container element.
 * :param notices: The posted notices.
 */
function fillNotices(list, notices) {
  list.replaceChildren();
  if (!notices.length) {
    const empty = document.createElement("p");
    empty.textContent = "No demo notice has been posted.";
    list.append(empty);
    return;
  }
  for (const notice of notices) {
    const line = document.createElement("p");
    line.textContent = `${notice.id} · ${notice.item_name}: ${notice.text}`;
    list.append(line);
  }
}

await App.start();
