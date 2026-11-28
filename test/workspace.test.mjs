import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorkspaceRequests } from "../workspace.mjs";

test("a late refresh does not replace newer shared posts or a local write", async () => {
  const requests = createWorkspaceRequests();
  const results = [];
  const apply = (result) => results.push(result);
  const first = Promise.withResolvers();
  const oldRefresh = requests.read(() => first.promise, apply, assert.fail);
  await requests.read(() => "new refresh", apply, assert.fail);
  first.resolve("old refresh");
  await oldRefresh;

  const second = Promise.withResolvers();
  const duringWrite = requests.read(() => second.promise, apply, assert.fail);
  await requests.write(() => "deleted", apply, () => {});
  second.resolve("still exists");
  await duringWrite;
  await requests.read(() => "after deletion", apply, assert.fail);
  assert.deepEqual(results, ["new refresh", "deleted", "after deletion"]);
});

test("a second submission is ignored until the first has settled", async () => {
  const requests = createWorkspaceRequests();
  const pending = [];
  const busy = (value) => pending.push(value);
  const first = Promise.withResolvers();
  const commit = requests.write(() => first.promise, assert.fail, busy);
  await requests.write(assert.fail, assert.fail, busy);
  const rejected = assert.rejects(commit, /stale revision/);
  first.reject(new Error("stale revision"));
  await rejected;
  await requests.write(() => "retry", (result) => assert.equal(result, "retry"), busy);
  assert.deepEqual(pending, [true, false, true, false]);
});
