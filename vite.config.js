import { defineConfig, loadEnv } from "vite";
import { handleApiRequest } from "./api/generate.js";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  if (env.GEMINI_API_KEY) process.env.GEMINI_API_KEY = env.GEMINI_API_KEY;
  if (env.GEMINI_MODEL) process.env.GEMINI_MODEL = env.GEMINI_MODEL;

  return {
    plugins: [{
      name: "scratch-maker-api",
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          if (request.url?.startsWith("/api/")) {
            handleApiRequest(request, response);
            return;
          }
          next();
        });
      }
    }]
  };
});
