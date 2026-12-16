const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = process.env.PORT || 3000;
const HTML_FILE = path.join(__dirname, "index.html");
const DB_FILE = path.join(__dirname, "db.json");
const UP_DIR = path.join(__dirname, "uploads");

if (!fs.existsSync(UP_DIR)) {
  fs.mkdirSync(UP_DIR, { recursive: true });
}

const MILESTONES = [3, 5, 10, 25, 45];
const DAY_MS = 86400000;

const hora = (d) => d.toTimeString().slice(0, 5);
const dataHora = (d) =>
  String(d.getDate()).padStart(2, "0") +
  "/" +
  String(d.getMonth() + 1).padStart(2, "0") +
  " às " +
  hora(d);
const hash = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");

function calcStars(u, now) {
  let activeMs = Number(u.activeMs || 0);
  if (u.status !== "Offline" && u.lastPing) {
    activeMs += Math.min(Math.max(0, now - Number(u.lastPing)), 15000);
  }
  const days = activeMs / DAY_MS;
  let earned = 0;
  for (const m of MILESTONES) {
    if (days >= m) earned++;
  }
  const idleDays = u.lastActiveAt
    ? Math.max(0, (now - Number(u.lastActiveAt)) / DAY_MS)
    : 0;
  const decay = idleDays >= 2 ? Math.floor(idleDays / 2) : 0;
  const stars = Math.max(0, Math.min(5, earned - decay));
  return { stars, days: Number(days.toFixed(1)), activeMs, rgb: stars >= 5 };
}

function defaultDb() {
  return {
    users: {},
    messages: [
      {
        id: "1",
        roomId: "geral",
        from: "Sistema_2007",
        color: "#000080",
        text: "Bem-vindo ao Chat 2007!",
        time: hora(new Date()),
      },
    ],
    groups: [],
    posts: [],
    typing: {},
  };
}

function loadDb() {
  try {
    if (!fs.existsSync(DB
                       
