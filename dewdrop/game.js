(() => {
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const hud = document.getElementById("hud");
  const menu = document.getElementById("menu");
  const gameover = document.getElementById("gameover");
  const scoreEl = document.getElementById("score");
  const bestEl = document.getElementById("best");
  const dewEl = document.getElementById("dew");
  const dewFill = document.getElementById("dew-fill");
  const finalScoreEl = document.getElementById("final-score");
  const finalBestEl = document.getElementById("final-best");
  const deathReasonEl = document.getElementById("death-reason");
  const muteBtn = document.getElementById("mute");
  const burstBtn = document.getElementById("burst");

  const BEST_KEY = "dewdrop-best";
  const GRAVITY = 1750;
  const BOUNCE = 760;
  const SUPER_BOUNCE = 1120;
  const BURST_BOUNCE = 1280;
  const MOVE_ACCEL = 2400;
  const MAX_SPEED = 460;
  const DEW_MAX = 5;

  const state = {
    mode: "menu",
    score: 0,
    best: Number(localStorage.getItem(BEST_KEY) || 0),
    dew: 0,
    muted: false,
    cameraY: 0,
    nextPlatformY: 0,
    platforms: [],
    dewdrops: [],
    bugs: [],
    particles: [],
    fireflies: [],
    player: null,
    keys: { left: false, right: false },
    pointerX: null,
    time: 0,
    shake: 0,
  };

  let viewW = 0;
  let viewH = 0;
  let audioCtx = null;
  let lastTs = 0;

  function rand(min, max) {
    return min + Math.random() * (max - min);
  }

  function pick(list) {
    return list[Math.floor(Math.random() * list.length)];
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    viewW = window.innerWidth;
    viewH = window.innerHeight;
    canvas.width = Math.floor(viewW * dpr);
    canvas.height = Math.floor(viewH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function worldToScreen(x, y) {
    return {
      x,
      y: viewH - (y - state.cameraY),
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

  function updateHud() {
    scoreEl.textContent = String(state.score);
    bestEl.textContent = String(state.best);
    dewEl.textContent = `${state.dew}/${DEW_MAX}`;
    dewFill.style.width = `${(state.dew / DEW_MAX) * 100}%`;
    burstBtn.disabled = state.dew < DEW_MAX || state.mode !== "playing";
  }

  function burst(x, y, color, count) {
    for (let i = 0; i < count; i += 1) {
      state.particles.push({
        x,
        y,
        vx: rand(-180, 180),
        vy: rand(40, 260),
        life: rand(0.3, 0.7),
        color,
      });
    }
  }

  function platformWidth() {
    return clamp(viewW * 0.22, 92, 148);
  }

  function makePlatform(y, forceType) {
    const width = platformWidth();
    const heightScore = Math.max(0, y);
    let type = forceType;
    if (!type) {
      const roll = Math.random();
      if (heightScore < 400) type = "leaf";
      else if (roll < 0.12) type = "mushroom";
      else if (roll < 0.24) type = "wilt";
      else if (roll < 0.36) type = "moving";
      else if (roll < 0.46 && heightScore > 900) type = "bloom";
      else if (roll < 0.56) type = "silk";
      else type = "leaf";
    }
    const platform = {
      x: rand(16, Math.max(17, viewW - width - 16)),
      y,
      w: width,
      h: type === "mushroom" ? 24 : 18,
      type,
      dir: Math.random() < 0.5 ? 1 : -1,
      speed: rand(50, 110),
      tilt: 0,
      broken: false,
      phase: rand(0, Math.PI * 2),
    };
    state.platforms.push(platform);
    if (Math.random() < 0.34) {
      state.dewdrops.push({
        x: platform.x + platform.w * rand(0.25, 0.75),
        y: y + 28,
        taken: false,
      });
    }
    if (heightScore > 700 && Math.random() < 0.16) {
      state.bugs.push({
        x: platform.x + 10,
        y: y + 18,
        dir: 1,
        platform,
      });
    }
    return platform;
  }

  function ensureWorld() {
    const top = state.cameraY + viewH + 180;
    while (state.nextPlatformY < top) {
      const gap = rand(78, 118) + Math.min(36, state.score / 80);
      state.nextPlatformY += gap;
      makePlatform(state.nextPlatformY);
    }
    const floor = state.cameraY - 80;
    state.platforms = state.platforms.filter((platform) => platform.y > floor && !platform.broken);
    state.dewdrops = state.dewdrops.filter((drop) => drop.y > floor && !drop.taken);
    state.bugs = state.bugs.filter((bug) => bug.platform.y > floor && !bug.platform.broken);
  }

  function resetGame() {
    state.mode = "playing";
    state.score = 0;
    state.dew = 0;
    state.cameraY = 0;
    state.nextPlatformY = 40;
    state.platforms = [];
    state.dewdrops = [];
    state.bugs = [];
    state.particles = [];
    state.shake = 0;
    state.player = {
      x: viewW / 2,
      y: 120,
      vx: 0,
      vy: BOUNCE,
      r: 20,
      squash: 1,
    };
    makePlatform(48, "leaf").x = viewW / 2 - platformWidth() / 2;
    ensureWorld();
    hud.classList.remove("hidden");
    menu.classList.add("hidden");
    gameover.classList.add("hidden");
    burstBtn.classList.remove("hidden");
    updateHud();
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
    burstBtn.classList.add("hidden");
    updateHud();
  }

  function bounceFrom(platform) {
    const player = state.player;
    const center = platform.x + platform.w / 2;
    const offset = clamp((player.x - center) / (platform.w / 2), -1, 1);
    platform.tilt = offset * 0.35;
    player.squash = 0.72;
    if (platform.type === "mushroom") {
      player.vy = SUPER_BOUNCE;
      beep(620, 0.1, "triangle", 0.05);
    } else if (platform.type === "silk") {
      player.vy = BOUNCE * 0.72;
      beep(280, 0.08, "sine", 0.04);
    } else {
      player.vy = BOUNCE;
      beep(480, 0.07, "square", 0.035);
    }
    player.vx += offset * 180;
    burst(player.x, platform.y + 8, platform.type === "mushroom" ? "#ef9a9a" : "#c5e1a5", 8);
    if (platform.type === "wilt") {
      platform.broken = true;
      burst(platform.x + platform.w / 2, platform.y, "#a1887f", 12);
    }
  }

  function trySunburst() {
    if (state.mode !== "playing" || state.dew < DEW_MAX) return;
    state.dew = 0;
    state.player.vy = BURST_BOUNCE;
    state.player.squash = 1.25;
    state.shake = 0.2;
    burst(state.player.x, state.player.y, "#ffe082", 20);
    beep(740, 0.16, "triangle", 0.06);
    updateHud();
  }

  function platformOpen(platform) {
    if (platform.type !== "bloom") return true;
    return Math.sin(state.time * 2.2 + platform.phase) > -0.15;
  }

  function updatePlayer(dt) {
    const player = state.player;
    let axis = 0;
    if (state.keys.left) axis -= 1;
    if (state.keys.right) axis += 1;
    if (state.pointerX != null) {
      const delta = state.pointerX - player.x;
      if (Math.abs(delta) > 8) axis += clamp(delta / 80, -1, 1);
    }
    player.vx += axis * MOVE_ACCEL * dt;
    player.vx *= Math.pow(0.0008, dt);
    player.vx = clamp(player.vx, -MAX_SPEED, MAX_SPEED);
    player.vy -= GRAVITY * dt;
    player.x += player.vx * dt;
    player.y += player.vy * dt;
    player.squash += (1 - player.squash) * Math.min(1, dt * 10);

    if (player.x < -player.r) player.x = viewW + player.r;
    if (player.x > viewW + player.r) player.x = -player.r;

    if (player.vy < 0) {
      for (const platform of state.platforms) {
        if (platform.broken || !platformOpen(platform)) continue;
        const withinX = player.x + player.r * 0.55 > platform.x && player.x - player.r * 0.55 < platform.x + platform.w;
        const top = platform.y + platform.h;
        const feet = player.y - player.r;
        const prevFeet = feet - player.vy * dt;
        if (withinX && prevFeet >= top && feet <= top) {
          player.y = top + player.r;
          bounceFrom(platform);
          break;
        }
      }
    }

    for (const drop of state.dewdrops) {
      if (drop.taken) continue;
      if (Math.hypot(player.x - drop.x, player.y - drop.y) < player.r + 12) {
        drop.taken = true;
        state.dew = Math.min(DEW_MAX, state.dew + 1);
        beep(860, 0.08, "triangle", 0.045);
        burst(drop.x, drop.y, "#81d4fa", 8);
        updateHud();
      }
    }

    for (const bug of state.bugs) {
      if (Math.hypot(player.x - bug.x, player.y - bug.y) < player.r + 10) {
        player.vy = Math.min(player.vy, -220);
        player.vx += bug.dir * 160;
        state.shake = 0.18;
        beep(160, 0.12, "sawtooth", 0.05);
      }
    }

    const height = Math.max(0, Math.floor(player.y - 120));
    if (height > state.score) {
      state.score = height;
      updateHud();
    }

    const targetCam = Math.max(state.cameraY, player.y - viewH * 0.38);
    state.cameraY += (targetCam - state.cameraY) * Math.min(1, dt * 6);

    if (player.y < state.cameraY - 30) {
      showGameOver("Fell through the leaves");
    }
  }

  function updateWorld(dt) {
    for (const platform of state.platforms) {
      platform.tilt *= Math.pow(0.02, dt);
      if (platform.type === "moving") {
        platform.x += platform.dir * platform.speed * dt;
        if (platform.x < 8 || platform.x + platform.w > viewW - 8) platform.dir *= -1;
      }
    }
    for (const bug of state.bugs) {
      bug.x += bug.dir * 46 * dt;
      if (bug.x < bug.platform.x + 8 || bug.x > bug.platform.x + bug.platform.w - 8) bug.dir *= -1;
      bug.y = bug.platform.y + 18;
    }
    state.particles = state.particles.filter((p) => {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy -= 420 * dt;
      return p.life > 0;
    });
    if (state.fireflies.length < 18) {
      state.fireflies.push({
        x: rand(0, viewW),
        y: state.cameraY + rand(0, viewH),
        phase: rand(0, Math.PI * 2),
      });
    }
    for (const fly of state.fireflies) {
      fly.phase += dt * 2;
      fly.x += Math.sin(fly.phase) * 12 * dt;
      fly.y += Math.cos(fly.phase * 0.7) * 8 * dt;
      if (fly.y < state.cameraY - 20) fly.y = state.cameraY + viewH + 20;
    }
    ensureWorld();
  }

  function dawnColors() {
    const t = clamp(state.score / 4000, 0, 1);
    const top = t < 0.5 ? "#1b3a4b" : "#f6c177";
    const mid = t < 0.5 ? "#4f86a6" : "#f4a261";
    const bot = t < 0.5 ? "#7ec8e3" : "#ffe8c2";
    return { top, mid, bot, night: 1 - t };
  }

  function drawBackground() {
    const colors = dawnColors();
    const sky = ctx.createLinearGradient(0, 0, 0, viewH);
    sky.addColorStop(0, colors.top);
    sky.addColorStop(0.55, colors.mid);
    sky.addColorStop(1, colors.bot);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, viewW, viewH);

    ctx.fillStyle = `rgba(255, 236, 179, ${0.18 + (1 - colors.night) * 0.25})`;
    ctx.beginPath();
    ctx.arc(viewW * 0.78, viewH * 0.16, 46, 0, Math.PI * 2);
    ctx.fill();

    for (const fly of state.fireflies) {
      const pos = worldToScreen(fly.x, fly.y);
      ctx.globalAlpha = 0.35 + Math.sin(fly.phase) * 0.25;
      ctx.fillStyle = "#fff3bf";
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  function drawPlatform(platform) {
    if (platform.broken) return;
    const pos = worldToScreen(platform.x, platform.y + platform.h);
    ctx.save();
    ctx.translate(pos.x + platform.w / 2, pos.y + platform.h / 2);
    ctx.rotate(platform.tilt);
    const open = platformOpen(platform);
    if (platform.type === "mushroom") {
      ctx.fillStyle = "#efebe9";
      ctx.fillRect(-8, -2, 16, 16);
      ctx.fillStyle = "#e53935";
      ctx.beginPath();
      ctx.ellipse(0, -6, platform.w * 0.42, 14, 0, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = "#fff8e1";
      ctx.beginPath();
      ctx.arc(-10, -8, 3, 0, Math.PI * 2);
      ctx.arc(8, -10, 2.4, 0, Math.PI * 2);
      ctx.fill();
    } else if (platform.type === "silk") {
      ctx.fillStyle = "rgba(236, 239, 241, 0.92)";
      ctx.beginPath();
      ctx.ellipse(0, 0, platform.w / 2, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.95)";
      ctx.lineWidth = 2;
      for (let i = -2; i <= 2; i += 1) {
        ctx.beginPath();
        ctx.moveTo(i * 16, -10);
        ctx.lineTo(i * 10, 10);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.ellipse(0, 0, platform.w / 2 - 6, 7, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (platform.type === "bloom") {
      ctx.fillStyle = open ? "#f48fb1" : "#ad1457";
      for (let i = 0; i < 6; i += 1) {
        const angle = (Math.PI * 2 * i) / 6;
        ctx.beginPath();
        ctx.ellipse(Math.cos(angle) * (open ? 16 : 8), Math.sin(angle) * (open ? 8 : 4), open ? 14 : 8, 8, angle, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = "#ffe082";
      ctx.beginPath();
      ctx.arc(0, 0, 6, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = platform.type === "wilt" ? "#8d6e63" : platform.type === "moving" ? "#7cb342" : "#43a047";
      ctx.beginPath();
      ctx.ellipse(0, 0, platform.w / 2, 13, 0, 0, Math.PI * 2);
      ctx.fill();
      if (platform.type === "wilt") {
        ctx.strokeStyle = "#5d4037";
        ctx.beginPath();
        ctx.moveTo(-12, -2);
        ctx.lineTo(4, 4);
        ctx.lineTo(14, -3);
        ctx.stroke();
      }
      if (platform.type === "moving") {
        ctx.fillStyle = "#f1f8e9";
        ctx.fillRect(-10, -2, 20, 3);
      }
      ctx.strokeStyle = "rgba(27, 94, 32, 0.55)";
      ctx.beginPath();
      ctx.moveTo(-platform.w / 2 + 8, 0);
      ctx.quadraticCurveTo(0, -6, platform.w / 2 - 8, 0);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawDew(drop) {
    if (drop.taken) return;
    const pos = worldToScreen(drop.x, drop.y);
    ctx.fillStyle = "rgba(179, 229, 252, 0.95)";
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y, 9, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.8)";
    ctx.beginPath();
    ctx.ellipse(pos.x - 2, pos.y - 3, 2, 3, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawBug(bug) {
    const pos = worldToScreen(bug.x, bug.y);
    ctx.fillStyle = "#6d4c41";
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y, 11, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#3e2723";
    ctx.beginPath();
    ctx.arc(pos.x + bug.dir * 8, pos.y - 1, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawPlayer() {
    const player = state.player;
    if (!player) return;
    const pos = worldToScreen(player.x, player.y);
    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.scale(1 / player.squash, player.squash);
    ctx.fillStyle = "rgba(79, 195, 247, 0.96)";
    ctx.beginPath();
    ctx.ellipse(0, 0, player.r, player.r + 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.8)";
    ctx.beginPath();
    ctx.ellipse(-6, -7, 5, 7, -0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#1b2430";
    ctx.beginPath();
    ctx.arc(-6, 2, 2.4, 0, Math.PI * 2);
    ctx.arc(6, 2, 2.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawWorld() {
    ctx.save();
    if (state.shake > 0) ctx.translate(rand(-5, 5) * state.shake, rand(-5, 5) * state.shake);
    drawBackground();
    for (const platform of state.platforms) drawPlatform(platform);
    for (const drop of state.dewdrops) drawDew(drop);
    for (const bug of state.bugs) drawBug(bug);
    drawPlayer();
    for (const p of state.particles) {
      const pos = worldToScreen(p.x, p.y);
      ctx.globalAlpha = clamp(p.life * 2, 0, 1);
      ctx.fillStyle = p.color;
      ctx.fillRect(pos.x, pos.y, 5, 5);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  function update(dt) {
    state.time += dt;
    if (state.shake > 0) state.shake = Math.max(0, state.shake - dt);
    if (state.mode === "menu") {
      state.cameraY = Math.sin(state.time * 0.3) * 12;
      if (!state.player) {
        state.player = { x: viewW / 2, y: 140, vx: 0, vy: 0, r: 20, squash: 1 };
        state.nextPlatformY = 40;
        makePlatform(70, "leaf");
        makePlatform(170, "mushroom");
        makePlatform(270, "leaf");
      }
      return;
    }
    if (state.mode !== "playing") return;
    updateWorld(dt);
    updatePlayer(dt);
  }

  function frame(ts) {
    const dt = Math.min(0.033, (ts - lastTs) / 1000 || 0.016);
    lastTs = ts;
    update(dt);
    drawWorld();
    requestAnimationFrame(frame);
  }

  function startIfNeeded() {
    ensureAudio();
    if (state.mode !== "playing") resetGame();
  }

  window.addEventListener("resize", resize);
  window.addEventListener("keydown", (event) => {
    if (event.code === "KeyM") {
      state.muted = !state.muted;
      muteBtn.textContent = state.muted ? "Sound off" : "Sound on";
      return;
    }
    if ((event.code === "Enter" || event.code === "Space") && state.mode !== "playing") {
      event.preventDefault();
      startIfNeeded();
      return;
    }
    if (event.code === "ArrowLeft" || event.code === "KeyA") state.keys.left = true;
    if (event.code === "ArrowRight" || event.code === "KeyD") state.keys.right = true;
    if (event.code === "Space") {
      event.preventDefault();
      trySunburst();
    }
  });
  window.addEventListener("keyup", (event) => {
    if (event.code === "ArrowLeft" || event.code === "KeyA") state.keys.left = false;
    if (event.code === "ArrowRight" || event.code === "KeyD") state.keys.right = false;
  });

  canvas.addEventListener("pointermove", (event) => {
    state.pointerX = event.clientX;
  });
  canvas.addEventListener("pointerdown", (event) => {
    state.pointerX = event.clientX;
    if (state.mode !== "playing") startIfNeeded();
  });
  canvas.addEventListener("pointerup", () => {
    state.pointerX = null;
  });
  canvas.addEventListener("pointerleave", () => {
    state.pointerX = null;
  });

  document.getElementById("play").addEventListener("click", startIfNeeded);
  document.getElementById("retry").addEventListener("click", startIfNeeded);
  muteBtn.addEventListener("click", () => {
    state.muted = !state.muted;
    muteBtn.textContent = state.muted ? "Sound off" : "Sound on";
  });
  burstBtn.addEventListener("click", trySunburst);

  bestEl.textContent = String(state.best);
  resize();
  requestAnimationFrame(frame);
})();
