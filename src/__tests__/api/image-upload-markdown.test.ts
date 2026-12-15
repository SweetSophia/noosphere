import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Window } from "happy-dom";
import { NextRequest } from "next/server";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { WikiMarkdown } from "@/components/wiki/WikiMarkdown";

test("POST /api/uploads/image keeps the description inside one image label", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "noosphere-image-label-"));
  const previous = process.env.UPLOAD_DIR;
  process.env.UPLOAD_DIR = dir;
  t.after(async () => {
    if (previous === undefined) delete process.env.UPLOAD_DIR;
    else process.env.UPLOAD_DIR = previous;
    await rm(dir, { recursive: true, force: true });
  });
  t.mock.method(createRequire(import.meta.url)("next-auth/next"), "getServerSession", async () => ({
    user: { id: "editor", role: "EDITOR" },
  }));
  const { POST } = await import("@/app/api/uploads/image/route");
  const window = new Window();
  t.after(() => window.close());

  async function upload(alt: string) {
    const form = new FormData();
    form.set("file", new File(['<svg xmlns="http://www.w3.org/2000/svg"></svg>'], "chart.svg"));
    form.set("alt", alt);
    return POST(new NextRequest("http://localhost/api/uploads/image", {
      method: "POST",
      headers: { "x-real-ip": crypto.randomUUID() },
      body: form,
    }));
  }

  for (const [alt, expected] of [
    ["  <b>Résumé</b> 東京  ", "Résumé 東京"],
    ['<span title="1 < 2">Chart</span>', "Chart"],
    ["<i></i>", "image"],
    ["<<b>Chart</b>> <unfinished", "Chart unfinished"],
    ["Part [A] \\ B\n\nnext", "Part [A] \\ B next"],
    ["A](/other) ![B", "A](/other) ![B"],
    ["Trailing\\", "Trailing\\"],
    ["*raw* ~A~ $x$ &amp; a_b_c | `code`", "*raw* ~A~ $x$ &amp; a_b_c | `code`"],
  ]) {
    await t.test(JSON.stringify(alt), async () => {
      const response = await upload(alt);
      assert.equal(response.status, 200);
      const { markdown, url } = await response.json();
      assert.match(url, /^\/uploads\/images\/chart-[a-f0-9-]+\.svg$/);
      assert.doesNotMatch(markdown, /[<>\r\n]/);
      const template = window.document.createElement("template");
      template.innerHTML = renderToStaticMarkup(createElement(WikiMarkdown, { content: markdown }));
      const images = template.content.querySelectorAll("img");
      assert.equal(images.length, 1);
      assert.equal(images[0].getAttribute("src"), url);
      assert.equal(images[0].getAttribute("alt"), expected);
    });
  }

  assert.equal((await upload("javascript:")).status, 400);
  assert.equal((await upload("java<b></b>script:")).status, 400);
});
