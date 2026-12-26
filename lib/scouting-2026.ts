// The 2026 game (REBUILT) as a starting season pack, for practice and as the base for the next one.
import type { Pack, Question } from "./scouting";

const activity: Question = {
  id: "doing", type: "activity", label: "What is it doing now?",
  options: [{ id: "score", label: "Scoring" }, { id: "collect", label: "Collecting" }, { id: "defend", label: "Defending", defends: true }, { id: "pass", label: "Passing" }],
};

export const PACK_2026: Pack = {
  game: "REBUILT",
  timing: [
    { id: "auto", label: "Auto", seconds: 20, step: "auto" },
    { id: "trans", label: "Transition", seconds: 10, step: "teleop", note: "Both hubs are active" },
    { id: "s1", label: "Shift 1", seconds: 25, step: "teleop" },
    { id: "s2", label: "Shift 2", seconds: 25, step: "teleop" },
    { id: "s3", label: "Shift 3", seconds: 25, step: "teleop" },
    { id: "s4", label: "Shift 4", seconds: 25, step: "teleop" },
    { id: "end", label: "Endgame", seconds: 30, step: "end", note: "Both hubs are active" },
  ],
  match: {
    start: [
      { id: "spot", type: "spot", label: "Where does the robot start?", help: "Tap or drag it to the right place" },
      { id: "noshow", type: "yesno", label: "Didn't show up", alert: true },
    ],
    auto: [
      { id: "path", type: "path", label: "Draw the path with your finger", help: "Tap a place to say what happened there",
        options: [{ id: "pick", label: "Picked up fuel" }, { id: "shoot", label: "Shot at the hub" }, { id: "climb", label: "Climbed" }, { id: "stuck", label: "Got stuck" }, { id: "crash", label: "Hit another robot" }] },
      { id: "afuel", type: "counter", label: "Fuel scored in auto", steps: [1, 5], points: 1, big: true },
      { id: "amiss", type: "counter", label: "Missed in auto", steps: [1, 5] },
      { id: "aclimb", type: "yesno", label: "Climbed level 1", points: 15 },
      { id: "still", type: "yesno", label: "Didn't move", alert: true },
    ],
    teleop: [
      { id: "fuel", type: "counter", label: "Fuel scored", help: "Only count while their hub is active", steps: [1, 5, 10], points: 1, big: true },
      { id: "miss", type: "counter", label: "Missed", steps: [1, 5] },
      activity,
      { id: "minor", type: "counter", label: "Minor fouls", steps: [1], costs: 5 },
      { id: "major", type: "counter", label: "Major fouls", steps: [1], costs: 15 },
      { id: "broke", type: "yesno", label: "Broke down or tipped", alert: true },
    ],
    end: [
      { id: "efuel", type: "counter", label: "Fuel scored in endgame", steps: [1, 5, 10], points: 1, big: true },
      { id: "climb", type: "one", label: "Climb", options: [{ id: "no", label: "Didn't try" }, { id: "fail", label: "Tried, failed" }, { id: "l1", label: "Level 1", points: 10 }, { id: "l2", label: "Level 2", points: 20 }, { id: "l3", label: "Level 3", points: 30 }] },
      { id: "ctime", type: "stopwatch", label: "Climb time", help: "Start when it reaches the tower, stop when it's off the ground" },
    ],
    notes: [
      { id: "drive", type: "rating", label: "Driving" },
      { id: "defense", type: "rating", label: "Defense", help: "Leave empty if it didn't defend" },
      { id: "note", type: "text", label: "Anything else?", help: "Strengths, problems, how it plays with others" },
    ],
  },
  pit: [
    { id: "robot", title: "Robot", qs: [
      { id: "pdrive", type: "one", label: "Drivetrain", options: [{ id: "swerve", label: "Swerve" }, { id: "tank", label: "Tank" }, { id: "mec", label: "Mecanum" }, { id: "other", label: "Other" }] },
      { id: "pweight", type: "number", label: "Weight (lb)" },
      { id: "phold", type: "number", label: "How much fuel can it hold?" },
      { id: "ptrench", type: "yesno", label: "Fits under the trench" },
      { id: "pclimb", type: "many", label: "Climbs to", options: [{ id: "l1", label: "Level 1" }, { id: "l2", label: "Level 2" }, { id: "l3", label: "Level 3" }] },
    ] },
    { id: "auto", title: "Autos", qs: [
      { id: "pautos", type: "number", label: "How many autos do they have?" },
      { id: "pspot", type: "spot", label: "Where does their best auto start?", help: "On the blue side, whichever color they are" },
      { id: "ppath", type: "path", label: "Draw their best auto", options: [{ id: "pick", label: "Picks up fuel" }, { id: "shoot", label: "Shoots" }, { id: "climb", label: "Climbs" }] },
      { id: "pafuel", type: "number", label: "Fuel they usually score in auto" },
    ] },
    { id: "plan", title: "Strategy", qs: [
      { id: "prole", type: "many", label: "What do they like to do?", options: [{ id: "score", label: "Score" }, { id: "pass", label: "Pass" }, { id: "defend", label: "Defend" }] },
      { id: "pexp", type: "rating", label: "Drive team experience" },
      { id: "pask", type: "text", label: "What do they want in a partner?" },
    ] },
    { id: "rely", title: "Reliability", qs: [
      { id: "pbroke", type: "text", label: "What has broken this season?" },
      { id: "pvision", type: "yesno", label: "Uses a camera to aim" },
      { id: "pnote", type: "text", label: "Anything else?" },
    ] },
  ],
  field: { drawing: "rebuilt", image: null, turn: "rotate" },
};
