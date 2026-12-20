(() => {
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const hud = document.getElementById("hud");
  const menu = document.getElementById("menu");
  const gameover = document.getElementById("gameover");
  const pad = document.getElementById("pad");
  const catScoreEl = document.getElementById("cat-score");
  const dogScoreEl = document.getElementById("dog-score");
  const timerEl = document.getElementById("timer");
  const resultTitle = document.getElementById("result-title");
  const resultKicker = document.getElementById("result-kicker");
  const finalCat = document.getElementById("final-cat");
  const finalDog = document.getElementById("final-dog");
  const muteBtn = document.getElementById("mute");
  const pickCat = document.getElementById("pick-cat");
  const pickDog = document.getElementById("pick-dog");
  const rematchCat = document.getElementById("rematch-cat");
  const rematchDog = document.getElementById("rematch-dog");

  const MATCH_TIME = 45;
  const GRAVITY = 1700;

  const state = {
    mode: "menu",
    side: "cat",
    muted: false,
    timeLeft: MATCH_TIME,
    treats: [],
    particles: [],
    spawnTimer: 0,
    cat: null,
    dog: null,
    keys: { left: false, right: false, jump: false, special: false },
    time: 0,
  };

  let viewW = 0;
  let viewH = 0;
  let groundY = 0;
  let audioCtx = null;
  let lastTs = 0;

  function rand(min, max) {
    return min + Math.random() * (max - min);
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
    groundY = viewH - (viewW < 860 ? 150 : 78);
  }

  function layout() {
    const mid = viewW / 2;
    const fenceW = Math.min(300, viewW * 0.36);
    const roofW = Math.min(120, viewW * 0.22);
    const tableW = Math.min(130, viewW * 0.22);
    const branchW = Math.min(110, viewW * 0.22);
    return {
      fence: { x: mid - fenceW / 2, y: groundY - 92, w: fenceW, h: 16, kind: "fence" },
      roof: { x: 16, y: groundY - 136, w: roofW, h: 16, kind: "roof" },
      table: { x: viewW - tableW - 16, y: groundY - 128, w: tableW, h: 16, kind: "table" },
      branch: { x: mid - branchW / 2, y: groundY - 188, w: branchW, h: 16, kind: "branch" },
    };
  }

  function platforms() {
    const spots = layout();
    return [
      { x: 0, y: groundY, w: viewW, h: 90, kind: "ground" },
      spots.fence,
      spots.roof,
      spots.table,
      spots.branch,
    ];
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

  function makeActor(kind, x) {
    return {
      kind,
      x,
      y: groundY - 28,
      vx: 0,
      vy: 0,
      w: kind === "cat" ? 46 : 56,
      h: kind === "cat" ? 40 : 44,
      facing: kind === "cat" ? 1 : -1,
      onGround: false,
      stun: 0,
      cooldown: 0,
      special: 0,
      score: 0,
      jumpLock: false,
    };
  }

  function updateHud() {
    catScoreEl.textContent = String(state.cat ? state.cat.score : 0);
    dogScoreEl.textContent = String(state.dog ? state.dog.score : 0);
    timerEl.textContent = String(Math.ceil(state.timeLeft));
  }

  function burst(x, y, color) {
    for (let i = 0; i < 10; i += 1) {
      state.particles.push({
        x,
        y,
        vx: rand(-140, 140),
        vy: rand(-220, -40),
        life: rand(0.25, 0.55),
        color,
      });
    }
  }

  function spawnTreat() {
    const spots = platforms().filter((p) => p.kind !== "ground");
    const spot = spots[Math.floor(Math.random() * spots.length)];
    const onGround = Math.random() < 0.35;
    state.treats.push({
      x: onGround ? rand(40, viewW - 40) : spot.x + rand(16, spot.w - 16),
      y: onGround ? groundY - 16 : spot.y - 16,
      kind: Math.random() < 0.5 ? "fish" : "bone",
    });
  }

  function resetMatch() {
    state.mode = "playing";
    state.timeLeft = MATCH_TIME;
    state.treats = [];
    state.particles = [];
    state.spawnTimer = 0.2;
    state.cat = makeActor("cat", viewW * 0.22);
    state.dog = makeActor("dog", viewW * 0.78);
    for (let i = 0; i < 3; i += 1) spawnTreat();
    hud.classList.remove("hidden");
    menu.classList.add("hidden");
    gameover.classList.add("hidden");
    pad.classList.remove("hidden");
    updateHud();
  }

  function endMatch() {
    state.mode = "gameover";
    const cat = state.cat.score;
    const dog = state.dog.score;
    if (cat === dog) {
      resultKicker.textContent = "Even match";
      resultTitle.textContent = "It's a tie";
    } else if (cat > dog) {
      resultKicker.textContent = "Cat wins";
      resultTitle.textContent = "Paws up";
    } else {
      resultKicker.textContent = "Dog wins";
      resultTitle.textContent = "Good dog";
    }
    finalCat.textContent = String(cat);
    finalDog.textContent = String(dog);
    gameover.classList.remove("hidden");
    pad.classList.add("hidden");
  }

  function tryJump(actor) {
    if (!actor.onGround || actor.stun > 0 || actor.jumpLock) return;
    actor.vy = actor.kind === "cat" ? -820 : -700;
    actor.onGround = false;
    actor.jumpLock = true;
    beep(actor.kind === "cat" ? 520 : 280, 0.07, "square", 0.03);
  }

  function trySpecial(actor, other) {
    if (actor.cooldown > 0 || actor.stun > 0) return;
    actor.cooldown = actor.kind === "cat" ? 1.1 : 1.4;
    actor.special = 0.22;
    if (actor.kind === "cat") {
      actor.vx = actor.facing * 560;
      actor.vy = Math.min(actor.vy, -180);
      beep(700, 0.08, "triangle", 0.04);
      if (Math.hypot(actor.x - other.x, actor.y - other.y) < 58) {
        other.stun = 0.45;
        other.vx = actor.facing * 220;
        if (other.score > 0 && actor.score >= 0) {
          other.score -= 1;
          actor.score += 1;
          burst(other.x, other.y - 20, "#ffe082");
        }
      }
    } else {
      beep(180, 0.14, "sawtooth", 0.05);
      if (Math.hypot(actor.x - other.x, actor.y - other.y) < 120) {
        other.stun = 0.8;
        other.vx = Math.sign(other.x - actor.x || 1) * 180;
        burst(actor.x + actor.facing * 30, actor.y - 24, "#fff8ea");
      }
    }
  }

  function collidePlatforms(actor, dt) {
    actor.onGround = false;
    const feet = actor.y;
    const prevFeet = actor.y - actor.vy * dt;
    for (const platform of platforms()) {
      const within = actor.x + actor.w * 0.35 > platform.x && actor.x - actor.w * 0.35 < platform.x + platform.w;
      if (!within) continue;
      if (actor.vy >= 0 && prevFeet <= platform.y + 4 && feet >= platform.y) {
        actor.y = platform.y;
        actor.vy = 0;
        actor.onGround = true;
      }
    }
  }

  function collectTreats(actor) {
    state.treats = state.treats.filter((treat) => {
      if (Math.hypot(actor.x - treat.x, actor.y - 16 - treat.y) > 28) return true;
      const bonus = (actor.kind === "cat" && treat.kind === "fish") || (actor.kind === "dog" && treat.kind === "bone") ? 2 : 1;
      actor.score += bonus;
      burst(treat.x, treat.y, treat.kind === "fish" ? "#4fc3f7" : "#ffe0b2");
      beep(treat.kind === "fish" ? 760 : 340, 0.08, "triangle", 0.04);
      updateHud();
      return false;
    });
  }

  function controlPlayer(actor, dt) {
    if (actor.stun > 0) return;
    let axis = 0;
    if (state.keys.left) axis -= 1;
    if (state.keys.right) axis += 1;
    const speed = actor.kind === "cat" ? 280 : 330;
    actor.vx = axis * speed;
    if (axis) actor.facing = axis;
    if (state.keys.jump) tryJump(actor);
    if (state.keys.special) {
      trySpecial(actor, actor.kind === "cat" ? state.dog : state.cat);
      state.keys.special = false;
    }
  }

  function controlAI(actor, other, dt) {
    if (actor.stun > 0) return;
    let target = null;
    let best = Infinity;
    for (const treat of state.treats) {
      const prefer = (actor.kind === "cat" && treat.kind === "fish") || (actor.kind === "dog" && treat.kind === "bone") ? 0.7 : 1;
      const dist = Math.hypot(treat.x - actor.x, treat.y - actor.y) * prefer;
      if (dist < best) {
        best = dist;
        target = treat;
      }
    }
    if (!target) target = { x: other.x, y: other.y };
    const dx = target.x - actor.x;
    const speed = actor.kind === "cat" ? 220 : 260;
    actor.vx = clamp(dx, -speed, speed);
    if (Math.abs(dx) > 8) actor.facing = dx > 0 ? 1 : -1;
    if (actor.onGround && target.y < actor.y - 24) tryJump(actor);
    if (
      Math.hypot(actor.x - other.x, actor.y - other.y) < (actor.kind === "dog" ? 110 : 54) &&
      actor.cooldown <= 0 &&
      Math.random() < 0.04
    ) {
      trySpecial(actor, other);
    }
  }

  function updateActor(actor, dt) {
    actor.stun = Math.max(0, actor.stun - dt);
    actor.cooldown = Math.max(0, actor.cooldown - dt);
    actor.special = Math.max(0, actor.special - dt);
    if (actor.stun > 0) actor.vx *= 0.9;
    actor.vy += GRAVITY * dt;
    actor.x = clamp(actor.x + actor.vx * dt, 24, viewW - 24);
    actor.y += actor.vy * dt;
    collidePlatforms(actor, dt);
    if (actor.onGround) actor.jumpLock = false;
    if (actor.y > viewH + 40) {
      actor.y = groundY;
      actor.vy = 0;
    }
    collectTreats(actor);
  }

  function update(dt) {
    state.time += dt;
    if (state.mode !== "playing") return;
    state.timeLeft -= dt;
    state.spawnTimer -= dt;
    if (state.spawnTimer <= 0 && state.treats.length < 4) {
      spawnTreat();
      state.spawnTimer = 1.15;
    }
    const player = state.side === "cat" ? state.cat : state.dog;
    const rival = state.side === "cat" ? state.dog : state.cat;
    controlPlayer(player, dt);
    controlAI(rival, player, dt);
    updateActor(state.cat, dt);
    updateActor(state.dog, dt);
    state.particles = state.particles.filter((p) => {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 500 * dt;
      return p.life > 0;
    });
    updateHud();
    if (state.timeLeft <= 0) endMatch();
  }

  function drawBackground() {
    const sky = ctx.createLinearGradient(0, 0, 0, viewH);
    sky.addColorStop(0, "#81d4fa");
    sky.addColorStop(0.55, "#c5e1a5");
    sky.addColorStop(1, "#7cb342");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, viewW, viewH);
    ctx.fillStyle = "#fff59d";
    ctx.beginPath();
    ctx.arc(viewW * 0.82, 78, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#558b2f";
    ctx.fillRect(0, groundY, viewW, viewH - groundY);
    ctx.fillStyle = "#33691e";
    ctx.fillRect(0, groundY, viewW, 8);
  }

  function drawScenery() {
    const spots = layout();
    ctx.fillStyle = "#6d4c41";
    ctx.fillRect(viewW / 2 - 8, spots.fence.y, 16, groundY - spots.fence.y);
    ctx.fillStyle = "#8d6e63";
    ctx.fillRect(spots.fence.x, spots.fence.y, spots.fence.w, spots.fence.h);
    ctx.fillStyle = "#5d4037";
    ctx.fillRect(spots.roof.x + 8, spots.roof.y, spots.roof.w - 16, groundY - spots.roof.y);
    ctx.fillStyle = "#c62828";
    ctx.fillRect(spots.roof.x, spots.roof.y, spots.roof.w, spots.roof.h);
    ctx.fillStyle = "#4e342e";
    ctx.fillRect(spots.table.x + 12, spots.table.y, 16, groundY - spots.table.y);
    ctx.fillRect(spots.table.x + spots.table.w - 28, spots.table.y, 16, groundY - spots.table.y);
    ctx.fillStyle = "#a1887f";
    ctx.fillRect(spots.table.x, spots.table.y, spots.table.w, spots.table.h);
    ctx.fillStyle = "#2e7d32";
    ctx.beginPath();
    ctx.arc(viewW / 2 + 16, spots.branch.y - 22, Math.min(46, viewW * 0.08), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#6d4c41";
    ctx.fillRect(viewW / 2 + 8, spots.branch.y, 14, groundY - spots.branch.y);
    ctx.fillStyle = "#8d6e63";
    ctx.fillRect(spots.branch.x, spots.branch.y, spots.branch.w, spots.branch.h);
  }

  function drawTreat(treat) {
    if (treat.kind === "fish") {
      ctx.fillStyle = "#29b6f6";
      ctx.beginPath();
      ctx.ellipse(treat.x, treat.y, 12, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(treat.x + 10, treat.y);
      ctx.lineTo(treat.x + 18, treat.y - 6);
      ctx.lineTo(treat.x + 18, treat.y + 6);
      ctx.fill();
    } else {
      ctx.fillStyle = "#ffe0b2";
      ctx.fillRect(treat.x - 12, treat.y - 4, 24, 8);
      ctx.beginPath();
      ctx.arc(treat.x - 12, treat.y - 5, 5, 0, Math.PI * 2);
      ctx.arc(treat.x - 12, treat.y + 5, 5, 0, Math.PI * 2);
      ctx.arc(treat.x + 12, treat.y - 5, 5, 0, Math.PI * 2);
      ctx.arc(treat.x + 12, treat.y + 5, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawActor(actor) {
    ctx.save();
    ctx.translate(actor.x, actor.y);
    ctx.scale(actor.facing, 1);
    if (actor.stun > 0) ctx.globalAlpha = 0.55;
    if (actor.kind === "cat") {
      ctx.fillStyle = "#ffb74d";
      ctx.fillRect(-20, -34, 40, 28);
      ctx.beginPath();
      ctx.moveTo(-18, -34);
      ctx.lineTo(-14, -50);
      ctx.lineTo(-4, -34);
      ctx.moveTo(4, -34);
      ctx.lineTo(14, -50);
      ctx.lineTo(18, -34);
      ctx.fill();
      ctx.fillStyle = "#fb8c00";
      ctx.fillRect(-16, -28, 8, 4);
      ctx.fillRect(2, -22, 10, 4);
      ctx.fillStyle = "#1b2430";
      ctx.fillRect(-10, -24, 4, 5);
      ctx.fillRect(6, -24, 4, 5);
      ctx.fillStyle = "#fff8ea";
      ctx.fillRect(-4, -16, 8, 4);
      ctx.strokeStyle = "#ffb74d";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-20, -14);
      ctx.quadraticCurveTo(-36, -28, -30, -6);
      ctx.stroke();
      ctx.fillStyle = "#ef6c00";
      ctx.fillRect(-16, -8, 8, 8);
      ctx.fillRect(8, -8, 8, 8);
    } else {
      ctx.fillStyle = "#8d6e63";
      ctx.fillRect(-26, -36, 50, 30);
      ctx.fillRect(12, -48, 22, 20);
      ctx.fillStyle = "#6d4c41";
      ctx.fillRect(14, -56, 10, 14);
      ctx.fillRect(24, -54, 10, 12);
      ctx.fillStyle = "#5d4037";
      ctx.fillRect(28, -40, 10, 8);
      ctx.fillStyle = "#1b2430";
      ctx.fillRect(22, -42, 4, 5);
      ctx.fillStyle = "#3e2723";
      ctx.fillRect(-22, -10, 10, 10);
      ctx.fillRect(10, -10, 10, 10);
      ctx.strokeStyle = "#8d6e63";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(-26, -24);
      ctx.quadraticCurveTo(-40, -40, -34, -18);
      ctx.stroke();
    }
    if (actor.special > 0) {
      ctx.strokeStyle = actor.kind === "cat" ? "#ffe082" : "#fff8ea";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(24, -24, actor.kind === "cat" ? 20 : 34, -0.8, 0.8);
      ctx.stroke();
    }
    ctx.restore();
  }

  function draw() {
    drawBackground();
    drawScenery();
    for (const treat of state.treats) drawTreat(treat);
    if (state.cat && state.dog) {
      const playerIsCat = state.side === "cat";
      drawActor(playerIsCat ? state.dog : state.cat);
      drawActor(playerIsCat ? state.cat : state.dog);
    }
    for (const p of state.particles) {
      ctx.globalAlpha = clamp(p.life * 2, 0, 1);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x, p.y, 5, 5);
      ctx.globalAlpha = 1;
    }
    if (state.mode === "menu") {
      if (!state.cat) {
        state.cat = makeActor("cat", viewW * 0.28);
        state.dog = makeActor("dog", viewW * 0.72);
      }
      state.cat.x = viewW * 0.28;
      state.dog.x = viewW * 0.72;
      state.cat.y = groundY;
      state.dog.y = groundY;
      drawActor(state.cat);
      drawActor(state.dog);
    }
  }

  function frame(ts) {
    const dt = Math.min(0.033, (ts - lastTs) / 1000 || 0.016);
    lastTs = ts;
    update(dt);
    draw();
    requestAnimationFrame(frame);
  }

  function setSide(side) {
    state.side = side;
    pickCat.classList.toggle("selected", side === "cat");
    pickDog.classList.toggle("selected", side === "dog");
    rematchCat.classList.toggle("selected", side === "cat");
    rematchDog.classList.toggle("selected", side === "dog");
  }

  function startMatch() {
    ensureAudio();
    resetMatch();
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
      startMatch();
      return;
    }
    if (event.code === "ArrowLeft" || event.code === "KeyA") state.keys.left = true;
    if (event.code === "ArrowRight" || event.code === "KeyD") state.keys.right = true;
    if (event.code === "ArrowUp" || event.code === "KeyW" || event.code === "Space") {
      event.preventDefault();
      state.keys.jump = true;
    }
    if (event.code === "KeyE" || event.code === "ShiftLeft") state.keys.special = true;
  });
  window.addEventListener("keyup", (event) => {
    if (event.code === "ArrowLeft" || event.code === "KeyA") state.keys.left = false;
    if (event.code === "ArrowRight" || event.code === "KeyD") state.keys.right = false;
    if (event.code === "ArrowUp" || event.code === "KeyW" || event.code === "Space") state.keys.jump = false;
  });

  pickCat.addEventListener("click", () => setSide("cat"));
  pickDog.addEventListener("click", () => setSide("dog"));
  rematchCat.addEventListener("click", () => setSide("cat"));
  rematchDog.addEventListener("click", () => setSide("dog"));
  document.getElementById("play").addEventListener("click", startMatch);
  document.getElementById("retry").addEventListener("click", startMatch);
  muteBtn.addEventListener("click", () => {
    state.muted = !state.muted;
    muteBtn.textContent = state.muted ? "Sound off" : "Sound on";
  });
  pad.addEventListener("pointerdown", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    event.preventDefault();
    const act = button.dataset.act;
    if (act === "left") state.keys.left = true;
    if (act === "right") state.keys.right = true;
    if (act === "jump") state.keys.jump = true;
    if (act === "special") state.keys.special = true;
  });
  pad.addEventListener("pointerup", () => {
    state.keys.left = false;
    state.keys.right = false;
    state.keys.jump = false;
  });
  pad.addEventListener("pointerleave", () => {
    state.keys.left = false;
    state.keys.right = false;
    state.keys.jump = false;
  });

  setSide("cat");
  resize();
  requestAnimationFrame(frame);
})();
