import assert from "node:assert/strict";
import test from "node:test";
import JSZip from "jszip";
import { createCheckedProject, normalizeBlueprint, validateProject } from "../src/project.js";
import { gameBlueprint } from "../game-blueprint-fixture.js";

test("builds a checked multi-sprite Scratch game with art and playable scripts", async () => {
  const result = await createCheckedProject(gameBlueprint);
  const zip = await JSZip.loadAsync(result.bytes);
  const project = JSON.parse(await zip.file("project.json").async("string"));
  const nova = project.targets[1];
  const greenFlag = Object.values(nova.blocks).find((block) => block.opcode === "event_whenflagclicked");
  const movement = Object.values(nova.blocks).find((block) => block.opcode === "motion_changexby");

  assert.equal(result.filename, "Star-Garden.sb3");
  assert.deepEqual(validateProject(project, zip), []);
  assert.equal(project.targets.length, 4);
  assert.ok(project.targets[0].costumes[0].assetId);
  assert.equal(greenFlag.next && nova.blocks[greenFlag.next].opcode, "looks_say");
  assert.equal(movement.opcode, "motion_changexby");
  assert.equal(Object.values(nova.blocks).some((block) => block.opcode === "control_forever"), true);
  const star = project.targets[3];
  assert.ok(Object.values(star.blocks).some((block) => block.opcode === "sensing_touchingobjectmenu" &&
    block.fields.TOUCHINGOBJECTMENU[0] === "Nova"));
  assert.deepEqual(project.targets[0].variables.score, ["Score", 0]);
  assert.equal(project.monitors[0].visible, true);
  assert.match(result.preview.sprites[0].svg, /<svg/);
  assert.equal(result.preview.sprites.length, 3);
  assert.equal(result.checks.length, 3);
});

test("keeps coordinates safe and rejects unsupported script actions", () => {
  const normalized = normalizeBlueprint({
    ...gameBlueprint,
    sprites: [{ ...gameBlueprint.sprites[0], x: 800, y: -900 }]
  });
  assert.equal(normalized.sprites[0].x, 220);
  assert.equal(normalized.sprites[0].y, -160);
  assert.throws(() => normalizeBlueprint({
    ...gameBlueprint,
    sprites: [{ ...gameBlueprint.sprites[0], scripts: [{ trigger: "greenFlag", steps: [{ type: "deleteAllFiles" }] }] }]
  }), /Unsupported Scratch action/);
});

test("validator catches a missing costume asset and a disconnected script", async () => {
  const result = await createCheckedProject(gameBlueprint);
  const zip = await JSZip.loadAsync(result.bytes);
  const project = JSON.parse(await zip.file("project.json").async("string"));
  const sprite = project.targets[1];
  const flag = Object.values(sprite.blocks).find((block) => block.opcode === "event_whenflagclicked");
  const firstAction = sprite.blocks[flag.next];
  flag.next = null;
  firstAction.parent = null;
  zip.remove(sprite.costumes[0].md5ext);

  const errors = validateProject(project, zip).join(" ");
  assert.match(errors, /asset .* is missing/);
  assert.match(errors, /disconnected from a script/);
});

test("rejects a project with an empty loop body", () => {
  assert.throws(() => normalizeBlueprint({
    ...gameBlueprint,
    sprites: [{
      ...gameBlueprint.sprites[0],
      scripts: [{ trigger: "greenFlag", steps: [{ type: "forever", steps: [] }] }]
    }]
  }), /at least one action/);
});

test("rejects collision actions that target a sprite outside the project", () => {
  assert.throws(() => normalizeBlueprint({
    ...gameBlueprint,
    sprites: [{
      ...gameBlueprint.sprites[0],
      scripts: [{
        trigger: "greenFlag",
        steps: [{ type: "ifTouching", target: "Missing sprite", steps: [{ type: "hide" }] }]
      }]
    }]
  }), /must be another sprite in the project/);
});
