// ============================================================
//  Looking at what you made, and showing it to somebody.
//
//  Every finished piece carries everything needed to rebuild it — the
//  clay snapshot, the glaze field, the body, the glazes, the firing
//  schedule AND the fired verdict itself — into the save the moment it
//  comes out of the kiln. The shelf drew a flat grey silhouette of it,
//  which is a contact sheet, not a shelf. You could not turn the piece
//  round, you could not see the glaze you had spent the whole phase
//  choosing, and there was nothing to show anybody.
//
//  This puts the piece back on the wheel and lets you look at it, and
//  makes a card out of it that you can sign and send.
// ============================================================

import { Clay } from '../sim/clay.js';
import { GLAZE_BY_ID, SLOTS, fire as fireGlaze, defaultSchedule, BODY_COE } from '../sim/glaze.js';
import { BODIES } from './lore.js';
import { applyFireResult } from '../render/potMaterial.js';
import { clamp } from '../core/util.js';

/* ------------------------------------------------------------------ */
/*  The fired surface, as save data                                    */
/* ------------------------------------------------------------------ */

/**
 * Turn a fire() result into something JSON can hold.
 *
 * The result IS the truth of the kiln moment: the colours the
 * atmosphere actually produced, the melt, the run, the craze, the
 * crystals. Coverage and thickness were measured BEFORE the flow solve
 * and the field kept moving DURING it, so a result recomputed from the
 * stored field can never equal the original — the run alone moves by
 * the whole length of its scale, and a compacted glaze list re-fired
 * against the wrong channels comes back bare or scrambled. Pieces
 * therefore carry the verdict itself, numeric and byte-for-byte.
 *
 * The only non-plain data in a slot is the glaze recipe table, which is
 * static code data and is re-derived from the slot's id on the way back.
 */
export function serializeFireResult(r) {
  if (!r) return null;
  const slots = (r.slots ?? []).map((s) => {
    const { glaze, ...plain } = s;
    return plain;
  });
  return { ...r, slots };
}

/** Re-attach the recipe tables. Returns null for anything unreadable. */
export function hydrateFireResult(sr) {
  if (!sr || !Array.isArray(sr.slots)) return null;
  return {
    ...sr,
    slots: sr.slots.map((s) => ({ ...s, glaze: GLAZE_BY_ID[s.id] ?? null })),
  };
}

/**
 * Which glaze occupies each of the three field channels.
 *
 * The shader pairs channel i of the glaze texture with slot uniform i,
 * so the channel positions are part of the surface. New archives carry
 * the positional map including the nulls (`slotIds`). Old saves only
 * have the compacted display list — it followed the channels that
 * actually held paint, in channel order — so it is walked back across
 * the painted channels of the restored field rather than assumed to
 * start at channel 0. A compacted list with no usable field falls back
 * to positional indexing, which is what every ordinary contiguous
 * dipping used.
 */
function resolveSlotGlazes(p, field) {
  if (Array.isArray(p.slotIds) && p.slotIds.length === SLOTS) {
    return p.slotIds.map((id) => (id ? GLAZE_BY_ID[id] ?? null : null));
  }
  const ids = (p.glazes ?? [])
    .map((id) => GLAZE_BY_ID[id])
    .filter(Boolean);
  if (field && ids.length) {
    const out = [null, null, null];
    let n = 0;
    for (let i = 0; i < SLOTS && n < ids.length; i++) {
      if (field.hasPaint(i)) out[i] = ids[n++];
    }
    if (n === ids.length) return out;
  }
  return [0, 1, 2].map((i) => GLAZE_BY_ID[p.glazes?.[i]] ?? null);
}

/**
 * Re-fire a piece whose save predates the stored verdict.
 *
 * This is the best the surviving data allows, not a guess and not a
 * default: the layers, their coverage and their thickness are all
 * measured off the field that came back from the save, against the
 * saved schedule and the saved body. Thumbnail-era fields are softer
 * than the originals, so the numbers move a little — that is the
 * resolution of the data, and it is a far closer surface than the
 * recipe's unfired default colour. Missing schedule fields are filled
 * from the defaults so an ancient entry can never feed NaN into the
 * shader, and the body's own expansion coefficient is used for the
 * craze line (the kiln firing carried the same value via Clay.metrics).
 */
function refireFromField(game, c, body, glazes, schedule) {
  const gs = game.field.stats();
  const layers = [];
  for (let i = 0; i < SLOTS; i++) {
    if (!glazes[i]) continue;
    layers.push({
      glaze: glazes[i],
      coverage: gs.coverage?.[i] ?? gs.totalCoverage ?? 0.8,
      meanThick: gs.meanThick?.[i] ?? 0.12,
    });
  }
  /* The gallery's fire record keeps the appearance-relevant fields
     (peak, atmosphere, cooling, soak, crystal hold) but never the ramp —
     the ramp only feeds the thermal-shock branch of fire(), which can
     return a DESTROYED verdict with an empty slot list and blank the
     whole surface. A retrieved piece is on the shelf precisely because it
     survived, so an invented steep default ramp (110 C/h against a
     thick snapshot wall) must not destroy it on the second fire.
     Reconstruct the same wall-aware safe ramp the Guild schedule uses;
     an explicitly stored ramp always wins. Missing fields otherwise come
     from the defaults so an ancient entry can never feed NaN into the
     shader. */
  const metrics = c.metrics();
  const wall = Math.max(0.18, metrics.meanWall ?? 0.4);
  const shockLimit = (230 / wall) * 0.55;
  const safeRamp = Math.round(clamp(shockLimit * 0.75, 30, 320));
  const sch = { ...defaultSchedule(), ...(schedule || {}), ramp: schedule?.ramp ?? safeRamp };
  const res = layers.length
    ? fireGlaze(layers, sch, { ...metrics, coe: body?.coe ?? metrics.coe ?? BODY_COE })
    : null;
  applyFireResult(game.mat, res, glazes);
  return res;
}

/**
 * Put a saved piece back on the pot mesh, exactly as it came out.
 *
 * The surface is rebuilt in three honest steps:
 *
 *  1. The clay snapshot rebuilds the profile, and `pb.update` uploads it
 *     to the profile texture the vertex shader revolves. `build` alone
 *     fills the CPU meridian tables but leaves the GPU texture holding
 *     the previous piece's shape and arc mapping — the "the glaze is
 *     somebody else's pot" first frame.
 *  2. The glaze field is put into a known state synchronously: the coarse
 *     thumbnail when the archive has one (new archives keep it beside
 *     the exact snapshot; old saves have only it), otherwise an explicit
 *     empty push. Nothing is ever left showing the previous piece's
 *     texture. The stored kiln verdict — or, for old archives, one
 *     best-effort re-fire from the restored field — is applied to the
 *     material in this same call, so the colours, run and craze are the
 *     right piece's from the very first rendered frame.
 *  3. The full 192x160 exact field inflates asynchronously into a PRIVATE
 *     array and is committed only if this view is still the current one
 *     (viewing identity plus a monotonic token). An earlier piece whose
 *     inflate lands after the player clicked on never writes the shared
 *     field. With a stored verdict the landing only sharpens the
 *     per-cell thickness; the verdict is never recomputed.
 *
 * Returns a promise (`ready`) that resolves once the exact field — if
 * any — has been committed (or was never needed). Card capture awaits
 * it so even the fastest click produces the sharp, true surface.
 */
export function dressPot(game, p) {
  const c = Clay.fromSnapshot(p.clay);
  game.pb.update(c);
  /* The field has to be told which pot it is on.
     bindProfile is what gives it mY, mSide and mDown — the meridian the
     glaze lies along — and without it the restored field was being read
     against the meridian of whatever was on the wheel a moment ago. */
  game.field.bindProfile(game.pb);

  const body = BODIES.find((b) => b.id === p.body) ?? BODIES[0];

  /* A synchronous, this-piece field before anything can render. */
  const thumb = p.field && p.field.d ? p.field : null;
  if (thumb) {
    game.field.restore(thumb);
  } else {
    // Exact-only archive (or no field at all): push the empty texture so
    // the first frame is an honest bare body, never the last piece's
    // glaze still resident in the GPU texture.
    game.field.clear();
  }

  const glazes = resolveSlotGlazes(p, game.field);

  /* The kiln verdict goes on verbatim when the archive carries it. */
  const stored = hydrateFireResult(p.fireResult);
  let res;
  if (stored) {
    applyFireResult(game.mat, stored, glazes);
    res = stored;
  } else {
    res = refireFromField(game, c, body, glazes, p.fire);
  }

  const u = game.mat.userData.u;
  u.uFired.value = 1; u.uWet.value = 0;
  u.uBisque.value = 1; u.uVitrified.value = 1;
  u.uCursor.value.set(-9, -9, 0, 0);
  u.uBodyCol.value.set(body.color);
  u.uBodyCol2.value.set(body.color2);

  /* ...and then the exact field, if this piece has one. New archives
     keep the thumbnail as p.field and carry the exact blob as
     p.fieldExact; archives written by the intermediate exact-only build
     carry it as p.field (v2). */
  const exactSnap = p.fieldExact?.v === 2 ? p.fieldExact
    : (p.field && p.field.v === 2 ? p.field : null);

  const seq = (game._viewSeq = (game._viewSeq ?? 0) + 1);
  const isCurrent = () => game._viewing === p && game._viewSeq === seq;

  const ready = (async () => {
    if (!exactSnap) return false;
    // Decode into a private buffer first: the shared field must not be
    // mutated by an inflate that turns out to be stale.
    const decoded = await game.field.decodeExact(exactSnap);
    if (!decoded || !isCurrent()) return false;
    if (!game.field.commitDecoded(decoded)) return false;
    if (!isCurrent()) return false;
    if (!stored) {
      /* No stored verdict: the exact field is genuinely better data than
         the thumbnail, so the one allowed re-fire happens here, still
         inside this piece's turn. */
      res = refireFromField(game, c, body, glazes, p.fire);
      if (!isCurrent()) return false;
    }
    return true;
  })().catch(() => false);
  game._viewReady = ready;

  return { clay: c, body, glazes: glazes.filter(Boolean), fireResult: res, ready };
}

/* ------------------------------------------------------------------ */
/*  The card                                                           */
/* ------------------------------------------------------------------ */

const CARD_W = 1080;
const CARD_H = 1350;                     // 4:5, which is what everything crops to
const CREAM = '#FBF0DF';
const INK = '#4A3524';
const INK_DIM = '#755C41';
const GREEN = '#1F6B57';
const FACE = 'Baloo2, ui-rounded, Candara, "Trebuchet MS", sans-serif';

/**
 * Square-crop the live canvas around the pot.
 *
 * The framebuffer is the shape of the window and a card is not, so
 * something has to be thrown away. Taking the middle is wrong on a wide
 * screen — the pot sits where the camera put it, not in the centre of a
 * 16:9 frame — so the crop is taken around the pot's own screen
 * position, clamped to stay inside the picture.
 */
export function cropPot(canvas, centreX) {
  const s = Math.min(canvas.width, canvas.height);
  const half = s / 2;
  const cx = Math.max(half, Math.min(canvas.width - half, centreX ?? canvas.width / 2));
  const out = document.createElement('canvas');
  out.width = s;
  out.height = s;
  out.getContext('2d').drawImage(canvas, cx - half, 0, s, s, 0, 0, s, s);
  return out;
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** Wrap text to a width, returning the lines. */
function wrap(g, text, maxW) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const w of words) {
    const t = line ? line + ' ' + w : w;
    if (g.measureText(t).width > maxW && line) { lines.push(line); line = w; }
    else line = t;
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Draw the card.
 *
 * Everything on it is something the player actually did: the piece as it
 * came out, what the Guild called it, what it was graded, the day, the
 * body and glazes that went on. The only free text is the line they
 * write themselves and the name they sign it with.
 */
export function drawCard(shot, p, caption, signature) {
  const cv = document.createElement('canvas');
  cv.width = CARD_W;
  cv.height = CARD_H;
  const g = cv.getContext('2d');

  g.fillStyle = CREAM;
  g.fillRect(0, 0, CARD_W, CARD_H);

  const pad = 64;
  const imgW = CARD_W - pad * 2;

  /* The picture takes what is left, not what it likes.
     A square picture is 952px of a 1350px card, and once the title has
     had its two lines there is nothing under it — the first version of
     this printed the caption straight through the glaze credits, and
     the fix for THAT silently dropped the caption altogether, because
     the room it was asked to fit into was zero. Neither is a layout.
     So the blocks that have a known size are measured first and the
     picture is given the remainder. */
  const TITLE_BLOCK = 52 + 70 * 2;        // kicker, then up to two title lines
  const CAPTION_BLOCK = 14 + 42 * 3;      // up to three lines of their own
  const FOOTER_BLOCK = 34 + 26;           // glaze credits, then the wordmark
  const GAP = 62;
  const imgH = CARD_H - pad - GAP - TITLE_BLOCK - CAPTION_BLOCK - GAP - FOOTER_BLOCK - pad;

  g.save();
  roundRect(g, pad, pad, imgW, imgH, 28);
  g.clip();
  g.fillStyle = '#2b3a3a';
  g.fillRect(pad, pad, imgW, imgH);
  if (shot) {
    /* Cover, not stretch. The shot is square and the box is not, so a
       band of it is taken — biased above centre, because that is where
       the pot is and the bottom of a square shot is mostly wheel. */
    const bandH = Math.min(shot.height, shot.width * (imgH / imgW));
    const sy = Math.max(0, (shot.height - bandH) * 0.34);
    g.drawImage(shot, 0, sy, shot.width, bandH, pad, pad, imgW, imgH);
  }
  g.restore();

  let y = pad + imgH + GAP;

  g.textAlign = 'left';
  g.fillStyle = GREEN;
  g.font = '600 22px ' + FACE;
  const kicker = [
    p.grade ? 'GRADE ' + p.grade : null,
    p.total != null ? String(p.total) : null,
    p.day != null ? 'DAY ' + p.day : null,
  ].filter(Boolean).join('   ·   ');
  g.fillText(kicker, pad, y);
  y += 52;

  g.fillStyle = INK;
  g.font = '400 62px ' + FACE;
  const titleLines = wrap(g, p.title || p.name || 'A pot', imgW).slice(0, 2);
  for (const line of titleLines) {
    g.fillText(line, pad, y);
    y += 70;
  }
  /* No padding out to two lines. Reserving the second line kept the
     caption at a fixed height, which sounds tidy and photographs as a
     hole in the middle of the card between the title and the sentence.
     The caption follows the title immediately and the slack collects
     above the footer instead, where empty space reads as margin. */

  if (caption && caption.trim()) {
    y += 14;
    g.fillStyle = INK_DIM;
    g.font = '400 30px ' + FACE;
    for (const line of wrap(g, caption.trim(), imgW).slice(0, 3)) {
      g.fillText(line, pad, y);
      y += 42;
    }
  }

  const foot = CARD_H - pad - 10;
  g.fillStyle = INK_DIM;
  g.font = '600 20px ' + FACE;
  const names = (p.glazes ?? []).map((id) => GLAZE_BY_ID[id]?.name).filter(Boolean);
  const bodyName = BODIES.find((b) => b.id === p.body)?.name;
  const credits = [bodyName, ...names].filter(Boolean).join('  ·  ');
  if (credits) g.fillText(credits.toUpperCase(), pad, foot - 34);

  g.fillStyle = INK;
  g.font = '700 26px ' + FACE;
  g.fillText('CELADON', pad, foot);
  if (signature && signature.trim()) {
    g.textAlign = 'right';
    g.fillStyle = INK_DIM;
    g.font = '400 26px ' + FACE;
    g.fillText(signature.trim(), CARD_W - pad, foot);
  }

  return cv;
}

/* ------------------------------------------------------------------ */
/*  Getting it off the device                                          */
/* ------------------------------------------------------------------ */

/**
 * Hand the picture over, by whatever route this device actually has.
 *
 * On an iPad the useful one is the share sheet, because a download goes
 * into Files and is then somebody else's problem; navigator.share with
 * a File puts it straight into Messages or Photos. It is not everywhere
 * though, and it rejects if the sheet is dismissed, so a plain download
 * stands behind it and a dismissal is not reported as a failure.
 */
export async function handOver(canvas, name, text) {
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
  if (!blob) return 'failed';
  const file = new File([blob], name + '.png', { type: 'image/png' });

  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text });
      return 'shared';
    } catch (e) {
      if (e && e.name === 'AbortError') return 'cancelled';
      // anything else: fall through and just save it
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name + '.png';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return 'downloaded';
}
