// HWM phases 2-5: social platform, six game modes, multiplayer, achievements and hardening
const express=require("express"),fs=require("fs"),path=require("path"),crypto=require("crypto"),http=require("http");
const {DatabaseSync}=require("node:sqlite"),{WebSocketServer}=require("ws"),{Chess}=require("chess.js");
const SS=require("./games/strawberry-seasons");
const {promisify}=require("util");
const scryptAsync=promisify(crypto.scrypt);
if(process.env.NODE_ENV==="production"&&!process.env.SESSION_SECRET){
 console.error("Fatal: SESSION_SECRET is required when NODE_ENV=production");
 process.exit(1);
}
function findPersistedDatabase(){
 if(process.env.DATABASE_PATH)return path.resolve(process.env.DATABASE_PATH);
 const candidates=[
  path.join(__dirname,"data","hwm.db"),
  path.join(__dirname,"hwm.db"),
  path.join(process.cwd(),"data","hwm.db"),
  path.join(process.cwd(),"hwm.db"),
 ];
 const seen=new Set(),existing=[];
 for(const candidate of candidates){
  const resolved=path.resolve(candidate);
  if(seen.has(resolved)||!fs.existsSync(resolved))continue;
  seen.add(resolved);
  try{
   const probe=new DatabaseSync(resolved,{readOnly:true});
   const count=Number(probe.prepare("SELECT COUNT(*) AS c FROM users").get()?.c||0);
   probe.close();
   existing.push({candidate:resolved,count});
  }catch{}
 }
 if(existing.length){
  existing.sort((a,b)=>b.count-a.count);
  if(existing.length>1&&existing[0].count>0)console.log("Using persisted HWM database:",existing[0].candidate);
  return existing[0].candidate;
 }
 return path.join(__dirname,"hwm.db");
}
const dbPath=findPersistedDatabase();
fs.mkdirSync(path.dirname(dbPath),{recursive:true});
console.log("HWM persistent database:",dbPath);
function findPersistedUploads(){
 if(process.env.UPLOADS_DIR)return path.resolve(process.env.UPLOADS_DIR);
 const candidates=[path.join(__dirname,"uploads"),path.join(path.dirname(dbPath),"uploads")];
 for(const candidate of candidates){
  try{if(fs.readdirSync(candidate).length)return path.resolve(candidate)}catch{}
 }
 return path.resolve(path.dirname(dbPath),"uploads");
}
const uploadsDir=findPersistedUploads();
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
CREATE TABLE IF NOT EXISTS memberships(uid INTEGER PRIMARY KEY,tier TEXT DEFAULT 'supporter',active INTEGER DEFAULT 0,expires_at INTEGER DEFAULT 0,source TEXT DEFAULT '',external_id TEXT DEFAULT '',updated_at INTEGER DEFAULT 0);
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
const sessCols=new Set(q("PRAGMA table_info(sess)").map(c=>c.name));
if(!sessCols.has("created"))db.exec("ALTER TABLE sess ADD COLUMN created INTEGER");
run("UPDATE sess SET created=? WHERE created IS NULL",Date.now());
run("DELETE FROM sess WHERE created<?",Date.now()-30*24*60*60*1000);
const app=express(),srv=http.createServer(app);
app.set("trust proxy",1);
app.disable("x-powered-by");
app.use((req,res,next)=>{
 const nonce=crypto.randomBytes(16).toString("base64");
 res.locals.cspNonce=nonce;
 res.setHeader("Content-Security-Policy",`default-src 'self'; img-src 'self' data: blob:; script-src 'self' 'nonce-${nonce}'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self' ws: wss: blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'self'; form-action 'self'`);
 res.setHeader("X-Content-Type-Options","nosniff");
 res.setHeader("Referrer-Policy","strict-origin-when-cross-origin");
 res.setHeader("X-Frame-Options","SAMEORIGIN");
 res.setHeader("Permissions-Policy","camera=(), microphone=(), geolocation=()");
 if(process.env.NODE_ENV==="production")res.setHeader("Strict-Transport-Security","max-age=15552000; includeSubDomains");
 res.setHeader("Cross-Origin-Opener-Policy","same-origin");
 if(req.path.startsWith("/api/"))res.setHeader("Cache-Control","no-store");
 next();
});
app.use(express.json({limit:"100kb"}));
app.use(express.urlencoded({extended:false,limit:"32kb"}));
app.use("/vendor/three",express.static(path.join(__dirname,"node_modules","three"),{maxAge:"7d"}));
app.get("/health",(_req,res)=>res.json({ok:true,service:"here-we-meet",database:"persistent"}));
const indexHtmlPath=path.join(__dirname,"public","index.html");
app.get(["/","/index.html"],(req,res)=>{
 const me=who(req);
 const th=me?{preset:me.theme_preset||"calm-blue",color:me.theme_color||"#2d76a8",mode:me.theme_mode==="night"?"night":"day"}:{preset:"calm-blue",color:"#2d76a8",mode:"day"};
 const safeJson=JSON.stringify(th).replace(/</g,"\\u003c");
 const nonce=res.locals.cspNonce;
 let html=fs.readFileSync(indexHtmlPath,"utf8")
  .replace("<!--HWM_THEME-->",`<script>window.__HWM_THEME__=${safeJson};</script>`)
  .replace(/<script\b([^>]*)>/gi,(tag,attrs)=>/\bnonce\s*=/.test(attrs)?tag:`<script nonce="${nonce}"${attrs}>`);
 res.setHeader("Cache-Control","no-store");
 res.type("html").send(html);
});
app.use("/uploads",(req,res,next)=>{res.setHeader("Cache-Control","private");res.setHeader("Content-Disposition","inline");next()},express.static(uploadsDir,{maxAge:"7d",immutable:false}));
app.use(express.static(path.join(__dirname,"public"),{maxAge:"1h"}));
function detectImageExt(buf){
 if(!Buffer.isBuffer(buf)||buf.length<12)return null;
 if(buf[0]===0x89&&buf[1]===0x50&&buf[2]===0x4e&&buf[3]===0x47&&buf[4]===0x0d&&buf[5]===0x0a&&buf[6]===0x1a&&buf[7]===0x0a)return "png";
 if(buf[0]===0xff&&buf[1]===0xd8&&buf[2]===0xff)return "jpg";
 if(buf.toString("ascii",0,4)==="RIFF"&&buf.toString("ascii",8,12)==="WEBP")return "webp";
 return null;
}
function deleteOldUpload(av,uid){if(typeof av==="string"&&av.startsWith("/uploads/")&&(!uid||!one("SELECT 1 FROM users WHERE avatar=? AND id!=?",av,uid)))fs.rmSync(path.join(uploadsDir,path.basename(av)),{force:true})}
function syncRoomAvatar(uid,av){for(const r of rooms.values()){const pl=r.players.get(uid);if(pl){pl.avatar=av;cast(r,{t:"room",room:pub(r)})}}}
const hash=async(p,s)=>Buffer.from(await scryptAsync(String(p).slice(0,128),s,32)).toString("hex");
const hashRoomPass=async pw=>{const s=String(pw||"").trim().slice(0,64);if(!s)return null;const salt=crypto.randomBytes(8).toString("hex");return salt+":"+Buffer.from(await scryptAsync(s,salt,32)).toString("hex")};
const verifyRoomPass=async(pw,stored)=>{if(!stored)return true;const [salt,hex]=String(stored).split(":");if(!salt||!hex)return false;const derived=await scryptAsync(String(pw||"").trim().slice(0,64),salt,32);const expected=Buffer.from(hex,"hex");return derived.length===expected.length&&crypto.timingSafeEqual(derived,expected)};
const tokHash=t=>process.env.SESSION_SECRET?crypto.createHmac("sha256",process.env.SESSION_SECRET).update(t).digest("hex"):crypto.createHash("sha256").update(t).digest("hex");
const legacyTokHash=t=>crypto.createHash("sha256").update(t).digest("hex");
const ck=h=>Object.fromEntries((h||"").split(/;\s*/).filter(Boolean).map(c=>{const s=c.trim(),i=s.indexOf("=");return i<0?[s,""]:[s.slice(0,i),s.slice(i+1)]}));
const developerNames=new Set((process.env.DEVELOPER_NAMES||"rymrimi").split(",").map(s=>s.trim().toLowerCase()).filter(Boolean));
const membershipFor=uid=>{
 const m=one("SELECT tier,active,expires_at FROM memberships WHERE uid=?",uid);
 if(!m||!m.active)return {supporter:false,tier:""};
 if(m.expires_at&&m.expires_at<Date.now())return {supporter:false,tier:""};
 return {supporter:true,tier:String(m.tier||"supporter").slice(0,32)};
};
const who=req=>{
 const t=ck(req.headers.cookie).t;if(!t)return null;
 let token=tokHash(t),r=one("SELECT uid,created FROM sess WHERE token=?",token);
 if(!r&&process.env.SESSION_SECRET){
  token=legacyTokHash(t);
  r=one("SELECT uid,created FROM sess WHERE token=?",token);
  if(r){run("UPDATE sess SET token=? WHERE token=?",tokHash(t),token);token=tokHash(t)}
 }
 if(!r)return null;
 if(!r.created||r.created<Date.now()-30*24*60*60*1000){run("DELETE FROM sess WHERE token=?",token);return null}
 const u=one("SELECT id,name,avatar,bio,bg,color,theme_color,theme_mode,theme_preset FROM users WHERE id=?",r.uid);
 if(!u)return null;
 const member=membershipFor(u.id);
 return {
  ...u,
  bg:/^(stickers|backgrounds)\/[a-zA-Z0-9_-]+\.(png|jpe?g|gif|webp)$|^[a-zA-Z0-9_-]+\.(png|jpe?g|gif|webp)$/.test(u.bg||"")?u.bg:"",
  color:/^#[0-9a-f]{6}$/i.test(u.color||"")?u.color:"#f4679f",
  theme_color:/^#[0-9a-f]{6}$/i.test(u.theme_color||"")?u.theme_color:"#2d76a8",
  theme_mode:u.theme_mode==="night"?"night":"day",
  theme_preset:/^[a-z0-9-]{1,32}$/i.test(u.theme_preset||"")?u.theme_preset:"calm-blue",
  developer:developerNames.has(String(u.name).toLowerCase()),
  supporter:member.supporter,
  supporter_tier:member.tier
 };
};
const need=(req,res,next)=>{req.me=who(req);req.me?next():res.status(401).json({error:"Please log in"})};
const rateMaps=new Map();
function centralLimit({keyFn=()=>"",windowMs=60000,max=20,name="request"}={}){
 return (req,res,next)=>{
  const now=Date.now(),key=String(keyFn(req)||req.ip),bucketKey=name+":"+key;
  let arr=(rateMaps.get(bucketKey)||[]).filter(t=>now-t<windowMs);
  if(arr.length>=max){res.setHeader("Retry-After",String(Math.ceil(windowMs/1000)));return res.status(429).json({error:"Too many requests; please wait"})}
  arr.push(now);rateMaps.set(bucketKey,arr);if(rateMaps.size>5000){for(const [k,v] of rateMaps)if(v.every(t=>now-t>=windowMs))rateMaps.delete(k)}
  next();
 }
}
const ipLimit=(req,max=10,windowMs=60000)=>centralLimit({keyFn:r=>r.ip,windowMs,max,name:req.path});
const limit=centralLimit({keyFn:r=>r.ip,max:10,name:"auth-ip"});
const clean=(s,n)=>String(s||"").trim().slice(0,n);
const sec=()=>process.env.NODE_ENV==="production"?"; Secure":"";
function login(res,uid){const t=crypto.randomBytes(24).toString("hex");run("INSERT INTO sess(token,uid,created) VALUES(?,?,?)",tokHash(t),uid,Date.now());res.setHeader("Set-Cookie",`t=${t}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000${sec()}`)}
app.post("/api/register",limit,centralLimit({keyFn:r=>r.ip,windowMs:24*60*60*1000,max:8,name:"register-day"}),async(req,res)=>{const b=req.body&&typeof req.body==="object"?req.body:{};const n=clean(b.name,16),p=String(b.pass||"").slice(0,128);
 if(!/^[\w-]{3,16}$/.test(n))return res.status(400).json({error:"Name: 3-16 letters, numbers, _ or -"});
 if(["admin","root","support","moderator","hwm","system"].includes(n.toLowerCase()))return res.status(400).json({error:"That name is reserved"});
 if(p.length<8)return res.status(400).json({error:"Password needs 8+ characters"});
 if(one("SELECT 1 FROM users WHERE name=?",n))return res.status(409).json({error:"That name is taken"});
 const s=crypto.randomBytes(16).toString("hex"),r=run("INSERT INTO users(name,salt,hash) VALUES(?,?,?)",n,s,await hash(p,s));login(res,Number(r.lastInsertRowid));res.json({ok:1})});
app.post("/api/login",limit,async(req,res)=>{const b=req.body&&typeof req.body==="object"?req.body:{};const u=one("SELECT * FROM users WHERE name=?",clean(b.name,16));const pass=String(b.pass||"").slice(0,128);const salt=u?.salt||crypto.randomBytes(16).toString("hex");const actual=await hash(pass,salt);const expected=u&&Buffer.from(u.hash,"hex");const derived=Buffer.from(actual,"hex");
 if(!u||derived.length!==expected.length||!crypto.timingSafeEqual(expected,derived))return res.status(401).json({error:"Wrong name or password"});login(res,u.id);res.json({ok:1})});
app.post("/api/logout",(req,res)=>{const t=ck(req.headers.cookie).t;if(t){const row=one("SELECT uid FROM sess WHERE token=?",tokHash(t));run("DELETE FROM sess WHERE token=?",tokHash(t));if(row){const leftSocks=[...(online.get(row.uid)||[])].filter(w=>ck(w._cookieHeader).t===t);for(const w of leftSocks)try{w.close(1000,"Logged out")}catch{}}}res.setHeader("Set-Cookie",`t=; HttpOnly; SameSite=Lax; Max-Age=0; Path=/${sec()}`);res.json({ok:1})});
app.post("/api/logout-all",need,(req,res)=>{
 run("DELETE FROM sess WHERE uid=?",req.me.id);
 for(const w of online.get(req.me.id)||[])try{w.close(1000,"Logged out everywhere")}catch{}
 res.setHeader("Set-Cookie",`t=; HttpOnly; SameSite=Lax; Max-Age=0; Path=/${sec()}`);
 res.json({ok:1});
});
app.get("/api/me",(req,res)=>res.json({me:who(req)}));
app.get("/api/support",need,(req,res)=>{
 const rawUrl=String(process.env.KO_FI_URL||"https://ko-fi.com/rimirym").trim();
 const kofiUrl=/^https?:\/\/[^\s<>"']{8,300}$/i.test(rawUrl)&&/ko-fi\.com/i.test(rawUrl)?rawUrl:"https://ko-fi.com/rimirym";
 const member=membershipFor(req.me.id);
 res.json({kofiUrl,username:req.me.name,developer:developerNames.has(String(req.me.name).toLowerCase()),supporter:member.supporter,tier:member.tier});
});
app.post("/api/kofi/webhook",centralLimit({keyFn:r=>r.ip,max:30,name:"kofi-webhook"}),(req,res)=>{
 const secret=String(process.env.KO_FI_VERIFICATION_TOKEN||"").trim();
 if(!secret)return res.status(503).json({error:"Ko-fi verification is not configured"});
 let data={};
 try{data=typeof req.body?.data==="string"?JSON.parse(req.body.data):req.body?.data||{}}catch{return res.status(400).json({error:"Invalid Ko-fi payload"})}
 if(typeof data.verification_token==="string"&&data.verification_token===secret){
  const message=String(data.message||"");
  const tagged=message.match(/\bHWM:([A-Za-z0-9_-]{3,16})\b/i);
  const candidate=tagged?.[1]||String(data.from_name||"").trim();
  const u=candidate?one("SELECT id,name FROM users WHERE name=?",candidate):null;
  if(u){
   const isSubscription=String(data.is_subscription_payment||"").toLowerCase()==="true"||String(data.type||"").toLowerCase().includes("subscription");
   const tier=String(data.tier_name||"Supporter").trim().slice(0,32)||"Supporter";
   const expires=isSubscription?Date.now()+31*24*60*60*1000:Date.now()+30*24*60*60*1000;
   run("INSERT INTO memberships(uid,tier,active,expires_at,source,external_id,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(uid) DO UPDATE SET tier=excluded.tier,active=1,expires_at=excluded.expires_at,source='kofi',external_id=excluded.external_id,updated_at=excluded.updated_at",
    u.id,tier,1,expires,String(data.kofi_transaction_id||data.transaction_id||"").slice(0,64),Date.now());
  }
  return res.json({ok:true,matched:!!u});
 }
 return res.status(401).json({error:"Invalid Ko-fi verification token"});
});
const online=new Map(); // uid -> Set(ws)
const isOn=id=>online.has(id);
app.get("/api/users",need,(req,res)=>res.json(q("SELECT id,name,avatar FROM users WHERE id!=? AND id NOT IN(SELECT a FROM blocks WHERE b=?) ORDER BY id DESC LIMIT 60",req.me.id,req.me.id).map(u=>({...u,online:isOn(u.id)}))));
app.get("/api/user/:name",need,(req,res)=>{const u=one("SELECT id,name,avatar,bio,bg,color,theme_color,theme_mode,theme_preset FROM users WHERE name=?",req.params.name);if(!u)return res.status(404).json({error:"No such user"});
 if(one("SELECT 1 FROM blocks WHERE a=? AND b=?",u.id,req.me.id))return res.status(403).json({error:"This page is not available"});
 const f=one("SELECT status,a FROM friends WHERE (a=? AND b=?) OR (a=? AND b=?)",req.me.id,u.id,u.id,req.me.id);
 const member=membershipFor(u.id);
 res.json({...u,online:isOn(u.id),developer:developerNames.has(String(u.name).toLowerCase()),supporter:member.supporter,supporter_tier:member.tier,friend:f?(f.status==="ok"?"friends":f.a===req.me.id?"sent":"received"):"none",
  guestbook:q("SELECT g.id,g.text,g.ts,u.name,u.avatar FROM guest g JOIN users u ON u.id=g.from_uid WHERE g.to_uid=? ORDER BY g.id DESC LIMIT 30",u.id),
  best:q("SELECT game,MAX(score) s FROM scores WHERE uid=? GROUP BY game",u.id)})});
app.put("/api/me",need,centralLimit({keyFn:r=>r.me.id,max:30,name:"profile"}),(req,res)=>{const b=req.body&&typeof req.body==="object"?req.body:{};
 const okA=/^(stickers|backgrounds)\/[a-zA-Z0-9_-]+\.(png|jpe?g|gif|webp)$/i;
 const okUp=/^\/uploads\/[a-f0-9]{32}\.(png|jpg|webp)$/i;
 const requested=typeof b.avatar==="string"?b.avatar:"";
 let nextAv=okA.test(requested)||requested===""?requested||req.me.avatar:req.me.avatar;
 if(okUp.test(requested)){if(requested!==req.me.avatar)return res.status(403).json({error:"Avatar upload ownership mismatch"});nextAv=requested}
 const tc=/^#[0-9a-f]{6}$/i.test(b.theme_color)?b.theme_color:(/^#[0-9a-f]{6}$/i.test(b.color)?b.color:(req.me.theme_color||"#2d76a8"));
 const tm=b.theme_mode==="night"?"night":b.theme_mode==="day"?"day":(req.me.theme_mode||"day");
 const tp=/^[a-z0-9-]{1,32}$/i.test(String(b.theme_preset||""))?String(b.theme_preset):(req.me.theme_preset||"calm-blue");
 const c=/^#[0-9a-f]{6}$/i.test(b.color)?b.color:tc;
 if(nextAv!==req.me.avatar&&!nextAv.startsWith("/uploads/"))deleteOldUpload(req.me.avatar,req.me.id);
 run("UPDATE users SET bio=?,avatar=?,bg=?,color=?,theme_color=?,theme_mode=?,theme_preset=? WHERE id=?",clean(b.bio,300),nextAv,okA.test(b.bg)||b.bg===""?b.bg:req.me.bg,c,tc,tm,tp,req.me.id);
 if(nextAv!==req.me.avatar)syncRoomAvatar(req.me.id,nextAv);
 res.json({ok:1,avatar:nextAv})});
app.post("/api/me/avatar",need,centralLimit({keyFn:r=>r.me.id,max:10,name:"avatar"}),(req,res,next)=>{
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
 deleteOldUpload(req.me.avatar,req.me.id);
 run("UPDATE users SET avatar=? WHERE id=?",nextAv,req.me.id);
 syncRoomAvatar(req.me.id,nextAv);
 res.json({ok:1,avatar:nextAv});
});
app.get("/api/posts",need,(req,res)=>res.json(q(`SELECT p.id,p.text,p.ts,u.name,u.avatar,(SELECT COUNT(*) FROM likes WHERE pid=p.id) likes,(SELECT COUNT(*) FROM likes WHERE pid=p.id AND uid=?) mine FROM posts p JOIN users u ON u.id=p.uid WHERE p.uid NOT IN(SELECT a FROM blocks WHERE b=?) ORDER BY p.id DESC LIMIT 40`,req.me.id,req.me.id).map(p=>({...p,comments:q("SELECT c.text,u.name,u.avatar FROM comments c JOIN users u ON u.id=c.uid WHERE pid=? AND c.uid NOT IN(SELECT b FROM blocks WHERE a=?) ORDER BY c.id LIMIT 20",p.id,req.me.id)}))));
app.post("/api/posts",need,centralLimit({keyFn:r=>r.me.id,max:20,name:"posts"}),(req,res)=>{const t=typeof req.body?.text==="string"?clean(req.body.text,500):"";if(!t)return res.status(400).json({error:"Write something first"});run("INSERT INTO posts(uid,text,ts) VALUES(?,?,?)",req.me.id,t,Date.now());res.json({ok:1})});
app.post("/api/posts/:id/like",need,centralLimit({keyFn:r=>r.me.id,max:30,name:"likes"}),(req,res)=>{const id=Number(req.params.id);if(!Number.isInteger(id)||!one("SELECT 1 FROM posts WHERE id=?",id))return res.status(404).json({error:"Post not found"});const post=one("SELECT uid FROM posts WHERE id=?",id);if(one("SELECT 1 FROM blocks WHERE (a=? AND b=?) OR (a=? AND b=?)",req.me.id,post.uid,post.uid,req.me.id))return res.status(403).json({error:"Blocked"});one("SELECT 1 FROM likes WHERE pid=? AND uid=?",id,req.me.id)?run("DELETE FROM likes WHERE pid=? AND uid=?",id,req.me.id):run("INSERT INTO likes VALUES(?,?)",id,req.me.id);res.json({ok:1})});
app.post("/api/posts/:id/comment",need,centralLimit({keyFn:r=>r.me.id,max:30,name:"comments"}),(req,res)=>{const id=Number(req.params.id);const t=typeof req.body?.text==="string"?clean(req.body.text,300):"";const post=id&&one("SELECT uid FROM posts WHERE id=?",id);if(!post)return res.status(404).json({error:"Post not found"});if(one("SELECT 1 FROM blocks WHERE (a=? AND b=?) OR (a=? AND b=?)",req.me.id,post.uid,post.uid,req.me.id))return res.status(403).json({error:"Blocked"});if(!t)return res.status(400).json({error:"Empty comment"});run("INSERT INTO comments(pid,uid,text,ts) VALUES(?,?,?,?)",id,req.me.id,t,Date.now());res.json({ok:1})});
app.post("/api/guestbook/:name",need,centralLimit({keyFn:r=>r.me.id,max:20,name:"guestbook"}),(req,res)=>{const u=one("SELECT id FROM users WHERE name=?",clean(req.params.name,16)),t=typeof req.body?.text==="string"?clean(req.body.text,200):"";if(!u||!t)return res.status(400).json({error:"Cannot sign"});
 if(one("SELECT 1 FROM blocks WHERE a=? AND b=?",u.id,req.me.id))return res.status(403).json({error:"Blocked"});run("INSERT INTO guest(to_uid,from_uid,text,ts) VALUES(?,?,?,?)",u.id,req.me.id,t,Date.now());res.json({ok:1})});
app.get("/api/friends",need,(req,res)=>{const m=req.me.id,r=q("SELECT u.id,u.name,u.avatar,f.status,f.a FROM friends f JOIN users u ON u.id=(CASE WHEN f.a=? THEN f.b ELSE f.a END) WHERE f.a=? OR f.b=?",m,m,m);
 const blocked=q("SELECT u.id,u.name,u.avatar FROM blocks b JOIN users u ON u.id=b.b WHERE b.a=?",m);
 res.json({friends:r.filter(x=>x.status==="ok").map(x=>({id:x.id,name:x.name,avatar:x.avatar,online:isOn(x.id)})),requests:r.filter(x=>x.status==="wait"&&x.a!==m).map(x=>({id:x.id,name:x.name,avatar:x.avatar})),blocked})});
app.post("/api/friends/:name",need,centralLimit({keyFn:r=>r.me.id,max:30,name:"friends"}),(req,res)=>{const u=one("SELECT id FROM users WHERE name=?",clean(req.params.name,16));if(!u||u.id===req.me.id)return res.status(400).json({error:"Cannot add"});
 if(one("SELECT 1 FROM blocks WHERE (a=? AND b=?) OR (a=? AND b=?)",req.me.id,u.id,u.id,req.me.id))return res.status(403).json({error:"Cannot add blocked user"});
 const inc=one("SELECT 1 FROM friends WHERE a=? AND b=? AND status='wait'",u.id,req.me.id);
 if(inc)run("UPDATE friends SET status='ok' WHERE a=? AND b=?",u.id,req.me.id);else run("INSERT OR IGNORE INTO friends VALUES(?,?,'wait')",req.me.id,u.id);
 push(u.id,{t:"note",text:req.me.name+(inc?" accepted your friend request":" sent you a friend request")});push(u.id,{t:"friends-refresh"});push(req.me.id,{t:"friends-refresh"});res.json({ok:1})});
app.delete("/api/friends/:name",need,(req,res)=>{const u=one("SELECT id FROM users WHERE name=?",req.params.name);if(u){run("DELETE FROM friends WHERE (a=? AND b=?) OR (a=? AND b=?)",req.me.id,u.id,u.id,req.me.id);push(u.id,{t:"friends-refresh"})}push(req.me.id,{t:"friends-refresh"});res.json({ok:1})});
app.post("/api/block/:name",need,centralLimit({keyFn:r=>r.me.id,max:30,name:"block"}),(req,res)=>{const u=one("SELECT id FROM users WHERE name=?",clean(req.params.name,16));if(u){run("INSERT OR IGNORE INTO blocks VALUES(?,?)",req.me.id,u.id);run("DELETE FROM friends WHERE (a=? AND b=?) OR (a=? AND b=?)",req.me.id,u.id,u.id,req.me.id);push(u.id,{t:"friends-refresh"})}push(req.me.id,{t:"friends-refresh"});res.json({ok:1})});
app.post("/api/unblock/:name",need,(req,res)=>{const u=one("SELECT id FROM users WHERE name=?",req.params.name);if(u)run("DELETE FROM blocks WHERE a=? AND b=?",req.me.id,u.id);push(req.me.id,{t:"friends-refresh"});res.json({ok:1})});
app.post("/api/report",need,centralLimit({keyFn:r=>r.me.id,max:10,name:"report"}),(req,res)=>{const target=typeof req.body?.target==="string"?clean(req.body.target,60):"";const reason=typeof req.body?.reason==="string"?clean(req.body.reason,300):"";if(!target||!reason)return res.status(400).json({error:"Report target and reason are required"});run("INSERT INTO reports(uid,target,reason,ts) VALUES(?,?,?,?)",req.me.id,target,reason,Date.now());res.json({ok:1})});
app.get("/api/diary",need,(req,res)=>res.json(q("SELECT id,text,sticker,ts FROM diary WHERE uid=? ORDER BY id DESC LIMIT 50",req.me.id)));
app.post("/api/diary",need,centralLimit({keyFn:r=>r.me.id,max:30,name:"diary"}),(req,res)=>{const b=req.body&&typeof req.body==="object"?req.body:{};const t=typeof b.text==="string"?clean(b.text,500):"";if(!t)return res.status(400).json({error:"Write something in your journal first"});const okS=/^stickers\/[a-zA-Z0-9_-]+\.png$/i;const st=typeof b.sticker==="string"&&okS.test(b.sticker)?b.sticker:"";const r=run("INSERT INTO diary(uid,text,sticker,ts) VALUES(?,?,?,?)",req.me.id,t,st,Date.now());res.json({ok:1,id:Number(r.lastInsertRowid)})});
app.delete("/api/diary/:id",need,(req,res)=>{run("DELETE FROM diary WHERE id=? AND uid=?",+req.params.id,req.me.id);res.json({ok:1})});
app.get("/api/messages/:name",need,(req,res)=>{const targetName=clean(req.params.name,16);const u=one("SELECT id,name,avatar FROM users WHERE name=?",targetName);if(!u)return res.status(404).json({error:"User not found"});if(one("SELECT 1 FROM blocks WHERE (a=? AND b=?) OR (a=? AND b=?)",req.me.id,u.id,u.id,req.me.id))return res.status(403).json({error:"This conversation is unavailable"});run("UPDATE msgs SET read=1 WHERE a=? AND b=?",u.id,req.me.id);
 res.json(q("SELECT id,a=? mine,text,ts FROM msgs WHERE (a=? AND b=?) OR (a=? AND b=?) ORDER BY id DESC LIMIT 60",req.me.id,req.me.id,u.id,u.id,req.me.id).reverse().map(m=>({...m,avatar:m.mine?req.me.avatar:u.avatar})))});
app.post("/api/messages/:name/read",need,(req,res)=>{const u=one("SELECT id FROM users WHERE name=?",clean(req.params.name,16));if(!u)return res.status(404).json({error:"User not found"});run("UPDATE msgs SET read=1 WHERE a=? AND b=?",u.id,req.me.id);res.json({ok:1})});
app.get("/api/inbox",need,(req,res)=>res.json(q("SELECT u.name,u.avatar,COUNT(*) unread FROM msgs m JOIN users u ON u.id=m.a WHERE m.b=? AND m.read=0 GROUP BY u.id",req.me.id)));
// ---- gaming profiles, achievements and score history ----
const ACHIEVEMENTS=[["first-room","Room host","Create your first game room."],["first-win","First victory","Finish a game."],["puzzle-fan","Puzzle fan","Finish 3 games."],["social-player","Social player","Play a game with another person."],["chess-win","Chess champion","Win a Chess Room match."],["strawberry-seasons-win","Village champion","Win a game of Strawberry Seasons."]];
function award(uid,key){run("INSERT OR IGNORE INTO achievements(uid,key,earned) VALUES(?,?,?)",uid,key,Date.now())}
app.get("/api/gaming-profile/:name",need,(req,res)=>{const u=one("SELECT id,name,avatar FROM users WHERE name=?",clean(req.params.name,16));if(!u)return res.status(404).json({error:"No such player"});if(one("SELECT 1 FROM blocks WHERE (a=? AND b=?) OR (a=? AND b=?)",req.me.id,u.id,u.id,req.me.id))return res.status(403).json({error:"This profile is unavailable"});const scores=q("SELECT game,MAX(score) best,COUNT(*) played FROM scores WHERE uid=? GROUP BY game ORDER BY played DESC",u.id);const recent=q("SELECT game,score,ts FROM scores WHERE uid=? ORDER BY ts DESC LIMIT 12",u.id);const achievements=q("SELECT key,earned FROM achievements WHERE uid=? ORDER BY earned DESC",u.id);res.json({user:u,scores,recent,achievements,allAchievements:ACHIEVEMENTS.map(([key,title,desc])=>({key,title,desc,earned:achievements.some(a=>a.key===key)}))})});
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
const GAMES={jigsaw:"Jigsaw Puzzle",coloring:"Coloring Room",memory:"Memory Match",difference:"Find the Difference",quiz:"Quiz Room",crossword:"Crossword Puzzle",chess:"Chess Room","strawberry-seasons":"Strawberry Seasons"};
function fisherYates(a){const out=[...a];for(let i=out.length-1;i>0;i--){const j=crypto.randomInt(i+1);[out[i],out[j]]=[out[j],out[i]]}return out}
const chessEngines=new Map();
const chessTimers=new Map();
const quizTimers=new Map();
const ssTimers=new Map();
function clearRoomExtras(rid){chessEngines.delete(rid);const t=chessTimers.get(rid);if(t){clearInterval(t);chessTimers.delete(rid)}const qt=quizTimers.get(rid);if(qt){clearTimeout(qt);quizTimers.delete(rid)}const st=ssTimers.get(rid);if(st){clearInterval(st);ssTimers.delete(rid)}}
function finishStrawberrySeasons(r){
 const st=r.state;if(!st||!st.finished)return;
 const t=ssTimers.get(r.id);if(t){clearInterval(t);ssTimers.delete(r.id)}
 const ts=Date.now();
 for(const p of st.players){
  run("INSERT INTO scores VALUES(?,?,?,?)",p.id,"strawberry-seasons",Math.min(1000,Math.max(0,Number(p.finalScore||p.happiness||0)||0)),ts);
  pruneGameHistory(p.id,"strawberry-seasons");
  award(p.id,"first-win");if(st.players.length>1)award(p.id,"social-player");
  if(one("SELECT COUNT(*) n FROM scores WHERE uid=?",p.id).n>=3)award(p.id,"puzzle-fan");
 }
 if(st.winnerId)award(st.winnerId,"strawberry-seasons-win");
}
function startSsTimer(r){
 const prev=ssTimers.get(r.id);if(prev){clearInterval(prev);ssTimers.delete(r.id)}
 if(!r.state||!r.state.turnSec||r.state.finished)return;
 ssTimers.set(r.id,setInterval(()=>{
  const cur=rooms.get(r.id);if(!cur||!cur.state||cur.state.finished){clearInterval(ssTimers.get(r.id));ssTimers.delete(r.id);return}
  if(Date.now()>=cur.state.turnDeadline){
   if(cur.state.pendingFork)SS.chooseFork(cur.state,cur.state.pendingFork.options[0].id);
   else SS.rollDice(cur.state,true);
   if(cur.state.finished)finishStrawberrySeasons(cur);
   cast(cur,{t:"game-update",state:cur.state});
  }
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
  pruneGameHistory(uid,"chess");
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
const code=()=>crypto.randomBytes(6).toString("hex").toUpperCase();
const pub=r=>({id:r.id,name:r.name,game:r.game,pub:r.pub,hasPassword:!!r.passHash,host:r.host,started:!!r.state,players:[...r.players].map(([id,p])=>({id,...p,online:hasRoomSocket(r.id,id)}))});
function sanitizeState(r,state){
 if(!state||typeof state!=="object")return state;
 const copy=typeof structuredClone==="function"?structuredClone(state):JSON.parse(JSON.stringify(state));
 if(r.game==="quiz"&&Array.isArray(copy.questions)){
  copy.questions=copy.questions.map((q,i)=>({...q,correct:copy.answered||copy.finished?q.correct:undefined}));
  for(const q of copy.questions)if(q.correct===undefined)delete q.correct;
 }
 if(r.game==="memory"&&Array.isArray(copy.cards)){
  copy.cards=copy.cards.map(c=>copy.finished||c.face||copy.matched.includes(c.pair)?c:{...c,pair:undefined});
  for(const c of copy.cards)if(c.pair===undefined)delete c.pair;
 }
 return copy;
}
const cast=(r,o,but)=>{for(const id of r.players.keys())if(id!==but)push(id,sanitizeState(r,o.state)?{...o,state:sanitizeState(r,o.state)}:o)};
const publicRooms=()=>[...rooms.values()].filter(r=>r.pub).map(pub);
function broadcastPublicRooms(){const payload=JSON.stringify({t:"rooms-update",rooms:publicRooms()});for(const set of online.values())for(const w of set)if(w.readyState===1)w.send(payload)}
function finishGame(r,game,scores){for(const [id,p] of r.players){const scoreRaw=Number(scores[p.name]||scores[id]||0);const score=Number.isFinite(scoreRaw)?Math.max(0,Math.min(1000,Math.round(scoreRaw))):0;run("INSERT INTO scores VALUES(?,?,?,?)",id,game,score,Date.now());pruneGameHistory(id,game);award(id,"first-win");if(r.players.size>1)award(id,"social-player");if(one("SELECT COUNT(*) n FROM scores WHERE uid=?",id).n>=3)award(id,"puzzle-fan");}}
function pruneGameHistory(uid,game){
 run("DELETE FROM scores WHERE rowid NOT IN (SELECT rowid FROM scores WHERE uid=? AND game=? ORDER BY ts DESC, rowid DESC LIMIT 100) AND uid=? AND game=?",uid,game,uid,game);
 run("DELETE FROM game_events WHERE uid=? AND game=? AND id NOT IN (SELECT id FROM game_events WHERE uid=? AND game=? ORDER BY ts DESC, rowid DESC LIMIT 200)",uid,game,uid,game);
}
app.get("/api/rooms",need,(req,res)=>res.json(publicRooms()));
const wss=new WebSocketServer({server:srv,path:"/ws",maxPayload:65536});
const hb=setInterval(()=>{for(const w of wss.clients){if(!w.isAlive){w.terminate();continue}w.isAlive=false;w.ping()}},30000).unref();
wss.on("connection",(ws,req)=>{const origin=req.headers.origin;const expectedHost=normHost(req.headers["x-forwarded-host"]||req.headers.host);if(origin){try{const u=new URL(origin);const okOrigin=normHost(u.host)===expectedHost||allowedOrigins.has(u.origin.toLowerCase())||allowedOrigins.has(normHost(u.host));if(!okOrigin)return ws.close(1008,"Origin not allowed")}catch{return ws.close(1008,"Bad origin")}}const me=who(req);if(!me)return ws.close(1008,"Please log in");ws.me=me;ws._cookieHeader=req.headers.cookie||"";ws.isAlive=true;ws.on("pong",()=>{ws.isAlive=true});const set=online.get(me.id)||online.set(me.id,new Set()).get(me.id);if(set.size>=5)return ws.close(1008,"Too many concurrent sessions");const ip=String(req.socket.remoteAddress||req.ip||"unknown");let ipSockets=0;for(const client of wss.clients)if(client._ip===ip)ipSockets++;if(ipSockets>=20)return ws.close(1008,"Too many connections");ws._ip=ip;ws._msgTimes=[];ws._gameTimes=new Map();const firstConn=!set.size;set.add(ws);if(firstConn)notifyFriendsPresence(me.id,true);
 const leave=(immediate=true)=>{const rid=ws.room;if(!rid)return;const r=rooms.get(rid);ws.room=null;if(!r)return;const wasPub=r.pub;if(immediate){clearLeaveTimer(rid,me.id);r.players.delete(me.id);if(!r.players.size){rooms.delete(r.id);clearRoomExtras(r.id)}else{if(r.host===me.id)r.host=[...r.players.keys()][0];cast(r,{t:"room",room:pub(r)})}if(wasPub)broadcastPublicRooms();return}if(hasRoomSocket(rid,me.id,ws))return;cast(r,{t:"room",room:pub(r)});if(wasPub)broadcastPublicRooms();clearLeaveTimer(rid,me.id);leaveTimers.set(rid+":"+me.id,setTimeout(()=>{leaveTimers.delete(rid+":"+me.id);const cur=rooms.get(rid);if(!cur||hasRoomSocket(rid,me.id))return;cur.players.delete(me.id);if(!cur.players.size){rooms.delete(cur.id);clearRoomExtras(cur.id)}else{if(cur.host===me.id)cur.host=[...cur.players.keys()][0];cast(cur,{t:"room",room:pub(cur)})}if(wasPub)broadcastPublicRooms()},15000).unref())};
 ws.on("message",async raw=>{let m;try{
  try{m=JSON.parse(raw)}catch{return ws.send(JSON.stringify({t:"err",text:"Invalid message format"}))}
  if(!m||typeof m!=="object"||Array.isArray(m)||typeof m.t!=="string")return ws.send(JSON.stringify({t:"err",text:"Invalid message"}));
  const now=Date.now();ws._msgTimes=ws._msgTimes.filter(t=>now-t<1000);if(ws._msgTimes.length>=30)return ws.send(JSON.stringify({t:"err",text:"WebSocket message limit"}));ws._msgTimes.push(now);
  if(m.t==="dm"){const cid=typeof m.cid==="string"?m.cid.slice(0,32):undefined;const v=validateMsg(m.text,500,"Message");if(v.err)return ws.send(JSON.stringify({t:"err",text:v.err,cid}));const u=one("SELECT id,name FROM users WHERE name=?",clean(m.to,16));if(!u)return ws.send(JSON.stringify({t:"err",text:"User not found",cid}));if(u.id===me.id)return ws.send(JSON.stringify({t:"err",text:"Cannot message yourself",cid}));if(one("SELECT 1 FROM blocks WHERE (a=? AND b=?) OR (a=? AND b=?)",u.id,me.id,me.id,u.id))return ws.send(JSON.stringify({t:"err",text:"Cannot send message to this user",cid}));const av=one("SELECT avatar FROM users WHERE id=?",me.id)?.avatar||me.avatar;const ts=Date.now();const info=run("INSERT INTO msgs(a,b,text,ts) VALUES(?,?,?,?)",me.id,u.id,v.text,ts);const msgId=Number(info.lastInsertRowid);push(u.id,{t:"dm",id:msgId,from:me.name,to:u.name,peer:me.name,avatar:av,text:v.text,ts});push(me.id,{t:"dm",id:msgId,from:u.name,to:u.name,peer:u.name,mine:1,avatar:av,text:v.text,ts,cid});return}
  if(m.t==="dm-read"){const u=one("SELECT id FROM users WHERE name=?",clean(m.peer,16));if(u)run("UPDATE msgs SET read=1 WHERE a=? AND b=?",u.id,me.id);return}
  if(m.t==="create"){if(typeof m.game!=="string"||!Object.hasOwn(GAMES,m.game))return ws.send(JSON.stringify({t:"err",text:"Unknown game"}));leave(true);if([...rooms.values()].filter(x=>x.host===me.id).length>=1)return ws.send(JSON.stringify({t:"err",text:"You may host only one room"}));if(rooms.size>=500)return ws.send(JSON.stringify({t:"err",text:"Room capacity reached"}));const isPub=!!m.pub;const passHash=!isPub&&typeof m.password==="string"&&m.password.trim()?await hashRoomPass(m.password):null;const r={id:code(),name:typeof m.name==="string"?clean(m.name,24)||me.name+"'s room":me.name+"'s room",game:m.game,pub:isPub,passHash,host:me.id,players:new Map(),chat:[],state:null};rooms.set(r.id,r);award(me.id,"first-room");m={t:"join",id:r.id,password:typeof m.password==="string"?m.password:""}}
  if(m.t==="join"){const rid=typeof m.id==="string"?m.id.trim().toUpperCase(): "";const r=rooms.get(rid);if(!r)return ws.send(JSON.stringify({t:"err",code:"NO_ROOM",text:"Room not found"}));if(r.players.size>=8&&!r.players.has(me.id))return ws.send(JSON.stringify({t:"err",text:"Room is full"}));if(r.passHash&&!r.players.has(me.id)){if(typeof m.password!=="string")return ws.send(JSON.stringify({t:"err",code:"NEED_PASSWORD",roomId:r.id,text:"This private room requires a password"}));if(!(await verifyRoomPass(m.password,r.passHash)))return ws.send(JSON.stringify({t:"err",code:"BAD_PASSWORD",roomId:r.id,text:"Incorrect room password"}));}
   if(ws.room&&ws.room!==r.id)leave(true);clearLeaveTimer(r.id,me.id);const prev=r.players.get(me.id);const av=one("SELECT avatar FROM users WHERE id=?",me.id)?.avatar||me.avatar;r.players.set(me.id,{name:me.name,avatar:av,ready:prev?prev.ready:false});ws.room=r.id;cast(r,{t:"room",room:pub(r)});ws.send(JSON.stringify({t:"joined",room:pub(r),chat:r.chat,state:sanitizeState(r,r.state)}));if(r.pub)broadcastPublicRooms();return}
  const r=rooms.get(ws.room);
  if(m.t==="chat"){if(!r)return ws.send(JSON.stringify({t:"err",code:"NO_ROOM",text:"Not connected to this room — rejoining..."}));const v=validateMsg(m.text,200,"Message");if(v.err)return ws.send(JSON.stringify({t:"err",text:v.err}));const av=one("SELECT avatar FROM users WHERE id=?",me.id)?.avatar||me.avatar;const c={id:crypto.randomBytes(6).toString("hex"),name:me.name,avatar:av,text:v.text,ts:Date.now()};r.chat.push(c);r.chat=r.chat.slice(-50);return cast(r,{t:"chat",...c})}
  if(!r)return ws.send(JSON.stringify({t:"err",code:"NO_ROOM",text:"Not connected to this room"}));
  if(m.t==="leave")return leave(true);
  if(m.t==="invite"){if(typeof m.to!=="string")return ws.send(JSON.stringify({t:"err",text:"Invalid invite"}));const u=one("SELECT id FROM users WHERE name=?",clean(m.to,16));if(!u)return ws.send(JSON.stringify({t:"err",text:"User not found"}));if(one("SELECT 1 FROM blocks WHERE (a=? AND b=?) OR (a=? AND b=?)",me.id,u.id,u.id,me.id))return ws.send(JSON.stringify({t:"err",text:"Cannot invite blocked user"}));push(u.id,{t:"invite",from:me.name,room:r.id,name:r.name});return}
  if(m.t==="ready"){const pl=r.players.get(me.id);if(pl){pl.ready=typeof m.v==="boolean"?m.v:false;cast(r,{t:"room",room:pub(r)})}return}
  if(m.t==="character"){const pl=r.players.get(me.id);if(pl&&typeof m.character==="string"&&SS.RULES.characters.some(c=>c.id===m.character)){const taken=[...r.players.entries()].some(([id,p])=>id!==me.id&&p.character===m.character);if(taken)return ws.send(JSON.stringify({t:"err",text:"That character is already taken by another player"}));pl.character=m.character;cast(r,{t:"room",room:pub(r)})}return}
  if(m.t==="start"){
   if(r.host!==me.id)return ws.send(JSON.stringify({t:"err",text:"Only the host can start the game"}));
   clearRoomExtras(r.id);
   const n=Math.max(2,Math.min(10,+m.cols||4)),rows=Math.max(2,Math.min(10,+m.rows||3)),t0=Date.now();
   const allowedImg=new Set(["jigsaw/rilakkuma.jpg","jigsaw/cinnamoroll-grid-baked-in.jpg","jigsaw/pochacco-kitty.jpg","games/apple.jpg","games/jelly.jpg","games/plane.jpg","games/poster.jpg","games/rocket.jpg","games/space.jpg","coloring/picnic.jpg","coloring/chibi.jpg","coloring/frog-log.jpg","coloring/melody-berries.jpg","coloring/miffy.jpg","spot-difference/camera.jpg"]);
   const img=typeof m.img==="string"&&allowedImg.has(m.img)?m.img:"jigsaw/rilakkuma.jpg";
   if(r.game==="jigsaw")r.state={img,cols:n,rows,t0,win:false,pieces:Array.from({length:n*rows},()=>({x:Math.random(),y:Math.random(),done:0,by:null}))};
   else if(r.game==="coloring")r.state={img:/^coloring\/[\w.-]+$/.test(m.img)?m.img:"coloring/picnic.jpg",t0,finished:false,strokes:[]};
   else if(r.game==="memory")r.state={t0,matched:[],cards:fisherYates(Array.from({length:16},(_,i)=>({pair:Math.floor(i/2),face:0,by:null}))),scores:{},finished:false};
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
   }else if(r.game==="strawberry-seasons"){
    const entries=[...r.players.entries()].slice(0,SS.RULES.maxPlayers);
    if(entries.length<SS.RULES.minPlayers)return ws.send(JSON.stringify({t:"err",text:"Need 2 to 4 players to start Strawberry Seasons"}));
    const turnSec=[20,30,45].includes(+m.turnSec)?+m.turnSec:SS.RULES.turnTimerSeconds;
    const plInput=entries.map(([id,pl])=>({id,name:pl.name,avatar:pl.avatar,character:pl.character}));
    r.state=SS.createGame(plInput,{turnSec});
    startSsTimer(r);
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
   if(r.game==="strawberry-seasons"){
    const pIdx=st.players.findIndex(pl=>pl.id===me.id);
    if(pIdx<0)return ws.send(JSON.stringify({t:"err",text:"Spectators are read-only"}));
    if(m.action==="roll"){
     if(st.finished)return ws.send(JSON.stringify({t:"err",text:"Game is already finished"}));
     if(pIdx!==st.turnIdx)return ws.send(JSON.stringify({t:"err",text:"Not your turn"}));
      if(st.lastRoll&&Date.now()-st.lastRoll.ts<500)return ws.send(JSON.stringify({t:"err",text:"Dice is already rolling"}));
     accepted=SS.rollDice(st,false);
     if(accepted&&st.finished)finishStrawberrySeasons(r);
    }else if(m.action==="choose-fork"){
     if(st.finished)return ws.send(JSON.stringify({t:"err",text:"Game is already finished"}));
     if(pIdx!==st.turnIdx)return ws.send(JSON.stringify({t:"err",text:"Not your turn"}));
     accepted=SS.chooseFork(st,String(m.targetId||""));
     if(accepted&&st.finished)finishStrawberrySeasons(r);
    }else if(m.action==="rematch"&&st.finished){
     st.rematchVotes=st.rematchVotes||[];
     if(!st.rematchVotes.includes(me.id))st.rematchVotes.push(me.id);
     const activeIds=st.players.map(pl=>pl.id).filter(id=>r.players.has(id));
     if(activeIds.length>=2&&activeIds.every(id=>st.rematchVotes.includes(id))){
      const rot=[...st.players.slice(1),st.players[0]].map(pl=>({id:pl.id,name:pl.name,avatar:pl.avatar,character:pl.character}));
      r.state=SS.createGame(rot,{turnSec:st.turnSec});
      startSsTimer(r);
     }else if(activeIds.length<2)return ws.send(JSON.stringify({t:"err",text:"Need at least 2 players to start a rematch"}));
     accepted=true;
    }
    if(accepted){run("INSERT INTO game_events(uid,game,action,ts) VALUES(?,?,?,?)",me.id,r.game,m.action,Date.now());cast(r,{t:"game-update",state:r.state});}
    return;
   }
   if(r.game==="memory"&&m.action==="flip"&&!st.finished){const i=typeof m.index==="number"&&Number.isInteger(m.index)?m.index:-1,c=i>=0&&i<st.cards.length?st.cards[i]:null;if(c&&!c.face&&!st.matched.includes(c.pair)){const up=st.cards.filter(x=>x.face&&!st.matched.includes(x.pair));if(up.length>=2)return;c.face=1;c.by=me.name;const now=st.cards.filter(x=>x.face&&!st.matched.includes(x.pair));if(now.length===2){if(now[0].pair===now[1].pair){st.matched.push(c.pair);st.scores[me.name]=(st.scores[me.name]||0)+10;}else{setTimeout(()=>{if(rooms.get(r.id)!==r||r.state!==st)return;now.forEach(x=>x.face=0);cast(r,{t:"game-update",state:st,action:"hide"});},1000);}}accepted=true;payload={index:i,card:c};if(st.matched.length===8){st.finished=true;finishGame(r,"memory",st.scores);}}}
   if(r.game==="difference"&&m.action==="spot"&&!st.finished){
    const x=typeof m.x==="number"&&Number.isFinite(m.x)?m.x:-1,y=typeof m.y==="number"&&Number.isFinite(m.y)?m.y:-1;
    let i=-1;
    for(let k=0;k<st.spots.length;k++){const [sx,sy]=st.spots[k];if(Math.hypot(x-sx,y-sy)<=0.06)i=k}
    if(i>=0&&!st.found.includes(i)){st.found.push(i);st.scores[me.name]=(st.scores[me.name]||0)+1;accepted=true;payload={index:i,found:st.found,scores:st.scores};if(st.found.length===st.spots.length){st.finished=true;finishGame(r,"difference",st.scores);}}
    else if(i<0)return ws.send(JSON.stringify({t:"err",text:"That is not a difference"}));
   }
   if(r.game==="quiz"&&m.action==="answer"&&!st.finished){const qi=st.questions[st.round];const ans=+m.answer;if(qi&&Number.isInteger(ans)&&ans>=0&&ans<qi.a.length&&!st.answered){st.picks=st.picks||{};if(st.picks[me.id]!==undefined)return;st.picks[me.id]=ans;if(ans===qi.correct)st.scores[me.name]=(st.scores[me.name]||0)+10;accepted=true;payload={scores:st.scores};const allPicked=[...r.players.keys()].every(id=>st.picks[id]!==undefined);const advance=()=>{quizTimers.delete(r.id);if(rooms.get(r.id)!==r||r.state!==st||st.finished)return;st.round++;st.picks={};if(st.round>=st.questions.length){finishGame(r,"quiz",st.scores);st.round=st.questions.length;st.finished=true;st.answered=1;}else st.answered=0;cast(r,{t:"game-update",state:st,action:"next"});};if(allPicked){const prev=quizTimers.get(r.id);if(prev){clearTimeout(prev);quizTimers.delete(r.id)}st.answered=1;quizTimers.set(r.id,setTimeout(advance,1200).unref());}else if(!quizTimers.has(r.id)){quizTimers.set(r.id,setTimeout(()=>{st.answered=1;advance();},2500).unref());}}}
   if(r.game==="crossword"&&m.action==="word"&&!st.finished){const i=+m.index,a=st.answers[i],words=["CAR","TEA","CAT","ATE"];if(a&&!st.solved.includes(i)){if(String(m.value||"").trim().toUpperCase()===words[i]){st.solved.push(i);st.scores[me.name]=(st.scores[me.name]||0)+a.length*5;accepted=true;payload={solved:st.solved,scores:st.scores};if(st.solved.length===st.answers.length){st.finished=true;finishGame(r,"crossword",st.scores);}}else return ws.send(JSON.stringify({t:"err",text:"Not quite right — try again!"}))}}
   if(r.game==="coloring"&&m.action==="finish"&&!st.finished&&r.host===me.id){if(st.strokes.length<3)return ws.send(JSON.stringify({t:"err",text:"Add at least 3 strokes before finishing"}));st.finished=true;const sc={};for(const [,pl] of r.players)sc[pl.name]=Math.max(10,st.strokes.length);finishGame(r,"coloring",sc);accepted=true;}
   if(accepted){run("INSERT INTO game_events(uid,game,action,ts) VALUES(?,?,?,?)",me.id,r.game,m.action,Date.now());cast(r,{t:"game-update",state:st,...payload});}return;
  }
  if(m.t==="move"&&r.game==="jigsaw"&&!r.state.win){const idx=typeof m.i==="number"&&Number.isInteger(m.i)?m.i:-1;const p=idx>=0?r.state.pieces[idx]:null;if(!p||p.done)return;const now=Date.now();if(now-r.state.t0<5000)return ws.send(JSON.stringify({t:"err",text:"Puzzle starts in a few seconds"}));const last=(ws._gameTimes.get("jigsaw")||0);if(now-last<180)return ws.send(JSON.stringify({t:"err",text:"Move too fast"}));ws._gameTimes.set("jigsaw",now);p.x=typeof m.x==="number"&&Number.isFinite(m.x)?Math.min(1,Math.max(0,m.x)):p.x;p.y=typeof m.y==="number"&&Number.isFinite(m.y)?Math.min(1,Math.max(0,m.y)):p.y;
   if(m.drop){const cx=(idx%r.state.cols+.5)/r.state.cols,cy=(Math.floor(idx/r.state.cols)+.5)/r.state.rows;if(Math.hypot(p.x-cx,p.y-cy)<.04){p.x=cx;p.y=cy;p.done=1;p.by=me.name}}
   const all=r.state.pieces.every(x=>x.done);if(all)r.state.win=true;cast(r,{t:"move",i:idx,x:p.x,y:p.y,done:p.done,by:p.by,win:all});
   if(all){const elapsed=Math.max(5,(Date.now()-r.state.t0)/1000);const score=Math.min(1000,Math.max(10,Math.round(10000/elapsed)));const sc={};for(const [,pl] of r.players)sc[pl.name]=score;finishGame(r,"jigsaw",sc)}return}
  if(m.t==="stroke"&&r.game==="coloring"&&!r.state.finished){const s={n:me.name,c:typeof m.c==="string"&&/^#[0-9a-f]{6}$/i.test(m.c)?m.c:"#000000",w:typeof m.w==="number"&&Number.isFinite(m.w)?Math.min(40,Math.max(1,m.w)):6,p:Array.isArray(m.p)?m.p.slice(0,200).map(Number).filter(Number.isFinite):[]};r.state.strokes.push(s);if(r.state.strokes.length>600)r.state.strokes=r.state.strokes.slice(-600);return cast(r,{t:"stroke",s},me.id)}
  }catch(err){console.error("WebSocket handler error:",err&&err.stack||err);try{ws.send(JSON.stringify({t:"err",text:"Invalid request"}))}catch{}}});
 ws.on("close",()=>{const s=online.get(me.id);if(s){s.delete(ws);if(!s.size){online.delete(me.id);notifyFriendsPresence(me.id,false)}}leave(false)})});
const sessionPurge=setInterval(()=>run("DELETE FROM sess WHERE created IS NULL OR created<?",Date.now()-30*24*60*60*1000),60*60*1000).unref();
const port=Number(process.env.PORT)||3000;
const host=process.env.IP||process.env.HOST;
const onReady=()=>console.log("Here We Meet is open on "+(host?host+":":"port ")+port);
if(host)srv.listen(port,host,onReady);else srv.listen(port,onReady);
app.use((err,req,res,next)=>{console.error("Express handler error:",err&&err.stack||err);res.status(500).json({error:"Server error"})});
let shuttingDown=false;
function shutdown(sig){
 if(shuttingDown)return;shuttingDown=true;console.error("Shutting down after "+sig);
 clearInterval(hb);clearInterval(sessionPurge);
 for(const ws of wss.clients)try{ws.close(1012,"Server restarting")}catch{}
 srv.close(()=>{db.close();process.exit(0)});
 setTimeout(()=>process.exit(1),10000).unref();
}
for(const sig of ["SIGINT","SIGTERM"])process.on(sig,()=>shutdown(sig));
process.on("uncaughtException",(err)=>{console.error("Uncaught exception:",err&&err.stack||err);shutdown("uncaughtException")});
process.on("unhandledRejection",(reason)=>{console.error("Unhandled rejection:",reason&&reason.stack||reason);shutdown("unhandledRejection")});
