# Scratch Project Maker

A browser-based starter project maker that creates a Scratch 3 `.sb3` file and only enables the download after validating the archive, project structure, green-flag script behavior, block links, and costume asset hashes.

The generated project has a Stage, a sprite with a simple costume, and a script that makes the sprite say your message when the green flag is clicked. Projects are created locally in your browser.

## Run locally

```sh
npm install
npm run dev
```

Open the local URL printed by Vite. To run the checks and production build:

```sh
npm test
npm run build
```
