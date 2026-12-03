// HWM phases 2-5: social platform, six game modes, multiplayer, achievements and hardening
const express=require("express"),fs=require("fs"),path=require("path"),crypto=require("crypto"),http=require("http");
const {DatabaseSync}=require("node:sqlite"),{WebSocketServer}=require("ws"),{Chess}=require("chess.js");
const dbPath=process.env.DATABASE_PATH||path.join(__dirname,"hwm.db");
fs.mkdirSync(path.dirname(dbPath),{recursive:true});
const uploadsDir=process.env.UPLOADS_DIR||path.join(path.dirname(dbPath),"uploads");
fs.mkdirSync(uploadsDir,{recursive:true});
const db=new DatabaseSync(dbPath);
db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
db.exec(`CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,name TEXT UNIQUE COLLATE NOCASE,salt TEXT,hash TEXT,avatar TEXT DEFAULT 'stickers/melody.png',bio TEXT DEFAULT '',bg TEXT DEFAULT '',color TEXT DEFAULT '#f4679f',seen INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS sess(token TEXT PRIMARY KEY,uid INTEGER);
CREATE TABLE IF NOT EXISTS posts(id INTEGER PRIMARY KEY,uid INTEGER,text TEXT,ts INTEGER);
CREATE TABLE IF NOT EXISTS likes(pid INTEGER,uid INTEGER,PRIMARY KEY(pid,uid));
CREATE TABLE IF NOT EXISTS comments(id INTEGER PRIMARY KEY,pid INTEGER,uid INTEGER,text TEXT,ts INTEGER);
CREATE TABLE IF NOT EXISTS friends(a INTEGER,b INTEGER,status TEXT,PRIMARY KEY(a,b));
CREATE TABLE IF NOT EXISTS guest(id INTEGER PRIMARY KEY,to_uid INTEGER,from_uid INTEGER,text TEXT,ts INTEGER);
CREATE TABLE IF NOT EXISTS msgs(id INTEGER PRIMARY KEY,a INTEGER,b INTEGER,text TEXT,ts INTEGER,read INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS blocks(a INTEGER,b INTEGER,PRIMARY KEY(a,b));
CREATE TABLE IF NOT EXISTS reports(id INTEGER PRIMARY KEY,uid INTEGER,target TEXT,reason TEXT,ts INTEGER);
CREATE TABLE IF NOT EXISTS scores(uid INTEGER,game TEXT,score INTEGER,ts INTEGER);
CREATE TABLE IF NOT EXISTS achievements(uid INTEGER,key TEXT,earned INTEGER,PRIMARY KEY(uid,key));
CREATE TABLE IF NOT EXISTS game_events(id INTEGER PRIMARY KEY,uid INTEGER,game TEXT,action TEXT,ts INTEGER);
CREATE TABLE IF NOT EXISTS diary(id INTEGER PRIMARY KEY,uid INTEGER,text TEXT,sticker TEXT DEFAULT '',ts INTEGER);
CREATE INDEX IF NOT EXISTS idx_posts_ts ON posts(ts DESC);
CREATE INDEX IF NOT EXISTS idx_messages_pair ON msgs(a,b,id);
CREATE INDEX IF NOT EXISTS idx_guestbook_user ON guest(to_uid,id);
CREATE INDEX IF NOT EXISTS idx_scores_user ON scores(uid,game,score);
CREATE INDEX IF NOT EXISTS idx_diary_user ON diary(uid,id DESC);`);
const q=(s,...a)=>db.prepare(s).all(...a),one=(s,...a)=>db.prepare(s).get(...a),run=(s,...a)=>db.prepare(s).run(...a);
const userCols=new Set(q("PRAGMA table_info(users)").map(c=>c.name));
if(!userCols.has("theme_color"))db.exec("ALTER TABLE users ADD COLUMN theme_color TEXT DEFAULT '#2d76a8'");
if(!userCols.has("theme_mode"))db.exec("ALTER TABLE users ADD COLUMN theme_mode TEXT DEFAULT 'day'");
if(!userCols.has("theme_preset"))db.exec("ALTER TABLE users ADD COLUMN theme_preset TEXT DEFAULT 'calm-blue'");
const app=express(),srv=http.createServer(app);
app.set("trust proxy",1);
app.disable("x-powered-by");
app.use((req,res,next)=>{res.setHeader("X-Content-Type-Options","nosniff");res.setHeader("Referrer-Policy","strict-origin-when-cross-origin");res.setHeader("X-Frame-Options","SAMEORIGIN");res.setHeader("Permissions-Policy","camera=(), microphone=(), geolocation=()");if(req.path.startsWith("/api/"))res.setHeader("Cache-Control","no-store");next()});
app.use(express.json({limit:"100kb"}));
app.get("/health",(_req,res)=>res.json({ok:true,service:"here-we-meet"}));
const indexHtmlPath=path.join(__dirname,"public","index.html");
app.get(["/","/index.html"],(req,res)=>{
 const me=who(req);
 const th=me?{preset:me.theme_preset||"calm-blue",color:me.theme_color||"#2d76a8",mode:me.theme_mode==="night"?"night":"day"}:{preset:"calm-blue",color:"#2d76a8",mode:"day"};
 const safeJson=JSON.stringify(th).replace(/</g,"\\u003c");
 const html=fs.readFileSync(indexHtmlPath,"utf8").replace("<!--HWM_THEME-->",`<script>window.__HWM_THEME__=${safeJson};</script>`);
 res.setHeader("Cache-Control","no-store");
 res.type("html").send(html);
});
app.use("/uploads",express.static(uploadsDir,{maxAge:"7d"}));
app.use(express.static(path.join(__dirname,"public"),{maxAge:"1h"}));
function detectImageExt(buf){
 if(!Buffer.isBuffer(buf)||buf.length<12)return null;
 if(buf[0]===0x89&&buf[1]===0x50&&buf[2]===0x4e&&buf[3]===0x47&&buf[4]===0x0d&&buf[5]===0x0a&&buf[6]===0x1a&&buf[7]===0x0a)return "png";
 if(buf[0]===0xff&&buf[1]===0xd8&&buf[2]===0xff)return "jpg";
 if(buf.toString("ascii",0,4)==="RIFF"&&buf.toString("ascii",8,12)==="WEBP")return "webp";
 return null;
}
function deleteOldUpload(av){if(typeof av==="string"&&av.startsWith("/uploads/"))fs.rmSync(path.join(uploadsDir,path.basename(av)),{force:true})}
function syncRoomAvatar(uid,av){for(const r of rooms.values()){const pl=r.players.get(uid);if(pl){pl.avatar=av;cast(r,{t:"room",room:pub(r)})}}}
const hash=(p,s)=>crypto.scryptSync(p,s,32).toString("hex");
const tokHash=t=>process.env.SESSION_SECRET?crypto.createHmac("sha256",process.env.SESSION_SECRET).update(t).digest("hex"):crypto.createHash("sha256").update(t).digest("hex");
const ck=h=>Object.fromEntries((h||"").split(/;\s*/).filter(Boolean).map(c=>{const s=c.trim(),i=s.indexOf("=");return i<0?[s,""]:[s.slice(0,i),s.slice(i+1)]}));
const who=req=>{const t=ck(req.headers.cookie).t;const r=t&&one("SELECT uid FROM sess WHERE token=?",tokHash(t));return r&&one("SELECT id,name,avatar,bio,bg,color,theme_color,theme_mode,theme_preset FROM users WHERE id=?",r.uid)};
const need=(req,res,next)=>{req.me=who(req);req.me?next():res.status(401).json({error:"Please log in"})};
const hits=new Map();const limit=(req,res,next)=>{const k=req.path+":"+req.ip,n=Date.now();if(hits.size>1000){for(const [key,arr] of hits){const f=arr.filter(t=>n-t<60000);f.length?hits.set(key,f):hits.delete(key)}}const arr=(hits.get(k)||[]).filter(t=>n-t<60000);if(arr.length>=10){hits.set(k,arr);res.setHeader("Retry-After","60");return res.status(429).json({error:"Too many tries, wait a minute"})}arr.push(n);hits.set(k,arr);next()};
const clean=(s,n)=>String(s||"").trim().slice(0,n);
const sec=()=>process.env.NODE_ENV==="production"?"; Secure":"";
function login(res,uid){const t=crypto.randomBytes(24).toString("hex");run("INSERT INTO sess VALUES(?,?)",tokHash(t),uid);res.setHeader("Set-Cookie",`t=${t}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000${sec()}`)}
app.post("/api/register",limit,(req,res)=>{const b=req.body&&typeof req.body==="object"?req.body:{};const n=clean(b.name,16),p=String(b.pass||"");
 if(!/^[\w-]{3,16}$/.test(n))return res.status(400).json({error:"Name: 3-16 letters, numbers, _ or -"});
 if(p.length<6)return res.status(400).json({error:"Password needs 6+ characters"});
 if(one("SELECT 1 FROM users WHERE name=?",n))return res.status(409).json({error:"That name is taken"});
 const s=crypto.randomBytes(16).toString("hex"),r=run("INSERT INTO users(name,salt,hash) VALUES(?,?,?)",n,s,hash(p,s));login(res,Number(r.lastInsertRowid));res.json({ok:1})});
app.post("/api/login",limit,(req,res)=>{const b=req.body&&typeof req.body==="object"?req.body:{};const u=one("SELECT * FROM users WHERE name=?",clean(b.name,16));const expected=u&&Buffer.from(u.hash),actual=u&&Buffer.from(hash(String(b.pass||""),u.salt));
 if(!u||actual.length!==expected.length||!crypto.timingSafeEqual(expected,actual))return res.status(401).json({error:"Wrong name or password"});login(res,u.id);res.json({ok:1})});
app.post("/api/logout",(req,res)=>{const t=ck(req.headers.cookie).t;if(t){const row=one("SELECT uid FROM sess WHERE token=?",tokHash(t));run("DELETE FROM sess WHERE token=?",tokHash(t));if(row){const leftSocks=[...(online.get(row.uid)||[])].filter(w=>ck(w._cookieHeader).t===t);for(const w of leftSocks)try{w.close(1000,"Logged out")}catch{}}}res.setHeader("Set-Cookie",`t=; HttpOnly; SameSite=Lax; Max-Age=0; Path=/${sec()}`);res.json({ok:1})});
app.get("/api/me",(req,res)=>res.json({me:who(req)}));
const online=new Map(); // uid -> Set(ws)
const isOn=id=>online.has(id);
app.get("/api/users",need,(req,res)=>res.json(q("SELECT id,name,avatar FROM users WHERE id!=? AND id NOT IN(SELECT a FROM blocks WHERE b=?) ORDER BY id DESC LIMIT 60",req.me.id,req.me.id).map(u=>({...u,online:isOn(u.id)}))));
app.get("/api/user/:name",need,(req,res)=>{const u=one("SELECT id,name,avatar,bio,bg,color,theme_color,theme_mode,theme_preset FROM users WHERE name=?",req.params.name);if(!u)return res.status(404).json({error:"No such user"});
 if(one("SELECT 1 FROM blocks WHERE a=? AND b=?",u.id,req.me.id))return res.status(403).json({error:"This page is not available"});
 const f=one("SELECT status,a FROM friends WHERE (a=? AND b=?) OR (a=? AND b=?)",req.me.id,u.id,u.id,req.me.id);
 res.json({...u,online:isOn(u.id),friend:f?(f.status==="ok"?"friends":f.a===req.me.id?"sent":"received"):"none",
  guestbook:q("SELECT g.id,g.text,g.ts,u.name,u.avatar FROM guest g JOIN users u ON u.id=g.from_uid WHERE g.to_uid=? ORDER BY g.id DESC LIMIT 30",u.id),
  best:q("SELECT game,MAX(score) s FROM scores WHERE uid=? GROUP BY game",u.id)})});
app.put("/api/me",need,(req,res)=>{const b=req.body&&typeof req.body==="object"?req.body:{};
 const okA=/^(stickers|backgrounds)\/[a-zA-Z0-9_-]+\.(png|jpe?g|gif|webp)$/i;
 const okUp=/^\/uploads\/[a-f0-9]{32}\.(png|jpg|webp)$/i;
 const nextAv=(okA.test(b.avatar)||okUp.test(b.avatar))?b.avatar:req.me.avatar;
 const tc=/^#[0-9a-f]{6}$/i.test(b.theme_color)?b.theme_color:(/^#[0-9a-f]{6}$/i.test(b.color)?b.color:(req.me.theme_color||"#2d76a8"));
 const tm=b.theme_mode==="night"?"night":b.theme_mode==="day"?"day":(req.me.theme_mode||"day");
 const tp=/^[a-z0-9-]{1,32}$/i.test(String(b.theme_preset||""))?String(b.theme_preset):(req.me.theme_preset||"calm-blue");
 const c=/^#[0-9a-f]{6}$/i.test(b.color)?b.color:tc;
 if(nextAv!==req.me.avatar&&!nextAv.startsWith("/uploads/"))deleteOldUpload(req.me.avatar);
 run("UPDATE users SET bio=?,avatar=?,bg=?,color=?,theme_color=?,theme_mode=?,theme_preset=? WHERE id=?",clean(b.bio,300),nextAv,okA.test(b.bg)||b.bg===""?b.bg:req.me.bg,c,tc,tm,tp,req.me.id);
 if(nextAv!==req.me.avatar)syncRoomAvatar(req.me.id,nextAv);
 res.json({ok:1,avatar:nextAv})});
app.post("/api/me/avatar",need,(req,res,next)=>{
 express.raw({type:"*/*",limit:"2mb"})(req,res,err=>{
  if(err)return res.status(err.status===413?413:400).json({error:err.status===413?"Image must be 2 MB or smaller":"Invalid image upload"});
  next();
 });
},(req,res)=>{
 const buf=req.body;
 if(!Buffer.isBuffer(buf)||!buf.length)return res.status(400).json({error:"Choose an image file first"});
 if(buf.length>2*1024*1024)return res.status(413).json({error:"Image must be 2 MB or smaller"});
 const ext=detectImageExt(buf);
 if(!ext)return res.status(400).json({error:"Unsupported image format (PNG, JPG, or WEBP only)"});
 const fname=crypto.randomBytes(16).toString("hex")+"."+ext;
 fs.writeFileSync(path.join(uploadsDir,fname),buf);
 const nextAv="/uploads/"+fname;
 deleteOldUpload(req.me.avatar);
 run("UPDATE users SET avatar=? WHERE id=?",nextAv,req.me.id);
 syncRoomAvatar(req.me.id,nextAv);
 res.json({ok:1,avatar:nextAv});
});
app.get("/api/posts",need,(req,res)=>res.json(q(`SELECT p.id,p.text,p.ts,u.name,u.avatar,(SELECT COUNT(*) FROM likes WHERE pid=p.id) likes,(SELECT COUNT(*) FROM likes WHERE pid=p.id AND uid=?) mine FROM posts p JOIN users u ON u.id=p.uid WHERE p.uid NOT IN(SELECT a FROM blocks WHERE b=?) ORDER BY p.id DESC LIMIT 40`,req.me.id,req.me.id).map(p=>({...p,comments:q("SELECT c.text,u.name,u.avatar FROM comments c JOIN users u ON u.id=c.uid WHERE pid=? ORDER BY c.id LIMIT 20",p.id)}))));
app.post("/api/posts",need,(req,res)=>{const t=clean(req.body.text,500);if(!t)return res.status(400).json({error:"Write something first"});run("INSERT INTO posts(uid,text,ts) VALUES(?,?,?)",req.me.id,t,Date.now());res.json({ok:1})});
app.post("/api/posts/:id/like",need,(req,res)=>{const id=+req.params.id;one("SELECT 1 FROM likes WHERE pid=? AND uid=?",id,req.me.id)?run("DELETE FROM likes WHERE pid=? AND uid=?",id,req.me.id):run("INSERT INTO likes VALUES(?,?)",id,req.me.id);res.json({ok:1})});
app.post("/api/posts/:id/comment",need,(req,res)=>{const t=clean(req.body.text,300);if(!t)return res.status(400).json({error:"Empty comment"});run("INSERT INTO comments(pid,uid,text,ts) VALUES(?,?,?,?)",+req.params.id,req.me.id,t,Date.now());res.json({ok:1})});
app.post("/api/guestbook/:name",need,(req,res)=>{const u=one("SELECT id FROM users WHERE name=?",req.params.name),t=clean(req.body.text,200);if(!u||!t)return res.status(400).json({error:"Cannot sign"});
 if(one("SELECT 1 FROM blocks WHERE a=? AND b=?",u.id,req.me.id))return res.status(403).json({error:"Blocked"});run("INSERT INTO guest(to_uid,from_uid,text,ts) VALUES(?,?,?,?)",u.id,req.me.id,t,Date.now());res.json({ok:1})});
app.get("/api/friends",need,(req,res)=>{const m=req.me.id,r=q("SELECT u.id,u.name,u.avatar,f.status,f.a FROM friends f JOIN users u ON u.id=(CASE WHEN f.a=? THEN f.b ELSE f.a END) WHERE f.a=? OR f.b=?",m,m,m);
 const blocked=q("SELECT u.id,u.name,u.avatar FROM blocks b JOIN users u ON u.id=b.b WHERE b.a=?",m);
 res.json({friends:r.filter(x=>x.status==="ok").map(x=>({id:x.id,name:x.name,avatar:x.avatar,online:isOn(x.id)})),requests:r.filter(x=>x.status==="wait"&&x.a!==m).map(x=>({id:x.id,name:x.name,avatar:x.avatar})),blocked})});
app.post("/api/friends/:name",need,(req,res)=>{const u=one("SELECT id FROM users WHERE name=?",req.params.name);if(!u||u.id===req.me.id)return res.status(400).json({error:"Cannot add"});
 if(one("SELECT 1 FROM blocks WHERE (a=? AND b=?) OR (a=? AND b=?)",req.me.id,u.id,u.id,req.me.id))return res.status(403).json({error:"Cannot add blocked user"});
 const inc=one("SELECT 1 FROM friends WHERE a=? AND b=? AND status='wait'",u.id,req.me.id);
 if(inc)run("UPDATE friends SET status='ok' WHERE a=? AND b=?",u.id,req.me.id);else run("INSERT OR IGNORE INTO friends VALUES(?,?,'wait')",req.me.id,u.id);
 push(u.id,{t:"note",text:req.me.name+(inc?" accepted your friend request":" sent you a friend request")});push(u.id,{t:"friends-refresh"});push(req.me.id,{t:"friends-refresh"});res.json({ok:1})});
app.delete("/api/friends/:name",need,(req,res)=>{const u=one("SELECT id FROM users WHERE name=?",req.params.name);if(u){run("DELETE FROM friends WHERE (a=? AND b=?) OR (a=? AND b=?)",req.me.id,u.id,u.id,req.me.id);push(u.id,{t:"friends-refresh"})}push(req.me.id,{t:"friends-refresh"});res.json({ok:1})});
app.post("/api/block/:name",need,(req,res)=>{const u=one("SELECT id FROM users WHERE name=?",req.params.name);if(u){run("INSERT OR IGNORE INTO blocks VALUES(?,?)",req.me.id,u.id);run("DELETE FROM friends WHERE (a=? AND b=?) OR (a=? AND b=?)",req.me.id,u.id,u.id,req.me.id);push(u.id,{t:"friends-refresh"})}push(req.me.id,{t:"friends-refresh"});res.json({ok:1})});
app.post("/api/unblock/:name",need,(req,res)=>{const u=one("SELECT id FROM users WHERE name=?",req.params.name);if(u)run("DELETE FROM blocks WHERE a=? AND b=?",req.me.id,u.id);push(req.me.id,{t:"friends-refresh"});res.json({ok:1})});
app.post("/api/report",need,(req,res)=>{run("INSERT INTO reports(uid,target,reason,ts) VALUES(?,?,?,?)",req.me.id,clean(req.body.target,60),clean(req.body.reason,300),Date.now());res.json({ok:1})});
app.get("/api/diary",need,(req,res)=>res.json(q("SELECT id,text,sticker,ts FROM diary WHERE uid=? ORDER BY id DESC LIMIT 50",req.me.id)));
app.post("/api/diary",need,(req,res)=>{const b=req.body&&typeof req.body==="object"?req.body:{};const t=clean(b.text,500);if(!t)return res.status(400).json({error:"Write something in your journal first"});const okS=/^stickers\/[a-zA-Z0-9_-]+\.png$/i;const st=okS.test(b.sticker)?b.sticker:"";const r=run("INSERT INTO diary(uid,text,sticker,ts) VALUES(?,?,?,?)",req.me.id,t,st,Date.now());res.json({ok:1,id:Number(r.lastInsertRowid)})});
app.delete("/api/diary/:id",need,(req,res)=>{run("DELETE FROM diary WHERE id=? AND uid=?",+req.params.id,req.me.id);res.json({ok:1})});
app.get("/api/messages/:name",need,(req,res)=>{const targetName=clean(req.params.name,16);const u=one("SELECT id,name,avatar FROM users WHERE name=?",targetName);if(!u)return res.status(404).json({error:"User not found"});if(one("SELECT 1 FROM blocks WHERE (a=? AND b=?) OR (a=? AND b=?)",req.me.id,u.id,u.id,req.me.id))return res.status(403).json({error:"This conversation is unavailable"});run("UPDATE msgs SET read=1 WHERE a=? AND b=?",u.id,req.me.id);
 res.json(q("SELECT id,a=? mine,text,ts FROM msgs WHERE (a=? AND b=?) OR (a=? AND b=?) ORDER BY id DESC LIMIT 60",req.me.id,req.me.id,u.id,u.id,req.me.id).reverse().map(m=>({...m,avatar:m.mine?req.me.avatar:u.avatar})))});
app.post("/api/messages/:name/read",need,(req,res)=>{const u=one("SELECT id FROM users WHERE name=?",clean(req.params.name,16));if(!u)return res.status(404).json({error:"User not found"});run("UPDATE msgs SET read=1 WHERE a=? AND b=?",u.id,req.me.id);res.json({ok:1})});
app.get("/api/inbox",need,(req,res)=>res.json(q("SELECT u.name,u.avatar,COUNT(*) unread FROM msgs m JOIN users u ON u.id=m.a WHERE m.b=? AND m.read=0 GROUP BY u.id",req.me.id)));
// ---- gaming profiles, achievements and score history ----
const ACHIEVEMENTS=[["first-room","Room host","Create your first game room."],["first-win","First victory","Finish a game."],["puzzle-fan","Puzzle fan","Finish 3 games."],["social-player","Social player","Play a game with another person."],["chess-win","Chess champion","Win a Chess Room match."],["path-win","Kawaii traveler","Win a Kawaii Path board race."]];
function award(uid,key){run("INSERT OR IGNORE INTO achievements(uid,key,earned) VALUES(?,?,?)",uid,key,Date.now())}
app.get("/api/gaming-profile/:name",need,(req,res)=>{const u=one("SELECT id,name,avatar FROM users WHERE name=?",req.params.name);if(!u)return res.status(404).json({error:"No such player"});const scores=q("SELECT game,MAX(score) best,COUNT(*) played FROM scores WHERE uid=? GROUP BY game ORDER BY played DESC",u.id);const recent=q("SELECT game,score,ts FROM scores WHERE uid=? ORDER BY ts DESC LIMIT 12",u.id);const achievements=q("SELECT key,earned FROM achievements WHERE uid=? ORDER BY earned DESC",u.id);res.json({user:u,scores,recent,achievements,allAchievements:ACHIEVEMENTS.map(([key,title,desc])=>({key,title,desc,earned:achievements.some(a=>a.key===key)}))})});
app.get("/api/achievements",need,(req,res)=>res.json(ACHIEVEMENTS.map(([key,title,desc])=>({key,title,desc,earned:!!one("SELECT 1 FROM achievements WHERE uid=? AND key=?",req.me.id,key)}))));

// ---- realtime ----
function push(uid,o){for(const w of online.get(uid)||[])if(w.readyState===1)w.send(JSON.stringify(o))}
function notifyFriendsPresence(uid,isOnline){
 for(const row of q("SELECT CASE WHEN a=? THEN b ELSE a END fid FROM friends WHERE (a=? OR b=?) AND status='ok'",uid,uid,uid)){
  push(row.fid,{t:"presence",uid,online:isOnline});
 }
}
const validateMsg=(raw,max,label)=>{const tx=String(raw??"").trim();if(!tx)return{err:label+" cannot be empty"};if(tx.length>max)return{err:label+" is too long (max "+max+" characters)"};return{text:tx}};
const normHost=h=>String(h||"").split(",")[0].trim().toLowerCase().replace(/:(80|443)$/,"");
const allowedOrigins=new Set(String(process.env.ALLOWED_ORIGINS||"").split(",").map(s=>s.trim().toLowerCase()).filter(Boolean));
const rooms=new Map(); // id -> {id,name,game,pub,host,players:Map(uid->{name,avatar,ready}),chat:[],state}
const leaveTimers=new Map();
const clearLeaveTimer=(rid,uid)=>{const k=rid+":"+uid,t=leaveTimers.get(k);if(t){clearTimeout(t);leaveTimers.delete(k)}};
const hasRoomSocket=(rid,uid,except)=>{for(const w of online.get(uid)||[])if(w!==except&&w.readyState===1&&w.room===rid)return true;return false};
const GAMES={jigsaw:"Jigsaw Puzzle",coloring:"Coloring Room",memory:"Memory Match",difference:"Find the Difference",quiz:"Quiz Room",crossword:"Crossword Puzzle",chess:"Chess Room",path:"Kawaii Path"};
const chessEngines=new Map();
const chessTimers=new Map();
const pathTimers=new Map();
const quizTimers=new Map();
function clearRoomExtras(rid){chessEngines.delete(rid);const t=chessTimers.get(rid);if(t){clearInterval(t);chessTimers.delete(rid)}const pt=pathTimers.get(rid);if(pt){clearInterval(pt);pathTimers.delete(rid)}const qt=quizTimers.get(rid);if(qt){clearTimeout(qt);quizTimers.delete(rid)}}
const PATH_TILES=[
 {id:0,zone:"park",kind:"start",val:0,label:"Park Gate",icon:"🏁",sub:"Start"},
 {id:1,zone:"park",kind:"plus",val:2,item:"apple",label:"Apple Tree",icon:"🍎",sub:"+1 🍎 (+2)"},
 {id:2,zone:"park",kind:"disco",val:1,label:"Disco Ball",icon:"🪩",sub:"All +1"},
 {id:3,zone:"park",kind:"extra",val:0,label:"Sunny Swing",icon:"🎲",sub:"Extra roll"},
 {id:4,zone:"park",kind:"minus",val:2,label:"Muddy Puddle",icon:"💧",sub:"-2 pts"},
 {id:5,zone:"park",kind:"plus",val:3,item:"star",label:"Kite Hill",icon:"⭐",sub:"+1 ⭐ (+3)"},
 {id:6,zone:"park",kind:"rainbow",val:0,label:"Rainbow Arch",icon:"🌈",sub:"Swap!"},
 {id:7,zone:"park",kind:"skip",val:0,label:"Park Bench",icon:"💤",sub:"Skip turn"},
 {id:8,zone:"cafe",kind:"plus",val:2,item:"apple",label:"Apple Pie",icon:"🥧",sub:"+1 🍎 (+2)"},
 {id:9,zone:"cafe",kind:"plus",val:2,label:"Latte Art",icon:"☕",sub:"+2 pts"},
 {id:10,zone:"cafe",kind:"minus",val:2,label:"Spilled Milk",icon:"🥛",sub:"-2 pts"},
 {id:11,zone:"cafe",kind:"extra",val:0,label:"Cream Boost",icon:"🎲",sub:"Extra roll"},
 {id:12,zone:"cafe",kind:"disco",val:1,label:"Cafe Jukebox",icon:"🪩",sub:"All +1"},
 {id:13,zone:"cafe",kind:"plus",val:3,item:"star",label:"Starry Macaron",icon:"⭐",sub:"+1 ⭐ (+3)"},
 {id:14,zone:"cafe",kind:"rainbow",val:0,label:"Sugar Rainbow",icon:"🌈",sub:"Swap!"},
 {id:15,zone:"cafe",kind:"skip",val:0,label:"Cozy Nap",icon:"💤",sub:"Skip turn"},
 {id:16,zone:"strawberry",kind:"plus",val:2,item:"apple",label:"Orchard Jam",icon:"🍎",sub:"+1 🍎 (+2)"},
 {id:17,zone:"strawberry",kind:"plus",val:3,label:"Berry Cake",icon:"🍰",sub:"+3 pts"},
 {id:18,zone:"strawberry",kind:"skip",val:0,label:"Tea Break",icon:"💤",sub:"Skip turn"},
 {id:19,zone:"strawberry",kind:"rainbow",val:0,label:"Berry Rainbow",icon:"🌈",sub:"Swap!"},
 {id:20,zone:"strawberry",kind:"minus",val:2,label:"Sour Drops",icon:"🍬",sub:"-2 pts"},
 {id:21,zone:"strawberry",kind:"extra",val:0,label:"Berry Hop",icon:"🎲",sub:"Extra roll"},
 {id:22,zone:"strawberry",kind:"disco",val:1,label:"Disco Party",icon:"🪩",sub:"All +1"},
 {id:23,zone:"strawberry",kind:"plus",val:3,item:"star",label:"Wish Cushion",icon:"⭐",sub:"+1 ⭐ (+3)"},
 {id:24,zone:"bus",kind:"plus",val:2,item:"apple",label:"Snack Stop",icon:"🍎",sub:"+1 🍎 (+2)"},
 {id:25,zone:"bus",kind:"minus",val:3,label:"Missed Bus",icon:"🚌",sub:"-3 pts"},
 {id:26,zone:"bus",kind:"disco",val:1,label:"Street Lights",icon:"🪩",sub:"All +1"},
 {id:27,zone:"bus",kind:"rainbow",val:0,label:"Rainbow Pass",icon:"🌈",sub:"Swap!"},
 {id:28,zone:"bus",kind:"extra",val:0,label:"Express Hop",icon:"🎲",sub:"Extra roll"},
 {id:29,zone:"bus",kind:"plus",val:3,item:"star",label:"Twilight Star",icon:"⭐",sub:"+1 ⭐ (+3)"},
 {id:30,zone:"bus",kind:"skip",val:0,label:"Red Light",icon:"💤",sub:"Skip turn"},
 {id:31,zone:"bus",kind:"finish",val:5,label:"Dreamy Town",icon:"🏆",sub:"Finish +5"}
];
const PATH_COLORS=["#e84a8a","#3290d6","#2fa866","#e08d1a"];
function advancePathTurn(st){
 const n=st.players.length;
 for(let step=1;step<=n*2;step++){
  const idx=(st.turnIdx+step)%n,pl=st.players[idx];
  if(pl.skip>0){pl.skip--;st.log=[...st.log,pl.name+" skipped a turn (💤)"].slice(-12);continue}
  st.turnIdx=idx;break;
 }
 st.turnDeadline=Date.now()+st.turnSec*1000;
}
function finishPathGame(r){
 const st=r.state;if(!st||st.finished)return;
 st.finished=true;
 const pt=pathTimers.get(r.id);if(pt){clearInterval(pt);pathTimers.delete(r.id)}
 const ranked=[...st.players].sort((a,b)=>(b.score-a.score)||((b.id===st.firstFinisher?1:0)-(a.id===st.firstFinisher?1:0))||(b.pos-a.pos));
 st.winner=ranked[0].name;st.winnerId=ranked[0].id;
 const ts=Date.now();
 for(const p of st.players){
  run("INSERT INTO scores VALUES(?,?,?,?)",p.id,"path",p.score,ts);
  award(p.id,"first-win");if(st.players.length>1)award(p.id,"social-player");
  if(one("SELECT COUNT(*) n FROM scores WHERE uid=?",p.id).n>=3)award(p.id,"puzzle-fan");
 }
 award(st.winnerId,"path-win");
}
function rollKawaiiPath(r,autoRoll=false){
 const st=r.state;if(!st||st.finished)return false;
 const idx=st.turnIdx,p=st.players[idx];if(!p)return false;
 const roll=crypto.randomInt(1,7);
 const from=p.pos,to=Math.min(PATH_TILES.length-1,from+roll);
 p.pos=to;
 const tile=PATH_TILES[to];
 let msg=`${autoRoll?"⏰ ":""}${p.name} rolled ${roll} → ${tile.icon} ${tile.label}`;
 let advance=true;
 if(tile.kind==="finish"){
  p.score+=tile.val;st.firstFinisher=p.id;
  msg+=` (+${tile.val} finish bonus!)`;
  st.lastRoll={by:p.name,roll,from,to,tile:tile.kind};st.lastEvent=msg;st.log=[...st.log,msg].slice(-12);
  finishPathGame(r);return true;
 }else if(tile.kind==="plus"){
  p.score+=tile.val;
  if(tile.item==="apple")p.apples++;
  if(tile.item==="star")p.stars++;
  msg+=` (${tile.sub})`;
 }else if(tile.kind==="minus"){
  p.score=Math.max(0,p.score-tile.val);msg+=` (-${tile.val} pts)`;
 }else if(tile.kind==="extra"){
  advance=false;msg+=" (Extra roll! 🎲)";
 }else if(tile.kind==="skip"){
  p.skip++;msg+=" (Skip next turn 💤)";
 }else if(tile.kind==="disco"){
  for(const pl of st.players)pl.score+=1;msg+=" (Everyone +1 pt 🪩)";
 }else if(tile.kind==="rainbow"){
  const others=st.players.map((pl,i)=>({pl,i})).filter(x=>x.i!==idx);
  if(others.length){
   others.sort((a,b)=>(b.pl.pos-a.pl.pos)||Math.abs(b.pl.pos-p.pos)-Math.abs(a.pl.pos-p.pos));
   const target=others[0].pl,tmp=p.pos;p.pos=target.pos;target.pos=tmp;
   msg+=` (Swapped with ${target.name} 🌈)`;
  }
 }
 st.lastRoll={by:p.name,roll,from,to,tile:tile.kind};
 st.lastEvent=msg;
 st.log=[...st.log,msg].slice(-12);
 if(advance)advancePathTurn(st);else st.turnDeadline=Date.now()+st.turnSec*1000;
 return true;
}
function startPathTimer(r){
 const prev=pathTimers.get(r.id);if(prev){clearInterval(prev);pathTimers.delete(r.id)}
 if(!r.state||!r.state.turnSec||r.state.finished)return;
 pathTimers.set(r.id,setInterval(()=>{
  const cur=rooms.get(r.id);if(!cur||!cur.state||cur.state.finished){clearInterval(pathTimers.get(r.id));pathTimers.delete(r.id);return}
  if(Date.now()>=cur.state.turnDeadline){rollKawaiiPath(cur,true);cast(cur,{t:"game-update",state:cur.state})}
 },1000).unref());
}
function buildChessState(ch,meta){
 const verbose=ch.moves({verbose:true});
 const legalMoves={},promoSet=new Set();
 for(const mv of verbose){
  (legalMoves[mv.from]||= []).includes(mv.to)||legalMoves[mv.from].push(mv.to);
  if(mv.promotion)promoSet.add(mv.from+"->"+mv.to);
 }
 const startCnt={p:8,r:2,n:2,b:2,q:1,k:1},curCnt={w:{p:0,r:0,n:0,b:0,q:0,k:0},b:{p:0,r:0,n:0,b:0,q:0,k:0}};
 let checkSq=null;
 const board=ch.board();
 for(let r=0;r<8;r++)for(let c=0;c<8;c++){
  const sq=board[r][c];
  if(!sq)continue;
  curCnt[sq.color][sq.type]++;
  if(ch.inCheck()&&sq.type==="k"&&sq.color===ch.turn())checkSq=sq.square;
 }
 const captured={w:[],b:[]};
 for(const side of ["w","b"])for(const tp of ["q","r","b","n","p"]){
  const lost=Math.max(0,startCnt[tp]-curCnt[side][tp]);
  for(let k=0;k<lost;k++)captured[side].push(side+tp.toUpperCase());
 }
 return {
  ...meta,
  fen:ch.fen(),
  turn:ch.turn(),
  moves:ch.history(),
  legalMoves,
  promoMoves:[...promoSet],
  captured,
  inCheck:ch.inCheck(),
  checkSq,
 };
}
function finishChess(r,winner,reason){
 const st=r.state;if(!st||st.finished)return;
 st.finished=true;st.winner=winner;st.reason=reason;st.drawOffer=null;st.rematchVotes=st.rematchVotes||[];
 const t=chessTimers.get(r.id);if(t){clearInterval(t);chessTimers.delete(r.id)}
 const wsScore=winner==="w"?100:winner==="draw"?50:10;
 const bsScore=winner==="b"?100:winner==="draw"?50:10;
 for(const [uid,sc] of [[st.whiteId,wsScore],[st.blackId,bsScore]]){
  run("INSERT INTO scores VALUES(?,?,?,?)",uid,"chess",sc,Date.now());
  award(uid,"first-win");award(uid,"social-player");
  if(one("SELECT COUNT(*) n FROM scores WHERE uid=?",uid).n>=3)award(uid,"puzzle-fan");
 }
 if(winner==="w")award(st.whiteId,"chess-win");
 if(winner==="b")award(st.blackId,"chess-win");
}
function startChessTimer(r){
 const prev=chessTimers.get(r.id);if(prev){clearInterval(prev);chessTimers.delete(r.id)}
 if(!r.state||!r.state.clockSec||r.state.finished)return;
 chessTimers.set(r.id,setInterval(()=>{
  const cur=rooms.get(r.id);if(!cur||!cur.state||cur.state.finished){clearInterval(chessTimers.get(r.id));chessTimers.delete(r.id);return}
  const st=cur.state,now=Date.now(),dt=now-st.lastTick;st.lastTick=now;
  st.clocks[st.turn]=Math.max(0,st.clocks[st.turn]-dt);
  if(st.clocks[st.turn]<=0){
   finishChess(cur,st.turn==="w"?"b":"w","timeout");
   cast(cur,{t:"game-update",state:cur.state});
  }
 },1000).unref());
}
const code=()=>crypto.randomBytes(3).toString("hex").toUpperCase();
const pub=r=>({id:r.id,name:r.name,game:r.game,pub:r.pub,host:r.host,started:!!r.state,players:[...r.players].map(([id,p])=>({id,...p,online:hasRoomSocket(r.id,id)}))});
const cast=(r,o,but)=>{for(const id of r.players.keys())if(id!==but)push(id,o)};
const publicRooms=()=>[...rooms.values()].filter(r=>r.pub).map(pub);
function broadcastPublicRooms(){const payload=JSON.stringify({t:"rooms-update",rooms:publicRooms()});for(const set of online.values())for(const w of set)if(w.readyState===1)w.send(payload)}
function finishGame(r,game,scores){for(const [id,p] of r.players){const score=Number(scores[p.name]||scores[id]||0);run("INSERT INTO scores VALUES(?,?,?,?)",id,game,score,Date.now());award(id,"first-win");if(r.players.size>1)award(id,"social-player");if(one("SELECT COUNT(*) n FROM scores WHERE uid=?",id).n>=3)award(id,"puzzle-fan");}}
app.get("/api/rooms",need,(req,res)=>res.json(publicRooms()));
const wss=new WebSocketServer({server:srv,path:"/ws",maxPayload:65536});
const hb=setInterval(()=>{for(const w of wss.clients){if(!w.isAlive){w.terminate();continue}w.isAlive=false;w.ping()}},30000).unref();
wss.on("connection",(ws,req)=>{const origin=req.headers.origin;const expectedHost=normHost(req.headers["x-forwarded-host"]||req.headers.host);if(origin){try{const u=new URL(origin);const okOrigin=normHost(u.host)===expectedHost||allowedOrigins.has(u.origin.toLowerCase())||allowedOrigins.has(normHost(u.host));if(!okOrigin)return ws.close(1008,"Origin not allowed")}catch{return ws.close(1008,"Bad origin")}}const me=who(req);if(!me)return ws.close(1008,"Please log in");ws.me=me;ws._cookieHeader=req.headers.cookie||"";ws.isAlive=true;ws.on("pong",()=>{ws.isAlive=true});const set=online.get(me.id)||online.set(me.id,new Set()).get(me.id);const firstConn=!set.size;set.add(ws);if(firstConn)notifyFriendsPresence(me.id,true);
 const leave=(immediate=true)=>{const rid=ws.room;if(!rid)return;const r=rooms.get(rid);ws.room=null;if(!r)return;const wasPub=r.pub;if(immediate){clearLeaveTimer(rid,me.id);r.players.delete(me.id);if(!r.players.size){rooms.delete(r.id);clearRoomExtras(r.id)}else{if(r.host===me.id)r.host=[...r.players.keys()][0];cast(r,{t:"room",room:pub(r)})}if(wasPub)broadcastPublicRooms();return}if(hasRoomSocket(rid,me.id,ws))return;cast(r,{t:"room",room:pub(r)});if(wasPub)broadcastPublicRooms();clearLeaveTimer(rid,me.id);leaveTimers.set(rid+":"+me.id,setTimeout(()=>{leaveTimers.delete(rid+":"+me.id);const cur=rooms.get(rid);if(!cur||hasRoomSocket(rid,me.id))return;cur.players.delete(me.id);if(!cur.players.size){rooms.delete(cur.id);clearRoomExtras(cur.id)}else{if(cur.host===me.id)cur.host=[...cur.players.keys()][0];cast(cur,{t:"room",room:pub(cur)})}if(wasPub)broadcastPublicRooms()},15000).unref())};
 ws.on("message",raw=>{let m;try{m=JSON.parse(raw)}catch{return ws.send(JSON.stringify({t:"err",text:"Invalid message format"}))}
  if(!m||typeof m!=="object")return;
  if(m.t==="dm"){const cid=typeof m.cid==="string"?m.cid.slice(0,32):undefined;const v=validateMsg(m.text,500,"Message");if(v.err)return ws.send(JSON.stringify({t:"err",text:v.err,cid}));const u=one("SELECT id,name FROM users WHERE name=?",clean(m.to,16));if(!u)return ws.send(JSON.stringify({t:"err",text:"User not found",cid}));if(u.id===me.id)return ws.send(JSON.stringify({t:"err",text:"Cannot message yourself",cid}));if(one("SELECT 1 FROM blocks WHERE (a=? AND b=?) OR (a=? AND b=?)",u.id,me.id,me.id,u.id))return ws.send(JSON.stringify({t:"err",text:"Cannot send message to this user",cid}));const av=one("SELECT avatar FROM users WHERE id=?",me.id)?.avatar||me.avatar;const ts=Date.now();const info=run("INSERT INTO msgs(a,b,text,ts) VALUES(?,?,?,?)",me.id,u.id,v.text,ts);const msgId=Number(info.lastInsertRowid);push(u.id,{t:"dm",id:msgId,from:me.name,to:u.name,peer:me.name,avatar:av,text:v.text,ts});push(me.id,{t:"dm",id:msgId,from:u.name,to:u.name,peer:u.name,mine:1,avatar:av,text:v.text,ts,cid});return}
  if(m.t==="dm-read"){const u=one("SELECT id FROM users WHERE name=?",clean(m.peer,16));if(u)run("UPDATE msgs SET read=1 WHERE a=? AND b=?",u.id,me.id);return}
  if(m.t==="create"){if(!GAMES[m.game])return ws.send(JSON.stringify({t:"err",text:"Unknown game"}));leave(true);const r={id:code(),name:clean(m.name,24)||me.name+"'s room",game:m.game,pub:!!m.pub,host:me.id,players:new Map(),chat:[],state:null};rooms.set(r.id,r);award(me.id,"first-room");m={t:"join",id:r.id}}
  if(m.t==="join"){const rid=String(m.id||"").trim().toUpperCase();const r=rooms.get(rid);if(!r)return ws.send(JSON.stringify({t:"err",code:"NO_ROOM",text:"Room not found"}));if(r.players.size>=8&&!r.players.has(me.id))return ws.send(JSON.stringify({t:"err",text:"Room is full"}));
   if(ws.room&&ws.room!==r.id)leave(true);clearLeaveTimer(r.id,me.id);const prev=r.players.get(me.id);const av=one("SELECT avatar FROM users WHERE id=?",me.id)?.avatar||me.avatar;r.players.set(me.id,{name:me.name,avatar:av,ready:prev?prev.ready:false});ws.room=r.id;cast(r,{t:"room",room:pub(r)});ws.send(JSON.stringify({t:"joined",room:pub(r),chat:r.chat,state:r.state}));if(r.pub)broadcastPublicRooms();return}
  const r=rooms.get(ws.room);
  if(m.t==="chat"){if(!r)return ws.send(JSON.stringify({t:"err",code:"NO_ROOM",text:"Not connected to this room — rejoining..."}));const v=validateMsg(m.text,200,"Message");if(v.err)return ws.send(JSON.stringify({t:"err",text:v.err}));const av=one("SELECT avatar FROM users WHERE id=?",me.id)?.avatar||me.avatar;const c={id:crypto.randomBytes(6).toString("hex"),name:me.name,avatar:av,text:v.text,ts:Date.now()};r.chat.push(c);r.chat=r.chat.slice(-50);return cast(r,{t:"chat",...c})}
  if(!r)return ws.send(JSON.stringify({t:"err",code:"NO_ROOM",text:"Not connected to this room"}));
  if(m.t==="leave")return leave(true);
  if(m.t==="invite"){const u=one("SELECT id FROM users WHERE name=?",clean(m.to,16));if(!u)return ws.send(JSON.stringify({t:"err",text:"User not found"}));push(u.id,{t:"invite",from:me.name,room:r.id,name:r.name});return}
  if(m.t==="ready"){const pl=r.players.get(me.id);if(pl){pl.ready=!!m.v;cast(r,{t:"room",room:pub(r)})}return}
  if(m.t==="start"){
   if(r.host!==me.id)return ws.send(JSON.stringify({t:"err",text:"Only the host can start the game"}));
   clearRoomExtras(r.id);
   const n=Math.max(2,Math.min(10,+m.cols||4)),rows=Math.max(2,Math.min(10,+m.rows||3)),t0=Date.now();
   const img=/^(jigsaw|games|coloring|spot-difference)\/[\w.-]+$/.test(m.img)?m.img:"jigsaw/rilakkuma.jpg";
   if(r.game==="jigsaw")r.state={img,cols:n,rows,t0,win:false,pieces:Array.from({length:n*rows},()=>({x:Math.random(),y:Math.random(),done:0,by:null}))};
   else if(r.game==="coloring")r.state={img:/^coloring\/[\w.-]+$/.test(m.img)?m.img:"coloring/picnic.jpg",t0,finished:false,strokes:[]};
   else if(r.game==="memory")r.state={t0,matched:[],cards:Array.from({length:16},(_,i)=>({pair:Math.floor(i/2),face:0,by:null})).sort(()=>Math.random()-.5),scores:{},finished:false};
   else if(r.game==="difference"){const spotImg=/^spot-difference\/(camera|school|windmill)\.jpg$/.test(m.img)?m.img:"spot-difference/camera.jpg";r.state={t0,img:spotImg,diffImg:spotImg.replace(".jpg","-changed.png"),found:[],spots:[[.18,.22],[.42,.38],[.72,.2],[.31,.72],[.81,.75]],scores:{},finished:false};}
   else if(r.game==="quiz")r.state={t0,round:0,scores:{},picks:{},answered:0,finished:false,questions:[{q:"Which language runs in a web browser?",a:["Python","JavaScript","C","SQL"],correct:1},{q:"What does HTML describe?",a:["Page structure","Database queries","Image editing","Network routing"],correct:0},{q:"Which one is a CSS property?",a:["SELECT","margin","print()","commit"],correct:1},{q:"What does HTTP stand for?",a:["Hypertext Transfer Protocol","High Text Transfer Program","Home Tool Transfer Process","Host Terminal Text Protocol"],correct:0}]};
   else if(r.game==="crossword")r.state={t0,grid:["...","..#","..."],answers:[{clue:"Across 1: A vehicle",row:0,col:0,dir:"across",length:3},{clue:"Across 4: A warm cozy drink",row:2,col:0,dir:"across",length:3},{clue:"Down 1: A feline pet",row:0,col:0,dir:"down",length:3},{clue:"Down 2: Past tense of eat",row:0,col:1,dir:"down",length:3}],solved:[],scores:{},finished:false};
   else if(r.game==="chess"){
    const entries=[...r.players.entries()];
    if(entries.length<2)return ws.send(JSON.stringify({t:"err",text:"Need 2 players to start Chess Room"}));
    const [[whiteId,wPl],[blackId,bPl]]=entries;
    const clockSec=[0,300,600].includes(+m.clock)?+m.clock:0;
    const ch=new Chess();chessEngines.set(r.id,ch);
    r.state=buildChessState(ch,{t0,whiteId,blackId,whiteName:wPl.name,blackName:bPl.name,lastMove:null,drawOffer:null,clockSec,clocks:{w:clockSec*1000,b:clockSec*1000},lastTick:Date.now(),finished:false,winner:null,reason:null,rematchVotes:[]});
    startChessTimer(r);
   }else if(r.game==="path"){
    const entries=[...r.players.entries()].slice(0,4);
    if(entries.length<2)return ws.send(JSON.stringify({t:"err",text:"Need 2 to 4 players to start Kawaii Path"}));
    const turnSec=[15,25,45].includes(+m.turnSec)?+m.turnSec:25;
    const players=entries.map(([id,pl],i)=>({id,name:pl.name,avatar:pl.avatar,color:PATH_COLORS[i],pos:0,score:0,apples:0,stars:0,skip:0}));
    r.state={t0,tiles:PATH_TILES,players,turnIdx:0,turnSec,turnDeadline:Date.now()+turnSec*1000,lastRoll:null,lastEvent:`${players[0].name} goes first!`,log:[`${players[0].name} goes first!`],finished:false,winner:null,winnerId:null,firstFinisher:null,rematchVotes:[]};
    startPathTimer(r);
   }
   award(me.id,"first-room");cast(r,{t:"start",state:r.state});if(r.pub)broadcastPublicRooms();return;
  }
  if(!r.state)return;
  if(m.t==="game-action"){
   const st=r.state;let accepted=false,payload={};
   if(r.game==="chess"){
    const isPlayer=me.id===st.whiteId||me.id===st.blackId;
    if(!isPlayer)return ws.send(JSON.stringify({t:"err",text:"Spectators are read-only"}));
    const myColor=me.id===st.whiteId?"w":"b";
    let ch=chessEngines.get(r.id);if(!ch){ch=new Chess(st.fen);chessEngines.set(r.id,ch)}
    if(m.action==="move"){
     if(st.finished)return ws.send(JSON.stringify({t:"err",text:"Game is already finished"}));
     if(st.turn!==myColor)return ws.send(JSON.stringify({t:"err",text:"Not your turn"}));
     if(st.clockSec>0){
      const now=Date.now();st.clocks[st.turn]=Math.max(0,st.clocks[st.turn]-(now-st.lastTick));st.lastTick=now;
      if(st.clocks[st.turn]<=0){finishChess(r,st.turn==="w"?"b":"w","timeout");accepted=true}
     }
     if(!st.finished){
      let mv=null;
      try{mv=ch.move({from:String(m.from||""),to:String(m.to||""),promotion:m.promotion||"q"})}catch{}
      if(!mv)return ws.send(JSON.stringify({t:"err",text:"Illegal chess move"}));
      r.state=buildChessState(ch,{t0:st.t0,whiteId:st.whiteId,blackId:st.blackId,whiteName:st.whiteName,blackName:st.blackName,lastMove:{from:mv.from,to:mv.to},drawOffer:null,clockSec:st.clockSec,clocks:st.clocks,lastTick:Date.now(),finished:false,winner:null,reason:null,rematchVotes:[]});
      if(ch.isCheckmate())finishChess(r,myColor,"checkmate");
      else if(ch.isStalemate())finishChess(r,"draw","stalemate");
      else if(ch.isThreefoldRepetition())finishChess(r,"draw","repetition");
      else if(ch.isInsufficientMaterial())finishChess(r,"draw","insufficient");
      else if(ch.isDraw())finishChess(r,"draw","draw");
      accepted=true;
     }
    }else if(m.action==="resign"&&!st.finished){
     finishChess(r,myColor==="w"?"b":"w","resign");accepted=true;
    }else if(m.action==="offer-draw"&&!st.finished){
     st.drawOffer=myColor;accepted=true;
    }else if(m.action==="accept-draw"&&!st.finished&&st.drawOffer&&st.drawOffer!==myColor){
     finishChess(r,"draw","agreement");accepted=true;
    }else if(m.action==="decline-draw"&&!st.finished){
     st.drawOffer=null;accepted=true;
    }else if(m.action==="rematch"&&st.finished){
     st.rematchVotes=st.rematchVotes||[];
     if(!st.rematchVotes.includes(myColor))st.rematchVotes.push(myColor);
     if(st.rematchVotes.includes("w")&&st.rematchVotes.includes("b")){
      const chNew=new Chess();chessEngines.set(r.id,chNew);
      r.state=buildChessState(chNew,{t0:Date.now(),whiteId:st.blackId,blackId:st.whiteId,whiteName:st.blackName,blackName:st.whiteName,lastMove:null,drawOffer:null,clockSec:st.clockSec,clocks:{w:st.clockSec*1000,b:st.clockSec*1000},lastTick:Date.now(),finished:false,winner:null,reason:null,rematchVotes:[]});
      startChessTimer(r);
     }
     accepted=true;
    }
    if(accepted){run("INSERT INTO game_events(uid,game,action,ts) VALUES(?,?,?,?)",me.id,r.game,m.action,Date.now());cast(r,{t:"game-update",state:r.state});}
    return;
   }
   if(r.game==="path"){
    const pIdx=st.players.findIndex(pl=>pl.id===me.id);
    if(pIdx<0)return ws.send(JSON.stringify({t:"err",text:"Spectators are read-only"}));
    if(m.action==="roll"){
     if(st.finished)return ws.send(JSON.stringify({t:"err",text:"Race is already finished"}));
     if(pIdx!==st.turnIdx)return ws.send(JSON.stringify({t:"err",text:"Not your turn"}));
     accepted=rollKawaiiPath(r,false);
    }else if(m.action==="rematch"&&st.finished){
     st.rematchVotes=st.rematchVotes||[];
     if(!st.rematchVotes.includes(me.id))st.rematchVotes.push(me.id);
     const activeIds=st.players.map(pl=>pl.id).filter(id=>r.players.has(id));
     if(activeIds.length>=2&&activeIds.every(id=>st.rematchVotes.includes(id))){
      const rot=[...st.players.slice(1),st.players[0]].map((pl,i)=>({...pl,color:PATH_COLORS[i],pos:0,score:0,apples:0,stars:0,skip:0}));
      r.state={t0:Date.now(),tiles:PATH_TILES,players:rot,turnIdx:0,turnSec:st.turnSec,turnDeadline:Date.now()+st.turnSec*1000,lastRoll:null,lastEvent:`Rematch! ${rot[0].name} goes first!`,log:[`Rematch! ${rot[0].name} goes first!`],finished:false,winner:null,winnerId:null,firstFinisher:null,rematchVotes:[]};
      startPathTimer(r);
     }else if(activeIds.length<2)return ws.send(JSON.stringify({t:"err",text:"Need at least 2 players to start a rematch"}));
     accepted=true;
    }
    if(accepted){run("INSERT INTO game_events(uid,game,action,ts) VALUES(?,?,?,?)",me.id,r.game,m.action,Date.now());cast(r,{t:"game-update",state:r.state});}
    return;
   }
   if(r.game==="memory"&&m.action==="flip"&&!st.finished){const i=+m.index,c=st.cards[i];if(c&&!c.face&&!st.matched.includes(c.pair)){const up=st.cards.filter(x=>x.face&&!st.matched.includes(x.pair));if(up.length>=2)return;c.face=1;c.by=me.name;const now=st.cards.filter(x=>x.face&&!st.matched.includes(x.pair));if(now.length===2){if(now[0].pair===now[1].pair){st.matched.push(c.pair);st.scores[me.name]=(st.scores[me.name]||0)+10;}else{setTimeout(()=>{if(rooms.get(r.id)!==r||r.state!==st)return;now.forEach(x=>x.face=0);cast(r,{t:"game-update",state:st,action:"hide"});},1000);}}accepted=true;payload={index:i,card:c};if(st.matched.length===8){st.finished=true;finishGame(r,"memory",st.scores);}}}
   if(r.game==="difference"&&m.action==="spot"&&!st.finished){const i=+m.index;if(st.spots[i]&&!st.found.includes(i)){st.found.push(i);st.scores[me.name]=(st.scores[me.name]||0)+1;accepted=true;payload={index:i,found:st.found,scores:st.scores};if(st.found.length===st.spots.length){st.finished=true;finishGame(r,"difference",st.scores);}}}
   if(r.game==="quiz"&&m.action==="answer"&&!st.finished){const qi=st.questions[st.round];const ans=+m.answer;if(qi&&Number.isInteger(ans)&&ans>=0&&ans<qi.a.length&&!st.answered){st.picks=st.picks||{};if(st.picks[me.id]!==undefined)return;st.picks[me.id]=ans;if(ans===qi.correct)st.scores[me.name]=(st.scores[me.name]||0)+10;accepted=true;payload={scores:st.scores};const allPicked=[...r.players.keys()].every(id=>st.picks[id]!==undefined);const advance=()=>{quizTimers.delete(r.id);if(rooms.get(r.id)!==r||r.state!==st||st.finished)return;st.round++;st.picks={};if(st.round>=st.questions.length){finishGame(r,"quiz",st.scores);st.round=st.questions.length;st.finished=true;st.answered=1;}else st.answered=0;cast(r,{t:"game-update",state:st,action:"next"});};if(allPicked){const prev=quizTimers.get(r.id);if(prev){clearTimeout(prev);quizTimers.delete(r.id)}st.answered=1;quizTimers.set(r.id,setTimeout(advance,1200).unref());}else if(!quizTimers.has(r.id)){quizTimers.set(r.id,setTimeout(()=>{st.answered=1;advance();},2500).unref());}}}
   if(r.game==="crossword"&&m.action==="word"&&!st.finished){const i=+m.index,a=st.answers[i],words=["CAR","TEA","CAT","ATE"];if(a&&!st.solved.includes(i)){if(String(m.value||"").trim().toUpperCase()===words[i]){st.solved.push(i);st.scores[me.name]=(st.scores[me.name]||0)+a.length*5;accepted=true;payload={solved:st.solved,scores:st.scores};if(st.solved.length===st.answers.length){st.finished=true;finishGame(r,"crossword",st.scores);}}else return ws.send(JSON.stringify({t:"err",text:"Not quite right — try again!"}))}}
   if(r.game==="coloring"&&m.action==="finish"&&!st.finished&&r.host===me.id){st.finished=true;const sc={};for(const [,pl] of r.players)sc[pl.name]=Math.max(10,st.strokes.length);finishGame(r,"coloring",sc);accepted=true;}
   if(accepted){run("INSERT INTO game_events(uid,game,action,ts) VALUES(?,?,?,?)",me.id,r.game,m.action,Date.now());cast(r,{t:"game-update",state:st,...payload});}return;
  }
  if(m.t==="move"&&r.game==="jigsaw"&&!r.state.win){const idx=+m.i;const p=Number.isInteger(idx)?r.state.pieces[idx]:null;if(!p||p.done)return;p.x=Math.min(1,Math.max(0,+m.x||0));p.y=Math.min(1,Math.max(0,+m.y||0));
   if(m.drop){const cx=(idx%r.state.cols+.5)/r.state.cols,cy=(Math.floor(idx/r.state.cols)+.5)/r.state.rows;if(Math.hypot(p.x-cx,p.y-cy)<.04){p.x=cx;p.y=cy;p.done=1;p.by=me.name}}
   const all=r.state.pieces.every(x=>x.done);if(all)r.state.win=true;cast(r,{t:"move",i:idx,x:p.x,y:p.y,done:p.done,by:p.by,win:all});
   if(all){const score=Math.max(10,Math.round(10000/((Date.now()-r.state.t0)/1000)));const sc={};for(const [,pl] of r.players)sc[pl.name]=score;finishGame(r,"jigsaw",sc)}return}
  if(m.t==="stroke"&&r.game==="coloring"&&!r.state.finished){const s={n:me.name,c:/^#[0-9a-f]{6}$/i.test(m.c)?m.c:"#000000",w:Math.min(40,+m.w||6),p:(m.p||[]).slice(0,200).map(Number)};r.state.strokes.push(s);if(r.state.strokes.length>600)r.state.strokes=r.state.strokes.slice(-600);return cast(r,{t:"stroke",s},me.id)}
 });
 ws.on("close",()=>{const s=online.get(me.id);if(s){s.delete(ws);if(!s.size){online.delete(me.id);notifyFriendsPresence(me.id,false)}}leave(false)})});
const port=Number(process.env.PORT)||3000;
const host=process.env.IP||process.env.HOST;
const onReady=()=>console.log("Here We Meet is open on "+(host?host+":":"port ")+port);
if(host)srv.listen(port,host,onReady);else srv.listen(port,onReady);
for(const sig of ["SIGINT","SIGTERM"])process.on(sig,()=>{clearInterval(hb);srv.close(()=>{db.close();process.exit(0)});setTimeout(()=>process.exit(1),10000).unref()});
