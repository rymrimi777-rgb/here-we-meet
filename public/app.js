// HWM browser client: social pages, real-time rooms, direct messages, and eight playable game modes.
const $=s=>document.querySelector(s),V=()=>$("#view"),A="assets/web/";
const esc=s=>String(s).replace(/[&<>'"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const eqName=(a,b)=>String(a||"").toLowerCase()===String(b||"").toLowerCase();
const avSrc=a=>a&&a.startsWith("/")?a:A+(a||"stickers/melody.png");
let me=null,ws=null,room=null,onMsg={},wsState="offline",wsRetry=1500,wsTimer=null;
let fpData={friends:[],requests:[],blocked:[]},fpTab="friends",fpQuery="";
let activeView="",activeArg="",liveRooms=[],roomsLoaded=false,roomsError="",selectedGame="chess";
let chat=[],gs=null,dmQueue=[],pendingRoomCmd=null,activeDmPeer=null;
let renderedDmIds=new Set(),renderedChatIds=new Set();
const GAME_INFO={
 chess:{title:"Chess Room",players:"2 players + spectators",img:"assets/web/games/chess-room-cover.jpg",desc:"Real-time 2-player chess with clocks, checkmate, castling, en passant, promotion, draw & rematch."},
 "strawberry-seasons":{title:"Strawberry Seasons",players:"2-4 players + spectators",img:"assets/web/games/strawberry-seasons-cover.jpg",desc:"Four seasons of village life: collect Strawberries and Happiness across 5 rings, forks, and event cards."},
 jigsaw:{title:"Jigsaw Puzzle",players:"1–8 players co-op",img:"assets/web/games/apple.jpg",desc:"Drag and snap puzzle pieces together on a shared board."},
 coloring:{title:"Coloring Room",players:"1–8 players co-op",img:"assets/web/games/jelly.jpg",desc:"Draw together in real time on kawaii templates and download your creation."},
 memory:{title:"Memory Match",players:"1–8 players",img:"assets/web/games/rocket.jpg",desc:"Flip cards together to find all 8 matching kawaii pairs."},
 difference:{title:"Find the Difference",players:"1–8 players",img:"assets/web/games/plane.jpg",desc:"Compare two pictures side by side and spot all 5 hidden changes."},
 crossword:{title:"Crossword Puzzle",players:"1–8 players",img:"assets/web/games/space.jpg",desc:"Solve intersecting clues together on a shared mini crossword grid."},
 quiz:{title:"Quiz Room",players:"1–8 players",img:"assets/web/games/poster.jpg",desc:"Answer timed trivia rounds live and compete for the top score."}
};
const GAME_GUIDES={
 chess:["2 players move White and Black in turn; spectators watch.", "Move one piece per turn according to chess rules. Checkmate wins; stalemate and other draws end without a winner.", "Use clocks if set, and offer a draw or resign when needed."],
 "strawberry-seasons":["2-4 players choose characters, then the host starts the room.", "On your turn, press Roll Die, move the shown number of tiles, and choose a branch whenever a fork appears.", "Spring, Summer, Autumn, and Winter each have 5 rounds. Collect Strawberries and Happiness, complete milestones, and boost rewards on the matching season ring.", "Reach the Finish early for +4 Happiness. In Winter, every 3 Strawberries gives 1 extra point and every milestone gives 3 points; the highest final score wins."],
 jigsaw:["1-8 players work together on the same puzzle.", "Drag pieces, rotate only if the game allows it, and place matching edges until every piece is in position.", "Completing the puzzle finishes the round and saves the team score."],
 coloring:["1-8 players draw together on the selected template.", "Choose a color and brush width, then draw directly on the canvas. The Eraser removes strokes.", "The host can finish the session and save the result."],
 memory:["1-8 players take turns or play together.", "Flip two cards. A matching pair stays face-up and counts toward the 8 pairs.", "Complete all pairs to finish and save the room scores."],
 difference:["1-8 players inspect both pictures.", "Tap five differences in the right picture. Found spots become marked.", "Finding all five changes completes the challenge and saves scores."],
 crossword:["1-8 players solve the shared crossword.", "Read each clue, enter the matching word, and press Check.", "Correct answers fill the shared grid. Solve every word to finish."],
 quiz:["1-8 players answer the timed quiz rounds.", "Choose one answer for each question before time runs out.", "Each round awards points, and the highest total wins."]
};
function setWsStatus(st){wsState=st;const label=st==="online"?"Connected":st==="connecting"?"Connecting...":"Offline — reconnecting...";const el=$("#ws-status");if(el){if(!me){el.hidden=true}else{el.hidden=false;el.dataset.state=st;el.textContent=label}}const rc=$("#room-conn");if(rc){rc.textContent=label;rc.dataset.state=st}const dc=$("#dm-conn");if(dc){dc.textContent=label;dc.dataset.state=st}}
async function api(u,m="GET",b){try{const r=await fetch("/api/"+u,{method:m,headers:{"Content-Type":"application/json"},body:b?JSON.stringify(b):undefined});const j=await r.json();if(!r.ok){if(r.status===401){me=null;if(ws){try{ws.close()}catch{}}gate()}throw new Error(j.error||"Something went wrong")}return j}catch(e){note(e.message,1);throw e}}
function note(t,bad){let n=$("#toast");if(!n){n=document.createElement("div");n.id="toast";n.setAttribute("role","status");n.style.cssText="position:fixed;right:12px;bottom:12px;z-index:99;padding:8px 14px;border:2px solid #c23f78;background:#fff;color:#4b2a40;max-width:300px;box-shadow:0 3px 10px rgba(0,0,0,.15)";document.body.append(n)}
 n.textContent=t;n.style.borderColor=bad?"#c0204f":"#3c9894";clearTimeout(n.t);n.t=setTimeout(()=>n.remove(),4500)}
function flushQueues(sock){
 if(pendingRoomCmd){const cmd=pendingRoomCmd;pendingRoomCmd=null;try{sock.send(JSON.stringify(cmd))}catch{}}
 if(dmQueue.length){const q=dmQueue.splice(0);for(const item of q){try{sock.send(JSON.stringify(item))}catch{dmQueue.push(item);break}}}
}
function connect(){if(!me){setWsStatus("offline");return}if(ws&&(ws.readyState===0||ws.readyState===1))return;clearTimeout(wsTimer);setWsStatus("connecting");
 const sock=new WebSocket((location.protocol==="https:"?"wss://":"ws://")+location.host+"/ws");ws=sock;
 sock.onopen=()=>{if(ws!==sock)return;wsRetry=1500;setWsStatus("online");if(room&&room.id)sock.send(JSON.stringify({t:"join",id:room.id}));flushQueues(sock);if(activeView==="messages"&&activeArg)syncActiveDm(activeArg);if(activeView==="game-plaza"&&!room)loadPublicRooms()};
 sock.onmessage=e=>{let m;try{m=JSON.parse(e.data)}catch{return}
  if(m.t==="note")note(m.text);
  if(m.t==="invite"){note(`${m.from} invites you to ${m.name} (code ${m.room})`)}
  if(m.t==="presence"){const f=fpData.friends.find(x=>x.id===m.uid);if(f){f.online=!!m.online;renderFriendsPanel()}}
  if(m.t==="friends-refresh")refreshFriendsPanel();
  if(m.t==="rooms-update"){liveRooms=m.rooms||[];roomsLoaded=true;roomsError="";if(activeView==="game-plaza"&&!$("#inroom-wrap"))renderPublicRooms();refreshHomeRoomsList()}
  if(m.t==="room"&&room&&m.room&&m.room.id===room.id){room=m.room}
  if(m.t==="joined"){
   room=m.room;chat=m.chat||[];gs=m.state||null;
   renderFriendsPanel();
   if(activeView==="game-plaza"){if($("#inroom-wrap")){syncInRoomView(true)}else{inRoom()}}
  }
  if(m.t==="chat"&&room){
   if(m.id&&chat.some(c=>c.id===m.id))return;
   chat.push(m);chat=chat.slice(-50);
  }
  if((m.t==="start"||m.t==="game-update")&&room){gs=m.state}
  if(m.t==="dm"){
   const peer=m.peer||m.from;
   const inThisChat=activeView==="messages"&&activeArg&&eqName(peer,activeArg);
   if(!m.mine&&!inThisChat)note("New message from "+m.from);
   if(!m.mine&&inThisChat)send({t:"dm-read",peer});
  }
  if(m.t==="err"){
   note(m.text,1);
   if(m.cid){const qEl=$(`#mb [data-cid="${m.cid}"]`);if(qEl){const chip=qEl.querySelector(".chip");if(chip){chip.textContent="failed";chip.style.background="#ffe0e9";chip.style.color="#8c1133"}}}
   if((m.code==="NEED_PASSWORD"||m.code==="BAD_PASSWORD")&&m.roomId){
    const pw=window.prompt(m.text+" ("+m.roomId+"):");
    if(pw!==null&&pw!=="")send({t:"join",id:m.roomId,password:pw});
   }
   if(m.code==="NO_ROOM"&&room&&room.id){
    if(m.text==="Room not found"){room=null;gs=null;chat=[];renderFriendsPanel();if(activeView==="game-plaza")plaza(selectedGame)}
    else if(ws&&ws.readyState===1)ws.send(JSON.stringify({t:"join",id:room.id}));
   }
  }
  (onMsg[m.t]||(()=>{}))(m);
 };
 sock.onerror=()=>{if(ws===sock)setWsStatus("offline")};
 sock.onclose=()=>{if(ws===sock)ws=null;if(me){setWsStatus("offline");clearTimeout(wsTimer);wsTimer=setTimeout(connect,wsRetry);wsRetry=Math.min(5000,Math.round(wsRetry*1.5))}}}
function send(o){
 if(!me){note("Please log in first",1);return false}
 if(ws&&ws.readyState===1){try{ws.send(JSON.stringify(o));return true}catch{note("Failed to send message",1);return false}}
 clearTimeout(wsTimer);wsRetry=1500;connect();
 if(o.t==="dm"){dmQueue.push(o);note("Offline — message queued and will send automatically once connected",1);return true}
 if((o.t==="create"||o.t==="join")&&ws&&ws.readyState===0){pendingRoomCmd=o;return true}
 note("Not connected to server — reconnecting, please try again",1);return false
}
function applyViewerTheme(){
  const cfg=me?{preset:me.theme_preset||"calm-blue",color:me.theme_color||"#2d76a8",mode:me.theme_mode==="night"?"night":"day"}:HWMTheme.DEFAULT_THEME;
  HWMTheme.apply(cfg);
  if(me)HWMTheme.cacheTheme(cfg);
  const mc=$("#my-corner-body");
  if(mc){
    mc.innerHTML=me?`<img class="avatar" src="${esc(avSrc(me.avatar))}" alt="" style="background:var(--surface)"><p style="margin:0"><b>${esc(me.name)}</b>${me.developer?` <span class="chip badge-developer">Developer</span>`:""}${me.supporter?` <span class="chip badge-supporter">${esc(me.supporter_tier||"Supporter")}</span>`:""}</p><p class="note" style="margin:4px 0"><a href="#customize">Theme &amp; Settings</a></p><button type="button" id="logout-btn" class="sm alt" style="margin-top:4px;padding:3px 10px;border:2px solid var(--border);background:var(--surface);color:var(--text);cursor:pointer;font:inherit;font-size:12px">Log out</button>`:`<img class="avatar" src="${A}stickers/melody.png" alt="" style="background:var(--surface)"><p style="margin:0"><b>Welcome, visitor!</b></p><p class="note" style="margin:0"><a href="#my-space">Log in or create a page</a></p>`;
    $("#logout-btn")?.addEventListener("click",async()=>{try{await fetch("/api/logout",{method:"POST"})}catch{}me=null;room=null;gs=null;chat=[];dmQueue=[];pendingRoomCmd=null;if(ws){try{ws.close()}catch{}ws=null}setWsStatus("offline");applyViewerTheme();renderFriendsPanel();location.hash="#home";reroute()});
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
function refreshHomeRoomsList(){
 const hr=$("#home-rooms");if(!hr||!me)return;
 hr.innerHTML=liveRooms.length?liveRooms.slice(0,5).map(r=>`<li><a href="#game-plaza">${esc(r.name)} (${esc(GAME_INFO[r.game]?.title||r.game)} · ${r.players.length})</a></li>`).join(""):"<li>No open public rooms yet — <a href='#game-plaza'>host one</a>!</li>";
}
async function refreshHomeWidgets(){
  if(!me)return;
  try{
    const [rs,ps]=await Promise.all([fetch("/api/rooms").then(r=>r.ok?r.json():[]),fetch("/api/posts").then(r=>r.ok?r.json():[])]);
    liveRooms=rs;roomsLoaded=true;refreshHomeRoomsList();
    const hf=$("#home-feed");
    if(hf)hf.innerHTML=ps.length?ps.slice(0,4).map(p=>`<li><img src="${esc(avSrc(p.avatar))}" alt=""><span><b>${esc(p.name)}</b>: ${esc(p.text.slice(0,90))}</span></li>`).join(""):`<li><img src="assets/stickers/melody.png" alt=""><span>No community posts yet — visit <a href="#community">Community</a> to post!</span></li>`;
  }catch{}
}
async function who(){me=(await (await fetch("/api/me")).json()).me;applyViewerTheme();if(me){connect();refreshFriendsPanel();refreshHomeWidgets()}else{setWsStatus("offline");renderFriendsPanel()}const c=$(".cal");return me}
function gate(){V().innerHTML=`<h2 class="t box">Come on in</h2><div class="in"><p>Log in or make a new page. Names are 3-16 letters, numbers, _ or -. Passwords need 8+ characters.</p><form id="auth-form"><div class="row"><input id="gn" name="username" placeholder="Your name" autocomplete="username" autocapitalize="none" spellcheck="false" minlength="3" maxlength="16" pattern="[A-Za-z0-9_-]{3,16}" required aria-label="User name"><input id="gp" name="password" type="password" placeholder="Password (8+)" autocomplete="new-password" autocapitalize="none" spellcheck="false" minlength="8" maxlength="128" required aria-label="Password"><button type="button" class="sm alt" id="gp-toggle" aria-label="Show password" aria-pressed="false">Show</button></div><div class="row"><button type="submit" id="gl">Log in</button><button type="submit" class="alt" id="gr" data-auth-action="register" formnovalidate>Create my page</button></div><p class="err" id="ge"></p></form></div>`;
 $("#gn").value="";
 $("#gp").value="";
 $("#gp").disabled=false;
 $("#gp").readOnly=false;
 $("#gp-toggle").onclick=()=>{
  const gp=$("#gp"),show=gp.type==="password";
  gp.type=show?"text":"password";
  gp.disabled=false;
  gp.readOnly=false;
  gp.focus();
  const toggle=$("#gp-toggle");
  toggle.textContent=show?"Hide":"Show";
  toggle.setAttribute("aria-label",show?"Hide password":"Show password");
  toggle.setAttribute("aria-pressed",String(show));
 };
 async function submitAuth(action){
  $("#ge").textContent="";
  const name=$("#gn").value.trim();
  const password=$("#gp").value;
  if(!/^[A-Za-z0-9_-]{3,16}$/.test(name)){
   $("#ge").textContent="Name: 3-16 letters, numbers, _ or -";
   $("#gn").focus();
   return;
  }
  if(password.length<8){
   $("#ge").textContent="Password needs 8+ characters";
   $("#gp").focus();
   return;
  }
  try{
   await api(action,"POST",{name,pass:password});
   await who();
   reroute();
  }catch(e){$("#ge").textContent=e.message}
 }
 $("#auth-form").onsubmit=e=>{e.preventDefault();submitAuth(e.submitter?.dataset.authAction==="register"?"register":"login")};
 $("#gn").onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();$("#gl").click()}};
 $("#gp").onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();$("#gl").click()}};
}
const hd=t=>`<h2 class="t box-hd">${t}</h2>`;
const ago=t=>new Date(t).toLocaleString("en",{month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"});
async function show(k,arg){activeView=k;activeArg=arg||"";if(k!=="messages")activeDmPeer=null;clearInterval(chessClockTick);await who();onMsg={};if(!me){return gate()}
 const m={"my-space":()=>profile(me.name),user:()=>profile(arg||me.name),community,friends,messages:()=>messages(arg),guestbook:()=>profile(me.name),customize,support:()=>support(),"game-plaza":()=>plaza(arg),gallery,diary,"gaming-profile":()=>gamingProfile(arg||me.name),achievements}[k];(m||(()=>V().innerHTML="<div class='in'>Page not found.</div>"))()}
function ownerThemeStyle(u){const built=HWMTheme.build(u.theme_color||u.color||"#2d76a8",u.theme_mode||"day");return Object.entries(built.vars).map(([k,v])=>`${k}:${v}`).join(";")}
async function profile(name){const u=await api("user/"+encodeURIComponent(name)),mine=u.id===me.id,tStyle=ownerThemeStyle(u);
 V().innerHTML=`<div style="${tStyle}">${hd(esc(u.name)+"'s page")}<div class="in profile-themed" style="${u.bg?`background:url(${A+esc(u.bg)}) center/cover`:""}"><div class="row card"><img class="av" src="${esc(avSrc(u.avatar))}" alt=""><div><b>${esc(u.name)}</b> ${u.developer?`<span class="chip badge-developer">Developer</span>`:""} ${u.supporter?`<span class="chip badge-supporter">${esc(u.supporter_tier||"Supporter")}</span>`:""} <span class="chip">${u.online?"online":"offline"}</span><p style="margin:0">${esc(u.bio)||"No bio yet."}</p></div></div>
 <div class="card"><b>Best scores</b> ${u.best.map(b=>esc(b.game)+": "+b.s).join(" | ")||"none yet"}</div>
 <div class="row">${mine?`<a class="btn" href="#customize" style="padding:4px 12px;text-decoration:none">Settings &amp; Customize</a>`:`<button id="fr">${{none:"Add friend",sent:"Request sent",received:"Accept request",friends:"Friends"}[u.friend]}</button><a href="#messages/${esc(u.name)}">Message</a><button class="sm alt" id="bl">Block</button><button class="sm alt" id="rp">Report</button>`}<a href="#gaming-profile/${esc(u.name)}">Gaming profile &amp; badges</a></div>
 <div class="card"><b>Guestbook</b><div class="row"><input id="gt" maxlength="200" placeholder="Leave a note" style="flex:1"><button id="gs">Sign</button></div>${u.guestbook.map(g=>`<div class="row"><img class="av" style="width:32px;height:32px" src="${esc(avSrc(g.avatar))}" alt=""><span><b>${esc(g.name)}</b> ${esc(g.text)} <small>${ago(g.ts)}</small></span></div>`).join("")||"<p>Nobody has signed yet.</p>"}</div></div></div>`;
 if(!mine){$("#fr").onclick=async()=>{await api("friends/"+encodeURIComponent(u.name),"POST");refreshFriendsPanel();profile(name)};$("#bl").onclick=async()=>{if(confirm("Block "+u.name+"?")){await api("block/"+encodeURIComponent(u.name),"POST");refreshFriendsPanel();location.hash="#community"}};$("#rp").onclick=async()=>{const r=prompt("What is wrong?");if(r){await api("report","POST",{target:"user:"+u.name,reason:r});note("Thanks, we got your report")}}}
 $("#gs").onclick=async()=>{await api("guestbook/"+encodeURIComponent(u.name),"POST",{text:$("#gt").value});profile(name)}}
async function support(){
 const s=await api("support");
 const inviteUrl=location.origin+"/#my-space";
 V().innerHTML=hd("Support Here We Meet")+`<div class="in">
 <div class="card support-card"><b>Support the project</b><p>Help keep Here We Meet online and fund new games, stickers, and community features.</p><div class="row"><a class="btn" href="${esc(s.kofiUrl)}" target="_blank" rel="noopener noreferrer">Support on Ko-fi</a><button type="button" class="alt" id="copy-kofi">Copy Ko-fi link</button></div></div>
 <div class="card"><b>${s.supporter?"Your supporter status":"Become a supporter"}</b><p>${s.supporter?`Active ${esc(s.tier||"Supporter")} membership. You have the Supporter badge on your profile.`:"Verified supporters receive a profile badge and appear in the supporter community section."}</p><p class="note">For automatic badge activation, put <b>HWM:${esc(s.username)}</b> in the Ko-fi payment message.</p></div>
 ${s.developer?`<div class="card"><b>Developer badge</b><p>This account is marked as a project developer.</p><span class="chip badge-developer">Developer</span></div>`:""}
 <div class="card"><b>Share Here We Meet</b><p>Copy a direct link to invite friends to create or open their page.</p><div class="row"><input id="invite-url" value="${esc(inviteUrl)}" readonly aria-label="Invite link"><button type="button" id="copy-invite">Copy invite link</button></div></div>
 </div>`;
 const copy=async(id,text)=>{
  try{await navigator.clipboard.writeText(text);note("Link copied")}
  catch{const el=$(id);el?.select();const ok=document.execCommand&&document.execCommand("copy");note(ok?"Link copied":"Copy the selected link",!ok)}
 };
 $("#copy-kofi").onclick=()=>copy("#copy-kofi",s.kofiUrl);
 $("#copy-invite").onclick=()=>copy("#invite-url",inviteUrl);
}
async function community(){const [ps,us]=await Promise.all([api("posts"),api("users")]);
 V().innerHTML=hd("Community")+`<div class="in"><div class="card"><b>Support the community</b><div class="row"><a href="#support">Supporter badge &amp; Ko-fi</a><a href="#support">Share an invite or project link</a></div></div><div class="row"><input id="pt" maxlength="500" placeholder="What's up?"><button id="pp">Post</button></div>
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
async function syncActiveDm(to){
 if(!to||!$("#mb"))return;
 try{
  const r=await fetch("/api/messages/"+encodeURIComponent(to));
  if(!r.ok)return;
  const hist=await r.json();
  for(const m of hist){
   if(m.id&&renderedDmIds.has(m.id))continue;
   if(m.id)renderedDmIds.add(m.id);
   $("#mb")?.insertAdjacentHTML("beforeend",`<div class="row" data-mid="${m.id||""}" style="justify-content:${m.mine?"flex-end":"flex-start"}"><img class="av" style="width:28px;height:28px" src="${esc(avSrc(m.avatar||(m.mine?me.avatar:"")))}" alt=""><span class="card" style="margin:0">${esc(m.text)}</span></div>`);
  }
  if($("#mb"))$("#mb").scrollTop=1e9;
 }catch{}
}
async function messages(to){
 activeDmPeer=to||null;renderedDmIds=new Set();
 const [inbox,frData]=await Promise.all([api("inbox"),api("friends")]);
 const fr=frData.friends||[];
 const buildTabs=(curInbox)=>{
  const map=new Map();
  for(const f of fr)map.set(f.name.toLowerCase(),{name:f.name,online:f.online,unread:0});
  for(const i of curInbox){const k=i.name.toLowerCase(),cur=map.get(k)||{name:i.name,online:false,unread:0};cur.unread=i.unread;map.set(k,cur)}
  if(to&&!map.has(to.toLowerCase()))map.set(to.toLowerCase(),{name:to,online:false,unread:0});
  return [...map.values()].map(c=>`<a class="dm-pill${eqName(c.name,to)?" active":""}" href="#messages/${esc(c.name)}">${c.online?'<span class="fp-dot on" title="Online"></span>':""}${esc(c.name)}${c.unread&&!eqName(c.name,to)?`<span class="dm-badge">${c.unread} new</span>`:""}</a>`).join("")||"<span class='note'>No friends or conversations yet. Visit someone's profile and click Message!</span>";
 };
 V().innerHTML=hd("Messages")+`<div class="in"><div class="dm-tabs" id="dm-tabs">${buildTabs(inbox)}</div><div id="ml"></div></div>`;
 onMsg.dm=async m=>{
  const peer=m.peer||m.from;
  if(to&&eqName(peer,to)&&$("#mb")){
   if(m.cid)$(`#mb [data-cid="${m.cid}"]`)?.remove();
   if(!m.id||!renderedDmIds.has(m.id)){
    if(m.id)renderedDmIds.add(m.id);
    const av=m.avatar||(m.mine?me.avatar:fr.find(x=>eqName(x.name,to))?.avatar);
    $("#mb").insertAdjacentHTML("beforeend",`<div class="row" data-mid="${m.id||""}" style="justify-content:${m.mine?"flex-end":"flex-start"}"><img class="av" style="width:28px;height:28px" src="${esc(avSrc(av))}" alt=""><span class="card" style="margin:0">${esc(m.text)}</span></div>`);
    $("#mb").scrollTop=1e9;
   }
  }else if(!m.mine){
   try{const nextInbox=await fetch("/api/inbox").then(r=>r.ok?r.json():[]);if($("#dm-tabs"))$("#dm-tabs").innerHTML=buildTabs(nextInbox)}catch{}
  }
 };
 if(!to){$("#ml").innerHTML=`<div class="card"><p class="note" style="margin:0">Pick a friend or conversation above to read history and chat in real time.</p></div>`;return}
 let hist=[];
 try{
  const r=await fetch("/api/messages/"+encodeURIComponent(to));
  const j=await r.json();
  if(!r.ok)throw new Error(j.error||"Cannot open conversation");
  hist=j;
 }catch(e){
  $("#ml").innerHTML=`<div class="card err">${esc(e.message)}</div>`;return;
 }
 hist.forEach(m=>m.id&&renderedDmIds.add(m.id));
 const peerAv=fr.find(x=>eqName(x.name,to))?.avatar||hist.find(x=>!x.mine)?.avatar;
 const line=m=>`<div class="row" data-mid="${m.id||""}" style="justify-content:${m.mine?"flex-end":"flex-start"}"><img class="av" style="width:28px;height:28px" src="${esc(avSrc(m.avatar||(m.mine?me.avatar:peerAv)))}" alt=""><span class="card" style="margin:0">${esc(m.text)}</span></div>`;
 const pendingHtml=dmQueue.filter(q=>eqName(q.to,to)).map(q=>`<div class="row" data-cid="${esc(q.cid)}" style="justify-content:flex-end;opacity:.7"><img class="av" style="width:28px;height:28px" src="${esc(avSrc(me.avatar))}" alt=""><span class="card" style="margin:0">${esc(q.text)} <small class="chip">queued</small></span></div>`).join("");
 $("#ml").innerHTML=`<h3>${esc(to)} <small class="chip" id="dm-conn"></small></h3><div id="mb" style="max-height:300px;overflow:auto">${hist.map(line).join("")||"<p class='note' style='padding:8px'>No messages yet. Say hello!</p>"}${pendingHtml}</div><form id="dm-form" class="row"><input id="mt" type="text" maxlength="500" style="flex:1" placeholder="Write a message to ${esc(to)}..." autocomplete="off"><button type="submit" id="ms">Send</button></form>`;
 $("#mb").scrollTop=1e9;
 setWsStatus(wsState);
 if($("#dm-tabs")&&inbox.some(i=>eqName(i.name,to))){$("#dm-tabs").innerHTML=buildTabs(inbox.filter(i=>!eqName(i.name,to)))}
 const go=()=>{
  const inp=$("#mt"),t=inp.value.trim();
  if(!t)return note("Write a message first",1);
  if(t.length>500)return note("Message is too long (max 500 characters)",1);
  const cid=String(Date.now())+Math.random().toString(16).slice(2,6);
  const wasOpen=ws&&ws.readyState===1;
  if(send({t:"dm",to,text:t,cid})){
   inp.value="";
   if(!wasOpen&&$("#mb")){
    $("#mb").insertAdjacentHTML("beforeend",`<div class="row" data-cid="${esc(cid)}" style="justify-content:flex-end;opacity:.7"><img class="av" style="width:28px;height:28px" src="${esc(avSrc(me.avatar))}" alt=""><span class="card" style="margin:0">${esc(t)} <small class="chip">queued</small></span></div>`);
    $("#mb").scrollTop=1e9;
   }
  }
 };
 $("#dm-form").addEventListener("submit",e=>{e.preventDefault();go()});
}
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
   if(built)$("#wcag-info").textContent=`WCAG AA Pass - Text ${built.textContrast}:1 · Accent ${built.accentContrast}:1`;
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
function renderPublicRooms(){
 const box=$("#pub-rooms");if(!box)return;
 if(!roomsLoaded&&!roomsError){box.innerHTML=`<p class="note">Loading active public rooms...</p>`;return}
 if(roomsError){box.innerHTML=`<div class="card err">${esc(roomsError)} <button type="button" class="sm" id="retry-rooms">Retry</button></div>`;$("#retry-rooms")?.addEventListener("click",loadPublicRooms);return}
 if(!liveRooms.length){box.innerHTML=`<p class="note">No active public rooms right now — choose a game from the Game Catalog above to host one!</p>`;return}
 box.innerHTML=`<div class="room-list">${liveRooms.map(r=>{
  const gi=GAME_INFO[r.game]||{title:r.game};
  const names=r.players.map(p=>p.name).slice(0,4).map(esc).join(", ")+(r.players.length>4?"…":"");
  return `<div class="room-card"><div><b>${esc(r.name)}</b> <span class="chip">${esc(gi.title)}</span> <span class="chip">${r.started?"In progress":"Waiting"}</span><div class="note">${r.players.length} playing${names?` (${names})`:""}</div></div><button type="button" class="sm" data-j="${esc(r.id)}">Join Room</button></div>`;
 }).join("")}</div>`;
 box.querySelectorAll("[data-j]").forEach(b=>b.onclick=()=>send({t:"join",id:b.dataset.j}));
}
async function loadPublicRooms(){
 roomsError="";if(!roomsLoaded)renderPublicRooms();
 try{
  const res=await fetch("/api/rooms");
  if(!res.ok)throw new Error("Could not load active rooms");
  liveRooms=await res.json();roomsLoaded=true;renderPublicRooms();refreshHomeRoomsList();
 }catch(e){
  roomsError=e.message||"Failed to load public rooms";renderPublicRooms();
 }
}
async function plaza(arg){
 if(arg&&GAME_INFO[arg])selectedGame=arg;
 if(room&&(!arg||arg===room.game)){
  if(ws&&ws.readyState===1)send({t:"join",id:room.id});
  return inRoom();
 }
 V().innerHTML=hd("Game Plaza")+`<div class="in">
  ${room?`<div class="card row" style="justify-content:space-between"><span>Currently in room <b>${esc(room.name)}</b> (${esc(GAME_INFO[room.game]?.title||room.game)})</span><span class="row" style="margin:0"><button type="button" class="sm" id="ret-room">Return to Room</button><button type="button" class="sm alt" id="lv-cur">Leave Room</button></span></div>`:""}
  <div><b>Game Catalog</b> <span class="note">Click any game to launch a new room</span>
   <div class="catalog" id="cat-grid">${Object.entries(GAME_INFO).map(([id,g])=>`<button type="button" class="cat-card${selectedGame===id?" sel":""}" data-game="${id}" aria-pressed="${selectedGame===id}"><img src="${esc(g.img)}" alt="" style="${g.bg?`object-fit:contain;padding:8px;background:${g.bg}`:""}"><b>${esc(g.title)}</b><small>${esc(g.players)}</small></button>`).join("")}</div>
  </div>
  <div class="card" id="game-guide" style="text-align:left"><b>How to play ${esc(GAME_INFO[selectedGame]?.title||"this game")}</b><ol id="game-guide-list" style="margin:8px 0 0;padding-inline-start:24px">${(GAME_GUIDES[selectedGame]||["Choose a room option, follow the on-screen actions, and share the room with friends."]).map(line=>`<li>${esc(line)}</li>`).join("")}</ol></div>
  <div class="card" id="launch-box"></div>
  <div class="card"><b>Join Private Room by Code</b><div class="row"><input id="jc" maxlength="12" placeholder="Room code (12 characters)" autocomplete="off"><input id="jpw" type="password" maxlength="64" placeholder="Optional room password" autocomplete="current-password"><button type="button" id="jb" class="alt">Join with Code</button></div></div>
  <div class="card"><div class="row" style="margin:0 0 6px;justify-content:space-between"><b>Active Public Rooms</b><button type="button" class="sm alt" id="ref-rooms">Refresh</button></div><div id="pub-rooms"></div></div>
 </div>`;
 const renderLaunch=()=>{
  const g=GAME_INFO[selectedGame]||GAME_INFO.chess;
  $("#launch-box").innerHTML=`<div class="row" style="margin:0 0 6px;justify-content:space-between"><b>Host ${esc(g.title)}</b><span class="chip">${esc(g.players)}</span></div><p class="note" style="margin:0 0 8px">${esc(g.desc)}</p><div class="row"><input id="rn" maxlength="24" placeholder="${esc(me.name+"'s "+g.title)}" style="flex:1"><label><input type="checkbox" id="rp" checked> Public room</label><input id="rpw" type="password" maxlength="64" placeholder="Optional room password" style="display:none;width:180px"><button type="button" id="rc">Create ${esc(g.title)}</button></div>`;
  $("#rp").onchange=()=>{$("#rpw").style.display=$("#rp").checked?"none":"inline-block"};
  const goCreate=()=>send({t:"create",name:$("#rn").value,game:selectedGame,pub:$("#rp").checked,password:$("#rp").checked?"":$("#rpw").value});
  $("#rc").onclick=goCreate;$("#rn").onkeydown=e=>e.key==="Enter"&&goCreate();$("#rpw").onkeydown=e=>e.key==="Enter"&&goCreate();
 };
 renderLaunch();renderPublicRooms();loadPublicRooms();
 $("#cat-grid").onclick=e=>{
  const c=e.target.closest("[data-game]");if(!c)return;
  selectedGame=c.dataset.game;
  $("#cat-grid").querySelectorAll(".cat-card").forEach(b=>{const on=b.dataset.game===selectedGame;b.classList.toggle("sel",on);b.setAttribute("aria-pressed",String(on))});
  const guideTitle=$("#game-guide").querySelector("b");
  if(guideTitle)guideTitle.textContent="How to play "+(GAME_INFO[selectedGame]?.title||"this game");
  const guideList=$("#game-guide-list");
  if(guideList)guideList.innerHTML=(GAME_GUIDES[selectedGame]||["Choose a room option, follow the on-screen actions, and share the room with friends."]).map(line=>`<li>${esc(line)}</li>`).join("");
  renderLaunch();
 };
 $("#ret-room")?.addEventListener("click",()=>inRoom());
 $("#lv-cur")?.addEventListener("click",()=>{send({t:"leave"});room=null;gs=null;chat=[];renderFriendsPanel();plaza(selectedGame)});
 $("#ref-rooms").onclick=loadPublicRooms;
 $("#jb").onclick=()=>send({t:"join",id:$("#jc").value,password:$("#jpw").value});
 $("#jc").onkeydown=e=>e.key==="Enter"&&$("#jb").click();
 $("#jpw").onkeydown=e=>e.key==="Enter"&&$("#jb").click();
}
function syncInRoomView(resetChat=false){
 if(!room||!$("#inroom-wrap"))return;
 const pl=$("#pl"),rmHd=$("#rm-hd"),minNeed=(room.game==="chess"||room.game==="strawberry-seasons")&&room.players.length<2&&!gs;
 if(rmHd)rmHd.innerHTML=`${esc(room.name)} · ${esc(GAME_INFO[room.game]?.title||room.game)} · <span class="chip">Code: ${esc(room.id)}</span> <span class="chip">${room.pub?"Public":"Private"}</span>`;
 if(pl)pl.innerHTML=room.players.map(p=>`<span class="card row" style="margin:0"><img class="av" style="width:32px;height:32px" src="${esc(avSrc(p.avatar))}" alt="">${esc(p.name)}${p.id===room.host?" (host)":""}${p.ready?" - ready":""}${p.online===false?" (offline)":""}</span>`).join("");
 const hint=$("#room-wait");if(hint)hint.textContent=minNeed?"Waiting for at least 2 players to join before starting...":"";
 const clEl=$("#cl");
 if(clEl){
  if(resetChat){clEl.innerHTML="";renderedChatIds.clear()}
  for(const c of chat){
   if(c.id&&renderedChatIds.has(c.id))continue;
   if(c.id)renderedChatIds.add(c.id);
   clEl.insertAdjacentHTML("beforeend",`<div class="row" data-rcid="${esc(c.id||"")}" style="margin:3px 0"><img class="av" style="width:24px;height:24px" src="${esc(avSrc(c.avatar))}" alt=""><span><b>${esc(c.name)}</b> ${esc(c.text)}</span></div>`);
   clEl.scrollTop=1e9;
  }
 }
 const stBtn=$("#st");if(stBtn)stBtn.disabled=room.host!==me.id||minNeed;
 if(gs)begin();
 else if($("#gm")&&$("#gm").dataset.gameStarted==="1")renderPreStart();
}
let preStartImg="";
function renderPreStart(man){
 const gm=$("#gm");if(!gm||gs||!room)return;
 gm.dataset.gameStarted="0";
 const pick=man?(room.game==="jigsaw"?[...man.jigsaw,...man.games]:room.game==="coloring"?man.coloring:room.game==="difference"?man["spot-difference"]:[]):[];
 if(pick.length&&!pick.includes(preStartImg))preStartImg=pick[0];
 const gInfo=GAME_INFO[room.game]||{title:room.game};
 gm.innerHTML=room.game==="chess"?`<div class="card"><b>Chess Room settings</b><p class="note">2 players play (White &amp; Black), extra members join as spectators.</p><div class="row"><label>Clock <select id="ch-clock"><option value="0">Off</option><option value="300">5 minutes</option><option value="600">10 minutes</option></select></label></div></div>`:room.game==="strawberry-seasons"?`<div class="card"><b>Strawberry Seasons settings</b><p class="note">2-4 players pick a character and race through Spring, Summer, Autumn, and Winter.</p><div class="row" style="align-items:center"><div id="ss-char-preview" style="width:132px;height:132px;border:2px solid var(--border);border-radius:12px;background:var(--accent-soft);display:flex;align-items:center;justify-content:center"></div><div style="display:flex;flex-direction:column;gap:8px"><label>Character <select id="ss-char"><option value="hello-kitty">Hello Kitty</option><option value="my-melody">My Melody</option><option value="keroppi">Keroppi</option><option value="tuxedo-sam">Tuxedo Sam</option></select></label><label>Turn timer <select id="ss-tsec"><option value="20">20s</option><option value="30" selected>30s</option><option value="45">45s</option></select></label></div></div></div>`:["memory","crossword","quiz"].includes(room.game)?`<div class="card"><b>${esc(gInfo.title)}</b><p class="note" style="margin:4px 0 0">${esc(gInfo.desc)}</p></div>`:`<div class="card"><b>Pick a picture for ${esc(gInfo.title)}</b>${pick.length?`<div class="thumbs" id="pk">${pick.map(p=>`<img src="${A+p}" data-v="${p}" class="${preStartImg===p?"sel":""}" alt="">`).join("")}</div>`:`<p class="note">Loading pictures...</p>`}${room.game==="jigsaw"?`<div class="row">Pieces <select id="pz"><option value="4,3">12</option><option value="6,4">24</option><option value="8,6">48</option><option value="10,10">100</option></select></div>`:""}</div>`;
 if(room.game==="strawberry-seasons"&&$("#ss-char")){
  let disposePreview=null;
  const updatePreview=()=>{if(disposePreview)disposePreview();if(window.HWM3DCharacters)disposePreview=window.HWM3DCharacters.mountCharacterPreview($("#ss-char-preview"),$("#ss-char").value)};
  updatePreview();
   send({t:"character",character:$("#ss-char").value});
  $("#ss-char").addEventListener("change",e=>{updatePreview();send({t:"character",character:e.target.value})});
 }
 if($("#pk"))$("#pk").onclick=e=>{if(e.target.dataset.v){preStartImg=e.target.dataset.v;[...$("#pk").children].forEach(c=>c.classList.toggle("sel",c===e.target))}};
}
function inRoom(){
 if(!room)return plaza(selectedGame);
 preStartImg="";
 V().innerHTML=`<h2 class="t box-hd" id="rm-hd">${esc(room.name)} · ${esc(GAME_INFO[room.game]?.title||room.game)} · <span class="chip">Code: ${esc(room.id)}</span></h2><div class="in" id="inroom-wrap"><div class="row" id="pl"></div><p class="note" id="room-wait" style="margin:0 0 6px"></p><div class="row"><button type="button" id="rd" class="alt">Ready</button><button type="button" id="st">Start Game</button><button type="button" id="lv" class="sm alt">Leave</button><input id="inv" placeholder="Friend's name" style="width:120px"><button type="button" id="ib" class="sm">Invite</button></div><div id="gm"></div>
 <div class="card"><div class="row" style="margin:0 0 4px;justify-content:space-between"><b>Room chat</b><small class="chip" id="room-conn"></small></div><div id="cl" style="max-height:140px;overflow:auto"></div><form id="room-chat-form" class="row" style="margin:0"><input id="ct" type="text" maxlength="200" style="flex:1" placeholder="Room chat" autocomplete="off"><button type="submit" id="cs" class="sm">Send</button></form></div></div>`;
 setWsStatus(wsState);renderFriendsPanel();
 renderedChatIds=new Set();$("#cl").innerHTML="";
 chat.forEach(c=>{if(c.id)renderedChatIds.add(c.id);$("#cl").insertAdjacentHTML("beforeend",`<div class="row" data-rcid="${esc(c.id||"")}" style="margin:3px 0"><img class="av" style="width:24px;height:24px" src="${esc(avSrc(c.avatar))}" alt=""><span><b>${esc(c.name)}</b> ${esc(c.text)}</span></div>`)});
 $("#cl").scrollTop=1e9;
 onMsg={
  room:()=>{syncInRoomView()},
  chat:m=>{
   const clEl=$("#cl");if(!clEl)return;
   if(m.id&&clEl.querySelector(`[data-rcid="${m.id}"]`))return;
   if(m.id)renderedChatIds.add(m.id);
   clEl.insertAdjacentHTML("beforeend",`<div class="row" data-rcid="${esc(m.id||"")}" style="margin:3px 0"><img class="av" style="width:24px;height:24px" src="${esc(avSrc(m.avatar))}" alt=""><span><b>${esc(m.name)}</b> ${esc(m.text)}</span></div>`);
   clEl.scrollTop=1e9;
  },
  start:()=>{begin()},
  "game-update":()=>{begin()},
  err:()=>{}
 };
 $("#rd").onclick=e=>{e.target.dataset.on=e.target.dataset.on?"":"1";send({t:"ready",v:!!e.target.dataset.on})};
 $("#lv").onclick=()=>{send({t:"leave"});room=null;gs=null;chat=[];renderedChatIds=new Set();renderFriendsPanel();plaza(selectedGame)};
 $("#ib").onclick=()=>{const to=$("#inv").value.trim();if(!to)return note("Enter a friend's username first",1);if(send({t:"invite",to})){note("Invite sent");$("#inv").value=""}};
 const sc=()=>{const t=$("#ct").value.trim();if(!t)return note("Write a message first",1);if(t.length>200)return note("Message is too long (max 200 characters)",1);if(send({t:"chat",text:t}))$("#ct").value=""};
 $("#room-chat-form").addEventListener("submit",e=>{e.preventDefault();sc()});
 $("#st").onclick=()=>{if(room.host!==me.id)return note("Only the host can start",1);const [c,r]=($("#pz")?.value||"4,3").split(",").map(Number);const clock=+($("#ch-clock")?.value||0);const turnSec=+($("#ss-tsec")?.value||30);send({t:"start",img:preStartImg,cols:c,rows:r,clock,turnSec})};
 syncInRoomView();
 if(!gs){renderPreStart(null);MAN.then(man=>{if(room&&!gs&&$("#gm"))renderPreStart(man)})}
}
function begin(){if(!$("#gm"))return;$("#gm").innerHTML="";$("#gm").dataset.gameStarted=gs?"1":"0";({"strawberry-seasons":()=>HWMStrawberrySeasons.render({gs,me,room,send,esc}),jigsaw,coloring,memory,difference,crossword,quiz,chess}[room.game]||(()=>{$("#gm").textContent="Unknown game"}))()}
function jigsaw(){const s=gs;let b=null,els=[];
 onMsg.move=m=>{if(!b||!els[m.i])return;const p=s.pieces[m.i];Object.assign(p,{x:m.x,y:m.y,done:m.done,by:m.by});const W=b.clientWidth,H=b.clientHeight,pw=W/s.cols,ph=H/s.rows;const el=els[m.i];el.style.left=p.x*W-pw/2+"px";el.style.top=p.y*H-ph/2+"px";el.classList.toggle("d",!!p.done);el.title=p.by?"Placed by "+p.by:"";el.style.zIndex=p.done?1:5;$("#pg").textContent=s.pieces.filter(x=>x.done).length+" / "+s.pieces.length+" placed";if(m.win){s.win=true;if($("#jg-win"))$("#jg-win").hidden=false;note("Puzzle complete! Scores saved.")}};
 const im=new Image();im.src=A+s.img;
 const initBoard=()=>{
  const boxW=$("#gm").clientWidth;const W=Math.max(240,Math.min(640,(boxW>24?boxW:600)-8)),H=Math.round(W*im.height/im.width),pw=W/s.cols,ph=H/s.rows;
  $("#gm").innerHTML=`<div class="row"><b id="tm">0:00</b><span id="pg"></span><img src="${A+esc(s.img)}" alt="Reference" style="height:70px;border:2px solid var(--line)"></div><div class="card" id="jg-win" ${(s.win||s.pieces.every(p=>p.done))?"":"hidden"}><b>Puzzle complete! Scores saved.</b></div><div id="board" style="width:${W}px;height:${H}px"></div>`;b=$("#board");els=[];
  const upd=()=>{$("#pg").textContent=s.pieces.filter(p=>p.done).length+" / "+s.pieces.length+" placed"};
  const place=(e,p)=>{e.style.left=p.x*W-pw/2+"px";e.style.top=p.y*H-ph/2+"px";e.classList.toggle("d",!!p.done);e.title=p.by?"Placed by "+p.by:"";e.style.zIndex=p.done?1:5};
  s.pieces.forEach((p,i)=>{const e=document.createElement("div");e.className="pc";e.style.cssText+=`width:${pw}px;height:${ph}px;background:url(${A+s.img}) ${-(i%s.cols)*pw}px ${-Math.floor(i/s.cols)*ph}px/${W}px ${H}px`;place(e,p);b.append(e);els.push(e);
   e.onpointerdown=ev=>{if(p.done||s.win)return;e.setPointerCapture(ev.pointerId);let last=0;const mv=x=>{const r=b.getBoundingClientRect();p.x=Math.min(1,Math.max(0,(x.clientX-r.left)/W));p.y=Math.min(1,Math.max(0,(x.clientY-r.top)/H));place(e,p);if(Date.now()-last>50){last=Date.now();send({t:"move",i,x:p.x,y:p.y})}};
    const up=()=>{e.removeEventListener("pointermove",mv);e.removeEventListener("pointerup",up);send({t:"move",i,x:p.x,y:p.y,drop:1})};e.addEventListener("pointermove",mv);e.addEventListener("pointerup",up)}});upd();
  const tt=setInterval(()=>{if(!$("#tm")||s.win)return clearInterval(tt);const d=Math.floor((Date.now()-s.t0)/1000);$("#tm").textContent=Math.floor(d/60)+":"+String(d%60).padStart(2,"0")},500);
 };
 im.onload=initBoard;if(im.complete&&im.naturalWidth>0)initBoard();
}
function coloring(){const s=gs;$("#gm").innerHTML=`<div class="row"><input type="color" id="cp" value="#f4679f"><input type="range" id="bw" min="2" max="40" value="8"><button type="button" class="sm alt" id="er">Eraser</button><button type="button" class="sm" id="dl">Download</button>${room.host===me.id&&!s.finished?`<button type="button" class="sm" id="col-fin">Finish &amp; Save Score</button>`:""}</div>${s.finished?`<div class="card"><b>Coloring session finished &amp; scores saved!</b></div>`:""}<div id="board" style="position:relative;width:min(640px,100%)"><img id="bi" src="${A+esc(s.img)}" alt="" style="width:100%"><canvas id="cv" style="position:absolute;inset:0;width:100%;height:100%;mix-blend-mode:multiply"></canvas></div>`;
 const bi=$("#bi"),cv=$("#cv");let col="#f4679f",erase=false,cur=null;
 function draw(st){if(!cv.width)return;const c=cv.getContext("2d");c.strokeStyle=st.c;c.lineWidth=st.w;c.lineCap=c.lineJoin="round";c.beginPath();for(let i=0;i<st.p.length;i+=2)i?c.lineTo(st.p[i]*cv.width,st.p[i+1]*cv.height):c.moveTo(st.p[i]*cv.width,st.p[i+1]*cv.height);if(st.p.length===2)c.lineTo(st.p[0]*cv.width+.1,st.p[1]*cv.height);c.stroke()}
 const initCanvas=()=>{if(!bi.naturalWidth)return;cv.width=bi.naturalWidth;cv.height=bi.naturalHeight;s.strokes.forEach(draw)};
 bi.onload=initCanvas;if(bi.complete&&bi.naturalWidth>0)initCanvas();
 $("#cp").oninput=e=>{col=e.target.value;erase=false};$("#er").onclick=()=>erase=true;
 $("#col-fin")?.addEventListener("click",()=>send({t:"game-action",action:"finish"}));
 const pt=e=>{const r=cv.getBoundingClientRect();return[+((e.clientX-r.left)/r.width).toFixed(4),+((e.clientY-r.top)/r.height).toFixed(4)]};
 cv.onpointerdown=e=>{if(s.finished)return;cv.setPointerCapture(e.pointerId);cur={c:erase?"#ffffff":col,w:+$("#bw").value*(cv.width||640)/640,p:pt(e)};draw(cur)};
 cv.onpointermove=e=>{if(!cur)return;cur.p.push(...pt(e));draw({...cur,p:cur.p.slice(-4)})};
 cv.onpointerup=()=>{if(!cur)return;if(cur.p.length>180)cur.p=cur.p.filter((_,i)=>i%4<2);send({t:"stroke",c:cur.c,w:cur.w,p:cur.p});s.strokes.push(cur);cur=null};
 onMsg.stroke=m=>{s.strokes.push(m.s);draw(m.s);note(m.s.n+" is coloring")};
 $("#dl").onclick=()=>{const o=document.createElement("canvas");o.width=cv.width;o.height=cv.height;const c=o.getContext("2d");c.fillStyle="#fff";c.fillRect(0,0,o.width,o.height);c.drawImage(cv,0,0);c.globalCompositeOperation="multiply";c.drawImage(bi,0,0);const a=document.createElement("a");a.download="hwm-coloring.png";a.href=o.toDataURL();a.click()}}
const MEM_STICKERS=[
 {src:"stickers/melody.png",label:"My Melody"},
 {src:"stickers/keroppi.png",label:"Keroppi"},
 {src:"stickers/tuxedosam.png",label:"Tuxedosam"},
 {src:"stickers/kitty-strawberry.png",label:"Kitty Strawberry"},
 {src:"stickers/pompompurin.png",label:"Pompompurin"},
 {src:"stickers/chococat.png",label:"Chococat"},
 {src:"stickers/kuromi.png",label:"Kuromi"},
 {src:"stickers/cinnamoroll.png",label:"Cinnamoroll"}
];
function memory(){const s=gs;$("#gm").innerHTML=`<div class="row"><b>Memory Match</b><span>Matched: ${s.matched.length}/8</span></div>${s.finished?`<div class="card"><b>Memory complete!</b> ${Object.entries(s.scores).map(x=>esc(x[0])+": "+x[1]+" pts").join(" · ")}</div>`:""}<div class="plaza" id="memory-board" style="grid-template-columns:repeat(4,minmax(48px,1fr))">${s.cards.map((c,i)=>{const up=c.face||s.matched.includes(c.pair),ms=MEM_STICKERS[c.pair]||MEM_STICKERS[0];return `<button type="button" data-card="${i}" style="min-height:70px;display:flex;align-items:center;justify-content:center;padding:4px" ${up||s.finished?"disabled":""} aria-label="${up?ms.label:"Hidden card "+(i+1)}">${up?`<img src="${A+esc(ms.src)}" alt="${esc(ms.label)}" style="width:44px;height:44px;object-fit:contain">`:`<span style="font-weight:700;font-size:20px">?</span>`}</button>`}).join("")}</div><p>Scores: ${Object.entries(s.scores).map(x=>esc(x[0])+": "+x[1]).join(" · ")||"Find all 8 matching kawaii pairs!"}</p>`;
 V().querySelectorAll("[data-card]").forEach(b=>b.onclick=()=>send({t:"game-action",action:"flip",index:+b.dataset.card}));}
function difference(){const s=gs;$("#gm").innerHTML=`<div class="row"><b>Find the Difference</b><span>${s.found.length}/${s.spots.length} found</span></div>${s.finished?`<div class="card"><b>All 5 differences found!</b> Scores saved.</div>`:""}<p>Compare the two pictures and tap the five changes in the right picture.</p><div id="diff" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;max-width:760px"><div><b>Original</b><img src="${A+esc(s.img)}" style="width:100%;display:block" alt="Original picture"></div><div><b>Find them!</b><div style="position:relative;display:block"><img src="${A+esc(s.diffImg)}" style="width:100%;display:block" alt="Picture with differences">${s.spots.map((p,i)=>`<button type="button" data-spot="${i}" data-spot-x="${p[0]}" data-spot-y="${p[1]}" aria-label="Difference ${i+1}" style="position:absolute;left:${p[0]*100}%;top:${p[1]*100}%;width:36px;height:36px;border-radius:50%;transform:translate(-50%,-50%);opacity:${s.found.includes(i)?1:.01};background:#ff5fa5;border:2px solid white;color:#fff;font-weight:700">${s.found.includes(i)?"Found":""}</button>`).join("")}</div></div></div><p>Scores: ${Object.entries(s.scores).map(x=>esc(x[0])+": "+x[1]).join(" · ")||"0"}</p>`;
 V().querySelectorAll("[data-spot]").forEach(b=>b.onclick=()=>send({t:"game-action",action:"spot",x:Number(b.dataset.spotX),y:Number(b.dataset.spotY)}));}
function crossword(){const s=gs,words=["CAR","TEA","CAT","ATE"],coords=[[0,0,"a"],[2,0,"a"],[0,0,"d"],[0,1,"d"]],cells=Array.from({length:3},()=>Array(3).fill(""));
 s.solved.forEach(i=>{const [r,c,d]=coords[i];[...words[i]].forEach((ch,n)=>{cells[r+(d==="d"?n:0)][c+(d==="a"?n:0)]=ch})});
 $("#gm").innerHTML=`<b>Crossword Puzzle</b>${s.finished?`<div class="card"><b>Crossword complete!</b> ${Object.entries(s.scores).map(x=>esc(x[0])+": "+x[1]+" pts").join(" · ")}</div>`:""}<p>Fill the clues and check each word. The shared grid fills as words are solved.</p><table style="border-collapse:collapse;margin:10px auto">${cells.map((row,r)=>`<tr>${row.map((ch,c)=>`<td style="width:42px;height:42px;text-align:center;border:2px solid #8b5573;background:${s.grid[r][c]==="#"?"#6b4960":"#fff"};color:#193045;font-size:20px;font-weight:bold">${s.grid[r][c]==="#"?"":ch||"_"}</td>`).join("")}</tr>`).join("")}</table>${s.answers.map((x,i)=>`<div class="card"><label>${i+1}. ${esc(x.clue)} ${s.solved.includes(i)?"[Solved]":""}<div class="row"><input data-word="${i}" maxlength="${x.length}" ${s.solved.includes(i)?"disabled":""} placeholder="${x.length} letters"><button type="button" data-submit="${i}" ${s.solved.includes(i)?"disabled":""}>Check</button></div></label></div>`).join("")}<p>Score: ${Object.entries(s.scores).map(x=>esc(x[0])+": "+x[1]).join(" · ")||"0"}</p>`;
 V().querySelectorAll("[data-submit]").forEach(b=>{const go=()=>send({t:"game-action",action:"word",index:+b.dataset.submit,value:V().querySelector(`[data-word="${b.dataset.submit}"]`).value});b.onclick=go;V().querySelector(`[data-word="${b.dataset.submit}"]`).onkeydown=e=>e.key==="Enter"&&go()});}
function quiz(){const s=gs,q=s.questions[s.round];if(s.finished||!q){$("#gm").innerHTML=`<div class="card"><h3>Quiz complete!</h3><p>${Object.entries(s.scores).map(x=>esc(x[0])+": "+x[1]+" points").join(" · ")||"Thanks for playing!"}</p></div>`;return}
 const myPick=(s.picks||{})[me.id];
 $("#gm").innerHTML=`<div class="row"><b>Quiz Room · Question ${s.round+1}/${s.questions.length}</b>${myPick!==undefined?`<span class="chip">Answer submitted — waiting for round...</span>`:""}</div><div class="card"><h3>${esc(q.q)}</h3>${q.a.map((x,i)=>`<button type="button" data-answer="${i}" class="${myPick===i?"":"alt"}" ${myPick!==undefined?"disabled":""} style="display:block;width:100%;margin:8px 0">${esc(x)}</button>`).join("")}</div><p>Scores: ${Object.entries(s.scores).map(x=>esc(x[0])+": "+x[1]).join(" · ")||"0"}</p>`;
 V().querySelectorAll("[data-answer]").forEach(b=>b.onclick=()=>{V().querySelectorAll("[data-answer]").forEach(x=>x.disabled=true);send({t:"game-action",action:"answer",answer:+b.dataset.answer})});}
async function gamingProfile(name){const d=await api("gaming-profile/"+encodeURIComponent(name));V().innerHTML=hd(esc(d.user.name)+" · Gaming Profile")+`<div class="in"><div class="row"><img class="av" src="${esc(avSrc(d.user.avatar))}"><b>${esc(d.user.name)}</b></div><h3>Best scores</h3>${d.scores.map(x=>`<div class="card">${esc(x.game)} · best ${x.best} · played ${x.played}</div>`).join("")||"<p>No games played yet.</p>"}<h3>Achievements</h3><div class="people">${d.allAchievements.map(x=>`<div class="card"><span class="chip">${x.earned?"Earned":"Locked"}</span> <b>${esc(x.title)}</b><p>${esc(x.desc)}</p></div>`).join("")}</div><h3>Recently played</h3>${d.recent.map(x=>`<div class="row">${esc(x.game)} · ${x.score} pts · ${ago(x.ts)}</div>`).join("")}</div>`}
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
   <span>White: <b>${esc(s.whiteName)}</b> ${s.clockSec>0?`<span class="chip" id="clk-w">${fmtClock(cl.w)}</span>`:""}</span>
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
   <span>Black: <b>${esc(s.blackName)}</b> ${s.clockSec>0?`<span class="chip" id="clk-b">${fmtClock(cl.b)}</span>`:""}</span>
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
async function achievements(){const list=await api("achievements");V().innerHTML=hd("Achievement Shelf")+`<div class="in"><p>Collect badges as you explore Here We Meet!</p><div class="people">${list.map(x=>`<div class="card"><span class="chip">${x.earned?"Unlocked":"Locked"}</span> <b>${esc(x.title)}</b><p>${esc(x.desc)}</p></div>`).join("")}</div></div>`}

who().then(()=>reroute());
