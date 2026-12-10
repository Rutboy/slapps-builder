const canvas = document.querySelector("canvas");
const context = canvas.getContext("2d");
const scoreLabel = document.querySelector("#score");
const keys = new Set();
const movement = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"];
let player;
let dot;
let score;
let lastFrame = 0;

function restart() {
  player = { x: 24, y: 80 };
  dot = { x: 48, y: 80 };
  score = 0;
  scoreLabel.value = "0";
  keys.clear();
}

canvas.addEventListener("keydown", (event) => {
  if (!movement.includes(event.key)) return;
  event.preventDefault();
  keys.add(event.key);
});
canvas.addEventListener("keyup", (event) => keys.delete(event.key));
canvas.addEventListener("blur", () => keys.clear());
document.querySelector("#restart").addEventListener("click", () => {
  restart();
  canvas.focus();
});

function draw(time) {
  const step = Math.min(time - lastFrame, 50) * 0.15;
  lastFrame = time;
  player.x += step * (Number(keys.has("ArrowRight")) - Number(keys.has("ArrowLeft")));
  player.y += step * (Number(keys.has("ArrowDown")) - Number(keys.has("ArrowUp")));
  player.x = Math.min(canvas.width - 6, Math.max(6, player.x));
  player.y = Math.min(canvas.height - 6, Math.max(6, player.y));
  if (Math.hypot(dot.x - player.x, dot.y - player.y) < 14) {
    scoreLabel.value = String(++score);
    dot = { x: score % 2 ? 190 : 48, y: score % 2 ? 36 : 80 };
  }
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#b52d35";
  context.fillRect(dot.x - 6, dot.y - 6, 12, 12);
  context.fillStyle = "#2352a7";
  context.fillRect(player.x - 6, player.y - 6, 12, 12);
  requestAnimationFrame(draw);
}

restart();
requestAnimationFrame(draw);
