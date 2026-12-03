// Runtime interoperability checks that do not call a model provider.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PEER_NETWORK_URL } from "../catalogue.js";
import { manifestAllowsPeer, selectPeerRouter, selectTopRouter } from "../runtime/engine.js";
import { AgentNetwork, validateNetwork } from "../runtime/kernel.js";
import { parseExternalAgent } from "../runtime/kernel.js";
import { LlmClient } from "../runtime/llm.js";
import { RemoteRegistry } from "../runtime/remote.js";
import { consumeAgentBudget, consumeRemoteBudget, safeName } from "../runtime/runner.js";
import { filter_sly_data } from "../runtime/generated/sly_data.gen.mjs";
import { TraceBus } from "../runtime/trace.js";

const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));
const networkJson = JSON.parse(await readFile(new URL("../boundpath_desk.network.json", import.meta.url), "utf8"));
const peerJson = JSON.parse(await readFile(new URL("../peer/catalogue_index.network.json", import.meta.url), "utf8"));

test("the desk network has two agents and names no private-context fields", () => {
  const network = new AgentNetwork(networkJson, "boundpath_desk");
  assert.deepEqual(validateNetwork(network).errors, []);
  assert.equal(network.findFrontMan(), "desk_clerk");
  assert.equal(networkJson.tools.length, 2);
  assert.equal(networkJson.tools[1].name, "policy_reader");
  for (const agent of networkJson.tools) {
    assert.deepEqual(agent.allow.to_downstream.sly_data, []);
    assert.deepEqual(agent.allow.to_upstream.sly_data, []);
  }
  const secret = { visitor_key: "sk-test-should-not-pass", note: "session" };
  assert.deepEqual(filter_sly_data(secret, networkJson.tools[0].allow.to_downstream.sly_data), {});
  assert.deepEqual(filter_sly_data(secret, null), {});
});

test("the peer is a named network on a second origin and cannot replace the router", () => {
  const peer = new AgentNetwork(peerJson, "catalogue_index");
  assert.deepEqual(validateNetwork(peer).errors, []);
  assert.equal(peer.findFrontMan(), "index_clerk");
  assert.equal(manifestAllowsPeer(PEER_NETWORK_URL, manifest), true);
  assert.equal(manifestAllowsPeer("https://evil.example/other", manifest), false);
  assert.equal(manifest.peer_policy.mode, "closed");
  assert.equal(manifest.llm_router.publisher_funded, undefined);
  const caller = { baseUrl: "https://api.example/v1", mock: false, publisherFunded: false };
  assert.deepEqual(selectPeerRouter(caller), caller);
  const selected = selectTopRouter(manifest, "", "", "");
  assert.equal(selected.publisherFunded, false);
  assert.equal(selected.mock, false);
  const tool = safeName(parseExternalAgent(PEER_NETWORK_URL, new URL(PEER_NETWORK_URL).origin).agentName);
  assert.equal(tool, "magrathean_uk_boundpath_main_peer_catalogue_index");
  assert.match(networkJson.tools[0].instructions, new RegExp(tool));
});

test("a missing key stops before a provider call", async () => {
  const client = new LlmClient({
    baseUrl: "https://api.otari.ai/api/v1",
    apiKey: "",
    trace: new TraceBus(),
    mock: false,
    publisherFunded: false,
  });
  const original = globalThis.fetch;
  globalThis.fetch = () => {
    throw new Error("the provider was contacted");
  };
  try {
    await assert.rejects(
      () => client.chat({ model: "alibaba/qwen3.8-flash", messages: [{ role: "user", content: "hello" }], tools: [] }),
      /AI provider key is required/,
    );
  } finally {
    globalThis.fetch = original;
  }
});

test("a cycle, a depth limit, and a call budget stop the run", () => {
  const registry = new RemoteRegistry({ maxDepth: 2 });
  assert.throws(() => registry.checkCycle(["https://raw.githubusercontent.com::peer"], "https://raw.githubusercontent.com", "peer"), /composition cycle/);
  assert.throws(() => registry.checkCycle(["one", "two"], "https://example.test", "next"), /depth/);
  const composition = {
    deadline: Date.now() + 1000,
    remoteCalls: 4,
    maxRemoteCalls: 4,
    maxCallsPerPeer: 1,
    peerCalls: new Map(),
    agentCalls: 24,
    maxAgentCalls: 24,
  };
  assert.match(consumeRemoteBudget(composition, "peer"), /limit/);
  assert.match(consumeAgentBudget(composition), /limit/);
  const broken = new AgentNetwork({
    tools: [
      {
        name: "only",
        instructions: "Answer from tools.",
        function: { description: "Only agent." },
        tools: ["missing_agent"],
      },
    ],
  }, "broken");
  assert.ok(validateNetwork(broken).errors.length > 0);
});
