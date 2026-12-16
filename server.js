const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = Number(process.env.PORT) || 3000;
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
    if (!fs.existsSync(DB_FILE)) {
      const initial = defaultDb();
      fs.writeFileSync(DB_FILE, JSON.stringify(initial, null, 2));
      return initial;
    }
    const raw = fs.readFileSync(DB_FILE, "utf8");
    const db = raw ? JSON.parse(raw) : defaultDb();
    db.users = db.users && typeof db.users === "object" ? db.users : {};
    db.messages = Array.isArray(db.messages) ? db.messages : [];
    db.groups = Array.isArray(db.groups) ? db.groups : [];
    db.posts = Array.isArray(db.posts) ? db.posts : [];
    db.typing = db.typing && typeof db.typing === "object" ? db.typing : {};
    return db;
  } catch (err) {
    console.error("Falha ao ler db.json, recriando:", err.message);
    const fallback = defaultDb();
    try {
      fs.writeFileSync(DB_FILE, JSON.stringify(fallback, null, 2));
    } catch {}
    return fallback;
  }
}

function saveDb(db) {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
  } catch (err) {
    console.error("Falha ao salvar db.json:", err.message);
  }
}

function saveImg(dataUrl) {
  const m = String(dataUrl || "").match(
    /^data:image\/(png|jpe?g|gif|webp);base64,(.+)$/i
  );
  if (!m) return "";
  const ext = m[1].toLowerCase() === "jpeg" ? "jpg" : m[1].toLowerCase();
  const f = Date.now() + "_" + crypto.randomBytes(3).toString("hex") + "." + ext;
  fs.writeFileSync(path.join(UP_DIR, f), Buffer.from(m[2], "base64"));
  return "/uploads/" + f;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    let size = 0;
    let settled = false;

    const done = (err, val) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(val);
    };

    req.on("data", (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > 8e6) {
        req.destroy();
        return done(new Error("Payload grande demais"));
      }
      raw += chunk;
    });

    req.on("end", () => {
      if (!raw) return done(null, {});
      try {
        done(null, JSON.parse(raw));
      } catch {
        done(new Error("JSON inválido"));
      }
    });

    req.on("error", (err) => done(err));
    req.on("aborted", () => done(new Error("Requisição cancelada")));
  });
}

function sendJson(res, status, payload) {
  if (res.writableEnded) return;
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function authUser(db, nick, pass, now) {
  const cleanNick = String(nick || "").trim();
  const cleanPass = String(pass || "").trim();
  if (!cleanNick || !cleanPass) return { error: "Nick e senha obrigatórios" };
  const u = db.users[cleanNick];
  if (!u) return { error: "Usuário não encontrado" };
  if (u.passHash !== hash(cleanPass)) return { error: "Senha incorreta" };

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

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url || "/", "http://127.0.0.1");
    const pathname = urlObj.pathname;
    const now = Date.now();

    if (req.method === "GET" && pathname === "/") {
      if (!fs.existsSync(HTML_FILE)) {
        res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
        return res.end("Arquivo index.html não encontrado na raiz.");
      }
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      });
      return fs.createReadStream(HTML_FILE).pipe(res);
    }

    if (req.method === "GET" && pathname.startsWith("/uploads/")) {
      const fileName = path.basename(pathname);
      const fullPath = path.join(UP_DIR, fileName);
      if (!fs.existsSync(fullPath)) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        return res.end("Arquivo não encontrado");
      }
      const ext = path.extname(fileName).toLowerCase();
      const mime =
        ext === ".png"
          ? "image/png"
          : ext === ".gif"
          ? "image/gif"
          : ext === ".webp"
          ? "image/webp"
          : "image/jpeg";
      res.writeHead(200, { "Content-Type": mime });
      return fs.createReadStream(fullPath).pipe(res);
    }

    if (req.method === "GET" && pathname === "/api/state") {
      const db = loadDb();
      const auth = authUser(
        db,
        urlObj.searchParams.get("nick"),
        urlObj.searchParams.get("pass"),
        now
      );
      if (auth.error) return sendJson(res, 401, { error: auth.error });

      let stateChanged = false;
      for (const u of Object.values(db.users)) {
        const st = calcStars(u, now);
        if (
          u.stars !== st.stars ||
          u.days !== st.days ||
          u.rgb !== st.rgb
        ) {
          u.stars = st.stars;
          u.days = st.days;
          u.rgb = st.rgb;
          stateChanged = true;
        }
        if (
          u.status !== "Offline" &&
          u.lastPing &&
          now - Number(u.lastPing) > 45000
        ) {
          u.status = "Offline";
          stateChanged = true;
        }
      }
      if (stateChanged) saveDb(db);
      return sendJson(res, 200, db);
    }

    if (req.method === "POST" && pathname === "/api/login") {
      const body = await readBody(req);
      const nick = String(body.nick || "").trim();
      const pass = String(body.pass || "").trim();
      if (!nick || !pass) {
        return sendJson(res, 400, { error: "Preencha nick e senha" });
      }

      const db = loadDb();
      if (!db.users[nick]) {
        db.users[nick] = {
          nick,
          passHash: hash(pass),
          status: "Online",
          subnick: "",
          color: "#000080",
          bio: "",
          avatar: "",
          activeMs: 0,
          stars: 0,
          days: 0,
          rgb: false,
          lastPing: now,
          lastActiveAt: now,
        };
        saveDb(db);
        console.log("Usuário criado:", nick);
        return sendJson(res, 200, db.users[nick]);
      }

      const auth = authUser(db, nick, pass, now);
      if (auth.error) return sendJson(res, 401, { error: auth.error });
      saveDb(db);
      console.log("Login ok:", nick);
      return sendJson(res, 200, auth.user);
    }

    if (req.method === "POST" && pathname === "/api/st") {
      const body = await readBody(req);
      const db = loadDb();
      const auth = authUser(db, body.nick, body.pass, now);
      if (auth.error) return sendJson(res, 401, { error: auth.error });
      if (["Online", "Away", "AFK", "Offline"].includes(body.status)) {
        auth.user.status = body.status;
      }
      saveDb(db);
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === "POST" && pathname === "/api/pr") {
      const body = await readBody(req);
      const db = loadDb();
      const auth = authUser(db, body.nick, body.pass, now);
      if (auth.error) return sendJson(res, 401, { error: auth.error });
      auth.user.subnick = String(body.subnick || "").slice(0, 80);
      auth.user.color = String(body.color || "#000080").slice(0, 20);
      auth.user.bio = String(body.bio || "").slice(0, 160);
      if (body.avatarData) {
        const saved = saveImg(body.avatarData);
        if (saved) auth.user.avatar = saved;
      }
      saveDb(db);
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === "POST" && pathname === "/api/grp") {
      const body = await readBody(req);
      const db = loadDb();
      const auth = authUser(db, body.nick, body.pass, now);
      if (auth.error) return sendJson(res, 401, { error: auth.error });
      const name = String(body.name || "").trim().slice(0, 30);
      const invited = Array.from(
        new Set(Array.isArray(body.members) ? body.members : [])
      );
      const members = Array.from(new Set([auth.user.nick, ...invited])).slice(
        0,
        5
      );
      if (!name) {
        return sendJson(res, 400, { error: "Informe um nome para o grupo" });
      }
      const group = {
        id: "grp_" + Date.now() + "_" + crypto.randomBytes(2).toString("hex"),
        name,
        owner: auth.user.nick,
        members,
      };
      db.groups.push(group);
      saveDb(db);
      return sendJson(res, 200, { ok: true, group });
    }

    if (req.method === "POST" && pathname === "/api/pub") {
      const body = await readBody(req);
      const db = loadDb();
      const auth = authUser(db, body.nick, body.pass, now);
      if (auth.error) return sendJson(res, 401, { error: auth.error });
      const text = String(body.text || "").trim().slice(0, 500);
      const image = body.imageData ? saveImg(body.imageData) : "";
      if (!text && !image) {
        return sendJson(res, 400, { error: "Escreva algo ou envie uma foto" });
      }
      db.posts.push({
        id: "post_" + Date.now() + "_" + crypto.randomBytes(2).toString("hex"),
        from: auth.user.nick,
        color: auth.user.color,
        rgb: auth.user.rgb,
        text,
        image,
        time: dataHora(new Date(now)),
        reactions: { like: 0, heart: 0 },
      });
      saveDb(db);
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === "POST" && pathname === "/api/react") {
      const body = await readBody(req);
      const db = loadDb();
      const auth = authUser(db, body.nick, body.pass, now);
      if (auth.error) return sendJson(res, 401, { error: auth.error });
      const post = db.posts.find((p) => p.id === body.postId);
      if (post && (body.tag === "like" || body.tag === "heart")) {
        post.reactions = post.reactions || { like: 0, heart: 0 };
        post.reactions[body.tag] = (post.reactions[body.tag] || 0) + 1;
        saveDb(db);
      }
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === "POST" && pathname === "/api/typ") {
      const body = await readBody(req);
      const db = loadDb();
      const auth = authUser(db, body.nick, body.pass, now);
      if (auth.error) return sendJson(res, 401, { error: auth.error });
      db.typing[auth.user.nick] = {
        nick: auth.user.nick,
        roomId: String(body.roomId || "geral"),
        at: now,
      };
      saveDb(db);
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === "POST" && pathname === "/api/msg") {
      const body = await readBody(req);
      const db = loadDb();
      const auth = authUser(db, body.nick, body.pass, now);
      if (auth.error) return sendJson(res, 401, { error: auth.error });
      const text = String(body.text || "").trim().slice(0, 600);
      const gif = String(body.gif || "").startsWith("data:image/svg+xml")
        ? String(body.gif)
        : "";
      if (!text && !gif) return sendJson(res, 400, { error: "Mensagem vazia" });
      db.messages.push({
        id: "msg_" + Date.now() + "_" + crypto.randomBytes(2).toString("hex"),
        roomId: String(body.roomId || "geral"),
        from: auth.user.nick,
        color: auth.user.color,
        rgb: auth.user.rgb,
        vip: Boolean(body.vip),
        text,
        gif,
        time: hora(new Date(now)),
      });
      if (db.messages.length > 300) {
        db.messages = db.messages.slice(-300);
      }
      saveDb(db);
      return sendJson(res, 200, { ok: true });
    }

    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Rota não encontrada");
  } catch (err) {
    console.error("Erro na requisição:", err.message);
    sendJson(res, 400, { error: err.message || "Erro na requisição" });
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log("Servidor rodando na porta " + PORT);
});
    
