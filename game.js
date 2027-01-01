(() => {
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  // HUD Elements
  const ionCountEl = document.getElementById("ionCount");
  const chargeBarEl = document.getElementById("chargeBar");
  const chargeTextEl = document.getElementById("chargeText");
  const healthBarEl = document.getElementById("healthBar");
  const healthTextEl = document.getElementById("healthText");
  const rpmValueEl = document.getElementById("rpmValue");
  const outputValueEl = document.getElementById("outputValue");
  const machineStatusEl = document.getElementById("machineStatus");
  const resonanceValueEl = document.getElementById("resonanceValue");
  const puzzleMsgEl = document.getElementById("puzzleMsg");
  const puzzleStepEls = Array.from(document.querySelectorAll(".p-step"));

  // Logical world dimensions (scaled cleanly to any viewport)
  const WORLD_W = 1280;
  const WORLD_H = 720;

  let dpr = 1;
  let scale = 1;
  let offsetX = 0;
  let offsetY = 0;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(window.innerWidth * dpr);
    canvas.height = Math.floor(window.innerHeight * dpr);

    const sx = window.innerWidth / WORLD_W;
    const sy = window.innerHeight / WORLD_H;
    scale = Math.min(sx, sy);
    offsetX = (window.innerWidth - WORLD_W * scale) * 0.5;
    offsetY = (window.innerHeight - WORLD_H * scale) * 0.5;
  }

  window.addEventListener("resize", resize);
  resize();

  // Input state
  const keys = new Set();
  let interactQueued = false;
  let cycleQueued = false;
  const poleToggleQueue = [];
  window.addEventListener("keydown", (e) => {
    const code = e.code;
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"].includes(code)) {
      e.preventDefault();
    }
    if (code === "KeyE" && !keys.has("KeyE")) {
      interactQueued = true;
    }
    if (code === "KeyQ" && !keys.has("KeyQ")) {
      cycleQueued = true;
    }
    if (!keys.has(code)) {
      if (code === "Digit1") poleToggleQueue.push(0);
      if (code === "Digit2") poleToggleQueue.push(1);
      if (code === "Digit3") poleToggleQueue.push(2);
      if (code === "Digit4") poleToggleQueue.push(3);
    }
    keys.add(code);
    if (code === "KeyR") resetPlayer();
  });
  window.addEventListener("keyup", (e) => keys.delete(e.code));

  // Level Platforms (industrial catwalks around the turbine pit)
  const platforms = [
    // Main lower left & right concrete/steel ledges
    { x: 40, y: 585, w: 320, h: 26, style: "concrete" },
    { x: 920, y: 585, w: 320, h: 26, style: "concrete" },
    // Lower center bridge under flywheel
    { x: 470, y: 600, w: 340, h: 20, style: "catwalk" },
    // Mid-level platforms
    { x: 140, y: 465, w: 220, h: 18, style: "catwalk" },
    { x: 920, y: 465, w: 220, h: 18, style: "catwalk" },
    // Side observation decks flanking the quadrupole machine
    { x: 350, y: 365, w: 140, h: 16, style: "catwalk" },
    { x: 790, y: 365, w: 140, h: 16, style: "catwalk" },
    // Upper catwalks
    { x: 90, y: 265, w: 230, h: 16, style: "catwalk" },
    { x: 960, y: 265, w: 230, h: 16, style: "catwalk" },
    // Top maintenance gantry over the machine
    { x: 520, y: 175, w: 240, h: 16, style: "catwalk" },
  ];

  // Winding Tube control points (smooth cubic Bezier chain curving around the pit)
  const tubeSamples = [];
  const bezierSegments = [
    [
      { x: -30, y: 150 },
      { x: 180, y: 120 },
      { x: 260, y: 310 },
      { x: 175, y: 410 },
    ],
    [
      { x: 175, y: 410 },
      { x: 90, y: 510 },
      { x: 290, y: 625 },
      { x: 465, y: 525 },
    ],
    [
      { x: 465, y: 525 },
      { x: 540, y: 480 },
      { x: 740, y: 480 },
      { x: 815, y: 525 },
    ],
    [
      { x: 815, y: 525 },
      { x: 985, y: 625 },
      { x: 1185, y: 505 },
      { x: 1105, y: 395 },
    ],
    [
      { x: 1105, y: 395 },
      { x: 1025, y: 285 },
      { x: 1100, y: 120 },
      { x: 1310, y: 145 },
    ],
  ];

  function evalCubic(p0, p1, p2, p3, t) {
    const mt = 1 - t;
    const mt2 = mt * mt;
    const t2 = t * t;
    return {
      x: mt2 * mt * p0.x + 3 * mt2 * t * p1.x + 3 * mt * t2 * p2.x + t2 * t * p3.x,
      y: mt2 * mt * p0.y + 3 * mt2 * t * p1.y + 3 * mt * t2 * p2.y + t2 * t * p3.y,
    };
  }

  for (const seg of bezierSegments) {
    const steps = 36;
    for (let i = 0; i < steps; i++) {
      tubeSamples.push(evalCubic(seg[0], seg[1], seg[2], seg[3], i / steps));
    }
  }
  tubeSamples.push(bezierSegments[bezierSegments.length - 1][3]);

  // Solid obstacles (junction boxes, transformer crates, valve blocks)
  const obstacles = [
    { x: 255, y: 547, w: 46, h: 38, kind: "crate", label: "V-01" },
    { x: 965, y: 541, w: 54, h: 44, kind: "valve", label: "P-04" },
    { x: 185, y: 429, w: 38, h: 36, kind: "crate", label: "JB-2" },
    { x: 1055, y: 429, w: 38, h: 36, kind: "crate", label: "JB-3" },
  ];

  // Central Flywheel-Coil Quadrupole Machine
  const machine = {
    x: 640,
    y: 365,
    radius: 106,
    angle: 0,
    speed: 1.55,
    baseSpeed: 1.55,
    boostTimer: 0,
    status: "NOMINAL",
    resonance: 0,
    lastPolarity: null,
    altPair: 0,
    poles: [
      { key: "1", polarity: "N", angle: -Math.PI * 0.75, active: true, glow: 1 },
      { key: "2", polarity: "S", angle: -Math.PI * 0.25, active: false, glow: 0 },
      { key: "3", polarity: "N", angle: Math.PI * 0.25, active: true, glow: 1 },
      { key: "4", polarity: "S", angle: Math.PI * 0.75, active: false, glow: 0 },
    ],
  };

  function getPoleWorldPos(pole) {
    const r = machine.radius - 16;
    return {
      x: machine.x + Math.cos(pole.angle) * r,
      y: machine.y + Math.sin(pole.angle) * r,
    };
  }

  // Puzzle 1: Winding Tube Alternating-Pole Sequence
  const puzzle = {
    sequence: ["N", "S", "N", "S"],
    step: 0,
    progress: 0,
    targetProgress: 0,
    state: "playing", // "playing" | "success" | "fail"
    feedbackTimer: 0,
    failIndex: -1,
  };

  function updatePuzzleHUD(msg, cls = "") {
    puzzleStepEls.forEach((el, idx) => {
      el.className = "p-step";
      if (puzzle.state === "success" || idx < puzzle.step) {
        el.classList.add("done");
      } else if (puzzle.state === "fail" && idx === puzzle.failIndex) {
        el.classList.add("fail");
      } else if (idx === puzzle.step) {
        el.classList.add("active");
      }
    });
    if (msg !== undefined) {
      puzzleMsgEl.textContent = msg;
      puzzleMsgEl.className = `puzzle-msg${cls ? ` ${cls}` : ""}`;
    }
  }

  function resetPuzzle() {
    puzzle.step = 0;
    puzzle.targetProgress = 0;
    puzzle.state = "playing";
    puzzle.failIndex = -1;
    puzzle.feedbackTimer = 0;
    updatePuzzleHUD("Activate alternating poles (1-4 or Q)");
  }

  function submitPuzzlePolarity(polarity) {
    if (puzzle.state === "success") return;
    if (puzzle.state === "fail") {
      puzzle.state = "playing";
      puzzle.failIndex = -1;
    }

    const expected = puzzle.sequence[puzzle.step];
    if (polarity === expected) {
      puzzle.step += 1;
      puzzle.targetProgress = puzzle.step / puzzle.sequence.length;
      if (puzzle.step >= puzzle.sequence.length) {
        puzzle.state = "success";
        player.ions += 3;
        player.charge = Math.min(100, player.charge + 25);
        machine.boostTimer = 5.0;
        const endPt = tubeSamples[tubeSamples.length - 1];
        spawnBurst(Math.min(WORLD_W - 20, endPt.x), endPt.y, "#4effa8");
        spawnBurst(machine.x, machine.y, "#4effa8");
        updatePuzzleHUD("SUCCESS! Ion guided through the tube (+3 Ions)", "success");
        showToast("PUZZLE COMPLETE — ION GUIDED!", "#4effa8");
      } else {
        updatePuzzleHUD(
          `Good! Step ${puzzle.step}/4 — next pole: ${puzzle.sequence[puzzle.step]}`
        );
      }
    } else {
      puzzle.failIndex = puzzle.step;
      puzzle.step = 0;
      puzzle.targetProgress = 0;
      puzzle.state = "fail";
      puzzle.feedbackTimer = 1.6;
      spawnBurst(machine.x, machine.y, "#ff5b6e");
      updatePuzzleHUD(
        `FAILURE! Expected ${expected}, got ${polarity}. Sequence reset.`,
        "fail"
      );
      showToast("WRONG POLARITY — SEQUENCE RESET", "#ff5b6e");
    }
  }

  function registerPoleActivation(polarity) {
    if (machine.lastPolarity && machine.lastPolarity !== polarity) {
      machine.resonance = Math.min(100, machine.resonance + 22);
    } else if (machine.lastPolarity === polarity) {
      machine.resonance = Math.max(0, machine.resonance - 10);
    }
    machine.lastPolarity = polarity;
    submitPuzzlePolarity(polarity);
  }

  // Interactive Quadrupole Machine Access Nodes (press E when near)
  const interactNodes = [
    {
      id: "main",
      x: 640,
      y: 562,
      r: 58,
      label: "OVERCHARGE CORE",
      activeGlow: 0,
    },
    {
      id: "left-coil",
      x: 420,
      y: 332,
      r: 54,
      label: "PULSE COIL A",
      activeGlow: 0,
    },
    {
      id: "right-coil",
      x: 860,
      y: 332,
      r: 54,
      label: "PULSE COIL B",
      activeGlow: 0,
    },
  ];

  let activeNode = null;
  let toast = { text: "", timer: 0, color: "#4de3ff" };

  function showToast(text, color = "#4de3ff") {
    toast = { text, timer: 2.2, color };
  }

  // Player character
  const player = {
    x: 165,
    y: 520,
    w: 28,
    h: 48,
    vx: 0,
    vy: 0,
    facing: 1,
    grounded: false,
    coyote: 0,
    jumpBuffer: 0,
    runCycle: 0,
    squashX: 1,
    squashY: 1,
    health: 100,
    ions: 0,
    charge: 0,
  };

  function resetPlayer() {
    player.x = 165;
    player.y = 520;
    player.vx = 0;
    player.vy = 0;
    player.grounded = false;
    player.facing = 1;
  }

  // Ambient mist / water spray particles
  const mistParticles = Array.from({ length: 48 }, () => ({
    x: Math.random() * WORLD_W,
    y: 560 + Math.random() * 160,
    r: 14 + Math.random() * 34,
    vx: (Math.random() - 0.5) * 18,
    vy: -8 - Math.random() * 16,
    alpha: 0.04 + Math.random() * 0.07,
  }));

  // Ion particles flowing inside the winding tube
  const tubeIons = Array.from({ length: 38 }, (_, i) => ({
    t: i / 38,
    speed: 0.08 + Math.random() * 0.05,
    radius: 2.5 + Math.random() * 2.5,
    offset: (Math.random() - 0.5) * 14,
    hue: Math.random() > 0.35 ? 190 : 210,
  }));

  // Collectible / interactive loose ion particles floating near platforms & quadrupole
  const ionSpawns = [
    { x: 250, y: 428 },
    { x: 185, y: 228 },
    { x: 420, y: 325 },
    { x: 560, y: 138 },
    { x: 640, y: 120 },
    { x: 720, y: 138 },
    { x: 860, y: 325 },
    { x: 1030, y: 428 },
    { x: 1085, y: 228 },
    { x: 640, y: 558 },
    { x: 540, y: 558 },
    { x: 740, y: 558 },
  ];

  const looseIons = ionSpawns.map((p, i) => ({
    baseX: p.x,
    baseY: p.y,
    x: p.x,
    y: p.y,
    vx: 0,
    vy: 0,
    phase: i * 0.85,
    collected: false,
    respawnTimer: 0,
    radius: 7,
  }));

  // Burst sparkles when absorbing an ion
  const bursts = [];

  function spawnBurst(x, y, color = "#5ff2ff") {
    for (let i = 0; i < 12; i++) {
      const a = (Math.PI * 2 * i) / 12 + Math.random() * 0.2;
      const sp = 55 + Math.random() * 90;
      bursts.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0.45 + Math.random() * 0.2,
        maxLife: 0.65,
        color,
      });
    }
  }

  // Update simulation
  let time = 0;
  let lastTs = performance.now();

  function update(dt) {
    time += dt;

    // Handle individual pole toggles (keys 1-4)
    while (poleToggleQueue.length > 0) {
      const idx = poleToggleQueue.shift();
      const pole = machine.poles[idx];
      if (!pole) continue;
      pole.active = !pole.active;
      if (pole.active) {
        registerPoleActivation(pole.polarity);
        const pos = getPoleWorldPos(pole);
        spawnBurst(pos.x, pos.y, pole.polarity === "N" ? "#4de3ff" : "#ff9b42");
        showToast(`POLE ${pole.key} (${pole.polarity}) ACTIVE`, pole.polarity === "N" ? "#4de3ff" : "#ffb84d");
      }
    }

    // Handle alternating pair cycle (key Q)
    if (cycleQueued) {
      cycleQueued = false;
      machine.altPair = machine.altPair === 0 ? 1 : 0;
      const targetPolarity = machine.altPair === 0 ? "N" : "S";
      machine.poles.forEach((p, idx) => {
        p.active = machine.altPair === 0 ? idx % 2 === 0 : idx % 2 === 1;
      });
      registerPoleActivation(targetPolarity);
      spawnBurst(machine.x, machine.y, targetPolarity === "N" ? "#4de3ff" : "#ff9b42");
      showToast(
        machine.altPair === 0 ? "ALT SEQUENCE: N-PAIR (1+3)" : "ALT SEQUENCE: S-PAIR (2+4)",
        targetPolarity === "N" ? "#4de3ff" : "#ffb84d"
      );
    }

    // Smoothly glide the Puzzle Ion along the winding tube
    puzzle.progress += (puzzle.targetProgress - puzzle.progress) * Math.min(1, dt * 4.5);
    if (puzzle.state === "fail" && puzzle.feedbackTimer > 0) {
      puzzle.feedbackTimer = Math.max(0, puzzle.feedbackTimer - dt);
      if (puzzle.feedbackTimer === 0) {
        puzzle.state = "playing";
        puzzle.failIndex = -1;
        updatePuzzleHUD("Try again: match N → S → N → S");
      }
    }

    // Decay resonance slowly and smooth pole glow
    machine.resonance = Math.max(0, machine.resonance - dt * 4.5);
    for (const pole of machine.poles) {
      const target = pole.active ? 1 : 0.15;
      pole.glow += (target - pole.glow) * Math.min(1, dt * 8);
    }

    // Spin flywheel (faster when overcharged/pulsed or at high resonance)
    const resBonus = (machine.resonance / 100) * 1.4;
    if (machine.boostTimer > 0) {
      machine.boostTimer = Math.max(0, machine.boostTimer - dt);
      machine.speed += (4.4 + resBonus - machine.speed) * Math.min(1, dt * 4);
      machine.status = "OVERCHARGED";
    } else {
      machine.speed += (machine.baseSpeed + resBonus - machine.speed) * Math.min(1, dt * 2.5);
      machine.status = machine.resonance >= 55 ? "RESONANT" : "NOMINAL";
    }
    machine.angle += machine.speed * dt;

    // Player horizontal movement
    const moveLeft = keys.has("ArrowLeft") || keys.has("KeyA");
    const moveRight = keys.has("ArrowRight") || keys.has("KeyD");
    const jumpPressed = keys.has("Space") || keys.has("ArrowUp") || keys.has("KeyW");

    const accel = player.grounded ? 1900 : 1250;
    const maxSpeed = 285;
    const friction = player.grounded ? 1650 : 280;

    if (moveLeft) {
      player.vx -= accel * dt;
      player.facing = -1;
    } else if (moveRight) {
      player.vx += accel * dt;
      player.facing = 1;
    } else if (Math.abs(player.vx) <= friction * dt) {
      player.vx = 0;
    } else {
      player.vx -= Math.sign(player.vx) * friction * dt;
    }
    player.vx = Math.max(-maxSpeed, Math.min(maxSpeed, player.vx));

    // Jump buffering & coyote time
    if (jumpPressed) {
      player.jumpBuffer = 0.12;
    } else {
      player.jumpBuffer = Math.max(0, player.jumpBuffer - dt);
    }

    if (player.grounded) {
      player.coyote = 0.1;
    } else {
      player.coyote = Math.max(0, player.coyote - dt);
    }

    if (player.jumpBuffer > 0 && player.coyote > 0) {
      player.vy = -565;
      player.grounded = false;
      player.coyote = 0;
      player.jumpBuffer = 0;
      player.squashX = 0.8;
      player.squashY = 1.24;
    }

    // Gravity
    const prevBottom = player.y + player.h;
    player.vy = Math.min(820, player.vy + 1320 * dt);

    // Horizontal move + solid obstacle collisions
    player.x += player.vx * dt;
    if (player.x < 16) {
      player.x = 16;
      player.vx = 0;
    }
    if (player.x + player.w > WORLD_W - 16) {
      player.x = WORLD_W - 16 - player.w;
      player.vx = 0;
    }

    for (const obs of obstacles) {
      if (
        player.x < obs.x + obs.w &&
        player.x + player.w > obs.x &&
        player.y < obs.y + obs.h &&
        player.y + player.h > obs.y
      ) {
        if (player.vx > 0) {
          player.x = obs.x - player.w;
        } else if (player.vx < 0) {
          player.x = obs.x + obs.w;
        }
        player.vx = 0;
      }
    }

    // Vertical move
    player.y += player.vy * dt;

    // Platform & solid obstacle vertical collisions
    const wasGrounded = player.grounded;
    player.grounded = false;
    const nextBottom = player.y + player.h;

    if (player.vy >= 0) {
      for (const plat of platforms) {
        const withinX = player.x + player.w - 4 > plat.x && player.x + 4 < plat.x + plat.w;
        if (withinX && prevBottom <= plat.y + 8 && nextBottom >= plat.y) {
          player.y = plat.y - player.h;
          if (!wasGrounded && player.vy > 220) {
            player.squashX = 1.22;
            player.squashY = 0.8;
          }
          player.vy = 0;
          player.grounded = true;
          break;
        }
      }
    }

    for (const obs of obstacles) {
      if (
        player.x < obs.x + obs.w &&
        player.x + player.w > obs.x &&
        player.y < obs.y + obs.h &&
        player.y + player.h > obs.y
      ) {
        if (player.vy >= 0 && prevBottom <= obs.y + 10) {
          player.y = obs.y - player.h;
          if (!wasGrounded && player.vy > 220) {
            player.squashX = 1.22;
            player.squashY = 0.8;
          }
          player.vy = 0;
          player.grounded = true;
        } else if (player.vy < 0) {
          player.y = obs.y + obs.h;
          player.vy = 0;
        }
      }
    }

    // Safety respawn if player falls into the lower pit water
    if (player.y > WORLD_H - 20) {
      resetPlayer();
      spawnBurst(player.x + player.w / 2, player.y + player.h / 2, "#4de3ff");
    }

    // Squash & stretch recovery + run animation
    player.squashX += (1 - player.squashX) * Math.min(1, dt * 14);
    player.squashY += (1 - player.squashY) * Math.min(1, dt * 14);
    if (player.grounded && Math.abs(player.vx) > 20) {
      player.runCycle += Math.abs(player.vx) * dt * 0.045;
    } else {
      player.runCycle = 0;
    }

    // Tube ion flow
    for (const ion of tubeIons) {
      ion.t = (ion.t + ion.speed * dt) % 1;
    }

    // Loose interactive ion particles (controlled by active quadrupole poles)
    const px = player.x + player.w * 0.5;
    const py = player.y + player.h * 0.5;
    for (const ion of looseIons) {
      if (ion.collected) {
        ion.respawnTimer -= dt;
        if (ion.respawnTimer <= 0) {
          ion.collected = false;
          ion.x = ion.baseX;
          ion.y = ion.baseY;
          ion.vx = 0;
          ion.vy = 0;
        }
        continue;
      }

      // Gentle spring back toward spawn anchor
      const anchorX = ion.baseX + Math.sin(time * 2.1 + ion.phase) * 7;
      const anchorY = ion.baseY + Math.cos(time * 2.7 + ion.phase) * 9;
      ion.vx += (anchorX - ion.x) * 1.4 * dt;
      ion.vy += (anchorY - ion.y) * 1.4 * dt;

      // Magnetic forces from active quadrupole poles
      for (const pole of machine.poles) {
        if (!pole.active) continue;
        const pos = getPoleWorldPos(pole);
        const dx = pos.x - ion.x;
        const dy = pos.y - ion.y;
        const dist = Math.hypot(dx, dy) || 1;
        if (dist < 320) {
          const strength = ((320 - dist) / 320) * (95 + machine.resonance * 0.9);
          const dir = pole.polarity === "N" ? 1 : -0.65;
          ion.vx += (dx / dist) * strength * dir * dt;
          ion.vy += (dy / dist) * strength * dir * dt;
          // Tangential swirl around the quadrupole
          ion.vx += (-dy / dist) * strength * 0.35 * dt;
          ion.vy += (dx / dist) * strength * 0.35 * dt;
        }
      }

      // Damp and integrate
      ion.vx *= Math.pow(0.28, dt);
      ion.vy *= Math.pow(0.28, dt);
      ion.x += ion.vx * dt;
      ion.y += ion.vy * dt;

      const dx = px - ion.x;
      const dy = py - ion.y;
      if (dx * dx + dy * dy < 32 * 32) {
        ion.collected = true;
        ion.respawnTimer = 6.5;
        player.ions += 1;
        player.charge = Math.min(100, player.charge + 10);
        spawnBurst(ion.x, ion.y);
      }
    }

    // Update bursts
    for (let i = bursts.length - 1; i >= 0; i--) {
      const b = bursts[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.vx *= 0.94;
      b.vy *= 0.94;
      b.life -= dt;
      if (b.life <= 0) bursts.splice(i, 1);
    }

    // Update ambient mist
    for (const m of mistParticles) {
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      if (m.y < 510 || m.x < -50 || m.x > WORLD_W + 50) {
        m.x = Math.random() * WORLD_W;
        m.y = 690 + Math.random() * 40;
      }
    }

    // Find nearest quadrupole interaction node
    activeNode = null;
    for (const node of interactNodes) {
      node.activeGlow = Math.max(0, node.activeGlow - dt * 2.2);
      const dx = px - node.x;
      const dy = py - node.y;
      if (dx * dx + dy * dy <= node.r * node.r) {
        activeNode = node;
      }
    }

    if (interactQueued) {
      interactQueued = false;
      if (activeNode) {
        activeNode.activeGlow = 1;
        machine.boostTimer = 4.2;
        spawnBurst(activeNode.x, activeNode.y, "#ffb84d");
        spawnBurst(machine.x, machine.y, "#4de3ff");

        if (activeNode.id === "main" && player.charge >= 20) {
          const spent = Math.min(player.charge, 40);
          player.charge -= spent;
          showToast(`CORE OVERCHARGED (-${spent}% ION)`, "#ffb84d");
        } else if (activeNode.id === "main") {
          showToast("CORE PULSED — COLLECT MORE IONS", "#4de3ff");
        } else {
          player.charge = Math.min(100, player.charge + 5);
          showToast(`${activeNode.label} ACTIVATED (+5% ION)`, "#4effa8");
        }
      }
    }

    if (toast.timer > 0) {
      toast.timer = Math.max(0, toast.timer - dt);
    }

    // Update HUD text
    ionCountEl.textContent = String(player.ions);
    chargeBarEl.style.width = `${player.charge}%`;
    chargeTextEl.textContent = `${Math.round(player.charge)}%`;
    healthBarEl.style.width = `${player.health}%`;
    healthTextEl.textContent = `${Math.round(player.health)}%`;
    const boostBonus = machine.boostTimer > 0 ? 520 : 0;
    const rpm = Math.round(1420 + boostBonus + Math.sin(time * 1.4) * 18 + player.charge * 0.6);
    const mw = (24.8 + (machine.boostTimer > 0 ? 11.6 : 0) + Math.sin(time * 1.1) * 0.4 + player.charge * 0.05).toFixed(1);
    rpmValueEl.textContent = `${rpm} RPM`;
    outputValueEl.textContent = `${mw} MW`;
    machineStatusEl.textContent = machine.status;
    machineStatusEl.className = `stat-value ${
      machine.boostTimer > 0 ? "amber" : machine.resonance >= 55 ? "green" : "cyan"
    }`;
    resonanceValueEl.textContent = `${Math.round(machine.resonance)}%`;
  }

  // ===== Drawing Helpers =====
  function drawBackground() {
    // Deep cavern gradient
    const bgGrad = ctx.createLinearGradient(0, 0, 0, WORLD_H);
    bgGrad.addColorStop(0, "#0b1e30");
    bgGrad.addColorStop(0.5, "#0d2538");
    bgGrad.addColorStop(0.85, "#071522");
    bgGrad.addColorStop(1, "#040c14");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);

    // Subtle light shafts from upper spillway
    ctx.save();
    for (let i = 0; i < 3; i++) {
      const rx = 260 + i * 320;
      const rayGrad = ctx.createLinearGradient(rx, 0, rx + 120, WORLD_H * 0.85);
      rayGrad.addColorStop(0, "rgba(110, 220, 255, 0.10)");
      rayGrad.addColorStop(0.6, "rgba(77, 227, 255, 0.03)");
      rayGrad.addColorStop(1, "rgba(77, 227, 255, 0)");
      ctx.fillStyle = rayGrad;
      ctx.beginPath();
      ctx.moveTo(rx - 40, 0);
      ctx.lineTo(rx + 85, 0);
      ctx.lineTo(rx + 250, WORLD_H);
      ctx.lineTo(rx + 40, WORLD_H);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Distant vertical concrete turbine pit ribs & arches
    ctx.fillStyle = "#081724";
    for (let x = 0; x <= WORLD_W; x += 160) {
      ctx.fillRect(x - 16, 0, 32, WORLD_H);
    }

    // Background arched concrete rim
    ctx.strokeStyle = "rgba(38, 76, 104, 0.45)";
    ctx.lineWidth = 34;
    ctx.beginPath();
    ctx.arc(640, 390, 490, Math.PI, 0, false);
    ctx.stroke();

    // Background rushing waterfalls inside side shafts
    const shafts = [95, 1185];
    for (const sx of shafts) {
      const wfGrad = ctx.createLinearGradient(sx - 28, 0, sx + 28, 0);
      wfGrad.addColorStop(0, "rgba(40, 140, 200, 0.02)");
      wfGrad.addColorStop(0.5, "rgba(120, 230, 255, 0.22)");
      wfGrad.addColorStop(1, "rgba(40, 140, 200, 0.02)");
      ctx.fillStyle = wfGrad;
      ctx.fillRect(sx - 28, 0, 56, WORLD_H);

      // Animated vertical water streaks
      ctx.strokeStyle = "rgba(175, 244, 255, 0.28)";
      ctx.lineWidth = 2;
      for (let i = 0; i < 6; i++) {
        const lx = sx - 18 + i * 7;
        const offset = (time * (210 + i * 32) + i * 90) % WORLD_H;
        ctx.beginPath();
        ctx.moveTo(lx, offset - 90);
        ctx.lineTo(lx, offset);
        ctx.stroke();
      }
    }

    // Horizontal steel girders
    ctx.fillStyle = "#102436";
    ctx.fillRect(0, 110, WORLD_W, 14);
    ctx.fillRect(0, 290, WORLD_W, 10);
    ctx.fillRect(0, 490, WORLD_W, 12);

    // Warm industrial wall sconces
    const lights = [
      { x: 230, y: 185 },
      { x: 1050, y: 185 },
      { x: 280, y: 405 },
      { x: 1000, y: 405 },
    ];
    for (const l of lights) {
      const g = ctx.createRadialGradient(l.x, l.y, 2, l.x, l.y, 92);
      g.addColorStop(0, "rgba(255, 196, 105, 0.48)");
      g.addColorStop(0.35, "rgba(255, 150, 55, 0.14)");
      g.addColorStop(1, "rgba(255, 150, 55, 0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(l.x, l.y, 92, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#ffd98e";
      ctx.beginPath();
      ctx.arc(l.x, l.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawPitWater() {
    const waterTop = 656;
    const grad = ctx.createLinearGradient(0, waterTop, 0, WORLD_H);
    grad.addColorStop(0, "rgba(38, 178, 224, 0.55)");
    grad.addColorStop(0.4, "rgba(18, 92, 138, 0.85)");
    grad.addColorStop(1, "rgba(6, 28, 46, 0.98)");
    ctx.fillStyle = grad;

    ctx.beginPath();
    ctx.moveTo(0, WORLD_H);
    for (let x = 0; x <= WORLD_W; x += 24) {
      const wave =
        Math.sin(x * 0.025 + time * 3.1) * 4 +
        Math.cos(x * 0.055 - time * 2.2) * 2.5;
      ctx.lineTo(x, waterTop + wave);
    }
    ctx.lineTo(WORLD_W, WORLD_H);
    ctx.closePath();
    ctx.fill();

    // Glowing foam crest
    ctx.strokeStyle = "rgba(158, 244, 255, 0.65)";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    for (let x = 0; x <= WORLD_W; x += 24) {
      const wave =
        Math.sin(x * 0.025 + time * 3.1) * 4 +
        Math.cos(x * 0.055 - time * 2.2) * 2.5;
      if (x === 0) ctx.moveTo(x, waterTop + wave);
      else ctx.lineTo(x, waterTop + wave);
    }
    ctx.stroke();

    // Rising mist puffs
    for (const m of mistParticles) {
      const g = ctx.createRadialGradient(m.x, m.y, 0, m.x, m.y, m.r);
      g.addColorStop(0, `rgba(145, 232, 255, ${m.alpha})`);
      g.addColorStop(1, "rgba(145, 232, 255, 0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function traceTubePath() {
    ctx.beginPath();
    ctx.moveTo(tubeSamples[0].x, tubeSamples[0].y);
    for (let i = 1; i < tubeSamples.length; i++) {
      ctx.lineTo(tubeSamples[i].x, tubeSamples[i].y);
    }
  }

  function drawWindingTube() {
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // Outer steel casing
    traceTubePath();
    ctx.strokeStyle = "#183349";
    ctx.lineWidth = 34;
    ctx.stroke();

    // Dark glass interior
    traceTubePath();
    ctx.strokeStyle = "rgba(8, 36, 56, 0.9)";
    ctx.lineWidth = 24;
    ctx.stroke();

    // Glowing pressurized fluid core
    traceTubePath();
    ctx.strokeStyle = "rgba(44, 196, 255, 0.34)";
    ctx.lineWidth = 18;
    ctx.stroke();

    // Moving flow highlights
    traceTubePath();
    ctx.strokeStyle = "rgba(115, 240, 255, 0.55)";
    ctx.lineWidth = 4;
    ctx.setLineDash([28, 36]);
    ctx.lineDashOffset = -time * 120;
    ctx.stroke();
    ctx.setLineDash([]);

    // Top specular glass highlight
    traceTubePath();
    ctx.strokeStyle = "rgba(215, 248, 255, 0.22)";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Ion particles traveling through the tube
    for (const ion of tubeIons) {
      const idx = Math.min(
        tubeSamples.length - 2,
        Math.floor(ion.t * (tubeSamples.length - 1))
      );
      const p1 = tubeSamples[idx];
      const p2 = tubeSamples[idx + 1];
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const ix = p1.x + nx * Math.sin(ion.t * 28 + ion.offset) * 6;
      const iy = p1.y + ny * Math.sin(ion.t * 28 + ion.offset) * 6;

      ctx.fillStyle = `hsla(${ion.hue}, 100%, 74%, 0.95)`;
      ctx.shadowColor = "#4de3ff";
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(ix, iy, ion.radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.shadowBlur = 0;

    // Guided Puzzle Ion Orb moving along the winding tube
    const pIdx = Math.min(
      tubeSamples.length - 1,
      Math.max(0, Math.round(puzzle.progress * (tubeSamples.length - 1)))
    );
    const pPt = tubeSamples[pIdx];
    const pColor =
      puzzle.state === "success"
        ? "#4effa8"
        : puzzle.state === "fail"
          ? "#ff5b6e"
          : "#ffd166";
    const pGlow = ctx.createRadialGradient(pPt.x, pPt.y, 2, pPt.x, pPt.y, 26);
    pGlow.addColorStop(0, "#ffffff");
    pGlow.addColorStop(0.35, pColor);
    pGlow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = pGlow;
    ctx.beginPath();
    ctx.arc(pPt.x, pPt.y, 26, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(pPt.x, pPt.y, 7, 0, Math.PI * 2);
    ctx.fill();

    // Brass pipe flange joints along the tube
    for (let i = 14; i < tubeSamples.length - 10; i += 24) {
      const p = tubeSamples[i];
      const next = tubeSamples[i + 1];
      const ang = Math.atan2(next.y - p.y, next.x - p.x);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(ang);
      ctx.fillStyle = "#b5843d";
      ctx.strokeStyle = "#4d3312";
      ctx.lineWidth = 1.5;
      ctx.fillRect(-4, -20, 8, 40);
      ctx.strokeRect(-4, -20, 8, 40);
      ctx.fillStyle = "#ffd68a";
      ctx.fillRect(-2, -16, 4, 5);
      ctx.fillRect(-2, 11, 4, 5);
      ctx.restore();
    }

    ctx.restore();
  }

  function drawQuadrupoleMachine() {
    const { x, y, radius, angle } = machine;
    ctx.save();
    ctx.translate(x, y);

    // Ambient magnetic aura behind machine
    const aura = ctx.createRadialGradient(0, 0, 30, 0, 0, radius + 72);
    aura.addColorStop(0, "rgba(77, 227, 255, 0.28)");
    aura.addColorStop(0.55, "rgba(32, 148, 224, 0.12)");
    aura.addColorStop(1, "rgba(32, 148, 224, 0)");
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, 0, radius + 72, 0, Math.PI * 2);
    ctx.fill();

    // Heavy structural mounting frame
    ctx.strokeStyle = "#203c52";
    ctx.lineWidth = 16;
    ctx.beginPath();
    ctx.arc(0, 0, radius + 24, 0, Math.PI * 2);
    ctx.stroke();

    // Support pillars down to the pit
    ctx.fillStyle = "#183044";
    ctx.fillRect(-radius - 26, 20, 18, 225);
    ctx.fillRect(radius + 8, 20, 18, 225);

    // Rotating flywheel
    ctx.save();
    ctx.rotate(angle);

    // Spokes
    ctx.strokeStyle = "#3f5f78";
    ctx.lineWidth = 14;
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * (radius - 10), Math.sin(a) * (radius - 10));
      ctx.stroke();
    }

    // Flywheel rim
    ctx.strokeStyle = "#5d829f";
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.arc(0, 0, radius - 14, 0, Math.PI * 2);
    ctx.stroke();

    // Counterweight bolts on rim
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      const bx = Math.cos(a) * (radius - 14);
      const by = Math.sin(a) * (radius - 14);
      ctx.fillStyle = i % 2 === 0 ? "#ffb84d" : "#a9d2ed";
      ctx.beginPath();
      ctx.arc(bx, by, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Four Quadrupole Electromagnetic Coils (interactive N/S poles 1-4)
    for (let i = 0; i < machine.poles.length; i++) {
      const pole = machine.poles[i];
      const isNorth = pole.polarity === "N";
      const poleColor = isNorth ? "#4de3ff" : "#ff9b42";

      ctx.save();
      ctx.rotate(pole.angle);

      // Coil housing
      ctx.fillStyle = pole.active ? "#2d4c63" : "#1d3140";
      ctx.strokeStyle = pole.active ? poleColor : "#10212e";
      ctx.lineWidth = pole.active ? 2.5 : 2;
      ctx.fillRect(radius - 30, -24, 52, 48);
      ctx.strokeRect(radius - 30, -24, 52, 48);

      // Copper windings
      for (let w = 0; w < 5; w++) {
        ctx.fillStyle = w % 2 === 0 ? "#d98236" : "#a85a1c";
        ctx.fillRect(radius - 22 + w * 8, -21, 5, 42);
      }

      // Magnetic pole tip
      ctx.fillStyle = pole.active ? poleColor : "#3a5060";
      if (pole.active) {
        ctx.shadowColor = poleColor;
        ctx.shadowBlur = 12 + pole.glow * 12;
      }
      ctx.fillRect(radius - 36, -12, 8, 24);
      ctx.shadowBlur = 0;

      // Small pole key/polarity badge
      ctx.translate(radius + 32, 0);
      ctx.rotate(-pole.angle);
      ctx.fillStyle = pole.active ? "rgba(8, 20, 32, 0.9)" : "rgba(8, 20, 32, 0.55)";
      ctx.strokeStyle = pole.active ? poleColor : "rgba(142, 178, 204, 0.3)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(-20, -10, 40, 20, 5);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = pole.active ? poleColor : "#6e8da3";
      ctx.font = "bold 10px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`${pole.key} ${pole.polarity}`, 0, 0.5);

      ctx.restore();
    }

    // Pulsing quadrupole magnetic arcs inside the rotor
    const pulse = 0.65 + Math.sin(time * 5.2) * 0.35;
    ctx.strokeStyle = `rgba(95, 242, 255, ${0.42 * pulse})`;
    ctx.lineWidth = 2.5;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + time * 0.8;
      ctx.beginPath();
      ctx.arc(0, 0, 50 + Math.sin(time * 4 + i) * 5, a, a + 0.85);
      ctx.stroke();
    }

    // Central turbine hub
    const hubGrad = ctx.createRadialGradient(-6, -6, 4, 0, 0, 32);
    hubGrad.addColorStop(0, "#a8f7ff");
    hubGrad.addColorStop(0.45, "#2ea8d9");
    hubGrad.addColorStop(1, "#12344d");
    ctx.fillStyle = hubGrad;
    ctx.beginPath();
    ctx.arc(0, 0, 30, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#8deaff";
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.restore();
  }

  function drawPlatforms() {
    for (const p of platforms) {
      // Support struts for elevated catwalks
      if (p.style === "catwalk") {
        ctx.strokeStyle = "rgba(34, 62, 84, 0.7)";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(p.x + 12, p.y + p.h);
        ctx.lineTo(p.x + 12, p.y + p.h + 26);
        ctx.moveTo(p.x + p.w - 12, p.y + p.h);
        ctx.lineTo(p.x + p.w - 12, p.y + p.h + 26);
        ctx.stroke();

        // Thin steel handrail
        ctx.strokeStyle = "rgba(128, 178, 210, 0.32)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(p.x + 6, p.y - 18);
        ctx.lineTo(p.x + p.w - 6, p.y - 18);
        for (let rx = p.x + 6; rx <= p.x + p.w - 6; rx += 38) {
          ctx.moveTo(rx, p.y);
          ctx.lineTo(rx, p.y - 18);
        }
        ctx.stroke();
      }

      // Main deck body
      const bodyGrad = ctx.createLinearGradient(0, p.y, 0, p.y + p.h);
      if (p.style === "concrete") {
        bodyGrad.addColorStop(0, "#465e73");
        bodyGrad.addColorStop(1, "#223342");
      } else {
        bodyGrad.addColorStop(0, "#3a5b75");
        bodyGrad.addColorStop(1, "#182b3b");
      }
      ctx.fillStyle = bodyGrad;
      ctx.fillRect(p.x, p.y, p.w, p.h);

      // Top glowing/safety strip
      ctx.fillStyle = p.style === "concrete" ? "#ffb84d" : "#4de3ff";
      ctx.fillRect(p.x, p.y, p.w, 3);

      // Industrial hazard stripes on concrete ledges
      if (p.style === "concrete") {
        ctx.save();
        ctx.beginPath();
        ctx.rect(p.x, p.y + 3, p.w, 5);
        ctx.clip();
        ctx.fillStyle = "#1a2530";
        for (let sx = p.x - 10; sx < p.x + p.w + 10; sx += 16) {
          ctx.beginPath();
          ctx.moveTo(sx, p.y + 8);
          ctx.lineTo(sx + 6, p.y + 3);
          ctx.lineTo(sx + 12, p.y + 3);
          ctx.lineTo(sx + 6, p.y + 8);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }

      // Outline
      ctx.strokeStyle = "rgba(0, 0, 0, 0.45)";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(p.x, p.y, p.w, p.h);
    }
  }

  function drawObstacles() {
    for (const obs of obstacles) {
      ctx.save();
      const grad = ctx.createLinearGradient(obs.x, obs.y, obs.x, obs.y + obs.h);
      if (obs.kind === "valve") {
        grad.addColorStop(0, "#4f6375");
        grad.addColorStop(1, "#222f3b");
      } else {
        grad.addColorStop(0, "#5c4e38");
        grad.addColorStop(1, "#2b2319");
      }
      ctx.fillStyle = grad;
      ctx.fillRect(obs.x, obs.y, obs.w, obs.h);

      // Top highlight edge
      ctx.fillStyle = obs.kind === "valve" ? "#4de3ff" : "#ffb84d";
      ctx.fillRect(obs.x, obs.y, obs.w, 3);

      // Border & bolts
      ctx.strokeStyle = "rgba(0, 0, 0, 0.55)";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(obs.x, obs.y, obs.w, obs.h);

      ctx.fillStyle = "rgba(255, 255, 255, 0.25)";
      ctx.fillRect(obs.x + 4, obs.y + 7, 3, 3);
      ctx.fillRect(obs.x + obs.w - 7, obs.y + 7, 3, 3);

      // Stencil label
      ctx.fillStyle = "rgba(230, 244, 255, 0.72)";
      ctx.font = "bold 10px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(obs.label, obs.x + obs.w * 0.5, obs.y + obs.h * 0.64);
      ctx.restore();
    }
  }

  function drawInteractNodes() {
    for (const node of interactNodes) {
      const isNear = activeNode === node;
      const pulse = 0.55 + Math.sin(time * 4) * 0.25;

      // Subtle terminal beacon ring
      ctx.save();
      ctx.strokeStyle =
        isNear || node.activeGlow > 0.1
          ? `rgba(255, 196, 84, ${0.85 * pulse})`
          : `rgba(77, 227, 255, ${0.35 * pulse})`;
      ctx.lineWidth = isNear ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.arc(node.x, node.y, isNear ? 22 : 16, 0, Math.PI * 2);
      ctx.stroke();

      // Core node dot
      ctx.fillStyle = isNear ? "#ffd166" : "#4de3ff";
      ctx.beginPath();
      ctx.arc(node.x, node.y, 4.5, 0, Math.PI * 2);
      ctx.fill();

      // Floating [E] prompt when player is in range
      if (isNear) {
        const py = node.y - 38 + Math.sin(time * 6) * 2.5;
        ctx.font = "bold 11px Segoe UI, sans-serif";
        const text = `[E] ${node.label}`;
        const tw = ctx.measureText(text).width + 18;
        ctx.fillStyle = "rgba(8, 20, 32, 0.88)";
        ctx.strokeStyle = "#ffb84d";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(node.x - tw * 0.5, py - 12, tw, 24, 6);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = "#fff1cc";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(text, node.x, py);
      }
      ctx.restore();
    }

    // Center-top toast feedback message
    if (toast.timer > 0) {
      const alpha = Math.min(1, toast.timer * 2);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = "bold 13px Segoe UI, sans-serif";
      const tw = ctx.measureText(toast.text).width + 28;
      ctx.fillStyle = "rgba(8, 20, 32, 0.86)";
      ctx.strokeStyle = toast.color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(WORLD_W * 0.5 - tw * 0.5, 34, tw, 30, 8);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = toast.color;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(toast.text, WORLD_W * 0.5, 49);
      ctx.restore();
    }
  }

  function drawLooseIons() {
    for (const ion of looseIons) {
      if (ion.collected) continue;
      const pulse = 1 + Math.sin(time * 5 + ion.phase) * 0.16;

      // Outer halo
      const g = ctx.createRadialGradient(ion.x, ion.y, 1, ion.x, ion.y, 20 * pulse);
      g.addColorStop(0, "rgba(155, 250, 255, 0.95)");
      g.addColorStop(0.4, "rgba(77, 227, 255, 0.45)");
      g.addColorStop(1, "rgba(77, 227, 255, 0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(ion.x, ion.y, 20 * pulse, 0, Math.PI * 2);
      ctx.fill();

      // Core orb
      ctx.fillStyle = "#e8fdff";
      ctx.beginPath();
      ctx.arc(ion.x, ion.y, 5.2, 0, Math.PI * 2);
      ctx.fill();

      // Mini orbit ring
      ctx.strokeStyle = "rgba(95, 242, 255, 0.7)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(ion.x, ion.y, 11, 4.5, time * 2 + ion.phase, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Burst sparkles
    for (const b of bursts) {
      const a = Math.max(0, b.life / b.maxLife);
      ctx.fillStyle = b.color;
      ctx.globalAlpha = a;
      ctx.beginPath();
      ctx.arc(b.x, b.y, 2.5 + a * 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawPlayer() {
    const cx = player.x + player.w * 0.5;
    const bottomY = player.y + player.h;

    ctx.save();
    ctx.translate(cx, bottomY);
    ctx.scale(player.facing * player.squashX, player.squashY);

    // Subtle ground contact shadow
    if (player.grounded) {
      ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
      ctx.beginPath();
      ctx.ellipse(0, 0, 14, 4, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    const stride = player.grounded ? Math.sin(player.runCycle) * 7 : 5;

    // Legs / boots
    ctx.strokeStyle = "#1d354a";
    ctx.lineWidth = 6.5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-4, -18);
    ctx.lineTo(-4 - stride, -3);
    ctx.moveTo(4, -18);
    ctx.lineTo(4 + stride, -3);
    ctx.stroke();

    // Boots
    ctx.fillStyle = "#2b211a";
    ctx.fillRect(-8 - stride, -5, 9, 5);
    ctx.fillRect(1 + stride, -5, 9, 5);

    // Jumpsuit torso (high-visibility teal/cyan hydro engineer suit)
    ctx.fillStyle = "#268ab8";
    ctx.strokeStyle = "#0e2b3d";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(-10, -35, 20, 21, 5);
    ctx.fill();
    ctx.stroke();

    // Reflective safety stripe
    ctx.fillStyle = "#5ff2ff";
    ctx.fillRect(-9, -24, 18, 3);

    // Backpack power cell
    ctx.fillStyle = "#274154";
    ctx.fillRect(-15, -33, 6, 15);
    ctx.fillStyle = "#4effa8";
    ctx.fillRect(-13.5, -30, 3, 7);

    // Arm swing
    ctx.strokeStyle = "#34a5d6";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(2, -31);
    ctx.lineTo(4 + stride * 0.75, -19);
    ctx.stroke();

    // Head
    ctx.fillStyle = "#f2c8a2";
    ctx.beginPath();
    ctx.arc(1, -41, 8, 0, Math.PI * 2);
    ctx.fill();

    // Eye / visor
    ctx.fillStyle = "#162a3a";
    ctx.fillRect(3, -43, 4, 2.5);

    // Yellow hardhat
    ctx.fillStyle = "#ffc43d";
    ctx.beginPath();
    ctx.arc(0, -43, 9.2, Math.PI, 0, false);
    ctx.fill();
    ctx.fillRect(-9.5, -44, 22, 3);

    // Headlamp beam
    const beam = ctx.createLinearGradient(9, -46, 95, -38);
    beam.addColorStop(0, "rgba(255, 248, 196, 0.35)");
    beam.addColorStop(1, "rgba(255, 248, 196, 0)");
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(9, -47);
    ctx.lineTo(100, -68);
    ctx.lineTo(100, -16);
    ctx.lineTo(9, -43);
    ctx.closePath();
    ctx.fill();

    // Headlamp bulb
    ctx.fillStyle = "#fff9c4";
    ctx.beginPath();
    ctx.arc(8, -45.5, 2.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function render() {
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Clear letterbox background
    ctx.fillStyle = "#060e16";
    ctx.fillRect(0, 0, window.innerWidth, window.innerHeight);

    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);

    // Clip to logical world frame
    ctx.beginPath();
    ctx.rect(0, 0, WORLD_W, WORLD_H);
    ctx.clip();

    drawBackground();
    drawWindingTube();
    drawQuadrupoleMachine();
    drawPlatforms();
    drawObstacles();
    drawInteractNodes();
    drawLooseIons();
    drawPlayer();
    drawPitWater();

    ctx.restore();
  }

  function frame(ts) {
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    update(dt);
    render();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
