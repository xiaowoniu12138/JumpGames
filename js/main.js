/**
 * 横向草地 jump：短按微移 · 长按蓄力大跳；落在倒刺上沿地面滑回直至离开刺区。
 */

const SystemInfo = wx.getSystemInfoSync();
const canvas = wx.createCanvas();
const ctx = canvas.getContext('2d');

canvas.width = SystemInfo.windowWidth * SystemInfo.pixelRatio;
canvas.height = SystemInfo.windowHeight * SystemInfo.pixelRatio;
ctx.scale(SystemInfo.pixelRatio, SystemInfo.pixelRatio);

const W = SystemInfo.windowWidth;
const H = SystemInfo.windowHeight;

/** 显示用 1m ≈ 一整屏路程 */
const METER_WORLD = W;

const TAP_MS = 160;
const MAX_CHARGE_MS = 1100;
const MIN_JUMP = W * 0.065;
const MAX_JUMP = W * 0.48;
const JUMP_TIME_MIN = 0.38;
const JUMP_TIME_MAX = 0.95;
const PLAYER_R = 20;
const ROAD_H = 58;
const SPIKE_TOOTH_W = 5.2;
/** 银刺垂直高度（像素），圆底在沟底、尖头靠向路面 */
const SPIKE_LEN = 50;

const COL = {
  skyTop: '#6ec5ff',
  skyHorizon: '#b8e8ff',
  skyLow: '#dff2ff',
  cloudWhite: '#ffffff',
  cloudShadow: 'rgba(200, 220, 235, 0.55)',
  fieldLight: '#9fd86b',
  fieldMid: '#7bc85a',
  fieldDeep: '#5fa844',
  hillLine: '#4a9038',
  flowerDot: '#fff59d',
  roadGrass: '#8fd974',
  roadGrassDark: '#69b83c',
  roadSoil: '#c4a574',
  roadSoilDark: '#8d6e4a',
  spikeTip: '#f8fafc',
  spikeSilver: '#d1d8df',
  spikeShade: '#8b949e',
  spikeBed: '#3d2b22',
  spikeBedTop: '#5c4033',
  catBlack: '#141414',
  catBlackLight: '#222222',
  catEyeYellow: '#efe8b8',
  catEyeYellowDeep: '#ddd4a0',
  catPupil: '#0a0a0a',
  outline: '#2c2c2c',
  uiBg: 'rgba(255,255,255,0.92)',
  uiSkyTint: 'rgba(100, 180, 255, 0.15)',
};

function randRange(a, b) {
  return a + Math.random() * (b - a);
}

function buildLevel() {
  const length = 220 * METER_WORLD;
  const spikes = [];
  let x = METER_WORLD * 0.75;
  while (x < length - METER_WORLD) {
    const w = randRange(METER_WORLD * 0.08, METER_WORLD * 0.2);
    spikes.push({ x, w });
    x += w + randRange(METER_WORLD * 0.22, METER_WORLD * 0.55);
  }
  return { length, spikes };
}

const state = {
  level: buildLevel(),
  charging: false,
  chargeStart: 0,
  jumping: false,
  nudging: false,
  nudgeT: 0,
  nudgeDuration: 0.15,
  nudgeFromX: 0,
  nudgeToX: 0,
  knockbackT: 0,
  retreating: false,
  retreatT: 0,
  retreatDuration: 0.55,
  retreatFromX: 0,
  retreatToX: 0,
  playerX: METER_WORLD * 0.12,
  playerGroundX: METER_WORLD * 0.12,
  screenY: 0,
  jumpFromX: 0,
  jumpTargetX: 0,
  jumpT: 0,
  jumpDuration: 0,
  cloudSeed: Math.random() * 1000,
};

function roadTopY() {
  return H * 0.56;
}

function grassSurfaceY() {
  return roadTopY() + 13;
}

function worldToScreenX(wx) {
  const cam = state.playerX - W * 0.28;
  return wx - cam;
}

function distanceMeters() {
  return Math.max(0, Math.floor(state.playerX / METER_WORLD));
}

function playerScreenPos() {
  const sx = worldToScreenX(state.playerX);
  const ground = grassSurfaceY();
  const bodyCenterY = ground - 34;
  return { x: sx, y: bodyCenterY - state.screenY };
}

function chargeRatio() {
  if (!state.charging) return 0;
  const t = Math.min(1, (Date.now() - state.chargeStart) / MAX_CHARGE_MS);
  return t * t;
}

function pointHitsSpike(px) {
  for (let i = 0; i < state.level.spikes.length; i++) {
    const s = state.level.spikes[i];
    if (px + PLAYER_R * 0.35 > s.x && px - PLAYER_R * 0.35 < s.x + s.w) {
      return true;
    }
  }
  return false;
}

/**
 * 从 fromX 向左退到不踩刺，并再多退一段；若仍压在刺上会继续左移。
 * landAnchor 若有，则相对该落点至少退约三分之一下屏，避免「只挪一小格」。
 */
function findLeftSafeX(fromX, landAnchor) {
  let x = fromX;
  let g = 0;
  while (pointHitsSpike(x) && x > 5 && g < 80000) {
    x -= 5;
    g++;
  }
  const cushion = W * 0.16 + PLAYER_R * 2.2;
  x -= cushion;
  g = 0;
  while (pointHitsSpike(x) && x > 5 && g < 80000) {
    x -= 5;
    g++;
  }
  if (landAnchor !== undefined) {
    const minLeft = landAnchor - W * 0.34;
    if (x > minLeft) {
      x = minLeft;
      g = 0;
      while (pointHitsSpike(x) && x > 5 && g < 80000) {
        x -= 5;
        g++;
      }
    }
  }
  x = Math.max(8, x);
  if (landAnchor !== undefined && landAnchor - x < W * 0.12) {
    x = landAnchor - W * 0.12;
    g = 0;
    while (pointHitsSpike(x) && x > 5 && g < 80000) {
      x -= 5;
      g++;
    }
    x = Math.max(8, x);
  }
  return x;
}

function startNudge(pressMs) {
  const t = Math.max(30, Math.min(pressMs, TAP_MS));
  const u = t / TAP_MS;
  const dist = (10 + u * 28) * (W / 375);
  state.nudgeFromX = state.playerX;
  state.nudgeToX = Math.min(state.playerX + dist, state.level.length - 40);
  if (state.nudgeToX <= state.nudgeFromX) return;
  state.nudgeDuration = 0.07 + u * 0.14;
  state.nudgeT = 0;
  state.nudging = true;
  state.screenY = 0;
}

function startJump(holdRatio) {
  const r = holdRatio !== undefined ? holdRatio : chargeRatio();
  if (r < 0.035 || state.jumping || state.nudging || state.knockbackT > 0 || state.retreating) {
    return;
  }
  const dist = MIN_JUMP + (MAX_JUMP - MIN_JUMP) * r;
  state.jumpFromX = state.playerX;
  state.jumpTargetX = state.playerX + dist;
  state.jumpTargetX = Math.min(state.jumpTargetX, state.level.length - 40);
  const dx = state.jumpTargetX - state.jumpFromX;
  state.jumpDuration =
    JUMP_TIME_MIN + (JUMP_TIME_MAX - JUMP_TIME_MIN) * Math.min(1, Math.abs(dx) / MAX_JUMP);
  state.jumpT = 0;
  state.jumping = true;
}

function endJump() {
  state.jumping = false;
  const landX = state.jumpTargetX;
  state.playerX = landX;
  state.screenY = 0;
  if (pointHitsSpike(landX)) {
    const safeX = findLeftSafeX(landX, landX);
    const dist = Math.abs(landX - safeX);
    state.retreating = true;
    state.retreatFromX = landX;
    state.retreatToX = safeX;
    state.retreatT = 0;
    state.retreatDuration = Math.min(1.45, Math.max(0.48, dist / (METER_WORLD * 0.5)));
    state.knockbackT = 0.26;
  } else {
    state.playerGroundX = landX;
  }
}

function updateKnockback(dt) {
  if (state.knockbackT <= 0 || state.retreating) return;
  state.knockbackT -= dt;
  const dur = 0.26;
  const p = 1 - Math.max(0, state.knockbackT) / dur;
  const wobble = Math.sin(p * Math.PI * 5) * 5 * (1 - p);
  state.screenY = Math.abs(wobble);
}

function updateRetreat(dt) {
  if (!state.retreating) return;
  state.retreatT += dt;
  const t = Math.min(1, state.retreatT / state.retreatDuration);
  const ease = 1 - Math.pow(1 - t, 2.5);
  state.playerX = state.retreatFromX + (state.retreatToX - state.retreatFromX) * ease;
  state.screenY = Math.sin(t * Math.PI) * 20;
  if (t < 1) return;
  state.playerX = state.retreatToX;
  while (pointHitsSpike(state.playerX) && state.playerX > 5) {
    state.playerX -= 1;
  }
  if (pointHitsSpike(state.playerX)) {
    state.retreatFromX = state.playerX;
    state.retreatToX = findLeftSafeX(state.playerX, state.playerX);
    let dist = Math.abs(state.retreatFromX - state.retreatToX);
    if (dist < W * 0.06) {
      state.retreatToX = findLeftSafeX(state.retreatFromX - W * 0.08, state.retreatFromX);
      dist = Math.abs(state.retreatFromX - state.retreatToX);
    }
    state.retreatT = 0;
    state.retreatDuration = Math.min(1.35, Math.max(0.42, dist / (METER_WORLD * 0.48)));
    return;
  }
  state.retreating = false;
  state.screenY = 0;
  state.retreatT = 0;
  state.playerGroundX = state.playerX;
  state.knockbackT = 0.15;
}

function updateNudge(dt) {
  if (!state.nudging) return;
  state.nudgeT += dt;
  const t = Math.min(1, state.nudgeT / state.nudgeDuration);
  const ease = t * t * (3 - 2 * t);
  state.playerX = state.nudgeFromX + (state.nudgeToX - state.nudgeFromX) * ease;
  state.screenY = Math.sin(Math.PI * t) * 10;
  if (t < 1) return;
  state.nudging = false;
  state.playerX = state.nudgeToX;
  state.screenY = 0;
  if (pointHitsSpike(state.playerX)) {
    const safeX = findLeftSafeX(state.playerX, state.playerX);
    const dist = Math.abs(state.playerX - safeX);
    state.retreating = true;
    state.retreatFromX = state.playerX;
    state.retreatToX = safeX;
    state.retreatT = 0;
    state.retreatDuration = Math.min(1.25, Math.max(0.4, dist / (METER_WORLD * 0.52)));
    state.knockbackT = 0.2;
  } else {
    state.playerGroundX = state.playerX;
  }
}

function updateJump(dt) {
  if (!state.jumping) return;
  state.jumpT += dt;
  const t = Math.min(1, state.jumpT / state.jumpDuration);
  const ease = t * t * (3 - 2 * t);
  state.playerX = state.jumpFromX + (state.jumpTargetX - state.jumpFromX) * ease;
  state.screenY = Math.sin(Math.PI * t) * Math.min(56, W * 0.14);
  if (t >= 1) {
    endJump();
  }
}

function update(dt) {
  updateRetreat(dt);
  if (!state.retreating) {
    updateNudge(dt);
    if (!state.nudging) {
      updateKnockback(dt);
      if (state.knockbackT <= 0) {
        updateJump(dt);
      }
    }
  }
}

function drawSky() {
  const t0 = roadTopY();
  const g = ctx.createLinearGradient(0, 0, 0, t0);
  g.addColorStop(0, COL.skyTop);
  g.addColorStop(0.55, COL.skyHorizon);
  g.addColorStop(1, COL.skyLow);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, t0);
}

function drawDistantHills() {
  const t0 = roadTopY();
  ctx.save();
  const par = state.playerX * 0.02;
  ctx.fillStyle = COL.fieldDeep;
  ctx.globalAlpha = 0.45;
  ctx.beginPath();
  ctx.moveTo(-50, t0 - 20);
  for (let x = -50; x < W + 60; x += 40) {
    ctx.quadraticCurveTo(x + 18, t0 - 55 - Math.sin((x + par) * 0.04) * 8, x + 40, t0 - 22);
  }
  ctx.lineTo(W + 80, t0 + 10);
  ctx.lineTo(-50, t0 + 10);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = COL.fieldMid;
  ctx.beginPath();
  ctx.moveTo(-40, t0 - 8);
  for (let x = -40; x < W + 50; x += 36) {
    ctx.quadraticCurveTo(x + 14, t0 - 38 - Math.sin((x + par * 1.3) * 0.045) * 10, x + 36, t0 - 10);
  }
  ctx.lineTo(W + 60, t0 + 8);
  ctx.lineTo(-40, t0 + 8);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.restore();
}

function drawCloudPuff(cx, cy, r) {
  ctx.fillStyle = COL.cloudWhite;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.arc(cx + r * 0.85, cy + r * 0.15, r * 0.78, 0, Math.PI * 2);
  ctx.arc(cx + r * 1.65, cy, r * 0.72, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = COL.cloudShadow;
  ctx.beginPath();
  ctx.arc(cx + r * 0.5, cy + r * 0.35, r * 0.35, 0, Math.PI * 2);
  ctx.fill();
}

function drawClouds() {
  const drift = state.playerX * 0.025 + state.cloudSeed;
  const t0 = roadTopY();
  const rows = [
    { y: 0.08, s: 1.0, sp: 1 },
    { y: 0.2, s: 0.72, sp: 1.2 },
    { y: 0.34, s: 0.55, sp: 0.85 },
  ];
  ctx.save();
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    const y = t0 * row.y + 25 * r;
    const step = W * 0.55 * row.sp;
    for (let i = -1; i * step < W + step; i++) {
      const cx = i * step - (drift * row.sp * 18) % step + row.s * 40;
      drawCloudPuff(cx, y, 26 * row.s);
    }
  }
  ctx.restore();
}

function drawRollingField() {
  const top = roadTopY();
  const par = state.playerX * 0.08;
  ctx.fillStyle = COL.fieldLight;
  ctx.beginPath();
  ctx.moveTo(0, top + 8);
  for (let x = 0; x <= W; x += 20) {
    ctx.lineTo(x, top + 6 + Math.sin((x + par) * 0.025) * 5);
  }
  ctx.lineTo(W, top + ROAD_H + 80);
  ctx.lineTo(0, top + ROAD_H + 80);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = COL.hillLine;
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let x = 0; x <= W; x += 24) {
    const y = top + 18 + Math.sin((x + par + 40) * 0.03) * 4;
    if (x === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function drawForegroundHill() {
  const top = roadTopY();
  const y0 = top + ROAD_H + 6;
  ctx.fillStyle = COL.fieldDeep;
  ctx.globalAlpha = 0.4;
  ctx.beginPath();
  ctx.moveTo(-20, y0);
  const par = state.playerX * 0.1;
  for (let x = -20; x < W + 40; x += 22) {
    ctx.lineTo(x, y0 + Math.sin((x + par) * 0.028) * 6 + 4);
  }
  ctx.lineTo(W + 40, H);
  ctx.lineTo(-20, H);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;
}

function drawRoadAndSpikes() {
  const top = roadTopY();
  const cam = state.playerX - W * 0.28;
  const x0 = Math.floor(cam / 40) * 40 - 80;
  const grassH = 22;
  const gY = grassSurfaceY();

  ctx.fillStyle = COL.fieldDeep;
  ctx.fillRect(0, top + ROAD_H - 4, W, H - top);

  ctx.fillStyle = COL.roadSoilDark;
  ctx.beginPath();
  ctx.moveTo(0, top + grassH + 22);
  for (let px = 0; px <= W; px += 14) {
    const wx = cam + px;
    ctx.lineTo(px, top + grassH + 20 + Math.sin(wx * 0.07) * 2);
  }
  ctx.lineTo(W, top + ROAD_H);
  ctx.lineTo(0, top + ROAD_H);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = COL.roadSoil;
  ctx.strokeStyle = COL.roadSoilDark;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, top + ROAD_H);
  ctx.lineTo(W, top + ROAD_H);
  ctx.lineTo(W, top + grassH);
  ctx.lineTo(0, top + grassH);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = COL.roadGrass;
  ctx.strokeStyle = COL.roadGrassDark;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, top + grassH);
  ctx.lineTo(W, top + grassH);
  ctx.lineTo(W, top + 7);
  ctx.lineTo(0, top + 7);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  for (let x = x0; x < cam + W + 80; x += 52) {
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(worldToScreenX(x) - 4, top + 11, 8, 4);
  }

  const pitY = top + ROAD_H;

  const msStep = METER_WORLD * 5;
  const msStart = Math.floor((cam - 80) / msStep) * msStep;
  for (let wx = msStart; wx < cam + W + 120; wx += msStep) {
    if (wx <= 0) continue;
    const mx = worldToScreenX(wx);
    if (mx < -40 || mx > W + 40) continue;
    ctx.fillStyle = 'rgba(80,120,60,0.35)';
    ctx.fillRect(mx - 1.5, pitY - 14, 3, 12);
    ctx.fillStyle = COL.outline;
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(Math.round(wx / METER_WORLD)), mx, pitY - 18);
  }

  for (let i = 0; i < state.level.spikes.length; i++) {
    const s = state.level.spikes[i];
    const sx = worldToScreenX(s.x);
    if (sx < -s.w - 40 || sx > W + s.w + 40) continue;
    const bedTop = pitY - 16;
    ctx.fillStyle = COL.spikeBed;
    ctx.fillRect(sx - 1, bedTop, s.w + 2, pitY - bedTop + 3);
    ctx.fillStyle = COL.spikeBedTop;
    ctx.fillRect(sx - 1, bedTop - 2, s.w + 2, 5);

    const n = Math.max(6, Math.ceil(s.w / SPIKE_TOOTH_W));
    const tw = s.w / n;
    const baseY = pitY - 1;
    const tipY = baseY - SPIKE_LEN;
    const slen = baseY - tipY;
    for (let k = 0; k < n; k++) {
      const px = sx + k * tw;
      const baseL = px + tw * 0.05;
      const baseR = px + tw * 0.95;
      const mid = (baseL + baseR) * 0.5;
      const bulge = tw * 0.48;
      const g = ctx.createLinearGradient(mid, tipY, mid, baseY);
      g.addColorStop(0, COL.spikeTip);
      g.addColorStop(0.22, COL.spikeSilver);
      g.addColorStop(0.68, COL.spikeShade);
      g.addColorStop(1, '#6a7178');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(baseL, baseY);
      ctx.quadraticCurveTo(baseL - bulge * 0.45, baseY - slen * 0.52, mid, tipY);
      ctx.quadraticCurveTo(baseR + bulge * 0.45, baseY - slen * 0.52, baseR, baseY);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = COL.outline;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(mid - tw * 0.02, tipY + slen * 0.32);
      ctx.quadraticCurveTo(mid - bulge * 0.25, baseY - slen * 0.22, baseL + tw * 0.12, baseY - 1.5);
      ctx.stroke();
    }
  }

  const sx = worldToScreenX(state.playerX);
  const label = distanceMeters() + ' m';
  ctx.font = 'bold 16px sans-serif';
  ctx.textAlign = 'center';
  const twm = ctx.measureText(label).width;
  const bw = twm + 24;
  const bh = 26;
  let bx = sx - bw / 2;
  bx = Math.max(10, Math.min(W - bw - 10, bx));
  const cxLabel = bx + bw / 2;
  const by = pitY - bh - 8;
  ctx.fillStyle = COL.uiBg;
  ctx.strokeStyle = COL.outline;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(bx + 10, by);
  ctx.lineTo(bx + bw - 10, by);
  ctx.quadraticCurveTo(bx + bw, by, bx + bw, by + 10);
  ctx.lineTo(bx + bw, by + bh - 10);
  ctx.quadraticCurveTo(bx + bw, by + bh, bx + bw - 10, by + bh);
  ctx.lineTo(bx + 10, by + bh);
  ctx.quadraticCurveTo(bx, by + bh, bx, by + bh - 10);
  ctx.lineTo(bx, by + 10);
  ctx.quadraticCurveTo(bx, by, bx + 10, by);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = COL.outline;
  ctx.fillText(label, cxLabel, by + bh * 0.62);
}

function drawPlayer() {
  const { x: sx, y: sy } = playerScreenPos();
  if (sx < -95 || sx > W + 95) return;

  ctx.save();
  ctx.translate(sx, sy);

  let squash = 0;
  if (state.retreating && state.retreatDuration > 0) {
    squash = Math.sin((state.retreatT / state.retreatDuration) * Math.PI) * 0.22;
  } else if (state.knockbackT > 0) {
    squash = Math.sin((1 - state.knockbackT / 0.3) * Math.PI) * 0.16;
  } else if (state.nudging) {
    squash = Math.sin((state.nudgeT / state.nudgeDuration) * Math.PI) * 0.08;
  }
  ctx.scale(1 + squash * 0.1, 1 - squash * 0.08);

  const O = COL.outline;
  const lw = 3;
  const blk = COL.catBlack;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  ctx.fillStyle = blk;
  ctx.strokeStyle = O;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.ellipse(2, 12, 15, 12, 0.06, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(-4, 24, 5.5, 4.2, 0.25, 0, Math.PI * 2);
  ctx.ellipse(10, 24.5, 5.5, 4, -0.12, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = COL.catBlackLight;
  ctx.beginPath();
  ctx.arc(22, -6, 24, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = O;
  ctx.lineWidth = lw;
  ctx.stroke();
  ctx.fillStyle = blk;

  ctx.beginPath();
  ctx.moveTo(6, -28);
  ctx.quadraticCurveTo(8, -36, 14, -30);
  ctx.quadraticCurveTo(10, -38, 12, -42);
  ctx.quadraticCurveTo(6, -40, 6, -28);
  ctx.closePath();
  ctx.moveTo(30, -30);
  ctx.quadraticCurveTo(38, -34, 40, -26);
  ctx.quadraticCurveTo(36, -42, 32, -44);
  ctx.quadraticCurveTo(28, -38, 30, -30);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = COL.catEyeYellow;
  ctx.strokeStyle = O;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.ellipse(12, -4, 12, 13, -0.08, 0, Math.PI * 2);
  ctx.ellipse(32, -4, 12, 13, 0.08, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = COL.catEyeYellowDeep;
  ctx.beginPath();
  ctx.ellipse(13, 0, 7, 6.5, 0, 0, Math.PI * 2);
  ctx.ellipse(33, 0, 7, 6.5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = COL.catPupil;
  ctx.beginPath();
  ctx.ellipse(14, 2, 5.5, 6.2, 0, 0, Math.PI * 2);
  ctx.ellipse(34, 2, 5.5, 6.2, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(9, -10, 2.6, 0, Math.PI * 2);
  ctx.arc(29, -10, 2.6, 0, Math.PI * 2);
  ctx.arc(16, 4, 1.6, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = blk;
  ctx.strokeStyle = O;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.ellipse(24, 8, 3.2, 2.6, 0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = blk;
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-2, 13);
  ctx.quadraticCurveTo(-20, 5, -18, -14);
  ctx.stroke();
  ctx.strokeStyle = O;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(-2, 13);
  ctx.quadraticCurveTo(-20, 5, -18, -14);
  ctx.stroke();

  ctx.restore();
}

function drawChargeBar() {
  if (!state.charging) return;
  if (Date.now() - state.chargeStart < TAP_MS) return;
  const r = chargeRatio();
  const cx = W / 2;
  const cy = H * 0.16;
  const bw = W * 0.62;
  ctx.save();
  ctx.fillStyle = COL.uiBg;
  ctx.strokeStyle = COL.outline;
  ctx.lineWidth = 2.5;
  const bh = 26;
  ctx.beginPath();
  ctx.moveTo(cx - bw / 2 + 12, cy - bh / 2);
  ctx.lineTo(cx + bw / 2 - 12, cy - bh / 2);
  ctx.quadraticCurveTo(cx + bw / 2, cy - bh / 2, cx + bw / 2, cy - bh / 2 + 12);
  ctx.lineTo(cx + bw / 2, cy + bh / 2 - 12);
  ctx.quadraticCurveTo(cx + bw / 2, cy + bh / 2, cx + bw / 2 - 12, cy + bh / 2);
  ctx.lineTo(cx - bw / 2 + 12, cy + bh / 2);
  ctx.quadraticCurveTo(cx - bw / 2, cy + bh / 2, cx - bw / 2, cy + bh / 2 - 12);
  ctx.lineTo(cx - bw / 2, cy - bh / 2 + 12);
  ctx.quadraticCurveTo(cx - bw / 2, cy - bh / 2, cx - bw / 2 + 12, cy - bh / 2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#7ed321';
  ctx.fillRect(cx - bw / 2 + 10, cy - bh / 2 + 5, Math.max(0, bw - 20) * r, bh - 10);
  ctx.fillStyle = COL.outline;
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('长按跳远 · 轻点挪一小步', cx, cy + bh + 22);
  ctx.restore();
}

function drawHud() {
  ctx.save();
  const d = distanceMeters();
  ctx.fillStyle = COL.uiBg;
  ctx.strokeStyle = COL.outline;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(18, 18);
  ctx.lineTo(198, 18);
  ctx.quadraticCurveTo(210, 18, 210, 30);
  ctx.lineTo(210, 54);
  ctx.quadraticCurveTo(210, 66, 198, 66);
  ctx.lineTo(18, 66);
  ctx.quadraticCurveTo(6, 66, 6, 54);
  ctx.lineTo(6, 30);
  ctx.quadraticCurveTo(6, 18, 18, 18);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = COL.outline;
  ctx.font = 'bold 17px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('前进 ' + d + ' m', 22, 46);
  ctx.restore();
}

function render() {
  ctx.clearRect(0, 0, W, H);
  drawSky();
  drawDistantHills();
  drawRollingField();
  drawClouds();
  drawRoadAndSpikes();
  drawForegroundHill();
  drawPlayer();
  drawChargeBar();
  drawHud();
}

let last = Date.now();
function loop() {
  const now = Date.now();
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  render();
  requestAnimationFrame(loop);
}

function onTouchEndCommon() {
  if (state.knockbackT > 0 || state.retreating) return;
  if (!state.charging) return;
  if (state.jumping || state.nudging) return;
  const dur = Date.now() - state.chargeStart;
  const r = chargeRatio();
  state.charging = false;
  if (dur < TAP_MS) {
    startNudge(dur);
  } else {
    startJump(r);
  }
}

wx.onTouchStart(() => {
  if (state.jumping || state.nudging || state.knockbackT > 0 || state.retreating) return;
  state.charging = true;
  state.chargeStart = Date.now();
});

wx.onTouchEnd(onTouchEndCommon);

wx.onTouchCancel(onTouchEndCommon);

render();
requestAnimationFrame(loop);
