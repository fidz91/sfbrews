#!/usr/bin/env node
/**
 * Brewfather Batch JSON -> SFBrews Astro Post Importer
 *
 * Usage:
 *   npm run import:batches              # Create new draft posts (skips existing)
 *   npm run import:batches -- --update  # Also refresh `recipe:` specs & Target vs. Actual table on existing posts
 *   npm run import:batches -- --dry-run # Preview actions without writing files
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const BATCHES_DIR = path.join(ROOT_DIR, '_batches');
const POSTS_DIR = path.join(ROOT_DIR, 'src', 'content', 'posts');

const args = new Set(process.argv.slice(2));
const UPDATE_EXISTING = args.has('--update') || args.has('-u');
const DRY_RUN = args.has('--dry-run');

const TARGET_ACTUAL_START = '<!-- brewfather:target-vs-actual:start -->';
const TARGET_ACTUAL_END = '<!-- brewfather:target-vs-actual:end -->';

// ---------------------------------------------------------------------------
// Formatting & YAML helpers
// ---------------------------------------------------------------------------

function yamlStr(value) {
  const clean = String(value ?? '')
    .replace(/\r\n/g, ' ')
    .replace(/\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const escaped = clean.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `"${escaped}"`;
}

function round(val, decimals = 1) {
  const factor = 10 ** decimals;
  return Math.round((Number(val) + Number.EPSILON) * factor) / factor;
}

function isPositiveNumber(val) {
  return typeof val === 'number' && Number.isFinite(val) && val > 0;
}

function formatSg(val) {
  return isPositiveNumber(val) ? Number(val).toFixed(3) : null;
}

function formatPercent(val) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return null;
  const r = round(val, 1);
  return `${Number.isInteger(r) ? r.toFixed(0) : r.toFixed(1)}%`;
}

function formatWeightKg(kg) {
  const num = Number(kg ?? 0);
  if (num < 0.1 && num > 0) return `${round(num, 3)} kg`;
  return `${num.toFixed(2)} kg`;
}

function formatWeightGrams(g) {
  const num = Number(g ?? 0);
  const r = round(num, 1);
  return `${Number.isInteger(r) ? r.toFixed(0) : r.toFixed(1)} g`;
}

function formatVolumeL(liters) {
  const num = Number(liters ?? 0);
  return `${round(num, 1).toFixed(1)} L`;
}

function formatTempC(temp) {
  const num = Number(temp ?? 0);
  return `${round(num, 1).toFixed(1)}°C`;
}

function slugify(input) {
  return String(input ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function formatLocalDate(ms) {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function resolveBrewDate(batch) {
  // Brewfather stores midnight local time as UTC (e.g. 23:00Z in BST).
  // Prefer the `event-batch-brew-day` timestamp (usually ~09:00-10:00 UTC on the exact brew day)
  // when it's within 36 hours of `brewDate`, so dates stay accurate regardless of machine timezone.
  const brewDayEvent = (batch.events || []).find(
    (e) => e.eventType === 'event-batch-brew-day' && typeof e.time === 'number'
  );
  if (brewDayEvent && typeof batch.brewDate === 'number') {
    if (Math.abs(brewDayEvent.time - batch.brewDate) <= 36 * 60 * 60 * 1000) {
      return new Date(brewDayEvent.time).toISOString().slice(0, 10);
    }
  }
  if (typeof batch.brewDate === 'number') {
    return formatLocalDate(batch.brewDate);
  }
  if (brewDayEvent) {
    return new Date(brewDayEvent.time).toISOString().slice(0, 10);
  }
  return formatLocalDate(Date.now());
}

// ---------------------------------------------------------------------------
// Brewfather Batch JSON -> SFBrews data mapping
// ---------------------------------------------------------------------------

function mapHopUse(rawUse, time, temp) {
  const u = String(rawUse || 'Boil').trim().toLowerCase();
  if (u === 'first wort') return 'First Wort';
  if (u === 'dry hop') return 'Dry Hop';
  if (u === 'mash' || u === 'mash hop') return 'Mash Hop';
  if (u === 'flameout') return 'Flameout';
  if (u === 'aroma' || u === 'hop stand' || u === 'whirlpool') {
    return (isPositiveNumber(time) || isPositiveNumber(temp)) ? 'Whirlpool' : 'Flameout';
  }
  return 'Boil';
}

function formatHopTiming(hop, mappedUse) {
  const time = hop.time ?? 0;
  if (mappedUse === 'Dry Hop') {
    const unit = hop.timeUnit === 'min' ? 'min' : 'days';
    const base = `${time} ${unit}`;
    return hop.day != null ? `Day ${hop.day} (${base})` : base;
  }
  if (mappedUse === 'Whirlpool') {
    const base = `${time} min`;
    return isPositiveNumber(hop.temp) ? `${base} @ ${round(hop.temp, 0)}°C` : base;
  }
  if (mappedUse === 'Flameout') {
    return isPositiveNumber(time) ? `${time} min` : '0 min';
  }
  return `${time} min`;
}

function formatStyle(style) {
  if (!style || !style.name) return undefined;
  const name = style.name.trim();
  const catNum = style.categoryNumber ? String(style.categoryNumber).replace(/^0+/, '') : '';
  const letter = style.styleLetter ? String(style.styleLetter).trim() : '';
  const code = `${catNum}${letter}`;
  if (code) {
    return `${name} — BJCP ${code}`;
  }
  return name;
}

function formatMiscAmount(misc) {
  const amt = round(misc.amount ?? 0, 2);
  const unit = misc.unit || '';
  if (unit === 'items') {
    return `${amt} ${amt === 1 ? 'item' : 'items'}`;
  }
  return unit ? `${amt} ${unit}` : `${amt}`;
}

function buildWaterProfile(batch, recipe) {
  const water = recipe.water;
  if (!water || !water.total) return undefined;

  const total = water.total;
  const targetName = water.target?.name?.trim();
  const sourceName = total.name?.trim();
  let profileName = 'Target Water Profile';
  if (targetName && targetName.toLowerCase() !== 'style - general') {
    profileName = targetName;
  } else if (sourceName) {
    profileName = `${sourceName} (Adjusted)`;
  }

  const mashPh = isPositiveNumber(batch.measuredMashPh)
    ? round(batch.measuredMashPh, 2)
    : isPositiveNumber(water.mashPh)
      ? round(water.mashPh, 2)
      : 5.4;

  const waterAgents = (recipe.miscs || []).filter(
    (m) => String(m.type || '').toLowerCase() === 'water agent' && isPositiveNumber(m.amount)
  );

  const noteParts = [];
  if (waterAgents.length > 0) {
    const list = waterAgents.map((m) => `${m.name.trim()} ${formatMiscAmount(m)}`).join(', ');
    noteParts.push(`Additions: ${list}.`);
  }
  if (isPositiveNumber(total.soClRatio)) {
    noteParts.push(`SO4:Cl ratio ${round(total.soClRatio, 2)}:1.`);
  }

  return {
    profileName,
    ca: Math.round(total.calcium ?? 0),
    mg: Math.round(total.magnesium ?? 0),
    na: Math.round(total.sodium ?? 0),
    cl: Math.round(total.chloride ?? 0),
    so4: Math.round(total.sulfate ?? 0),
    hco3: Math.round(total.bicarbonate ?? 0),
    mashPh,
    notes: noteParts.length > 0 ? noteParts.join(' ') : undefined,
  };
}

function buildFermentationNotes(batch, recipe, bottlingFermentables) {
  const parts = [];
  const steps = recipe.fermentation?.steps || [];
  if (steps.length > 0) {
    const stepSummaries = steps.map((s) => {
      const label = (s.name && s.name.trim()) || s.type || 'Step';
      const temp = s.stepTemp != null ? `${round(s.stepTemp, 1)}°C` : '';
      const days = s.stepTime != null ? `${round(s.stepTime, 1)}d` : '';
      const pressure =
        isPositiveNumber(s.displayPressure)
          ? ` @ ${round(s.displayPressure, 1)} bar`
          : isPositiveNumber(s.pressure)
            ? ` @ ${round(s.pressure, 0)} psi`
            : '';
      const detail = [temp, days ? `for ${days}` : ''].filter(Boolean).join(' ');
      return `${label}${detail ? `: ${detail}` : ''}${pressure}`;
    });
    parts.push(stepSummaries.join(' → ') + '.');
  }

  if (isPositiveNumber(recipe.carbonation)) {
    parts.push(`Target carbonation: ${round(recipe.carbonation, 1)} vols CO2.`);
  }

  if (bottlingFermentables.length > 0) {
    const priming = bottlingFermentables
      .map((f) => `${formatWeightGrams((f.amount ?? 0) * 1000)} ${f.name.trim()}`)
      .join(', ');
    parts.push(`Priming: ${priming}.`);
  }

  return parts.length > 0 ? parts.join(' ') : undefined;
}

function parseBatch(batch) {
  const recipe = batch.recipe || {};
  const batchNo = batch.batchNo;
  const recipeName = (recipe.name || batch.name || `Batch ${batchNo ?? ''}`).trim();
  const customBatchName =
    batch.name &&
    batch.name.trim() &&
    batch.name.trim().toLowerCase() !== 'batch' &&
    batch.name.trim().toLowerCase() !== recipeName.toLowerCase()
      ? batch.name.trim()
      : null;

  const title = customBatchName ? `${recipeName} — ${customBatchName}` : recipeName;
  const baseSlug = slugify(recipeName) || `batch-${batchNo ?? 'untitled'}`;
  const beerStyle = formatStyle(recipe.style);
  const pubDate = resolveBrewDate(batch);

  // Measured actuals with planned recipe fallbacks
  const batchSizeL = isPositiveNumber(batch.measuredBatchSize)
    ? batch.measuredBatchSize
    : (recipe.batchSize ?? 20);
  const boilTimeMin = Math.round(recipe.boilTime ?? 60);
  const effNum = isPositiveNumber(batch.measuredEfficiency)
    ? batch.measuredEfficiency
    : (recipe.efficiency ?? 75);
  const og = round(isPositiveNumber(batch.measuredOg) ? batch.measuredOg : (recipe.og ?? 1.05), 3);
  const fg = round(isPositiveNumber(batch.measuredFg) ? batch.measuredFg : (recipe.fg ?? 1.01), 3);
  const abv = round(isPositiveNumber(batch.measuredAbv) ? batch.measuredAbv : (recipe.abv ?? 5.0), 1);
  const ibu = Math.round(
    isPositiveNumber(batch.estimatedIbu) ? batch.estimatedIbu : (recipe.ibu ?? 0)
  );
  const srm = round(
    isPositiveNumber(batch.estimatedColor) ? batch.estimatedColor : (recipe.color ?? 0),
    1
  );

  // Fermentables (separate bottling priming sugar from wort grist)
  const rawFermentables = recipe.fermentables || [];
  const bottlingFermentables = rawFermentables.filter(
    (f) => String(f.use || '').toLowerCase() === 'bottling'
  );
  const gristFermentables = rawFermentables.filter(
    (f) => String(f.use || '').toLowerCase() !== 'bottling' && isPositiveNumber(f.amount)
  );
  const totalGristKg = gristFermentables.reduce((sum, f) => sum + Number(f.amount || 0), 0);

  const fermentables = gristFermentables.map((f) => {
    const rawName = (f.name || 'Unknown Fermentable').trim();
    const supplier = (f.supplier || '').trim();
    const fullName =
      supplier && !rawName.toLowerCase().includes(supplier.toLowerCase())
        ? `${supplier} ${rawName}`
        : rawName;

    const percentage =
      totalGristKg > 0 ? round((Number(f.amount) / totalGristKg) * 100, 1) : round(f.percentage ?? 0, 1);
    const lovibond = f.color != null ? `${round(f.color, 1)} °L` : undefined;

    const useVal = (f.use || '').trim();
    let notes;
    if (useVal && useVal.toLowerCase() !== 'mash') {
      notes = `${useVal} addition`;
    }

    return {
      name: fullName,
      weight: formatWeightKg(f.amount),
      percentage,
      lovibond,
      notes,
    };
  });

  // Hops
  const hops = (recipe.hops || [])
    .filter((h) => isPositiveNumber(h.amount))
    .map((h) => {
      const use = mapHopUse(h.use, h.time, h.temp);
      return {
        name: (h.name || 'Unknown Hop').trim(),
        weight: formatWeightGrams(h.amount),
        alphaAcid: `${round(h.alpha ?? 0, 1)}%`,
        timing: formatHopTiming(h, use),
        use,
        ibuContribution: h.ibu != null ? round(h.ibu, 1) : undefined,
      };
    });

  // Yeast
  const yeasts = recipe.yeasts || [];
  const primaryYeast = yeasts[0] || { name: 'Unknown Yeast', laboratory: '', productId: '' };
  const yeastName = (primaryYeast.name || 'Unknown Yeast').trim();
  const yeastLab = (primaryYeast.laboratory || '').trim();
  const rawCode = (primaryYeast.productId || '').trim();
  // Avoid duplicate display in RecipeCard when productId is already inside yeast name
  const yeastCode =
    rawCode && yeastName.toLowerCase().includes(rawCode.toLowerCase()) ? '' : rawCode;

  const batchYeastMatch = (batch.batchYeasts || []).find(
    (by) => (by.name || '').trim().toLowerCase() === yeastName.toLowerCase()
  );
  const pitchAmount = batchYeastMatch?.amount ?? primaryYeast.amount;
  const pitchUnit = primaryYeast.unit || '';
  const pitchForm = primaryYeast.form || '';

  const pitchNoteParts = [];
  if (isPositiveNumber(pitchAmount)) {
    const unitLabel = pitchUnit ? ` ${pitchUnit}` : '';
    const formLabel = pitchForm ? ` (${pitchForm})` : '';
    pitchNoteParts.push(`Pitched ${round(pitchAmount, 1)}${unitLabel}${formLabel}.`);
  }
  if (isPositiveNumber(batch.measuredAttenuation)) {
    pitchNoteParts.push(`Measured attenuation: ${round(batch.measuredAttenuation, 1)}%.`);
  }
  if (yeasts.length > 1) {
    const extras = yeasts
      .slice(1)
      .map((y) => [y.laboratory, y.productId, y.name].filter(Boolean).join(' '))
      .join(', ');
    pitchNoteParts.push(`Additional yeast: ${extras}.`);
  }

  const yeast = {
    name: yeastName,
    lab: yeastLab,
    code: yeastCode,
    attenuation: `${Math.round(primaryYeast.attenuation ?? 75)}%`,
    tempRange:
      primaryYeast.minTemp != null && primaryYeast.maxTemp != null
        ? `${formatTempC(primaryYeast.minTemp)} – ${formatTempC(primaryYeast.maxTemp)}`
        : '',
    pitchNotes: pitchNoteParts.length > 0 ? pitchNoteParts.join(' ') : undefined,
  };

  // Mash steps
  const rawMashSteps = recipe.mash?.steps || [];
  const mash = rawMashSteps.map((s, idx) => {
    const defaultName =
      rawMashSteps.length === 1
        ? 'Single Infusion'
        : idx === rawMashSteps.length - 1 && (s.stepTemp ?? 0) >= 72
          ? 'Mash Out'
          : 'Saccharification Rest';
    return {
      step: (s.name && s.name.trim()) || defaultName,
      temp: formatTempC(s.stepTemp ?? s.displayStepTemp ?? 66),
      duration: `${Math.round(s.stepTime ?? 60)} min`,
    };
  });

  // Water & Fermentation
  const waterProfile = buildWaterProfile(batch, recipe);
  const fermentationNotes = buildFermentationNotes(batch, recipe, bottlingFermentables);

  // Non-water miscs (finings, flavors, nutrients, spices)
  const nonWaterMiscs = (recipe.miscs || []).filter(
    (m) => String(m.type || '').toLowerCase() !== 'water agent' && isPositiveNumber(m.amount)
  );

  // Brewer notes (filter out empty statusChanged events)
  const batchNotes = (batch.notes || [])
    .filter((n) => n && typeof n.note === 'string' && n.note.trim().length > 0)
    .sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0))
    .map((n) => ({
      date: n.timestamp ? formatLocalDate(n.timestamp) : null,
      status: n.status || null,
      text: n.note.trim(),
    }));

  const recipeNotes =
    typeof recipe.notes === 'string' && recipe.notes.trim().length > 0 ? recipe.notes.trim() : null;
  const tasteNotes =
    typeof batch.tasteNotes === 'string' && batch.tasteNotes.trim().length > 0
      ? batch.tasteNotes.trim()
      : null;

  // Tags
  const tagSet = new Set(['recipe', 'brewday']);
  if (recipe.style?.name) {
    const styleSlug = slugify(recipe.style.name);
    if (styleSlug) tagSet.add(styleSlug);
  }
  if (baseSlug) tagSet.add(baseSlug);

  // Pick main saccharification step (60–70°C) for Target vs. Actual table, falling back to first step
  const sacchStep =
    rawMashSteps.find((s) => {
      const t = s.stepTemp ?? s.displayStepTemp;
      return typeof t === 'number' && t >= 60 && t <= 70;
    }) || rawMashSteps[0];

  return {
    batchNo,
    batchNumberLabel: batchNo != null ? `Batch #${batchNo}` : undefined,
    title,
    recipeName,
    baseSlug,
    pubDate,
    bottlingDate: typeof batch.bottlingDate === 'number' ? formatLocalDate(batch.bottlingDate) : null,
    beerStyle,
    tags: [...tagSet],
    recipe: {
      batchSize: formatVolumeL(batchSizeL),
      boilTime: `${boilTimeMin} min`,
      efficiency: formatPercent(effNum) || '75%',
      og,
      fg,
      abv,
      ibu,
      srm,
      fermentables,
      hops,
      yeast,
      mash,
      waterProfile,
      fermentationNotes,
    },
    comparison: {
      mashTempTarget: sacchStep ? formatTempC(sacchStep.stepTemp ?? sacchStep.displayStepTemp) : null,
      mashPhTarget: isPositiveNumber(recipe.water?.mashPh) ? round(recipe.water.mashPh, 2).toFixed(2) : null,
      mashPhActual: isPositiveNumber(batch.measuredMashPh) ? round(batch.measuredMashPh, 2).toFixed(2) : null,
      preBoilTarget: formatSg(recipe.preBoilGravity),
      preBoilActual: formatSg(batch.measuredPreBoilGravity),
      ogTarget: formatSg(recipe.og),
      ogActual: formatSg(batch.measuredOg),
      fgTarget: formatSg(recipe.fg),
      fgActual: formatSg(batch.measuredFg),
      abvTarget: isPositiveNumber(recipe.abv) ? `${round(recipe.abv, 1).toFixed(1)}%` : null,
      abvActual: isPositiveNumber(batch.measuredAbv) ? `${round(batch.measuredAbv, 1).toFixed(1)}%` : null,
      effTarget: formatPercent(recipe.efficiency),
      effActual: formatPercent(batch.measuredEfficiency),
      batchSizeTarget: isPositiveNumber(recipe.batchSize) ? formatVolumeL(recipe.batchSize) : null,
      batchSizeActual: isPositiveNumber(batch.measuredBatchSize) ? formatVolumeL(batch.measuredBatchSize) : null,
    },
    nonWaterMiscs,
    batchNotes,
    recipeNotes,
    tasteNotes,
  };
}

// ---------------------------------------------------------------------------
// YAML & Markdown generation
// ---------------------------------------------------------------------------

function serializeRecipeBlock(r) {
  const lines = [];
  lines.push('recipe:');
  lines.push(`  batchSize: ${yamlStr(r.batchSize)}`);
  lines.push(`  boilTime: ${yamlStr(r.boilTime)}`);
  lines.push(`  efficiency: ${yamlStr(r.efficiency)}`);
  lines.push(`  og: ${r.og.toFixed(3)}`);
  lines.push(`  fg: ${r.fg.toFixed(3)}`);
  lines.push(`  abv: ${r.abv}`);
  lines.push(`  ibu: ${r.ibu}`);
  lines.push(`  srm: ${r.srm}`);

  lines.push('');
  lines.push('  fermentables:');
  for (const f of r.fermentables) {
    lines.push(`    - name: ${yamlStr(f.name)}`);
    lines.push(`      weight: ${yamlStr(f.weight)}`);
    lines.push(`      percentage: ${f.percentage}`);
    if (f.lovibond) lines.push(`      lovibond: ${yamlStr(f.lovibond)}`);
    if (f.notes) lines.push(`      notes: ${yamlStr(f.notes)}`);
  }

  lines.push('');
  lines.push('  hops:');
  for (const h of r.hops) {
    lines.push(`    - name: ${yamlStr(h.name)}`);
    lines.push(`      weight: ${yamlStr(h.weight)}`);
    lines.push(`      alphaAcid: ${yamlStr(h.alphaAcid)}`);
    lines.push(`      timing: ${yamlStr(h.timing)}`);
    lines.push(`      use: ${yamlStr(h.use)}`);
    if (h.ibuContribution !== undefined) {
      lines.push(`      ibuContribution: ${h.ibuContribution}`);
    }
  }

  lines.push('');
  lines.push('  yeast:');
  lines.push(`    name: ${yamlStr(r.yeast.name)}`);
  lines.push(`    lab: ${yamlStr(r.yeast.lab)}`);
  lines.push(`    code: ${yamlStr(r.yeast.code)}`);
  lines.push(`    attenuation: ${yamlStr(r.yeast.attenuation)}`);
  lines.push(`    tempRange: ${yamlStr(r.yeast.tempRange)}`);
  if (r.yeast.pitchNotes) {
    lines.push(`    pitchNotes: ${yamlStr(r.yeast.pitchNotes)}`);
  }

  lines.push('');
  lines.push('  mash:');
  for (const m of r.mash) {
    lines.push(`    - step: ${yamlStr(m.step)}`);
    lines.push(`      temp: ${yamlStr(m.temp)}`);
    lines.push(`      duration: ${yamlStr(m.duration)}`);
  }

  if (r.waterProfile) {
    const w = r.waterProfile;
    lines.push('');
    lines.push('  waterProfile:');
    lines.push(`    profileName: ${yamlStr(w.profileName)}`);
    lines.push(`    ca: ${w.ca}`);
    lines.push(`    mg: ${w.mg}`);
    lines.push(`    na: ${w.na}`);
    lines.push(`    cl: ${w.cl}`);
    lines.push(`    so4: ${w.so4}`);
    lines.push(`    hco3: ${w.hco3}`);
    lines.push(`    mashPh: ${w.mashPh.toFixed(2)}`);
    if (w.notes) lines.push(`    notes: ${yamlStr(w.notes)}`);
  }

  if (r.fermentationNotes) {
    lines.push('');
    lines.push(`  fermentationNotes: ${yamlStr(r.fermentationNotes)}`);
  }

  return lines.join('\n');
}

function buildTargetVsActualTable(c) {
  const rows = [
    ['Mash Temp', c.mashTempTarget, null],
    ['Mash pH', c.mashPhTarget, c.mashPhActual],
    ['Pre-Boil Gravity', c.preBoilTarget, c.preBoilActual],
    ['Original Gravity', c.ogTarget, c.ogActual],
    ['Final Gravity', c.fgTarget, c.fgActual],
    ['ABV', c.abvTarget, c.abvActual],
    ['Brewhouse Efficiency', c.effTarget, c.effActual],
    ['Batch Size (Fermenter)', c.batchSizeTarget, c.batchSizeActual],
  ];

  const lines = [
    TARGET_ACTUAL_START,
    '| Metric | Target | Actual | Notes |',
    '| :--- | :--- | :--- | :--- |',
  ];

  for (const [label, target, actual] of rows) {
    if (!target && !actual) continue;
    const targetCell = target ? `\`${target}\`` : '—';
    const actualCell = actual ? `\`${actual}\`` : '*—*';
    lines.push(`| **${label}** | ${targetCell} | ${actualCell} | |`);
  }

  lines.push(TARGET_ACTUAL_END);
  return lines.join('\n');
}

function renderNewMarkdown(data, slug) {
  const descStyle = data.beerStyle ? ` (${data.beerStyle})` : '';
  const description = `Recipe specifications, grist bill, hop schedule, and brewday notes for ${data.recipeName}${descStyle}.`;

  const fmLines = [
    '---',
    `title: ${yamlStr(data.title)}`,
    `subtitle: ${yamlStr('Recipe & Brewday')}`,
    `description: ${yamlStr(description)}`,
    `pubDate: ${data.pubDate}`,
    `category: "recipe"`,
    `featured: false`,
    `hidden: true`,
  ];

  if (data.batchNumberLabel) {
    fmLines.push(`batchNumber: ${yamlStr(data.batchNumberLabel)}`);
  }
  if (data.beerStyle) {
    fmLines.push(`beerStyle: ${yamlStr(data.beerStyle)}`);
  }
  fmLines.push(`readingTime: "5 min read"`);
  fmLines.push(`# heroImage: "${slug}.jpg"   # Drop _images/${slug}.jpg to auto-set, or specify a filename/URL here`);
  fmLines.push(`tags: [${data.tags.map(yamlStr).join(', ')}]`);
  fmLines.push('');
  fmLines.push(serializeRecipeBlock(data.recipe));
  fmLines.push('---');

  const bodyLines = [];
  const batchTag = data.batchNumberLabel ? ` (${data.batchNumberLabel})` : '';
  bodyLines.push(
    `*Draft imported from Brewfather${batchTag}. Add your narrative and photos, then flip \`hidden: false\` in the frontmatter to publish.*`
  );
  bodyLines.push('');
  bodyLines.push('## Recipe Concept & Overview');
  bodyLines.push('');
  if (data.recipeNotes) {
    bodyLines.push('**Brewfather Recipe Notes:**');
    bodyLines.push('');
    for (const line of data.recipeNotes.split(/\r?\n/)) {
      bodyLines.push(line.trim() ? `> ${line.trim()}` : '>');
    }
    bodyLines.push('');
  }
  bodyLines.push(
    `Write your introduction here—what inspired **${data.recipeName}**, what you were aiming for in the glass, and how the batch turned out.`
  );
  bodyLines.push('');
  bodyLines.push('## Grist & Malt Philosophy');
  bodyLines.push('');
  for (const f of data.recipe.fermentables) {
    const suffix = f.notes ? ` *(${f.notes})*` : '';
    bodyLines.push(`- **${f.name} (\`${f.percentage}%\`)**: Add notes on its role in the grist.${suffix}`);
  }
  bodyLines.push('');
  bodyLines.push('## Hop Schedule & Water Chemistry');
  bodyLines.push('');
  bodyLines.push(
    'Describe your bittering and aroma hop strategy, along with your water profile adjustments and mash pH.'
  );

  if (data.nonWaterMiscs.length > 0) {
    bodyLines.push('');
    bodyLines.push('## Finings & Adjunct Additions');
    bodyLines.push('');
    for (const m of data.nonWaterMiscs) {
      const timing = isPositiveNumber(m.time) ? ` @ ${m.time} ${m.timeUnit || 'min'}` : '';
      const useStr = m.use ? ` (${m.use}${timing})` : '';
      bodyLines.push(`- **${m.name.trim()}**: ${formatMiscAmount(m)}${useStr}`);
    }
  }

  bodyLines.push('');
  bodyLines.push('## Target vs. Actual Numbers');
  bodyLines.push('');
  bodyLines.push(buildTargetVsActualTable(data.comparison));
  bodyLines.push('');
  bodyLines.push('## Brewday & Fermentation Log');
  bodyLines.push('');
  const timelineParts = [`- **Brew Date**: ${data.pubDate}`];
  if (data.bottlingDate) {
    timelineParts.push(`- **Packaged / Kegged**: ${data.bottlingDate}`);
  }
  for (const n of data.batchNotes) {
    const prefix = [n.date, n.status].filter(Boolean).join(' · ');
    timelineParts.push(`- **${prefix || 'Batch Note'}**: ${n.text}`);
  }
  bodyLines.push(...timelineParts);
  bodyLines.push('');
  bodyLines.push(
    'Add your grain-to-glass brewday observations, mash/lauter notes, fermentation progress, and conditioning details.'
  );
  bodyLines.push('');
  bodyLines.push('## Tasting Notes & Next Iteration');
  bodyLines.push('');
  if (data.tasteNotes) {
    bodyLines.push('**Brewfather Tasting Notes:**');
    bodyLines.push('');
    for (const line of data.tasteNotes.split(/\r?\n/)) {
      bodyLines.push(line.trim() ? `> ${line.trim()}` : '>');
    }
    bodyLines.push('');
  }
  bodyLines.push('- **Appearance**: Color, clarity, and head retention.');
  bodyLines.push('- **Aroma**: Malt, hop, and yeast aromatics.');
  bodyLines.push('- **Flavor & Mouthfeel**: Balance, finish, and body.');
  bodyLines.push('- **What I\'d Change Next Time**: Any tweaks planned for the next iteration.');
  bodyLines.push('');

  return `${fmLines.join('\n')}\n\n${bodyLines.join('\n')}`;
}

// ---------------------------------------------------------------------------
// Existing post scanning & safe `--update` patching
// ---------------------------------------------------------------------------

function splitFrontmatter(raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---(\r?\n[\s\S]*)?$/);
  if (!match) return null;
  return {
    frontmatter: match[1],
    body: match[2] ?? '',
    eol: raw.includes('\r\n') ? '\r\n' : '\n',
  };
}

function extractBatchNumber(frontmatter) {
  const m = frontmatter.match(/^batchNumber:\s*["']?.*?(\d+)["']?\s*$/m);
  return m ? Number.parseInt(m[1], 10) : null;
}

function scanExistingPosts() {
  const bySlug = new Map();
  const byBatchNo = new Map();

  if (!fs.existsSync(POSTS_DIR)) return { bySlug, byBatchNo };

  for (const file of fs.readdirSync(POSTS_DIR)) {
    if (!file.endsWith('.md')) continue;
    const slug = file.replace(/\.md$/i, '');
    const fullPath = path.join(POSTS_DIR, file);
    const raw = fs.readFileSync(fullPath, 'utf8');
    const parsed = splitFrontmatter(raw);
    const batchNo = parsed ? extractBatchNumber(parsed.frontmatter) : null;
    const info = { slug, file, fullPath, batchNo };
    bySlug.set(slug, info);
    if (batchNo != null && !byBatchNo.has(batchNo)) {
      byBatchNo.set(batchNo, info);
    }
  }

  return { bySlug, byBatchNo };
}

function updateExistingPostFile(filePath, data) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const parts = splitFrontmatter(raw);
  if (!parts) {
    throw new Error(`Could not parse YAML frontmatter in ${path.basename(filePath)}`);
  }

  const newRecipeYaml = serializeRecipeBlock(data.recipe);
  const fmLines = parts.frontmatter.split(/\r?\n/);

  // Ensure batchNumber is present so future updates always match cleanly
  if (data.batchNumberLabel && !fmLines.some((l) => /^batchNumber:/.test(l))) {
    const insertIdx = fmLines.findIndex((l) => /^category:/.test(l));
    const batchLine = `batchNumber: ${yamlStr(data.batchNumberLabel)}`;
    if (insertIdx >= 0) {
      fmLines.splice(insertIdx + 1, 0, batchLine);
    } else {
      fmLines.push(batchLine);
    }
  }

  // Locate `recipe:` top-level block and replace only that block
  const recipeStart = fmLines.findIndex((l) => /^recipe:\s*$/.test(l));
  let updatedFm;
  if (recipeStart >= 0) {
    let recipeEnd = fmLines.length;
    for (let i = recipeStart + 1; i < fmLines.length; i++) {
      if (/^[a-zA-Z0-9_-]+:/.test(fmLines[i])) {
        recipeEnd = i;
        break;
      }
    }
    const before = fmLines.slice(0, recipeStart);
    const after = fmLines.slice(recipeEnd);
    updatedFm = [...before, ...newRecipeYaml.split('\n'), ...after].join('\n');
  } else {
    updatedFm = [...fmLines, '', ...newRecipeYaml.split('\n')].join('\n');
  }

  // Refresh Target vs. Actual table if marker comments exist in body
  let updatedBody = parts.body;
  const startIdx = updatedBody.indexOf(TARGET_ACTUAL_START);
  const endIdx = updatedBody.indexOf(TARGET_ACTUAL_END);
  if (startIdx >= 0 && endIdx > startIdx) {
    const tableBlock = buildTargetVsActualTable(data.comparison);
    updatedBody =
      updatedBody.slice(0, startIdx) +
      tableBlock +
      updatedBody.slice(endIdx + TARGET_ACTUAL_END.length);
  }

  const combined = `---\n${updatedFm}\n---${updatedBody}`;
  return parts.eol === '\r\n' ? combined.replace(/\r?\n/g, '\r\n') : combined;
}

// ---------------------------------------------------------------------------
// Main runner
// ---------------------------------------------------------------------------

function main() {
  if (!fs.existsSync(BATCHES_DIR)) {
    console.log(`No _batches/ directory found at ${BATCHES_DIR}. Create it and drop Brewfather Batch JSON exports inside.`);
    return;
  }

  const jsonFiles = fs
    .readdirSync(BATCHES_DIR)
    .filter((f) => f.toLowerCase().endsWith('.json'))
    .sort();

  if (jsonFiles.length === 0) {
    console.log('No .json files found in _batches/. Export a batch from Brewfather (JSON) and drop it into _batches/.');
    return;
  }

  const { bySlug, byBatchNo } = scanExistingPosts();
  const created = [];
  const updated = [];
  const skipped = [];

  for (const fileName of jsonFiles) {
    const fullJsonPath = path.join(BATCHES_DIR, fileName);
    let rawBatch;
    try {
      rawBatch = JSON.parse(fs.readFileSync(fullJsonPath, 'utf8'));
    } catch (err) {
      console.error(`[ERROR] Failed to parse ${fileName}: ${err.message}`);
      continue;
    }

    if (!rawBatch || !rawBatch.recipe) {
      console.warn(`[WARN] Skipping ${fileName}: does not look like a Brewfather Batch JSON export (missing "recipe" object).`);
      continue;
    }

    const data = parseBatch(rawBatch);

    // Resolve target post path
    let existing = data.batchNo != null ? byBatchNo.get(data.batchNo) : null;
    let targetSlug = data.baseSlug;

    if (!existing) {
      const slugMatch = bySlug.get(data.baseSlug);
      if (slugMatch) {
        if (slugMatch.batchNo != null && data.batchNo != null && slugMatch.batchNo !== data.batchNo) {
          // Different batch with the same recipe name -> disambiguate slug with -batch-XX
          targetSlug = `${data.baseSlug}-batch-${data.batchNo}`;
          existing = bySlug.get(targetSlug) || null;
        } else {
          // Existing post with matching slug (e.g. a hand-created placeholder without batchNumber)
          existing = slugMatch;
          targetSlug = slugMatch.slug;
        }
      }
    } else {
      targetSlug = existing.slug;
    }

    const targetPath = existing ? existing.fullPath : path.join(POSTS_DIR, `${targetSlug}.md`);
    const relTarget = path.relative(ROOT_DIR, targetPath).replace(/\\/g, '/');

    if (existing) {
      if (!UPDATE_EXISTING) {
        skipped.push({ fileName, relTarget, batchNo: data.batchNo, title: data.title });
        console.log(`[SKIP]    Batch #${data.batchNo ?? '?'} (${data.title}) -> ${relTarget} already exists (use --update to refresh specs)`);
        continue;
      }

      const nextContent = updateExistingPostFile(targetPath, data);
      if (!DRY_RUN) {
        fs.writeFileSync(targetPath, nextContent, 'utf8');
      }
      updated.push({ fileName, relTarget, batchNo: data.batchNo, title: data.title });
      console.log(`[UPDATE]  Batch #${data.batchNo ?? '?'} (${data.title}) -> ${relTarget}${DRY_RUN ? ' (dry-run)' : ''}`);
    } else {
      const mdContent = renderNewMarkdown(data, targetSlug);
      if (!DRY_RUN) {
        fs.writeFileSync(targetPath, mdContent, 'utf8');
      }
      const newInfo = { slug: targetSlug, file: `${targetSlug}.md`, fullPath: targetPath, batchNo: data.batchNo };
      bySlug.set(targetSlug, newInfo);
      if (data.batchNo != null) byBatchNo.set(data.batchNo, newInfo);
      created.push({ fileName, relTarget, batchNo: data.batchNo, title: data.title });
      console.log(`[CREATE]  Batch #${data.batchNo ?? '?'} (${data.title}) -> ${relTarget} (hidden: true)${DRY_RUN ? ' (dry-run)' : ''}`);
    }
  }

  console.log('');
  console.log(
    `Done${DRY_RUN ? ' (dry-run)' : ''}: ${created.length} created, ${updated.length} updated, ${skipped.length} skipped.`
  );
}

main();
