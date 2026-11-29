import test from "ava";
import { PassThrough } from "node:stream";
import { stub } from "sinon";
import publish from "../lib/publish.js";

const pkg = { name: "@scope/module" };
const npmrc = "/tmp/.npmrc";

// Fake `execa`: `npm view` and `npm publish` behaviours are configured per test.
function fakeExeca({ viewResults, publishError }) {
  const views = [...viewResults];
  const calls = [];
  const execa = (cmd, args) => {
    calls.push(args);
    if (args[0] === "view") {
      const next = views.shift();
      return next instanceof Error ? Promise.reject(next) : Promise.resolve({ stdout: next });
    }
    const promise = publishError ? Promise.reject(publishError) : Promise.resolve({ stdout: "" });
    promise.stdout = new PassThrough();
    promise.stderr = new PassThrough();
    return promise;
  };
  return { execa, calls };
}

function makeContext() {
  return {
    cwd: process.cwd(),
    env: {},
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    lastRelease: { version: "2.4.1", channel: undefined },
    logger: { log: stub(), warn: stub(), error: stub(), debug: stub() },
  };
}

const notFound = () => Object.assign(new Error("npm view failed"), { stderr: "npm ERR! code E404" });
const forbidden = () =>
  Object.assign(new Error("npm publish failed"), {
    stderr: "npm ERR! 403 403 Forbidden - You cannot publish over the previously published versions: 2.4.1.",
  });
const publishArgs = (calls) => calls.filter((args) => args[0] === "publish");

test("Already published: skip without publishing", async (t) => {
  const { execa, calls } = fakeExeca({ viewResults: ["2.4.1\n"] });
  const context = makeContext();
  t.false(await publish(npmrc, {}, pkg, context, { execa }));
  t.is(publishArgs(calls).length, 0);
  t.true(context.logger.log.calledWithMatch("already published"));
});

test("Not published: publish", async (t) => {
  const { execa, calls } = fakeExeca({ viewResults: [notFound()] });
  const context = makeContext();
  const result = await publish(npmrc, {}, pkg, context, { execa });
  t.is(publishArgs(calls).length, 1);
  t.is(result.channel, "latest");
});

test("E403 on publish and registry confirms the version: skip", async (t) => {
  const { execa, calls } = fakeExeca({ viewResults: [notFound(), "2.4.1"], publishError: forbidden() });
  const context = makeContext();
  t.false(await publish(npmrc, {}, pkg, context, { execa }));
  t.is(publishArgs(calls).length, 1);
  t.true(context.logger.log.calledWithMatch("published concurrently"));
});

test("E403 on publish and registry does not confirm: fail", async (t) => {
  const error = forbidden();
  const { execa } = fakeExeca({ viewResults: [notFound(), notFound()], publishError: error });
  const thrown = await t.throwsAsync(publish(npmrc, {}, pkg, makeContext(), { execa }));
  t.is(thrown, error);
});

test("Non-E403 publish failure fails without a second check", async (t) => {
  const error = Object.assign(new Error("boom"), { stderr: "npm ERR! code E500" });
  const { execa, calls } = fakeExeca({ viewResults: [notFound()], publishError: error });
  await t.throwsAsync(publish(npmrc, {}, pkg, makeContext(), { execa }));
  t.is(calls.filter((args) => args[0] === "view").length, 1);
});

test("Inconclusive registry check warns and publishes", async (t) => {
  const { execa, calls } = fakeExeca({
    viewResults: [Object.assign(new Error("network down"), { stderr: "npm ERR! code ENOTFOUND" })],
  });
  const context = makeContext();
  await publish(npmrc, {}, pkg, context, { execa });
  t.is(publishArgs(calls).length, 1);
  t.true(context.logger.warn.called);
});
