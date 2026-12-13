# Scratch Studio

Turn a game or story idea into a Scratch 3 `.sb3` project. Gemini creates the project plan; the maker turns it into Scratch sprites, vector costumes, a backdrop, keyboard/click controls, and connected Scratch blocks. It builds a stage preview and only reveals the download after reopening and validating the archive, script links, and asset hashes.

Generated projects can include up to five sprites and scripts with green-flag, click, and key-press events; movement, speech, waits, loops, gliding, collision checks, collectible hiding, and a visible score. The app creates its own SVG character art and scenic backdrops from the AI's design choices instead of embedding model-generated markup.

## Set up the free-tier Gemini API

1. Get an API key from [Google AI Studio](https://aistudio.google.com/apikey).
2. Copy `.env.example` to `.env` and set `GEMINI_API_KEY` to your key. Do not commit or share the key.
3. Run:

   ```sh
   npm install
   npm run dev
   ```

Open the local address printed by Vite. The browser sends the idea to the local server; only the server sends it to Gemini, and the key is never included in the browser bundle. Gemini free-tier limits and availability are controlled by Google.

For production, build the front end and run the Node server with the same environment variable:

```sh
npm run build
npm start
```

Run the project and API validation tests with `npm test`.
