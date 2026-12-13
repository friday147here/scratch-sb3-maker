import assert from "node:assert/strict";
import test from "node:test";
import { generateBlueprintFromPrompt } from "../api/generate.js";
import { gameBlueprint } from "../game-blueprint-fixture.js";

test("generates a normalized project plan with the server-side Gemini key", async () => {
  let requestOptions;
  const blueprint = await generateBlueprintFromPrompt("A dragon game", {
    apiKey: "test-key",
    fetchImpl: async (url, options) => {
      requestOptions = { url, options };
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify(gameBlueprint) }] } }]
      }), { status: 200 });
    }
  });

  assert.match(requestOptions.url, /gemini-2.5-flash/);
  assert.equal(requestOptions.options.headers["x-goog-api-key"], "test-key");
  assert.equal(blueprint.title, gameBlueprint.title);
  assert.equal(blueprint.sprites.length, 3);
});

test("fails with setup guidance if the server key is missing", async () => {
  await assert.rejects(
    generateBlueprintFromPrompt("A dragon game", { apiKey: "" }),
    /GEMINI_API_KEY/
  );
});
