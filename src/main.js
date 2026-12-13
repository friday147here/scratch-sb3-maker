import { createCheckedProject } from "./project.js";
import "./style.css";

const form = document.querySelector("#project-form");
const promptInput = document.querySelector("#prompt");
const characterCount = document.querySelector("#character-count");
const result = document.querySelector("#result");
const status = document.querySelector("#result-status");
const checkList = document.querySelector("#check-list");
const downloadLink = document.querySelector("#download-link");
const submitButton = document.querySelector("#make-project");
const emptyPreview = document.querySelector("#empty-preview");
const projectPreview = document.querySelector("#project-preview");
const backdropPreview = document.querySelector("#backdrop-preview");
const spriteLayer = document.querySelector("#sprite-layer");
let downloadUrl;
let previewUrls = [];

function clearGeneratedContent() {
  if (downloadUrl) URL.revokeObjectURL(downloadUrl);
  for (const url of previewUrls) URL.revokeObjectURL(url);
  downloadUrl = undefined;
  previewUrls = [];
  downloadLink.hidden = true;
  projectPreview.hidden = true;
  emptyPreview.hidden = false;
  spriteLayer.replaceChildren();
  checkList.replaceChildren();
}

function makeImageUrl(svg) {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  previewUrls.push(url);
  return url;
}

function displayPreview(checked) {
  const { preview } = checked;
  backdropPreview.src = makeImageUrl(preview.backdropSvg);
  spriteLayer.replaceChildren();
  for (const sprite of preview.sprites) {
    const image = document.createElement("img");
    image.className = "stage-sprite";
    image.alt = sprite.name;
    image.src = makeImageUrl(sprite.svg);
    image.style.left = `${((sprite.x + 240) / 480) * 100}%`;
    image.style.top = `${((180 - sprite.y) / 360) * 100}%`;
    image.style.width = `${Math.max(14, Math.min(42, sprite.size * 0.26))}%`;
    spriteLayer.append(image);

    const chip = document.createElement("span");
    chip.className = "sprite-chip";
    chip.textContent = sprite.name;
    document.querySelector("#sprite-chips").append(chip);
  }
  document.querySelector("#preview-title").textContent = preview.title;
  document.querySelector("#preview-genre").textContent = preview.genre;
  document.querySelector("#preview-description").textContent = preview.description;
  projectPreview.hidden = false;
  emptyPreview.hidden = true;
}

promptInput.addEventListener("input", () => {
  characterCount.textContent = String(promptInput.value.length);
});

document.querySelectorAll(".prompt-chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    promptInput.value = chip.dataset.prompt;
    promptInput.dispatchEvent(new Event("input"));
    promptInput.focus();
  });
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  clearGeneratedContent();
  document.querySelector("#sprite-chips").replaceChildren();
  result.hidden = false;
  status.className = "status";
  status.textContent = "Dreaming up characters, scenery, and game logic…";
  submitButton.disabled = true;
  submitButton.querySelector("span:nth-child(2)").textContent = "Making your world…";

  try {
    const response = await fetch("/api/generate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt: promptInput.value })
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "AI project generation failed.");

    status.textContent = "Building the Scratch project and checking every script and graphic…";
    const checked = await createCheckedProject(payload.blueprint);
    displayPreview(checked);
    for (const check of checked.checks) {
      const item = document.createElement("li");
      item.textContent = `✓ ${check}`;
      checkList.append(item);
    }

    downloadUrl = URL.createObjectURL(new Blob([checked.bytes], { type: "application/zip" }));
    downloadLink.href = downloadUrl;
    downloadLink.download = checked.filename;
    downloadLink.hidden = false;
    status.classList.add("success");
    status.textContent = "All checks passed. Your project is ready to open in Scratch!";
  } catch (error) {
    status.classList.add("failure");
    status.textContent = error instanceof Error ? error.message : "The project could not be generated.";
  } finally {
    submitButton.disabled = false;
    submitButton.querySelector("span:nth-child(2)").textContent = "Make my project";
  }
});
