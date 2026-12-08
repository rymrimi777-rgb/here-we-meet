const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = path.join(__dirname, "..");
const BOARD = JSON.parse(fs.readFileSync(path.join(ROOT, "public", "assets", "strawberry-seasons", "board.json"), "utf8"));
const TILES_CFG = JSON.parse(fs.readFileSync(path.join(ROOT, "config", "tiles.json"), "utf8"));
const RULES = JSON.parse(fs.readFileSync(path.join(ROOT, "config", "rules.json"), "utf8"));
const CARDS = JSON.parse(fs.readFileSync(path.join(ROOT, "config", "cards.json"), "utf8"));

const TILE_MAP = new Map(BOARD.tiles.map((t) => [t.id, t]));
const SEASON_RING = { spring: "blossom", summer: "sun", autumn: "maple", winter: "snowflake" };

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function createDecks() {
  const decks = {}, discards = {};
  for (const [k, list] of Object.entries(CARDS.decks)) {
    decks[k] = shuffle(list);
    discards[k] = [];
  }
  return { decks, discards };
}

function drawCard(st, deckName) {
  if (!st.decks[deckName] || st.decks[deckName].length === 0) {
    st.decks[deckName] = shuffle(st.discards[deckName] || CARDS.decks[deckName] || []);
    st.discards[deckName] = [];
  }
  const card = st.decks[deckName].pop();
  if (card) st.discards[deckName].push(card);
  return card;
}

function createGame(playersInput, opts = {}) {
  const { decks, discards } = createDecks();
  const roundsPerSeason = Number(opts.roundsPerSeason) || RULES.roundsPerSeason;
  const turnSec = Number(opts.turnSec) || RULES.turnTimerSeconds;
  const players = playersInput.slice(0, RULES.maxPlayers).map((pl, i) => {
    const ch = RULES.characters.find((c) => c.id === pl.character) || RULES.characters[i % RULES.characters.length];
    return {
      id: pl.id,
      name: pl.name,
      avatar: pl.avatar,
      character: ch.id,
      charName: ch.name,
      charImg: ch.img,
      color: ch.color,
      tileId: BOARD.startId,
      strawberries: RULES.startingStrawberries,
      happiness: RULES.startingHappiness,
      study: 0,
      friendsCount: 0,
      adventureCount: 0,
      milestones: [],
      finishedEarly: false
    };
  });
  return {
    t0: Date.now(),
    boardVersion: BOARD.version,
    players,
    turnIdx: 0,
    seasonIdx: 0,
    season: RULES.seasons[0],
    round: 1,
    roundsPerSeason,
    turnSec,
    turnDeadline: Date.now() + turnSec * 1000,
    pendingFork: null,
    lastRoll: null,
    lastMovePath: [],
    lastCard: null,
    seasonBanner: { season: RULES.seasons[0], round: 1, ts: Date.now() },
    decks,
    discards,
    deckCounts: Object.fromEntries(Object.keys(decks).map((k) => [k, decks[k].length])),
    log: [`Spring begins. ${players[0].name} goes first.`],
    finished: false,
    winner: null,
    winnerId: null,
    finalStandings: null,
    rematchVotes: []
  };
}

function pushLog(st, msg) {
  st.log = [...st.log, msg].slice(-14);
}

function awardMilestone(st, p, key) {
  if (p.milestones.includes(key)) return;
  const def = RULES.milestones[key];
  if (!def) return;
  p.milestones.push(key);
  p.happiness += def.happiness;
  pushLog(st, `${p.name} earned milestone ${def.label} (+${def.happiness} Happiness).`);
}

function applyCardEffect(st, p, card) {
  const ef = card.effect || {};
  if (ef.happiness) p.happiness = Math.max(0, p.happiness + ef.happiness);
  if (ef.strawberries) p.strawberries = Math.max(0, p.strawberries + ef.strawberries);
  if (ef.study) p.study += ef.study;
  st.lastCard = { ...card, by: p.name, ts: Date.now() };
  pushLog(st, `${p.name} drew ${card.title}: ${card.badge}.`);
  return { extraRoll: !!ef.extraRoll, bonusMove: ef.move || 0 };
}

function applyLanding(st, p) {
  const tile = TILE_MAP.get(p.tileId);
  if (!tile) return { extraRoll: false };
  const boosted = tile.ring === SEASON_RING[st.season];
  const mult = boosted ? 2 : 1;
  let extraRoll = false;

  if (tile.id === BOARD.finishId) {
    if (!p.finishedEarly) {
      p.finishedEarly = true;
      p.happiness += RULES.earlyFinishBonus;
      pushLog(st, `${p.name} reached Finish early (+${RULES.earlyFinishBonus} Happiness).`);
    }
    return { extraRoll: false };
  }

  if (tile.type === "friends") {
    const base = st.season === "spring" ? RULES.effects.friends.springHappiness : RULES.effects.friends.happiness;
    const gain = base * mult;
    p.happiness += gain;
    p.friendsCount++;
    pushLog(st, `${p.name} visited Friends (+${gain} Happiness${boosted ? ", season boost" : ""}).`);
    if (p.friendsCount >= RULES.milestones["friend-circle"].friendsTarget) awardMilestone(st, p, "friend-circle");
  } else if (tile.type === "adventure") {
    const gain = RULES.effects.adventure.happiness * mult;
    p.happiness += gain;
    p.strawberries = Math.max(0, p.strawberries + RULES.effects.adventure.strawberries);
    p.adventureCount++;
    pushLog(st, `${p.name} went on an Adventure (+${gain} Happiness, -1 Strawberry${boosted ? ", season boost" : ""}).`);
    if (st.season === "summer" && p.adventureCount >= RULES.milestones.traveler.adventureTarget) awardMilestone(st, p, "traveler");
  } else if (tile.type === "work") {
    const base = st.season === "summer" ? RULES.effects.work.summerStrawberries : RULES.effects.work.strawberries;
    const gain = base * mult;
    p.strawberries += gain;
    pushLog(st, `${p.name} worked a shift (+${gain} Strawberries${boosted ? ", season boost" : ""}).`);
  } else if (tile.type === "growth") {
    const gain = RULES.effects.growth.happiness * mult;
    p.happiness += gain;
    p.study += RULES.effects.growth.study;
    pushLog(st, `${p.name} studied at Growth (+${gain} Happiness, +1 Study${boosted ? ", season boost" : ""}).`);
    if (st.season === "spring" && p.study >= RULES.milestones.graduate.studyTarget) awardMilestone(st, p, "graduate");
    if (st.season === "autumn" && !p.milestones.includes("homeowner") && p.strawberries >= RULES.milestones.homeowner.housePrice) {
      p.strawberries -= RULES.milestones.homeowner.housePrice;
      awardMilestone(st, p, "homeowner");
    }
  } else if (tile.type === "rest") {
    const gain = RULES.effects.rest.strawberries * mult;
    p.strawberries += gain;
    pushLog(st, `${p.name} rested (+${gain} Strawberry${boosted ? ", season boost" : ""}).`);
  } else if (tile.type === "chance") {
    const deckName = tile.ring === "strawberry" ? "strawberry" : st.season;
    const card = drawCard(st, deckName);
    if (card) {
      const res = applyCardEffect(st, p, card);
      if (res.extraRoll) extraRoll = true;
    }
  }

  for (const k of Object.keys(st.decks)) st.deckCounts[k] = st.decks[k].length;
  return { extraRoll };
}

function finishWinter(st) {
  if (st.finished) return;
  st.finished = true;
  st.pendingFork = null;
  for (const p of st.players) {
    if (p.tileId !== BOARD.finishId) p.tileId = BOARD.finishId;
    const berryBonus = Math.floor(p.strawberries / RULES.winterScoring.strawberriesPerHappiness);
    const mileBonus = p.milestones.length * RULES.winterScoring.happinessPerMilestone;
    p.finalScore = p.happiness + berryBonus + mileBonus;
  }
  const ranked = [...st.players].sort((a, b) => (b.finalScore - a.finalScore) || (b.happiness - a.happiness) || (b.strawberries - a.strawberries));
  st.finalStandings = ranked.map((p, idx) => ({
    rank: idx + 1,
    id: p.id,
    name: p.name,
    character: p.character,
    charImg: p.charImg,
    happiness: p.happiness,
    strawberries: p.strawberries,
    milestones: p.milestones,
    finalScore: p.finalScore
  }));
  st.winner = ranked[0].name;
  st.winnerId = ranked[0].id;
  pushLog(st, `Winter scoring complete. ${st.winner} wins with ${ranked[0].finalScore} Happiness.`);
}

function advanceTurn(st) {
  if (st.players.every((p) => p.finishedEarly)) {
    finishWinter(st);
    return;
  }
  st.turnIdx = (st.turnIdx + 1) % st.players.length;
  if (st.turnIdx === 0) {
    st.round++;
    if (st.round > st.roundsPerSeason) {
      st.round = 1;
      st.seasonIdx++;
      if (st.seasonIdx >= RULES.seasons.length) {
        finishWinter(st);
        return;
      }
      st.season = RULES.seasons[st.seasonIdx];
      st.seasonBanner = { season: st.season, round: 1, ts: Date.now() };
      pushLog(st, `Season changed to ${st.season.toUpperCase()}.`);
    }
  }
  st.turnDeadline = Date.now() + st.turnSec * 1000;
}

function stepForward(st, p, steps) {
  const pathIds = [p.tileId];
  let left = steps;
  while (left > 0) {
    if (p.tileId === BOARD.finishId) break;
    const cur = TILE_MAP.get(p.tileId);
    if (!cur || !cur.next || !cur.next.length) break;
    if (cur.next.length > 1) {
      st.lastMovePath = pathIds;
      st.pendingFork = {
        tileId: cur.id,
        stepsLeft: left,
        options: cur.next.map((nid) => {
          const nt = TILE_MAP.get(nid);
          return { id: nid, ring: nt ? nt.ring : "", type: nt ? nt.type : "", x: nt ? nt.x : 0, y: nt ? nt.y : 0 };
        })
      };
      st.turnDeadline = Date.now() + st.turnSec * 1000;
      return true;
    }
    p.tileId = cur.next[0];
    pathIds.push(p.tileId);
    left--;
  }
  st.pendingFork = null;
  st.lastMovePath = pathIds;
  const { extraRoll } = applyLanding(st, p);
  if (extraRoll && !st.finished) {
    st.turnDeadline = Date.now() + st.turnSec * 1000;
    pushLog(st, `${p.name} gets an extra roll.`);
  } else {
    advanceTurn(st);
  }
  return false;
}

function rollDice(st, auto = false) {
  if (st.finished || st.pendingFork) return false;
  const p = st.players[st.turnIdx];
  const roll = crypto.randomInt(1, 7);
  st.lastRoll = { by: p.name, roll, auto, ts: Date.now() };
  pushLog(st, `${auto ? "Timer expired: " : ""}${p.name} rolled a ${roll}.`);
  stepForward(st, p, roll);
  return true;
}

function chooseFork(st, targetId) {
  if (st.finished || !st.pendingFork) return false;
  const p = st.players[st.turnIdx];
  const valid = st.pendingFork.options.some((o) => o.id === targetId);
  if (!valid) return false;
  const stepsLeft = st.pendingFork.stepsLeft;
  st.pendingFork = null;
  p.tileId = targetId;
  stepForward(st, p, stepsLeft - 1);
  return true;
}

module.exports = {
  BOARD,
  TILES_CFG,
  RULES,
  CARDS,
  TILE_MAP,
  SEASON_RING,
  createGame,
  rollDice,
  chooseFork
};
