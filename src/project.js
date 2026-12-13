import JSZip from "jszip";
import SparkMD5 from "spark-md5";

const encoder = new TextEncoder();
const colorPattern = /^#[\da-f]{6}$/i;
const allowedKinds = new Set(["cat", "robot", "person", "alien", "dragon", "ghost"]);
const allowedAccessories = new Set(["none", "cape", "crown", "antenna", "wings", "wizard hat"]);
const allowedKeys = new Set([
  "space",
  "up arrow",
  "down arrow",
  "left arrow",
  "right arrow",
  ..."abcdefghijklmnopqrstuvwxyz0123456789"
]);
const allowedOpcodes = new Set([
  "event_whenflagclicked",
  "event_whenthisspriteclicked",
  "event_whenkeypressed",
  "looks_say",
  "looks_think",
  "motion_movesteps",
  "motion_turnright",
  "motion_changexby",
  "motion_changeyby",
  "motion_setx",
  "motion_sety",
  "motion_glidesecstoxy",
  "motion_ifonedgebounce",
  "control_wait",
  "control_repeat",
  "control_forever",
  "control_if",
  "sensing_touchingobject",
  "sensing_touchingobjectmenu",
  "looks_hide",
  "looks_show",
  "data_changevariableby",
  "data_setvariableto"
]);

const operationRules = {
  say: { value: "text" },
  think: { value: "text" },
  move: { value: "number" },
  turn: { value: "number" },
  changeX: { value: "number" },
  changeY: { value: "number" },
  setX: { value: "number" },
  setY: { value: "number" },
  glide: { value: "number", x: "number", y: "number" },
  wait: { value: "number" },
  repeat: { value: "count", steps: "nested" },
  forever: { steps: "nested" },
  ifTouching: { target: "target", steps: "nested" },
  changeScore: { value: "number" },
  setScore: { value: "number" },
  hide: {},
  show: {},
  bounce: {}
};

function cleanText(value, label, maxLength) {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${label} is missing.`);
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, maxLength);
}

function normalizeColor(value, fallback, label) {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !colorPattern.test(value)) throw new Error(`${label} must be a hex color.`);
  return value;
}

function normalizeNumber(value, fallback, min, max, label) {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`${label} must be a number.`);
  return Math.round(Math.max(min, Math.min(max, parsed)) * 100) / 100;
}

function normalizeSteps(steps, depth = 0, budget = { count: 0 }, validTargets = new Set()) {
  if (!Array.isArray(steps) || steps.length === 0) throw new Error("Every script needs at least one action.");
  if (depth > 3) throw new Error("Script loops cannot be nested more than three levels.");
  return steps.map((step) => {
    budget.count += 1;
    if (budget.count > 70) throw new Error("A project can contain at most 70 script actions.");
    if (!step || !Object.hasOwn(operationRules, step.type)) {
      throw new Error(`Unsupported Scratch action: ${step?.type ?? "unknown"}.`);
    }
    const rule = operationRules[step.type];
    const normalized = { type: step.type };
    for (const [key, kind] of Object.entries(rule)) {
      if (kind === "nested") {
        normalized.steps = normalizeSteps(step.steps, depth + 1, budget, validTargets);
      } else if (kind === "target") {
        const target = cleanText(step.target, "Touching sprite name", 30);
        const canonicalTarget = [...validTargets].find((name) => name.toLowerCase() === target.toLowerCase());
        if (!canonicalTarget) throw new Error(`Touching target "${target}" must be another sprite in the project.`);
        normalized.target = canonicalTarget;
      } else if (kind === "text") {
        normalized.value = cleanText(step.value, `${step.type} text`, 180);
      } else {
        const [min, max, fallback] = kind === "count"
          ? [1, 50, 10]
          : key === "value" && ["move", "turn", "changeX", "changeY"].includes(step.type)
            ? [-360, 360, 10]
            : key === "value" && step.type === "wait"
              ? [0.1, 60, 1]
              : key === "value" && step.type === "glide"
                ? [0.1, 30, 1]
                : ["changeScore", "setScore"].includes(step.type)
                  ? [-999, 999, 1]
                : [-220, 220, 0];
        normalized[key] = normalizeNumber(step[key], fallback, min, max, `${step.type} ${key}`);
      }
    }
    return normalized;
  });
}

export function normalizeBlueprint(raw) {
  if (!raw || typeof raw !== "object") throw new Error("The AI did not return a project plan.");
  if (!Array.isArray(raw.sprites) || raw.sprites.length < 1 || raw.sprites.length > 5) {
    throw new Error("The project needs between 1 and 5 sprites.");
  }
  const spriteNames = new Set();
  const namedSprites = raw.sprites.map((sprite, index) => {
    if (!sprite || typeof sprite !== "object") throw new Error(`Sprite ${index + 1} is invalid.`);
    const name = cleanText(sprite.name, `Sprite ${index + 1} name`, 30);
    if (name.toLowerCase() === "stage" || spriteNames.has(name.toLowerCase())) {
      throw new Error("Sprite names must be unique and cannot be Stage.");
    }
    spriteNames.add(name.toLowerCase());
    return { sprite, name };
  });
  const allSpriteNames = namedSprites.map(({ name }) => name);
  const sprites = namedSprites.map(({ sprite, name }, index) => {
    if (!allowedKinds.has(sprite.kind)) throw new Error(`Sprite "${name}" has an unsupported character style.`);
    const accessory = allowedAccessories.has(sprite.accessory) ? sprite.accessory : "none";
    if (!Array.isArray(sprite.scripts) || sprite.scripts.length < 1 || sprite.scripts.length > 8) {
      throw new Error(`Sprite "${name}" needs between 1 and 8 scripts.`);
    }
    const scripts = sprite.scripts.map((script) => {
      if (!script || typeof script !== "object") throw new Error(`Sprite "${name}" has an invalid script.`);
      if (!["greenFlag", "clicked", "keyPressed"].includes(script.trigger)) {
        throw new Error(`Sprite "${name}" has an unsupported script trigger.`);
      }
      const key = script.trigger === "keyPressed" ? String(script.key ?? "space").toLowerCase() : undefined;
      if (key && !allowedKeys.has(key)) throw new Error(`Sprite "${name}" uses an unsupported key.`);
      return {
        trigger: script.trigger,
        ...(key ? { key } : {}),
        steps: normalizeSteps(
          script.steps,
          0,
          { count: 0 },
          new Set(allSpriteNames.filter((spriteName) => spriteName !== name))
        )
      };
    });
    return {
      name,
      kind: sprite.kind,
      color: normalizeColor(sprite.color, "#ff9f43", `${name} color`),
      accentColor: normalizeColor(sprite.accentColor, "#ffffff", `${name} accent color`),
      accessory,
      x: normalizeNumber(sprite.x, index === 0 ? -90 : 90, -220, 220, `${name} x position`),
      y: normalizeNumber(sprite.y, 0, -160, 160, `${name} y position`),
      size: normalizeNumber(sprite.size, 100, 40, 180, `${name} size`),
      scripts
    };
  });

  const backdrop = raw.backdrop ?? {};
  return {
    title: cleanText(raw.title, "Project title", 60),
    genre: cleanText(raw.genre, "Project genre", 40),
    description: cleanText(raw.description, "Project description", 240),
    backdrop: {
      name: cleanText(backdrop.name ?? "Adventure World", "Backdrop name", 30),
      skyColor: normalizeColor(backdrop.skyColor, "#82d8ff", "Sky color"),
      groundColor: normalizeColor(backdrop.groundColor, "#55b96b", "Ground color"),
      accentColor: normalizeColor(backdrop.accentColor, "#ffdb70", "Backdrop accent color"),
      mood: cleanText(backdrop.mood ?? "sunny", "Backdrop mood", 50)
    },
    sprites
  };
}

function escapeXml(text) {
  return String(text).replace(/[<>&"']/g, (char) => ({
    "<": "&lt;",
    ">": "&gt;",
    "&": "&amp;",
    '"': "&quot;",
    "'": "&apos;"
  })[char]);
}

function spriteSvg(sprite) {
  const label = escapeXml(sprite.name);
  const body = sprite.kind === "robot"
    ? `<rect x="34" y="46" width="72" height="66" rx="18" fill="${sprite.color}" stroke="#29314d" stroke-width="5"/><path d="M70 46V30m-12 0h24" stroke="#29314d" stroke-width="6" stroke-linecap="round"/>`
    : sprite.kind === "dragon"
      ? `<path d="M69 56Q24 18 23 62q0 17 26 19M74 57q37-39 39 5 0 17-26 19" fill="${sprite.accentColor}" stroke="#29314d" stroke-width="5"/><ellipse cx="70" cy="82" rx="37" ry="31" fill="${sprite.color}" stroke="#29314d" stroke-width="5"/>`
      : sprite.kind === "ghost"
        ? `<path d="M35 105V65a35 35 0 0 1 70 0v40l-14-10-12 10-12-10-12 10-12-10z" fill="${sprite.color}" stroke="#29314d" stroke-width="5" stroke-linejoin="round"/>`
        : sprite.kind === "cat"
          ? `<path d="m37 62-4-31 27 19m27 0 27-19-4 31" fill="${sprite.color}" stroke="#29314d" stroke-width="5" stroke-linejoin="round"/><ellipse cx="70" cy="78" rx="39" ry="36" fill="${sprite.color}" stroke="#29314d" stroke-width="5"/>`
          : `<circle cx="70" cy="47" r="24" fill="${sprite.color}" stroke="#29314d" stroke-width="5"/><path d="M42 113V88q0-24 28-24t28 24v25z" fill="${sprite.color}" stroke="#29314d" stroke-width="5"/>`;
  const accessory = {
    cape: `<path d="M48 75 28 116l42-12 42 12-20-41" fill="${sprite.accentColor}" stroke="#29314d" stroke-width="4"/>`,
    crown: `<path d="m48 39 5-20 17 14 17-14 5 20z" fill="${sprite.accentColor}" stroke="#29314d" stroke-width="4" stroke-linejoin="round"/>`,
    antenna: `<path d="M70 26V13" stroke="#29314d" stroke-width="5"/><circle cx="70" cy="10" r="7" fill="${sprite.accentColor}" stroke="#29314d" stroke-width="3"/>`,
    wings: `<path d="M43 69Q7 46 21 91l28 8m48-30q36-23 22 22l-28 8" fill="${sprite.accentColor}" stroke="#29314d" stroke-width="4"/>`,
    "wizard hat": `<path d="m41 39 29-34 29 34z" fill="${sprite.accentColor}" stroke="#29314d" stroke-width="4"/><path d="M38 40h64" stroke="#29314d" stroke-width="6" stroke-linecap="round"/>`,
    none: ""
  }[sprite.accessory];

  return `<svg xmlns="http://www.w3.org/2000/svg" width="140" height="140" viewBox="0 0 140 140"><ellipse cx="70" cy="128" rx="39" ry="7" fill="#19243a" opacity=".15"/>${accessory}${body}<ellipse cx="58" cy="68" rx="4" ry="6" fill="#20263a"/><ellipse cx="82" cy="68" rx="4" ry="6" fill="#20263a"/><path d="M61 84q9 8 18 0" fill="none" stroke="#20263a" stroke-width="3" stroke-linecap="round"/><text x="70" y="137" text-anchor="middle" font-family="sans-serif" font-size="9" fill="#26324b">${label}</text></svg>`;
}

function backdropSvg(backdrop) {
  const mood = backdrop.mood.toLowerCase();
  let scenery;
  if (/underwater|ocean|sea|reef/.test(mood)) {
    scenery = `<path d="M0 80q40-15 80 0t80 0 80 0 80 0 80 0v30q-40-15-80 0t-80 0-80 0-80 0-80 0z" fill="#fff" opacity=".23"/><circle cx="85" cy="82" r="8" fill="none" stroke="#fff" stroke-width="3" opacity=".7"/><circle cx="115" cy="54" r="5" fill="none" stroke="#fff" stroke-width="2" opacity=".6"/><circle cx="374" cy="120" r="11" fill="none" stroke="#fff" stroke-width="3" opacity=".7"/><path d="M0 270q100-32 200 0t280-6v96H0z" fill="${backdrop.groundColor}"/><path d="M0 290q120-25 240 0t240-6" fill="none" stroke="#fff" stroke-width="5" opacity=".25"/><path d="M40 315q-18-32 0-63m0 30q-30-10-22-31m22 13q25-24 26-40m-23 89q-15-32 2-59m368 63q-18-25-3-54m2 32q-23-8-19-24" fill="none" stroke="${backdrop.accentColor}" stroke-width="8" stroke-linecap="round"/><path d="M160 180q20-18 40 0l-20 13z" fill="${backdrop.accentColor}"/><circle cx="177" cy="179" r="2" fill="#26324b"/>`;
  } else if (/candy|bakery|sweet|dessert/.test(mood)) {
    scenery = `<circle cx="390" cy="72" r="29" fill="${backdrop.accentColor}"/><path d="M0 230q110-70 220 0t260-5v135H0z" fill="${backdrop.groundColor}"/><path d="M0 275q130-45 255 0t225-10v95H0z" fill="${backdrop.accentColor}" opacity=".38"/><path d="M92 200V98m-15 106 15-54 15 54" stroke="#fff" stroke-width="7" stroke-linecap="round"/><circle cx="92" cy="85" r="24" fill="#ff91b5" stroke="#fff" stroke-width="5"/><path d="M80 85q12-15 24 0t-12 15" fill="none" stroke="#fff" stroke-width="4"/><path d="M340 205V131m-12 76 12-39 12 39" stroke="#fff" stroke-width="7" stroke-linecap="round"/><circle cx="340" cy="119" r="18" fill="#8de0c1" stroke="#fff" stroke-width="4"/><circle cx="259" cy="232" r="13" fill="#ff9b85"/><circle cx="298" cy="248" r="8" fill="#9e8aff"/>`;
  } else if (/city|street|town|shop/.test(mood)) {
    scenery = `<path d="M0 232h480v128H0z" fill="${backdrop.groundColor}"/><path d="M23 132h72v100H23zm88-43h89v143h-89zm105 62h80v81h-80zm97-75h105v156H313z" fill="#5c6593" opacity=".75"/><path d="M32 146h13v13H32zm28 0h13v13H60zm0 28h13v13H60zm49-42h14v14h-14zm32 0h14v14h-14zm-32 31h14v14h-14zm32 0h14v14h-14zm61 14h13v13h-13zm27 0h13v13h-13zm49-78h16v16h-16zm34 0h16v16h-16zm-34 34h16v16h-16zm34 0h16v16h-16z" fill="${backdrop.accentColor}"/><path d="M0 254h480" stroke="#fff" stroke-width="5" stroke-dasharray="35 20" opacity=".45"/><circle cx="396" cy="65" r="25" fill="${backdrop.accentColor}"/>`;
  } else if (/castle|magic|kingdom/.test(mood)) {
    scenery = `<circle cx="394" cy="65" r="30" fill="${backdrop.accentColor}"/><path d="M0 238q95-56 190 0t290-6v128H0z" fill="${backdrop.groundColor}"/><path d="M112 235V142h35v-34l25 23 25-23v34h35v93m-120-93h35v93m50-93h35v93M96 143h155m-120 29h14v20h-14zm55 0h14v20h-14zm55 0h14v20h-14z" fill="#8771b8" stroke="#574675" stroke-width="5" stroke-linejoin="round"/><path d="M0 276q125-42 250 0t230-10v94H0z" fill="${backdrop.accentColor}" opacity=".22"/><path d="m67 76 4 12 13 1-10 8 3 12-10-7-10 7 3-12-10-8 13-1zM315 99l3 9 10 1-8 6 3 10-8-6-8 6 3-10-8-6 10-1z" fill="#fff"/>`;
  } else if (/space|galaxy|moon|planet/.test(mood)) {
    scenery = `<circle cx="388" cy="77" r="40" fill="${backdrop.accentColor}"/><ellipse cx="388" cy="77" rx="57" ry="15" fill="none" stroke="#fff" stroke-width="5" transform="rotate(-18 388 77)"/><path d="m75 52 4 12 13 1-10 8 3 12-10-7-10 7 3-12-10-8 13-1zM300 92l3 9 10 1-8 6 3 10-8-6-8 6 3-10-8-6 10-1zM210 50l2 6 7 1-5 4 2 7-6-4-5 4 2-7-5-4 7-1z" fill="#fff"/><path d="M0 260q120-55 240 0t240-5v105H0z" fill="${backdrop.groundColor}"/><path d="M0 300q110-32 230 0t250-7v67H0z" fill="${backdrop.accentColor}" opacity=".25"/><circle cx="104" cy="70" r="20" fill="#fff" opacity=".12"/><circle cx="250" cy="125" r="12" fill="#fff" opacity=".12"/>`;
  } else if (/beach|desert|island/.test(mood)) {
    scenery = `<circle cx="387" cy="72" r="33" fill="${backdrop.accentColor}"/><path d="M0 224q120-45 240 0t240-8v144H0z" fill="#53b9d1"/><path d="M0 253q120-28 240 0t240-8v115H0z" fill="${backdrop.groundColor}"/><path d="M0 269q130-24 260 0t220-10" fill="none" stroke="#fff" stroke-width="5" opacity=".5"/><path d="M92 255v-82m0 7q-42-34-49-2 23 5 49 12m0-14q12-48 42-35-9 24-42 44m-1-18q-5-42-37-35 4 20 38 43" fill="none" stroke="#447c55" stroke-width="9" stroke-linecap="round"/><path d="M347 251v-48m0 9q-25-22-35-3 15 3 35 9m0-9q10-28 28-19-7 15-28 27" fill="none" stroke="#447c55" stroke-width="7" stroke-linecap="round"/>`;
  } else {
    scenery = `<circle cx="390" cy="75" r="34" fill="${backdrop.accentColor}"/><path d="M0 220 92 125l75 75 82-105 105 112 56-55 70 66v142H0z" fill="#8dc4c8" opacity=".8"/><path d="M0 247q100-68 200-4t280-12v129H0z" fill="${backdrop.groundColor}"/><path d="M0 281q112-48 233 1t247-17v95H0z" fill="${backdrop.accentColor}" opacity=".25"/><path d="M68 244v-58m-20 58q20-48 40 0m70-18v-75m-24 75q24-56 48 0m232 18v-58m-20 58q20-48 40 0" stroke="#37774c" stroke-width="11" stroke-linecap="round"/><path d="M55 293q8-10 16 0m280 18q8-10 16 0m-196 12q8-10 16 0" fill="none" stroke="#fff2a3" stroke-width="5" stroke-linecap="round"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360" viewBox="0 0 480 360"><title>${escapeXml(backdrop.name)}</title><defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="${backdrop.skyColor}"/><stop offset="1" stop-color="#e6f8ff"/></linearGradient><pattern id="dots" width="32" height="32" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="1.2" fill="#fff" opacity=".4"/></pattern></defs><rect width="480" height="360" fill="url(#sky)"/><rect width="480" height="260" fill="url(#dots)"/>${scenery}</svg>`;
}

function md5(bytes) {
  return SparkMD5.ArrayBuffer.hash(bytes);
}

function makeCostume(name, svg, rotationCenterX, rotationCenterY) {
  const bytes = encoder.encode(svg);
  const assetId = md5(bytes);
  return {
    costume: {
      name,
      bitmapResolution: 1,
      dataFormat: "svg",
      assetId,
      md5ext: `${assetId}.svg`,
      rotationCenterX,
      rotationCenterY
    },
    bytes
  };
}

function newBlock(opcode, parent, extra = {}) {
  return {
    opcode,
    next: null,
    parent,
    inputs: {},
    fields: {},
    shadow: false,
    topLevel: false,
    ...extra
  };
}

function numberInput(code, value) {
  return [1, [code, String(value)]];
}

function buildAction(step, parent, blocks, nextId) {
  const id = nextId();
  const block = newBlock("", parent);
  blocks[id] = block;
  const simpleActions = {
    say: ["looks_say", "MESSAGE", [10, step.value]],
    think: ["looks_think", "MESSAGE", [10, step.value]],
    move: ["motion_movesteps", "STEPS", [4, step.value]],
    turn: ["motion_turnright", "NUM", [8, step.value]],
    changeX: ["motion_changexby", "DX", [4, step.value]],
    changeY: ["motion_changeyby", "DY", [4, step.value]],
    setX: ["motion_setx", "X", [4, step.value]],
    setY: ["motion_sety", "Y", [4, step.value]],
    wait: ["control_wait", "DURATION", [4, step.value]]
  };
  if (Object.hasOwn(simpleActions, step.type)) {
    const [opcode, input, value] = simpleActions[step.type];
    block.opcode = opcode;
    block.inputs[input] = [1, value];
  } else if (step.type === "glide") {
    block.opcode = "motion_glidesecstoxy";
    block.inputs = {
      SECS: numberInput(4, step.value),
      X: numberInput(4, step.x),
      Y: numberInput(4, step.y)
    };
  } else if (step.type === "bounce") {
    block.opcode = "motion_ifonedgebounce";
  } else if (step.type === "hide" || step.type === "show") {
    block.opcode = step.type === "hide" ? "looks_hide" : "looks_show";
  } else if (step.type === "changeScore" || step.type === "setScore") {
    block.opcode = step.type === "changeScore" ? "data_changevariableby" : "data_setvariableto";
    block.fields.VARIABLE = ["Score", "score"];
    block.inputs.VALUE = numberInput(4, step.value);
  } else if (step.type === "ifTouching") {
    block.opcode = "control_if";
    const reporterId = nextId();
    const menuId = nextId();
    const reporter = newBlock("sensing_touchingobject", id);
    reporter.inputs.TOUCHINGOBJECTMENU = [1, menuId];
    blocks[reporterId] = reporter;
    blocks[menuId] = newBlock("sensing_touchingobjectmenu", reporterId, {
      shadow: true,
      fields: { TOUCHINGOBJECTMENU: [step.target, null] }
    });
    block.inputs.CONDITION = [2, reporterId];
    block.inputs.SUBSTACK = [2, null];
  } else if (step.type === "repeat" || step.type === "forever") {
    block.opcode = step.type === "repeat" ? "control_repeat" : "control_forever";
    if (step.type === "repeat") block.inputs.TIMES = numberInput(6, step.value);
    else block.inputs.SUBSTACK = [2, null];
  }
  return { id, block, nestedSteps: step.steps };
}

function addScript(sprite, script, blocks, nextId, index) {
  const hatId = nextId();
  const hatOpcode = {
    greenFlag: "event_whenflagclicked",
    clicked: "event_whenthisspriteclicked",
    keyPressed: "event_whenkeypressed"
  }[script.trigger];
  const hat = newBlock(hatOpcode, null, { topLevel: true, x: 40 + (index % 2) * 260, y: 40 + Math.floor(index / 2) * 150 });
  if (script.trigger === "keyPressed") hat.fields.KEY_OPTION = [script.key, null];
  blocks[hatId] = hat;

  const appendSteps = (steps, parentId) => {
    let firstId = null;
    let previous = null;
    for (const step of steps) {
      const { id, block, nestedSteps } = buildAction(step, previous ?? parentId, blocks, nextId);
      if (!firstId) firstId = id;
      if (previous) blocks[previous].next = id;
      if (step.type === "repeat" || step.type === "forever" || step.type === "ifTouching") {
        const nestedId = appendSteps(nestedSteps, id);
        block.inputs.SUBSTACK = [2, nestedId];
      }
      previous = id;
    }
    return firstId;
  };

  const bodyId = appendSteps(script.steps, hatId);
  hat.next = bodyId;
}

function hasScoreAction(steps) {
  return steps.some((step) =>
    step.type === "changeScore" ||
    step.type === "setScore" ||
    (step.steps && hasScoreAction(step.steps))
  );
}

function buildProject(blueprint) {
  const backdropSvgText = backdropSvg(blueprint.backdrop);
  const backdrop = makeCostume(blueprint.backdrop.name, backdropSvgText, 240, 180);
  const usesScore = blueprint.sprites.some((sprite) =>
    sprite.scripts.some((script) => hasScoreAction(script.steps))
  );
  const targets = [{
    isStage: true,
    name: "Stage",
    variables: usesScore ? { score: ["Score", 0] } : {},
    lists: {},
    broadcasts: {},
    blocks: {},
    comments: {},
    currentCostume: 0,
    costumes: [backdrop.costume],
    sounds: [],
    volume: 100,
    layerOrder: 0,
    tempo: 60,
    videoTransparency: 50,
    videoState: "on",
    textToSpeechLanguage: null
  }];
  const assets = [backdrop];
  const previewSprites = [];
  if (usesScore) {
    const flagId = "stage-block-1";
    const resetId = "stage-block-2";
    targets[0].blocks[flagId] = newBlock("event_whenflagclicked", null, {
      topLevel: true,
      x: 30,
      y: 30
    });
    targets[0].blocks[flagId].next = resetId;
    targets[0].blocks[resetId] = newBlock("data_setvariableto", flagId, {
      fields: { VARIABLE: ["Score", "score"] },
      inputs: { VALUE: numberInput(4, 0) }
    });
  }

  blueprint.sprites.forEach((sprite, spriteIndex) => {
    const costume = makeCostume("costume1", spriteSvg(sprite), 70, 70);
    assets.push(costume);
    const blocks = {};
    let blockCounter = 0;
    const nextId = () => `sprite${spriteIndex + 1}-block${++blockCounter}`;
    sprite.scripts.forEach((script, scriptIndex) => addScript(sprite, script, blocks, nextId, scriptIndex));
    targets.push({
      isStage: false,
      name: sprite.name,
      variables: {},
      lists: {},
      broadcasts: {},
      blocks,
      comments: {},
      currentCostume: 0,
      costumes: [costume.costume],
      sounds: [],
      volume: 100,
      layerOrder: spriteIndex + 1,
      visible: true,
      x: sprite.x,
      y: sprite.y,
      size: sprite.size,
      direction: 90,
      draggable: false,
      rotationStyle: "all around"
    });
    previewSprites.push({ name: sprite.name, x: sprite.x, y: sprite.y, size: sprite.size, svg: new TextDecoder().decode(costume.bytes) });
  });

  return {
    project: {
      targets,
      monitors: usesScore ? [{
        id: "score",
        mode: "default",
        opcode: "data_variable",
        params: { VARIABLE: "Score" },
        spriteName: null,
        value: 0,
        width: 0,
        height: 0,
        x: 5,
        y: 5,
        visible: true,
        sliderMin: 0,
        sliderMax: 100,
        isDiscrete: true
      }] : [],
      extensions: [],
      meta: { semver: "3.0.0", vm: "0.2.0", agent: "scratch-sb3-maker" }
    },
    assets,
    preview: {
      title: blueprint.title,
      genre: blueprint.genre,
      description: blueprint.description,
      backdropSvg: new TextDecoder().decode(backdrop.bytes),
      sprites: previewSprites
    }
  };
}

export function validateProject(project, archive) {
  const errors = [];
  if (!project || !Array.isArray(project.targets) || project.targets.length < 2) {
    return ["Project must have a Stage and at least one sprite."];
  }
  if (project.targets[0].isStage !== true) errors.push("The Stage must be the first target.");
  if (!project.meta || project.meta.semver !== "3.0.0") errors.push("Scratch 3 project metadata is missing.");

  const targetNames = new Set();
  for (const target of project.targets) {
    if (typeof target.name !== "string" || !target.name.trim()) errors.push("Every target needs a name.");
    if (targetNames.has(target.name)) errors.push(`Target name "${target.name}" is duplicated.`);
    targetNames.add(target.name);
    if (!Array.isArray(target.costumes) || target.costumes.length === 0) errors.push(`Target "${target.name}" has no costume.`);

    for (const costume of target.costumes ?? []) {
      if (!costume.assetId || costume.md5ext !== `${costume.assetId}.${costume.dataFormat}`) {
        errors.push(`Costume "${costume.name}" has an invalid asset filename.`);
      }
      if (!archive || !archive.file(costume.md5ext)) {
        errors.push(`Costume asset "${costume.md5ext}" is missing from the archive.`);
      }
    }

    const blocks = target.blocks ?? {};
    const blockEntries = Object.entries(blocks);
    const referenced = new Set();
    for (const [id, block] of blockEntries) {
      if (!allowedOpcodes.has(block.opcode)) errors.push(`Block "${id}" uses an unsupported Scratch opcode.`);
      if (block.next) {
        if (!blocks[block.next]) errors.push(`Block "${id}" points to a missing next block.`);
        else if (blocks[block.next].parent !== id) errors.push(`Block "${id}" has an inconsistent next-block link.`);
        referenced.add(block.next);
      }
      for (const input of Object.values(block.inputs ?? {})) {
        if (Array.isArray(input) && typeof input[1] === "string") {
          if (!blocks[input[1]]) errors.push(`Block "${id}" points to a missing input block.`);
          else if (blocks[input[1]].parent !== id) errors.push(`Block "${id}" has an inconsistent input-block link.`);
          referenced.add(input[1]);
        }
      }
      if (block.parent && !blocks[block.parent]) errors.push(`Block "${id}" points to a missing parent block.`);
      if (block.topLevel && block.parent) errors.push(`Top-level block "${id}" must not have a parent.`);
      if (!block.topLevel && !block.parent) errors.push(`Nested block "${id}" is missing its parent.`);
    }
    for (const [id, block] of blockEntries) {
      if (!block.topLevel && !referenced.has(id)) errors.push(`Block "${id}" is disconnected from a script.`);
    }

    if (!target.isStage) {
      const flagScripts = blockEntries.filter(([, block]) => block.opcode === "event_whenflagclicked" && block.topLevel);
      if (flagScripts.length === 0) errors.push(`Sprite "${target.name}" has no green-flag script.`);
      for (const [id, block] of flagScripts) {
        if (!block.next || !blocks[block.next]) errors.push(`Sprite "${target.name}" has an empty green-flag script.`);
      }
    }
  }
  return errors;
}

export async function createCheckedProject(rawBlueprint) {
  const blueprint = normalizeBlueprint(rawBlueprint);
  const { project, assets, preview } = buildProject(blueprint);
  const zip = new JSZip();
  zip.file("project.json", JSON.stringify(project));
  for (const asset of assets) zip.file(asset.costume.md5ext, asset.bytes);
  const bytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });

  const reopened = await JSZip.loadAsync(bytes);
  const projectFile = reopened.file("project.json");
  if (!projectFile) throw new Error("Validation failed: project.json is missing.");
  const reopenedProject = JSON.parse(await projectFile.async("string"));
  const errors = validateProject(reopenedProject, reopened);
  for (const target of reopenedProject.targets) {
    for (const costume of target.costumes ?? []) {
      const asset = reopened.file(costume.md5ext);
      if (asset && md5(await asset.async("arraybuffer")) !== costume.assetId) {
        errors.push(`Costume asset "${costume.md5ext}" failed its content check.`);
      }
    }
  }
  if (errors.length) throw new Error(`Validation failed: ${errors.join(" ")}`);

  return {
    bytes,
    filename: `${blueprint.title.replace(/[^a-z0-9-_ ]/gi, "").trim().replace(/\s+/g, "-") || "scratch-project"}.sb3`,
    preview,
    checks: [
      "Scratch 3 archive opened and project JSON parsed.",
      `${blueprint.sprites.length} sprites and ${Object.values(reopenedProject.targets).reduce((count, target) => count + Object.keys(target.blocks).length, 0)} connected blocks checked.`,
      "Every costume and backdrop asset exists and matches its content hash."
    ]
  };
}
