import { createCheckedProject } from "./project.js";
import "./style.css";

const form = document.querySelector("#project-form");
const result = document.querySelector("#result");
const status = document.querySelector("#result-status");
const checkList = document.querySelector("#check-list");
const downloadLink = document.querySelector("#download-link");
const submitButton = document.querySelector("#make-project");
let currentUrl;

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  result.hidden = false;
  downloadLink.hidden = true;
  checkList.replaceChildren();
  status.className = "status";
  status.textContent = "Making your project and checking it…";
  submitButton.disabled = true;
  if (currentUrl) URL.revokeObjectURL(currentUrl);

  try {
    const checked = await createCheckedProject({
      projectName: form.elements.projectName.value,
      spriteName: form.elements.spriteName.value,
      message: form.elements.message.value
    });
    for (const check of checked.checks) {
      const item = document.createElement("li");
      item.textContent = `✓ ${check}`;
      checkList.append(item);
    }
    currentUrl = URL.createObjectURL(new Blob([checked.bytes], { type: "application/zip" }));
    downloadLink.href = currentUrl;
    downloadLink.download = checked.filename;
    downloadLink.hidden = false;
    status.classList.add("success");
    status.textContent = "All checks passed. Your Scratch project is ready!";
  } catch (error) {
    status.classList.add("failure");
    status.textContent = error instanceof Error ? error.message : "The project could not be checked.";
  } finally {
    submitButton.disabled = false;
  }
});
