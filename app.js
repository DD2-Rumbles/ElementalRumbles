(function () {
  'use strict';

  // ---- Constants & Metadata ----
  const ELEMENTS = ['Earth', 'Fire', 'Water', 'Storm', 'Poison', 'Gold'];

  const ELEMENT_META = {
    Earth: {
      color: '#c38444',
      weak: 'Fire (200%)',
      immune: 'Petrify',
      resists: '25% Storm; 50% Earth, Phys, Mag',
      elite: 'Takes 50% less projectile damage',
    },
    Fire: {
      color: '#f25c2a',
      weak: 'Water / Frost (200%)',
      immune: 'Ignite',
      resists: '25% Earth/Poison; 50% Fire, Phys, Mag',
      elite: '+50% move speed, applies Burn on hit',
    },
    Water: {
      color: '#3ac8f5',
      weak: 'Storm (200%)',
      immune: 'Freeze',
      resists: '25% Fire; 50% Water, Frost, Phys, Mag',
      elite: 'Heals 5% max HP/sec',
    },
    Storm: {
      color: '#5fb9ff',
      weak: 'Earth / Poison (200%)',
      immune: 'Electrocute',
      resists: '25% Water/Frost; 50% Storm, Phys, Mag',
      elite: 'Emits EMP that stuns towers for 3s',
    },
    Poison: {
      color: '#48d455',
      weak: 'Earth (200%)',
      immune: 'Slow',
      resists: '25% Water; 50% Poison, Phys, Mag',
      elite: 'Death pool: dmg + -50% hero/tower dmg',
    },
    Gold: {
      color: '#f5cd30',
      weak: 'Physical & Magical (200%)',
      immune: 'Stuns',
      resists: '25% Poison; 50% Fire, Water, Earth',
      elite: '-30% move speed, takes 50% less dmg',
    },
  };

  // ---- Exact UE3 Core.Object.SeededRand & ElementalMegaSpawnDirectorComponent ----
  const _u32 = new Uint32Array(1);
  const _f32 = new Float32Array(_u32.buffer);

  function seededRand(seed, maxVal) {
    seed = (Math.imul(seed >>> 0, 196314165) + 907633515) >>> 0;
    _u32[0] = (0x3f800000 ^ ((seed ^ 0x3f800000) & 0x7fffff)) >>> 0;
    const frac = Math.fround(_f32[0] - 1.0);
    const prod = Math.fround(frac * Math.fround(maxVal));
    return [Math.trunc(prod), seed];
  }

  function rollLanes(mapSeed, numLanes) {
    let seed = mapSeed >>> 0;
    let prev = -1;
    const out = [];
    for (let i = 0; i < numLanes; i++) {
      seed = (seed + i + 56536044) >>> 0; // 9422674 * 6
      let idx;
      [idx, seed] = seededRand(seed, ELEMENTS.length);
      if (idx === prev) {
        idx = (idx + 1) % ELEMENTS.length;
      }
      prev = idx;
      out.push(ELEMENTS[idx]);
    }
    return out;
  }

  // ---- Asset Loader (supports HTTP assets/* and file:// inline fallback) ----
  const imgCache = new Map();

  function resolveAssetUrl(path) {
    if (window.RUMBLE_INLINE_ASSETS && window.RUMBLE_INLINE_ASSETS[path]) {
      return window.RUMBLE_INLINE_ASSETS[path];
    }
    return path;
  }

  function loadImage(path) {
    if (imgCache.has(path)) return imgCache.get(path);
    const p = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Failed to load ' + path));
      img.src = resolveAssetUrl(path);
    });
    imgCache.set(path, p);
    return p;
  }

  // Draw icon cropped/centered nicely inside square box
  const trimCache = new Map();
  function getTrimmedIcon(path, img) {
    if (trimCache.has(path)) return trimCache.get(path);
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    try {
      const data = ctx.getImageData(0, 0, c.width, c.height).data;
      let minX = c.width, minY = c.height, maxX = -1, maxY = -1;
      for (let y = 0; y < c.height; y++) {
        for (let x = 0; x < c.width; x++) {
          if (data[(y * c.width + x) * 4 + 3] > 8) {
            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (x > maxX) maxX = x;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (maxX >= minX && maxY >= minY) {
        const res = { sx: minX, sy: minY, sw: maxX - minX + 1, sh: maxY - minY + 1 };
        trimCache.set(path, res);
        return res;
      }
    } catch (_) {
      // Canvas tainted (e.g. file:// without assets_inline.js): fall back to full bounds
    }
    const fallback = { sx: 0, sy: 0, sw: img.naturalWidth, sh: img.naturalHeight };
    trimCache.set(path, fallback);
    return fallback;
  }

  function drawIconCentered(ctx, path, img, cx, cy, size) {
    const b = getTrimmedIcon(path, img);
    const scale = size / Math.max(b.sw, b.sh);
    const dw = b.sw * scale;
    const dh = b.sh * scale;
    ctx.drawImage(img, b.sx, b.sy, b.sw, b.sh, cx - dw / 2, cy - dh / 2, dw, dh);
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // ---- Compute Map Lanes + Non-Overlapping Screen Positions ----
  function computeMapLanes(mapObj, seed) {
    const compResults = [];
    const groundCounts = {};
    let gCnt = 0, aCnt = 0, cCnt = 0;

    for (const comp of mapObj.components) {
      const rolled = rollLanes(seed, comp.lanes.length);
      const lanes = comp.lanes.map((l, i) => ({
        id: l.id,
        tag: l.tag,
        u: l.u,
        v: l.v,
        type: comp.type,
        element: rolled[i],
      }));
      compResults.push({ type: comp.type, lanes });
      if (comp.type === 'Ground') {
        gCnt += lanes.length;
        for (const el of rolled) groundCounts[el] = (groundCounts[el] || 0) + 1;
      } else if (comp.type === 'Air') {
        aCnt += lanes.length;
      } else {
        cCnt += lanes.length;
      }
    }
    return { compResults, groundCounts, gCnt, aCnt, cCnt };
  }

  function layoutMarkers(compResults, ox, oy, rw, rh, minDist) {
    const order = { Air: 0, Constant: 1, Boss: 1, Ground: 2 };
    const sorted = [...compResults].sort((a, b) => (order[a.type] ?? 2) - (order[b.type] ?? 2));
    const placed = [];

    for (const comp of sorted) {
      for (const lane of comp.lanes) {
        if (lane.u == null || lane.v == null) continue;
        // Gently clamp off-map air spawners so they remain visible on the padded canvas
        const cu = Math.max(-0.04, Math.min(1.04, lane.u));
        const cv = Math.max(-0.04, Math.min(1.04, lane.v));
        let px = ox + cu * rw;
        let py = oy + cv * rh;

        for (let iter = 0; iter < 5; iter++) {
          let moved = false;
          for (const prev of placed) {
            let dx = px - prev.px;
            let dy = py - prev.py;
            let dist = Math.hypot(dx, dy);
            if (dist < minDist) {
              if (dist < 1e-3) { dx = 1; dy = 0.5; dist = Math.hypot(dx, dy); }
              const push = (minDist - dist) + 1;
              px += (dx / dist) * push;
              py += (dy / dist) * push;
              moved = true;
            }
          }
          if (!moved) break;
        }
        placed.push({ ...lane, px, py });
      }
    }
    return placed;
  }

  // ---- Canvas Renderer (shared by interactive cards AND high-res PNG export) ----
  async function drawMapArea(ctx, mapObj, seed, boxX, boxY, boxSize, highlightEl) {
    const pad = Math.round(boxSize * 0.088);
    const drawSize = boxSize - 2 * pad;
    const mapImg = await loadImage(mapObj.img);
    const scale = drawSize / Math.max(mapImg.naturalWidth, mapImg.naturalHeight);
    const rw = mapImg.naturalWidth * scale;
    const rh = mapImg.naturalHeight * scale;
    const ox = boxX + (boxSize - rw) / 2;
    const oy = boxY + (boxSize - rh) / 2;

    ctx.fillStyle = '#161a24';
    ctx.fillRect(boxX, boxY, boxSize, boxSize);
    ctx.drawImage(mapImg, ox, oy, rw, rh);

    // Cores
    const coreImg = await loadImage('assets/icons/MiniMap_Core.png');
    const subImg = await loadImage('assets/icons/MiniMap_Subobjective.png');
    for (const c of mapObj.cores) {
      const px = ox + c.u * rw;
      const py = oy + c.v * rh;
      const sz = (c.sub ? 18 : 24) * (boxSize / 500);
      drawIconCentered(ctx, c.sub ? 'assets/icons/MiniMap_Subobjective.png' : 'assets/icons/MiniMap_Core.png', c.sub ? subImg : coreImg, px, py, sz);
    }

    // Lanes
    const { compResults } = computeMapLanes(mapObj, seed);
    const k = boxSize / 500;
    const markers = layoutMarkers(compResults, ox, oy, rw, rh, 32 * k);

    for (const m of markers) {
      const col = ELEMENT_META[m.element].color;
      const iconPath = `assets/icons/${m.element}.png`;
      const iconImg = await loadImage(iconPath);
      const dimmed = highlightEl && highlightEl !== m.element;

      ctx.save();
      if (dimmed) ctx.globalAlpha = 0.22;
      ctx.fillStyle = 'rgba(16, 20, 30, 0.92)';
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(1.8, 2.2 * k);

      let icSz;
      if (m.type === 'Air') {
        const r = 16 * k;
        ctx.beginPath();
        ctx.moveTo(m.px, m.py - r);
        ctx.lineTo(m.px + r, m.py);
        ctx.lineTo(m.px, m.py + r);
        ctx.lineTo(m.px - r, m.py);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        icSz = 17 * k;
      } else if (m.type === 'Constant' || m.type === 'Boss') {
        const r = 14 * k;
        drawRoundedRect(ctx, m.px - r, m.py - r, r * 2, r * 2, 4 * k);
        ctx.fill();
        ctx.stroke();
        icSz = 19 * k;
      } else {
        const r = 15 * k;
        ctx.beginPath();
        ctx.arc(m.px, m.py, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        icSz = 20 * k;
      }

      drawIconCentered(ctx, iconPath, iconImg, m.px, m.py, icSz);
      ctx.restore();
    }

    return markers;
  }

  async function drawCardToCanvas(ctx, mapObj, seed, x, y, cardSize) {
    const headerH = 62;
    const footerH = 38;
    const totalH = headerH + cardSize + footerH;

    // Header
    ctx.fillStyle = '#0f121a';
    ctx.fillRect(x, y, cardSize, headerH);
    ctx.fillStyle = '#323c52';
    ctx.fillRect(x, y + headerH - 2, cardSize, 2);

    ctx.fillStyle = '#f2f6ff';
    ctx.font = 'bold 21px "Segoe UI", system-ui, sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText(mapObj.name, x + 15, y + 10);

    const { groundCounts, gCnt, aCnt, cCnt } = computeMapLanes(mapObj, seed);
    const sub = `Seed ${seed}  |  ${gCnt} Ground, ${aCnt} Air` + (cCnt ? `, ${cCnt} Boss/Sub` : '');
    ctx.fillStyle = '#96a5c3';
    ctx.font = '13px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(sub, x + 15, y + 38);

    // Map
    await drawMapArea(ctx, mapObj, seed, x, y + headerH, cardSize, null);

    // Footer
    const fy = y + headerH + cardSize;
    ctx.fillStyle = '#0f121a';
    ctx.fillRect(x, fy, cardSize, footerH);

    let xcur = x + 12;
    ctx.font = 'bold 12px "Segoe UI", system-ui, sans-serif';
    for (const el of ELEMENTS) {
      const cnt = groundCounts[el];
      if (!cnt) continue;
      const label = `x${cnt}`;
      const tw = ctx.measureText(label).width;
      const pw = 24 + tw + 10;
      drawRoundedRect(ctx, xcur, fy + 7, pw, 24, 6);
      ctx.fillStyle = '#1c2230';
      ctx.fill();
      ctx.strokeStyle = ELEMENT_META[el].color;
      ctx.lineWidth = 1.2;
      ctx.stroke();

      const icPath = `assets/icons/${el}.png`;
      const icImg = await loadImage(icPath);
      drawIconCentered(ctx, icPath, icImg, xcur + 13, fy + 19, 15);
      ctx.fillStyle = '#eef2fc';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, xcur + 25, fy + 19.5);
      xcur += pw + 6;
    }

    // Outer card border
    ctx.strokeStyle = '#374158';
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 1, y + 1, cardSize - 2, totalH - 2);
  }

  function downloadCanvas(canvas, filename) {
    try {
      canvas.toBlob((blob) => {
        if (!blob) {
          alert('PNG export failed. If opening directly via file://, make sure assets_inline.js is present or serve the folder over http://localhost.');
          return;
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      }, 'image/png');
    } catch (err) {
      alert('PNG export was blocked by browser file:// security. Run a local server (e.g. `python -m http.server`) or ensure assets_inline.js is in the folder.');
    }
  }

  async function exportRotationSheet(rot, customSeeds) {
    const cardSize = 500;
    const cw = cardSize;
    const ch = 62 + cardSize + 38;
    const gap = 20;
    const topH = 92;
    const legendH = 56;
    const sheetW = 3 * cw + 4 * gap;
    const sheetH = topH + 2 * ch + 3 * gap + legendH;

    const canvas = document.createElement('canvas');
    canvas.width = sheetW;
    canvas.height = sheetH;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#0c0f16';
    ctx.fillRect(0, 0, sheetW, sheetH);

    // Banner
    ctx.fillStyle = '#121621';
    ctx.fillRect(0, 0, sheetW, topH);
    const fe = rot.el;
    ctx.fillStyle = (ELEMENT_META[fe] && ELEMENT_META[fe].color) || '#6c8cd5';
    ctx.fillRect(0, topH - 4, sheetW, 4);

    let tx = 28;
    if (ELEMENT_META[fe]) {
      const fePath = `assets/icons/${fe}.png`;
      const feImg = await loadImage(fePath);
      drawIconCentered(ctx, fePath, feImg, 50, 44, 52);
      tx = 88;
    }

    ctx.textBaseline = 'top';
    ctx.fillStyle = '#f5f8ff';
    ctx.font = 'bold 31px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(`Elemental Rumble — Rotation #${rot.w} (${fe} Rewards)`, tx, 16);

    ctx.fillStyle = '#a5b4d2';
    ctx.font = '18px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(`${rot.s.slice(0, 10)} to ${rot.e.slice(0, 10)} UTC (${rot.d} days)   |   All 5 Maps with Exact Seeded Lane Elements`, tx, 56);

    // 3 cards top row, 2 centered bottom row
    for (let i = 0; i < 3; i++) {
      const [mapKey, defaultSeed] = rot.m[i];
      const seed = customSeeds.has(i) ? customSeeds.get(i) : defaultSeed;
      await drawCardToCanvas(ctx, DATA.maps[mapKey], seed, gap + i * (cw + gap), topH + gap, cardSize);
    }
    const row2X = Math.floor((sheetW - (2 * cw + gap)) / 2);
    for (let i = 0; i < 2; i++) {
      const [mapKey, defaultSeed] = rot.m[3 + i];
      const seed = customSeeds.has(3 + i) ? customSeeds.get(3 + i) : defaultSeed;
      await drawCardToCanvas(ctx, DATA.maps[mapKey], seed, row2X + i * (cw + gap), topH + 2 * gap + ch, cardSize);
    }

    // Legend bar
    const ly = sheetH - legendH;
    ctx.fillStyle = '#121621';
    ctx.fillRect(0, ly, sheetW, legendH);
    ctx.textBaseline = 'middle';
    const cy = ly + legendH / 2;
    let lx = 24;

    ctx.font = 'bold 15px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#a5b4d2';
    ctx.fillText('SHAPES:', lx, cy);
    lx += 78;

    // Ground circle
    ctx.fillStyle = '#191e2c';
    ctx.strokeStyle = '#dce4f5';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(lx + 10, cy, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ebf0fa';
    ctx.fillText('Ground', lx + 28, cy);
    lx += 98;

    // Air diamond
    ctx.fillStyle = '#191e2c';
    ctx.beginPath();
    ctx.moveTo(lx + 11, cy - 11);
    ctx.lineTo(lx + 22, cy);
    ctx.lineTo(lx + 11, cy + 11);
    ctx.lineTo(lx, cy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ebf0fa';
    ctx.fillText('Air', lx + 28, cy);
    lx += 66;

    // Sub/Boss square
    ctx.fillStyle = '#191e2c';
    drawRoundedRect(ctx, lx, cy - 10, 20, 20, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ebf0fa';
    ctx.fillText('Sub/Boss', lx + 26, cy);
    lx += 108;

    // Core
    const coreImg = await loadImage('assets/icons/MiniMap_Core.png');
    drawIconCentered(ctx, 'assets/icons/MiniMap_Core.png', coreImg, lx + 11, cy, 22);
    ctx.fillStyle = '#ebf0fa';
    ctx.fillText('Core', lx + 28, cy);
    lx += 82;

    ctx.fillStyle = '#a5b4d2';
    ctx.fillText('ELEMENTS:', lx, cy);
    lx += 96;

    for (const el of ELEMENTS) {
      const tw = ctx.measureText(el).width;
      const pw = 28 + tw + 14;
      drawRoundedRect(ctx, lx, cy - 15, pw, 30, 8);
      ctx.fillStyle = '#1c2230';
      ctx.fill();
      ctx.strokeStyle = ELEMENT_META[el].color;
      ctx.lineWidth = 2;
      ctx.stroke();

      const icPath = `assets/icons/${el}.png`;
      const icImg = await loadImage(icPath);
      drawIconCentered(ctx, icPath, icImg, lx + 16, cy, 20);
      ctx.fillStyle = '#f0f4ff';
      ctx.fillText(el, lx + 31, cy);
      lx += pw + 10;
    }

    downloadCanvas(canvas, `elemental_rumble_rot${rot.w}.png`);
  }

  async function exportSingleMapPng(rot, slotIdx, mapObj, seed) {
    const cardSize = 600;
    const canvas = document.createElement('canvas');
    canvas.width = cardSize;
    canvas.height = 62 + cardSize + 38;
    const ctx = canvas.getContext('2d');
    await drawCardToCanvas(ctx, mapObj, seed, 0, 0, cardSize);
    downloadCanvas(canvas, `${mapObj.id}_rot${rot.w}_seed${seed}.png`);
  }

  // ---- Application State & UI ----
  let DATA = null;
  let currentRotIdx = 0;
  let highlightElement = null;
  let customSeeds = new Map();

  function findRotationIndexForDate(isoDate) {
    const ts = Date.parse(isoDate + 'T00:00:00Z');
    for (let i = 0; i < DATA.rotations.length; i++) {
      const r = DATA.rotations[i];
      if (Date.parse(r.s) <= ts && ts < Date.parse(r.e)) return i;
    }
    return ts < Date.parse(DATA.rotations[0].s) ? 0 : DATA.rotations.length - 1;
  }

  function findCurrentRotationIndex() {
    const now = Date.now();
    for (let i = 0; i < DATA.rotations.length; i++) {
      const r = DATA.rotations[i];
      if (Date.parse(r.s) <= now && now < Date.parse(r.e)) return i;
    }
    return 0;
  }

  function initStaticUI() {
    document.getElementById('legendCoreIcon').src = resolveAssetUrl('assets/icons/MiniMap_Core.png');

    // Populate rotation dropdown
    const sel = document.getElementById('rotSelect');
    const frag = document.createDocumentFragment();
    for (let i = 0; i < DATA.rotations.length; i++) {
      const r = DATA.rotations[i];
      const opt = document.createElement('option');
      opt.value = i;
      opt.textContent = `#${r.w} — ${r.el} (${r.s.slice(0, 10)} → ${r.e.slice(0, 10)})`;
      frag.appendChild(opt);
    }
    sel.appendChild(frag);

    // Populate highlight pills
    const filterWrap = document.getElementById('elementFilters');
    for (const el of ELEMENTS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'el-pill';
      btn.dataset.el = el;
      btn.style.borderColor = ELEMENT_META[el].color;
      btn.innerHTML = `<img src="${resolveAssetUrl(`assets/icons/${el}.png`)}" alt="" /><span>${el}</span>`;
      btn.addEventListener('click', () => {
        highlightElement = (highlightElement === el) ? null : el;
        updateFilterPills();
        renderCurrentRotation(false);
      });
      filterWrap.appendChild(btn);
    }

    // Populate elemental cheat sheet table
    const tbody = document.getElementById('elementCheatBody');
    for (const el of ELEMENTS) {
      const m = ELEMENT_META[el];
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><span class="el-cell"><img src="${resolveAssetUrl(`assets/icons/${el}.png`)}" alt="" />${el}</span></td>
        <td><strong>${m.weak}</strong></td>
        <td>${m.immune}</td>
        <td>${m.resists}</td>
        <td>${m.elite}</td>
      `;
      tbody.appendChild(tr);
    }
  }

  function updateFilterPills() {
    document.querySelectorAll('#elementFilters .el-pill').forEach((btn) => {
      const el = btn.dataset.el;
      btn.classList.toggle('active', highlightElement === el);
      btn.classList.toggle('dimmed', Boolean(highlightElement && highlightElement !== el));
    });
  }

  async function renderCurrentRotation(resetCustomSeeds = true) {
    if (resetCustomSeeds) customSeeds.clear();
    const rot = DATA.rotations[currentRotIdx];
    const fe = rot.el;

    document.getElementById('rotSelect').value = String(currentRotIdx);
    document.getElementById('datePicker').value = rot.s.slice(0, 10);
    document.getElementById('btnPrev').disabled = currentRotIdx <= 0;
    document.getElementById('btnNextStep').disabled = currentRotIdx >= DATA.rotations.length - 1;

    document.getElementById('featuredIcon').src = resolveAssetUrl(`assets/icons/${fe}.png`);
    document.getElementById('rotTitle').textContent = `Elemental Rumble — Rotation #${rot.w} (${fe} Rewards)`;
    document.getElementById('rotSubtitle').textContent = `${rot.s.slice(0, 10)} to ${rot.e.slice(0, 10)} UTC (${rot.d} days) • 5 Maps`;
    document.getElementById('accentBar').style.background = ELEMENT_META[fe].color;

    const grid = document.getElementById('mapsGrid');
    grid.innerHTML = '';

    for (let slot = 0; slot < rot.m.length; slot++) {
      const [mapKey, defaultSeed] = rot.m[slot];
      const mapObj = DATA.maps[mapKey];
      const seed = customSeeds.has(slot) ? customSeeds.get(slot) : defaultSeed;
      const { groundCounts, gCnt, aCnt, cCnt } = computeMapLanes(mapObj, seed);

      const card = document.createElement('article');
      card.className = 'map-card';

      const head = document.createElement('div');
      head.className = 'map-card-head';
      head.innerHTML = `
        <div>
          <h3 class="map-card-title">${mapObj.name}</h3>
          <div class="map-card-sub">
            <span>Seed</span>
            <input class="seed-input" type="number" value="${seed}" title="Edit seed to test custom lane rolls" />
            <span>• ${gCnt}G / ${aCnt}A${cCnt ? ` / ${cCnt}S` : ''}</span>
          </div>
        </div>
        <button class="btn btn-sm btn-ghost" type="button" title="Download this map as PNG">PNG</button>
      `;

      const stageWrap = document.createElement('div');
      stageWrap.className = 'map-stage-wrap';
      const canvas = document.createElement('canvas');
      canvas.className = 'map-canvas';
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const logical = 500;
      canvas.width = logical * dpr;
      canvas.height = logical * dpr;
      stageWrap.appendChild(canvas);

      const foot = document.createElement('div');
      foot.className = 'map-card-foot';
      for (const el of ELEMENTS) {
        const cnt = groundCounts[el];
        if (!cnt) continue;
        const pill = document.createElement('span');
        pill.className = 'count-pill';
        pill.style.borderColor = ELEMENT_META[el].color;
        pill.innerHTML = `<img src="${resolveAssetUrl(`assets/icons/${el}.png`)}" alt="" /><span>&times;${cnt}</span>`;
        foot.appendChild(pill);
      }

      card.append(head, stageWrap, foot);
      grid.appendChild(card);

      let markers = [];
      const redraw = async (activeSeed) => {
        const ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        markers = await drawMapArea(ctx, mapObj, activeSeed, 0, 0, logical, highlightElement);
      };
      redraw(seed);

      // Seed edit handler
      const seedInput = head.querySelector('.seed-input');
      seedInput.addEventListener('change', () => {
        const val = parseInt(seedInput.value, 10);
        if (!Number.isNaN(val)) {
          customSeeds.set(slot, val);
          renderCurrentRotation(false);
        }
      });

      // Single-map PNG export button
      head.querySelector('button').addEventListener('click', () => {
        const activeSeed = customSeeds.has(slot) ? customSeeds.get(slot) : defaultSeed;
        exportSingleMapPng(rot, slot, mapObj, activeSeed);
      });

      // Hover tooltip
      const tooltip = document.getElementById('tooltip');
      canvas.addEventListener('mousemove', (ev) => {
        const rect = canvas.getBoundingClientRect();
        const mx = ((ev.clientX - rect.left) / rect.width) * logical;
        const my = ((ev.clientY - rect.top) / rect.height) * logical;
        let hit = null;
        let best = 20;
        for (const m of markers) {
          const dist = Math.hypot(mx - m.px, my - m.py);
          if (dist < best) { best = dist; hit = m; }
        }
        if (!hit) {
          tooltip.classList.add('hidden');
          canvas.style.cursor = 'default';
          return;
        }
        canvas.style.cursor = 'pointer';
        const meta = ELEMENT_META[hit.element];
        const tagText = hit.tag ? ` • ${hit.tag}` : '';
        tooltip.innerHTML = `
          <div class="tt-head">
            <img src="${resolveAssetUrl(`assets/icons/${hit.element}.png`)}" alt="" />
            <span style="color:${meta.color}">${hit.element} — ${hit.type} Lane</span>
          </div>
          <div class="tt-row"><strong>Spawner:</strong> ${hit.id}${tagText}</div>
          <div class="tt-row"><strong>Weak to:</strong> ${meta.weak}</div>
          <div class="tt-row"><strong>Immune:</strong> ${meta.immune}</div>
          <div class="tt-row"><strong>Elite:</strong> ${meta.elite}</div>
        `;
        tooltip.classList.remove('hidden');
        const tw = tooltip.offsetWidth;
        const th = tooltip.offsetHeight;
        let tx = ev.clientX + 14;
        let ty = ev.clientY + 14;
        if (tx + tw > window.innerWidth - 10) tx = ev.clientX - tw - 14;
        if (ty + th > window.innerHeight - 10) ty = ev.clientY - th - 14;
        tooltip.style.left = tx + 'px';
        tooltip.style.top = ty + 'px';
      });
      canvas.addEventListener('mouseleave', () => {
        tooltip.classList.add('hidden');
      });
    }
  }

  // ---- Schedule Search Modal ----
  function renderScheduleTable() {
    const elFilter = document.getElementById('schedElementFilter').value;
    const q = document.getElementById('schedMapSearch').value.trim().toLowerCase();
    const tbody = document.getElementById('schedTableBody');
    tbody.innerHTML = '';
    const frag = document.createDocumentFragment();
    let shown = 0;

    for (let i = 0; i < DATA.rotations.length; i++) {
      const r = DATA.rotations[i];
      if (elFilter && r.el !== elFilter) continue;
      const mapNames = r.m.map(([k]) => DATA.maps[k].name);
      if (q && !mapNames.some((n) => n.toLowerCase().includes(q))) continue;
      shown++;

      const tr = document.createElement('tr');
      if (i === currentRotIdx) tr.className = 'active-row';
      tr.innerHTML = `
        <td><strong>#${r.w}</strong></td>
        <td style="white-space:nowrap">${r.s.slice(0, 10)} &rarr; ${r.e.slice(0, 10)}</td>
        <td>${r.d}d</td>
        <td><span class="el-cell"><img src="${resolveAssetUrl(`assets/icons/${r.el}.png`)}" alt="" />${r.el}</span></td>
        <td>${mapNames.join(', ')}</td>
      `;
      tr.addEventListener('click', () => {
        currentRotIdx = i;
        closeScheduleModal();
        renderCurrentRotation(true);
      });
      frag.appendChild(tr);
    }
    tbody.appendChild(frag);
    document.getElementById('schedCount').textContent = `${shown} / ${DATA.rotations.length} rotations`;
  }

  function openScheduleModal() {
    renderScheduleTable();
    document.getElementById('scheduleModal').classList.remove('hidden');
  }
  function closeScheduleModal() {
    document.getElementById('scheduleModal').classList.add('hidden');
  }

  function bindEvents() {
    document.getElementById('rotSelect').addEventListener('change', (e) => {
      currentRotIdx = parseInt(e.target.value, 10);
      renderCurrentRotation(true);
    });
    document.getElementById('btnPrev').addEventListener('click', () => {
      if (currentRotIdx > 0) { currentRotIdx--; renderCurrentRotation(true); }
    });
    document.getElementById('btnNextStep').addEventListener('click', () => {
      if (currentRotIdx < DATA.rotations.length - 1) { currentRotIdx++; renderCurrentRotation(true); }
    });
    document.getElementById('datePicker').addEventListener('change', (e) => {
      if (e.target.value) {
        currentRotIdx = findRotationIndexForDate(e.target.value);
        renderCurrentRotation(true);
      }
    });
    document.getElementById('btnCurrent').addEventListener('click', () => {
      currentRotIdx = findCurrentRotationIndex();
      renderCurrentRotation(true);
    });
    document.getElementById('btnNext').addEventListener('click', () => {
      const cur = findCurrentRotationIndex();
      currentRotIdx = Math.min(DATA.rotations.length - 1, cur + 1);
      renderCurrentRotation(true);
    });
    document.getElementById('btnExportSheet').addEventListener('click', async () => {
      const btn = document.getElementById('btnExportSheet');
      btn.disabled = true;
      btn.textContent = 'Exporting…';
      try {
        await exportRotationSheet(DATA.rotations[currentRotIdx], customSeeds);
      } finally {
        btn.disabled = false;
        btn.textContent = 'Export 5-Map PNG';
      }
    });

    document.getElementById('btnSchedule').addEventListener('click', openScheduleModal);
    document.getElementById('btnCloseModal').addEventListener('click', closeScheduleModal);
    document.getElementById('modalBackdrop').addEventListener('click', closeScheduleModal);
    document.getElementById('schedElementFilter').addEventListener('change', renderScheduleTable);
    document.getElementById('schedMapSearch').addEventListener('input', renderScheduleTable);

    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      if (e.key === 'Escape') closeScheduleModal();
      else if (e.key === 'ArrowLeft' && currentRotIdx > 0) { currentRotIdx--; renderCurrentRotation(true); }
      else if (e.key === 'ArrowRight' && currentRotIdx < DATA.rotations.length - 1) { currentRotIdx++; renderCurrentRotation(true); }
    });
  }

  async function main() {
    if (window.RUMBLE_DATA) {
      DATA = window.RUMBLE_DATA;
    } else {
      const res = await fetch('data.json');
      DATA = await res.json();
    }
    initStaticUI();
    bindEvents();
    currentRotIdx = findCurrentRotationIndex();
    await renderCurrentRotation(true);
  }

  main().catch((err) => {
    console.error(err);
    document.getElementById('rotSubtitle').textContent = 'Error loading data: ' + err.message;
  });
})();
