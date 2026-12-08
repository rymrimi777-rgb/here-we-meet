const SS = require("../games/strawberry-seasons");

const GAMES_COUNT = 10000;
const ROUNDS_PER_SEASON = Number(process.argv[2]) || SS.RULES.roundsPerSeason;

const wins = Object.fromEntries(SS.RULES.characters.map((c) => [c.id, 0]));
let totalTurns = 0, totalEarlyFinishes = 0;

for (let g = 0; g < GAMES_COUNT; g++) {
  const nPlayers = 2 + (g % 3); // 2, 3, or 4 players evenly
  const players = SS.RULES.characters.slice(0, nPlayers).map((c, i) => ({
    id: i + 1,
    name: c.name,
    avatar: c.img,
    character: c.id
  }));
  const st = SS.createGame(players, { roundsPerSeason: ROUNDS_PER_SEASON, turnSec: 30 });
  let turns = 0;
  while (!st.finished && turns < 500) {
    turns++;
    SS.rollDice(st, false);
    if (st.pendingFork) {
      const pick = st.pendingFork.options[Math.floor(Math.random() * st.pendingFork.options.length)];
      SS.chooseFork(st, pick.id);
    }
  }
  totalTurns += turns;
  totalEarlyFinishes += st.players.filter((p) => p.finishedEarly).length;
  const winPlayer = st.players.find((p) => p.id === st.winnerId);
  if (winPlayer) wins[winPlayer.character]++;
}

const avgTurns = totalTurns / GAMES_COUNT;
// Estimate ~22s per turn (roll + fork/card read + animation) across 2-4 players
const estMinutes = (avgTurns * 22) / 60;

console.log(`Simulated ${GAMES_COUNT} games (roundsPerSeason=${ROUNDS_PER_SEASON}):`);
console.log(`  Average turns per game: ${avgTurns.toFixed(2)}`);
console.log(`  Estimated 2-4p duration (~22s/turn): ${estMinutes.toFixed(1)} minutes`);
console.log(`  Early finishes per game: ${(totalEarlyFinishes / GAMES_COUNT).toFixed(2)}`);
console.log("  Win count / rate per character:");
for (const [id, cnt] of Object.entries(wins)) {
  console.log(`    ${id}: ${cnt} (${((cnt / GAMES_COUNT) * 100).toFixed(2)}%)`);
}
