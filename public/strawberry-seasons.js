(function (root) {
  const SS_ASSETS = "assets/strawberry-seasons/";
  let ssBoard = null, ssSlots = null, ssClockTick = null;
  let lastCardKey = "", cardFlipped = false, lastDiceRollKey = "", lastMoveAnimKey = "";
  let ssCharacterDisposers = [];

  async function loadSsMeta() {
    if (!ssBoard) ssBoard = await fetch(SS_ASSETS + "board.json").then((r) => r.json());
    if (!ssSlots) ssSlots = await fetch(SS_ASSETS + "cards/slots.json").then((r) => r.json());
  }

  function dieSvg(n) {
    const pips = {
      1: [[50, 50]],
      2: [[28, 28], [72, 72]],
      3: [[28, 28], [50, 50], [72, 72]],
      4: [[28, 28], [72, 28], [28, 72], [72, 72]],
      5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]],
      6: [[28, 24], [72, 24], [28, 50], [72, 50], [28, 76], [72, 76]]
    }[n || 1] || [[50, 50]];
    return `<svg class="ss-die-svg" viewBox="0 0 100 100" aria-hidden="true"><rect x="6" y="6" width="88" height="88" rx="18" fill="#fff" stroke="#3A2433" stroke-width="6"/>${pips.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="9" fill="#3A2433"/>`).join("")}</svg>`;
  }

  function seasonIconHtml(season) {
    if (season === "summer") return `<img src="${SS_ASSETS}stickers/sun.png" alt="Summer" class="ss-sicon">`;
    if (season === "autumn") return `<img src="${SS_ASSETS}stickers/maple-leaf.png" alt="Autumn" class="ss-sicon">`;
    if (season === "winter") return `<img src="${SS_ASSETS}stickers/snowflake.png" alt="Winter" class="ss-sicon">`;
    if (season === "strawberry") return `<img src="${SS_ASSETS}stickers/strawberry.png" alt="Strawberry" class="ss-sicon">`;
    return `<svg class="ss-sicon" viewBox="0 0 40 40" aria-label="Spring"><circle cx="20" cy="20" r="16" fill="#ffd6e6" stroke="#b9567d" stroke-width="2.5"/><circle cx="20" cy="20" r="5" fill="#f6c453"/></svg>`;
  }

  function renderCardOverlay(card) {
    if (!card || !ssSlots) {
      lastCardKey = "";
      cardFlipped = false;
      return `<div class="ss-card-slot"><img src="${SS_ASSETS}cards/card-back.webp" alt="Card back"></div>`;
    }
    const deckKey = ssSlots.cards[card.deck] ? card.deck : "spring";
    const box = ssSlots.cards[deckKey];
    const ink = ssSlots.ink || "#3A2433";
    const cardKey = String(card.ts || `${card.deck}:${card.title}`);
    const isNewCard = cardKey !== lastCardKey;
    if (isNewCard) {
      lastCardKey = cardKey;
      cardFlipped = false;
    }
    const flipCls = isNewCard ? " flipping" : "";
    return `
      <div class="ss-card-slot${flipCls}${cardFlipped ? " is-flipped" : ""}" data-season-card role="button" tabindex="0" aria-label="Flip season card" aria-pressed="${cardFlipped}">
        <div class="ss-card-inner">
          <div class="ss-card-face ss-card-back"><img src="${SS_ASSETS}cards/card-back.webp" alt="Card back"></div>
          <div class="ss-card-face ss-card-front">
            <img src="${SS_ASSETS}cards/card-${deckKey}.webp" alt="${card.deck} card">
            <div class="ss-slot-title" style="left:${box.title.x}%;top:${box.title.y}%;width:${box.title.w}%;height:${box.title.h}%;color:${ink}">${card.title}</div>
            <div class="ss-slot-text" style="left:${box.text.x}%;top:${box.text.y}%;width:${box.text.w}%;height:${box.text.h}%;color:${ink}">${card.text}</div>
            <div class="ss-slot-badge" style="left:${box.badge.cx}%;top:${box.badge.cy}%;width:${box.badge.r * 2}%;height:${box.badge.r * 2 * (500 / 700)}%;color:${ink}">${card.badge}</div>
          </div>
        </div>
      </div>`;
  }

  async function renderStrawberrySeasons({ gs, me, room, send, esc }) {
    const gm = document.querySelector("#gm");
    if (!gm || !gs) return;
    await loadSsMeta();
    clearInterval(ssClockTick);
    ssCharacterDisposers.forEach((dispose) => dispose());
    ssCharacterDisposers = [];

    const tileMap = new Map(ssBoard.tiles.map((t) => [t.id, t]));
    const curP = gs.players[gs.turnIdx];
    const myIdx = gs.players.findIndex((p) => p.id === me.id);
    const isMyTurn = myIdx >= 0 && myIdx === gs.turnIdx && !gs.finished;
    const secLeft = () => Math.max(0, Math.ceil(((gs.turnDeadline || Date.now()) - Date.now()) / 1000));
    const voted = (gs.rematchVotes || []).includes(me.id);

    const offsets = [[[0, 0]], [[-1.6, -1.2], [1.6, 1.2]], [[-1.8, -1.3], [1.8, -1.3], [0, 1.8]], [[-1.8, -1.4], [1.8, -1.4], [-1.8, 1.6], [1.8, 1.6]]];
    const tokensHtml = gs.players.map((p, idx) => {
      const tile = tileMap.get(p.tileId) || ssBoard.tiles[0];
      const same = gs.players.filter((q) => q.tileId === p.tileId);
      const si = same.findIndex((q) => q.id === p.id);
      const [ox, oy] = (offsets[same.length - 1] || offsets[0])[si] || [0, 0];
      return `<div class="ss-tok${idx === gs.turnIdx && !gs.finished ? " active" : ""}" data-pid="${esc(p.id)}" data-character="${esc(p.character)}" style="left:${(tile.x + ox).toFixed(2)}%;top:${(tile.y + oy).toFixed(2)}%;border-color:${p.color}" title="${esc(p.name)} (${esc(p.charName)})"><span class="ss-3d-token" aria-label="${esc(p.charName)}"></span></div>`;
    }).join("");

    const forkHtml = gs.pendingFork && isMyTurn ? (() => {
      const curTile = tileMap.get(gs.pendingFork.tileId);
      return gs.pendingFork.options.map((opt, idx) => {
        const deg = curTile ? Math.round(Math.atan2(opt.y - curTile.y, opt.x - curTile.x) * 180 / Math.PI) + 180 : 0;
        return `<button type="button" class="ss-fork-pin" data-fork="${esc(opt.id)}" style="left:${opt.x}%;top:${opt.y}%" aria-label="Choose ${esc(opt.ring)} (${esc(opt.type)})"><img src="${SS_ASSETS}stickers/arrow-pink.png" alt="" style="transform:rotate(${deg}deg)"><span>Option ${idx + 1}</span></button>`;
      }).join("");
    })() : "";

    const resultsHtml = gs.finished && gs.finalStandings ? `
      <div class="ss-results card">
        <div class="ss-results-head">
          <img src="${SS_ASSETS}stickers/strawberry-flowers.png" alt="Strawberry flowers">
          <div><h3>Winter Scoring Results</h3><p>${esc(gs.winner)} wins with ${gs.finalStandings[0].finalScore} Happiness.</p></div>
        </div>
        <div class="ss-standings">
          ${gs.finalStandings.map((r) => `
            <div class="ss-standing-row">
              <img src="${esc(r.charImg)}" alt="${esc(r.name)}">
              <div><b>#${r.rank} ${esc(r.name)}</b><div>Final Happiness: <b>${r.finalScore}</b> (Base ${r.happiness} + ${Math.floor(r.strawberries / 3)} from ${r.strawberries} Strawberries + ${r.milestones.length * 3} from ${r.milestones.length} Milestones)</div></div>
            </div>`).join("")}
        </div>
      </div>` : "";

    gm.innerHTML = `<div class="ss-wrap">
      <div class="ss-banner card">
        <div class="ss-banner-left">${seasonIconHtml(gs.season)}<div><b>Season: ${esc(gs.season.toUpperCase())}</b><div class="note">Round ${gs.round} of ${gs.roundsPerSeason} | Boosted ring rewards doubled</div></div></div>
        <button type="button" class="ss-help-btn alt" id="ss-help-btn" aria-expanded="false" aria-controls="ss-help-box"><img src="${SS_ASSETS}stickers/icon-info.png" alt="Rules help"><span>Rules</span></button>
      </div>
      <div id="ss-help-box" class="card ss-help" hidden>
        <b>How to play Strawberry Seasons:</b>
        <ol style="margin:8px 0 0;padding-inline-start:24px">
          <li>2-4 players choose a character. The host starts when at least 2 players are ready.</li>
          <li>On your turn, press Roll Die. Move along the village rings and choose a branch whenever a fork appears.</li>
          <li>Visit Friends, Work, Growth, Rest, Adventure, or Chance tiles. Your tile rewards are doubled on the boosted ring for the current season.</li>
          <li>Spring: Graduate by reaching 3 Study for +3 Happiness. Summer: Traveler after 3 Adventures for +3 Happiness. Autumn: spend 8 Strawberries for Homeowner (+3 Happiness). Any time: reach 5 Friends for Friend Circle (+3 Happiness).</li>
          <li>Reaching Finish early gives +4 Happiness. After Winter, every 3 Strawberries adds 1 point and every milestone adds 3 points. The highest final score wins.</li>
        </ol>
      </div>
      ${resultsHtml}
      <div class="ss-players">
        ${gs.players.map((p, i) => `
          <div class="ss-pcard${i === gs.turnIdx && !gs.finished ? " turn" : ""}">
            <img src="${esc(p.charImg)}" alt="${esc(p.charName)}" style="border-color:${p.color}">
            <div class="ss-pmeta">
              <b>${esc(p.name)}</b> <span class="chip">${esc(p.charName)}</span>
              <div class="ss-stats"><img src="${SS_ASSETS}stickers/strawberry.png" alt="Strawberries" class="ss-mini"> <b>${p.strawberries}</b> | Happiness: <b>${p.happiness}</b> | Study: ${p.study}</div>
              <div class="ss-miles">${p.milestones.length ? p.milestones.map((m) => `<span class="chip">${esc(m)}</span>`).join(" ") : "No milestones yet"}</div>
            </div>
          </div>`).join("")}
      </div>
      <div class="ss-controls">
        <div class="row" style="margin:0">
          ${!gs.finished
            ? (gs.pendingFork && isMyTurn
              ? gs.pendingFork.options.map((opt, idx) => `<button type="button" class="ss-roll-btn" data-fork="${esc(opt.id)}">Go to ${esc(opt.ring)} (${esc(opt.type)})</button>`).join("")
              : `<button type="button" class="ss-roll-btn" id="ss-roll" ${isMyTurn && !gs.pendingFork ? "" : "disabled"}>${isMyTurn ? (gs.pendingFork ? "Choose a branch" : "Roll Die") : "Wait for " + esc(curP.name)}</button>`)
            : `<button type="button" id="ss-rematch" ${myIdx < 0 || voted ? "disabled" : ""}>${myIdx < 0 ? "Spectating" : voted ? "Waiting for rematch..." : "Play Again"}</button>`}
          <span class="ss-dice"><span id="ss-3d-dice" style="width:72px;height:72px;display:inline-flex;align-items:center;justify-content:center">${dieSvg(gs.lastRoll?.roll)}</span><span>${gs.lastRoll ? `${esc(gs.lastRoll.by)} rolled ${gs.lastRoll.roll}` : "Ready to roll"}</span></span>
        </div>
        <span class="chip" id="ss-clk">${gs.finished ? "Finished" : "Turn timer: " + secLeft() + "s"}</span>
      </div>
      <div class="ss-main-grid">
        <div class="ss-board" aria-label="Strawberry Seasons village board">
          <img class="ss-map-img" src="${SS_ASSETS}map/world-play.svg" alt="Custom Strawberry Seasons village board">
          <img class="ss-deco ss-deco-tree" src="${SS_ASSETS}stickers/snow-tree.png" alt="">
          <img class="ss-deco ss-deco-flowers" src="${SS_ASSETS}stickers/strawberry-flowers.png" alt="">
          ${tokensHtml}
          ${forkHtml}
        </div>
        <div class="ss-side">
          <div class="card"><b>Season Card</b>${renderCardOverlay(gs.lastCard)}</div>
          <div class="card"><b>Event Log</b><div class="ss-log">${(gs.log || []).slice().reverse().map((l) => `<div>${esc(l)}</div>`).join("")}</div></div>
        </div>
      </div>
    </div>`;

    const seasonCard = gm.querySelector("[data-season-card]");
    if (seasonCard) {
      const flipCard = () => {
        cardFlipped = !cardFlipped;
        seasonCard.classList.toggle("is-flipped", cardFlipped);
        seasonCard.setAttribute("aria-pressed", String(cardFlipped));
      };
      seasonCard.addEventListener("click", flipCard);
      seasonCard.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        flipCard();
      });
      seasonCard.addEventListener("animationend", (event) => {
        if (event.animationName === "ssFlip") seasonCard.classList.remove("flipping");
      });
    }

    gm.querySelectorAll(".ss-tok[data-character]").forEach((token) => {
      const character = token.dataset.character;
      const container = token.querySelector(".ss-3d-token");
      if (container && window.HWM3DCharacters) {
        ssCharacterDisposers.push(window.HWM3DCharacters.mountBoardCharacter(container, character));
      }
    });
    $("#ss-help-btn")?.addEventListener("click", (e) => {
      const box = $("#ss-help-box");
      if (!box) return;
      box.hidden = !box.hidden;
      e.currentTarget.setAttribute("aria-expanded", String(!box.hidden));
    });
    $("#ss-roll")?.addEventListener("click", () => send({ t: "game-action", action: "roll" }));
    $("#ss-rematch")?.addEventListener("click", () => send({ t: "game-action", action: "rematch" }));
    gm.querySelectorAll("[data-fork]").forEach((b) => {
      b.onclick = () => send({ t: "game-action", action: "choose-fork", targetId: b.dataset.fork });
    });

    // Step-by-step path animation along lastMovePath
    const diceRollKey = gs.lastRoll
      ? `${gs.lastRoll.ts || 0}:${gs.lastRoll.by}:${gs.lastRoll.roll}`
      : "";
    if (window.HWM3DDice && document.getElementById("ss-3d-dice")) {
      const diceBox = document.getElementById("ss-3d-dice");
      if (!window.__ssDiceCtrl || window.__ssDiceEl !== diceBox) {
        if (window.__ssDiceCtrl) window.__ssDiceCtrl.dispose();
        window.__ssDiceEl = diceBox;
        window.__ssDiceCtrl = window.HWM3DDice.mount3DDice(diceBox);
      }
      if (gs.lastRoll?.roll && diceRollKey !== lastDiceRollKey) {
        lastDiceRollKey = diceRollKey;
        window.__ssDiceCtrl.rollTo(gs.lastRoll.roll);
      }
    }
    const moveAnimKey = `${gs.lastRoll?.ts || 0}:${(gs.lastMovePath || []).join(",")}`;
    if (gs.lastMovePath && gs.lastMovePath.length > 1 && moveAnimKey !== lastMoveAnimKey && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      lastMoveAnimKey = moveAnimKey;
      const mover = gs.players.find((p) => p.name === gs.lastRoll?.by);
      const tokEl = mover && gm.querySelector(`.ss-tok[data-pid="${CSS.escape(mover.id)}"]`);
      if (tokEl) {
        const steps = gs.lastMovePath.map((id) => tileMap.get(id)).filter(Boolean);
        let idx = 0;
        const stepNext = () => {
          if (idx >= steps.length || !document.body.contains(tokEl)) return;
          tokEl.style.left = steps[idx].x + "%";
          tokEl.style.top = steps[idx].y + "%";
          idx++;
          if (idx < steps.length) setTimeout(stepNext, 130);
        };
        stepNext();
      }
    }

    if (!gs.finished) {
      ssClockTick = setInterval(() => {
        const el = document.querySelector("#ss-clk");
        if (!el) { clearInterval(ssClockTick); return; }
        el.textContent = "Turn timer: " + secLeft() + "s";
      }, 250);
    }
  }

  function $(s) { return document.querySelector(s); }
  root.HWMStrawberrySeasons = { render: renderStrawberrySeasons };
})(typeof window !== "undefined" ? window : globalThis);
