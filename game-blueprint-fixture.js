export const gameBlueprint = {
  title: "Star Garden",
  genre: "Arcade adventure",
  description: "Help Nova collect the magic stars and find their way home.",
  backdrop: {
    name: "Moonlit Garden",
    skyColor: "#253b78",
    groundColor: "#427d55",
    accentColor: "#ffe27a",
    mood: "space garden"
  },
  sprites: [
    {
      name: "Nova",
      kind: "dragon",
      color: "#ff925e",
      accentColor: "#ffe5a0",
      accessory: "wings",
      x: -80,
      y: 0,
      size: 110,
      scripts: [
        {
          trigger: "greenFlag",
          steps: [
            { type: "say", value: "Find the stars!" },
            { type: "forever", steps: [{ type: "move", value: 3 }, { type: "bounce" }] }
          ]
        },
        { trigger: "keyPressed", key: "right arrow", steps: [{ type: "changeX", value: 12 }] }
      ]
    },
    {
      name: "Moon Bot",
      kind: "robot",
      color: "#72c9e8",
      accentColor: "#f8f2a0",
      accessory: "antenna",
      x: 90,
      y: -25,
      size: 85,
      scripts: [
        { trigger: "greenFlag", steps: [{ type: "think", value: "The stars are over there!" }] },
        { trigger: "clicked", steps: [{ type: "say", value: "I can help!" }] }
      ]
    },
    {
      name: "Star Gem",
      kind: "alien",
      color: "#ffe27a",
      accentColor: "#fff6be",
      accessory: "crown",
      x: 30,
      y: 80,
      size: 65,
      scripts: [{
        trigger: "greenFlag",
        steps: [
          { type: "show" },
          {
            type: "forever",
            steps: [{
              type: "ifTouching",
              target: "Nova",
              steps: [{ type: "hide" }, { type: "changeScore", value: 1 }]
            }]
          }
        ]
      }]
    }
  ]
};
