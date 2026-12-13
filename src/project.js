import JSZip from "jszip";
import SparkMD5 from "spark-md5";

const encoder = new TextEncoder();

function makeCostumeSvg(label, color) {
  const safeLabel = label.replace(/[<>&"']/g, "");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120"><circle cx="60" cy="60" r="52" fill="${color}"/><circle cx="43" cy="49" r="5" fill="#222"/><circle cx="77" cy="49" r="5" fill="#222"/><path d="M43 74q17 16 34 0" fill="none" stroke="#222" stroke-width="4" stroke-linecap="round"/><title>${safeLabel}</title></svg>`;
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

export function validateProject(project, archive) {
  const errors = [];
  if (!project || !Array.isArray(project.targets) || project.targets.length < 2) {
    return ["Project must have a Stage and at least one sprite."];
  }
  if (project.targets[0].isStage !== true) errors.push("The Stage must be the first target.");
  if (!project.meta || project.meta.semver !== "3.0.0") errors.push("Scratch 3 project metadata is missing.");

  const targetNames = new Set();
  const blockIds = new Set();
  for (const target of project.targets) {
    if (typeof target.name !== "string" || !target.name.trim()) errors.push("Every target needs a name.");
    if (targetNames.has(target.name)) errors.push(`Target name "${target.name}" is duplicated.`);
    targetNames.add(target.name);

    for (const costume of target.costumes ?? []) {
      if (!costume.assetId || costume.md5ext !== `${costume.assetId}.${costume.dataFormat}`) {
        errors.push(`Costume "${costume.name}" has an invalid asset filename.`);
      }
      if (!archive || !archive.file(costume.md5ext)) {
        errors.push(`Costume asset "${costume.md5ext}" is missing from the archive.`);
      }
    }

    for (const [id, block] of Object.entries(target.blocks ?? {})) {
      if (blockIds.has(id)) errors.push(`Block ID "${id}" is duplicated.`);
      blockIds.add(id);
      if (block.next && !target.blocks[block.next]) errors.push(`Block "${id}" points to a missing next block.`);
      if (block.parent && !target.blocks[block.parent]) errors.push(`Block "${id}" points to a missing parent block.`);
      for (const input of Object.values(block.inputs ?? {})) {
        if (Array.isArray(input) && typeof input[1] === "string" && !target.blocks[input[1]]) {
          errors.push(`Block "${id}" points to a missing input block.`);
        }
      }
    }

    if (!target.isStage) {
      const flagScripts = Object.entries(target.blocks ?? {}).filter(
        ([, block]) => block.opcode === "event_whenflagclicked" && block.topLevel === true
      );
      if (flagScripts.length === 0) {
        errors.push(`Sprite "${target.name}" has no green-flag script.`);
      }
      for (const [id, block] of flagScripts) {
        const sayBlock = target.blocks[block.next];
        const message = sayBlock?.inputs?.MESSAGE?.[1];
        if (
          sayBlock?.opcode !== "looks_say" ||
          sayBlock.parent !== id ||
          !Array.isArray(message) ||
          message[0] !== 10 ||
          typeof message[1] !== "string" ||
          !message[1].trim()
        ) {
          errors.push(`Sprite "${target.name}" does not have a working green-flag say script.`);
        }
      }
    }
  }
  return errors;
}

export async function createCheckedProject({ projectName, spriteName, message }) {
  const cleanProjectName = projectName.trim();
  const cleanSpriteName = spriteName.trim();
  const cleanMessage = message.trim();
  if (!cleanProjectName || !cleanSpriteName || !cleanMessage) {
    throw new Error("Please fill in all fields before making a project.");
  }

  const spriteImage = makeCostumeSvg(cleanSpriteName, "#ffab19");
  const backdropImage = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360" viewBox="0 0 480 360"><rect width="480" height="360" fill="#87ceeb"/><path d="M0 270q100-60 200 0t280 0v90H0z" fill="#80c25a"/></svg>`;
  const spriteAsset = makeCostume("costume1", spriteImage, 60, 60);
  const backdropAsset = makeCostume("backdrop1", backdropImage, 240, 180);
  const greenFlagId = "green-flag";
  const sayId = "say-message";

  const project = {
    targets: [
      {
        isStage: true,
        name: "Stage",
        variables: {},
        lists: {},
        broadcasts: {},
        blocks: {},
        comments: {},
        currentCostume: 0,
        costumes: [backdropAsset.costume],
        sounds: [],
        volume: 100,
        layerOrder: 0,
        tempo: 60,
        videoTransparency: 50,
        videoState: "on",
        textToSpeechLanguage: null
      },
      {
        isStage: false,
        name: cleanSpriteName,
        variables: {},
        lists: {},
        broadcasts: {},
        blocks: {
          [greenFlagId]: {
            opcode: "event_whenflagclicked",
            next: sayId,
            parent: null,
            inputs: {},
            fields: {},
            shadow: false,
            topLevel: true,
            x: 180,
            y: 120
          },
          [sayId]: {
            opcode: "looks_say",
            next: null,
            parent: greenFlagId,
            inputs: { MESSAGE: [1, [10, cleanMessage]] },
            fields: {},
            shadow: false,
            topLevel: false
          }
        },
        comments: {},
        currentCostume: 0,
        costumes: [spriteAsset.costume],
        sounds: [],
        volume: 100,
        layerOrder: 1,
        visible: true,
        x: 0,
        y: 0,
        size: 100,
        direction: 90,
        draggable: false,
        rotationStyle: "all around"
      }
    ],
    monitors: [],
    extensions: [],
    meta: {
      semver: "3.0.0",
      vm: "0.2.0",
      agent: "scratch-sb3-maker"
    }
  };

  const zip = new JSZip();
  zip.file("project.json", JSON.stringify(project));
  zip.file(spriteAsset.costume.md5ext, spriteAsset.bytes);
  zip.file(backdropAsset.costume.md5ext, backdropAsset.bytes);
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
    filename: `${cleanProjectName.replace(/[^a-z0-9-_ ]/gi, "").trim().replace(/\s+/g, "-") || "scratch-project"}.sb3`,
    checks: [
      "Project JSON reopened successfully.",
      "Stage, sprite, and Scratch blocks are connected.",
      "Costume and backdrop assets exist and match their content hashes."
    ]
  };
}
