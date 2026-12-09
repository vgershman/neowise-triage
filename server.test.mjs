import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createApp, triage } from "./server.mjs";

let server;
let base;

before(async () => {
  server = createApp();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

async function post(body) {
  const res = await fetch(`${base}/api/triage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

const MANUAL = { status: "manual_review", topic: null, draft: null };

test("корректная заявка → ready с темой и черновиком", async () => {
  const { status, body } = await post({ text: "Когда будет доставка?" });
  assert.equal(status, 200);
  assert.equal(body.status, "ready");
  assert.equal(body.topic, "delivery");
  assert.ok(body.draft.trim().length > 0);
});

for (const [name, payload] of [
  ["пустая строка", { text: "" }],
  ["только пробелы", { text: "   " }],
  ["нет поля text", {}],
  ["text не строка", { text: 42 }],
  ["null вместо объекта", "null"],
  ["битый JSON", "{text:"],
]) {
  test(`невалидный ввод (${name}) → 400 invalid_input`, async () => {
    const { status, body } = await post(payload);
    assert.equal(status, 400);
    assert.deepEqual(body, { status: "invalid_input" });
  });
}

for (const tag of ["[timeout]", "[error]", "[bad-json]", "[bad-topic]", "[empty-draft]"]) {
  test(`сбой модели ${tag} → 200 manual_review`, async () => {
    const started = Date.now();
    const { status, body } = await post({ text: `Вопрос по доставке ${tag}` });
    assert.equal(status, 200);
    assert.deepEqual(body, MANUAL);
    assert.ok(Date.now() - started < 1000, "ожидание модели должно обрываться по таймауту");
  });
}

test("таймаут срабатывает даже если модель игнорирует AbortSignal", async () => {
  const hanging = () => new Promise(() => {});
  const started = Date.now();
  assert.deepEqual(await triage("текст", { classify: hanging, timeoutMs: 50 }), MANUAL);
  assert.ok(Date.now() - started < 500);
});
