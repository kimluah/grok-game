(() => {
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const hud = document.getElementById("hud");
  const menu = document.getElementById("menu");
  const gameover = document.getElementById("gameover");
  const pad = document.getElementById("pad");
  const hitsEl = document.getElementById("hits");
  const catchesEl = document.getElementById("catches");
  const ammoEl = document.getElementById("ammo");
  const timerEl = document.getElementById("timer");
  const resultTitle = document.getElementById("result-title");
  const resultKicker = document.getElementById("result-kicker");
  const finalHits = document.getElementById("final-hits");
  const finalCatches = document.getElementById("final-catches");
  const muteBtn = document.getElementById("mute");

  const MATCH_TIME = 50;
  const GRAVITY = 280;

  function throwPower(charge) {
    return Math.max(1100, viewW * 1.28) + Math.max(charge, 0.55) * 260;
  }

  const state = {
    mode: "menu",
    muted: false,
    hits: 0,
    catches: 0,
    ammo: "fish",
    timeLeft: MATCH_TIME,
    aim: -0.35,
    charge: 0,
    charging: false,
    cooldown: 0,
    wind: 0,
    shots: [],
    particles: [],
    cat: { x: 0, y: 0 },
    dog: { x: 0, y: 0, vx: 80, vy: 0, dir: -1, stun: 0, catchFlash: 0, onGround: true },
    time: 0,
  };

  let viewW = 0;
  let viewH = 0;
  let groundY = 0;
  let audioCtx = null;
  let lastTs = 0;
  let pointer = null;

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
    groundY = viewH - (viewW < 860 ? 140 : 86);
    state.cat.x = Math.max(78, viewW * 0.14);
    state.cat.y = groundY - 54;
    if (!state.dog.x) state.dog.x = viewW * 0.74;
    state.dog.y = groundY;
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
    hitsEl.textContent = String(state.hits);
    catchesEl.textContent = String(state.catches);
    ammoEl.textContent = state.ammo === "fish" ? "Fish" : "Bone";
    pad.querySelectorAll("button").forEach((button) => {
      button.classList.toggle("selected", button.dataset.act === state.ammo);
    });
    timerEl.textContent = String(Math.ceil(state.timeLeft));
  }

  function burst(x, y, color) {
    for (let i = 0; i < 12; i += 1) {
      state.particles.push({
        x,
        y,
        vx: rand(-160, 160),
        vy: rand(-240, -40),
        life: rand(0.25, 0.55),
        color,
      });
    }
  }

  function setAmmo(kind) {
    state.ammo = kind;
    updateHud();
  }

  function startCharge() {
    if (state.mode !== "playing" || state.cooldown > 0) return;
    state.charging = true;
  }

  function releaseThrow() {
    if (!state.charging || state.mode !== "playing") {
      state.charging = false;
      state.charge = 0;
      return;
    }
    const power = throwPower(state.charge);
    const muzzleX = state.cat.x + 28;
    const muzzleY = state.cat.y - 18;
    state.shots.push({
      x: muzzleX,
      y: muzzleY,
      vx: Math.cos(state.aim) * power,
      vy: Math.sin(state.aim) * power,
      kind: state.ammo,
      spin: 0,
    });
    state.charging = false;
    state.charge = 0;
    state.cooldown = 0.28;
    beep(state.ammo === "fish" ? 640 : 280, 0.08, "triangle", 0.04);
  }

  function resetMatch() {
    state.mode = "playing";
    state.hits = 0;
    state.catches = 0;
    state.ammo = "fish";
    state.timeLeft = MATCH_TIME;
    state.aim = -0.42;
    state.charge = 0;
    state.charging = false;
    state.cooldown = 0;
    state.wind = rand(-40, 40);
    state.shots = [];
    state.particles = [];
    state.dog = {
      x: viewW * 0.74,
      y: groundY,
      vx: 90,
      vy: 0,
      dir: -1,
      stun: 0,
      catchFlash: 0,
      onGround: true,
    };
    hud.classList.remove("hidden");
    menu.classList.add("hidden");
    gameover.classList.add("hidden");
    pad.classList.remove("hidden");
    updateHud();
  }

  function endMatch() {
    state.mode = "gameover";
    if (state.hits === state.catches) {
      resultKicker.textContent = "Even toss";
      resultTitle.textContent = "It's a tie";
    } else if (state.hits > state.catches) {
      resultKicker.textContent = "Cat wins";
      resultTitle.textContent = "Nice throw";
    } else {
      resultKicker.textContent = "Dog wins";
      resultTitle.textContent = "Caught them all";
    }
    finalHits.textContent = String(state.hits);
    finalCatches.textContent = String(state.catches);
    gameover.classList.remove("hidden");
    pad.classList.add("hidden");
  }

  function aimFromPointer(x, y) {
    const dx = x - (state.cat.x + 24);
    const dy = y - (state.cat.y - 18);
    state.aim = clamp(Math.atan2(dy, Math.max(40, dx)), -1.15, 0.35);
  }

  function updateDog(dt) {
    const dog = state.dog;
    dog.stun = Math.max(0, dog.stun - dt);
    dog.catchFlash = Math.max(0, dog.catchFlash - dt);
    if (dog.stun > 0) {
      dog.vx *= 0.86;
    } else {
      const nearest = state.shots.find((shot) => shot.x > dog.x - 180 && shot.x < dog.x + 40);
      if (nearest) {
        const toward = nearest.x < dog.x ? -1 : 1;
        const wantsCatch = nearest.kind === "fish" || Math.random() < 0.45;
        dog.dir = wantsCatch ? toward : -toward;
        dog.vx = dog.dir * (nearest.kind === "bone" ? 210 : 170);
        if (dog.onGround && nearest.y < dog.y - 70 && Math.abs(nearest.x - dog.x) < 90) {
          dog.vy = -520;
          dog.onGround = false;
        }
      } else {
        dog.vx = dog.dir * 120;
        const leftEdge = Math.max(viewW * 0.62, state.cat.x + 220);
        if (dog.x <= leftEdge + 4) dog.dir = 1;
        if (dog.x >= viewW - 54) dog.dir = -1;
      }
    }
    dog.vy += 1600 * dt;
    dog.x = clamp(dog.x + dog.vx * dt, Math.max(viewW * 0.62, state.cat.x + 220), viewW - 36);
    dog.y += dog.vy * dt;
    if (dog.y >= groundY) {
      dog.y = groundY;
      dog.vy = 0;
      dog.onGround = true;
    }
  }

  function updateShots(dt) {
    state.shots = state.shots.filter((shot) => {
      shot.vy += GRAVITY * dt;
      shot.vx += state.wind * dt;
      shot.x += shot.vx * dt;
      shot.y += shot.vy * dt;
      shot.spin += dt * 10;
      const dog = state.dog;
      const mouthX = dog.x + dog.dir * 18;
      const mouthY = dog.y - 34;
      const inFront = dog.dir < 0 ? shot.x < dog.x + 8 : shot.x > dog.x - 8;
      if (inFront && Math.hypot(shot.x - mouthX, shot.y - mouthY) < 14 && dog.stun <= 0 && Math.random() < 0.55) {
        state.catches += 1;
        dog.catchFlash = 0.45;
        burst(shot.x, shot.y, "#ffe0b2");
        beep(220, 0.1, "square", 0.04);
        updateHud();
        return false;
      }
      if (Math.hypot(shot.x - dog.x, shot.y - (dog.y - 22)) < 38) {
        state.hits += 1;
        dog.stun = shot.kind === "bone" ? 0.7 : 0.4;
        dog.vx = 180;
        burst(shot.x, shot.y, shot.kind === "fish" ? "#4fc3f7" : "#ffe0b2");
        beep(140, 0.12, "sawtooth", 0.05);
        updateHud();
        return false;
      }
      if (shot.y > groundY + 10 || shot.x > viewW + 30 || shot.x < -30) {
        burst(shot.x, Math.min(shot.y, groundY), "#c5e1a5");
        return false;
      }
      return true;
    });
  }

  function update(dt) {
    state.time += dt;
    if (state.mode === "menu") return;
    if (state.mode !== "playing") return;
    state.timeLeft -= dt;
    state.cooldown = Math.max(0, state.cooldown - dt);
    if (state.charging) state.charge = clamp(state.charge + dt * 0.9, 0, 1);
    if (pointer) aimFromPointer(pointer.x, pointer.y);
    updateDog(dt);
    updateShots(dt);
    state.particles = state.particles.filter((p) => {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 520 * dt;
      return p.life > 0;
    });
    updateHud();
    if (state.timeLeft <= 0) endMatch();
  }

  function drawBackground() {
    const sky = ctx.createLinearGradient(0, 0, 0, viewH);
    sky.addColorStop(0, "#81d4fa");
    sky.addColorStop(0.58, "#c5e1a5");
    sky.addColorStop(1, "#7cb342");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, viewW, viewH);
    ctx.fillStyle = "#fff59d";
    ctx.beginPath();
    ctx.arc(viewW * 0.84, 72, 32, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#558b2f";
    ctx.fillRect(0, groundY, viewW, viewH - groundY);
    ctx.fillStyle = "#6d4c41";
    ctx.fillRect(state.cat.x - 34, state.cat.y, 78, groundY - state.cat.y);
    ctx.fillStyle = "#8d6e63";
    ctx.fillRect(state.cat.x - 42, state.cat.y - 8, 94, 14);
  }

  function drawCat() {
    const x = state.cat.x;
    const y = state.cat.y;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = "#ffb74d";
    ctx.fillRect(-18, -36, 38, 28);
    ctx.beginPath();
    ctx.moveTo(-16, -36);
    ctx.lineTo(-12, -52);
    ctx.lineTo(-2, -36);
    ctx.moveTo(4, -36);
    ctx.lineTo(12, -52);
    ctx.lineTo(16, -36);
    ctx.fill();
    ctx.fillStyle = "#1b2430";
    ctx.fillRect(-8, -26, 4, 5);
    ctx.fillRect(6, -26, 4, 5);
    ctx.strokeStyle = "#ffb74d";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-18, -16);
    ctx.quadraticCurveTo(-34, -28, -28, -8);
    ctx.stroke();
    ctx.restore();

    const previewPower = throwPower(state.charging ? state.charge : 0.55);
    let px = x + 28;
    let py = y - 18;
    let pvx = Math.cos(state.aim) * previewPower;
    let pvy = Math.sin(state.aim) * previewPower;
    ctx.fillStyle = "rgba(255,248,234,0.9)";
    for (let i = 0; i < 22; i += 1) {
      pvy += GRAVITY * 0.045;
      pvx += state.wind * 0.045;
      px += pvx * 0.045;
      py += pvy * 0.045;
      if (py > groundY) break;
      ctx.beginPath();
      ctx.arc(px, py, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    if (state.charging) {
      ctx.fillStyle = "rgba(28,36,24,0.7)";
      ctx.fillRect(x - 28, y + 16, 70, 8);
      ctx.fillStyle = "#ffe082";
      ctx.fillRect(x - 28, y + 16, 70 * state.charge, 8);
    }
  }

  function drawDog() {
    const dog = state.dog;
    ctx.save();
    ctx.translate(dog.x, dog.y);
    ctx.scale(dog.dir, 1);
    if (dog.stun > 0) ctx.globalAlpha = 0.55;
    ctx.fillStyle = "#8d6e63";
    ctx.fillRect(-26, -36, 50, 30);
    ctx.fillRect(12, -48, 22, 20);
    ctx.fillStyle = "#6d4c41";
    ctx.fillRect(14, -56, 10, 14);
    ctx.fillRect(24, -54, 10, 12);
    ctx.fillStyle = "#1b2430";
    ctx.fillRect(22, -42, 4, 5);
    ctx.fillStyle = "#3e2723";
    ctx.fillRect(-22, -10, 10, 10);
    ctx.fillRect(10, -10, 10, 10);
    if (dog.catchFlash > 0) {
      ctx.fillStyle = "#ffe0b2";
      ctx.fillRect(28, -40, 16, 8);
    }
    ctx.restore();
  }

  function drawShot(shot) {
    ctx.save();
    ctx.translate(shot.x, shot.y);
    ctx.rotate(shot.spin);
    if (shot.kind === "fish") {
      ctx.fillStyle = "#29b6f6";
      ctx.beginPath();
      ctx.ellipse(0, 0, 13, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(10, 0);
      ctx.lineTo(18, -6);
      ctx.lineTo(18, 6);
      ctx.fill();
    } else {
      ctx.fillStyle = "#ffe0b2";
      ctx.fillRect(-12, -4, 24, 8);
      ctx.beginPath();
      ctx.arc(-12, -5, 5, 0, Math.PI * 2);
      ctx.arc(-12, 5, 5, 0, Math.PI * 2);
      ctx.arc(12, -5, 5, 0, Math.PI * 2);
      ctx.arc(12, 5, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function draw() {
    drawBackground();
    drawCat();
    drawDog();
    for (const shot of state.shots) drawShot(shot);
    for (const p of state.particles) {
      ctx.globalAlpha = clamp(p.life * 2, 0, 1);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x, p.y, 5, 5);
      ctx.globalAlpha = 1;
    }
    if (state.mode === "playing") {
      ctx.fillStyle = "rgba(28,36,24,0.7)";
      ctx.font = "14px Trebuchet MS, sans-serif";
      ctx.fillText(`Wind ${state.wind >= 0 ? "→" : "←"} ${Math.abs(Math.round(state.wind))}`, state.cat.x + 58, groundY - 18);
    }
  }

  function frame(ts) {
    const dt = Math.min(0.033, (ts - lastTs) / 1000 || 0.016);
    lastTs = ts;
    update(dt);
    draw();
    requestAnimationFrame(frame);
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
    if (state.mode !== "playing") return;
    if (event.code === "ArrowUp" || event.code === "KeyW") state.aim = clamp(state.aim - 0.06, -1.15, 0.35);
    if (event.code === "ArrowDown" || event.code === "KeyS") state.aim = clamp(state.aim + 0.06, -1.15, 0.35);
    if (event.code === "KeyQ") setAmmo(state.ammo === "fish" ? "bone" : "fish");
    if (event.code === "Space") {
      event.preventDefault();
      startCharge();
    }
  });
  window.addEventListener("keyup", (event) => {
    if (event.code === "Space") releaseThrow();
  });

  canvas.addEventListener("pointermove", (event) => {
    pointer = { x: event.clientX, y: event.clientY };
    if (state.mode === "playing") aimFromPointer(pointer.x, pointer.y);
  });
  canvas.addEventListener("pointerdown", (event) => {
    pointer = { x: event.clientX, y: event.clientY };
    if (state.mode !== "playing") {
      startMatch();
      return;
    }
    aimFromPointer(pointer.x, pointer.y);
    startCharge();
  });
  canvas.addEventListener("pointerup", () => {
    releaseThrow();
  });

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
    setAmmo(button.dataset.act);
  });

  resize();
  requestAnimationFrame(frame);
})();
