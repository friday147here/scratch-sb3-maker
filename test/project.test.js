import assert from "node:assert/strict";
import test from "node:test";
import JSZip from "jszip";
import { createCheckedProject, validateProject } from "../src/project.js";

test("creates a checked Scratch archive with valid assets and a connected say script", async () => {
  const result = await createCheckedProject({
    projectName: "Hello World!",
    spriteName: "Sunny",
    message: "Ready to play?"
  });
  const zip = await JSZip.loadAsync(result.bytes);
  const project = JSON.parse(await zip.file("project.json").async("string"));
  const sprite = project.targets[1];
  const [flagId, flag] = Object.entries(sprite.blocks)[0];
  const [sayId, say] = Object.entries(sprite.blocks)[1];

  assert.equal(result.filename, "Hello-World.sb3");
  assert.deepEqual(validateProject(project, zip), []);
  assert.equal(sprite.name, "Sunny");
  assert.equal(flag.opcode, "event_whenflagclicked");
  assert.equal(flag.next, sayId);
  assert.equal(say.parent, flagId);
  assert.deepEqual(say.inputs.MESSAGE, [1, [10, "Ready to play?"]]);
  assert.equal(project.targets[0].isStage, true);
  assert.equal(result.checks.length, 3);
});

test("rejects incomplete project details before creating an archive", async () => {
  await assert.rejects(
    createCheckedProject({ projectName: " ", spriteName: "Sprite", message: "Hi" }),
    /fill in all fields/
  );
});

test("validator catches a missing costume asset", async () => {
  const result = await createCheckedProject({
    projectName: "Test",
    spriteName: "Sprite",
    message: "Hi"
  });
  const zip = await JSZip.loadAsync(result.bytes);
  const project = JSON.parse(await zip.file("project.json").async("string"));
  zip.remove(project.targets[1].costumes[0].md5ext);

  assert.match(validateProject(project, zip).join(" "), /asset .* is missing/);
});

test("validator rejects a sprite script that no longer runs from the green flag", async () => {
  const result = await createCheckedProject({
    projectName: "Test",
    spriteName: "Sprite",
    message: "Hi"
  });
  const zip = await JSZip.loadAsync(result.bytes);
  const project = JSON.parse(await zip.file("project.json").async("string"));
  project.targets[1].blocks["green-flag"].next = null;

  assert.match(validateProject(project, zip).join(" "), /working green-flag say script/);
});
