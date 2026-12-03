// HWM browser client: social pages, real-time rooms and six playable game modes.
const $=s=>document.querySelector(s),V=()=>$("#view"),A="assets/web/";
const esc=s=>String(s).replace(/[&<>'"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const avSrc=a=>a&&a.startsWith("/")?a:A+(a||"stickers/melody.png");
let me=null,ws=null,room=null,onMsg={},wsState="offline",wsRetry=1500,wsTimer=null;
let fpData={friends:[],requests:[],blocked:[]},fpTab="friends",fpQuery="";
function setWsStatus(st){wsState=st;const label=st==="online"?"Connected":st==="connecting"?"Connecting...":"Offline — reconnecting...";const el=$("#ws-status");if(el){if(!me){el.hidden=true}else{el.hidden=false;el.dataset.state=st;el.textContent=label}}const rc=$("#room-conn");if(rc){rc.textContent=label;rc.dataset.state=st}const dc=$("#dm-conn");if(dc){dc.textContent=label;dc.dataset.state=st}}
async function api(u,m="GET",b){try{const r=await fetch("/api/"+u,{method:m,headers:{"Content-Type":"application/json"},body:b?JSON.stringify(b):undefined});const j=await r.json();if(!r.ok)throw new Error(j.error||"Something went wrong");return j}catch(e){note(e.message,1);throw e}}
function note(t,bad){let n=$("#toast");if(!n){n=document.createElement("div");n.id="toast";n.setAttribute("role","status");n.style.cssText="position:fixed;right:12px;bottom:12px;z-index:9;padding:8px 14px;border:2px solid #c23f78;background:#fff;color:#4b2a40;max-width:280px";document.body.append(n)}
 n.textContent=t;n.style.borderColor=bad?"#c0204f":"#3c9894";clearTimeout(n.t);n.t=setTimeout(()=>n.remove(),4000)}
function connect(){if(!me){setWsStatus("offline");return}if(ws&&(ws.readyState===0||ws.readyState===1))return;clearTimeout(wsTimer);setWsStatus("connecting");
 const sock=new WebSocket((location.protocol==="https:"?"wss://":"ws://")+location.host+"/ws");ws=sock;
 sock.onopen=()=>{if(ws!==sock)return;wsRetry=1500;setWsStatus("online");if(room&&room.id)send({t:"join",id:room.id})};
 sock.onmessage=e=>{const m=JSON.parse(e.data);if(m.t==="note")note(m.text);if(m.t==="invite"){note(m.from+" invites you to "+m.name+" (code "+m.room+")");}if(m.t==="err"){note(m.text,1);if(m.code==="NO_ROOM"&&room&&room.id){if(m.text==="Room not found"){room=null;gs=null;renderFriendsPanel();if(location.hash==="#game-plaza")plaza()}else send({t:"join",id:room.id})}}if(m.t==="dm"&&!m.mine&&!onMsg.dm)note("New message from "+m.from);if(m.t==="presence"){const f=fpData.friends.find(x=>x.id===m.uid);if(f){f.online=!!m.online;renderFriendsPanel()}}if(m.t==="friends-refresh")refreshFriendsPanel();(onMsg[m.t]||(()=>{}))(m)};
 sock.onerror=()=>{if(ws===sock)setWsStatus("offline")};
 sock.onclose=()=>{if(ws===sock)ws=null;if(me){setWsStatus("offline");clearTimeout(wsTimer);wsTimer=setTimeout(connect,wsRetry);wsRetry=Math.min(5000,Math.round(wsRetry*1.5))}}}
function send(o){if(!ws||ws.readyState!==1){note("Not connected — reconnecting...",1);return false}try{ws.send(JSON.stringify(o));return true}catch{note("Failed to send message",1);return false}}
function applyViewerTheme(){
  const cfg=me?{preset:me.theme_preset||"calm-blue",color:me.theme_color||"#2d76a8",mode:me.theme_mode==="night"?"night":"day"}:HWMTheme.DEFAULT_THEME;
  HWMTheme.apply(cfg);
  if(me)HWMTheme.cacheTheme(cfg);
  const mc=$("#my-corner-body");
  if(mc){
    mc.innerHTML=me?`<img class="avatar" src="${esc(avSrc(me.avatar))}" alt="" style="background:var(--surface)"><p style="margin:0"><b>${esc(me.name)}</b></p><p class="note" style="margin:4px 0 0"><a href="#customize">Theme &amp; Settings</a></p>`:`<img class="avatar" src="${A}stickers/melody.png" alt="" style="background:var(--surface)"><p style="margin:0"><b>Welcome, visitor!</b></p><p class="note" style="margin:0"><a href="#my-space">Log in or create a page</a></p>`;
  }
}
function setDrawer(open){const p=$("#friends-panel"),b=$("#friends-backdrop"),t=$("#friends-toggle");if(!p||!b||!t)return;p.classList.toggle("open",!!open);b.hidden=!open;t.setAttribute("aria-expanded",String(!!open));if(open)$("#fp-search")?.focus()}
function renderFriendsPanel(){
  const body=$("#friends-body"),fab=$("#friends-toggle");
  if(!body)return;
  if(!me){if(fab)fab.hidden=true;body.innerHTML=`<p class="note" style="margin:0">Log in to see your friends, requests, and online presence.</p>`;return}
  const onCount=fpData.friends.filter(f=>f.online).length;
  if(fab){fab.hidden=false;fab.textContent=`Friends (${onCount}/${fpData.friends.length})`+(fpData.requests.length?` · ${fpData.requests.length} req`:"")}
  const list=(fpData[fpTab]||[]).filter(u=>!fpQuery||u.name.toLowerCase().includes(fpQuery.toLowerCase()));
  body.innerHTML=`
    <div class="fp-tabs" role="tablist">
      <button type="button" class="fp-tab" role="tab" data-fpt="friends" aria-selected="${fpTab==="friends"}">Friends (${fpData.friends.length})</button>
      <button type="button" class="fp-tab" role="tab" data-fpt="requests" aria-selected="${fpTab==="requests"}">Req (${fpData.requests.length})</button>
      <button type="button" class="fp-tab" role="tab" data-fpt="blocked" aria-selected="${fpTab==="blocked"}">Block (${fpData.blocked.length})</button>
    </div>
    <input id="fp-search" class="fp-search" type="search" value="${esc(fpQuery)}" placeholder="Search ${fpTab}..." aria-label="Search ${fpTab}">
    <ul class="fp-list">${list.map(u=>`<li class="fp-item"><div class="fp-user">${fpTab==="friends"?`<span class="fp-dot ${u.online?"on":""}" title="${u.online?"Online":"Offline"}"></span>`:""}<img src="${esc(avSrc(u.avatar))}" alt=""><a href="#user/${esc(u.name)}">${esc(u.name)}</a></div><div class="fp-actions">${fpTab==="friends"?`<a href="#messages/${esc(u.name)}">Message</a><a href="#user/${esc(u.name)}">Profile</a><button type="button" data-fpi="${esc(u.name)}" ${room&&room.id?"":"disabled title='Join a room to invite'"}>Invite</button>`:fpTab==="requests"?`<button type="button" data-fpa="${esc(u.name)}">Accept</button><button type="button" data-fpd="${esc(u.name)}">Decline</button>`:`<button type="button" data-fpu="${esc(u.name)}">Unblock</button>`}</div></li>`).join("")||`<li class="note">No ${fpTab} found.</li>`}</ul>`;
  body.querySelectorAll("[data-fpt]").forEach(b=>b.onclick=()=>{fpTab=b.dataset.fpt;renderFriendsPanel()});
  const sr=$("#fp-search");if(sr)sr.oninput=e=>{fpQuery=e.target.value;const pos=e.target.selectionStart;renderFriendsPanel();const s2=$("#fp-search");if(s2){s2.focus();s2.setSelectionRange(pos,pos)}};
  body.querySelectorAll("[data-fpi]").forEach(b=>b.onclick=()=>{if(room&&room.id&&send({t:"invite",to:b.dataset.fpi}))note("Invite sent to "+b.dataset.fpi)});
  body.querySelectorAll("[data-fpa]").forEach(b=>b.onclick=async()=>{await api("friends/"+encodeURIComponent(b.dataset.fpa),"POST");refreshFriendsPanel()});
  body.querySelectorAll("[data-fpd]").forEach(b=>b.onclick=async()=>{await api("friends/"+encodeURIComponent(b.dataset.fpd),"DELETE");refreshFriendsPanel()});
  body.querySelectorAll("[data-fpu]").forEach(b=>b.onclick=async()=>{await api("unblock/"+encodeURIComponent(b.dataset.fpu),"POST");refreshFriendsPanel()});
  body.querySelectorAll("a").forEach(a=>a.onclick=()=>setDrawer(false));
}
async function refreshFriendsPanel(){if(!me){renderFriendsPanel();return}try{const d=await fetch("/api/friends");if(d.ok){fpData=await d.json();renderFriendsPanel()}}catch{}}
$("#friends-toggle")?.addEventListener("click",()=>setDrawer(true));
$("#friends-close")?.addEventListener("click",()=>setDrawer(false));
$("#friends-backdrop")?.addEventListener("click",()=>setDrawer(false));
addEventListener("keydown",e=>{if(e.key==="Escape")setDrawer(false)});
async function refreshHomeWidgets(){
  if(!me)return;
  try{
    const [rs,ps]=await Promise.all([fetch("/api/rooms").then(r=>r.ok?r.json():[]),fetch("/api/posts").then(r=>r.ok?r.json():[])]);
    const hr=$("#home-rooms"),hf=$("#home-feed");
    if(hr)hr.innerHTML=rs.length?rs.slice(0,5).map(r=>`<li><a href="#game-plaza">${esc(r.name)} (${esc(r.game)} · ${r.players.length})</a></li>`).join(""):"<li>No open public rooms yet — <a href='#game-plaza'>host one</a>!</li>";
    if(hf)hf.innerHTML=ps.length?ps.slice(0,4).map(p=>`<li><img src="${esc(avSrc(p.avatar))}" alt=""><span><b>${esc(p.name)}</b>: ${esc(p.text.slice(0,90))}</span></li>`).join(""):`<li><img src="assets/stickers/melody.png" alt=""><span>No community posts yet — visit <a href="#community">Community</a> to post!</span></li>`;
  }catch{}
}
async function who(){me=(await (await fetch("/api/me")).json()).me;applyViewerTheme();if(me){connect();refreshFriendsPanel();refreshHomeWidgets()}else{setWsStatus("offline");renderFriendsPanel()}const c=$(".cal");return me}
function gate(){V().innerHTML=`<h2 class="t box">Come on in</h2><div class="in"><p>Log in or make a new page. Names are 3-16 letters, numbers, _ or -.</p><div class="row"><input id="gn" placeholder="Your name" autocomplete="username" maxlength="16"><input id="gp" type="password" placeholder="Password (6+)" autocomplete="current-password"></div><div class="row"><button id="gl">Log in</button><button class="alt" id="gr">Create my page</button></div><p class="err" id="ge"></p></div>`;
 for(const [id,u] of [["gl","login"],["gr","register"]])$("#"+id).onclick=async()=>{try{await api(u,"POST",{name:$("#gn").value,pass:$("#gp").value});await who();reroute()}catch(e){$("#ge").textContent=e.message}}}
const hd=t=>`<h2 class="t box-hd">${t}</h2>`;
const ago=t=>new Date(t).toLocaleString("en",{month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"});
async function show(k,arg){await who();onMsg={};if(!me){return gate()}
 const m={"my-space":()=>profile(me.name),user:()=>profile(arg),community,friends,messages:()=>messages(arg),guestbook:()=>profile(me.name),customize,"game-plaza":plaza,gallery,diary,"gaming-profile":()=>gamingProfile(arg||me.name),achievements}[k];(m||(()=>V().innerHTML="<div class='in'>Coming soon.</div>"))()}
function ownerThemeStyle(u){const built=HWMTheme.build(u.theme_color||u.color||"#2d76a8",u.theme_mode||"day");return Object.entries(built.vars).map(([k,v])=>`${k}:${v}`).join(";")}
async function profile(name){const u=await api("user/"+encodeURIComponent(name)),mine=u.id===me.id,tStyle=ownerThemeStyle(u);
 V().innerHTML=`<div style="${tStyle}">${hd(esc(u.name)+"'s page")}<div class="in profile-themed" style="${u.bg?`background:url(${A+esc(u.bg)}) center/cover`:""}"><div class="row card"><img class="av" src="${esc(avSrc(u.avatar))}" alt=""><div><b>${esc(u.name)}</b> <span class="chip">${u.online?"online":"offline"}</span><p style="margin:0">${esc(u.bio)||"No bio yet."}</p></div></div>
 <div class="card"><b>Best scores</b> ${u.best.map(b=>esc(b.game)+": "+b.s).join(" | ")||"none yet"}</div>
 <div class="row">${mine?`<a class="btn" href="#customize" style="padding:4px 12px;text-decoration:none">Settings &amp; Customize</a>`:`<button id="fr">${{none:"Add friend",sent:"Request sent",received:"Accept request",friends:"Friends"}[u.friend]}</button><a href="#messages/${esc(u.name)}">Message</a><button class="sm alt" id="bl">Block</button><button class="sm alt" id="rp">Report</button>`}<a href="#gaming-profile/${esc(u.name)}">Gaming profile &amp; badges</a></div>
 <div class="card"><b>Guestbook</b><div class="row"><input id="gt" maxlength="200" placeholder="Leave a note" style="flex:1"><button id="gs">Sign</button></div>${u.guestbook.map(g=>`<div class="row"><img class="av" style="width:32px;height:32px" src="${esc(avSrc(g.avatar))}" alt=""><span><b>${esc(g.name)}</b> ${esc(g.text)} <small>${ago(g.ts)}</small></span></div>`).join("")||"<p>Nobody has signed yet.</p>"}</div></div></div>`;
 if(!mine){$("#fr").onclick=async()=>{await api("friends/"+encodeURIComponent(u.name),"POST");refreshFriendsPanel();profile(name)};$("#bl").onclick=async()=>{if(confirm("Block "+u.name+"?")){await api("block/"+encodeURIComponent(u.name),"POST");refreshFriendsPanel();location.hash="#community"}};$("#rp").onclick=async()=>{const r=prompt("What is wrong?");if(r){await api("report","POST",{target:"user:"+u.name,reason:r});note("Thanks, we got your report")}}}
 $("#gs").onclick=async()=>{await api("guestbook/"+encodeURIComponent(u.name),"POST",{text:$("#gt").value});profile(name)}}
async function community(){const [ps,us]=await Promise.all([api("posts"),api("users")]);
 V().innerHTML=hd("Community")+`<div class="in"><div class="row"><input id="pt" maxlength="500" placeholder="What's up?" style="flex:1"><button id="pp">Post</button></div>
 ${ps.map(p=>`<div class="card"><div class="row"><img class="av" src="${esc(avSrc(p.avatar))}" alt=""><a href="#user/${esc(p.name)}"><b>${esc(p.name)}</b></a><small>${ago(p.ts)}</small></div><p>${esc(p.text)}</p><div class="row"><button class="sm ${p.mine?"":"alt"}" data-l="${p.id}">Like (${p.likes})</button></div>${p.comments.map(c=>`<div class="row" style="margin:3px 0"><img class="av" style="width:24px;height:24px" src="${esc(avSrc(c.avatar))}" alt=""><span><b>${esc(c.name)}</b> ${esc(c.text)}</span></div>`).join("")}<div class="row"><input data-ci="${p.id}" maxlength="300" placeholder="Comment" style="flex:1"><button class="sm" data-c="${p.id}">Send</button></div></div>`).join("")||"<p>No posts yet. Write the first one.</p>"}
 <div class="card"><b>Discover</b><div class="row">${us.map(u=>`<a href="#user/${esc(u.name)}"><img class="av" src="${esc(avSrc(u.avatar))}" alt="">${esc(u.name)}${u.online?" (online)":""}</a>`).join("")||"Nobody else is here yet."}</div></div></div>`;
 $("#pp").onclick=async()=>{await api("posts","POST",{text:$("#pt").value});community()};
 V().querySelectorAll("[data-l]").forEach(b=>b.onclick=async()=>{await api("posts/"+b.dataset.l+"/like","POST");community()});
 V().querySelectorAll("[data-c]").forEach(b=>b.onclick=async()=>{await api("posts/"+b.dataset.c+"/comment","POST",{text:V().querySelector(`[data-ci="${b.dataset.c}"]`).value});community()})}
async function friends(){const f=await api("friends");fpData=f;renderFriendsPanel();
 V().innerHTML=hd("Friends")+`<div class="in"><b>Requests</b>${f.requests.map(r=>`<div class="row"><img class="av" src="${esc(avSrc(r.avatar))}" alt=""><b>${esc(r.name)}</b><button class="sm" data-a="${esc(r.name)}">Accept</button><button class="sm alt" data-d="${esc(r.name)}">Decline</button></div>`).join("")||"<p>No requests.</p>"}<b>My friends</b>${f.friends.map(r=>`<div class="row"><img class="av" src="${esc(avSrc(r.avatar))}" alt=""><a href="#user/${esc(r.name)}">${esc(r.name)}</a><span class="chip">${r.online?"online":"offline"}</span><a href="#messages/${esc(r.name)}">Message</a></div>`).join("")||"<p>No friends yet. Visit someone's page from Community.</p>"}<b>Blocked</b>${f.blocked.map(r=>`<div class="row"><img class="av" src="${esc(avSrc(r.avatar))}" alt=""><span>${esc(r.name)}</span><button class="sm alt" data-u="${esc(r.name)}">Unblock</button></div>`).join("")||"<p>No blocked users.</p>"}</div>`;
 V().querySelectorAll("[data-a]").forEach(b=>b.onclick=async()=>{await api("friends/"+encodeURIComponent(b.dataset.a),"POST");friends()});
 V().querySelectorAll("[data-d]").forEach(b=>b.onclick=async()=>{await api("friends/"+encodeURIComponent(b.dataset.d),"DELETE");friends()});
 V().querySelectorAll("[data-u]").forEach(b=>b.onclick=async()=>{await api("unblock/"+encodeURIComponent(b.dataset.u),"POST");friends()})}
async function messages(to){const inbox=await api("inbox"),fr=(await api("friends")).friends;
 V().innerHTML=hd("Messages")+`<div class="in"><div class="row">${fr.map(f=>`<a href="#messages/${esc(f.name)}">${esc(f.name)}${inbox.find(i=>i.name===f.name)?" ("+inbox.find(i=>i.name===f.name).unread+" new)":""}</a>`).join(" | ")||"Add friends to chat."}</div><div id="ml"></div></div>`;
 if(!to)return;const hist=await api("messages/"+encodeURIComponent(to)),line=m=>`<div class="row" style="justify-content:${m.mine?"flex-end":"flex-start"}"><img class="av" style="width:28px;height:28px" src="${esc(avSrc(m.avatar||(m.mine?me.avatar:fr.find(x=>x.name===to)?.avatar)))}" alt=""><span class="card" style="margin:0">${esc(m.text)}</span></div>`;
 $("#ml").innerHTML=`<h3>${esc(to)} <small class="chip" id="dm-conn"></small></h3><div id="mb" style="max-height:300px;overflow:auto">${hist.map(line).join("")}</div><div class="row"><input id="mt" maxlength="500" style="flex:1"><button id="ms">Send</button></div>`;
 setWsStatus(wsState);
 const go=()=>{const t=$("#mt").value.trim();if(!t)return note("Write a message first",1);if(t.length>500)return note("Message is too long (max 500 characters)",1);if(send({t:"dm",to,text:t}))$("#mt").value=""};$("#ms").onclick=go;$("#mt").onkeydown=e=>e.key==="Enter"&&go();
 onMsg.dm=m=>{if(m.from===to||m.mine){$("#mb").insertAdjacentHTML("beforeend",line({mine:m.mine,avatar:m.avatar,text:m.text}));$("#mb").scrollTop=1e9}else note("New message from "+m.from)}}
const MAN=fetch(A+"manifest.json").then(r=>r.json());
async function customize(){const man=await MAN,u=me;
 let tc=HWMTheme.normHex(u.theme_color||u.color||"#2d76a8"),tm=u.theme_mode==="night"?"night":"day",tp=u.theme_preset||"calm-blue";
 V().innerHTML=hd("Theme &amp; Customize")+`<div class="in">
 <div class="card"><b>Theme mode</b><div class="row"><button type="button" id="tm-day" class="${tm==="day"?"":"alt"}">Day (Pastel)</button><button type="button" id="tm-night" class="${tm==="night"?"":"alt"}">Night (Deep Navy)</button></div>
 <b>Preset palettes</b><div class="swatches" id="pal">${HWMTheme.PRESETS.map(p=>`<button type="button" class="swatch ${tp===p.id?"sel":""}" data-preset="${esc(p.id)}" data-color="${esc(p.color)}"><i style="background:${esc(p.color)}"></i>${esc(p.name)}</button>`).join("")}</div>
 <div class="row"><label>Custom accent <input id="cc" type="color" value="${esc(tc)}"></label><span class="chip" id="wcag-info"></span></div></div>
 <b>Upload profile photo</b> (PNG, JPG, WEBP · max 2 MB · cropped 256×256)<div class="card"><div class="row"><img id="cur-av" class="av" src="${esc(avSrc(u.avatar))}" alt="Current avatar"><input type="file" id="avatar-file" accept="image/png,image/jpeg,image/webp"></div>
 <div id="avatar-crop-wrap" hidden><canvas id="avatar-preview" width="256" height="256" aria-label="Square avatar preview"></canvas><div style="flex:1;min-width:160px"><label>Zoom <input type="range" id="av-zoom" min="1" max="3" step="0.05" value="1"></label><label>Pan X <input type="range" id="av-px" min="-1" max="1" step="0.02" value="0"></label><label>Pan Y <input type="range" id="av-py" min="-1" max="1" step="0.02" value="0"></label><div class="row"><button type="button" id="avatar-upload">Upload photo</button></div></div></div></div>
 <b>Or pick a sticker avatar</b><div class="thumbs" id="av">${man.stickers.map(s=>`<img src="${A+esc(s)}" data-v="${esc(s)}" class="${u.avatar===s?"sel":""}" alt="${esc(s)}">`).join("")}</div><b>Background</b><div class="thumbs" id="bgs"><img src="${A}stickers/melody.png" data-v="" alt="none" style="object-fit:contain"> ${man.backgrounds.filter(b=>!b.endsWith(".gif")).map(s=>`<img src="${A+esc(s)}" data-v="${esc(s)}" class="${u.bg===s?"sel":""}" alt="">`).join("")}</div>
 <div class="row"><textarea id="cb" rows="3" maxlength="300" style="width:100%" placeholder="About me">${esc(u.bio)}</textarea></div><button id="cs">Save my page &amp; theme</button></div>`;
 const preview=()=>{
   const built=HWMTheme.apply({preset:tp,color:tc,mode:tm});
   $("#tm-day").className=tm==="day"?"":"alt";$("#tm-night").className=tm==="night"?"":"alt";
   $("#tm-day").setAttribute("aria-pressed",String(tm==="day"));$("#tm-night").setAttribute("aria-pressed",String(tm==="night"));
   $("#cc").value=tc;
   V().querySelectorAll("#pal .swatch").forEach(b=>b.classList.toggle("sel",b.dataset.preset===tp));
   if(built)$("#wcag-info").textContent=`WCAG AA ✓ Text ${built.textContrast}:1 · Accent ${built.accentContrast}:1`;
 };
 preview();
 $("#tm-day").onclick=()=>{tm="day";preview()};$("#tm-night").onclick=()=>{tm="night";preview()};
 $("#pal").onclick=e=>{const b=e.target.closest("[data-preset]");if(!b)return;tp=b.dataset.preset;tc=b.dataset.color;preview()};
 $("#cc").oninput=e=>{tp="custom";tc=e.target.value;preview()};
 let av=u.avatar,bg=u.bg;for(const [id,set] of [["av",v=>av=v],["bgs",v=>bg=v]])$("#"+id).onclick=e=>{const v=e.target.dataset?.v;if(v===undefined)return;set(v);[...$("#"+id).children].forEach(c=>c.classList.toggle("sel",c===e.target));if(id==="av")$("#cur-av").src=avSrc(av)};
 let cropImg=null;
 const drawCrop=()=>{
   if(!cropImg)return;const cv=$("#avatar-preview"),ctx=cv.getContext("2d"),z=+$("#av-zoom").value||1,px=+$("#av-px").value||0,py=+$("#av-py").value||0;
   const side=Math.min(cropImg.width,cropImg.height)/z;
   const maxX=(cropImg.width-side)/2,maxY=(cropImg.height-side)/2;
   const sx=Math.max(0,Math.min(cropImg.width-side,maxX+px*maxX));
   const sy=Math.max(0,Math.min(cropImg.height-side,maxY+py*maxY));
   ctx.clearRect(0,0,256,256);ctx.drawImage(cropImg,sx,sy,side,side,0,0,256,256);
 };
 $("#avatar-file").onchange=async e=>{
   const f=e.target.files?.[0];if(!f)return;
   if(f.size>2*1024*1024)return note("Image must be 2 MB or smaller",1);
   const head=new Uint8Array(await f.slice(0,12).arrayBuffer());
   const isPng=head[0]===0x89&&head[1]===0x50&&head[2]===0x4e&&head[3]===0x47;
   const isJpg=head[0]===0xff&&head[1]===0xd8&&head[2]===0xff;
   const isWebp=head[0]===0x52&&head[1]===0x49&&head[2]===0x46&&head[3]===0x46&&head[8]===0x57&&head[9]===0x45&&head[10]===0x42&&head[11]===0x50;
   if(!isPng&&!isJpg&&!isWebp)return note("Invalid file signature (PNG, JPG, or WEBP only)",1);
   const url=URL.createObjectURL(f),im=new Image();
   im.onload=()=>{URL.revokeObjectURL(url);cropImg=im;$("#avatar-crop-wrap").hidden=false;drawCrop()};
   im.onerror=()=>{URL.revokeObjectURL(url);note("Could not read image",1)};
   im.src=url;
 };
 ["#av-zoom","#av-px","#av-py"].forEach(id=>$(id).oninput=drawCrop);
 $("#avatar-upload").onclick=async()=>{
   if(!cropImg)return note("Choose an image first",1);
   const cv=$("#avatar-preview");
   const blob=await new Promise(res=>cv.toBlob(res,"image/webp",0.9))||await new Promise(res=>cv.toBlob(res,"image/png"));
   if(!blob||blob.size>2*1024*1024)return note("Cropped image exceeds 2 MB",1);
   const r=await fetch("/api/me/avatar",{method:"POST",headers:{"Content-Type":blob.type||"image/png"},body:blob});
   const j=await r.json();if(!r.ok)return note(j.error||"Upload failed",1);
   av=j.avatar;$("#cur-av").src=avSrc(av);V().querySelectorAll("#av img").forEach(i=>i.classList.remove("sel"));
   $("#avatar-crop-wrap").hidden=true;await who();note("Profile photo uploaded!");
 };
 $("#cs").onclick=async()=>{await api("me","PUT",{avatar:av,bg,color:tc,theme_color:tc,theme_mode:tm,theme_preset:tp,bio:$("#cb").value});await who();note("Saved!");location.hash="#my-space"}}
async function gallery(){const man=await MAN;V().innerHTML=hd("Gallery &amp; Stickers")+`<div class="in"><p>All transparent kawaii stickers and coloring templates ready for your profile and journal.</p><b>Stickers</b><div class="thumbs">${man.stickers.map(s=>`<img src="${A+esc(s)}" alt="${esc(s)}" style="object-fit:contain">`).join("")}</div><b>Coloring templates</b><div class="thumbs">${man.coloring.map(c=>`<img src="${A+esc(c)}" alt="">`).join("")}</div></div>`}
async function diary(){const [man,entries]=await Promise.all([MAN,api("diary")]);let st=man.stickers[0]||"";
 V().innerHTML=hd("My Journal")+`<div class="in"><div class="card"><b>New journal entry</b><div class="row"><textarea id="dj-t" rows="3" maxlength="500" style="width:100%" placeholder="Write a memory from today..."></textarea></div><b>Attach a sticker</b><div class="thumbs" id="dj-s"><button type="button" class="sm alt" data-s="">None</button>${man.stickers.map((s,i)=>`<img src="${A+esc(s)}" data-s="${esc(s)}" class="${i===0?"sel":""}" alt="${esc(s)}" style="object-fit:contain">`).join("")}</div><div class="row"><button type="button" id="dj-add">Save entry</button></div></div>
 ${entries.map(e=>`<div class="card row" style="justify-content:space-between;align-items:flex-start"><div class="row" style="margin:0;align-items:flex-start">${e.sticker?`<img class="av" src="${A+esc(e.sticker)}" alt="">`:""}<div><small>${ago(e.ts)}</small><p style="margin:4px 0 0">${esc(e.text)}</p></div></div><button type="button" class="sm alt" data-del="${e.id}">Delete</button></div>`).join("")||"<p>No journal entries yet.</p>"}</div>`;
 $("#dj-s").onclick=e=>{const s=e.target.dataset?.s;if(s===undefined)return;st=s;$("#dj-s").querySelectorAll("img").forEach(img=>img.classList.toggle("sel",img.dataset.s===st))};
 $("#dj-add").onclick=async()=>{await api("diary","POST",{text:$("#dj-t").value,sticker:st});diary()};
 V().querySelectorAll("[data-del]").forEach(b=>b.onclick=async()=>{await api("diary/"+b.dataset.del,"DELETE");diary()})}
// ---------- Game Plaza ----------
async function plaza(){const man=await MAN;if(room)return inRoom();
 const rs=await api("rooms");V().innerHTML=hd("Game Plaza")+`<div class="in"><div class="card"><b>Create a room</b><div class="row"><input id="rn" maxlength="24" placeholder="Room name"><select id="rg"><option value="chess">Chess Room</option><option value="path">Kawaii Path</option><option value="jigsaw">Jigsaw Puzzle</option><option value="coloring">Coloring Room</option><option value="memory">Memory Match</option><option value="difference">Find the Difference</option><option value="crossword">Crossword Puzzle</option><option value="quiz">Quiz Room</option></select><label><input type="checkbox" id="rp" checked> Public</label><button id="rc">Create</button></div></div>
 <div class="card"><b>Join with a code</b><div class="row"><input id="jc" maxlength="6" placeholder="ABC123"><button id="jb" class="alt">Join</button></div></div>
 <b>Public rooms</b>${rs.map(r=>`<div class="card row"><b>${esc(r.name)}</b> <span class="chip">${esc(r.game)}</span> ${r.players.length} playing <button class="sm" data-j="${esc(r.id)}">Join</button></div>`).join("")||"<p>No public rooms. Make one!</p>"}</div>`;
 $("#rc").onclick=()=>send({t:"create",name:$("#rn").value,game:$("#rg").value,pub:$("#rp").checked});
 $("#jb").onclick=()=>send({t:"join",id:$("#jc").value});V().querySelectorAll("[data-j]").forEach(b=>b.onclick=()=>send({t:"join",id:b.dataset.j}));
 onMsg.joined=m=>{room=m.room;chat=m.chat;if(m.state)gs=m.state;renderFriendsPanel();inRoom()};onMsg.invite=m=>note(m.from+" invites you: code "+m.room)}
let chat=[],gs=null;
function inRoom(){const man={};V().innerHTML=hd(esc(room.name)+" - code "+room.id)+`<div class="in"><div class="row" id="pl"></div><div class="row"><button id="rd" class="alt">Ready</button><button id="st">Start</button><button id="lv" class="sm">Leave</button><input id="inv" placeholder="Friend's name" style="width:120px"><button id="ib" class="sm">Invite</button></div><div id="gm"></div>
 <div class="card"><div class="row" style="margin:0 0 4px;justify-content:space-between"><b>Room chat</b><small class="chip" id="room-conn"></small></div><div id="cl" style="max-height:110px;overflow:auto"></div><div class="row"><input id="ct" maxlength="200" style="flex:1" placeholder="Room chat"><button id="cs" class="sm">Send</button></div></div></div>`;
 setWsStatus(wsState);renderFriendsPanel();
 const pl=()=>{$("#pl").innerHTML=room.players.map(p=>`<span class="card row" style="margin:0"><img class="av" style="width:32px;height:32px" src="${esc(avSrc(p.avatar))}" alt="">${esc(p.name)}${p.id===room.host?" (host)":""}${p.ready?" - ready":""}${p.online===false?" (offline)":""}</span>`).join("")};pl();
 const cl=m=>{$("#cl").insertAdjacentHTML("beforeend",`<div class="row" style="margin:3px 0"><img class="av" style="width:24px;height:24px" src="${esc(avSrc(m.avatar))}" alt=""><span><b>${esc(m.name)}</b> ${esc(m.text)}</span></div>`);$("#cl").scrollTop=1e9};
 const renderChat=()=>{$("#cl").innerHTML="";chat.forEach(cl)};renderChat();
 onMsg={room:m=>{room=m.room;pl()},chat:m=>{chat.push(m);chat=chat.slice(-50);cl(m)},start:m=>{gs=m.state;begin()}, "game-update":m=>{gs=m.state;begin()},joined:m=>{const prevStarted=!!gs;room=m.room;chat=m.chat||[];gs=m.state||null;pl();renderChat();renderFriendsPanel();if(gs&&(!prevStarted||!$("#gm").children.length))begin()},err:()=>{}};
 $("#rd").onclick=e=>{e.target.dataset.on=e.target.dataset.on?"":"1";send({t:"ready",v:!!e.target.dataset.on})};$("#lv").onclick=()=>{send({t:"leave"});room=null;gs=null;chat=[];renderFriendsPanel();plaza()};
 $("#ib").onclick=()=>{if(send({t:"invite",to:$("#inv").value}))note("Invite sent")};const sc=()=>{const t=$("#ct").value.trim();if(!t)return note("Write a message first",1);if(t.length>200)return note("Message is too long (max 200 characters)",1);if(send({t:"chat",text:t}))$("#ct").value=""};$("#cs").onclick=sc;$("#ct").onkeydown=e=>e.key==="Enter"&&sc();
 MAN.then(man=>{const pick=room.game==="jigsaw"?[...man.jigsaw,...man.games]:room.game==="coloring"?man.coloring:room.game==="difference"?man["spot-difference"]:[];$("#gm").innerHTML=gs?"":(room.game==="chess"?`<div class="card"><b>Chess Room settings</b><p class="note">2 players play (White &amp; Black), extra members join as spectators.</p><div class="row"><label>Clock <select id="ch-clock"><option value="0">Off</option><option value="300">5 minutes</option><option value="600">10 minutes</option></select></label></div></div>`:room.game==="path"?`<div class="card"><b>Kawaii Path settings</b><p class="note">2–4 players race across Sunny Park, Cozy Cafe, Strawberry House, and Dreamy Bus Stop! Extra guests watch as spectators.</p><div class="row"><label>Turn timer <select id="kp-tsec"><option value="15">15 seconds</option><option value="25" selected>25 seconds</option><option value="45">45 seconds</option></select></label></div></div>`:["memory","crossword","quiz"].includes(room.game)?`<div class="card">Ready to play <b>${esc(room.game)}</b>. The host can start the game.</div>`:`<div class="card"><b>Pick a picture</b><div class="thumbs" id="pk">${pick.map((p,i)=>`<img src="${A+p}" data-v="${p}" class="${i?"":"sel"}" alt="">`).join("")}</div>${room.game==="jigsaw"?`<div class="row">Pieces <select id="pz"><option value="4,3">12</option><option value="6,4">24</option><option value="8,6">48</option><option value="10,10">100</option></select></div>`:""}</div>`);let img=pick[0];
  if($("#pk"))$("#pk").onclick=e=>{if(e.target.dataset.v){img=e.target.dataset.v;[...$("#pk").children].forEach(c=>c.classList.toggle("sel",c===e.target))}};
  $("#st").onclick=()=>{if(room.host!==me.id)return note("Only the host can start",1);const [c,r]=($("#pz")?.value||"4,3").split(",").map(Number);const clock=+($("#ch-clock")?.value||0);const turnSec=+($("#kp-tsec")?.value||25);send({t:"start",img,cols:c,rows:r,clock,turnSec})};if(gs)begin()})}
function begin(){if(!$("#gm"))return;$("#gm").innerHTML="";({jigsaw,coloring,memory,difference,crossword,quiz,chess,path}[room.game]||(()=>{$("#gm").textContent="Unknown game"}))()}
function jigsaw(){const s=gs,im=new Image();im.src=A+s.img;im.onload=()=>{const W=Math.min(640,$("#gm").clientWidth-8||600),H=Math.round(W*im.height/im.width),pw=W/s.cols,ph=H/s.rows;
 $("#gm").innerHTML=`<div class="row"><b id="tm">0:00</b><span id="pg"></span><img src="${A+esc(s.img)}" alt="Reference" style="height:70px;border:2px solid var(--line)"></div><div id="board" style="width:${W}px;height:${H}px"></div>`;const b=$("#board"),els=[];
 const upd=()=>{$("#pg").textContent=s.pieces.filter(p=>p.done).length+" / "+s.pieces.length+" placed"};
 const place=(e,p)=>{e.style.left=p.x*W-pw/2+"px";e.style.top=p.y*H-ph/2+"px";e.classList.toggle("d",!!p.done);e.title=p.by?"Placed by "+p.by:"";e.style.zIndex=p.done?1:5};
 s.pieces.forEach((p,i)=>{const e=document.createElement("div");e.className="pc";e.style.cssText+=`width:${pw}px;height:${ph}px;background:url(${A+s.img}) ${-(i%s.cols)*pw}px ${-Math.floor(i/s.cols)*ph}px/${W}px ${H}px`;place(e,p);b.append(e);els.push(e);
  e.onpointerdown=ev=>{if(p.done)return;e.setPointerCapture(ev.pointerId);let last=0;const mv=x=>{const r=b.getBoundingClientRect();p.x=Math.min(1,Math.max(0,(x.clientX-r.left)/W));p.y=Math.min(1,Math.max(0,(x.clientY-r.top)/H));place(e,p);if(Date.now()-last>50){last=Date.now();send({t:"move",i,x:p.x,y:p.y})}};
   const up=x=>{e.removeEventListener("pointermove",mv);e.removeEventListener("pointerup",up);send({t:"move",i,x:p.x,y:p.y,drop:1})};e.addEventListener("pointermove",mv);e.addEventListener("pointerup",up)}});upd();
 onMsg.move=m=>{const p=s.pieces[m.i];Object.assign(p,{x:m.x,y:m.y,done:m.done,by:m.by});place(els[m.i],p);upd();if(m.win){clearInterval(tt);note("Puzzle complete! Scores saved.")}};
 const tt=setInterval(()=>{if(!$("#tm"))return clearInterval(tt);const d=Math.floor((Date.now()-s.t0)/1000);$("#tm").textContent=Math.floor(d/60)+":"+String(d%60).padStart(2,"0")},500)}}
function coloring(){const s=gs;$("#gm").innerHTML=`<div class="row"><input type="color" id="cp" value="#f4679f"><input type="range" id="bw" min="2" max="40" value="8"><button class="sm alt" id="er">Eraser</button><button class="sm" id="dl">Download</button></div><div id="board" style="position:relative;width:min(640px,100%)"><img id="bi" src="${A+esc(s.img)}" alt="" style="width:100%"><canvas id="cv" style="position:absolute;inset:0;width:100%;height:100%;mix-blend-mode:multiply"></canvas></div>`;
 const bi=$("#bi"),cv=$("#cv");bi.onload=()=>{cv.width=bi.naturalWidth;cv.height=bi.naturalHeight;s.strokes.forEach(draw)};let col="#f4679f",erase=false;
 function draw(st){const c=cv.getContext("2d");c.strokeStyle=st.c;c.lineWidth=st.w;c.lineCap=c.lineJoin="round";c.beginPath();for(let i=0;i<st.p.length;i+=2)i?c.lineTo(st.p[i]*cv.width,st.p[i+1]*cv.height):c.moveTo(st.p[i]*cv.width,st.p[i+1]*cv.height);if(st.p.length===2)c.lineTo(st.p[0]*cv.width+.1,st.p[1]*cv.height);c.stroke()}
 $("#cp").oninput=e=>{col=e.target.value;erase=false};$("#er").onclick=()=>erase=true;let cur=null;
 const pt=e=>{const r=cv.getBoundingClientRect();return[+((e.clientX-r.left)/r.width).toFixed(4),+((e.clientY-r.top)/r.height).toFixed(4)]};
 cv.onpointerdown=e=>{cv.setPointerCapture(e.pointerId);cur={c:erase?"#ffffff":col,w:+$("#bw").value*cv.width/640,p:pt(e)};draw(cur)};
 cv.onpointermove=e=>{if(!cur)return;cur.p.push(...pt(e));draw({...cur,p:cur.p.slice(-4)})};
 cv.onpointerup=()=>{if(!cur)return;if(cur.p.length>180)cur.p=cur.p.filter((_,i)=>i%4<2);send({t:"stroke",c:cur.c,w:cur.w,p:cur.p});s.strokes.push(cur);cur=null};
 onMsg.stroke=m=>{s.strokes.push(m.s);draw(m.s);const t=$("#tt");note(m.s.n+" is coloring")};
 $("#dl").onclick=()=>{const o=document.createElement("canvas");o.width=cv.width;o.height=cv.height;const c=o.getContext("2d");c.fillStyle="#fff";c.fillRect(0,0,o.width,o.height);c.drawImage(cv,0,0);c.globalCompositeOperation="multiply";c.drawImage(bi,0,0);const a=document.createElement("a");a.download="hwm-coloring.png";a.href=o.toDataURL();a.click()}}

function memory(){const s=gs;$("#gm").innerHTML=`<div class="row"><b>Memory Match</b><span>Matched: ${s.matched.length}/8</span></div><div class="plaza" id="memory-board" style="grid-template-columns:repeat(4,minmax(48px,1fr))">${s.cards.map((c,i)=>`<button data-card="${i}" style="min-height:70px;font-size:22px">${c.face||s.matched.includes(c.pair)?"★":"?"}</button>`).join("")}</div><p>Find all eight matching pairs. Everyone shares the same board.</p>`;
 V().querySelectorAll("[data-card]").forEach(b=>b.onclick=()=>send({t:"game-action",action:"flip",index:+b.dataset.card}));}
function difference(){const s=gs;$("#gm").innerHTML=`<div class="row"><b>Find the Difference</b><span>${s.found.length}/${s.spots.length} found</span></div><p>Compare the two pictures and tap the five changes in the right picture.</p><div id="diff" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;max-width:760px"><div><b>Original</b><img src="${A+esc(s.img)}" style="width:100%;display:block" alt="Original picture"></div><div style="position:relative"><b>Find them!</b><img src="${A+esc(s.diffImg)}" style="width:100%;display:block" alt="Picture with differences">${s.spots.map((p,i)=>`<button data-spot="${i}" aria-label="Difference ${i+1}" style="position:absolute;left:${p[0]*100}%;top:calc(1.4em + ${p[1]*100}%);width:32px;height:32px;border-radius:50%;transform:translate(-50%,-50%);opacity:${s.found.includes(i)?1:.01};background:#ff5fa5;border:2px solid white">${s.found.includes(i)?"✓":""}</button>`).join("")}</div></div><p>Scores: ${Object.entries(s.scores).map(x=>esc(x[0])+": "+x[1]).join(" · ")}</p>`;
 V().querySelectorAll("[data-spot]").forEach(b=>b.onclick=()=>send({t:"game-action",action:"spot",index:+b.dataset.spot}));}
function crossword(){const s=gs,words=["CAT","RAT","CAR","ANT"],coords=[[0,0,"a"],[2,0,"a"],[0,0,"d"],[0,1,"d"]],cells=Array.from({length:3},()=>Array(3).fill(""));
 s.solved.forEach(i=>{const [r,c,d]=coords[i];[...words[i]].forEach((ch,n)=>{cells[r+(d==="d"?n:0)][c+(d==="a"?n:0)]=ch})});
 $("#gm").innerHTML=`<b>Crossword Puzzle</b><p>Fill the clues and check each word. The shared grid fills as words are solved.</p><table style="border-collapse:collapse;margin:10px auto">${cells.map((row,r)=>`<tr>${row.map((ch,c)=>`<td style="width:42px;height:42px;text-align:center;border:2px solid #8b5573;background:${s.grid[r][c]==="#"?"#6b4960":"#fff"};font-size:20px;font-weight:bold">${s.grid[r][c]==="#"?"":ch||"_"}</td>`).join("")}</tr>`).join("")}</table>${s.answers.map((x,i)=>`<div class="card"><label>${i+1}. ${esc(x.clue)} ${s.solved.includes(i)?"✓":""}<div class="row"><input data-word="${i}" maxlength="${x.length}" ${s.solved.includes(i)?"disabled":""} placeholder="${x.length} letters"><button data-submit="${i}" ${s.solved.includes(i)?"disabled":""}>Check</button></div></label></div>`).join("")}<p>Score: ${Object.entries(s.scores).map(x=>esc(x[0])+": "+x[1]).join(" · ")}</p>`;
 V().querySelectorAll("[data-submit]").forEach(b=>b.onclick=()=>send({t:"game-action",action:"word",index:+b.dataset.submit,value:V().querySelector(`[data-word="${b.dataset.submit}"]`).value}));}
function quiz(){const s=gs,q=s.questions[s.round];if(s.finished||!q){$("#gm").innerHTML=`<div class="card"><h3>Quiz complete!</h3><p>${Object.entries(s.scores).map(x=>esc(x[0])+": "+x[1]+" points").join(" · ")||"Thanks for playing!"}</p></div>`;return}$("#gm").innerHTML=`<div class="row"><b>Quiz Room · Question ${s.round+1}/${s.questions.length}</b></div><div class="card"><h3>${esc(q.q)}</h3>${q.a.map((x,i)=>`<button data-answer="${i}" style="display:block;width:100%;margin:8px 0">${esc(x)}</button>`).join("")}</div><p>Scores: ${Object.entries(s.scores).map(x=>esc(x[0])+": "+x[1]).join(" · ")}</p>`;
 V().querySelectorAll("[data-answer]").forEach(b=>b.onclick=()=>{V().querySelectorAll("[data-answer]").forEach(x=>x.disabled=true);send({t:"game-action",action:"answer",answer:+b.dataset.answer})});}
async function gamingProfile(name){const d=await api("gaming-profile/"+encodeURIComponent(name));V().innerHTML=hd(esc(d.user.name)+" · Gaming Profile")+`<div class="in"><div class="row"><img class="av" src="${esc(avSrc(d.user.avatar))}"><b>${esc(d.user.name)}</b></div><h3>Best scores</h3>${d.scores.map(x=>`<div class="card">${esc(x.game)} · best ${x.best} · played ${x.played}</div>`).join("")||"<p>No games played yet.</p>"}<h3>Achievements</h3><div class="people">${d.allAchievements.map(x=>`<div class="card">${x.earned?"🏅":"🔒"} <b>${esc(x.title)}</b><p>${esc(x.desc)}</p></div>`).join("")}</div><h3>Recently played</h3>${d.recent.map(x=>`<div class="row">${esc(x.game)} · ${x.score} pts · ${ago(x.ts)}</div>`).join("")}</div>`}
let chessSel=null,chessSkin=localStorage.getItem("hwm_chess_skin")||"pink",chessSet=localStorage.getItem("hwm_chess_set")||"kawaii",chessClockTick=null;
function parseFenBoard(fen){
 const rows=String(fen||"").split(" ")[0].split("/"),map={};
 for(let r=0;r<8;r++){let c=0;for(const ch of rows[r]||""){if(/\d/.test(ch))c+=+ch;else{const sq="abcdefgh"[c]+(8-r);const col=ch===ch.toUpperCase()?"w":"b";map[sq]=col+ch.toUpperCase();c++}}}
 return map;
}
function fmtClock(ms){const s=Math.max(0,Math.ceil(ms/1000));return Math.floor(s/60)+":"+String(s%60).padStart(2,"0")}
function pieceHtml(code,setKey){
 const set=HWMChessConfig.PIECE_SETS[setKey]||HWMChessConfig.PIECE_SETS.kawaii;
 const def=set.pieces[code];
 if(!def)return "";
 if(def.src)return `<img src="${esc(def.src)}" alt="${esc(def.label)}" title="${esc(def.label)}">`;
 return `<span class="chess-glyph ${code[0]}" title="${esc(def.label)}">${def.glyph}</span>`;
}
function chess(){
 const s=gs;if(!s||!s.fen)return;
 clearInterval(chessClockTick);document.querySelectorAll(".chess-promo,.chess-ghost").forEach(x=>x.remove());
 const board=parseFenBoard(s.fen);
 const myColor=me.id===s.whiteId?"w":me.id===s.blackId?"b":null;
 const flip=myColor==="b";
 if(chessSel&&(!board[chessSel]||board[chessSel][0]!==myColor))chessSel=null;
 const files=flip?"hgfedcba".split(""):"abcdefgh".split("");
 const ranks=flip?[1,2,3,4,5,6,7,8]:[8,7,6,5,4,3,2,1];
 const skin=HWMChessConfig.BOARD_SKINS[chessSkin]||HWMChessConfig.BOARD_SKINS.pink;
 const targets=chessSel&&myColor===s.turn&&!s.finished?(s.legalMoves[chessSel]||[]):[];
 const statusTxt=s.finished?(s.winner==="draw"?`Draw (${s.reason})`:`${s.winner==="w"?esc(s.whiteName):esc(s.blackName)} wins (${s.reason})!`):`${s.turn==="w"?esc(s.whiteName)+" (White)":esc(s.blackName)+" (Black)"}'s turn`;
 const movePairs=[];for(let i=0;i<(s.moves||[]).length;i+=2)movePairs.push(`<span><b>${i/2+1}.</b> ${esc(s.moves[i])}${s.moves[i+1]?" "+esc(s.moves[i+1]):""}</span>`);
 const curClocks=()=>{const e=s.clockSec>0&&!s.finished?Date.now()-s.lastTick:0;return{w:s.turn==="w"?Math.max(0,s.clocks.w-e):s.clocks.w,b:s.turn==="b"?Math.max(0,s.clocks.b-e):s.clocks.b}};
 const cl=curClocks();
 $("#gm").innerHTML=`<div class="chess-wrap">
  <div class="chess-hud card">
   <div><b>${statusTxt}</b> <span class="chip">${myColor?`You: ${myColor==="w"?"White":"Black"}`:"Spectator (read-only)"}</span></div>
   <div class="row" style="margin:0">
    <label>Board <select id="ch-skin"><option value="pink" ${chessSkin==="pink"?"selected":""}>Pink</option><option value="classic" ${chessSkin==="classic"?"selected":""}>Classic</option></select></label>
    <label>Pieces <select id="ch-set"><option value="kawaii" ${chessSet==="kawaii"?"selected":""}>Kawaii Stickers</option><option value="classic" ${chessSet==="classic"?"selected":""}>Classic Pieces</option></select></label>
   </div>
  </div>
  ${s.inCheck&&!s.finished?`<div class="chess-warn" role="alert">Check! ${s.turn==="w"?esc(s.whiteName):esc(s.blackName)}'s King is under attack.</div>`:""}
  ${s.drawOffer&&!s.finished?`<div class="card row" style="justify-content:space-between"><span>${s.drawOffer==="w"?esc(s.whiteName):esc(s.blackName)} offered a draw.</span>${myColor&&s.drawOffer!==myColor?`<span class="row" style="margin:0"><button type="button" class="sm" id="ch-acc">Accept</button><button type="button" class="sm alt" id="ch-dec">Decline</button></span>`:""}</div>`:""}
  <div class="card row" style="justify-content:space-between">
   <span>⬜ <b>${esc(s.whiteName)}</b> ${s.clockSec>0?`<span class="chip" id="clk-w">${fmtClock(cl.w)}</span>`:""}</span>
   <span class="chess-cap" aria-label="Captured by White">${(s.captured?.b||[]).map(c=>pieceHtml(c,chessSet)).join("")}</span>
  </div>
  <div class="chess-frame" style="background:${skin.frame};border-color:${skin.frameInner}">
   <div class="chess-files" style="color:${skin.labelColor}"><span></span>${files.map(f=>`<span>${f.toUpperCase()}</span>`).join("")}<span></span></div>
   <div class="chess-mid">
    <div class="chess-ranks" style="color:${skin.labelColor}">${ranks.map(r=>`<span>${r}</span>`).join("")}</div>
    <div class="chess-grid" id="ch-grid">
     ${ranks.map(r=>files.map(f=>{
      const sq=f+r,fi="abcdefgh".indexOf(f),isLight=(fi+r)%2===1,pc=board[sq];
      const isLast=s.lastMove&&(s.lastMove.from===sq||s.lastMove.to===sq);
      const isTarget=targets.includes(sq);
      return `<button type="button" class="chess-sq${chessSel===sq?" sel":""}${isLast?" last":""}${s.checkSq===sq?" chk":""}" data-sq="${sq}" style="background:${isLight?skin.light:skin.dark}" aria-label="${sq}${pc?" "+pc:""}">${pc?pieceHtml(pc,chessSet):""}${isTarget?(pc?`<span class="chess-ring"></span>`:`<span class="chess-dot"></span>`):""}</button>`;
     }).join("")).join("")}
    </div>
    <div class="chess-ranks" style="color:${skin.labelColor}">${ranks.map(r=>`<span>${r}</span>`).join("")}</div>
   </div>
   <div class="chess-files" style="color:${skin.labelColor}"><span></span>${files.map(f=>`<span>${f.toUpperCase()}</span>`).join("")}<span></span></div>
  </div>
  <div class="card row" style="justify-content:space-between">
   <span>⬛ <b>${esc(s.blackName)}</b> ${s.clockSec>0?`<span class="chip" id="clk-b">${fmtClock(cl.b)}</span>`:""}</span>
   <span class="chess-cap" aria-label="Captured by Black">${(s.captured?.w||[]).map(c=>pieceHtml(c,chessSet)).join("")}</span>
  </div>
  ${myColor?`<div class="row">${!s.finished?`<button type="button" class="sm alt" id="ch-draw" ${s.drawOffer===myColor?"disabled":""}>${s.drawOffer===myColor?"Draw offered":"Offer Draw"}</button><button type="button" class="sm" id="ch-res">Resign</button>`:`<button type="button" id="ch-rematch" ${(s.rematchVotes||[]).includes(myColor)?"disabled":""}>${(s.rematchVotes||[]).includes(myColor)?"Waiting for opponent...":"Rematch (Swap Colours)"}</button>`}</div>`:""}
  <div class="chess-moves" aria-label="Move history">${movePairs.join("")||"<span class='note'>No moves yet.</span>"}</div>
 </div>`;
 $("#ch-skin").onchange=e=>{chessSkin=e.target.value;localStorage.setItem("hwm_chess_skin",chessSkin);chess()};
 $("#ch-set").onchange=e=>{chessSet=e.target.value;localStorage.setItem("hwm_chess_set",chessSet);chess()};
 $("#ch-res")?.addEventListener("click",()=>{if(confirm("Resign this chess game?"))send({t:"game-action",action:"resign"})});
 $("#ch-draw")?.addEventListener("click",()=>send({t:"game-action",action:"offer-draw"}));
 $("#ch-acc")?.addEventListener("click",()=>send({t:"game-action",action:"accept-draw"}));
 $("#ch-dec")?.addEventListener("click",()=>send({t:"game-action",action:"decline-draw"}));
 $("#ch-rematch")?.addEventListener("click",()=>send({t:"game-action",action:"rematch"}));
 if(s.clockSec>0&&!s.finished){
  chessClockTick=setInterval(()=>{if(!$("#clk-w")){clearInterval(chessClockTick);return}const c=curClocks();$("#clk-w").textContent=fmtClock(c.w);$("#clk-b").textContent=fmtClock(c.b)},250);
 }
 const submitMove=(from,to)=>{
  if((s.promoMoves||[]).includes(from+"->"+to)){
   const ov=document.createElement("div");ov.className="chess-promo";
   ov.innerHTML=`<div class="card"><b>Choose promotion</b><div class="row" style="justify-content:center">${["q","r","b","n"].map(p=>`<button type="button" class="sm" data-pr="${p}">${pieceHtml(myColor+p.toUpperCase(),chessSet)}</button>`).join("")}</div><button type="button" class="sm alt" id="pr-cancel">Cancel</button></div>`;
   document.body.append(ov);
   ov.querySelectorAll("[data-pr]").forEach(b=>b.onclick=()=>{ov.remove();chessSel=null;send({t:"game-action",action:"move",from,to,promotion:b.dataset.pr})});
   ov.querySelector("#pr-cancel").onclick=()=>{ov.remove();chessSel=null;chess()};
   return;
  }
  chessSel=null;send({t:"game-action",action:"move",from,to});
 };
 const grid=$("#ch-grid");
 if(myColor&&myColor===s.turn&&!s.finished){
  let dragFrom=null,ghost=null,moved=false,suppressClick=false,sx=0,sy=0;
  grid.onpointerdown=e=>{
   const btn=e.target.closest("[data-sq]");if(!btn)return;
   const sq=btn.dataset.sq,pc=board[sq];
   if(pc&&pc[0]===myColor){
    dragFrom=sq;sx=e.clientX;sy=e.clientY;moved=false;
    grid.setPointerCapture(e.pointerId);
   }
  };
  grid.onpointermove=e=>{
   if(!dragFrom)return;
   if(!moved&&Math.hypot(e.clientX-sx,e.clientY-sy)>6){
    moved=true;chessSel=dragFrom;
    ghost=document.createElement("div");ghost.className="chess-ghost";ghost.innerHTML=pieceHtml(board[dragFrom],chessSet);document.body.append(ghost);
   }
   if(ghost){ghost.style.left=e.clientX+"px";ghost.style.top=e.clientY+"px"}
  };
  const endDrag=e=>{
   if(ghost){ghost.remove();ghost=null}
   if(!dragFrom)return;
   const from=dragFrom;dragFrom=null;
   if(moved){
    suppressClick=true;setTimeout(()=>{suppressClick=false},0);
    const el=document.elementFromPoint(e.clientX,e.clientY)?.closest("[data-sq]");
    const to=el?.dataset.sq;
    if(to&&(s.legalMoves[from]||[]).includes(to))submitMove(from,to);
    else{chessSel=from;chess()}
   }
  };
  grid.onpointerup=endDrag;grid.onpointercancel=endDrag;
  grid.onclick=e=>{
   if(suppressClick)return;
   const btn=e.target.closest("[data-sq]");if(!btn)return;
   const sq=btn.dataset.sq,pc=board[sq];
   if(chessSel&&(s.legalMoves[chessSel]||[]).includes(sq)){submitMove(chessSel,sq);return}
   if(pc&&pc[0]===myColor){chessSel=chessSel===sq?null:sq;chess();return}
   if(chessSel){chessSel=null;chess()}
  };
 }
}
let pathClockTick=null;
const KP_ZONES={
 park:{name:"Sunny Park",icon:"🌿",bg:"#e2f7e9",border:"#65ba88",ink:"#134e2a",y:14,s:["assets/stickers/keroppi.png","assets/stickers/pochacco.png"]},
 cafe:{name:"Cozy Cafe",icon:"☕",bg:"#fff5d6",border:"#e0ad42",ink:"#593b00",y:128,s:["assets/stickers/pompompurin.png","assets/stickers/cinnamoroll.png"]},
 strawberry:{name:"Strawberry House",icon:"🍓",bg:"#ffe4f0",border:"#e870a6",ink:"#69123a",y:242,s:["assets/stickers/melody.png","assets/stickers/kitty-strawberry.png"]},
 bus:{name:"Dreamy Bus Stop",icon:"🚌",bg:"#e0f2ff",border:"#55a4e0",ink:"#123b63",y:356,s:["assets/stickers/tuxedosam.png","assets/stickers/little-twin-stars.png"]}
};
function kpCoords(id){
 const row=Math.floor(id/8),col=id%8,rev=row%2===1;
 const x=rev?584-col*76:52+col*76;
 const y=82+row*114;
 return{x,y};
}
function path(){
 const s=gs;if(!s||!s.tiles)return;
 clearInterval(pathClockTick);
 const curP=s.players[s.turnIdx],myIdx=s.players.findIndex(p=>p.id===me.id),isMyTurn=myIdx>=0&&myIdx===s.turnIdx&&!s.finished;
 const secLeft=()=>Math.max(0,Math.ceil(((s.turnDeadline||Date.now())-Date.now())/1000));
 const tileFill=t=>{
  if(t.kind==="start"||t.kind==="finish")return"#ffe680";
  if(t.kind==="minus")return"#ffe3ea";
  if(t.kind==="extra")return"#e0f7ff";
  if(t.kind==="skip")return"#edf0f7";
  if(t.kind==="rainbow")return"url(#kpRainbow)";
  if(t.kind==="disco")return"#fff0c7";
  return"#ffffff";
 };
 const tileStroke=t=>{
  if(t.kind==="start"||t.kind==="finish")return"#d49300";
  if(t.kind==="minus")return"#d6456b";
  if(t.kind==="extra")return"#1f8ec7";
  if(t.kind==="skip")return"#7883a0";
  if(t.kind==="rainbow")return"#d9489b";
  if(t.kind==="disco")return"#d97706";
  return KP_ZONES[t.zone].border;
 };
 const zonesSvg=Object.entries(KP_ZONES).map(([,z])=>`
  <g>
   <rect x="16" y="${z.y}" width="608" height="110" rx="18" fill="${z.bg}" stroke="${z.border}" stroke-width="2.5"/>
   <text x="28" y="${z.y+21}" font-size="12" font-weight="700" fill="${z.ink}">${z.icon} ${esc(z.name.toUpperCase())}</text>
   <image href="${esc(z.s[0])}" x="536" y="${z.y+4}" width="32" height="32"/>
   <image href="${esc(z.s[1])}" x="576" y="${z.y+4}" width="32" height="32"/>
  </g>`).join("");
 const tilesSvg=s.tiles.map(t=>{
  const {x,y}=kpCoords(t.id);
  return `<g>
   <rect x="${x-29}" y="${y-25}" width="58" height="50" rx="10" fill="${tileFill(t)}" stroke="${tileStroke(t)}" stroke-width="2"/>
   <text x="${x-23}" y="${y-13}" font-size="8.5" font-weight="700" fill="#415a77">${t.id}</text>
   <text x="${x}" y="${y+3}" font-size="16" text-anchor="middle">${t.icon}</text>
   <text x="${x}" y="${y+19}" font-size="8.2" font-weight="700" text-anchor="middle" fill="#183047">${esc(t.sub)}</text>
  </g>`;
 }).join("");
 const offsets=[[[0,0]],[[-11,-5],[11,5]],[[-12,-7],[12,-7],[0,10]],[[-12,-8],[12,-8],[-12,10],[12,10]]];
 const tokensHtml=s.players.map((p,idx)=>{
  const pos=kpCoords(p.pos),same=s.players.filter(q=>q.pos===p.pos),si=same.findIndex(q=>q.id===p.id);
  const [ox,oy]=(offsets[same.length-1]||offsets[0])[si]||[0,0];
  return `<div class="kp-tok${idx===s.turnIdx&&!s.finished?" active":""}" style="left:${((pos.x+ox)/640*100).toFixed(2)}%;top:${((pos.y+oy)/484*100).toFixed(2)}%;border:3px solid ${p.color}" title="${esc(p.name)} · ${p.score} pts"><img src="${esc(avSrc(p.avatar))}" alt="${esc(p.name)}"></div>`;
 }).join("");
 const voted=(s.rematchVotes||[]).includes(me.id);
 $("#gm").innerHTML=`<div class="kp-wrap">
  <div class="kp-hud card">
   <div><b>${s.finished?`🏆 ${esc(s.winner)} wins Kawaii Path!`:`${esc(curP.name)}'s turn`}</b> <span class="chip">${myIdx>=0?"Player "+(myIdx+1):"Spectator (read-only)"}</span></div>
   <span class="note">🍎 +2 pts · ⭐ +3 pts · Finish +5 bonus · High score wins</span>
  </div>
  <div class="kp-players">
   ${s.players.map((p,i)=>`<div class="kp-pcard${i===s.turnIdx&&!s.finished?" turn":""}">
    <img src="${esc(avSrc(p.avatar))}" alt="" style="border-color:${p.color}">
    <div class="kp-pmeta"><b>${esc(p.name)}</b> ${p.id===s.firstFinisher?"🏁":""}${p.skip>0?" 💤":""}<br><b>${p.score} pts</b> · 🍎 ${p.apples} · ⭐ ${p.stars} · Tile ${p.pos}/31</div>
   </div>`).join("")}
  </div>
  <div class="kp-controls">
   <div class="row" style="margin:0">
    ${!s.finished?`<button type="button" class="kp-roll-btn" id="kp-roll" ${isMyTurn?"":"disabled"}>${isMyTurn?"Roll Dice 🎲":"Wait for "+esc(curP.name)}</button>`:`<button type="button" id="kp-rematch" ${myIdx<0||voted?"disabled":""}>${myIdx<0?"Race finished":voted?"Waiting for rematch...":"Play Again (Rotate Turn)"}</button>`}
    <span class="kp-dice">${s.lastRoll?`🎲 ${esc(s.lastRoll.by)} rolled ${s.lastRoll.roll}`:"🎲 Ready to roll!"}</span>
   </div>
   <span class="chip" id="kp-clk">${s.finished?"Finished":"⏰ "+secLeft()+"s"}</span>
  </div>
  <div class="kp-board-box" aria-label="Kawaii Path board">
   <svg viewBox="0 0 640 484" role="img" aria-label="4-zone Kawaii Path race board from Sunny Park to Dreamy Bus Stop">
    <defs><linearGradient id="kpRainbow" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#ffd6e7"/><stop offset="50%" stop-color="#fff4b8"/><stop offset="100%" stop-color="#d4f0ff"/></linearGradient></defs>
    ${zonesSvg}
    <path d="M 52 82 L 584 82 Q 620 82 620 139 Q 620 196 584 196 L 52 196 Q 20 196 20 253 Q 20 310 52 310 L 584 310 Q 620 310 620 367 Q 620 424 584 424 L 52 424" fill="none" stroke="#ffffff" stroke-width="10" stroke-linecap="round"/>
    <path d="M 52 82 L 584 82 Q 620 82 620 139 Q 620 196 584 196 L 52 196 Q 20 196 20 253 Q 20 310 52 310 L 584 310 Q 620 310 620 367 Q 620 424 584 424 L 52 424" fill="none" stroke="#8ab4d8" stroke-width="3" stroke-dasharray="6 5" stroke-linecap="round"/>
    ${tilesSvg}
   </svg>
   ${tokensHtml}
  </div>
  <div class="kp-log" aria-label="Game event log">${(s.log||[]).slice().reverse().map(l=>`<div>${esc(l)}</div>`).join("")}</div>
 </div>`;
 $("#kp-roll")?.addEventListener("click",()=>send({t:"game-action",action:"roll"}));
 $("#kp-rematch")?.addEventListener("click",()=>send({t:"game-action",action:"rematch"}));
 if(!s.finished){
  pathClockTick=setInterval(()=>{if(!$("#kp-clk")){clearInterval(pathClockTick);return}$("#kp-clk").textContent="⏰ "+secLeft()+"s"},250);
 }
}
async function achievements(){const list=await api("achievements");V().innerHTML=hd("Achievement Shelf")+`<div class="in"><p>Collect badges as you explore Here We Meet!</p><div class="people">${list.map(x=>`<div class="card">${x.earned?"🏅":"🔒"}<b>${esc(x.title)}</b><p>${esc(x.desc)}</p><span class="chip">${x.earned?"Unlocked":"Not yet"}</span></div>`).join("")}</div></div>`}

who().then(()=>reroute());
