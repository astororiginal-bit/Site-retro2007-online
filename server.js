const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = process.env.PORT || 3000;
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
    activeMs += Math.min(now - Number(u.lastPing), 15000);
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

function loadDb() {
  if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(
      DB_FILE,
      JSON.stringify(
        {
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
        },
        null,
        2
      )
    );
  }
  const db = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
  db.users = db.users || {};
  db.messages = db.messages || [];
  db.groups = db.groups || [];
  db.posts = db.posts || [];
  db.typing = db.typing || {};
  return db;
}

const saveDb = (db) => fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));

function saveImg(dataUrl) {
  const m = String(dataUrl || "").match(
    /^data:image\/(png|jpe?g|gif|webp);base64,(.+)$/i
  );
  if (!m) return "";
  const ext = m[1].toLowerCase() === "jpeg" ? "jpg" : m[1].toLowerCase();
  const f =
    Date.now() + "_" + crypto.randomBytes(3).toString("hex") + "." + ext;
  fs.writeFileSync(path.join(UP_DIR, f), Buffer.from(m[2], "base64"));
  return "/uploads/" + f;
}

function readBody(req) {
  return new Promise((res, rej) => {
    let b = "";
    let n = 0;
    req.on("data", (c) => {
      n += c.length;
      if (n > 8e6) {
        rej(new Error("Grande demais"));
        return req.destroy();
      }
      b += c;
    });
    req.on("end", () => {
      try {
        res(b ? JSON.parse(b) : {});
      } catch {
        rej(new Error("JSON inválido"));
      }
    });
  });
}

function authUser(db, nick, pass, now) {
  const cleanNick = String(nick || "").trim();
  if (!cleanNick || !pass) return { error: "Nick e senha obrigatórios" };
  const u = db.users[cleanNick];
  if (!u) return { error: "Usuário não encontrado" };
  if (u.passHash !== hash(pass)) return { error: "Senha incorreta" };

  const stats = calcStars(u, now);
  u.activeMs = stats.activeMs;
  u.stars = stats.stars;
  u.days = stats.days;
  u.rgb = stats.rgb;
  u.lastPing = now;
  u.lastActiveAt = now;
  if (u.status === "Offline") u.status = "Online";
  return { user: u };
}

function jsonRes(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON
