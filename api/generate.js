import { normalizeBlueprint } from "../src/project.js";

const requestLimit = 5_000;
const promptLimit = 1_200;
const rateLimitWindow = 60_000;
const requestsByAddress = new Map();

function sendJson(response, status, value) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff"
  });
  response.end(JSON.stringify(value));
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > requestLimit) {
        reject(Object.assign(new Error("Keep the request under 5 KB."), { status: 413 }));
        request.resume();
      }
    });
    request.on("end", () => {
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(Object.assign(new Error("Request must contain valid JSON."), { status: 400 }));
      }
    });
    request.on("error", reject);
  });
}

function parseModelJson(text) {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  return JSON.parse(cleaned);
}

async function callGemini(prompt, { apiKey, model, fetchImpl }) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const response = await fetchImpl(endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-goog-api-key": apiKey
    },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: "application/json", temperature: 0.8 }
    }),
    signal: AbortSignal.timeout(60_000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = payload.error?.message ?? `Gemini returned HTTP ${response.status}.`;
    throw new Error(`AI request failed: ${String(message).slice(0, 400)}`);
  }
  const text = payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("");
  if (!text) throw new Error("The AI returned an empty project plan.");
  return text;
}

export async function generateBlueprintFromPrompt(
  userPrompt,
  { apiKey = process.env.GEMINI_API_KEY, model = process.env.GEMINI_MODEL || "gemini-2.5-flash", fetchImpl = fetch } = {}
) {
  if (!apiKey) throw new Error("Add GEMINI_API_KEY to your local .env file to enable AI project making.");
  const idea = String(userPrompt ?? "").trim();
  if (!idea || idea.length > promptLimit) throw new Error(`Describe your project in 1–${promptLimit} characters.`);

  let correction = "";
  let lastError;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const prompt = `You are a Scratch 3 project designer. Create a complete playable Scratch project plan from the user's idea.

Return ONLY JSON with this shape:
{
  "title": "short project title",
  "genre": "game or story type",
  "description": "one friendly sentence",
  "backdrop": {"name":"...", "skyColor":"#RRGGBB", "groundColor":"#RRGGBB", "accentColor":"#RRGGBB", "mood":"visual scene keywords such as forest, underwater, candy, city, castle, beach, or space"},
  "sprites": [
    {
      "name":"unique sprite name",
      "kind":"cat|robot|person|alien|dragon|ghost",
      "color":"#RRGGBB",
      "accentColor":"#RRGGBB",
      "accessory":"none|cape|crown|antenna|wings|wizard hat",
      "x":0,
      "y":0,
      "size":100,
      "scripts":[
        {"trigger":"greenFlag|clicked|keyPressed","key":"space","steps":[{"type":"say|think|move|turn|changeX|changeY|setX|setY|glide|wait|repeat|forever|ifTouching|changeScore|setScore|hide|show|bounce","value":10,"target":"Other Sprite","x":0,"y":0,"steps":[]}]}
      ]
    }
  ]
}

Create 2–4 visually distinct sprites, a vivid scene, and a playable experience with multiple meaningful scripts. Include a greenFlag script for every sprite, plus keyboard or click controls where they fit. Make collectible, obstacle, score, and interaction mechanics when they suit the idea. Use nested repeat/forever actions for animation or game loops. Use only supported action fields: say/think use value text; move/turn/changeX/changeY/setX/setY/wait/changeScore/setScore use numeric value; glide uses numeric value, x, and y; repeat uses numeric value and nested steps; forever uses nested steps; ifTouching uses another sprite's exact name as target and nested steps; hide/show/bounce have no fields. Give loops and ifTouching actions non-empty steps. Coordinates should stay within x -220..220 and y -160..160. Keep scripts concise and purposeful.

User's idea:
${idea}
${correction}`;

    try {
      const responseText = await callGemini(prompt, { apiKey, model, fetchImpl });
      return normalizeBlueprint(parseModelJson(responseText));
    } catch (error) {
      lastError = error;
      if (attempt === 0 && (error instanceof SyntaxError || /missing|unsupported|needs|invalid|must be/i.test(error.message))) {
        correction = `Your previous JSON failed validation: ${error.message}. Correct it and return a complete valid project plan.`;
        continue;
      }
      throw error;
    }
  }
  throw new Error(`The AI could not make a valid project after two tries: ${lastError.message}`);
}

function rateLimited(address) {
  const now = Date.now();
  const recent = (requestsByAddress.get(address) ?? []).filter((time) => now - time < rateLimitWindow);
  recent.push(now);
  requestsByAddress.set(address, recent);
  return recent.length > 4;
}

export async function handleApiRequest(request, response, options = {}) {
  if (request.method !== "POST" || request.url !== "/api/generate") {
    sendJson(response, 404, { error: "API route not found." });
    return;
  }
  if (rateLimited(request.socket?.remoteAddress ?? "local")) {
    sendJson(response, 429, { error: "Please wait a minute before generating another project." });
    return;
  }
  try {
    const body = await readJson(request);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      sendJson(response, 400, { error: "Request must be a JSON object with a project prompt." });
      return;
    }
    const blueprint = await generateBlueprintFromPrompt(body.prompt, options);
    sendJson(response, 200, { blueprint });
  } catch (error) {
    const status = error.status ?? (
      error.message.includes("GEMINI_API_KEY") ? 503 :
        error.message.startsWith("Describe your project") ? 400 : 502
    );
    sendJson(response, status, { error: error.message || "Project generation failed." });
  }
}
