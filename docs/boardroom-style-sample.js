const boardSize = 8;
const board = document.getElementById("preview-board");
const themeToggle = document.getElementById("theme-toggle");
const lastMove = document.getElementById("last-move");
const rollButton = document.getElementById("roll-board");
const toggleStateButton = document.getElementById("toggle-state");
const metricLatency = document.getElementById("metric-latency");
const metricPlayer = document.getElementById("metric-player");
const metricRoom = document.getElementById("metric-room");

const roomStates = ["ready", "wait", "live", "finish", "alert"];
const pieceMap = {
  K: "K",
  Q: "Q",
  R: "R",
  B: "B",
  N: "N",
  P: "P",
};

const boardLayouts = [
  {
    lastMove: "E4",
    pieces: [
      ["A1", "white", "R"],
      ["C4", "white", "B"],
      ["D1", "white", "Q"],
      ["E1", "white", "K"],
      ["E4", "white", "P"],
      ["F3", "white", "N"],
      ["H1", "white", "R"],
      ["A8", "black", "R"],
      ["C5", "black", "B"],
      ["D8", "black", "Q"],
      ["E5", "black", "P"],
      ["E8", "black", "K"],
      ["F6", "black", "N"],
      ["H8", "black", "R"],
    ],
  },
  {
    lastMove: "D5",
    pieces: [
      ["A1", "white", "R"],
      ["B2", "white", "P"],
      ["C3", "white", "N"],
      ["D3", "white", "P"],
      ["D1", "white", "Q"],
      ["E1", "white", "K"],
      ["F4", "white", "B"],
      ["H1", "white", "R"],
      ["A8", "black", "R"],
      ["C6", "black", "N"],
      ["D5", "black", "P"],
      ["D8", "black", "Q"],
      ["E7", "black", "P"],
      ["E8", "black", "K"],
      ["F8", "black", "B"],
    ],
  },
  {
    lastMove: "G6",
    pieces: [
      ["A1", "white", "R"],
      ["C1", "white", "B"],
      ["D1", "white", "Q"],
      ["E1", "white", "K"],
      ["F3", "white", "N"],
      ["G2", "white", "P"],
      ["H1", "white", "R"],
      ["A8", "black", "R"],
      ["C8", "black", "B"],
      ["D8", "black", "Q"],
      ["E8", "black", "K"],
      ["F6", "black", "N"],
      ["G6", "black", "P"],
      ["H8", "black", "R"],
    ],
  },
];

let layoutIndex = 0;
let stateIndex = 0;
let metrics = {
  latency: 1.7,
  players: 14,
  rooms: 5,
};

const roomNodes = Array.from(document.querySelectorAll(".room-item[data-status]"));

const toCoord = (index) => {
  const file = String.fromCharCode(65 + (index % boardSize));
  const rank = boardSize - Math.floor(index / boardSize);
  return `${file}${rank}`;
};

const buildBoard = () => {
  const layout = boardLayouts[layoutIndex % boardLayouts.length];
  const pieces = Object.fromEntries(layout.pieces.map(([coord, side, type]) => [coord, { side, type }]));

  board.innerHTML = "";

  for (let i = 0; i < boardSize * boardSize; i += 1) {
    const cell = document.createElement("button");
    const isDark = (Math.floor(i / boardSize) + (i % boardSize)) % 2 === 1;
    const coord = toCoord(i);
    const pieceData = pieces[coord];

    cell.className = `room-cell ${isDark ? "dark" : "light"}${coord === layout.lastMove ? " last-move" : ""}`;
    cell.type = "button";
    cell.setAttribute("aria-label", `board-cell-${coord}`);

    if (pieceData) {
      const piece = document.createElement("span");
      piece.className = `room-piece ${pieceData.side}${coord === layout.lastMove ? " last" : ""}`;
      piece.textContent = pieceMap[pieceData.type];
      piece.setAttribute("aria-hidden", "true");
      cell.appendChild(piece);
    }

    board.appendChild(cell);
  }

  lastMove.textContent = layout.lastMove;
};

const randomMetric = () => {
  metrics.latency = Math.max(0.9, metrics.latency + (Math.random() - 0.45) * 0.4);
  metrics.players = Math.max(2, Math.round(metrics.players + Math.floor((Math.random() - 0.5) * 3)));
  metrics.rooms = Math.max(1, Math.min(9, metrics.rooms + Math.floor((Math.random() - 0.35) * 2)));
  metricLatency.textContent = `${metrics.latency.toFixed(1)}s`;
  metricPlayer.textContent = `${metrics.players}`;
  metricRoom.textContent = `${metrics.rooms}`;
};

const cycleRoomStates = () => {
  stateIndex += 1;

  roomNodes.forEach((node, index) => {
    const current = roomStates[(stateIndex + index) % roomStates.length];
    const chip = node.querySelector(".room-chip");
    chip.textContent = current.toUpperCase();
    chip.className = `room-chip ${current}`;
  });
};

themeToggle.addEventListener("click", () => {
  const isDark = document.body.dataset.theme === "dark";
  document.body.dataset.theme = isDark ? "light" : "dark";
  themeToggle.textContent = isDark ? "다크 모드" : "라이트 모드";
});

rollButton.addEventListener("click", () => {
  layoutIndex = (layoutIndex + 1) % boardLayouts.length;
  buildBoard();
  randomMetric();
});

toggleStateButton.addEventListener("click", () => {
  cycleRoomStates();
});

setInterval(() => {
  randomMetric();
}, 2600);

buildBoard();
