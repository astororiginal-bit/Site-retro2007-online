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

function sendJson(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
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

const HTML = [
  "<!DOCTYPE html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Instant Chat 2007</title>",
  "<style>body{margin:0;padding:6px;background:#1c2024;font-family:Tahoma,sans-serif;font-size:12px}.win{max-width:920px;margin:auto;background:#c0c0c0;border:2px outset #fff}.bar{background:linear-gradient(90deg,#000080,#1084d0);color:#fff;padding:4px 6px;font-weight:bold;display:flex;justify-content:space-between}.menu{display:flex;flex-wrap:wrap;gap:4px;padding:4px;border-bottom:1px solid #808080;align-items:center}.grid{display:grid;grid-template-columns:245px 1fr;gap:6px;padding:6px}@media(max-width:680px){.grid{grid-template-columns:1fr}}.box{background:#e8e8e8;border:2px inset #999;padding:6px}.log{height:230px;overflow-y:auto;background:#dcdcdc;border:2px inset #999;padding:6px;margin-bottom:6px}.item{padding:5px;border-bottom:1px dotted #999;cursor:pointer}.item.sel{background:#000080;color:#fff}button,input,select,textarea{font-family:inherit;font-size:12px;padding:4px}button{background:#c0c0c0;border:2px outset #fff;cursor:pointer}button:disabled{opacity:.55;cursor:not-allowed}.tab{display:none}.tab.on{display:block}.post{background:#f2f2f2;border:1px solid #808080;padding:6px;margin-bottom:6px}.post img,.chat-gif{max-width:190px;max-height:150px;display:block;margin-top:4px;border:1px solid #555}.stars{color:#b87700;font-weight:bold;letter-spacing:1px}.rgb-nick{font-weight:bold;animation:rgb2007 1.6s linear infinite}@keyframes rgb2007{0%{color:#ff0040}25%{color:#00a2ff}50%{color:#19c337}75%{color:#ff8800}100%{color:#ff0040}}.pop{display:none;background:#d4d0c8;border:1px solid #808080;padding:4px;margin-bottom:6px;gap:6px;flex-wrap:wrap}.dock{max-width:920px;margin:10px auto 0;background:#c0c0c0;border:2px outset #fff;padding:8px;color:#000}.dock-grid{display:grid;grid-template-columns:260px 1fr;gap:8px;margin-top:6px}@media(max-width:680px){.dock-grid{grid-template-columns:1fr}}.av-box{width:54px;height:54px;object-fit:cover;border:2px inset #999;background:#fff;flex-shrink:0}.prog-wrap{height:10px;background:#fff;border:1px inset #808080;margin:3px 0 6px;overflow:hidden}.prog-bar{height:100%;background:linear-gradient(90deg,#000080,#19c337);width:0%}.badge-vip{background:#000080;color:#ffd700;padding:1px 5px;font-size:10px;font-weight:bold;border:1px solid #fff;margin-left:4px}#login{position:fixed;inset:0;background:rgba(0,0,0,.75);display:flex;align-items:center;justify-content:center;padding:10px;z-index:50}</style></head><body>",
  "<div id=\"login\"><div class=\"win\" style=\"width:320px\"><div class=\"bar\"><span>Instant Chat 2007 — Entrar</span><span>X</span></div><div style=\"padding:10px\">Nick:<br><input id=\"lNick\" style=\"width:100%\"><br><br>Senha:<br><input type=\"password\" id=\"lPass\" style=\"width:100%\"><br><br><button style=\"width:100%;font-weight:bold\" onclick=\"login()\">Entrar / Criar</button><p id=\"lErr\" style=\"color:#900;font-weight:bold\"></p></div></div></div>",
  "<div class=\"win\" id=\"mainWin\"><div class=\"bar\"><span>Instant Chat — Chat with Contacts (v2007)</span><span id=\"clk\">--:--</span></div><div class=\"menu\"><button onclick=\"aba('chat')\">Chat</button><button onclick=\"aba('mural')\">Mural</button><button onclick=\"aba('perfil')\">Perfil</button><button onclick=\"aba('grupo')\">Grupo (até 5)</button><button onclick=\"toggleMute()\" id=\"mBtn\">Som: ON</button><button style=\"margin-left:auto;font-weight:bold\" onclick=\"aba('pub')\">[ + ] Publicar</button></div>",
  "<div class=\"grid\"><div class=\"box\"><b id=\"meN\">---</b> <span id=\"meSts\" class=\"stars\"></span> (<select id=\"mySt\" onchange=\"setSt()\"><option>Online</option><option>Away</option><option>AFK</option><option>Offline</option></select>)<br><small id=\"meSub\"></small><br><small id=\"meDays\" style=\"color:#444\"></small><hr><div class=\"item sel\" id=\"roomGeral\" onclick=\"sala('public','geral','Chat Geral')\"><b># Chat Geral</b></div><div id=\"grps\"></div><b>Online</b><div id=\"onL\"></div><b>Offline</b><div id=\"offL\"></div></div>",
  "<div class=\"box\"><div id=\"t_chat\" class=\"tab on\"><b id=\"cTit\">Chat Geral</b> <span id=\"cAct\"></span><br><small id=\"cSub\">Sala pública</small><br><small id=\"typBar\" style=\"color:#000080;font-style:italic\"></small><div class=\"log\" id=\"log\"></div><div class=\"pop\" id=\"gifBar\"></div><div class=\"pop\" id=\"emoBar\"><button onclick=\"addTxt(' :) ')\">:)</button><button onclick=\"addTxt(' :D ')\">:D</button><button onclick=\"addTxt(' ;P ')\">;P</button><button onclick=\"addTxt(' <3 ')\">&lt;3</button><button onclick=\"addTxt(' (y) ')\">(y)</button></div><div style=\"display:flex;gap:4px\"><input id=\"mIn\" placeholder=\"Digite sua mensagem...\" oninput=\"pingTyp()\" onkeydown=\"if(event.key==='Enter')sendMsg()\"><button onclick=\"sendMsg()\">[ Send ]</button></div><div style=\"margin-top:4px;display:flex;gap:4px;flex-wrap:wrap\"><button onclick=\"tog('emoBar')\">[ :) ]</button><button onclick=\"tog('gifBar')\">[ GIFs 2007 ]</button><button onclick=\"nudge()\">[ ! Chamar ]</button></div></div>",
  "<div id=\"t_pub\" class=\"tab\"><b>+ Nova Publicação</b><br><br>Texto:<br><textarea id=\"pTxt\" rows=\"3\" style=\"width:100%\"></textarea><br>Foto:<br><input type=\"file\" id=\"pImg\" accept=\"image/*\"><br><br><button onclick=\"pub()\">Publicar</button></div>",
  "<div id=\"t_mural\" class=\"tab\"><b>Mural de Fotos &amp; Posts</b><br><br><div id=\"mList\"></div></div>",
  "<div id=\"t_perfil\" class=\"tab\"><b>Meu Perfil 2007</b><br><br>Subnick / Música:<br><input id=\"prSub\" style=\"width:100%\"><br>Cor do Nick:<br><input type=\"color\" id=\"prCol\" value=\"#000080\"><br>Bio:<br><input id=\"prBio\" style=\"width:100%\"><br>Foto de Perfil:<br><input type=\"file\" id=\"prAv\" accept=\"image/*\"><br><br><button onclick=\"savePr()\">Salvar Perfil</button> <span id=\"prOk\" style=\"color:green;font-weight:bold\"></span></div>",
  "<div id=\"t_grupo\" class=\"tab\"><b>Criar Grupo (até 5)</b><br><br>Nome:<br><input id=\"gName\" style=\"width:100%\"><br><br><div id=\"gChk\"></div><br><button onclick=\"mkGrp()\">Criar Grupo</button></div></div></div></div>",
  "<div class=\"dock\" id=\"bottomDock\"><div class=\"bar\"><span>Painel Inferior — Presença, Missões &amp; Sons Retrô</span><span id=\"dockStatus\">Online</span></div><div class=\"dock-grid\"><div class=\"box\" style=\"display:flex;gap:8px;align-items:center\"><img id=\"dockAv\" class=\"av-box\" src=\"\" alt=\"avatar\"><div style=\"min-width:0\"><div id=\"dockNick\"><b>---</b></div><div>Tempo no chat: <b id=\"dockTime\">00m 00s</b></div><small id=\"dockMsgs\">Mensagens enviadas: 0</small><br><button id=\"vipToggle\" style=\"margin-top:4px\" onclick=\"toggleVip()\" disabled>Tag [VIP 2007]: Bloqueada</button></div></div><div class=\"box\"><b>Missões &amp; Recompensas</b><div><small id=\"m1Txt\"></small><div class=\"prog-wrap\"><div class=\"prog-bar\" id=\"m1Bar\"></div></div></div><div><small id=\"m2Txt\"></small><div class=\"prog-wrap\"><div class=\"prog-bar\" id=\"m2Bar\"></div></div></div><div><small id=\"m3Txt\"></small><div class=\"prog-wrap\"><div class=\"prog-bar\" id=\"m3Bar\"></div></div></div><div style=\"display:flex;gap:4px;flex-wrap:wrap\"><button id=\"sndMsn\" onclick=\"playRetro('msn',true)\" disabled>♪ Som MSN</button><button id=\"sndLaser\" onclick=\"playRetro('laser',true)\" disabled>⚡ Som Laser</button><button id=\"sndCall\" onclick=\"playRetro('call',true)\" disabled>🔔 Som Chamar</button><select id=\"sndChoice\" onchange=\"saveSndPref()\" style=\"margin-left:auto\"><option value=\"msn\">Som msg: MSN</option><option value=\"laser\">Som msg: Laser</option><option value=\"call\">Som msg: Chamar</option></select></div></div></div></div>",
  "<script>",
  "let U=localStorage.getItem(\"u2007\")||\"\",P=localStorage.getItem(\"p2007\")||\"\",S={t:\"public\",id:\"geral\",tit:\"Chat Geral\",who:\"\"},DB=null,muted=false,lastMsgCount=0,lastNudge=0,vipOn=localStorage.getItem(\"vip2007\")===\"1\";",
  "const DEF_AV=\"data:image/svg+xml;utf8,\"+encodeURIComponent('<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"64\" height=\"64\"><rect width=\"64\" height=\"64\" fill=\"#000080\"/><circle cx=\"32\" cy=\"22\" r=\"11\" fill=\"#ffd700\"/><path d=\"M12 58c3-13 37-13 40 0\" fill=\"#fff\"/></svg>');",
  "dockAv.src=DEF_AV;sndChoice.value=localStorage.getItem(\"snd2007\")||\"msn\";",
  "const GIFS=[",
  "{n:\"Dancinha\",u:\"data:image/svg+xml;utf8,\"+encodeURIComponent('<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"90\" height=\"70\"><rect width=\"90\" height=\"70\" fill=\"#000080\"/><circle cx=\"45\" cy=\"24\" r=\"10\" fill=\"#ffdb58\"/><rect x=\"35\" y=\"36\" width=\"20\" height=\"18\" fill=\"#00ffff\"><animateTransform attributeName=\"transform\" type=\"rotate\" values=\"-12 45 45;12 45 45;-12 45 45\" dur=\"0.5s\" repeatCount=\"indefinite\"/></rect><text x=\"12\" y=\"66\" fill=\"#fff\" font-size=\"10\">DANCE 2007</text></svg>')},",
  "{n:\"Coração\",u:\"data:image/svg+xml;utf8,\"+encodeURIComponent('<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"90\" height=\"70\"><rect width=\"90\" height=\"70\" fill=\"#2b002b\"/><path d=\"M45 56 C18 38 18 16 33 16 C40 16 44 21 45 25 C46 21 50 16 57 16 C72 16 72 38 45 56Z\" fill=\"#ff2a85\"><animateTransform attributeName=\"transform\" type=\"scale\" values=\"0.9;1.12;0.9\" additive=\"sum\" dur=\"0.7s\" repeatCount=\"indefinite\"/></path></svg>')},",
  "{n:\"LOL\",u:\"data:image/svg+xml;utf8,\"+encodeURIComponent('<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"90\" height=\"70\"><rect width=\"90\" height=\"70\" fill=\"#111\"/><text x=\"14\" y=\"32\" fill=\"#19c337\" font-family=\"monospace\" font-size=\"14\">xD LOL!</text><text x=\"14\" y=\"52\" fill=\"#ffd700\" font-family=\"monospace\" font-size=\"10\">56k RETRO</text></svg>')},",
  "{n:\"Alerta!\",u:\"data:image/svg+xml;utf8,\"+encodeURIComponent('<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"90\" height=\"70\"><rect width=\"90\" height=\"70\" fill=\"#800000\"><animate attributeName=\"fill\" values=\"#800000;#ff0000;#800000\" dur=\"0.4s\" repeatCount=\"indefinite\"/></rect><text x=\"18\" y=\"40\" fill=\"#fff\" font-weight=\"bold\" font-size=\"14\">NUDGE!</text></svg>')},",
  "{n:\"Estrela\",u:\"data:image/svg+xml;utf8,\"+encodeURIComponent('<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"90\" height=\"70\"><rect width=\"90\" height=\"70\" fill=\"#001a33\"/><polygon points=\"45,10 52,28 71,28 56,40 62,58 45,47 28,58 34,40 19,28 38,28\" fill=\"#ffd700\"><animateTransform attributeName=\"transform\" type=\"rotate\" values=\"0 45 34;360 45 34\" dur=\"2.5s\" repeatCount=\"indefinite\"/></polygon></svg>')}",
  "];",
  "gifBar.innerHTML=GIFS.map(g=>\"<button onclick=\\\"sendGif('\"+g.n+\"','\"+g.u+\"')\\\"><img src='\"+g.u+\"' style='width:42px;height:32px;display:block;margin:auto'><small>\"+g.n+\"</small></button>\").join(\"\");",
  "function playRetro(kind,force){if(muted&&!force)return;try{const ac=new (window.AudioContext||window.webkitAudioContext)();const o=ac.createOscillator();const g=ac.createGain();g.gain.value=0.05;o.connect(g);g.connect(ac.destination);const t=ac.currentTime;if(kind===\"laser\"){o.type=\"sawtooth\";o.frequency.setValueAtTime(980,t);o.frequency.exponentialRampToValueAtTime(220,t+0.18);o.start(t);o.stop(t+0.19)}else if(kind===\"call\"){o.type=\"square\";o.frequency.setValueAtTime(520,t);o.frequency.setValueAtTime(780,t+0.08);o.start(t);o.stop(t+0.18)}else{o.type=\"triangle\";o.frequency.setValueAtTime(660,t);o.frequency.setValueAtTime(880,t+0.07);o.start(t);o.stop(t+0.16)}}catch{}}",
  "function saveSndPref(){localStorage.setItem(\"snd2007\",sndChoice.value);playRetro(sndChoice.value,true)}",
  "function toggleMute(){muted=!muted;mBtn.textContent=\"Som: \"+(muted?\"OFF\":\"ON\")}",
  "function tog(id){const e=document.getElementById(id);e.style.display=e.style.display===\"flex\"?\"none\":\"flex\"}",
  "const esc=s=>String(s||\"\").replace(/[&<>\"']/g,c=>({\"&\":\"&amp;\",\"<\":\"&lt;\",\">\":\"&gt;\",'\"':\"&quot;\",\"'\":\"&#39;\"}[c]));",
  "const toB64=f=>new Promise(r=>{if(!f)return r(\"\");const fr=new FileReader();fr.onload=()=>r(fr.result);fr.readAsDataURL(f)});",
  "const starTxt=n=>n>0?\"★\".repeat(n)+\"☆\".repeat(5-n):\"☆☆☆☆☆\";",
  "function nickSpan(name,col,rgb,vip){return (rgb?\"<span class='rgb-nick'>\"+esc(name)+\"</span>\":\"<b style='color:\"+esc(col||\"#000080\")+\"'>\"+esc(name)+\"</b>\")+(vip?\"<span class='badge-vip'>VIP 2007</span>\":\"\")}",
  "function fmtSec(ms){const s=Math.max(0,Math.floor((ms||0)/1000));const h=Math.floor(s/3600),m=Math.floor((s%3600)/60),r=s%60;return h>0?h+\"h \"+m+\"m \"+r+\"s\":String(m).padStart(2,\"0\")+\"m \"+String(r).padStart(2,\"0\")+\"s\"}",
  "function aba(a){document.querySelectorAll(\".tab\").forEach(e=>e.classList.remove(\"on\"));document.getElementById(\"t_\"+a).classList.add(\"on\");if(a===\"grupo\")mkChk()}",
  "function toggleVip(){vipOn=!vipOn;localStorage.setItem(\"vip2007\",vipOn?\"1\":\"0\");render()}",
  "async function login(){const nick=lNick.value.trim(),pass=lPass.value.trim();if(!nick||!pass){lErr.textContent=\"Preencha nick e senha\";return}lErr.textContent=\"Conectando...\";const ac=new AbortController(),tm=setTimeout(()=>ac.abort(),10000);try{const r=await fetch(\"/api/login\",{method:\"POST\",headers:{\"Content-Type\":\"application/json\"},body:JSON.stringify({nick,pass}),signal:ac.signal});clearTimeout(tm);const d=await r.json();if(!r.ok){lErr.textContent=d.error||\"Erro ao entrar\";return}U=d.nick;P=pass;try{localStorage.setItem(\"u2007\",U);localStorage.setItem(\"p2007\",P)}catch{}document.getElementById(\"login\").style.display=\"none\";prSub.value=d.subnick||\"\";prCol.value=d.color||\"#000080\";prBio.value=d.bio||\"\";lErr.textContent=\"\";poll()}catch(e){clearTimeout(tm);lErr.textContent=e.name===\"AbortError\"?\"Tempo esgotado no túnel\":\"Erro de conexão\"}}",
  "async function setSt(){await fetch(\"/api/st\",{method:\"POST\",headers:{\"Content-Type\":\"application/json\"},body:JSON.stringify({nick:U,pass:P,status:mySt.value})});poll()}",
  "async function savePr(){const avatarData=await toB64(prAv.files[0]);await fetch(\"/api/pr\",{method:\"POST\",headers:{\"Content-Type\":\"application/json\"},body:JSON.stringify({nick:U,pass:P,subnick:prSub.value,color:prCol.value,bio:prBio.value,avatarData})});prAv.value=\"\";prOk.textContent=\"Salvo!\";setTimeout(()=>prOk.textContent=\"\",2000);poll()}",
  "function sala(t,id,tit,who=\"\"){S={t,id,tit,who};aba(\"chat\");render()}",
  "function mkChk(){if(!DB)return;gChk.innerHTML=Object.values(DB.users).filter(x=>x.nick!==U).map(x=>\"<label><input type=\\\"checkbox\\\" class=\\\"gc\\\" value=\\\"\"+esc(x.nick)+\"\\\"> \"+esc(x.nick)+\"</label><br>\").join(\"\")||\"<small>Sem outros usuários</small>\"}",
  "async function mkGrp(){const members=Array.from(document.querySelectorAll(\".gc:checked\")).map(c=>c.value);const r=await fetch(\"/api/grp\",{method:\"POST\",headers:{\"Content-Type\":\"application/json\"},body:JSON.stringify({nick:U,pass:P,name:gName.value.trim(),members})});const d=await r.json();if(r.ok){gName.value=\"\";await poll();sala(\"group\",d.group.id,\"Grupo: \"+d.group.name)}else alert(d.error)}",
  "async function pub(){const imageData=await toB64(pImg.files[0]);const r=await fetch(\"/api/pub\",{method:\"POST\",headers:{\"Content-Type\":\"application/json\"},body:JSON.stringify({nick:U,pass:P,text:pTxt.value.trim(),imageData})});if(r.ok){pTxt.value=\"\";pImg.value=\"\";await poll();aba(\"mural\")}}",
  "function addTxt(t){mIn.value+=t;mIn.focus()}",
  "async function pingTyp(){if(!U)return;fetch(\"/api/typ\",{method:\"POST\",headers:{\"Content-Type\":\"application/json\"},body:JSON.stringify({nick:U,pass:P,roomId:S.id})}).catch(()=>{})}",
  "async function nudge(){const now=Date.now();if(now-lastNudge<10000){alert(\"Espere alguns segundos para chamar de novo!\");return}lastNudge=now;mainWin.style.transform=\"translateX(5px)\";setTimeout(()=>mainWin.style.transform=\"translateX(-5px)\",80);setTimeout(()=>mainWin.style.transform=\"\",160);playRetro(\"call\",true);await sendRaw(\"⚡ CHAMOU A ATENÇÃO! ⚡\")}",
  "async function sendGif(name,url){gifBar.style.display=\"none\";await fetch(\"/api/msg\",{method:\"POST\",headers:{\"Content-Type\"
