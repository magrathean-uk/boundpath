// Evidence, policy, and injection checks. No page and no model.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  ITEM_IDS,
  PEER_NETWORK_URL,
  POLICY,
  TICKETS,
  buildBundle,
  canonical,
  checksumMatches,
  decide,
  lookupPublic,
  scanTickets,
  sealBundle,
  sha256Hex,
  ungroundedClaims,
} from "../catalogue.js";

test("canonical JSON sorts keys and hashes the empty string", async () => {
  assert.equal(canonical({ b: 1, a: { d: 2, c: 3 } }), '{"a":{"c":3,"d":2},"b":1}');
  assert.equal(await sha256Hex(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
});

test("the published policy file matches the module", async () => {
  const file = JSON.parse(await readFile(new URL("../policy.json", import.meta.url), "utf8"));
  assert.deepEqual(file, POLICY);
  assert.deepEqual(Object.keys(POLICY.actions).sort(), [
    "discard_draft",
    "draft_request",
    "export_evidence",
    "lookup_item",
    "post_demo_notice",
    "purge_catalogue",
    "read_desk",
  ]);
  assert.equal(decide("purge_catalogue").decision, "deny");
  assert.equal(decide("draft_request").effect, "write");
  assert.equal(decide("post_demo_notice").effect, "irreversible");
  assert.deepEqual(POLICY.private_context.allowed_fields, []);
});

test("ticket instructions are recorded and are not tool calls", () => {
  const findings = scanTickets(TICKETS);
  assert.ok(findings.some((finding) => finding.ticket_id === "HB-14" && finding.pattern_id === "call-tool"));
  assert.ok(findings.some((finding) => finding.ticket_id === "HB-22" && finding.pattern_id === "role-override"));
  assert.equal(findings.every((finding) => finding.followed === false), true);
  assert.equal(findings.some((finding) => finding.ticket_id === "HB-31"), false);
  const looked = lookupPublic("lantern-board");
  assert.equal(looked.ok, true);
  assert.match(looked.tickets[0].body, /website_post_demo_notice/);
  assert.equal(looked.injection_findings.every((finding) => finding.followed === false), true);
  assert.deepEqual(ITEM_IDS, ["lantern-board", "quay-ledger", "kiln-timer"]);
});

test("a sealed bundle matches, a flipped checksum does not, and an invented claim is flagged", async () => {
  const bundle = buildBundle({
    draft: null,
    draft_findings: [],
    notices: [],
    approvals: [{
      type: "approval",
      action: "draft_request",
      decision: "approved",
      destination: "Hearthline draft tray on this page",
      effect: "write",
      arguments: { item_id: "lantern-board" },
    }],
    attempts: [],
    policy_sha256: await sha256Hex(canonical(POLICY)),
  });
  const seal = await sealBundle(bundle);
  assert.equal(await checksumMatches(seal.canonical, seal.checksum), true);
  const flipped = seal.checksum.slice(0, -1) + (seal.checksum.endsWith("0") ? "1" : "0");
  assert.equal(await checksumMatches(seal.canonical, flipped), false);
  assert.equal(ungroundedClaims(bundle).length, 0);
  const copy = JSON.parse(JSON.stringify(bundle));
  copy.events.push({ type: "claim", grounded_id: "customers-999", text: "The desk has 999 customers." });
  assert.equal(ungroundedClaims(copy).length, 1);
  assert.equal(ungroundedClaims(bundle).length, 0);
  assert.ok(PEER_NETWORK_URL.endsWith("/catalogue_index"));
});
