(() => {
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const hud = document.getElementById("hud");
  const menu = document.getElementById("menu");
  const gameover = document.getElementById("gameover");
  const pad = document.getElementById("pad");
  const scoreEl = document.getElementById("score");
  const bestEl = document.getElementById("best");
  const coinsEl = document.getElementById("coins");
  const finalScoreEl = document.getElementById("final-score");
  const finalBestEl = document.getElementById("final-best");
  const deathReasonEl = document.getElementById("death-reason");
  const muteBtn = document.getElementById("mute");

  const MIN_X = -4;
  const MAX_X = 4;
  const HOP_TIME = 0.13;
  const BEST_KEY = "crossy-road-best";
  const APRON = {
    type: "grass",
    blockers: new Set(),
    coins: new Set(),
    vehicles: [],
    logs: [],
    train: null,
    shade: false,
    apron: true,
  };

  const state = {
    mode: "menu",
    score: 0,
    best: Number(localStorage.getItem(BEST_KEY) || 0),
    coins: 0,
    muted: false,
    lanes: new Map(),
    cameraZ: 0,
    cameraX: 0,
    eagle: 0,
    shake: 0,
    particles: [],
    player: null,
    hop: null,
    queued: null,
    death: null,
    time: 0,
  };

  const keys = {
    ArrowUp: "up",
    ArrowDown: "down",
    ArrowLeft: "left",
    ArrowRight: "right",
    KeyW: "up",
    KeyS: "down",
    KeyA: "left",
    KeyD: "right",
  };

  let viewW = 0;
  let viewH = 0;
  let tile = 48;
  let depth = 40;
  let rise = 38;
  let scenery = 10;
  let audioCtx = null;
  let lastTs = 0;
  let swipe = null;

  function rand(min, max) {
    return min + Math.random() * (max - min);
  }

  function irand(min, max) {
    return Math.floor(rand(min, max + 1));
  }

  function pick(list) {
    return list[Math.floor(Math.random() * list.length)];
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    viewW = window.innerWidth;
    viewH = window.innerHeight;
    canvas.width = Math.floor(viewW * dpr);
    canvas.height = Math.floor(viewH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    tile = clamp(Math.floor(Math.min(viewW / 11.5, viewH / 12.5)), 30, 64);
    depth = tile * 1.22;
    rise = tile * 0.72;
    scenery = Math.ceil(viewW / tile / 2) + 3;
  }

  function project(x, y, z) {
    return {
      x: viewW / 2 + (x - state.cameraX) * tile,
      y: viewH * 0.74 - (z - state.cameraZ) * depth - y * rise,
    };
  }

  function ensureAudio() {
    if (!audioCtx) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (Ctor) audioCtx = new Ctor();
    }
    if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
  }

  function beep(freq, duration, type, gain) {
    if (state.muted || !audioCtx) return;
    const osc = audioCtx.createOscillator();
    const amp = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    amp.gain.value = gain;
    amp.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
    osc.connect(amp);
    amp.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  }

  function laneAt(z) {
    if (z < 0) return { ...APRON, z, shade: z % 2 === 0 };
    return state.lanes.get(z);
  }

  function occupied(lane, x) {
    return lane.blockers.has(x);
  }

  function makeMovers(count, dir, speed, width) {
    const movers = [];
    const span = scenery * 2 + 4;
    const gap = Math.max(width + 1.6, span / count);
    const start = -scenery - 1;
    for (let i = 0; i < count; i += 1) {
      movers.push({
        x: start + i * gap + rand(0, 0.4),
        speed: dir * speed,
        width,
        kind: width > 2 ? "truck" : "car",
        color: pick(["#e53935", "#1e88e5", "#fdd835", "#8e24aa", "#43a047", "#fb8c00"]),
      });
    }
    return movers;
  }

  function wrapMover(mover) {
    const left = -scenery - 2;
    const right = scenery + 2;
    if (mover.speed > 0 && mover.x > right) mover.x = left - mover.width;
    if (mover.speed < 0 && mover.x < left - mover.width) mover.x = right;
  }

  function generateLane(z) {
    if (state.lanes.has(z)) return;
    const lane = {
      z,
      type: "grass",
      blockers: new Set(),
      coins: new Set(),
      vehicles: [],
      logs: [],
      train: null,
      shade: z % 2 === 0,
      sideTrees: [],
    };

    for (let x = -scenery; x <= scenery; x += 1) {
      if (x >= MIN_X && x <= MAX_X) continue;
      if (Math.random() < 0.22) lane.sideTrees.push(x);
    }

    if (z <= 5) {
      if (z === 0) lane.blockers.add(-3).add(3);
      state.lanes.set(z, lane);
      return;
    }

    const roll = Math.random();
    const difficulty = Math.min(1.7, 0.65 + z / 90);
    if (roll < 0.36) {
      lane.type = "road";
      const dir = Math.random() < 0.5 ? 1 : -1;
      const truck = Math.random() < 0.22;
      const width = truck ? 2.15 : 1.35;
      const count = truck ? 2 : irand(2, 3);
      lane.vehicles = makeMovers(count, dir, rand(1.5, 2.8) * difficulty, width);
      lane.vehicles.forEach((vehicle) => {
        vehicle.kind = truck ? "truck" : "car";
      });
    } else if (roll < 0.58) {
      lane.type = "water";
      const dir = Math.random() < 0.5 ? 1 : -1;
      const count = irand(3, 4);
      lane.logs = makeMovers(count, dir, rand(1.05, 1.9) * difficulty, pick([2.1, 2.6, 3.2]));
    } else if (roll < 0.68 && z > 14) {
      lane.type = "rail";
      lane.train = {
        dir: Math.random() < 0.5 ? 1 : -1,
        wait: rand(1.8, 3.6),
        warning: 0,
        active: false,
        x: 0,
        speed: 14,
      };
    } else {
      const treeCount = irand(1, 3);
      while (lane.blockers.size < treeCount) {
        const x = irand(MIN_X, MAX_X);
        if (x !== 0 || z > 7) lane.blockers.add(x);
      }
      if (Math.random() < 0.3) {
        let coinX = irand(MIN_X, MAX_X);
        let guard = 0;
        while (lane.blockers.has(coinX) && guard < 8) {
          coinX = irand(MIN_X, MAX_X);
          guard += 1;
        }
        if (!lane.blockers.has(coinX)) lane.coins.add(coinX);
      }
    }

    state.lanes.set(z, lane);
  }

  function ensureWorld() {
    const from = Math.floor(state.cameraZ) - 10;
    const to = Math.floor((state.player ? state.player.z : 0) + 20);
    for (let z = Math.max(0, from); z <= to; z += 1) generateLane(z);
    for (const z of [...state.lanes.keys()]) {
      if (z < from - 2) state.lanes.delete(z);
    }
  }

  function resetGame() {
    state.mode = "playing";
    state.score = 0;
    state.coins = 0;
    state.lanes = new Map();
    state.cameraZ = 0;
    state.cameraX = 0;
    state.eagle = 0;
    state.shake = 0;
    state.particles = [];
    state.hop = null;
    state.queued = null;
    state.death = null;
    state.player = { x: 0, z: 0, y: 0, facing: "up" };
    ensureWorld();
    hud.classList.remove("hidden");
    menu.classList.add("hidden");
    gameover.classList.add("hidden");
    pad.classList.remove("hidden");
    updateHud();
  }

  function updateHud() {
    scoreEl.textContent = String(state.score);
    bestEl.textContent = String(state.best);
    coinsEl.textContent = String(state.coins);
  }

  function showGameOver(reason) {
    state.mode = "gameover";
    if (state.score > state.best) {
      state.best = state.score;
      localStorage.setItem(BEST_KEY, String(state.best));
    }
    deathReasonEl.textContent = reason;
    finalScoreEl.textContent = String(state.score);
    finalBestEl.textContent = String(state.best);
    gameover.classList.remove("hidden");
    pad.classList.add("hidden");
    updateHud();
  }

  function burst(x, y, z, color, count) {
    for (let i = 0; i < count; i += 1) {
      state.particles.push({
        x,
        y,
        z,
        vx: rand(-2.4, 2.4),
        vy: rand(1.5, 4.2),
        vz: rand(-2.4, 2.4),
        life: rand(0.35, 0.7),
        color,
      });
    }
  }

  function kill(reason, color) {
    if (state.mode !== "playing") return;
    state.mode = "dying";
    state.death = { reason, t: 0 };
    state.shake = 0.35;
    burst(state.player.x, 0.4, state.player.z, color, 18);
    beep(reason === "Splash" ? 180 : 110, 0.28, "sawtooth", 0.08);
  }

  function canStand(x, z) {
    if (z < 0) return false;
    if (x < MIN_X || x > MAX_X) return false;
    const lane = laneAt(z);
    if (!lane) return false;
    if (lane.type === "water") return true;
    return !occupied(lane, x);
  }

  function startHop(dir) {
    if (state.mode !== "playing" || state.hop) {
      if (state.mode === "playing") state.queued = dir;
      return;
    }
    const player = state.player;
    const next = { x: Math.round(player.x), z: Math.round(player.z) };
    if (dir === "up") next.z += 1;
    if (dir === "down") next.z -= 1;
    if (dir === "left") next.x -= 1;
    if (dir === "right") next.x += 1;
    player.facing = dir;
    if (!canStand(next.x, next.z)) {
      beep(140, 0.06, "square", 0.03);
      return;
    }
    state.hop = {
      t: 0,
      fromX: player.x,
      fromZ: player.z,
      toX: next.x,
      toZ: next.z,
    };
    beep(520, 0.07, "square", 0.04);
  }

  function finishHop() {
    const hop = state.hop;
    const player = state.player;
    player.x = hop.toX;
    player.z = hop.toZ;
    player.y = 0;
    state.hop = null;
    const lane = laneAt(player.z);
    if (lane && lane.coins.has(player.x)) {
      lane.coins.delete(player.x);
      state.coins += 1;
      beep(880, 0.1, "triangle", 0.05);
      burst(player.x, 0.5, player.z, "#ffd54f", 10);
    }
    if (player.z > state.score) {
      state.score = player.z;
      updateHud();
    }
    if (state.queued) {
      const queued = state.queued;
      state.queued = null;
      startHop(queued);
    }
  }

  function rideLog(lane, dt) {
    const player = state.player;
    const log = lane.logs.find((item) => player.x >= item.x - 0.15 && player.x <= item.x + item.width + 0.15);
    if (!log) return null;
    player.x += log.speed * dt;
    return log;
  }

  function hitVehicle(lane) {
    const player = state.player;
    return lane.vehicles.some((vehicle) => player.x + 0.32 > vehicle.x && player.x - 0.32 < vehicle.x + vehicle.width);
  }

  function hitTrain(lane) {
    const train = lane.train;
    if (!train || !train.active) return false;
    const player = state.player;
    return player.x + 0.35 > train.x && player.x - 0.35 < train.x + 6.5;
  }

  function updateMovers(dt) {
    for (const lane of state.lanes.values()) {
      for (const vehicle of lane.vehicles) {
        vehicle.x += vehicle.speed * dt;
        wrapMover(vehicle);
      }
      for (const log of lane.logs) {
        log.x += log.speed * dt;
        wrapMover(log);
      }
      if (lane.train) {
        const train = lane.train;
        if (!train.active) {
          train.wait -= dt;
          train.warning = train.wait < 1.1 ? 1 : 0;
          if (train.wait <= 0) {
            train.active = true;
            train.x = train.dir > 0 ? -scenery - 2 : scenery;
            beep(240, 0.18, "square", 0.04);
          }
        } else {
          train.x += train.dir * train.speed * dt;
          if ((train.dir > 0 && train.x > scenery + 2) || (train.dir < 0 && train.x < -scenery - 8)) {
            train.active = false;
            train.wait = rand(2.2, 4.2);
            train.warning = 0;
          }
        }
      }
    }
  }

  function updatePlayer(dt) {
    const player = state.player;
    if (state.hop) {
      state.hop.t += dt / HOP_TIME;
      const t = clamp(state.hop.t, 0, 1);
      player.x = lerp(state.hop.fromX, state.hop.toX, t);
      player.z = lerp(state.hop.fromZ, state.hop.toZ, t);
      player.y = Math.sin(Math.PI * t) * 0.55;
      if (state.hop.t >= 1) finishHop();
    }

    const lane = laneAt(Math.round(player.z));
    if (!lane || state.mode !== "playing") return;

    if (!state.hop && lane.type === "water") {
      const log = rideLog(lane, dt);
      if (!log) {
        kill("Splash", "#4fc3f7");
        return;
      }
      if (player.x < MIN_X - 0.7 || player.x > MAX_X + 0.7) {
        kill("Drifted away", "#4fc3f7");
        return;
      }
    }

    if (lane.type === "road" && hitVehicle(lane)) {
      kill("Splat", "#ef5350");
      return;
    }
    if (lane.type === "rail" && hitTrain(lane)) kill("Train", "#90a4ae");
  }

  function updateCamera(dt) {
    const creep = 0.16 + state.score * 0.0035;
    const targetZ = Math.max(state.player.z - 1.15, state.cameraZ + dt * creep);
    state.cameraZ = lerp(state.cameraZ, targetZ, 1 - Math.pow(0.0008, dt));
    state.cameraX = lerp(state.cameraX, clamp(state.player.x, -1.2, 1.2), 1 - Math.pow(0.002, dt));
    if (state.player.z < state.cameraZ - 2.6) {
      state.eagle += dt;
      if (state.eagle > 0.15) kill("Eagle", "#8d6e63");
    } else {
      state.eagle = 0;
    }
  }

  function updateParticles(dt) {
    state.particles = state.particles.filter((p) => {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vy -= 8 * dt;
      return p.life > 0;
    });
  }

  function fillPoly(points, color) {
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i += 1) ctx.lineTo(points[i].x, points[i].y);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  function drawBox(x, y, z, w, h, d, top, left, right) {
    const p = (px, py, pz) => project(px, py, pz);
    fillPoly([p(x, y + h, z), p(x + w, y + h, z), p(x + w, y + h, z + d), p(x, y + h, z + d)], top);
    fillPoly([p(x, y, z), p(x + w, y, z), p(x + w, y + h, z), p(x, y + h, z)], left);
    fillPoly([p(x + w, y, z), p(x + w, y, z + d), p(x + w, y + h, z + d), p(x + w, y + h, z)], right);
  }

  function drawTile(lane) {
    const z = lane.z;
    let top = lane.shade ? "#7cb342" : "#8bc34a";
    let front = "#558b2f";
    if (lane.type === "road") {
      top = lane.shade ? "#455055" : "#4e5a60";
      front = "#2f383c";
    } else if (lane.type === "water") {
      const wave = Math.sin(state.time * 3 + z) * 8;
      top = `rgb(${41 + wave}, ${182 + wave / 2}, 246)`;
      front = "#0277bd";
    } else if (lane.type === "rail") {
      top = "#8d6e63";
      front = "#5d4037";
    }

    for (let x = -scenery; x <= scenery; x += 1) {
      drawBox(x - 0.5, -0.18, z - 0.5, 1, 0.18, 1, top, front, front);
    }

    if (lane.type === "road") {
      ctx.strokeStyle = "rgba(255, 235, 59, 0.85)";
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 12]);
      const a = project(-scenery, 0.02, z);
      const b = project(scenery, 0.02, z);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (lane.type === "rail") {
      ctx.strokeStyle = "#cfd8dc";
      ctx.lineWidth = 4;
      for (const offset of [-0.18, 0.18]) {
        const a = project(-scenery, 0.04, z + offset);
        const b = project(scenery, 0.04, z + offset);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      if (lane.train && lane.train.warning) {
        const lamp = project(MIN_X - 1.4, 0.7, z);
        ctx.fillStyle = Math.sin(state.time * 16) > 0 ? "#ff1744" : "#5d1a1a";
        ctx.beginPath();
        ctx.arc(lamp.x, lamp.y, 7, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawTree(x, z) {
    drawBox(x - 0.12, 0, z - 0.12, 0.24, 0.38, 0.24, "#8d6e63", "#6d4c41", "#5d4037");
    drawBox(x - 0.36, 0.34, z - 0.36, 0.72, 0.5, 0.72, "#2e7d32", "#1b5e20", "#256628");
    drawBox(x - 0.24, 0.8, z - 0.24, 0.48, 0.34, 0.48, "#43a047", "#2e7d32", "#388e3c");
  }

  function drawCoin(x, z) {
    const bob = 0.35 + Math.sin(state.time * 5 + x) * 0.08;
    drawBox(x - 0.16, bob, z - 0.16, 0.32, 0.12, 0.32, "#ffe082", "#ffb300", "#ffca28");
  }

  function shade(hex, amount) {
    const n = hex.replace("#", "");
    const num = parseInt(n, 16);
    const r = clamp((num >> 16) + amount, 0, 255);
    const g = clamp(((num >> 8) & 255) + amount, 0, 255);
    const b = clamp((num & 255) + amount, 0, 255);
    return `rgb(${r}, ${g}, ${b})`;
  }

  function drawVehicle(vehicle, z) {
    const h = vehicle.kind === "car" ? 0.4 : 0.58;
    const d = 0.7;
    drawBox(vehicle.x, 0.08, z - d / 2, vehicle.width, h, d, vehicle.color, shade(vehicle.color, -28), shade(vehicle.color, -16));
    drawBox(vehicle.x + 0.16, 0.08 + h, z - 0.24, Math.max(0.5, vehicle.width - 0.36), 0.24, 0.48, "#e3f2fd", "#90caf9", "#64b5f6");
    drawBox(vehicle.x + 0.12, 0.02, z - 0.38, 0.26, 0.16, 0.16, "#212121", "#000", "#111");
    drawBox(vehicle.x + vehicle.width - 0.38, 0.02, z - 0.38, 0.26, 0.16, 0.16, "#212121", "#000", "#111");
  }

  function drawLog(log, z) {
    drawBox(log.x, 0.02, z - 0.32, log.width, 0.22, 0.64, "#a1887f", "#6d4c41", "#8d6e63");
  }

  function drawTrain(train, z) {
    if (!train.active) return;
    drawBox(train.x, 0.1, z - 0.38, 6.5, 0.7, 0.76, "#546e7a", "#37474f", "#455a64");
    drawBox(train.x + 0.3, 0.8, z - 0.28, 1.4, 0.28, 0.56, "#cfd8dc", "#90a4ae", "#b0bec5");
  }

  function drawChicken() {
    const p = state.player;
    if (!p) return;
    const squash = state.mode === "dying" ? 0.45 : 1;
    const x = p.x;
    const z = p.z;
    const y = p.y;
    drawBox(x - 0.28, y, z - 0.22, 0.56, 0.42 * squash, 0.5, "#fff8e1", "#ffe0b2", "#ffecb3");
    drawBox(x - 0.2, y + 0.38 * squash, z - 0.16, 0.4, 0.34 * squash, 0.36, "#fffde7", "#ffe0b2", "#fff8e1");
    drawBox(x - 0.08, y + 0.7 * squash, z - 0.08, 0.16, 0.14 * squash, 0.16, "#e53935", "#b71c1c", "#c62828");
    const beakX = p.facing === "left" ? x - 0.34 : p.facing === "right" ? x + 0.18 : x + 0.16;
    const beakZ = p.facing === "down" ? z - 0.34 : p.facing === "up" ? z + 0.16 : z + 0.02;
    drawBox(beakX, y + 0.46 * squash, beakZ, 0.16, 0.1, 0.12, "#fb8c00", "#ef6c00", "#f57c00");
    const eye = project(x + 0.1, y + 0.58 * squash, z + 0.18);
    ctx.fillStyle = "#212121";
    ctx.beginPath();
    ctx.arc(eye.x, eye.y, 2.4, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawEagle() {
    if (state.eagle <= 0 && !(state.death && state.death.reason === "Eagle")) return;
    const z = state.player.z + 0.2;
    const y = 2.4 - Math.min(state.eagle, 0.4) * 3;
    drawBox(state.player.x - 0.7, y, z - 0.2, 1.4, 0.18, 0.4, "#6d4c41", "#4e342e", "#5d4037");
    drawBox(state.player.x - 0.18, y - 0.1, z - 0.12, 0.36, 0.28, 0.3, "#8d6e63", "#5d4037", "#6d4c41");
  }

  function visibleLanes() {
    const lanes = [];
    const from = Math.floor(state.cameraZ) - 10;
    const to = Math.floor(state.cameraZ) + 18;
    for (let z = from; z <= to; z += 1) {
      const lane = laneAt(z);
      if (lane) lanes.push(lane);
    }
    return lanes.sort((a, b) => b.z - a.z);
  }

  function drawWorld() {
    const sky = ctx.createLinearGradient(0, 0, 0, viewH);
    sky.addColorStop(0, "#81d4fa");
    sky.addColorStop(0.55, "#b3e5fc");
    sky.addColorStop(1, "#dcedc8");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, viewW, viewH);

    ctx.save();
    if (state.shake > 0) {
      ctx.translate(rand(-6, 6) * state.shake, rand(-6, 6) * state.shake);
    }

    const lanes = visibleLanes();
    for (const lane of lanes) drawTile(lane);

    const sprites = [];
    for (const lane of lanes) {
      for (const x of lane.blockers) sprites.push({ z: lane.z, draw: () => drawTree(x, lane.z) });
      if (lane.sideTrees) {
        for (const x of lane.sideTrees) {
          if (lane.type === "grass" || lane.apron) sprites.push({ z: lane.z, draw: () => drawTree(x, lane.z) });
        }
      }
      for (const x of lane.coins) sprites.push({ z: lane.z + 0.01, draw: () => drawCoin(x, lane.z) });
      for (const log of lane.logs) sprites.push({ z: lane.z + 0.02, draw: () => drawLog(log, lane.z) });
      for (const vehicle of lane.vehicles) sprites.push({ z: lane.z + 0.03, draw: () => drawVehicle(vehicle, lane.z) });
      if (lane.train) sprites.push({ z: lane.z + 0.04, draw: () => drawTrain(lane.train, lane.z) });
    }
    sprites.sort((a, b) => b.z - a.z);
    for (const sprite of sprites) sprite.draw();
    drawChicken();
    drawEagle();

    for (const p of state.particles) {
      const pos = project(p.x, Math.max(p.y, 0), p.z);
      ctx.globalAlpha = clamp(p.life * 2, 0, 1);
      ctx.fillStyle = p.color;
      ctx.fillRect(pos.x, pos.y, 6, 6);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  function update(dt) {
    state.time += dt;
    if (state.shake > 0) state.shake = Math.max(0, state.shake - dt);
    updateParticles(dt);
    if (state.mode === "menu") {
      state.cameraZ = 1.8 + Math.sin(state.time * 0.25) * 0.25;
      ensureWorld();
      return;
    }
    if (state.mode === "dying") {
      state.death.t += dt;
      updateMovers(dt * 0.2);
      if (state.death.t > 0.85) showGameOver(state.death.reason);
      return;
    }
    if (state.mode !== "playing") return;
    updateMovers(dt);
    updatePlayer(dt);
    if (state.mode === "playing") updateCamera(dt);
    ensureWorld();
  }

  function frame(ts) {
    const dt = Math.min(0.033, (ts - lastTs) / 1000 || 0.016);
    lastTs = ts;
    if (!state.player) {
      state.player = { x: 0, z: 0, y: 0, facing: "up" };
      ensureWorld();
    }
    update(dt);
    drawWorld();
    requestAnimationFrame(frame);
  }

  function wantsRestart(code) {
    return code === "Enter" || code === "Space" || code === "ArrowUp" || code === "KeyW";
  }

  function onDir(dir) {
    ensureAudio();
    if (state.mode === "menu" || state.mode === "gameover") {
      resetGame();
      return;
    }
    startHop(dir);
  }

  window.addEventListener("resize", resize);
  window.addEventListener("keydown", (event) => {
    if (event.code === "KeyM") {
      state.muted = !state.muted;
      muteBtn.textContent = state.muted ? "Sound off" : "Sound on";
      return;
    }
    if (wantsRestart(event.code) && state.mode !== "playing" && state.mode !== "dying") {
      event.preventDefault();
      ensureAudio();
      resetGame();
      return;
    }
    const dir = keys[event.code];
    if (!dir) return;
    event.preventDefault();
    onDir(dir);
  });

  canvas.addEventListener("pointerdown", (event) => {
    swipe = { x: event.clientX, y: event.clientY };
  });
  canvas.addEventListener("pointerup", (event) => {
    if (!swipe) return;
    const dx = event.clientX - swipe.x;
    const dy = event.clientY - swipe.y;
    swipe = null;
    if (Math.hypot(dx, dy) < 24) {
      if (state.mode !== "playing") {
        ensureAudio();
        resetGame();
      } else {
        onDir("up");
      }
      return;
    }
    if (Math.abs(dx) > Math.abs(dy)) onDir(dx > 0 ? "right" : "left");
    else onDir(dy > 0 ? "down" : "up");
  });

  document.getElementById("play").addEventListener("click", () => {
    ensureAudio();
    resetGame();
  });
  document.getElementById("retry").addEventListener("click", () => {
    ensureAudio();
    resetGame();
  });
  muteBtn.addEventListener("click", () => {
    state.muted = !state.muted;
    muteBtn.textContent = state.muted ? "Sound off" : "Sound on";
  });
  pad.addEventListener("pointerdown", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    event.preventDefault();
    onDir(button.dataset.dir);
  });

  bestEl.textContent = String(state.best);
  resize();
  requestAnimationFrame(frame);
})();
