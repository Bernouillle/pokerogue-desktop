// ==PokeRogueAutopilot==
// @name     PokeRogue Desktop Autopilot
// @version  2.9.0
// @requires window.__pokerogue.game (PokeRogue Desktop, Offline-Modus)
// ==/PokeRogueAutopilot==
//
// Spielt einen normalen Classic-Run selbststaendig und lernt von Run zu Run dazu.
//
// Diese Datei ist absichtlich eine einzige, eigenstaendige JavaScript-Datei:
// Sie kann jederzeit durch eine neuere Version ersetzt werden (siehe README, Abschnitt Autopilot).
// Am Spiel selbst wird nichts veraendert. Der Autopilot liest nur den Spielzustand und
// "drueckt" dieselben Knoepfe bzw. ruft dieselben Auswahl-Funktionen auf wie ein Mensch.
//
// Lerndaten (was hat in frueheren Runs funktioniert) liegen getrennt in lerndaten.json
// und bleiben beim Austausch dieser Datei erhalten.

(() => {
  "use strict";

  const VERSION = "2.9.0";
  const MEMORY_FORMAT = 1;

  if (window.__autopilot?.stop) {
    window.__autopilot.stop();
    window.__autopilot.destroyOverlay?.();
  }

  // ---------------------------------------------------------------------------
  // Konstanten aus dem PokeRogue-Quellcode (Enums werden beim Bauen eingesetzt und
  // sind zur Laufzeit nicht sichtbar). Bei einem groesseren Spiel-Update hier pruefen.
  // ---------------------------------------------------------------------------
  const Button = { UP: 0, DOWN: 1, LEFT: 2, RIGHT: 3, SUBMIT: 4, ACTION: 5, CANCEL: 6 };
  const Command = { FIGHT: 0, BALL: 1, POKEMON: 2, RUN: 3, TERA: 4 };
  const Stat = { HP: 0, ATK: 1, DEF: 2, SPATK: 3, SPDEF: 4, SPD: 5 };
  const MoveCategory = { PHYSICAL: 0, SPECIAL: 1, STATUS: 2 };
  const MoveTarget = { USER: 0, ALL_NEAR_OTHERS: 4, ALL_OTHERS: 2, NEAR_ALLY: 10, ALLY: 11, USER_AND_ALLIES: 13, USER_SIDE: 15 };
  const BattleType = { WILD: 0, TRAINER: 1, MYSTERY_ENCOUNTER: 3 };
  const BattlerIndex = { PLAYER: 0, PLAYER_2: 1, ENEMY: 2, ENEMY_2: 3 };
  const PartyUiMode = {
    SWITCH: 0, FAINT_SWITCH: 1, POST_BATTLE_SWITCH: 2, REVIVAL_BLESSING: 3, MODIFIER: 4, MOVE_MODIFIER: 5,
    TM_MODIFIER: 6, REMEMBER_MOVE_MODIFIER: 7, MODIFIER_TRANSFER: 8, SPLICE: 9, RELEASE: 10, CHECK: 11,
    SELECT: 12, DISCARD: 13, EVOLUTION_ITEM_MODIFIER: 14, FORM_CHANGE_ITEM_MODIFIER: 15,
  };
  const PartyOption = { CANCEL: -1, SEND_OUT: 0, PASS_BATON: 1, REVIVE: 2, APPLY: 3, TEACH: 4, SELECT: 13, MOVE_1: 3000 };
  const SummaryUiMode = { DEFAULT: 0, LEARN_MOVE: 1 };
  const UiMode = { MESSAGE: 0, TITLE: 1, EGG_GACHA: 28 }; // Auszug aus dem UiMode-Enum des Spiels
  const SaveSlotUiMode = { LOAD: 0, SAVE: 1 };
  const PokeballType = { POKEBALL: 0, GREAT_BALL: 1, ULTRA_BALL: 2, ROGUE_BALL: 3, MASTER_BALL: 4 };
  const MAX_WAVE = 200;
  const AiType = { RANDOM: 0, SMART_RANDOM: 1, SMART: 2 }; // Gegner-KI (src/enums/ai-type.ts)
  // Neue Arten (noch nie gefangen) werden nur vor dieser Welle gefangen. Feste Regel, lernt nicht mit (ab 2.3).
  const NEW_SPECIES_CATCH_BEFORE_WAVE = 185;
  // Austausch bei vollem Team (ab 2.8): bis zu dieser Welle, und nur ab diesem Gesamtvorteil (etwa in Basiswert-Punkten).
  const SWAP_BEFORE_WAVE = 185;
  const SWAP_MIN_GAIN = 60;

  // ---------------------------------------------------------------------------
  // Grundwerte der Strategie. Der Lernteil passt "params" nach jedem Run an.
  // ---------------------------------------------------------------------------
  const DEFAULT_PARAMS = {
    switchThreat: 0.9, // wechseln, wenn der Gegner uns zuerst mit >= diesem HP-Anteil trifft ...
    switchGain: 0.35, // ... und ein Ersatz mindestens so viel besser dasteht
    setupSafety: 0.3, // Statuswert-Boost nur, wenn der Gegner hoechstens so viel Schaden macht
    catchMinBst: 400, // Wilde Pokemon ab diesem Basiswert fangen, wenn Platz im Team ist
    catchUntilWave: 150,
    healBelow: 0.5, // Heiltraenke kaufen, wenn ein Teammitglied darunter liegt
    rerollMoneyFactor: 3, // neu wuerfeln, wenn Geld > Faktor * Kosten und alles schlecht ist
    itemLearnWeight: 1, // Gewicht der gelernten Item-Bewertungen
  };
  const PARAM_LIMITS = {
    switchThreat: [0.5, 1.5], switchGain: [0.1, 0.8], setupSafety: [0.1, 0.6], catchMinBst: [250, 600],
    catchUntilWave: [20, 190], healBelow: [0.25, 0.8], rerollMoneyFactor: [1.5, 10], itemLearnWeight: [0, 3],
  };

  const ITEM_BASE = {
    // Dauerhafte Staerke fuer das Team
    EXP_SHARE: 34, EXP_BALANCE: 22, EXP_CHARM: 20, SUPER_EXP_CHARM: 28, GOLDEN_EXP_CHARM: 34, LUCKY_EGG: 24, GOLDEN_EGG: 32,
    LEFTOVERS: 36, SHELL_BELL: 34, FOCUS_BAND: 26, QUICK_CLAW: 22, KINGS_ROCK: 24, SCOPE_LENS: 22, WIDE_LENS: 22,
    MULTI_LENS: 38, GRIP_CLAW: 14, BATON: 6, SOUL_DEW: 26, LEEK: 10, EVIOLITE: 18, SOOTHE_BELL: 4,
    BASE_STAT_BOOSTER: 26, ATTACK_TYPE_BOOSTER: 24, SPECIES_STAT_BOOSTER: 14, RARE_SPECIES_STAT_BOOSTER: 18,
    REVIVER_SEED: 30, WHITE_HERB: 10, MYSTICAL_ROCK: 6, BERRY: 12, HEALING_CHARM: 22, BERRY_POUCH: 18, CANDY_JAR: 12,
    RARE_CANDY: 22, RARER_CANDY: 34, EVOLUTION_ITEM: 26, RARE_EVOLUTION_ITEM: 30, FORM_CHANGE_ITEM: 8, RARE_FORM_CHANGE_ITEM: 10,
    AMULET_COIN: 18, GOLDEN_PUNCH: 10, COIN_CASE: 14, LOCK_CAPSULE: 4, MAP: 2, OVAL_CHARM: 4, CATCHING_CHARM: 6,
    SHINY_CHARM: 4, ABILITY_CHARM: 4, IV_SCANNER: 2, MEGA_BRACELET: 8, DYNAMAX_BAND: 8, TERA_ORB: 2, TERA_SHARD: 2,
    MINT: 4, TOXIC_ORB: 1, FLAME_ORB: 1, NUGGET: 10, BIG_NUGGET: 14, RELIC_GOLD: 18, GOLDEN_POKEBALL: 30,
    TEMP_STAT_STAGE_BOOSTER: 6, DIRE_HIT: 6, LURE: 1, SUPER_LURE: 1, MAX_LURE: 1, SUPER_REPEL: 1, MAX_REPEL: 1,
    POKEBALL: 6, GREAT_BALL: 8, ULTRA_BALL: 10, ROGUE_BALL: 12, MASTER_BALL: 20,
    TM_COMMON: 8, TM_GREAT: 12, TM_ULTRA: 16, PP_UP: 3, PP_MAX: 4, ETHER: 2, MAX_ETHER: 3, ELIXIR: 3, MAX_ELIXIR: 4,
    POTION: 3, SUPER_POTION: 4, HYPER_POTION: 5, MAX_POTION: 6, FULL_RESTORE: 7, FULL_HEAL: 2,
    REVIVE: 3, MAX_REVIVE: 4, SACRED_ASH: 5,
    // Problematische Ablaeufe meiden
    MEMORY_MUSHROOM: -50, DNA_SPLICERS: -50, MINI_BLACK_HOLE: 4, VOUCHER: 1, VOUCHER_PLUS: 2, VOUCHER_PREMIUM: 3,
    EVOLUTION_TRACKER_GIMMIGHOUL: 2,
  };

  // ---------------------------------------------------------------------------
  // Zustand
  // ---------------------------------------------------------------------------
  const ap = {
    version: VERSION,
    running: false,
    timer: null,
    busyUntil: 0,
    lastKey: "",
    lastChange: Date.now(),
    lastActionKey: "",
    sameActionCount: 0,
    log: [],
    memory: null,
    memoryDirty: false,
    run: null, // aktueller Run (fuer das Lernen)
    learnMove: new WeakMap(), // Entscheidungen je LearnMovePhase
    modifierPhaseState: new WeakMap(),
    turnState: new Map(),
    pendingTarget: {},
    pendingItem: null,
    lastWave: 0,
    stats: { actions: 0, errors: 0 },
    stopReason: "",
  };
  window.__autopilot = ap;

  // ---------------------------------------------------------------------------
  // Hilfsfunktionen
  // ---------------------------------------------------------------------------
  function log(msg, level = "info") {
    const line = `${new Date().toLocaleTimeString()} ${msg}`;
    ap.log.push(line);
    if (ap.log.length > 300) ap.log.shift();
    try {
      window.pokerogueDesktop?.log?.(level, `[Autopilot] ${msg}`);
    } catch {}
    console.log(`[AP] ${msg}`);
    updateOverlay();
  }

  const game = () => window.__pokerogue?.game;
  const scene = () => game()?.scene?.getScene("battle");
  const phaseOf = s => s?.phaseManager?.getCurrentPhase?.();
  const handlerName = h => h?.constructor?.name ?? "?";
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const safe = (fn, fallback) => {
    try {
      const v = fn();
      return v === undefined ? fallback : v;
    } catch {
      return fallback;
    }
  };
  const rnd = () => Math.random();
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());

  function wait(t) {
    ap.busyUntil = Date.now() + ms(t);
  }

  function press(handler, button) {
    ap.stats.actions++;
    return handler.processInput(button);
  }

  function selectOption(handler, index) {
    const opts = handler.options ?? [];
    const max = handler.maxOptions ?? opts.length;
    if (index < 0 || index >= opts.length) return false;
    if (opts.length > max && typeof handler.setScrollCursor === "function") {
      const scroll = clamp(index - (max - 1), 0, opts.length - max);
      handler.setScrollCursor(scroll);
      handler.setCursor(index - scroll);
    } else {
      handler.setCursor(index);
    }
    return press(handler, Button.ACTION);
  }

  function pname(p) {
    return safe(() => p.getNameToRender?.() ?? p.name, "?");
  }

  function moveName(m) {
    return safe(() => m.name, String(m?.id));
  }

  // ---------------------------------------------------------------------------
  // Lerngedaechtnis
  // ---------------------------------------------------------------------------
  function freshMemory() {
    return {
      format: MEMORY_FORMAT,
      createdBy: VERSION,
      runs: [],
      bestWave: 0,
      wins: 0,
      params: { ...DEFAULT_PARAMS },
      bestParams: { ...DEFAULT_PARAMS },
      bestParamsScore: 0,
      starters: {}, // speciesId -> { n, sum }
      // modifierId -> { n, sum }: um wie viele Wellen der Run nach der Wahl weiter kam als vergleichbare Runs (ab 2.2)
      itemGain: {},
      encounters: {}, // "encounterType:option" -> { n, sum }
      biomeGain: {}, // Biom-ID -> { n, sum }: Wellen mehr oder weniger als ueblich (ab 2.9)
      dangers: {}, // gegnerische speciesId -> Anzahl K.O. / Run-Ende
      leads: {}, // speciesId des Anfuehrers -> { n, sum }
      carries: {}, // speciesId als Hauptträger -> { n, sum } (Welle beim Rollenende)
    };
  }

  async function loadMemory() {
    let mem = null;
    try {
      const raw = await window.pokerogueDesktop?.autopilot?.loadMemory?.();
      if (raw) mem = JSON.parse(raw);
    } catch (e) {
      log(`Lerndaten nicht lesbar, starte neu: ${e.message}`, "warn");
    }
    if (!mem && !window.pokerogueDesktop?.autopilot) {
      try {
        mem = JSON.parse(localStorage.getItem("pokerogueDesktopAutopilotMemory") || "null");
      } catch {}
    }
    const base = freshMemory();
    ap.memory = mem && mem.format === MEMORY_FORMAT ? { ...base, ...mem, params: { ...DEFAULT_PARAMS, ...mem.params } } : base;
    // Bis 2.1 wurden Belohnungen nach der Endwelle des Runs bewertet. Diese Zaehler waren verzerrt (Items der ersten
    // Wellen galten als schlecht, der Autopilot liess dadurch die meisten Belohnungen liegen) und werden verworfen.
    delete ap.memory.items;
    if (ap.memory.starterStatsVersion !== 1) safe(() => rebuildStarterStats(ap.memory), null);
    log(`Lerndaten geladen: ${ap.memory.runs.length} Runs, beste Welle ${ap.memory.bestWave}`);
    if (!ap.net) await loadNet();
  }

  async function saveMemory() {
    if (!ap.memory) return;
    const raw = JSON.stringify(ap.memory);
    try {
      if (window.pokerogueDesktop?.autopilot?.saveMemory) {
        await window.pokerogueDesktop.autopilot.saveMemory(raw);
      } else {
        localStorage.setItem("pokerogueDesktopAutopilotMemory", raw);
      }
      ap.memoryDirty = false;
    } catch (e) {
      log(`Lerndaten konnten nicht gespeichert werden: ${e.message}`, "warn");
    }
  }

  function statAvg(entry, prior = 0, priorN = 2) {
    if (!entry) return prior;
    return (entry.sum + prior * priorN) / (entry.n + priorN);
  }

  // ---------------------------------------------------------------- Starter-Lerndaten (ab 2.7)
  // Starter und Anfuehrer werden aus den gespeicherten Runs neu berechnet, juengere Runs zaehlen mehr:
  // Jeder Run davor zaehlt nur STARTER_DECAY-mal so viel (nach 14 Runs noch die Haelfte). So verdraengen
  // alte Runs schwaecherer Bot-Versionen nicht die aktuellen Ergebnisse.
  const STARTER_DECAY = 0.95;

  function rebuildStarterStats(mem) {
    const runs = mem.runs ?? [];
    if (!runs.length) return;
    const starters = {};
    const leads = {};
    let w = 1;
    for (let i = runs.length - 1; i >= 0; i--) {
      const r = runs[i];
      const ids = Array.isArray(r.starters) ? r.starters : [];
      for (const id of new Set(ids)) {
        const e = (starters[id] ||= { n: 0, sum: 0 });
        e.n += w;
        e.sum += w * r.wave;
      }
      if (ids.length) {
        const e = (leads[ids[0]] ||= { n: 0, sum: 0 });
        e.n += w;
        e.sum += w * r.wave;
      }
      w *= STARTER_DECAY;
    }
    const round = t => {
      for (const e of Object.values(t)) {
        e.n = Math.round(e.n * 1000) / 1000;
        e.sum = Math.round(e.sum * 10) / 10;
      }
      return t;
    };
    mem.starters = round(starters);
    mem.leads = round(leads);
    mem.starterStatsVersion = 1;
  }

  function globalAvgWave() {
    const runs = ap.memory?.runs ?? [];
    if (runs.length === 0) return 30;
    const recent = runs.slice(-30);
    return recent.reduce((a, r) => a + r.wave, 0) / recent.length;
  }

  /** Gelernter Zusatzwert fuer etwas, das in frueheren Runs genommen wurde (positiv = mit langen Runs verbunden). */
  function learnedBonus(table, key) {
    const e = ap.memory?.[table]?.[key];
    const avg = globalAvgWave();
    if (!e || e.n === 0) return 2; // leichte Neugier auf Unbekanntes
    const mean = statAvg(e, avg, 3);
    const explore = 6 / Math.sqrt(e.n + 1);
    return (mean - avg) * 0.6 + explore;
  }

  function newRun(reason) {
    const p = ap.memory.params;
    ap.run = {
      startedAt: Date.now(),
      reason,
      starters: [],
      items: [],
      encounters: [],
      biomes: [],
      faints: [],
      params: { ...p },
      wave: 0,
      netMode: ap.net?.mode === "selbst",
    };
  }

  function ensureRun() {
    if (!ap.run && ap.memory?.currentRun) ap.run = ap.memory.currentRun;
    if (!ap.run) newRun("fortgesetzt");
    return ap.run;
  }

  function credit(table, key, wave) {
    const t = (ap.memory[table] ||= {});
    const e = (t[key] ||= { n: 0, sum: 0 });
    e.n++;
    e.sum += wave;
  }

  // ---------------------------------------------------------------- Neues ausprobieren (ab 2.6)
  // Versteckte Faehigkeit und Ei-Attacken der Starter werden ausprobiert und bewertet: Jede Neuerung
  // laeuft mindestens TRIAL_MIN Runs, bevor sie verworfen werden kann. Danach entscheiden die Lerndaten
  // (Wellen ueber/unter dem Median der letzten 30 Runs, mit / ohne), und beide Seiten werden weiter
  // gelegentlich gespielt, damit die Bewertung aktuell bleibt.
  const TRIAL_MIN = 8;
  const TRIAL_EXPLORE = 0.15;

  function trialEntry(key) {
    const t = (ap.memory.trials ||= {});
    return (t[key] ||= { on: { n: 0, sum: 0 }, off: { n: 0, sum: 0 } });
  }

  /** Mittelwert mit Vorsicht: wenige Runs ziehen Richtung 0 (= durchschnittlicher Run). */
  function trialMean(e) {
    return e.sum / (e.n + 3);
  }

  /** Soll die Neuerung in diesem Run an sein? Gibt auch den Grund fuers Protokoll zurueck. */
  function trialDecide(key) {
    const e = trialEntry(key);
    if (e.on.n < TRIAL_MIN) return { on: true, why: `Versuch ${e.on.n + 1}/${TRIAL_MIN}` };
    const on = trialMean(e.on);
    const off = trialMean(e.off);
    const better = on >= off - 3;
    const r = rnd();
    if (better) return r < TRIAL_EXPLORE * 0.6 ? { on: false, why: "Vergleichsrun ohne" } : { on: true, why: `bewaehrt (${on.toFixed(1)} vs ${off.toFixed(1)})` };
    return r < TRIAL_EXPLORE ? { on: true, why: `erneuter Versuch (${on.toFixed(1)} vs ${off.toFixed(1)})` } : { on: false, why: null };
  }

  function creditTrials(trials, wave, prevRuns) {
    if (!trials?.length) return;
    const waves = prevRuns.slice(-30).map(r => r.wave).sort((a, b) => a - b);
    if (waves.length < 5) return;
    const med = waves[Math.floor(waves.length / 2)];
    const delta = clamp(wave - med, -80, 80);
    for (const t of trials) {
      const e = trialEntry(t.key)[t.on ? "on" : "off"];
      e.n++;
      e.sum += delta;
    }
    ap.memoryDirty = true;
  }

  /** Wie viele Wellen kamen die letzten Runs, die fromWave erreicht hatten, im Schnitt noch weiter? */
  function expectedRemaining(fromWave, runs) {
    let n = 0;
    let sum = 0;
    for (const r of runs) {
      if (r.wave < fromWave) continue;
      n++;
      sum += r.wave - fromWave;
    }
    return n >= 5 ? sum / n : null;
  }

  /**
   * Belohnungen (ab 2.2) und Biome (ab 2.9) bewerten: nicht nach der Endwelle des Runs, sondern danach, wie weit der Run nach der Wahl
   * noch kam, verglichen mit den letzten 100 Runs, die dieselbe Welle erreicht hatten. So zaehlen fruehe Niederlagen
   * nicht gegen Items, die es nur in den ersten Wellen gibt, und spaete Items bekommen keinen Bonus, nur weil der Run
   * bis dahin ohnehin schon weit war.
   */
  function creditGain(table, entries, wave) {
    const runs = ap.memory.runs.slice(-101, -1); // ohne den gerade beendeten Run
    const first = new Map();
    for (const e of entries ?? []) {
      const [id, at] = String(e).split("@");
      const w = Number(at);
      // Eintraege ohne Welle (Run aus einer Version vor 2.2 fortgesetzt) zaehlen nicht
      if (!at || !Number.isFinite(w) || first.has(id)) continue;
      first.set(id, w);
    }
    for (const [id, at] of first) {
      const exp = expectedRemaining(at, runs);
      if (exp !== null) credit(table, id, clamp(wave - at - exp, -60, 60));
    }
  }

  /**
   * Gelernter Zuschlag fuer eine Belohnung. Er verschiebt die festen Regelwerte (0 bis 38) hoechstens um +-10,
   * damit die Regeln entscheiden und die Erfahrung nur bei aehnlich guten Items den Ausschlag gibt.
   */
  function itemLearnedBonus(id) {
    const e = ap.memory?.itemGain?.[id];
    if (!e || !e.n) return 0;
    const mean = e.sum / (e.n + 5); // wenige Beobachtungen zaehlen kaum
    return clamp(mean * 0.25 * P().itemLearnWeight, -10, 10);
  }

  function finishRun(won) {
    const s = scene();
    const run = ensureRun();
    const wave = won ? MAX_WAVE : (safe(() => s.currentBattle.waveIndex, run.wave) || run.wave);
    const mem = ap.memory;
    const enemies = safe(() => s.getEnemyField().map(p => p.species.speciesId), []);
    const record = {
      date: new Date().toISOString(),
      wave,
      won,
      starters: run.starters,
      killers: enemies,
      biome: safe(() => s.arena.biomeId, null),
      params: run.params,
      minutes: Math.round((Date.now() - run.startedAt) / 60000),
    };
    mem.runs.push(record);
    if (mem.runs.length > 500) mem.runs.splice(0, mem.runs.length - 500);
    if (won) mem.wins++;
    mem.bestWave = Math.max(mem.bestWave, wave);

    for (const id of new Set(run.starters)) credit("starters", id, wave);
    safe(() => rebuildStarterStats(mem), null);
    safe(() => creditTrials(run.trials, wave, mem.runs.slice(0, -1)), null);
    if (run.lead) credit("leads", run.lead, wave);
    const lastCarry = safe(() => carryOf(s), null);
    if (lastCarry) credit("carries", spKey(lastCarry), wave);
    creditGain("itemGain", run.items, wave);
    for (const e of run.encounters) {
      // Endete der Run kurz nach dem Encounter, war die Wahl vermutlich schuld: stark abwerten.
      const [key, at] = String(e).split("@");
      const encWave = Number(at) || 0;
      credit("encounters", key, encWave && wave - encWave <= 1 ? Math.min(wave, encWave) * 0.3 : wave);
    }
    creditGain("biomeGain", run.biomes, wave);
    if (!won) for (const id of enemies) mem.dangers[id] = (mem.dangers[id] ?? 0) + 1;

    // Kurzer Bericht, woran der Run gescheitert ist (fuer Status und Auswertung)
    record.team = safe(() => s.getPlayerParty().map(p => `${pname(p)} L${p.level}`), []);
    record.foes = safe(() => s.getEnemyField().map(p => `${pname(p)} L${p.level}${p.isBoss() ? " Boss" : ""}`), []);
    record.trainer = safe(() => (s.currentBattle.trainer ? s.currentBattle.trainer.getName?.() ?? "Trainer" : null), null);
    if (!won) log(`Niederlage gegen ${record.foes.join(" + ")}${record.trainer ? ` (${record.trainer})` : ""}; Team: ${record.team.join(", ")}`);
    adaptParams(wave);
    safe(() => netFinishRun(wave, !won));
    log(`Run beendet bei Welle ${wave}${won ? " (GEWONNEN!)" : ""}. Runs: ${mem.runs.length}, beste Welle: ${mem.bestWave}`);
    ap.run = null;
    mem.currentRun = null;
    saveMemory();
  }

  /**
   * Einfache Evolutionsstrategie (1+1): Die besten Parameter werden behalten.
   * Ein neuer Run probiert leicht veraenderte Werte. Ist er besser als der Durchschnitt
   * der letzten Runs mit den besten Parametern, werden die neuen Werte uebernommen.
   */
  function adaptParams(wave) {
    const mem = ap.memory;
    const tried = ap.run?.params ?? mem.params;
    const bestRuns = mem.runs.filter(r => sameParams(r.params, mem.bestParams)).slice(-5);
    const bestScore = bestRuns.length ? bestRuns.reduce((a, r) => a + r.wave, 0) / bestRuns.length : mem.bestParamsScore;
    if (wave > bestScore + 2 || mem.runs.length <= 1) {
      mem.bestParams = { ...tried };
      mem.bestParamsScore = wave;
      log(`Strategie verbessert (Welle ${wave} > ${bestScore.toFixed(1)}), neue Grundwerte uebernommen.`);
    } else {
      mem.bestParamsScore = bestScore;
    }
    // Naechsten Run mit leicht veraenderten Werten probieren (jeder 3. Run unveraendert zur Kontrolle).
    const next = { ...mem.bestParams };
    if (mem.runs.length % 3 !== 0) {
      for (const [k, [lo, hi]] of Object.entries(PARAM_LIMITS)) {
        if (rnd() < 0.5) {
          next[k] = clamp(next[k] + gauss() * (hi - lo) * 0.08, lo, hi);
          if (k === "catchMinBst" || k === "catchUntilWave") next[k] = Math.round(next[k]);
        }
      }
    }
    mem.params = next;
  }

  function sameParams(a, b) {
    if (!a || !b) return false;
    return Object.keys(PARAM_LIMITS).every(k => Math.abs((a[k] ?? 0) - (b[k] ?? 0)) < 1e-9);
  }

  const P = () => ap.memory?.params ?? DEFAULT_PARAMS;

  // ---------------------------------------------------------------------------
  // Kampfbewertung
  // ---------------------------------------------------------------------------
  function usableMoves(p) {
    const out = [];
    const moveset = safe(() => p.getMoveset(), []);
    moveset.forEach((pm, i) => {
      if (!pm) return;
      const ok = safe(() => pm.isUsable(p, false, true)[0], true) && safe(() => p.isMoveSelectable(pm.moveId)[0], true);
      if (ok && pm.getMovePp() - pm.ppUsed > 0) out.push({ index: i, pm, move: pm.getMove() });
    });
    return out;
  }

  function accuracyOf(move) {
    const acc = safe(() => move.accuracy, 100);
    return acc < 0 ? 1 : acc / 100;
  }

  function hitsOf(move) {
    if (safe(() => move.hasAttr("MultiHitAttr"), false)) {
      const t = safe(() => move.getAttrs("MultiHitAttr")[0].multiHitType, 0);
      return t === 1 ? 2 : t === 2 ? 3 : 3.1; // TWO, THREE, sonst 2-5
    }
    return 1;
  }

  /** Erwarteter Schaden (HP) eines Angriffs von source auf target. */
  function damageOf(source, target, move, { crit = false } = {}) {
    if (move.category === MoveCategory.STATUS) return 0;
    const r = safe(
      () =>
        target.getAttackDamage({
          source,
          move,
          ignoreAbility: !safe(() => target.waveData.abilityRevealed, true),
          ignoreSourceAbility: false,
          ignoreAllyAbility: true,
          ignoreSourceAllyAbility: false,
          isCritical: crit,
          simulated: true,
        }),
      null,
    );
    if (!r) return 0;
    return (r.damage ?? 0) * hitsOf(move);
  }

  function speedOf(p, opponent) {
    return safe(() => p.getEffectiveStat(Stat.SPD, { opponent }), safe(() => p.getStat(Stat.SPD), 1));
  }

  function movesFirst(me, foe, move) {
    const prio = safe(() => move.getPriority?.(me) ?? move.priority, 0) ?? 0;
    if (prio > 0) return true;
    if (prio < 0) return false;
    return speedOf(me, foe) > speedOf(foe, me);
  }

  /** Staerkster Treffer, den foe gegen target landen kann (Anteil an aktuellen HP). Schlimmster Fall. */
  function worstThreatTo(target, foe) {
    let best = 0;
    for (const pm of safe(() => foe.getMoveset(), [])) {
      if (!pm) continue;
      const move = safe(() => pm.getMove(), null);
      if (!move || move.category === MoveCategory.STATUS) continue;
      const d = damageOf(foe, target, move) * 0.925 * accuracyOf(move);
      best = Math.max(best, d);
    }
    return best / Math.max(1, target.hp);
  }

  /**
   * Ab 2.4: Welche Attacke waehlt die Gegner-KI gegen victim, mit welcher Wahrscheinlichkeit?
   * Nachgerechnet wie im Spiel (Pokemon.getNextMove, src/field/pokemon.ts): Kann eine Attacke victim besiegen,
   * kommen nur solche Attacken in Frage. Jede Attacke bekommt eine Wertung (Nutzen fuer den Anwender + Schaden
   * am Ziel, mal Typ-Effektivitaet, mal 1,5 bei gleichem Typ). Bosse und Trainer (SMART) nehmen die beste und
   * weichen mit (Wertung der naechsten / Wertung dieser) * 50 % zur naechsten aus, wilde Pokemon (SMART_RANDOM)
   * mit 3/8. Ohne Zufall nachgerechnet; das Spiel wuerfelt selbst. null, wenn nicht berechenbar.
   */
  function enemyMoveOdds(foe, victim) {
    if (safe(() => foe.isPlayer(), true) || !victim) return null;
    const key = `${safe(() => scene().currentBattle.waveIndex, 0)}:${safe(() => scene().currentBattle.turn, 0)}:${safe(() => foe.id, "?")}:${safe(() => victim.id, "?")}`;
    const cache = (ap.moveOddsCache ||= new Map());
    if (cache.has(key)) return cache.get(key);
    if (cache.size > 200) cache.clear();
    const res = safe(() => computeEnemyMoveOdds(foe, victim), null);
    cache.set(key, res);
    return res;
  }

  function computeEnemyMoveOdds(foe, victim) {
    if (foe.getMoveQueue().length) return null; // laufende Mehrzug-Attacke: unklar, schlimmster Fall
    let pool = foe.getMoveset().filter(m => m && safe(() => m.isUsable(foe, false, true)[0], false));
    if (!pool.length) return null; // Verzweifler
    const encore = safe(() => foe.summonData.tags.find(t => t.tagType === "ENCORE"), null);
    if (encore) pool = pool.filter(m => m.moveId === encore.moveId);
    if (pool.length === 1) return [{ move: pool[0].getMove(), p: 1 }];
    if (foe.aiType === AiType.RANDOM) return pool.map(m => ({ move: m.getMove(), p: 1 / pool.length }));
    const ko = pool.filter(m => {
      const move = m.getMove();
      return move.category !== MoveCategory.STATUS && safe(() => move.applyConditions(foe, victim, -1, true), true) && damageOf(foe, victim, move) >= victim.hp;
    });
    if (ko.length) pool = ko;
    const scored = pool.map(m => {
      const move = m.getMove();
      let v = move.getUserBenefitScore(foe, victim, move) - move.getTargetBenefitScore(foe, victim, move);
      if (!Number.isFinite(v)) v = 0;
      if (!safe(() => move.applyConditions(foe, victim, -1, true), true)) v = -20;
      else if (safe(() => move.is("AttackMove"), move.category !== MoveCategory.STATUS)) {
        v *= safe(() => victim.getMoveEffectiveness(foe, move, !victim.waveData.abilityRevealed, undefined, undefined, true), 1);
        if (safe(() => foe.isOfType(move.type), false)) v *= 1.5;
        if (!v) v = -20;
      }
      return { move, v };
    });
    scored.sort((a, b) => b.v - a.v);
    const out = [];
    let rest = 1;
    for (let i = 0; i < scored.length; i++) {
      let adv = 0;
      if (i < scored.length - 1) {
        if (foe.aiType === AiType.SMART_RANDOM) adv = 3 / 8;
        else {
          const r = scored[i + 1].v / scored[i].v;
          adv = r >= 0 ? clamp(Math.round(r * 50) / 100, 0, 1) : 0;
        }
      }
      out.push({ move: scored[i].move, p: rest * (1 - adv) });
      rest *= adv;
    }
    return out;
  }

  /**
   * Gefahr durch foe fuer target (Anteil an den aktuellen KP), ab 2.4 nach der nachgerechneten Attackenwahl:
   * Die KI waehlt ihre Attacke gegen das Pokemon, das gerade gegen sie steht; wird gewechselt, trifft dieselbe
   * Attacke den Einwechsler. Gezaehlt wird der erwartete Schaden, aber mindestens der Schaden jeder Attacke,
   * die mit 20 % oder mehr kommt (vorsichtig bleiben). Ohne Berechnung: schlimmster Fall wie bis 2.3.
   */
  function threatTo(target, foe) {
    const battle = safe(() => scene().currentBattle, null);
    // Waehlt der Gegner seine Attacke erst nach dem Wechsel (freier Wechsel, Ersatz nach K.O.): schlimmster Fall
    if (!battle || battle.double || ap.worstCaseThreat) return worstThreatTo(target, foe);
    const victim = safe(() => (foe.isOnField() ? scene().getPlayerField().find(p => p?.isActive(true)) : target), null) ?? target;
    const odds = enemyMoveOdds(foe, victim);
    if (!odds) return worstThreatTo(target, foe);
    let expected = 0;
    let likely = 0;
    for (const { move, p } of odds) {
      if (move.category === MoveCategory.STATUS || p <= 0) continue;
      const d = (damageOf(foe, target, move) * 0.925 * accuracyOf(move)) / Math.max(1, target.hp);
      expected += p * d;
      if (p >= 0.2) likely = Math.max(likely, d);
    }
    return Math.max(expected, likely);
  }

  function threatFromAll(target, foes) {
    return foes.reduce((a, f) => a + threatTo(target, f), 0);
  }

  function hasAttr(move, name) {
    return safe(() => move.hasAttr(name), false);
  }

  function moveScore(me, move, target, foes, ally) {
    // Liefert Wert in "Anteil Gegner-HP" (1 = Gegner K.O.), mit Abzuegen fuer Risiken.
    if (move.category === MoveCategory.STATUS) return { score: -1 };
    const acc = accuracyOf(move);
    const targets = isSpread(move) ? foes : [target];
    let score = 0;
    let ko = false;
    for (const t of targets) {
      if (!t) continue;
      const dmg = damageOf(me, t, move);
      const minDmg = dmg * 0.85;
      const frac = Math.min(1, dmg * 0.925 / Math.max(1, t.hp));
      let s = frac;
      if (minDmg >= t.hp) {
        s += 0.6;
        ko = true;
      }
      // Bosse haben Schild-Segmente: Schaden zaehlt trotzdem voll.
      score += s * acc;
    }
    if (ally && hitsAlly(move)) {
      const dmgAlly = damageOf(me, ally, move);
      score -= Math.min(1, dmgAlly / Math.max(1, ally.hp)) * 1.2;
    }
    if (hasAttr(move, "SacrificialAttr") || hasAttr(move, "SacrificialAttrOnHit")) score -= 1.5;
    if (hasAttr(move, "RecoilAttr")) score -= 0.1;
    if (hasAttr(move, "RechargeAttr")) score *= 0.6;
    if (hasAttr(move, "ChargeAttr") || safe(() => move.is("ChargingAttackMove"), false)) score *= 0.55;
    if (hasAttr(move, "SelfStatusMove")) score *= 0.9;
    if (hasAttr(move, "OneHitKOAttr")) score = acc * 1.2;
    return { score, ko };
  }

  function isSpread(move) {
    return [MoveTarget.ALL_NEAR_OTHERS, 6 /* ALL_NEAR_ENEMIES */, 8 /* ALL_ENEMIES */, MoveTarget.ALL_OTHERS].includes(move.moveTarget);
  }

  function hitsAlly(move) {
    return [MoveTarget.ALL_NEAR_OTHERS, MoveTarget.ALL_OTHERS].includes(move.moveTarget);
  }

  function selfBoostMove(move) {
    if (move.category !== MoveCategory.STATUS) return null;
    const attrs = safe(() => move.getAttrs("StatStageChangeAttr"), []);
    const a = attrs.find(x => x.selfTarget && x.stages > 0);
    if (!a) return null;
    return a;
  }

  /** Bewertet, wie gut ein Teammitglied gegen die aktuellen Gegner steht (hoeher = besser). */
  function matchup(p, foes) {
    if (!p || p.isFainted()) return -99;
    let offense = 0;
    for (const f of foes) {
      let best = 0;
      for (const { move } of usableMoves(p)) best = Math.max(best, moveScore(p, move, f, foes, null).score);
      offense += best;
    }
    const threat = threatFromAll(p, foes);
    const hp = p.getHpRatio();
    return offense / Math.max(1, foes.length) - threat * 0.8 + hp * 0.3;
  }

  function trainingSwitch(s, me, foes, battle) {
    if (battle.battleType !== BattleType.WILD || battle.double || foes.length !== 1 || battle.turn > 1) return null;
    if (battle.waveIndex % 10 === 0 || ap.switchesThisWave > 0 || ap.trainWave === battle.waveIndex) return null;
    const foe = foes[0];
    if (safe(() => foe.isBoss(), false) || me !== carryOf(s)) return null;
    if (safe(() => me.isTrapped([]), false)) return null;
    // Nur trainieren, wenn der Hauptträger an der Levelgrenze steht: Dann geht ihm keine Erfahrung verloren.
    // Vorher wuerde Training ihn bremsen (beim ersten Rivalen in Welle 8 muss er stark sein).
    if (me.level < levelCap(s) - 1) return null;
    const cands = benchCandidates(s)
      .filter(({ p }) => p.level <= me.level - 3 && p.getHpRatio() >= 0.6 && p.level >= foe.level - 4)
      .map(c => {
        let off = 0;
        for (const { move } of usableMoves(c.p)) off = Math.max(off, moveScore(c.p, move, foe, foes, null).score);
        return { ...c, off, thr: threatTo(c.p, foe) };
      })
      // Der Gegner trifft beim Einwechseln einmal frei: nur, wenn das sicher ist und der Nachruecker ihn bald besiegt
      .filter(c => c.thr < 0.45 && c.off >= 0.25)
      .sort((a, b) => b.p.level - a.p.level);
    if (!cands.length) return null;
    ap.trainWave = battle.waveIndex;
    const c = cands[0];
    log(`Training: ${pname(c.p)} (L${c.p.level}) uebernimmt ${pname(foe)} L${foe.level}, ${pname(me)} (L${me.level}) pausiert`);
    return { command: Command.POKEMON, cursor: c.i, fixed: true };
  }

  /**
   * Ab 2.4: Wechselt der Trainer gleich? Gleiche Rechnung wie im Spiel (EnemyCommandPhase): Ein Reservist mit
   * mindestens 3-facher Matchup-Wertung gegen unser aktives Pokemon (2-fach bei Boss-Trainern; nach jedem Wechsel
   * schwerer) wird eingewechselt. Nur Einzelkaempfe und nur, wenn genau ein Reservist die beste Wertung hat
   * (sonst wuerfelt das Spiel). Gibt das einwechselnde Pokemon zurueck oder null.
   */
  function predictEnemySwitch(s, foe) {
    const battle = s.currentBattle;
    const trainer = battle.trainer;
    if (!trainer || battle.double || !foe) return null;
    if (safe(() => foe.getMoveQueue().length, 1) !== 0 || safe(() => foe.isTrapped(), true)) return null;
    const scores = safe(() => trainer.getPartyMemberMatchupScores(foe.trainerSlot, true), []) ?? [];
    if (!scores.length) return null;
    const opps = safe(() => foe.getOpponents(), []) ?? [];
    if (!opps.length) return null;
    const current = opps.reduce((a, o) => a + safe(() => foe.getMatchupScore(o), 0), 0) / opps.length;
    const top = Math.max(...scores.map(x => x[1]));
    const n = battle.enemySwitchCounter ?? 0;
    const mult = 1 - (n ? Math.pow(0.1, 1 / n) : 0);
    if (!(top * mult >= current * (safe(() => trainer.config.isBoss, false) ? 2 : 3))) return null;
    const best = scores.filter(x => x[1] === top);
    if (best.length !== 1) return null;
    return s.getEnemyParty()[best[0][0]] ?? null;
  }

  /**
   * Zug, wenn der Gegner gleich wechselt: Der Einwechsler greift in dieser Runde nicht an. Also gratis
   * wechseln (wenn wir gegen ihn schlecht stehen) oder sicher boosten, sonst die beste Attacke gegen ihn.
   */
  function vsIncoming(s, me, foe, incoming, moves, ally) {
    const battle = s.currentBattle;
    if (ap.predictKey !== `${battle.waveIndex}:${battle.turn}`) {
      ap.predictKey = `${battle.waveIndex}:${battle.turn}`;
      log(`Gegner wechselt vermutlich: ${pname(foe)} -> ${pname(incoming)}`);
    }
    const next = [incoming];
    const myMatch = matchup(me, next);
    if (!safe(() => me.isTrapped([]), false) && (ap.switchesThisWave ?? 0) < 2) {
      const cand = benchCandidates(s)
        .filter(c => c.p.level >= me.level - 6 && worstThreatTo(c.p, incoming) < 0.8)
        .map(c => ({ ...c, m: matchup(c.p, next) }))
        .sort((a, b) => b.m - a.m)[0];
      if (cand && cand.m - myMatch >= 0.3 && worstThreatTo(me, incoming) >= 0.5) {
        ap.switchesThisWave = (ap.switchesThisWave ?? 0) + 1;
        ap.lastSwitchTurn = battle.turn;
        ap.lastSwitchWave = battle.waveIndex;
        log(`Wechsel gegen Einwechsler: ${pname(me)} -> ${pname(cand.p)} (Vorteil ${(cand.m - myMatch).toFixed(2)})`);
        return { command: Command.POKEMON, cursor: cand.i, fixed: true };
      }
    }
    const threatNext = worstThreatTo(me, incoming);
    if (threatNext < 0.5 && me.getHpRatio() > 0.5) {
      for (const m of moves) {
        const a = selfBoostMove(m.move);
        if (!a) continue;
        const relevant = a.stats.filter(st => [Stat.ATK, Stat.SPATK, Stat.SPD].includes(st));
        if (relevant.length && Math.max(...relevant.map(st => me.getStatStage(st))) < 2) {
          return { command: Command.FIGHT, cursor: m.index, target: me.getBattlerIndex(), why: `Boost ${moveName(m.move)} (Gegner wechselt)`, fixed: true };
        }
      }
    }
    let best = null;
    for (const m of moves) {
      const r = safe(() => moveScore(me, m.move, incoming, next, ally), { score: -1 });
      if (!best || r.score > best.score) best = { ...m, score: r.score };
    }
    if (!best || best.score <= 0) return null;
    return { command: Command.FIGHT, cursor: best.index, target: foe.getBattlerIndex(), why: `${moveName(best.move)} gegen Einwechsler ${pname(incoming)}`, fixed: true };
  }

  // ---------------------------------------------------------------- Rivalenkampf (ab 2.5)
  // In Welle 145 und 195 hat die Rivalin als letztes Pokemon immer Rayquaza (Boss, Drache/Flug).
  // Es ist anfaellig fuer Eis (x4), Gestein, Fee und Drache (x2) und trifft Drachen selbst doppelt.
  const RAYQUAZA = 384;
  const RIVAL_FINAL_WAVES = [145, 195];

  function isRivalRayquaza(s, foe) {
    const battle = s.currentBattle;
    return (
      !!foe &&
      battle.battleType === BattleType.TRAINER &&
      RIVAL_FINAL_WAVES.includes(battle.waveIndex) &&
      safe(() => foe.species.speciesId, 0) === RAYQUAZA
    );
  }

  /** Wie gut kann p gegen foe kaempfen? Beste Attacke; wer den ersten Treffer nicht uebersteht, zaehlt wenig. */
  function counterScore(p, foe) {
    let off = 0;
    for (const { move } of usableMoves(p)) off = Math.max(off, safe(() => moveScore(p, move, foe, [foe], null).score, 0));
    const danger = worstThreatTo(p, foe);
    return { off, danger, v: danger >= 1 ? off * 0.3 : off };
  }

  /**
   * Gegen Rayquaza das Pokemon schicken, das am meisten Schaden macht und den ersten Treffer uebersteht.
   * Gilt auch, wenn Rayquaza gerade eingewechselt wird. Hoechstens 2 solche Wechsel je Kampf.
   */
  function rivalPlan(s, me, foe, incoming) {
    if (!isRivalRayquaza(s, foe)) return null;
    const battle = s.currentBattle;
    if (ap.rivalSwitchWave !== battle.waveIndex) {
      ap.rivalSwitchWave = battle.waveIndex;
      ap.rivalSwitches = 0;
    }
    if (ap.rivalSwitches >= 2 || safe(() => me.isTrapped([]), false)) return null;
    const mine = counterScore(me, foe);
    const cand = benchCandidates(s)
      .filter(c => c.p.getHpRatio() >= 0.4)
      .map(c => ({ ...c, cs: counterScore(c.p, foe) }))
      .filter(c => c.cs.danger < 1) // ab 2.7: nur wer den ersten Treffer uebersteht
      .sort((a, b) => b.cs.v - a.cs.v)[0];
    if (!cand) return null;
    const better = cand.cs.v > mine.v * 1.3 + 0.05;
    const meInDanger = mine.danger >= 0.6 || me === carryOf(s);
    if (!better || !meInDanger) return null;
    ap.rivalSwitches++;
    ap.lastSwitchTurn = battle.turn;
    ap.lastSwitchWave = battle.waveIndex;
    log(
      `Rivalenplan: ${pname(me)} -> ${pname(cand.p)} gegen ${incoming ? "einwechselndes " : ""}Rayquaza ` +
        `(Schaden ${mine.off.toFixed(2)} -> ${cand.cs.off.toFixed(2)}, Gefahr ${mine.danger.toFixed(2)} -> ${cand.cs.danger.toFixed(2)})`,
    );
    return { command: Command.POKEMON, cursor: cand.i, fixed: true };
  }

  /** Einmal je Rivalenkampf das gegnerische Team protokollieren (zum Auswerten). */
  function noteRivalFight(s, battle) {
    if (!RIVAL_FINAL_WAVES.includes(battle.waveIndex) || battle.battleType !== BattleType.TRAINER) return;
    if (ap.rivalLogWave === battle.waveIndex) return;
    ap.rivalLogWave = battle.waveIndex;
    const foes = s.getEnemyParty().map(p => `${pname(p)} L${p.level}`).join(", ");
    const mine = s.getPlayerParty().map(p => `${pname(p)} L${p.level}`).join(", ");
    log(`Rivalenkampf W${battle.waveIndex}: Gegner ${foes}; Team ${mine}`);
  }

  function benchCandidates(s) {
    const party = s.getPlayerParty();
    return party
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => p && !p.isFainted() && !safe(() => p.isOnField(), false) && safe(() => p.isAllowedInBattle(), true));
  }

  function chooseCommand(s, phase) {
    ap.lastCmdCtx = null;
    ap.worstCaseThreat = false;
    const ruleCmd = ruleCommand(s, phase);
    const ctx = ap.lastCmdCtx;
    if (!ctx) return ruleCmd;
    return netChoose(s, phase, ruleCmd, ctx);
  }

  /** Zug nach den festen Regeln (Autopilot 1.x). Dient dem Netz als Lehrer und Rueckfall. */
  function ruleCommand(s, phase) {
    const fieldIndex = phase.getFieldIndex();
    const me = phase.getPokemon();
    const foes = s.getEnemyField().filter(p => p?.isActive(true));
    const allies = s.getPlayerField().filter(p => p && p !== me && p.isActive(true));
    const ally = allies[0] ?? null;
    const battle = s.currentBattle;
    const params = P();
    if (!foes.length) return { command: Command.FIGHT, cursor: 0 };

    const tkey = `${battle.waveIndex}:${battle.turn}:${fieldIndex}`;
    const tstate = ap.turnState.get(tkey) ?? { failed: new Set() };
    ap.turnState.set(tkey, tstate);
    if (ap.turnState.size > 50) ap.turnState.delete(ap.turnState.keys().next().value);

    if (!ap.MoveCtor) ap.MoveCtor = safe(() => me.getMoveset().find(Boolean)?.constructor, null);
    if (ap.memory && ap.namesWave !== battle.waveIndex) {
      // Namen der Arten merken (fuer das Protokoll am Startbildschirm, ab 2.7)
      ap.namesWave = battle.waveIndex;
      const names = (ap.memory.names ||= {});
      for (const p of s.getPlayerParty()) {
        const id = safe(() => p.species.getRootSpeciesId?.() ?? p.species.speciesId, null);
        if (id != null && !names[id]) names[id] = safe(() => p.species.getName(), null) ?? pname(p);
      }
    }
    let moves = usableMoves(me).filter(m => !tstate.failed.has(m.index));
    // Ab 2.5: Gegen Trainer und Bosse keine Attacken, die 2-3 Runden festlegen (Wutanfall, Fuchtler,
    // Blaettertanz), solange eine andere Attacke brauchbar trifft. Sonst kann der Bot nicht mehr wechseln.
    if (battle.battleType === BattleType.TRAINER || foes.some(f => safe(() => f.isBoss(), false))) {
      const free = moves.filter(m => !hasAttr(m.move, "FrenzyAttr"));
      if (free.length < moves.length && free.some(m => foes.some(t => safe(() => moveScore(me, m.move, t, foes, ally).score, 0) >= 0.15))) moves = free;
    }
    ap.lastCmdCtx = { me, foes, ally, moves, battle };
    safe(() => noteRivalFight(s, battle), null);

    // 0) Wechselt der Trainer gleich (ab 2.4)? Dann gegen den Einwechsler spielen.
    if (foes.length === 1 && battle.battleType === BattleType.TRAINER && !battle.double) {
      if (ap.switchWave !== battle.waveIndex) {
        ap.switchWave = battle.waveIndex;
        ap.switchesThisWave = 0;
      }
      const incoming = safe(() => predictEnemySwitch(s, foes[0]), null);
      const rq = safe(() => rivalPlan(s, me, incoming ?? foes[0], incoming), null);
      if (rq) return rq;
      if (incoming) {
        const cmd = safe(() => vsIncoming(s, me, foes[0], incoming, moves, ally), null);
        if (cmd) return cmd;
      }
    }

    // 1) Angriffe bewerten
    let best = null;
    for (const m of moves) {
      for (const t of foes) {
        const r = moveScore(me, m.move, t, foes, ally);
        let score = r.score;
        if (r.ko && movesFirst(me, t, m.move)) score += 0.5;
        // im Doppelkampf das bedrohlichere Ziel bevorzugen
        if (foes.length > 1) score += 0.15 * threatFromAll(me, [t]);
        if (!best || score > best.score) best = { ...m, target: t, score, ko: r.ko };
        if (isSpread(m.move)) break;
      }
    }

    // 2) Fangen (wilde Einzelkaempfe, Platz im Team)
    const catchCmd = tryCatch(s, foes, me, best);
    if (catchCmd) return catchCmd;

    const threat = threatFromAll(me, foes);
    const foeFirst = foes.some(f => !movesFirst(me, f, best?.move ?? { priority: 0 }));
    const canKoFirst = best?.ko && !foeFirst;
    noteCarryTurn(s, me, best, threat);
    safe(() => noteBossTypes(s, foes), null);

    // 3) Wechseln, wenn wir vorher umfallen und ein Ersatz deutlich besser steht
    if (ap.switchWave !== battle.waveIndex) {
      ap.switchWave = battle.waveIndex;
      ap.switchesThisWave = 0;
    }
    // 3a) Training: Liegt der Hauptträger weit vorn, darf ein Nachruecker leichte wilde Gegner
    // uebernehmen und Erfahrung sammeln. Sonst steht der Rest des Teams beim Boss zu schwach da.
    const train = trainingSwitch(s, me, foes, battle);
    if (train) {
      ap.switchesThisWave++;
      ap.lastSwitchTurn = battle.turn;
      ap.lastSwitchWave = battle.waveIndex;
      return train;
    }
    const switchedRecently =
      ap.switchesThisWave >= 2 || ((ap.lastSwitchTurn ?? -9) >= battle.turn - 1 && ap.lastSwitchWave === battle.waveIndex);
    if (!canKoFirst && !switchedRecently && !safe(() => me.isTrapped([]), false)) {
      const danger = foeFirst ? threat : threat * 0.6;
      const dangerBias = foes.some(f => (ap.memory?.dangers?.[f.species.speciesId] ?? 0) >= 2) ? 0.15 : 0;
      const myMatch = matchup(me, foes);
      // Der Ersatz steckt den naechsten Treffer ein: nur Pokemon, die das gut aushalten.
      const bench = benchCandidates(s)
        .filter(c => threatFromAll(c.p, foes) < 0.6 && c.p.level >= me.level - 6)
        .map(c => ({ ...c, m: matchup(c.p, foes) }));
      bench.sort((a, b) => b.m - a.m);
      const cand = bench[0];
      const useless = !best || best.score < 0.08;
      if (cand && ((danger >= params.switchThreat - dangerBias && cand.m - myMatch >= params.switchGain) || (useless && cand.m > myMatch + 0.1))) {
        ap.lastSwitchTurn = battle.turn;
        ap.switchesThisWave++;
        ap.lastSwitchWave = battle.waveIndex;
        log(`Wechsel: ${pname(me)} -> ${pname(cand.p)} (Gefahr ${danger.toFixed(2)}, Vorteil ${(cand.m - myMatch).toFixed(2)})`);
        // Ab 2.5: Droht ein sicherer K.O., gilt der Wechsel (das Netz darf ihn nicht ueberstimmen)
        return { command: Command.POKEMON, cursor: cand.i, emergency: danger >= 1 };
      }
    }

    // 4) Statuswerte erhoehen, wenn es sicher ist
    if (!canKoFirst && threat < params.setupSafety && foes.length === 1 && me.getHpRatio() > 0.6) {
      for (const m of moves) {
        const a = selfBoostMove(m.move);
        if (!a) continue;
        const relevant = a.stats.filter(st => [Stat.ATK, Stat.SPATK, Stat.SPD].includes(st));
        const stages = relevant.map(st => me.getStatStage(st));
        if (relevant.length && Math.max(...stages) < 2) {
          return { command: Command.FIGHT, cursor: m.index, target: me.getBattlerIndex(), why: `Boost ${moveName(m.move)}` };
        }
      }
    }

    // 5) Selbst heilen, wenn wir niedrig stehen und den naechsten Treffer sicher ueberleben
    if (!canKoFirst && me.getHpRatio() < 0.45 && threat < 0.5) {
      const heal = moves.find(m => m.move.category === MoveCategory.STATUS && hasAttr(m.move, "HealAttr") && !hasAttr(m.move, "HealOnAllyAttr"));
      if (heal) return { command: Command.FIGHT, cursor: heal.index, target: me.getBattlerIndex(), why: `Heilung ${moveName(heal.move)}` };
    }

    // 6) Starke Gegner (Boss, Trainer-Ass) mit Schlaf/Paralyse/Verbrennung/Gift schwaechen
    const tough = foes.find(f => (safe(() => f.isBoss(), false) || (best && best.score < 0.4)) && !f.status);
    if (tough && !canKoFirst && threat < 0.45 && foes.length === 1) {
      let pick = null;
      for (const m of moves) {
        if (m.move.category !== MoveCategory.STATUS) continue;
        const attr = safe(() => m.move.getAttrs("StatusEffectAttr").find(a => !a.selfTarget), null);
        if (!attr) continue;
        const prio = { 4: 3, 3: 2.5, 6: 2, 2: 1.8, 1: 1.2 }[attr.effect] ?? 0; // SLEEP, PARALYSIS, BURN, TOXIC, POISON
        if (attr.effect === 6 && offenseStat(tough) !== Stat.ATK) continue; // Verbrennung nur gegen physische Angreifer
        if (!safe(() => tough.canSetStatus(attr.effect, true, false, me), false)) continue;
        if (safe(() => tough.getMoveEffectiveness(me, m.move, !tough.waveData.abilityRevealed, true), 1) === 0) continue;
        const v = prio * accuracyOf(m.move);
        if (v >= 1.5 && (!pick || v > pick.v)) pick = { ...m, v };
      }
      if (pick) return { command: Command.FIGHT, cursor: pick.index, target: tough.getBattlerIndex(), why: `Status ${moveName(pick.move)} auf ${pname(tough)}` };
    }

    if (best) {
      return { command: Command.FIGHT, cursor: best.index, target: best.target.getBattlerIndex(), why: `${moveName(best.move)} (${best.score.toFixed(2)})` };
    }
    // Keine verwendbare Attacke: Spiel waehlt Verzweifler
    return { command: Command.FIGHT, cursor: 0 };
  }

  /** Ist dieser Gegner ein Shiny (oder eine Shiny-Variante), das wir noch nicht besitzen? */
  function isNewShiny(s, foe) {
    if (!safe(() => foe.isShiny(), false)) return false;
    const caught = safe(() => BigInt(s.gameData.dexData[foe.species.speciesId].caughtAttr ?? 0), 0n);
    const variantBit = [16n, 32n, 64n][safe(() => foe.variant, 0)] ?? 16n;
    return !(caught & 2n) || !(caught & variantBit);
  }

  /**
   * Neue Shinies fangen hat Vorrang (Ziel: alle Shinies sammeln; Shinies im Team erhoehen das Glueck
   * und damit die Chance auf bessere Items). Bester Ball zuerst, bis zu 12 Versuche, auch bei vollem
   * Team: Das Spiel traegt das Shiny beim Fangen in den Pokedex ein, auch wenn es nicht ins Team kommt.
   */
  function tryCatchShiny(s, foes, me) {
    const battle = s.currentBattle;
    if (battle.battleType !== BattleType.WILD || foes.length !== 1) return null;
    const foe = foes[0];
    if (!isNewShiny(s, foe)) return null;
    const counts = s.pokeballCounts ?? {};
    const ball = [PokeballType.MASTER_BALL, PokeballType.ROGUE_BALL, PokeballType.ULTRA_BALL, PokeballType.GREAT_BALL, PokeballType.POKEBALL].find(
      b => (counts[b] ?? 0) > 0,
    );
    if (ball === undefined) return null;
    // Bosse lassen sich erst fangen, wenn alle Schild-Segmente weg sind (ausser mit dem Meisterball)
    if (ball !== PokeballType.MASTER_BALL && safe(() => foe.isBoss() && foe.bossSegmentIndex > 0, false)) return null;
    if (ap.shinyWave !== battle.waveIndex) {
      ap.shinyWave = battle.waveIndex;
      ap.shinyTries = 0;
      log(`Neues Shiny entdeckt: ${pname(foe)} (Variante ${safe(() => foe.variant, 0) + 1})`);
    }
    if (ap.shinyTries >= 12) return null;
    // Nur werfen, solange der aktive Kaempfer den naechsten Treffer sicher uebersteht
    if (threatTo(me, foe) >= 0.9) return null;
    ap.shinyTries++;
    return { command: Command.BALL, cursor: ball, why: `Fange Shiny ${pname(foe)} (Versuch ${ap.shinyTries})` };
  }

  /** Hat der Spielstand diese Art noch nie gefangen (egal ob normal oder Shiny)? */
  function isNewSpecies(s, foe) {
    const caught = safe(() => BigInt(s.gameData.dexData[foe.species.speciesId].caughtAttr ?? 0), 1n);
    return caught === 0n;
  }

  /**
   * Neue Arten fangen (ab 2.3): Pokemon, die der Spielstand noch nie gefangen hat, auch bei vollem Team.
   * Das Spiel traegt sie beim Fangen in den Pokedex ein (danach "nicht behalten"); so waechst die Starterauswahl.
   * Nur vor Welle 185, nicht bei Bossen, ohne Meisterball, hoechstens 3 Baelle je Welle und nur, solange der
   * aktive Kaempfer den naechsten Treffer sicher uebersteht.
   */
  function tryCatchNewSpecies(s, foes, me) {
    const battle = s.currentBattle;
    if (battle.battleType !== BattleType.WILD || foes.length !== 1) return null;
    if (battle.waveIndex >= NEW_SPECIES_CATCH_BEFORE_WAVE) return null;
    const foe = foes[0];
    if (safe(() => foe.isBoss(), false)) return null;
    if (!isNewSpecies(s, foe)) return null;
    const counts = s.pokeballCounts ?? {};
    const ball = [PokeballType.ULTRA_BALL, PokeballType.GREAT_BALL, PokeballType.ROGUE_BALL, PokeballType.POKEBALL].find(
      b => (counts[b] ?? 0) > 0,
    );
    if (ball === undefined) return null;
    if (ap.newSpeciesWave !== battle.waveIndex) {
      ap.newSpeciesWave = battle.waveIndex;
      ap.newSpeciesTries = 0;
      log(`Neue Art entdeckt: ${pname(foe)}`);
    }
    if (ap.newSpeciesTries >= 3) return null;
    if (me.getHpRatio() < 0.5 || threatTo(me, foe) >= 0.6) return null;
    ap.newSpeciesTries++;
    return { command: Command.BALL, cursor: ball, why: `Fange neue Art ${pname(foe)} (Versuch ${ap.newSpeciesTries})` };
  }

  function tryCatch(s, foes, me, best) {
    const shiny = tryCatchShiny(s, foes, me);
    if (shiny) return shiny;
    const fresh = tryCatchNewSpecies(s, foes, me);
    if (fresh) return fresh;
    const battle = s.currentBattle;
    const params = P();
    if (battle.battleType !== BattleType.WILD || foes.length !== 1 || battle.double) return null;
    const full = s.getPlayerParty().length >= 6;
    if (full ? battle.waveIndex >= SWAP_BEFORE_WAVE : battle.waveIndex > params.catchUntilWave) return null;
    const foe = foes[0];
    if (safe(() => foe.isBoss(), false)) return null;
    const bst = safe(() => foe.species.baseTotal, 0);
    const counts = s.pokeballCounts ?? {};
    const ball = [PokeballType.ULTRA_BALL, PokeballType.GREAT_BALL, PokeballType.POKEBALL, PokeballType.ROGUE_BALL].find(b => (counts[b] ?? 0) > 0);
    if (ball === undefined) return null;
    const party = s.getPlayerParty();
    const weakest = Math.min(...party.map(p => safe(() => p.species.baseTotal, 999)));
    // Ein volles Team ist wichtig: bis 4 Pokemon wird fast alles gefangen, danach nur Staerkere.
    // Ab 2.8: Schliesst das Pokemon Typ-Luecken im Team, darf es etwas schwaecher sein. Bei vollem Team wird nur
    // gefangen, wenn es ein Teammitglied klar verbessert (swapPlan).
    const plan = full ? swapPlan(s, foe) : null;
    const need = Math.min(params.catchMinBst, weakest + 40);
    const wanted = full ? !!plan : party.length < 4 ? bst >= 200 : bst >= need || bst >= Math.max(300, need - coverBonus(s, foe));
    if (!wanted) return null;
    // Nicht endlos werfen: hoechstens 3 Baelle pro Welle und nur, solange wir sicher stehen
    if (ap.catchWave !== battle.waveIndex) {
      ap.catchWave = battle.waveIndex;
      ap.catchTries = 0;
    }
    // Jeder Wurf kostet einen Zug, in dem der Gegner trifft: max. 2 Baelle und nur bei guter Gesundheit
    if (ap.catchTries >= 2 || me.getHpRatio() < 0.7) return null;
    const top = Math.max(...party.map(p => p.level));
    if (party.length >= 4 && foe.level < top - 10) return null;
    const lowRisk = threatTo(me, foe) < 0.35;
    if (!lowRisk) return null;
    ap.catchTries++;
    return { command: Command.BALL, cursor: ball, why: `Fangen ${pname(foe)} (BST ${bst}${plan ? `, Ersatz fuer ${pname(plan.out)}` : ""})` };
  }

  // ---------------------------------------------------------------------------
  // Team verbessern (ab 2.8): schwaches Mitglied gegen ein gefangenes Pokemon tauschen
  // ---------------------------------------------------------------------------
  /** Dauerhafte Typen (ohne Veraenderungen im Kampf) und Typen der Angriffs-Attacken. */
  function typeProfile(p) {
    const form = safe(() => p.getSpeciesForm(true), null) ?? p.species;
    const def = [form.type1, form.type2].filter(t => t != null && t >= 0 && t <= 17);
    const atk = new Set();
    for (const pm of safe(() => p.getMoveset(), [])) {
      const move = safe(() => pm.getMove(), null);
      if (!move || move.category === MoveCategory.STATUS || move.type < 0 || move.type > 17) continue;
      if ((move.power ?? 0) >= 40) atk.add(move.type);
    }
    return { def, atk: atk.size ? [...atk] : def };
  }

  /** Wie wichtig ist jeder Typ? Gelernte Boss-Typen; spaeter zaehlen Rayquaza (145/195) und Endynalos (200) mit. */
  function coverWeights(wave) {
    const w = bossTypeWeights();
    if (wave >= 60) {
      w[T.Drache] *= 1.5;
      w[T.Gift] *= 1.2;
    }
    return w;
  }

  /**
   * Typ-Abdeckung eines Teams: Fuer jeden Gegnertyp soll jemand eine sehr effektive Attacke haben, und gegen
   * jeden Angriffstyp soll jemand resistent sein. Schlimm sind offene Schwachstellen: mehrere Mitglieder
   * anfaellig, niemand resistent. Liefert die Wertung und die offenen Schwachstellen.
   */
  function teamCover(profiles, w) {
    let score = 0;
    const open = [];
    const atk = new Set(profiles.flatMap(x => x.atk));
    for (let t = 0; t < 18; t++) {
      let best = 0;
      for (const a of atk) best = Math.max(best, TYPE_CHART[a][t]);
      if (best >= 2) score += 3 * w[t];
      else if (best < 1) score -= 4 * w[t];
      let weak = 0;
      let resist = 0;
      for (const x of profiles) {
        const e = typeEff(t, x.def);
        if (e > 1) weak++;
        else if (e < 1) resist++;
      }
      if (!resist) score -= w[t];
      if (weak >= 2 && !resist) {
        score -= 5 * w[t];
        open.push(t);
      }
      if (weak - resist >= 2) score -= (weak - resist - 1) * 3 * w[t];
    }
    const counts = {};
    for (const t of profiles.flatMap(x => x.def)) counts[t] = (counts[t] ?? 0) + 1;
    for (const c of Object.values(counts)) if (c > 1) score -= (c - 1) * 3;
    return { score, open };
  }

  /** Nachlass beim geforderten Basiswert (0 bis 80), wenn foe die Typ-Abdeckung eines nicht vollen Teams verbessert. */
  function coverBonus(s, foe) {
    const w = coverWeights(safe(() => s.currentBattle.waveIndex, 0));
    const team = s.getPlayerParty().map(typeProfile);
    return clamp((teamCover([...team, typeProfile(foe)], w).score - teamCover(team, w).score) * 4, 0, 80);
  }

  /**
   * Kampfwert eines Pokemon in Basiswert-Punkten: Basiswerte (plus bald anstehende Entwicklung), gemessen am
   * hoechsten Level im Team, plus beste Attacke.
   */
  function memberStrength(p, topLevel) {
    let bst = safe(() => p.getSpeciesForm(true).baseTotal, null) ?? safe(() => p.species.baseTotal, 300);
    const evos = safe(() => p.species.getEvolutionLevels(), []) ?? [];
    const soon = new Set(evos.map(e => e[1]).filter(l => l > p.level && l <= p.level + 12)).size;
    if (soon) bst = Math.max(bst, Math.min(530, bst + 80 * soon));
    let power = 0;
    for (const pm of safe(() => p.getMoveset(), [])) {
      const move = safe(() => pm.getMove(), null);
      if (move && move.category !== MoveCategory.STATUS) power = Math.max(power, movePower(p, move));
    }
    return bst * clamp((p.level + 10) / (topLevel + 10), 0.3, 1.1) + clamp(power, 0, 180) * 0.4;
  }

  /** Was beim Freilassen verloren ginge: getragene Items, Shiny-Glueck, Vorteile der eigenen Starter. */
  function keepValue(p) {
    const items = safe(() => p.getHeldItems().reduce((a, m) => a + (m.stackCount ?? 1), 0), 0);
    const starter = (ensureRun().starters ?? []).includes(spKey(p)) ? 30 : 0;
    return Math.min(60, items * 5) + shinyLuckValue(p) + starter;
  }

  function shinyLuckValue(p) {
    return safe(() => p.isShiny(), false) ? 12 * (safe(() => p.variant, 0) + 1) : 0;
  }

  /**
   * Lohnt es sich bei vollem Team, foe gegen ein Mitglied zu tauschen? Verglichen werden Kampfwert und
   * Typ-Abdeckung des ganzen Teams. Nie getauscht werden der Hauptträger und wer gerade kaempft; eine
   * neue offene Schwachstelle ist nur erlaubt, wenn der Neue viel staerker ist.
   * Liefert { out, slot, gain, ... } oder null.
   */
  function swapPlan(s, foe) {
    const party = s.getPlayerParty();
    if (party.length < 6 || !foe) return null;
    const wave = safe(() => s.currentBattle.waveIndex, 0);
    const places = safe(() => s.currentBattle.getBattlerCount(), 1);
    const cr = carryOf(s);
    const top = Math.max(...party.map(p => p.level));
    const w = coverWeights(wave);
    const team = party.map(typeProfile);
    const mine = typeProfile(foe);
    const before = teamCover(team, w);
    const foeStrength = memberStrength(foe, top);
    let best = null;
    party.forEach((p, slot) => {
      if (slot < places || p === cr || safe(() => p.isOnField(), false)) return;
      const after = teamCover(team.map((x, i) => (i === slot ? mine : x)), w);
      const strength = foeStrength - memberStrength(p, top);
      const cover = after.score - before.score;
      // Neue offene Schwachstelle oder schlechtere Abdeckung nur, wenn der Neue viel staerker ist (kostet dann Punkte)
      const newGap = after.open.some(t => !before.open.includes(t));
      if (strength < -30 || ((newGap || cover < -2) && strength < 100)) return;
      const gain = strength + cover * 5 + shinyLuckValue(foe) - keepValue(p);
      if (gain >= SWAP_MIN_GAIN && (!best || gain > best.gain)) best = { out: p, slot, gain, strength, cover, before, after };
    });
    return best;
  }

  /** Nach dem Fang bei vollem Team: Ja (2) = behalten und jemanden freilassen, sonst die letzte Option (Nein). */
  function captureChoice(s, phase, opts) {
    ap.swap = null;
    if (opts.length !== 4) return opts.length - 1;
    const wave = safe(() => s.currentBattle.waveIndex, 0);
    const foe = safe(() => phase.getPokemon(), null);
    // Kommt die Frage in derselben Welle noch einmal, hat der Tausch nicht geklappt: nicht behalten
    const plan = ap.swapTriedPhase === phase ? null : safe(() => swapPlan(s, foe), null);
    if (!plan) return 3;
    ap.swapTriedPhase = phase;
    ap.swap = { pid: plan.out.id, wave };
    const names = l => l.map(t => TYPE_NAMES[t]).join("/") || "keine";
    log(
      `Team-Tausch: ${pname(plan.out)} L${plan.out.level} -> ${pname(foe)} L${foe.level} (Staerke ${plan.strength >= 0 ? "+" : ""}${Math.round(plan.strength)}, ` +
        `Typ-Abdeckung ${plan.cover >= 0 ? "+" : ""}${plan.cover.toFixed(1)}, offene Schwachstellen ${names(plan.before.open)} -> ${names(plan.after.open)})`,
    );
    return 2;
  }

  // ---------------------------------------------------------------------------
  // Belohnungen
  // ---------------------------------------------------------------------------
  // ---------------------------------------------------------------------------
  // Karte und Biomwahl (ab 2.9): Welche wichtigen Bosse schlaegt das Team noch nicht, und wo gibt es passende Arten?
  // ---------------------------------------------------------------------------
  // Aus den Spieldaten erzeugt (PokeRogue 1.12.3.3), Typ-Nummern wie TYPE_NAMES.
  // Biom-ID: [deutscher Name, Nachfolger (ID oder ID/n = nur mit Chance 1:n offen),
  //           Typen wilder Arten auf Level 90 ab Basiswert 400 mit Anteil in %]
  const BIOMES = {
    0: ["Stadt", "1", "0:30 0.2:15 3.6:5 16:5 0.10:3 2.9:3 2.6:3 11:3 17:3 11.16:2 6.13:2 3.4:2"],
    1: ["Ebene", "2 4 9", "0:49 0.10:12 0.2:10 16:9 2.3:6 2.9:3 12:2 1.7:2 12.13:2"],
    2: ["Grasfeld", "3", "1.11:19 11:13 3.6:13 11.17:13 0:9 3.11:6 2.11:6 11.16:2 2.6:2"],
    3: ["Hohes Gras", "5 13", "11:18 2.6:13 6.11:10 6.16:10 3.4:10 3.6:10 0:6 9:5 3:5 3.11:3"],
    4: ["Metropole", "30", "0:66 12:9 9.16:7 17:4 0.2:4 12.13:2 13:2 0.13:2"],
    5: ["Wald", "27 16", "2.6:11 3.6:9 6:8 6.16:7 0.3:7 11:6 1.11:6 3.11:5 6.8:5 0:4 3:4 6.11:4 0.11:4 11.16:4 6.13:2"],
    6: ["Meer", "10 15", "10:38 3.10:14 2.10:14 13.16:9 10.13:8 10.15:3 10.14:3 2.12:3 8.10:2 10.17:2"],
    7: ["Sumpf", "19 3", "4.10:36 3:19 10:12 1.10:7 10.11:6 3.4:6 3.16:4 4.12:4 3.10:4 1.3:2"],
    8: ["Strand", "6 40/2", "10:28 5.10:11 10.16:10 5.6:10 3.10:10 4.7:8 10.13:5 10.14:5 2.6:4 6.11:4 1.10:3 10.15:3"],
    9: ["See", "8 7 26", "10:25 2.10:12 4.10:11 2.6:11 5.10:11 10.13:7 10.17:6 10.11:5 6.10:3 10.16:2"],
    10: ["Meeresboden", "13 18/3", "10:48 7.10:10 10.12:10 10.13:10 12:4 3.10:4 10.14:3 4.10:3 3.15:3"],
    11: ["Berg", "18 23/2 25/3", "0.2:34 4.5:10 11:10 5:8 5.8:7 2.15:4 2.9:4 2.13:4 2.16:4 1:4 5.9:4 13:2 2.8:2"],
    12: ["Kargland", "14 11", "4:37 4.5:24 4.8:14 5:7 8:5 4.9:5 6.9:2 9.11:2 2.4:2 7.11:2"],
    13: ["Höhle", "12 9 41/2", "0:20 5:12 2.3:10 6.11:10 2.13:10 0.4:10 1:5 4.5:5 5.8:5 2.15:5 6.10:5"],
    14: ["Wüste", "22 26/2", "4:26 3.16:11 7.11:11 6.13:11 11.16:6 4.15:5 0.12:5 8:4 4.9:4 4.16:4 11:2 7:2 2.4:2"],
    15: ["Eishöhle", "31", "14:36 10.14:14 4.14:9 1.14:9 6.14:9 5.14:6 10.13:4 14.16:4 13.14:4 7.14:4"],
    16: ["Weide", "1 28", "0:23 12:15 17:13 11:11 6.17:11 3.11:4 11.17:4 0.17:4 2.9:4 13.17:2 1.13:2"],
    17: ["Kraftwerk", "21", "12:56 12.17:9 6.12:9 1.12:9 8.12:7 12.13:4 2.12:4 7.12:3"],
    18: ["Vulkan", "8 15/3", "9:37 5.9:16 13:8 16:8 4.9:8 2.15:8 1.13:3 3.9:3 9.15:3 4.8:3"],
    19: ["Friedhof", "24", "7:44 7.11:17 7.9:15 3.7:9 2.7:9 4:4"],
    20: ["Dojo", "1 27/2 29/2", "1:40 1.13:14 1.7:14 0.1:14 1.16:9 1.3:8"],
    21: ["Fabrik", "1 41/2", "1:28 12:20 8.13:15 8:14 8.17:6 9:6 8.12:6 0:5"],
    22: ["Alte Ruinen", "11 5/2", "13:45 2.13:20 4.13:12 8.17:8"],
    23: ["Ödland", "12", "4.15:29 15:20 2.15:15 0.15:14 5.16:9 1.15:6 15.16:3 14.15:2"],
    24: ["Der Abgrund", "13 25/2 23/2", "7:12 2.3:12 6.11:12 2.13:12 16.17:12 0:10 3.7:5 9.16:5 16:3"],
    25: ["Stratosphäre", "22", "13:28 8.13:14 17:14 2.5:14 5.13:14 4.13:12 10.13:2 2.13:2"],
    26: ["Baustelle", "17 20/2", "1:31 4:20 3:12 5.8:10 4.8:6 8.12:4 4.5:4 1.16:4 5.12:4 3.17:2 8:2"],
    27: ["Dschungel", "29", "11:14 0:13 0.2:11 12:11 2.6:7 6.11:6 3.11:5 16:5 3.6:5 1.11:5 1:3 9:2 10:2 6.12:2 0.9:2"],
    28: ["Feenhöhle", "15 25/2", "17:34 0.17:9 10.17:9 6.17:9 11.17:9 13.17:6 5.17:4 2.17:4 1.13:2 0:2 9.13:2 16.17:2"],
    29: ["Tempel", "14 7/2 22/2", "7:23 7.8:18 3.7:12 2.13:12 4.7:12 7.9:7 13:5 4.13:5 3.16:5 4:3"],
    30: ["Elendsviertel", "26 7/2", "3:21 0:16 1.16:12 13:9 2.16:8 0.16:7 3.17:4 7:4 16:3 9.16:3 6.11:3 3.16:3"],
    31: ["Verschneiter Wald", "5 11/2 9/2", "14:20 0:18 4.14:12 11.14:12 6.14:12 11:6 0.13:6 14.16:6 7.14:6"],
    40: ["Insel", "6", "10.13:13 2.9:10 8.14:10 14.17:10 4.8:10 5.12:10 3.16:10 7.9:8 12.13:5 11.15:5 16:4 0.16:4"],
    41: ["Labor", "26 40", "13:22 3:14 8:14 12:14 8.13:14 8.12:8 8.17:8 0:2 7.12:2"],
  };
  const EVIL_TEAMS = [
    ["Giovanni", "rocket_grunt petrel proton archer ariana rocket_boss_giovanni_1", "4.5", "4.5 14.2 12.2 9.2 13"],
    ["Marc (Team Magma)", "magma_grunt tabitha courtney maxie", "9.4", "9 5.13 9.4 4"],
    ["Adrian (Team Aqua)", "aqua_grunt matt shelly archie", "10.16", "10.11 10.8 10.16 10"],
    ["Zyrus", "galactic_grunt jupiter mars saturn cyrus", "16.14", "3.2 16.2 16.14 8.15 10.15"],
    ["G-Cis", "plasma_grunt colress zinzolin ghetsis", "16.15", "4.7 16.15 16.2 15.14"],
    ["Flordelis", "flare_grunt bryony xerosic aliana celosia mable lysandre", "10.2", "9.0 10.2 15.4"],
    ["Samantha", "aether_grunt faba lusamine", "5.3", "17 5.3 13"],
    ["Bromley", "skull_grunt plumeria guzma", "6.10", "6.10 4.15 4.2 6.1"],
    ["Rose", "macro_grunt oleana rose", "8", "8.15 8 13.2 1.2 16.2"],
    ["Cosima", "star_grunt giacomo mela atticus ortega eri penny", "17 0", "17 8.3 0"],
  ];
  // EVIL_TEAMS: [Boss, Trainer der Organisation, Typen der Boss-Pokemon in Welle 115, in Welle 165]
  const parseTypes = str => str.split(" ").map(x => x.split(".").map(Number));
  const MAP_LAST_CHOICE_WAVE = 180; // in Welle 190 fuehrt jeder Weg ins Ende
  const BIOME_CATCHES = 3; // so viele brauchbare Fang-Gelegenheiten je Biom werden angenommen

  /** Organisation merken, sobald einer ihrer Trainer auftaucht (ab Welle 35). Sie bleibt den ganzen Run gleich. */
  function noteEvilTeam(s, run) {
    const key = safe(() => s.currentBattle.trainer.config.getKey(), null);
    const team = key && EVIL_TEAMS.findIndex(t => t[1].split(" ").includes(key));
    if (!key || team < 0 || run.evilTeam === team) return;
    run.evilTeam = team;
    log(`Schurken-Organisation erkannt: Boss ${EVIL_TEAMS[team][0]} in Welle 115 und 165`);
  }

  /** Wichtige Bosse: Rayquaza der Rivalin, Endynalos und, sobald bekannt, der Boss der Schurken-Organisation. */
  function keyBosses(run) {
    const same = str => parseTypes(str).map(def => ({ def, atk: def }));
    const sky = { def: [T.Drache, T.Flug], atk: [T.Drache, T.Flug] };
    const list = [
      { name: "Rayquaza", wave: 145, weight: 1, foes: [sky] },
      { name: "Mega-Rayquaza", wave: 195, weight: 1, foes: [{ ...sky, strongWinds: true }] },
      { name: "Endynalos", wave: 200, weight: 1, foes: [{ def: [T.Gift, T.Drache], atk: [T.Gift, T.Drache, T.Feuer] }] },
    ];
    const evil = EVIL_TEAMS[run?.evilTeam];
    if (evil) {
      list.push({ name: evil[0], wave: 115, weight: 0.8, foes: same(evil[2]) });
      list.push({ name: evil[0], wave: 165, weight: 0.8, foes: same(evil[3]) });
    }
    return list;
  }

  /** Wie gut ist ein Pokemon (Typen def, Attackentypen atk) gegen foe? 0 bis 1: sehr effektiv treffen und standhalten. */
  function bossAnswer(x, foe) {
    let off = 0;
    for (const a of x.atk) {
      let e = typeEff(a, foe.def);
      // Mega-Rayquaza: Luftstroemungen heben die Schwaechen des Typs Flug auf
      if (foe.strongWinds && typeEff(a, [T.Flug]) > 1) e /= 2;
      off = Math.max(off, e);
    }
    const danger = Math.max(...foe.atk.map(a => typeEff(a, x.def)));
    const hit = off >= 4 ? 1 : off >= 2 ? 0.85 : off >= 1 ? 0.35 : 0.1;
    return hit * (danger >= 4 ? 0.25 : danger >= 2 ? 0.55 : danger >= 1 ? 0.9 : 1);
  }

  /** Je Boss-Pokemon die beste Antwort im Team (best) und je Boss die Luecke (gap, 0 = gut abgedeckt, 1 = nichts). */
  function bossGaps(s) {
    const party = s.getPlayerParty();
    const top = Math.max(...party.map(p => p.level));
    const team = party.map(p => ({ ...typeProfile(p), f: clamp((p.level + 10) / (top + 10), 0.4, 1) }));
    return keyBosses(ensureRun()).map(b => {
      const best = b.foes.map(foe => Math.max(0, ...team.map(x => bossAnswer(x, foe) * x.f)));
      return { ...b, best, gap: 1 - best.reduce((a, v) => a + v, 0) / best.length };
    });
  }

  /** Bis zu welcher Welle faengt der Bot noch fuers Team? (siehe tryCatch) */
  function lastCatchWave(s) {
    return s.getPlayerParty().length >= 6 ? SWAP_BEFORE_WAVE - 1 : Math.min(P().catchUntilWave, SWAP_BEFORE_WAVE - 1);
  }

  /**
   * Wie gut hilft ein Biom ab Welle arrive gegen die offenen Bosse? Chance, dort eine Art zu fangen, die eine
   * Luecke verkleinert, gewichtet nach Naehe des Bosses. Arten greifen im Modell mit ihren eigenen Typen an.
   */
  function biomeFit(id, arrive, gaps, until) {
    const b = BIOMES[id];
    const waves = clamp((until - arrive + 1) / 10, 0, 1);
    if (!b || !waves) return 0;
    const kinds = (b.kinds ||= b[2].split(" ").map(x => {
      const [types, pct] = x.split(":");
      const def = types.split(".").map(Number);
      return { def, atk: def, p: pct / 100 };
    }));
    let fit = 0;
    for (const g of gaps) {
      if (g.wave < arrive + 3) continue;
      const near = clamp(1 - (g.wave - arrive - 10) / 120, 0.35, 1);
      let gain = 0;
      for (const k of kinds) g.foes.forEach((foe, i) => (gain += (k.p * Math.max(0, bossAnswer(k, foe) - g.best[i])) / g.foes.length));
      fit += g.weight * near * (1 - (1 - Math.min(1, gain)) ** (BIOME_CATCHES * waves));
    }
    return fit;
  }

  /** Erfahrung (ab 2.9): Wie viel weiter als ueblich kamen Runs nach diesem Biom? Hoechstens +-6. */
  function biomeLearned(id) {
    const e = ap.memory?.biomeGain?.[id];
    return e?.n ? clamp((e.sum / (e.n + 5)) * 0.25, -6, 6) : 0;
  }

  function biomeRater(s) {
    const gaps = bossGaps(s);
    const until = lastCatchWave(s);
    const memo = new Map();
    const score = (id, arrive) => biomeFit(id, arrive, gaps, until) * 12 + biomeLearned(id);
    /** Wert aller weiteren Biome nach dem Wechsel in Welle wave, mit Karte (waehlen) oder ohne (Zufall). */
    const ahead = (id, wave, choose) => {
      if (wave > MAP_LAST_CHOICE_WAVE || !BIOMES[id]) return 0;
      const key = `${id}:${wave}:${choose}`;
      if (memo.has(key)) return memo.get(key);
      const links = BIOMES[id][1].split(" ").map(x => x.split("/").map(Number));
      const v = links.map(([to]) => score(to, wave + 1) + 0.75 * ahead(to, wave + 10, choose));
      // Alle Kombinationen offener Wege mit ihrer Wahrscheinlichkeit durchgehen
      let sum = 0;
      let total = 0;
      for (let set = 1; set < 1 << links.length; set++) {
        let p = 1;
        const open = [];
        links.forEach(([, n = 1], i) => {
          if (set & (1 << i)) {
            p *= 1 / n;
            open.push(v[i]);
          } else p *= 1 - 1 / n;
        });
        if (!p) continue;
        total += p;
        sum += p * (choose ? Math.max(...open) : open.reduce((a, x) => a + x, 0) / open.length);
      }
      const out = total ? sum / total : 0;
      memo.set(key, out);
      return out;
    };
    return { gaps, score, ahead };
  }

  const gapText = gaps => gaps.map(g => `${g.name} W${g.wave} ${Math.round(g.gap * 100)} %`).join(", ");

  /**
   * Wert der Karte als Belohnung: Wie viel besser werden die naechsten Biome, wenn der Bot waehlen darf statt das
   * Spiel zu losen? Gross bei offenen Luecken und passenden Verzweigungen, klein bei gut abgedecktem Team oder spaet.
   */
  function mapValue(s) {
    if (safe(() => s.modifiers.some(m => className(m) === "MapModifier"), false)) return 0; // eine genuegt
    const wave = safe(() => s.currentBattle.waveIndex, 0);
    const { gaps, ahead } = biomeRater(s);
    const next = Math.ceil(wave / 10) * 10;
    const id = safe(() => s.arena.biomeId, -1);
    const v = clamp(2 + (ahead(id, next, true) - ahead(id, next, false)) * 1.5, 2, 28);
    if (ap.mapLogWave !== wave) {
      ap.mapLogWave = wave;
      log(`Karte angeboten: Wert ${v.toFixed(1)}, Luecken: ${gapText(gaps.filter(g => g.wave > wave))}`);
    }
    return v;
  }

  function typeId(type) {
    return safe(() => type.id, "") || safe(() => type.constructor.name, "?");
  }

  function partyNeeds(s) {
    const party = s.getPlayerParty();
    const fainted = party.filter(p => p.isFainted());
    const nextWave = safe(() => s.currentBattle.waveIndex, 0) + 1;
    const healAt = isBigFight(nextWave) ? Math.max(P().healBelow, 0.8) : P().healBelow;
    const hurt = party.filter(p => !p.isFainted() && p.getHpRatio() < healAt);
    const lowPp = party.filter(p => !p.isFainted() && p.getMoveset().some(m => m && m.getMovePp() - m.ppUsed <= 1));
    return { party, fainted, hurt, lowPp };
  }

  /**
   * Der Anfuehrer (Carry) des Runs: das erste Pokemon des Teams (der staerkste Starter).
   * Er bekommt Bonbons, Erfahrung und die besten Items und bleibt moeglichst im Kampf.
   */
  function carryOf(s) {
    const party = s.getPlayerParty();
    const run = ensureRun();
    let c = run.carryPid != null ? party.find(p => p.id === run.carryPid) : null;
    if (!c && party.length) {
      c = party[0];
      run.carryPid = c.id;
    }
    return c ?? null;
  }

  /** Kampfwert eines Pokemon fuer die Carry-Rolle (Level zaehlt am meisten). */
  function carryValue(p) {
    return p.level * 10 + safe(() => p.species.baseTotal, 300) / 10;
  }

  /** Leistung des Carry im aktuellen Kampf mitschreiben (Anteil Gegner-HP pro Zug, Bedrohung). */
  function noteCarryTurn(s, me, best, threat) {
    if (me !== carryOf(s)) return;
    const st = (ensureRun().carryStats ||= { turns: 0, off: 0, threat: 0, faints: [], since: 0 });
    st.turns++;
    st.off += Math.min(1.5, Math.max(0, best?.score ?? 0));
    st.threat += Math.min(2, threat);
  }

  /**
   * Hauptträger rotieren: Wenn der Carry in seiner Rolle versagt (faellt oft um, macht wenig Schaden)
   * und ein anderes Teammitglied staerker dasteht, uebernimmt dieses. Der alte Carry bleibt im Team
   * und kann spaeter auf anderer Position glaenzen.
   */
  function reviewCarry(s, wave) {
    const run = ensureRun();
    const c = carryOf(s);
    if (!c) return;
    const st = (run.carryStats ||= { turns: 0, off: 0, threat: 0, faints: [], since: wave });
    st.faints = st.faints.filter(w => w > wave - 12);
    if (wave - (st.since ?? 0) < 4 || wave < 6) return;
    const avgOff = st.turns ? st.off / st.turns : 1;
    const avgThreat = st.turns ? st.threat / st.turns : 0;
    const failing =
      (st.faints.length >= 2 && avgOff < 0.6) || (st.faints.length >= 3) || (st.turns >= 6 && avgOff < 0.3) || (st.turns >= 6 && avgThreat > 0.9 && avgOff < 0.7);
    const party = s.getPlayerParty().filter(p => p !== c && !p.isFainted());
    const best = party.sort((a, b) => carryValue(b) - carryValue(a))[0];
    if (!best) return;
    const margin = failing ? 0 : 60; // klar besser -> auch ohne Versagen wechseln
    const ok = best.level >= c.level - (failing ? 4 : 0) && carryValue(best) - carryValue(c) >= margin;
    if (!ok) return;
    const why = failing
      ? `${st.faints.length}x K.O., Schaden ${Math.round(avgOff * 100)}%/Zug, Bedrohung ${Math.round(avgThreat * 100)}%`
      : "Ersatz deutlich staerker";
    log(`Hauptträger-Wechsel: ${c.name} (L${c.level}) -> ${best.name} (L${best.level}) (${why})`);
    credit("carries", spKey(c), wave);
    run.carryPid = best.id;
    run.carryStats = { turns: 0, off: 0, threat: 0, faints: [], since: wave };
    ap.memoryDirty = true;
  }

  function spKey(p) {
    return safe(() => p.species.getRootSpeciesId?.() ?? p.species.speciesId, 0);
  }

  function carry(s) {
    const c = carryOf(s);
    if (c && !c.isFainted()) return c;
    const party = s.getPlayerParty().filter(p => !p.isFainted());
    return party.sort((a, b) => b.level * 10 + b.species.baseTotal / 10 - (a.level * 10 + a.species.baseTotal / 10))[0];
  }

  function validTargets(s, type) {
    const party = s.getPlayerParty();
    const filter = safe(() => type.selectFilter, null);
    return party.map((p, i) => ({ p, i })).filter(({ p }) => !filter || safe(() => filter(p) === null, false));
  }

  // Item-Regeln nach Wirkung. Jede Regel liefert Wert (wie gut jetzt) und Ziel-Pokemon.
  // Grundlage ist die Item-Klasse des Spiels (z. B. AttackTypeBoosterModifierType = Typ-Verstaerker).
  function className(type) {
    return safe(() => type.constructor.name, "");
  }

  /** Braucht das Item ein Ziel-Pokemon? (Klasse erbt von PokemonModifierType) */
  function isPokemonItem(type) {
    let p = type && Object.getPrototypeOf(type);
    while (p && p !== Object.prototype) {
      if (p.constructor?.name === "PokemonModifierType") return true;
      p = Object.getPrototypeOf(p);
    }
    return false;
  }

  function ranked(s) {
    // Teammitglieder nach Staerke (Level und Basiswerte), staerkstes zuerst
    return s
      .getPlayerParty()
      .map((p, i) => ({ p, i, power: (p === carryOf(s) ? 10000 : 0) + (p.isFainted() ? -1 : p.level * 10 + safe(() => p.species.baseTotal, 300) / 10) }))
      .sort((a, b) => b.power - a.power);
  }

  function levelCap(s) {
    return safe(() => s.getMaxExpLevel(), 9999);
  }

  function bestAttack(p) {
    let best = null;
    for (const { move } of usableMoves(p)) {
      if (move.category === MoveCategory.STATUS) continue;
      const v = movePower(p, move);
      if (!best || v > best.v) best = { move, v };
    }
    return best;
  }

  function offenseStat(p) {
    return p.getStat(Stat.ATK) >= p.getStat(Stat.SPATK) ? Stat.ATK : Stat.SPATK;
  }

  /** { value, target } fuer ein angebotenes Item. target = { p, i } oder null (Item ohne Ziel). */
  function itemRule(s, type) {
    const id = typeId(type);
    const cls = className(type);
    const cands = validTargets(s, type);
    const order = ranked(s);
    const rank = c => order.findIndex(o => o.i === c.i);
    const byRank = list => [...list].sort((a, b) => rank(a) - rank(b));
    const needsTarget = isPokemonItem(type);
    const base = ITEM_BASE[id] ?? 6 + (type.tier ?? 0) * 6;
    const none = { value: -30, target: null };
    const party = s.getPlayerParty();
    const cap = levelCap(s);

    // Heilung: Wert nach tatsaechlich fehlenden KP
    if (cls === "PokemonReviveModifierType" || /SACRED_ASH|REVIVE/.test(id)) {
      const fainted = byRank(cands.filter(c => c.p.isFainted()));
      if (!fainted.length && id !== "SACRED_ASH") return none;
      const n = party.filter(p => p.isFainted()).length;
      return { value: n ? 30 + n * 8 + (rank(fainted[0] ?? { i: -1 }) === 0 ? 12 : 0) : -10, target: fainted[0] ?? null };
    }
    if (cls === "PokemonHpRestoreModifierType" || /POTION|FULL_RESTORE/.test(id)) {
      const pts = safe(() => type.restorePoints, 0);
      const pct = safe(() => type.restorePercent, 0);
      let best = null;
      for (const c of cands) {
        if (c.p.isFainted()) continue;
        const missing = c.p.getMaxHp() - c.p.hp;
        if (missing <= 0) continue;
        const healed = Math.min(missing, Math.max(pts, (pct / 100) * c.p.getMaxHp()));
        const importance = rank(c) === 0 ? 1.4 : rank(c) <= 2 ? 1 : 0.5;
        const big = isBigFight(safe(() => s.currentBattle.waveIndex, 0) + 1);
        const healAt = big ? Math.max(P().healBelow, 0.8) : P().healBelow;
        const v = (healed / c.p.getMaxHp()) * 45 * importance * (c.p.getHpRatio() < healAt ? 1.3 : 0.7);
        if (!best || v > best.value) best = { value: v, target: c };
      }
      return best ?? { value: -6, target: null };
    }
    if (/ETHER|ELIXIR|PP_UP|PP_MAX/.test(id) || cls === "PokemonPpRestoreModifierType" || cls === "PokemonAllMovePpRestoreModifierType") {
      const t = cands.filter(c => !c.p.isFainted()).sort((a, b) => minPpRatio(a.p) - minPpRatio(b.p))[0];
      if (!t) return none;
      const low = minPpRatio(t.p);
      return { value: /PP_UP|PP_MAX/.test(id) ? 3 : low < 0.25 ? 16 : 1, target: t };
    }
    if (cls === "PokemonStatusHealModifierType" || id === "FULL_HEAL") {
      const t = cands.find(c => safe(() => c.p.status?.effect, 0));
      return t ? { value: 10, target: t } : { value: 0, target: null };
    }

    // Erfahrung / Level
    if (cls === "PokemonLevelIncrementModifierType" || id === "RARE_CANDY") {
      // Bonbon an das staerkste Pokemon, das noch unter der Levelgrenze liegt (sonst verpufft Erfahrung)
      // Bonbons gleichen die drei Staerksten an: das niedrigste unter ihnen (unter der Levelgrenze) bekommt es.
      // Bonbons gehen an den Anfuehrer (Dominiks Erfahrung: er muss fuer den Boss bei Welle 25 hoch genug sein).
      // Liegt er weit ueber der Levelgrenze, bekommt das naechststaerkste Pokemon den Bonbon.
      const ord = byRank(cands.filter(c => !c.p.isFainted()));
      const t = ord.find(c => c.p.level < cap + 8) ?? ord[0];
      return t ? { value: 24, target: t } : none;
    }
    if (cls === "AllPokemonLevelIncrementModifierType") return { value: 34, target: null };
    if (cls === "ExpBoosterModifierType" || cls === "PokemonExpBoosterModifierType") {
      const t = needsTarget ? byRank(cands)[0] : null;
      return { value: base, target: t };
    }

    // Typ-Verstaerker (z. B. Zauberwasser): nur sinnvoll, wenn die staerkste Attacke diesen Typ hat
    if (cls === "AttackTypeBoosterModifierType") {
      const mt = safe(() => type.moveType, -1);
      let best = null;
      for (const c of byRank(cands)) {
        const ba = bestAttack(c.p);
        if (!ba) continue;
        const r = rank(c);
        let v = 0;
        if (ba.move.type === mt) v = r === 0 ? 34 : r === 1 ? 24 : 12;
        else if (usableMoves(c.p).some(m => m.move.type === mt && m.move.category !== MoveCategory.STATUS)) v = r === 0 ? 12 : 6;
        // STAB: Attacken vom eigenen Typ machen 1,5x Schaden; ein passender Verstaerker lohnt sich auch spaeter
        if (v && typesOf(c.p).includes(mt)) v += r === 0 ? 8 : 4;
        if (v && (!best || v > best.value)) best = { value: v, target: c };
      }
      return best ?? { value: 1, target: null };
    }
    // Vitamine: passender Angriffswert, Initiative oder KP fuer die Besten
    if (cls === "BaseStatBoosterModifierType") {
      const st = safe(() => type.stat, -1);
      let best = null;
      for (const c of byRank(cands)) {
        const r = rank(c);
        const useful = st === offenseStat(c.p) ? 1 : st === Stat.SPD || st === Stat.HP ? 0.8 : 0.45;
        const v = useful * (r === 0 ? 30 : r === 1 ? 22 : 12);
        if (!best || v > best.value) best = { value: v, target: c };
      }
      return best ?? none;
    }
    if (cls === "TempStatStageBoosterModifierType" || id === "DIRE_HIT") {
      const st = safe(() => type.stat, -1);
      const top = order[0]?.p;
      const v = top && (st === offenseStat(top) || st === Stat.SPD) ? 14 : 6;
      return { value: v, target: null };
    }
    if (cls === "BerryModifierType") {
      const t = byRank(cands)[0];
      return t ? { value: rank(t) === 0 ? 14 : 9, target: t } : none;
    }
    if (cls === "TmModifierType" || /TM_/.test(id)) {
      const moveId = safe(() => type.moveId, null);
      let best = null;
      for (const c of cands) {
        const gain = learnGain(c.p, moveId);
        if (gain <= 5) continue;
        const r = rank(c);
        const v = Math.min(30, 6 + gain / 3) * (r === 0 ? 1 : r <= 2 ? 0.8 : 0.4);
        if (!best || v > best.value) best = { value: v, target: c, gain };
      }
      return best ?? { value: -20, target: null };
    }
    if (cls === "EvolutionItemModifierType" || /EVOLUTION_ITEM/.test(id)) {
      const t = byRank(cands)[0];
      return t ? { value: 30 + (rank(t) <= 2 ? 8 : 0), target: t } : none;
    }
    if (cls === "AddPokeballModifierType") {
      const balls = Object.values(s.pokeballCounts ?? {}).reduce((a, b) => a + b, 0);
      const wantMore = party.length < 6 && safe(() => s.currentBattle.waveIndex, 0) < P().catchUntilWave;
      return { value: wantMore ? (balls < 5 ? 14 : 5) + (base - 6) * 0.3 : 2, target: null };
    }
    if (cls === "DoubleBattleChanceBoosterModifierType" || /LURE/.test(id)) return { value: -5, target: null };

    if (id === "MAP") return { value: safe(() => mapValue(s), base), target: null };

    // Halte-Items (Leftovers, Muschelglocke, Fokusband, Flinkklaue ...) an die Staerksten
    if (needsTarget) {
      const t = byRank(cands)[0];
      if (!t) return none;
      return { value: base * (rank(t) === 0 ? 1 : rank(t) <= 2 ? 0.85 : 0.5), target: t };
    }
    return { value: base, target: null };
  }

  function bestTargetFor(s, type) {
    return itemRule(s, type).target;
  }

  function minPpRatio(p) {
    return Math.min(...p.getMoveset().filter(Boolean).map(m => (m.getMovePp() - m.ppUsed) / Math.max(1, m.getMovePp())));
  }

  function itemValue(s, option, { shop = false } = {}) {
    const type = option.type;
    if (!type) return -99;
    const id = typeId(type);
    let v = itemRule(s, type).value;
    // Vor Boss-/Rivalenwellen (jede 10.) ist Heilung wichtiger
    const nextWave = safe(() => s.currentBattle.waveIndex, 0) + 1;
    // Vor Rivalen-, Arena-, Team- und Bosskaempfen soll das Team voll geheilt hineingehen
    if (isBigFight(nextWave) && /POTION|FULL_RESTORE|REVIVE|HpRestore|Revive/.test(id)) v *= RIVAL_WAVES.includes(nextWave) ? 1.6 : 1.3;
    if (!shop) v += itemLearnedBonus(id);
    return v;
  }

  /** Zuletzt gesehene Ladenpreise (steigen mit der Welle). */
  function notePrices(shop) {
    let revive = null;
    let potion = null;
    for (const so of shop) {
      const cls = className(so.o.modifierTypeOption.type);
      const cost = so.o.modifierTypeOption.cost;
      if (!cost) continue;
      if (cls === "PokemonReviveModifierType") revive = Math.min(revive ?? Infinity, cost);
      if (cls === "PokemonHpRestoreModifierType") potion = Math.max(potion ?? 0, cost);
    }
    if (revive) ap.priceRevive = revive;
    if (potion) ap.pricePotion = potion;
  }

  /**
   * Geld, das fuer Heilung vor dem naechsten wichtigen Kampf (Rivale, Arena, Boss) zurueckgelegt wird:
   * je naeher der Kampf, desto mehr (bis 2 Beleber + 3 Traenke).
   */
  function moneyReserve(s) {
    const wave = safe(() => s.currentBattle.waveIndex, 0);
    let until = 1;
    while (until < 12 && !isBigFight(wave + until)) until++;
    const revive = ap.priceRevive ?? 0;
    const potion = ap.pricePotion ?? 0;
    const full = 2 * revive + 3 * potion;
    return until <= 3 ? full : until <= 6 ? full / 2 : revive;
  }

  function handleModifierSelect(s, phase, h) {
    if (!h.awaitingActionInput) return false;
    const key = phase;
    const st = ap.modifierPhaseState.get(key) ?? { buys: 0, rerolled: 0 };
    ap.modifierPhaseState.set(key, st);
    const money = s.money ?? 0;

    // a) Laden: Heilung/Wiederbeleben kaufen, wenn noetig
    const shop = (h.shopOptionsRows ?? []).flatMap((row, r) => row.map((o, c) => ({ o, r, c })));
    notePrices(shop);
    const bigNext = isBigFight(safe(() => s.currentBattle.waveIndex, 0) + 1);
    if (st.buys < (bigNext ? 6 : 4) && shop.length) {
      let pick = null;
      for (const so of shop) {
        const opt = so.o.modifierTypeOption;
        const cost = opt.cost ?? Infinity;
        // Vor wichtigen Kaempfen darf das ganze Geld fuer Heilung drauf gehen, sonst hoechstens 70 %
        if (cost > money * (bigNext ? 1 : 0.7)) continue;
        const id = typeId(opt.type);
        // Laden-Items haben im Spiel keine id, nur die Klasse (z. B. PokemonHpRestoreModifierType)
        if (!/POTION|FULL_RESTORE|REVIVE|ETHER|ELIXIR|FULL_HEAL|HpRestore|PpRestore|StatusHeal|Revive/.test(id)) continue;
        // Gleiche Item-Regeln wie bei Belohnungen, Preis im Verhaeltnis zum Geld abziehen
        const want = itemValue(s, opt, { shop: true }) - (cost / Math.max(1, money)) * 12;
        const minWant = isBigFight(safe(() => s.currentBattle.waveIndex, 0) + 1) ? 7 : 12;
        if (want >= minWant && (!pick || want > pick.want)) pick = { ...so, want, id };
      }
      if (!pick && !st.shopLogged && partyNeeds(s).hurt.length) {
        st.shopLogged = true;
        log(`Laden: nichts gekauft (Geld ${money}; ${shop.map(so => `${typeId(so.o.modifierTypeOption.type)} ${so.o.modifierTypeOption.cost}`).join(", ")})`);
      }
      if (pick) {
        st.buys++;
        const rowCursor = h.shopOptionsRows.length - pick.r + 1;
        const target = bestTargetFor(s, pick.o.modifierTypeOption.type);
        if (target || !isPokemonItem(pick.o.modifierTypeOption.type)) {
          ap.pendingItem = { type: pick.o.modifierTypeOption.type, target };
          h.setRowCursor(rowCursor);
          h.setCursor(pick.c);
          log(`Kaufe ${pick.id} (${pick.o.modifierTypeOption.cost})`);
          press(h, Button.ACTION);
          wait(400);
          return true;
        }
      }
    }

    // b) Belohnung waehlen
    const opts = (h.options ?? []).map((o, i) => ({ i, opt: o.modifierTypeOption }));
    if (!opts.length) {
      // keine Belohnungen (z. B. nach Bosskampf ohne Items): weiter
      h.setRowCursor(1);
      h.setCursor(0);
      press(h, Button.ACTION);
      return true;
    }
    // Schon gewaehlte Belohnung, die wieder hier landet (Auswahl im Team-Menue abgebrochen, z. B.
    // Erinnerungspilz ohne passendes Pokemon): nicht noch einmal nehmen, sonst Endlosschleife.
    const tried = (st.tried ||= new Set());
    const scored = opts
      .map(o => ({ ...o, v: itemValue(s, o.opt), id: typeId(o.opt.type) }))
      .filter(o => !tried.has(o.i))
      .sort((a, b) => b.v - a.v);
    const best = scored[0];
    if (!best || best.v < 0) {
      log(`Keine brauchbare Belohnung (${opts.map(o => typeId(o.opt.type)).join(", ")}), ueberspringe`);
      press(h, Button.CANCEL);
      wait(400);
      return true;
    }

    // c) Neu wuerfeln, wenn alles schwach ist und genug Geld da ist
    const rerollCost = h.rerollCost ?? safe(() => phase.getRerollCost(s.lockModifierTiers), -1);
    // Neu wuerfeln nur, wenn danach noch die Ruecklage fuer Heilung vor dem naechsten wichtigen Kampf bleibt
    const reserve = moneyReserve(s);
    if (best.v < 10 && st.rerolled < 2 && rerollCost > 0 && money > rerollCost * P().rerollMoneyFactor && money - rerollCost >= reserve) {
      st.rerolled++;
      log(`Belohnungen schwach (${scored.map(x => x.id).join(", ")}), wuerfle neu fuer ${rerollCost}`);
      h.setRowCursor(0);
      h.setCursor(0);
      press(h, Button.ACTION);
      wait(500);
      return true;
    }

    const type = best.opt.type;
    const needsTarget = isPokemonItem(type);
    const target = needsTarget ? bestTargetFor(s, type) : null;
    if (needsTarget && !target) {
      // nichts sinnvoll anwendbar: zweitbeste Option oder ueberspringen
      const alt = scored.find(x => x !== best && x.v > 0 && (!isPokemonItem(x.opt.type) || bestTargetFor(s, x.opt.type)));
      if (alt) return pickReward(h, alt, alt.opt.type, bestTargetFor(s, alt.opt.type), st);
      log("Keine passende Belohnung, ueberspringe");
      press(h, Button.CANCEL);
      return true;
    }
    return pickReward(h, best, type, target, st);
  }

  function pickReward(h, choice, type, target, st) {
    st?.tried?.add(choice.i);
    ap.pendingItem = { type, target };
    ensureRun().items.push(`${choice.id}@${safe(() => scene().currentBattle.waveIndex, 0)}`);
    log(`Belohnung: ${choice.id}${target ? ` -> ${pname(target.p)}` : ""} (Wert ${choice.v.toFixed(1)})`);
    h.setRowCursor(1);
    h.setCursor(choice.i);
    press(h, Button.ACTION);
    wait(400);
    return true;
  }

  // ---------------------------------------------------------------------------
  // Attacken lernen
  // ---------------------------------------------------------------------------
  function movePower(p, move) {
    if (!move) return 0;
    if (move.category === MoveCategory.STATUS) {
      if (selfBoostMove(move)) return 45;
      const st = safe(() => move.getAttrs("StatusEffectAttr").find(a => !a.selfTarget)?.effect, 0);
      if (st === 4 || st === 3) return 40 * accuracyOf(move); // Schlaf, Paralyse
      if (hasAttr(move, "HealAttr")) return 35;
      return 15;
    }
    const power = Math.max(0, safe(() => move.power, 0)) || 60;
    const stab = safe(() => p.isOfType(move.type), false) ? 1.5 : 1;
    const atk = move.category === MoveCategory.PHYSICAL ? p.getStat(Stat.ATK) : p.getStat(Stat.SPATK);
    const other = move.category === MoveCategory.PHYSICAL ? p.getStat(Stat.SPATK) : p.getStat(Stat.ATK);
    const statFactor = atk >= other ? 1 : 0.75;
    let v = power * stab * accuracyOf(move) * statFactor * hitsOf(move);
    if (hasAttr(move, "RechargeAttr")) v *= 0.6;
    if (hasAttr(move, "ChargeAttr") || safe(() => move.is("ChargingAttackMove"), false)) v *= 0.55;
    if (hasAttr(move, "SacrificialAttr")) v *= 0.2;
    if (safe(() => move.priority, 0) > 0) v *= 1.15;
    return v;
  }

  function allMovesLookup(moveId) {
    // Die Attacke ueber ein vorhandenes Move-Objekt holen ist nicht moeglich; TM-Typ und
    // LearnMovePhase bringen ihre Move-Objekte selbst mit. Fallback: null.
    return ap.moveCache?.get(moveId) ?? null;
  }

  /** Wie viel besser wird das Moveset mit der neuen Attacke? (>0 = lernen) */
  function learnGain(p, moveId, moveObj) {
    const move = moveObj ?? findMoveObject(moveId);
    if (!move) return 0;
    const set = p.getMoveset().filter(Boolean);
    if (set.some(m => m.moveId === move.id)) return 0;
    if (set.length < 4) return 10;
    const values = set.map(m => slotValue(p, m.getMove(), set.map(x => x.getMove())));
    const worst = Math.min(...values);
    const newVal = slotValue(p, move, [...set.map(x => x.getMove()), move]);
    return newVal - worst;
  }

  function slotValue(p, move, all) {
    let v = movePower(p, move);
    // Ab 2.5: Vor den Rivalenkaempfen gegen Rayquaza (Welle 145/195) Eis-, Gestein- und Feen-Attacken
    // fuer andere Teammitglieder als den Haupttraeger hoeher werten.
    v *= antiRayquazaFactor(p, move);
    // Typabdeckung: gleiche Typen mehrfach sind weniger wert
    if (move.category !== MoveCategory.STATUS) {
      const sameType = all.filter(m => m !== move && m.category !== MoveCategory.STATUS && m.type === move.type);
      if (sameType.some(m => movePower(p, m) >= movePower(p, move))) v *= 0.5;
    }
    return v;
  }

  function antiRayquazaFactor(p, move) {
    if (!move || move.category === MoveCategory.STATUS) return 1;
    const wave = safe(() => scene().currentBattle.waveIndex, 0);
    if (wave < 125 || wave >= 195) return 1;
    if (safe(() => p === carryOf(scene()), false)) return 1;
    if (move.type === T.Eis) return 1.6;
    if (move.type === T.Gestein || move.type === T.Fee) return 1.35;
    return 1;
  }

  function worstMoveIndex(p, newMove) {
    const set = p.getMoveset().filter(Boolean);
    const all = [...set.map(x => x.getMove()), newMove];
    let worst = 0;
    let worstV = Infinity;
    set.forEach((m, i) => {
      const v = slotValue(p, m.getMove(), all);
      if (v < worstV) {
        worstV = v;
        worst = i;
      }
    });
    return worst;
  }

  function learnDecision(phase) {
    let d = ap.learnMove.get(phase);
    if (!d) {
      const p = phase.getPokemon();
      const move = safe(() => p.scene?.constructor && null, null) ?? null;
      const moveObj = findMoveObject(phase.moveId);
      const gain = moveObj ? learnGain(p, phase.moveId, moveObj) : 0;
      d = { learn: gain > 5, replace: moveObj ? worstMoveIndex(p, moveObj) : 4, confirms: 0 };
      log(`${pname(p)} ${d.learn ? "lernt" : "lernt nicht"} ${moveObj ? moveName(moveObj) : phase.moveId} (Gewinn ${gain.toFixed(1)})`);
      ap.learnMove.set(phase, d);
    }
    return d;
  }

  function findMoveObject(moveId) {
    if (ap.moveCache?.has(moveId)) return ap.moveCache.get(moveId);
    // Im Summary-Handler steht die neue Attacke; sonst aus den Movesets aller Pokemon suchen.
    const s = scene();
    const h = s.ui.getHandler();
    if (h?.newMove && h.newMove.id === moveId) return h.newMove;
    for (const p of [...s.getPlayerParty(), ...s.getEnemyParty()]) {
      for (const m of p.getMoveset()) if (m?.moveId === moveId) return m.getMove();
    }
    // Ueber ein temporaeres PokemonMove-Objekt (Klasse vom ersten Moveset)
    const anyMove = s.getPlayerParty()[0]?.getMoveset()?.[0];
    if (anyMove) {
      const Ctor = anyMove.constructor;
      const m = safe(() => new Ctor(moveId).getMove(), null);
      if (m) {
        (ap.moveCache ||= new Map()).set(moveId, m);
        return m;
      }
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // Typentabelle (Attackentyp -> Wirkung auf Verteidigungstyp), Reihenfolge wie PokemonType im Spiel
  // ---------------------------------------------------------------------------
  const TYPE_NAMES = ["Normal", "Kampf", "Flug", "Gift", "Boden", "Gestein", "Kaefer", "Geist", "Stahl", "Feuer", "Wasser", "Pflanze", "Elektro", "Psycho", "Eis", "Drache", "Unlicht", "Fee"];
  const T = Object.fromEntries(TYPE_NAMES.map((n, i) => [n, i]));
  // [sehr effektiv (x2), nicht sehr effektiv (x0.5), keine Wirkung (x0)]
  const TYPE_CHART_SRC = {
    Normal: [[], ["Gestein", "Stahl"], ["Geist"]],
    Kampf: [["Normal", "Gestein", "Stahl", "Eis", "Unlicht"], ["Flug", "Gift", "Kaefer", "Psycho", "Fee"], ["Geist"]],
    Flug: [["Kampf", "Kaefer", "Pflanze"], ["Gestein", "Stahl", "Elektro"], []],
    Gift: [["Pflanze", "Fee"], ["Gift", "Boden", "Gestein", "Geist"], ["Stahl"]],
    Boden: [["Gift", "Gestein", "Stahl", "Feuer", "Elektro"], ["Kaefer", "Pflanze"], ["Flug"]],
    Gestein: [["Flug", "Kaefer", "Feuer", "Eis"], ["Kampf", "Boden", "Stahl"], []],
    Kaefer: [["Pflanze", "Psycho", "Unlicht"], ["Kampf", "Flug", "Gift", "Geist", "Stahl", "Feuer", "Fee"], []],
    Geist: [["Geist", "Psycho"], ["Unlicht"], ["Normal"]],
    Stahl: [["Gestein", "Eis", "Fee"], ["Stahl", "Feuer", "Wasser", "Elektro"], []],
    Feuer: [["Kaefer", "Stahl", "Pflanze", "Eis"], ["Gestein", "Feuer", "Wasser", "Drache"], []],
    Wasser: [["Boden", "Gestein", "Feuer"], ["Wasser", "Pflanze", "Drache"], []],
    Pflanze: [["Boden", "Gestein", "Wasser"], ["Flug", "Gift", "Kaefer", "Stahl", "Feuer", "Pflanze", "Drache"], []],
    Elektro: [["Flug", "Wasser"], ["Pflanze", "Elektro", "Drache"], ["Boden"]],
    Psycho: [["Kampf", "Gift"], ["Stahl", "Psycho"], ["Unlicht"]],
    Eis: [["Flug", "Boden", "Pflanze", "Drache"], ["Stahl", "Feuer", "Wasser", "Eis"], []],
    Drache: [["Drache"], ["Stahl"], ["Fee"]],
    Unlicht: [["Geist", "Psycho"], ["Kampf", "Unlicht", "Fee"], []],
    Fee: [["Kampf", "Drache", "Unlicht"], ["Gift", "Stahl", "Feuer"], []],
  };
  const TYPE_CHART = TYPE_NAMES.map(atk => {
    const row = new Array(18).fill(1);
    const [se, nve, imm] = TYPE_CHART_SRC[atk];
    for (const d of se) row[T[d]] = 2;
    for (const d of nve) row[T[d]] = 0.5;
    for (const d of imm) row[T[d]] = 0;
    return row;
  });

  /** Wirkungsfaktor eines Attackentyps gegen ein Pokemon mit den Typen defTypes (0, 0.25 ... 4). */
  const RIVAL_TYPE_PRIOR = [
    [T.Flug, 1.6],
    [T.Normal, 1.2],
    [T.Pflanze, 1.15],
    [T.Feuer, 1.15],
    [T.Wasser, 1.15],
  ];

  /** Feste Boss-/Trainerwellen im Classic-Modus (ClassicFixedBossWaves im Spiel). */
  const RIVAL_WAVES = [8, 25, 55, 95, 145, 195];
  const FIXED_BOSS_WAVES = new Set([5, ...RIVAL_WAVES, 35, 62, 64, 66, 112, 114, 115, 164, 165, 182, 184, 186, 188, 190]);
  function isBigFight(wave) {
    return wave % 10 === 0 || FIXED_BOSS_WAVES.has(wave);
  }

  function typeEff(atk, defTypes) {
    if (atk < 0 || atk > 17) return 1;
    return defTypes.reduce((m, d) => (d >= 0 && d <= 17 ? m * TYPE_CHART[atk][d] : m), 1);
  }

  function typesOf(p) {
    return safe(() => p.getTypes().filter(t => t >= 0 && t <= 17), null) ?? safe(() => [p.species.type1, p.species.type2].filter(t => t != null && t >= 0 && t <= 17), []);
  }

  /** Typen von Bossen und Trainer-Pokemon mitzaehlen (lernt, welche Typen in Bosskaempfen oft vorkommen). */
  function noteBossTypes(s, foes) {
    const wave = safe(() => s.currentBattle.waveIndex, 0);
    if (!wave || ap.bossTypeWave === wave) return;
    const trainer = safe(() => !!s.currentBattle.trainer, false);
    const bosses = foes.filter(f => safe(() => f.isBoss(), false) || trainer);
    if (!bosses.length) return;
    ap.bossTypeWave = wave;
    const bt = (ap.memory.bossTypes ||= {});
    for (const f of bosses) for (const t of typesOf(f)) bt[t] = (bt[t] ?? 0) + (safe(() => f.isBoss(), false) ? 2 : 1);
    ap.memoryDirty = true;
  }

  /** Gewicht je Typ: 1 + Haeufigkeit bei Bossen (gelernt). */
  function bossTypeWeights() {
    const bt = ap.memory?.bossTypes ?? {};
    const total = Object.values(bt).reduce((a, b) => a + b, 0);
    // gleichverteilt -> 1; ein Typ mit 15 % aller Boss-Auftritte -> ca. 1,85
    const learned = TYPE_NAMES.map((_, t) => (total >= 10 ? 0.5 + ((bt[t] ?? 0) / total) * 9 : 1));
    // Fester Vorwissen-Anteil: Der Rivale (Wellen 8, 25, 55, 95, 145, 195) hat immer einen Vogel (Flug,
    // meist Normal/Flug) und einen Starter (Pflanze, Feuer oder Wasser) dabei.
    for (const [t, f] of RIVAL_TYPE_PRIOR) learned[t] *= f;
    return learned;
  }

  /**
   * Bewertung, wie gut ein Team typlich zusammenpasst: viele Gegnertypen sehr effektiv treffen
   * (eigene Typen = STAB-Attacken), keine gemeinsame Schwaeche, keine doppelten Typen.
   * Haeufige Boss-Typen zaehlen staerker.
   */
  function teamTypeScore(typeLists, w) {
    let score = 0;
    const atkTypes = new Set(typeLists.flat());
    for (let d = 0; d < 18; d++) {
      let bestEff = 0;
      for (const a of atkTypes) bestEff = Math.max(bestEff, TYPE_CHART[a][d]);
      if (bestEff >= 2) score += 3 * w[d];
      else if (bestEff < 1) score -= 4 * w[d]; // niemand trifft diesen Typ normal
    }
    for (let a = 0; a < 18; a++) {
      let weak = 0;
      let resist = 0;
      for (const ts of typeLists) {
        const e = typeEff(a, ts);
        if (e > 1) weak++;
        else if (e < 1) resist++;
      }
      if (weak - resist >= 2) score -= (weak - resist - 1) * 4 * w[a];
    }
    const counts = {};
    for (const t of typeLists.flat()) counts[t] = (counts[t] ?? 0) + 1;
    for (const c of Object.values(counts)) if (c > 1) score -= (c - 1) * 4;
    return score;
  }

  // ---------------------------------------------------------------------------
  // Starter-Auswahl
  // ---------------------------------------------------------------------------
  function buildStarterTeam(s, h) {
    const gd = s.gameData;
    const ids = Object.keys(gd.starterData).map(Number).filter(id => safe(() => gd.dexData[id].caughtAttr, 0n));
    const limit = safe(() => s.gameMode.getStarterValueLimit?.(), null) ?? 10;
    const cand = ids.map(id => {
      const cost = safe(() => gd.getSpeciesStarterValue(id), 99);
      const dex = gd.dexData[id];
      const ivSum = (dex.ivs ?? []).reduce((a, b) => a + b, 0);
      const learned = learnedBonus("starters", id);
      // Besessene Shinies bringen Glueck (bessere Items): je hoehere Variante, desto mehr
      const caught = safe(() => BigInt(dex.caughtAttr ?? 0), 0n);
      const shinyLuck = caught & 2n ? (caught & 64n ? 3 : caught & 32n ? 2 : 1) : 0;
      const value = cost * 8 + ivSum / 6 + learned + shinyLuck * 4 + rnd() * 4;
      return { id, cost, value };
    });
    // Ein starker Anfuehrer (Carry) traegt den Run: zuerst ihn waehlen (doppelt gewichtet,
    // plus Gelerntes ueber fruehere Anfuehrer), dann den Rest per Rucksack-Optimierung auffuellen.
    const pool = cand.sort((a, b) => b.value - a.value).slice(0, 400);
    const speciesTypes = new Map();
    for (const c of safe(() => h.starterContainers, []) ?? []) {
      const sp = c?.species;
      if (sp) speciesTypes.set(sp.speciesId, [sp.type1, sp.type2].filter(t => t != null && t >= 0 && t <= 17));
    }
    const typesFor = id => speciesTypes.get(id) ?? [];
    const w = bossTypeWeights();
    const minCost = Math.min(...pool.map(c => c.cost));
    // Gierig auffuellen: jeweils das Pokemon mit dem besten Wert + Typ-Gewinn fuer das Team,
    // solange das Budget fuer weitere Mitglieder reicht.
    const fill = (lead, budget) => {
      const picks = [];
      const typeLists = [typesFor(lead.id)];
      let left = budget;
      let value = 0;
      let synergy = teamTypeScore(typeLists, w);
      while (picks.length < 5) {
        let bestC = null;
        for (const c of pool) {
          if (c.id === lead.id || picks.includes(c) || c.cost > left) continue;
          const slotsAfter = 4 - picks.length;
          if (slotsAfter > 0 && left - c.cost < 0) continue;
          const syn = teamTypeScore([...typeLists, typesFor(c.id)], w);
          const gain = c.value * 0.5 + 10 + (syn - synergy) * 1.5 - (left - c.cost < minCost && slotsAfter > 0 ? 8 : 0);
          if (!bestC || gain > bestC.gain) bestC = { c, gain, syn };
        }
        if (!bestC || bestC.gain <= 0) break;
        picks.push(bestC.c);
        typeLists.push(typesFor(bestC.c.id));
        left -= bestC.c.cost;
        value += bestC.gain;
        synergy = bestC.syn;
      }
      return { picks, value };
    };
    // Der Anfuehrer muss den ersten Rivalen (Welle 8) schlagen: dessen Vogel (Flug) toetete in Dominiks
    // ersten 143 Runs die Haelfte aller Runs. Flug-schwache Anfuehrer (Pflanze, Kaefer, Kampf) abwerten,
    // Gestein, Elektro, Eis und Stahl bevorzugen.
    const leadRivalFit = types => {
      if (!types.length) return 0;
      const weak = typeEff(T.Flug, types);
      let v = weak >= 4 ? -40 : weak >= 2 ? -22 : weak < 1 ? 8 : 0;
      if (types.some(t => [T.Gestein, T.Elektro, T.Eis].includes(t))) v += 12;
      if (typeEff(T.Normal, types) < 1) v += 4;
      return v;
    };
    let bestTeam = null;
    const leads = [...pool]
      .filter(c => c.cost <= limit - 1)
      .map(c => ({ ...c, leadValue: c.value * 2 + learnedBonus("leads", c.id) * 1.5 + learnedBonus("carries", c.id) * 0.75 + leadRivalFit(typesFor(c.id)) + rnd() * 12 }))
      .sort((a, b) => b.leadValue - a.leadValue)
      .slice(0, 25);
    for (const lead of leads) {
      const rest = fill(lead, limit - lead.cost);
      const total = lead.leadValue + (rest?.value ?? 0);
      if (!bestTeam || total > bestTeam.total) bestTeam = { total, picks: [lead, ...(rest?.picks ?? [])] };
    }
    const team = bestTeam?.picks ?? [];
    ensureRun().lead = team[0]?.id;
    ensureRun().trials = [];
    ap.starterTypes = speciesTypes;
    log(`Team-Typen: ${team.map(c => typesFor(c.id).map(t => TYPE_NAMES[t]).join("/")).join(", ")} (Typ-Wertung ${Math.round(teamTypeScore(team.map(c => typesFor(c.id)), w))})`);
    return team.map(c => makeStarter(s, c.id, h)).filter(Boolean);
  }

  // ---------------------------------------------------------------------------
  // Bonbons ausgeben (ab 2.1)
  //
  // Wie im Spielmenue "Bonbons verwenden": 1. versteckte Faehigkeit (Passiv) freischalten,
  // 2. und 3. Startkosten zweimal senken, danach nur noch Eier derselben Art kaufen, solange
  // dieser Art noch Shiny-Formen fehlen. Eier derselben Art sind oft Shiny (1/12, steigt mit
  // jedem weiteren Ei; nach 11 Shiny-Eiern ist eine fehlende Variante garantiert) und schalten
  // Ei-Attacken und die versteckte Faehigkeit frei.
  // Kosten aus pokerogue/src/data/balance/starters.ts (allStarterCandyCosts), Index = Startkosten - 1.
  // ---------------------------------------------------------------------------
  const CANDY_COSTS = [
    { passive: 40, reduce: [25, 60], egg: 20 },
    { passive: 40, reduce: [25, 60], egg: 20 },
    { passive: 35, reduce: [20, 50], egg: 15 },
    { passive: 30, reduce: [15, 40], egg: 12 },
    { passive: 25, reduce: [12, 35], egg: 10 },
    { passive: 20, reduce: [10, 30], egg: 8 },
    { passive: 15, reduce: [8, 20], egg: 7 },
    { passive: 10, reduce: [5, 15], egg: 5 },
    { passive: 10, reduce: [3, 10], egg: 3 },
    { passive: 10, reduce: [3, 10], egg: 3 },
  ];
  const PASSIVE_UNLOCKED = 1;
  const PASSIVE_ENABLED = 2;
  const EGG_SOURCE_SAME_SPECIES = 3; // EggSourceType.SAME_SPECIES_EGG
  const MAX_EGGS_TOTAL = 99;

  /** Fehlen dieser Art noch Shiny-Formen? (Shiny, Variante 2 und 3, falls es Varianten gibt) */
  function missingShinyForms(gd, id, species) {
    const caught = safe(() => BigInt(gd.dexData[id].caughtAttr ?? 0), 0n);
    if (!(caught & 2n) || !(caught & 16n)) return true;
    const variants = safe(() => species?.hasVariants(), false);
    return variants && (!(caught & 32n) || !(caught & 64n));
  }

  function spendCandies(s, h) {
    const gd = s.gameData;
    const species = new Map();
    for (const c of safe(() => h.starterContainers, []) ?? []) if (c?.species) species.set(c.species.speciesId, c.species);
    if (gd.eggs?.length) ap.EggClass = gd.eggs[0].constructor;
    const stats = (ap.memory.candy ||= { passives: 0, reductions: 0, eggs: 0 });
    const bought = { passives: [], reductions: [], eggs: [] };
    const ids = Object.keys(gd.starterData)
      .map(Number)
      .filter(id => (gd.starterData[id]?.candyCount ?? 0) > 0 && safe(() => gd.dexData[id].caughtAttr, 0n));
    // 1) Freischalten: Passiv, dann zweimal Kosten senken
    for (const id of ids) {
      const sd = gd.starterData[id];
      const base = Math.round(safe(() => gd.getSpeciesStarterValue(id, 0), 0));
      const costs = CANDY_COSTS[clamp(base, 1, 10) - 1];
      if (!base || !costs) continue;
      for (let guard = 0; guard < 3; guard++) {
        if (!(sd.passiveAttr & PASSIVE_UNLOCKED)) {
          if (sd.candyCount < costs.passive) break;
          sd.candyCount -= costs.passive;
          sd.passiveAttr |= PASSIVE_UNLOCKED | PASSIVE_ENABLED;
          bought.passives.push(id);
        } else if ((sd.valueReduction ?? 0) < 2) {
          const c = costs.reduce[sd.valueReduction ?? 0];
          if (sd.candyCount < c) break;
          sd.candyCount -= c;
          sd.valueReduction = (sd.valueReduction ?? 0) + 1;
          bought.reductions.push(id);
        } else break;
      }
    }
    // 2) Alles freigeschaltet: Eier derselben Art, solange Shiny-Formen fehlen
    const EggClass = ap.EggClass;
    if (EggClass) {
      const eggCands = ids
        .filter(id => {
          const sd = gd.starterData[id];
          return sd.passiveAttr & PASSIVE_UNLOCKED && (sd.valueReduction ?? 0) >= 2 && missingShinyForms(gd, id, species.get(id));
        })
        .sort((a, b) => gd.starterData[b].candyCount - gd.starterData[a].candyCount);
      // Reihum je ein Ei, damit nicht eine Art alle Plaetze belegt
      let progress = true;
      while (progress && gd.eggs.length < MAX_EGGS_TOTAL) {
        progress = false;
        for (const id of eggCands) {
          if (gd.eggs.length >= MAX_EGGS_TOTAL) break;
          const sd = gd.starterData[id];
          const base = Math.round(safe(() => gd.getSpeciesStarterValue(id, 0), 0));
          const cost = CANDY_COSTS[clamp(base, 1, 10) - 1]?.egg;
          if (!cost || sd.candyCount < cost) continue;
          let egg = null;
          try {
            egg = new EggClass({ species: id, sourceType: EGG_SOURCE_SAME_SPECIES });
          } catch (e) {
            log(`Bonbon-Ei fuer ${id} nicht moeglich: ${e.message}`, "warn");
          }
          if (!egg) continue;
          sd.candyCount -= cost;
          if (!gd.eggs.includes(egg)) egg.addEggToGameData();
          bought.eggs.push(id);
          progress = true;
        }
      }
    } else if (!ap.candyFlowFailed && gd.eggs.length < MAX_EGGS_TOTAL) {
      // Noch kein Ei im Spielstand: das erste Ei ueber das Spielmenue kaufen
      // (Pokemon-Menue -> Bonbons verwenden -> Ei). Danach gehen weitere Eier direkt.
      const id = ids.find(i => {
        const sd = gd.starterData[i];
        const base = Math.round(safe(() => gd.getSpeciesStarterValue(i, 0), 0));
        const cost = CANDY_COSTS[clamp(base, 1, 10) - 1]?.egg ?? Infinity;
        return sd.passiveAttr & PASSIVE_UNLOCKED && (sd.valueReduction ?? 0) >= 2 && sd.candyCount >= cost && missingShinyForms(gd, i, species.get(i));
      });
      if (id !== undefined && typeof h.openPokemonMenu === "function") ap.candyFlow = { id, step: 0, eggsBefore: gd.eggs.length };
    }
    const n = bought.passives.length + bought.reductions.length + bought.eggs.length;
    if (!n) return;
    stats.passives += bought.passives.length;
    stats.reductions += bought.reductions.length;
    stats.eggs += bought.eggs.length;
    ap.memoryDirty = true;
    safe(() => gd.saveSystem());
    const nm = id => safe(() => species.get(id).getName(), String(id));
    const list = a => [...new Set(a)].map(nm).join(", ");
    log(
      `Bonbons: ${bought.passives.length} Passiv (${list(bought.passives)}), ${bought.reductions.length} Kostensenkung (${list(bought.reductions)}), ${bought.eggs.length} Eier (${list(bought.eggs)})`,
    );
  }

  const ALL_MOVE_IDS = Array.from({ length: 1000 }, (_, i) => i + 1);

  /**
   * Alle Attacken, die die Starterauswahl fuer diese Art anbietet (mit oder ohne Ei-Attacken).
   * Das Spiel filtert ein gespeichertes Moveset auf die erlaubten Attacken; mit allen Attacken-IDs als
   * "gespeichertem Moveset" liefert es also die vollstaendige Liste. Der Spielstand bleibt unveraendert.
   */
  function starterMoveOptions(s, id, h, withEggs) {
    const sd = s.gameData.starterData[id];
    const keepSet = sd.moveset;
    const keepEgg = sd.eggMoves;
    try {
      sd.moveset = ALL_MOVE_IDS;
      if (!withEggs) sd.eggMoves = 0;
      h.setStarter(id, false);
      return (h.starterMoveset ?? []).slice();
    } finally {
      sd.moveset = keepSet;
      sd.eggMoves = keepEgg;
      safe(() => h.setStarter(id, false));
    }
  }

  function starterMoveValue(move, types) {
    if (!move) return 0;
    if (move.category === MoveCategory.STATUS) return selfBoostMove(move) ? 45 : 8;
    const power = move.power > 0 ? move.power : 60;
    return power * accuracyOf(move) * (types.includes(move.type) ? 1.5 : 1) * (hasAttr(move, "RechargeAttr") ? 0.6 : 1);
  }

  /**
   * Klasse der Attacken-Objekte, um Attacken nach ID nachzuschlagen. Nach einem Kampf ist sie bekannt. Direkt nach
   * dem App-Start (ab 2.8.1) liefert sie ein Pokemon, das genau wie beim Run-Start erzeugt und gleich wieder entfernt wird.
   */
  function ensureMoveCtor(s, id, h) {
    if (ap.MoveCtor) return;
    let p = null;
    try {
      const species = h.starterContainers.find(c => c?.species?.speciesId === id).species;
      h.setStarter(id, false);
      p = s.addPlayerPokemon(species, 5, 0, 0, 0, false, 0, [15, 15, 15, 15, 15, 15], 0);
      p.tryPopulateMoveset(h.starterMoveset.slice());
      ap.MoveCtor = p.getMoveset().find(Boolean)?.constructor ?? null;
    } catch (e) {
      log(`Attacken vor dem ersten Kampf nicht lesbar: ${e.message}`, "warn");
    } finally {
      safe(() => p?.destroy());
    }
  }

  /** Bestes Moveset aus allen angebotenen Attacken; null, wenn keine Ei-Attacke hineinkommt. */
  function eggMoveset(s, id, h) {
    if (!(s.gameData.starterData[id]?.eggMoves > 0)) return null;
    ensureMoveCtor(s, id, h);
    if (!ap.MoveCtor) return null;
    const all = starterMoveOptions(s, id, h, true);
    const base = new Set(starterMoveOptions(s, id, h, false));
    const eggIds = all.filter(m => !base.has(m));
    if (!eggIds.length) return null;
    const types = ap.starterTypes?.get(id) ?? [];
    const objs = all.map(mid => ({ mid, move: safe(() => new ap.MoveCtor(mid).getMove(), null) })).filter(x => x.move);
    const picked = [];
    while (picked.length < 4) {
      let best = null;
      for (const x of objs) {
        if (picked.includes(x)) continue;
        let v = starterMoveValue(x.move, types);
        const dmg = x.move.category !== MoveCategory.STATUS;
        if (dmg && picked.some(p => p.move.category !== MoveCategory.STATUS && p.move.type === x.move.type)) v *= 0.5;
        if (!dmg && picked.some(p => p.move.category === MoveCategory.STATUS)) v *= 0.3;
        if (!best || v > best.v) best = { x, v };
      }
      if (!best) break;
      picked.push(best.x);
    }
    const eggsIn = picked.filter(p => eggIds.includes(p.mid));
    if (!eggsIn.length) return null;
    return { moveset: picked.map(p => p.mid), eggNames: eggsIn.map(p => moveName(p.move)) };
  }

  function makeStarter(s, id, h) {
    const gd = s.gameData;
    const dex = gd.dexData[id];
    const sd = gd.starterData[id] ?? {};
    const caught = BigInt(dex.caughtAttr ?? 0);
    // DexAttr: NON_SHINY=1, SHINY=2, MALE=4, FEMALE=8, DEFAULT_VARIANT=16 ...
    const female = !(caught & 4n) && !!(caught & 8n);
    const abilityAttr = sd.abilityAttr ?? 1;
    let abilityIndex = abilityAttr & 1 ? 0 : abilityAttr & 2 ? 1 : abilityAttr & 4 ? 2 : 0;
    const natureAttr = BigInt(dex.natureAttr ?? 0);
    let nature = 0;
    for (let n = 0; n < 25; n++) {
      if (natureAttr & (1n << BigInt(n + 1))) {
        nature = n;
        break;
      }
    }
    // Standard-Attacken genau so, wie sie die Starterauswahl des Spiels anzeigt.
    let moveset;
    if (h) {
      safe(() => h.setStarter(id, false));
      const ms = safe(() => h.starterMoveset?.slice(0), null);
      if (Array.isArray(ms) && ms.length) moveset = ms;
    }
    // Ab 2.6: versteckte Faehigkeit und Ei-Attacken ausprobieren und bewerten
    const name =
      safe(() => h.starterContainers.find(c => c?.species?.speciesId === id).species.getName(), null) ?? ap.memory?.names?.[id] ?? String(id);
    const run = ensureRun();
    if (abilityAttr & 4) {
      const d = trialDecide(`ha:${id}`);
      (run.trials ||= []).push({ key: `ha:${id}`, on: d.on });
      if (d.on) {
        abilityIndex = 2;
        log(`${name}: versteckte Faehigkeit (${d.why})`);
      }
    }
    if (h) {
      const egg = safe(() => eggMoveset(s, id, h), null);
      if (egg) {
        const d = trialDecide(`egg:${id}`);
        (run.trials ||= []).push({ key: `egg:${id}`, on: d.on });
        if (d.on) {
          moveset = egg.moveset;
          log(`${name}: Ei-Attacken ${egg.eggNames.join(", ")} (${d.why})`);
        }
      }
    }
    return {
      speciesId: id,
      // Eigene Shinies einsetzen (hoechste Variante): Shinies im Team erhoehen das Glueck
      shiny: !!(caught & 2n),
      variant: caught & 2n ? (caught & 64n ? 2 : caught & 32n ? 1 : 0) : 0,
      formIndex: 0,
      female,
      abilityIndex,
      passive: !!(sd.passiveAttr & 1 && sd.passiveAttr & 2),
      nature,
      moveset,
      pokerus: safe(() => h.pokerusSpeciesIds.includes(id), false),
      teraType: undefined,
      ivs: dex.ivs ?? [15, 15, 15, 15, 15, 15],
    };
  }


  // ---------------------------------------------------------------------------
  // Neuronales Netz fuer Kampfzuege (ab 2.0)
  //
  // Fuer jeden moeglichen Zug (Attacke auf Ziel, Wechsel) werden 40 Werte gebildet:
  // 18 zur Kampflage, 22 zum Zug selbst. Ein kleines Netz 40 -> 64 -> 32 -> 1 bewertet jeden Zug.
  // Phase 1 "abschauen": Der Regel-Bot spielt, das Netz lernt seine Wahl vorherzusagen und
  // zugleich, was die Zuege eingebracht haben. Phase 2 "selbst": Das Netz waehlt die Zuege.
  // Gewichte: netz.json, Zug-Speicher: netz-puffer.json (neben lerndaten.json).
  // ---------------------------------------------------------------------------
  const NET_FORMAT = 1;
  const NET_SIZES = [40, 64, 32, 1];
  const NET_CFG = {
    takeoverSamples: 3000, // so viele Zuege abschauen, bevor das Netz uebernehmen darf ...
    takeoverAgree: 0.8, // ... und so oft muss es gleich waehlen wie der Regel-Bot
    explore: 0.05, // Anteil bewusst ausprobierter Zuege in Phase 2
    gamma: 0.85, // wie stark spaetere Ereignisse der Welle einem Zug angerechnet werden
    margin: 0.3, // Abstand, um den der Regel-Zug in Phase 1 vorn liegen soll
    lr: 0.001,
    batch: 32,
    stepsPerWave: 24,
    bufferMax: 20000,
    bufferSave: 6000,
    fallbackRuns: 30, // so viele Netz-Runs, bevor verglichen wird ...
    fallbackRatio: 0.7, // ... faellt der Median darunter (Anteil vom Regel-Bot), zurueck in Phase 1
  };

  function mlpNew(sizes) {
    const layers = [];
    for (let l = 0; l < sizes.length - 1; l++) {
      const nin = sizes[l];
      const nout = sizes[l + 1];
      const W = new Float64Array(nin * nout);
      const sd = Math.sqrt(2 / nin) * (l === sizes.length - 2 ? 0.1 : 1);
      for (let i = 0; i < W.length; i++) W[i] = gauss() * sd;
      layers.push({ nin, nout, W, b: new Float64Array(nout) });
    }
    return layers;
  }

  function mlpForward(layers, x) {
    const acts = [x];
    let a = x;
    for (let l = 0; l < layers.length; l++) {
      const { nin, nout, W, b } = layers[l];
      const z = new Float64Array(nout);
      for (let o = 0; o < nout; o++) {
        let sum = b[o];
        const row = o * nin;
        for (let i = 0; i < nin; i++) sum += W[row + i] * a[i];
        z[o] = l < layers.length - 1 ? (sum > 0 ? sum : 0) : sum;
      }
      acts.push(z);
      a = z;
    }
    return { acts, out: a[0] };
  }

  function mlpBackward(layers, acts, dOut, grads) {
    let delta = new Float64Array([dOut]);
    for (let l = layers.length - 1; l >= 0; l--) {
      const { nin, nout, W } = layers[l];
      const a = acts[l];
      const g = grads[l];
      const prev = new Float64Array(nin);
      for (let o = 0; o < nout; o++) {
        const d = delta[o];
        if (d === 0) continue;
        const row = o * nin;
        g.b[o] += d;
        for (let i = 0; i < nin; i++) {
          g.W[row + i] += d * a[i];
          prev[i] += d * W[row + i];
        }
      }
      if (l > 0) for (let i = 0; i < nin; i++) if (a[i] <= 0) prev[i] = 0; // ReLU
      delta = prev;
    }
  }

  function zeroGrads(layers) {
    return layers.map(L => ({ W: new Float64Array(L.W.length), b: new Float64Array(L.b.length) }));
  }

  function adamStep(net, grads, scale) {
    const lr = NET_CFG.lr;
    const b1 = 0.9;
    const b2 = 0.999;
    net.adamT = (net.adamT ?? 0) + 1;
    const c1 = 1 - b1 ** net.adamT;
    const c2 = 1 - b2 ** net.adamT;
    if (!net.adam) net.adam = net.layers.map(L => ({ mW: new Float64Array(L.W.length), vW: new Float64Array(L.W.length), mb: new Float64Array(L.b.length), vb: new Float64Array(L.b.length) }));
    net.layers.forEach((L, l) => {
      const A = net.adam[l];
      const g = grads[l];
      const upd = (P, G, M, V) => {
        for (let i = 0; i < P.length; i++) {
          const gi = clamp(G[i] * scale, -5, 5);
          M[i] = b1 * M[i] + (1 - b1) * gi;
          V[i] = b2 * V[i] + (1 - b2) * gi * gi;
          P[i] -= (lr * (M[i] / c1)) / (Math.sqrt(V[i] / c2) + 1e-8);
        }
      };
      upd(L.W, g.W, A.mW, A.vW);
      upd(L.b, g.b, A.mb, A.vb);
    });
  }

  function freshNet() {
    return {
      format: NET_FORMAT,
      sizes: NET_SIZES,
      layers: mlpNew(NET_SIZES),
      mode: "abschauen", // oder "selbst"
      samples: 0, // gesehene Zuege insgesamt
      agree: 0, // gleitender Anteil: Netz waehlt wie der Regel-Bot
      syncVersion: 0,
      ruleWaves: [], // Wellen der letzten Runs, in denen der Regel-Bot spielte
      netWaves: [], // Wellen der letzten Runs, in denen das Netz spielte
      switches: [], // Wechsel zwischen den Phasen (Protokoll)
    };
  }

  function netToJson(net) {
    const r5 = v => Math.round(v * 1e5) / 1e5;
    return JSON.stringify({
      format: NET_FORMAT,
      sizes: net.sizes,
      layers: net.layers.map(L => ({ W: Array.from(L.W, r5), b: Array.from(L.b, r5) })),
      mode: net.mode,
      samples: net.samples,
      agree: Math.round(net.agree * 1000) / 1000,
      syncVersion: net.syncVersion,
      ruleWaves: net.ruleWaves,
      netWaves: net.netWaves,
      switches: net.switches,
      trainedSince: net.trainedSince ?? 0,
      // nur fuer das Zusammenfuehren in der App: was seit dem letzten Abgleich neu ist
      deltaSamples: net.deltaSamples ?? 0,
      newRuns: net.newRuns ?? [],
    });
  }

  function netFromJson(raw) {
    const o = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!o || o.format !== NET_FORMAT || JSON.stringify(o.sizes) !== JSON.stringify(NET_SIZES)) return null;
    const layers = o.layers.map((L, l) => ({ nin: NET_SIZES[l], nout: NET_SIZES[l + 1], W: Float64Array.from(L.W), b: Float64Array.from(L.b) }));
    return { ...freshNet(), ...o, layers, adam: null, adamT: 0, deltaSamples: 0, newRuns: [] };
  }

  const bridge = () => window.pokerogueDesktop?.autopilot;

  async function loadNet() {
    let net = null;
    try {
      // Aeltere App-Versionen kennen loadFile noch nicht: dann liegen die Gewichte im Browser-Speicher.
      const raw = bridge()?.loadFile ? await bridge().loadFile("netz.json") : localStorage.getItem("pokerogueDesktopAutopilotNet");
      if (raw) net = netFromJson(raw);
    } catch (e) {
      log(`Netz nicht lesbar, starte neu: ${e.message}`, "warn");
    }
    ap.net = net ?? freshNet();
    ap.buffer = [];
    try {
      const raw = bridge()?.loadFile ? await bridge().loadFile("netz-puffer.json") : null;
      const arr = raw ? JSON.parse(raw) : [];
      if (Array.isArray(arr)) ap.buffer = arr.filter(x => Array.isArray(x?.X));
    } catch {}
    log(`Netz geladen: Phase ${ap.net.mode}, ${ap.net.samples} Zuege gesehen, Uebereinstimmung ${(ap.net.agree * 100).toFixed(0)} %, Speicher ${ap.buffer.length}`);
  }

  /**
   * Gewichte speichern. Im Trainingsmodus mit mehreren Fenstern fuehrt die App die Netze
   * zusammen (Mittelwert) und gibt das gemeinsame Netz zurueck.
   */
  async function saveNet({ withBuffer = false } = {}) {
    if (!ap.net) return;
    const net = ap.net;
    const raw = netToJson(net);
    try {
      if (bridge()?.syncNet) {
        const merged = await bridge().syncNet(raw);
        if (merged) {
          const m = netFromJson(merged);
          if (m) {
            // Adam-Zustand behalten, Gewichte und Zaehler vom gemeinsamen Netz uebernehmen
            net.layers.forEach((L, l) => {
              L.W.set(m.layers[l].W);
              L.b.set(m.layers[l].b);
            });
            for (const k of ["mode", "samples", "agree", "syncVersion", "ruleWaves", "netWaves", "switches"]) net[k] = m[k];
            net.deltaSamples = 0;
            net.newRuns = [];
          }
        }
      } else {
        localStorage.setItem("pokerogueDesktopAutopilotNet", raw);
      }
      if (withBuffer && bridge()?.saveFile) {
        const r2 = v => Math.round(v * 100) / 100;
        const keep = ap.buffer.slice(-NET_CFG.bufferSave).map(e => ({ ...e, X: e.X.map(x => Array.from(x, r2)) }));
        await bridge().saveFile("netz-puffer.json", JSON.stringify(keep));
      }
    } catch (e) {
      log(`Netz konnte nicht gespeichert werden: ${e.message}`, "warn");
    }
  }

  const c2 = v => clamp(Number.isFinite(v) ? v : 0, -2, 2);

  /** 18 Werte zur Kampflage (gleich fuer alle Zuege dieser Runde). */
  function stateFeatures(s, me, foes, battle) {
    const foe = foes[0];
    const bench = benchCandidates(s);
    const myMatch = matchup(me, foes);
    let bestBench = -2;
    for (const c of bench) bestBench = Math.max(bestBench, matchup(c.p, foes));
    return [
      me.getHpRatio(),
      me.level / 100,
      c2((me.level - foe.level) / 20),
      foes.some(f => safe(() => f.isBoss(), false)) ? 1 : 0,
      battle.battleType === BattleType.TRAINER ? 1 : 0,
      battle.double ? 1 : 0,
      battle.waveIndex / MAX_WAVE,
      Math.min(battle.turn, 10) / 10,
      c2(threatFromAll(me, foes)),
      foes.some(f => !movesFirst(me, f, { priority: 0 })) ? 1 : 0,
      bench.length / 5,
      me.status ? 1 : 0,
      safe(() => me.getStatStage(Stat.ATK), 0) / 6,
      safe(() => me.getStatStage(Stat.SPATK), 0) / 6,
      safe(() => me.getStatStage(Stat.SPD), 0) / 6,
      me === safe(() => carryOf(s), null) ? 1 : 0,
      bench.length ? c2(bestBench - myMatch) : 0,
      c2(myMatch),
    ];
  }

  function inflictsStatus(me, move, target) {
    if (move.category !== MoveCategory.STATUS || !target) return 0;
    const attr = safe(() => move.getAttrs("StatusEffectAttr").find(a => !a.selfTarget), null);
    if (!attr || target.status) return 0;
    return safe(() => target.canSetStatus(attr.effect, true, false, me), false) ? 1 : 0;
  }

  /**
   * Zuege, die in dieser Lage nichts bewirken, bekommt das Netz gar nicht erst angeboten.
   * Sonst kann es sich festspielen: z. B. Statuswerte immer weiter erhoehen, waehrend ein harmloser
   * Gegner auch nichts tut (Endlos-Kampf, so geschehen in 2.0.1).
   */
  function pointlessMove(me, move, foes) {
    if (move.category !== MoveCategory.STATUS) return false;
    const boost = selfBoostMove(move);
    if (boost) {
      const stats = boost.stats?.length ? boost.stats : [];
      return !stats.length || stats.every(st => safe(() => me.getStatStage(st), 0) >= 4);
    }
    if (hasAttr(move, "HealAttr")) return me.getHpRatio() >= 0.9;
    // Statusproblem zufuegen: nur, wenn mindestens ein Gegner es noch bekommen kann
    if (safe(() => move.getAttrs("StatusEffectAttr").some(a => !a.selfTarget), false)) return !foes.some(f => inflictsStatus(me, move, f));
    return true; // sonstige Statusattacken (Heuler, Silberblick ...) waehlt auch der Regel-Bot nie
  }

  /** Alle moeglichen Zuege mit ihren 22 Aktions-Werten. */
  function netCandidates(s, me, foes, ally, moves) {
    const out = [];
    for (const m of moves) {
      const move = m.move;
      if (pointlessMove(me, move, foes)) continue;
      const targets = isSpread(move) || move.category === MoveCategory.STATUS && selfBoostMove(move) ? [foes[0]] : foes;
      for (const t of targets) {
        const r = moveScore(me, move, t, foes, ally);
        const pp = safe(() => 1 - m.pm.ppUsed / Math.max(1, m.pm.getMovePp()), 1);
        const healMove = move.category === MoveCategory.STATUS && hasAttr(move, "HealAttr") ? 1 : 0;
        const self = selfBoostMove(move) || healMove;
        out.push({
          cmd: { command: Command.FIGHT, cursor: m.index, target: self ? me.getBattlerIndex() : t.getBattlerIndex() },
          label: `${moveName(move)}${foes.length > 1 && !self ? ` -> ${pname(t)}` : ""}`,
          a: [
            1, 0,
            c2(Math.max(-1, r.score)), r.ko ? 1 : 0, movesFirst(me, t, move) ? 1 : 0, accuracyOf(move),
            move.category === MoveCategory.PHYSICAL ? 1 : 0, move.category === MoveCategory.SPECIAL ? 1 : 0, move.category === MoveCategory.STATUS ? 1 : 0,
            selfBoostMove(move) ? 1 : 0, healMove, inflictsStatus(me, move, t),
            t.getHpRatio(), safe(() => t.isBoss(), false) ? 1 : 0, pp, isSpread(move) ? 1 : 0, t.status ? 1 : 0,
            0, 0, 0, 0, 0,
          ],
        });
      }
    }
    if (!safe(() => me.isTrapped([]), false)) {
      const carryMon = safe(() => carryOf(s), null);
      for (const c of benchCandidates(s)) {
        out.push({
          cmd: { command: Command.POKEMON, cursor: c.i },
          label: `Wechsel zu ${pname(c.p)}`,
          a: [
            0, 1,
            0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
            c2(matchup(c.p, foes)), c2(threatFromAll(c.p, foes)), c.p.getHpRatio(), c2((c.p.level - me.level) / 20), c.p === carryMon ? 1 : 0,
          ],
        });
      }
    }
    return out;
  }

  function sameCmd(a, b) {
    if (a.command !== b.command || a.cursor !== b.cursor) return false;
    if (a.command !== Command.FIGHT || a.target === undefined || b.target === undefined) return true;
    return a.target === b.target;
  }

  /** Spielstand-Bilanz der Welle: eigene KP zaehlen positiv, gegnerische negativ. */
  function battleSnap(s) {
    const frac = p => (p && !p.isFainted() ? p.getHpRatio() : 0);
    const mine = safe(() => s.getPlayerParty().reduce((a, p) => a + frac(p) * 1.2 + (p.isFainted() ? 0 : 0.5), 0), 0);
    const foes = safe(() => s.getEnemyParty().reduce((a, p) => a + frac(p) + (p.isFainted() ? 0 : 0.3), 0), 0);
    return { mine, foes };
  }

  /**
   * Entscheidet einen Kampfzug: Phase 1 nimmt den Zug des Regel-Bots, Phase 2 den bestbewerteten
   * Zug des Netzes. In beiden Phasen wird der Zug fuer das Lernen gemerkt.
   */
  function netChoose(s, phase, ruleCmd, ctx) {
    const net = ap.net;
    if (!net || ap.netOff) return ruleCmd;
    if (ruleCmd.command === Command.BALL || ruleCmd.fixed) return ruleCmd; // Fangen und Training bleiben Regeln
    if (ruleCmd.emergency) return ruleCmd; // Notwechsel vor sicherem K.O. (ab 2.5)
    const { me, foes, ally, moves, battle } = ctx;
    if (!foes.length || !moves.length) return ruleCmd;
    // Notbremse: dauert ein Kampf ungewoehnlich lange, spielt der Regel-Bot ihn zu Ende
    if (battle.turn > 25) {
      if (ap.netLongFightWave !== battle.waveIndex) {
        ap.netLongFightWave = battle.waveIndex;
        log(`W${battle.waveIndex}: Kampf dauert ueber 25 Runden, Regel-Bot uebernimmt bis zum Wellenende`, "warn");
      }
      return ruleCmd;
    }
    let cands;
    let state;
    try {
      cands = netCandidates(s, me, foes, ally, moves);
      // Im Doppelkampf nicht beide Plaetze zum selben Pokemon wechseln lassen
      const taken = ap.netSwitchTaken;
      if (taken && taken.key === `${battle.waveIndex}:${battle.turn}`) {
        cands = cands.filter(c => !(c.cmd.command === Command.POKEMON && c.cmd.cursor === taken.cursor));
      }
      if (cands.length < 2) return ruleCmd;
      state = stateFeatures(s, me, foes, battle);
    } catch (e) {
      log(`Netz: Merkmale nicht berechenbar (${e.message})`, "warn");
      return ruleCmd;
    }
    const ruleIdx = cands.findIndex(c => sameCmd(c.cmd, ruleCmd));
    if (ruleIdx < 0) return ruleCmd;
    const X = cands.map(c => Float64Array.from([...state, ...c.a]));
    const q = X.map(x => mlpForward(net.layers, x).out);
    let best = 0;
    for (let i = 1; i < q.length; i++) if (q[i] > q[best]) best = i;
    net.agree = net.agree * 0.995 + (best === ruleIdx ? 0.005 : 0);
    net.samples++;
    net.deltaSamples = (net.deltaSamples ?? 0) + 1;

    let chosen = ruleIdx;
    if (net.mode === "selbst") {
      chosen = best;
      if (rnd() < NET_CFG.explore) {
        // Ausprobieren: zufaellig unter den drei besten
        const order = q.map((v, i) => i).sort((a, b) => q[b] - q[a]).slice(0, 3);
        chosen = order[Math.floor(rnd() * order.length)];
      }
      if (chosen !== ruleIdx) log(`W${battle.waveIndex} T${battle.turn} Netz: ${cands[chosen].label} (${q[chosen].toFixed(2)}) statt Regel ${cands[ruleIdx].label} (${q[ruleIdx].toFixed(2)})`);
      ap.runNetDecisions = (ap.runNetDecisions ?? 0) + 1;
    } else if (net.samples >= NET_CFG.takeoverSamples && net.agree >= NET_CFG.takeoverAgree && !ap.run?.netMode) {
      // Uebernahme erst beim naechsten Run, damit Runs sauber verglichen werden koennen
      ap.netTakeoverPending = true;
    }

    const traj = netTraj(s);
    traj.steps.push({ X, rule: ruleIdx, chosen, snap: battleSnap(s) });
    const c = cands[chosen];
    if (c.cmd.command === Command.POKEMON) ap.netSwitchTaken = { key: `${battle.waveIndex}:${battle.turn}`, cursor: c.cmd.cursor };
    return { ...c.cmd, why: `${c.label}${net.mode === "selbst" ? " [Netz]" : ""}` };
  }

  function netTraj(s) {
    const wave = safe(() => s.currentBattle.waveIndex, 0);
    if (!ap.traj || ap.traj.wave !== wave) {
      if (ap.traj) netFinishWave(ap.traj, { cleared: true });
      ap.traj = { wave, steps: [] };
    }
    return ap.traj;
  }

  /** Welle zu Ende: Belohnungen verteilen, Zuege in den Speicher, kurz trainieren. */
  function netFinishWave(traj, { cleared = false, lost = false } = {}) {
    if (!traj || !traj.steps.length || !ap.net) return;
    const s = scene();
    const steps = traj.steps;
    const end = battleSnap(s);
    const r = [];
    for (let k = 0; k < steps.length; k++) {
      const a = steps[k].snap;
      let b;
      if (k + 1 < steps.length) b = steps[k + 1].snap;
      else b = { mine: lost ? 0 : end.mine, foes: 0 };
      // Bei einer neuen Welle sind schon die naechsten Gegner da: Gegnerseite dann als besiegt werten
      if (k + 1 === steps.length && !cleared && !lost) b = { mine: end.mine, foes: a.foes };
      let rew = (b.mine - a.mine) - (b.foes - a.foes);
      if (k + 1 === steps.length) rew += cleared ? 1 : lost ? -5 : 0;
      r.push(rew);
    }
    let G = 0;
    for (let k = steps.length - 1; k >= 0; k--) {
      G = r[k] + NET_CFG.gamma * G;
      ap.buffer.push({ X: steps[k].X, rule: steps[k].rule, chosen: steps[k].chosen, G: Math.round(G * 1000) / 1000 });
    }
    if (ap.buffer.length > NET_CFG.bufferMax) ap.buffer.splice(0, ap.buffer.length - NET_CFG.bufferMax);
    traj.steps = [];
    netTrain(NET_CFG.stepsPerWave);
  }

  /** Einige Lernschritte auf zufaelligen Zuegen aus dem Speicher. */
  function netTrain(steps) {
    const net = ap.net;
    const buf = ap.buffer;
    if (!net || buf.length < NET_CFG.batch) return;
    const wImit = net.mode === "abschauen" ? 1 : 0.3;
    let loss = 0;
    for (let st = 0; st < steps; st++) {
      const grads = zeroGrads(net.layers);
      for (let b = 0; b < NET_CFG.batch; b++) {
        const e = buf[Math.floor(rnd() * buf.length)];
        const passes = e.X.map(x => mlpForward(net.layers, x instanceof Float64Array ? x : Float64Array.from(x)));
        const q = passes.map(p => p.out);
        const d = new Float64Array(q.length);
        // Wert-Lernen: Bewertung des gespielten Zuges soll zum Ertrag passen (Huber)
        const diff = q[e.chosen] - e.G;
        d[e.chosen] += clamp(diff, -1, 1);
        loss += Math.min(diff * diff, Math.abs(diff));
        // Abschauen: Regel-Zug soll um "margin" vor allen anderen liegen
        let top = -Infinity;
        let topI = e.rule;
        for (let i = 0; i < q.length; i++) {
          const v = q[i] + (i === e.rule ? 0 : NET_CFG.margin);
          if (v > top) {
            top = v;
            topI = i;
          }
        }
        if (topI !== e.rule) {
          d[topI] += wImit;
          d[e.rule] -= wImit;
        }
        for (let i = 0; i < q.length; i++) if (d[i] !== 0) mlpBackward(net.layers, passes[i].acts, d[i], grads);
      }
      adamStep(net, grads, 1 / NET_CFG.batch);
    }
    net.trainedSince = (net.trainedSince ?? 0) + steps;
    net.lastLoss = loss / (steps * NET_CFG.batch);
  }

  /** Run zu Ende: Ergebnis der Phase verbuchen, ggf. Phase wechseln, speichern. */
  function netFinishRun(wave, lost) {
    const net = ap.net;
    if (!net) return;
    if (ap.traj) netFinishWave(ap.traj, { lost });
    ap.traj = null;
    const list = ap.run?.netMode ? net.netWaves : net.ruleWaves;
    list.push(wave);
    if (list.length > 60) list.splice(0, list.length - 60);
    (net.newRuns ||= []).push({ wave, net: !!ap.run?.netMode });
    const median = a => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : 0);
    if (net.mode === "selbst" && net.netWaves.length >= NET_CFG.fallbackRuns) {
      const mNet = median(net.netWaves.slice(-NET_CFG.fallbackRuns));
      const mRule = median(net.ruleWaves.slice(-NET_CFG.fallbackRuns));
      if (mRule > 0 && mNet < mRule * NET_CFG.fallbackRatio) {
        net.mode = "abschauen";
        net.agree = 0;
        net.netWaves = [];
        net.switches.push({ date: new Date().toISOString(), to: "abschauen", mNet, mRule });
        log(`Netz faellt zurueck in Phase 1: Median Welle ${mNet} gegenueber Regel-Bot ${mRule}`, "warn");
      }
    }
    if (net.mode === "abschauen" && ap.netTakeoverPending) {
      net.mode = "selbst";
      net.switches.push({ date: new Date().toISOString(), to: "selbst", samples: net.samples, agree: net.agree });
      log(`Netz uebernimmt die Kampfzuege (Uebereinstimmung ${(net.agree * 100).toFixed(0)} % nach ${net.samples} Zuegen)`);
    }
    ap.netTakeoverPending = false;
    netTrain(NET_CFG.stepsPerWave * 4);
    saveNet({ withBuffer: true });
  }

  function netStatus() {
    const n = ap.net;
    if (!n) return "Netz: nicht geladen";
    const phase = n.mode === "selbst" ? "spielt selbst" : `schaut ab (${Math.min(n.samples, NET_CFG.takeoverSamples)}/${NET_CFG.takeoverSamples})`;
    return `Netz: ${phase}, Uebereinstimmung ${(n.agree * 100).toFixed(0)} %`;
  }

  // ---------------------------------------------------------------------------
  // Hauptschleife
  // ---------------------------------------------------------------------------
  function stateKey(s, phase, h) {
    return `${phase?.phaseName}|${s.ui.mode}|${handlerName(h)}|${h?.awaitingActionInput ? 1 : 0}|${safe(() => s.currentBattle.waveIndex, 0)}|${safe(() => s.currentBattle.turn, 0)}`;
  }

  function tick() {
    if (!ap.running) return;
    const s = scene();
    if (!s?.ui || !s.phaseManager) return;
    const now = Date.now();
    const phase = phaseOf(s);
    const h = s.ui.getHandler();
    const key = stateKey(s, phase, h);
    if (key !== ap.lastKey) {
      ap.lastKey = key;
      ap.lastChange = now;
      ap.nudged = false;
      ap.stuckCount = 0;
    }
    if (now - (ap.lastFastCheck ?? 0) > 3000) {
      ap.lastFastCheck = now;
      safe(() => applyFastMode());
    }
    if (now < ap.busyUntil) return;
    trackProgress(s, phase);
    try {
      const acted = act(s, phase, h);
      if (acted) {
        if (ap.lastActionKey === key) ap.sameActionCount++;
        else ap.sameActionCount = 0;
        ap.lastActionKey = key;
        // Ab 2.7: In der Ei-Maschine wiederholen sich die Tasten absichtlich (Animationen ueberspringen). Ein
        // zusaetzliches "Zurueck" der Wachfunktion leert dort die Menue-Kette, das Spiel haengt dann am Titel.
        const inGacha = handlerName(h) === "EggGachaUiHandler" || (ap.gachaClosingAt && now - ap.gachaClosingAt < 8000);
        if (inGacha) ap.sameActionCount = 0;
        if (ap.sameActionCount > 40 && now - ap.lastChange > 4000) {
          ap.stuckCount = (ap.stuckCount ?? 0) + 1;
          log(`Haengt fest bei ${key}, versuche Abbrechen`, "warn");
          safe(() => press(h, Button.CANCEL));
          ap.sameActionCount = 0;
          wait(1500);
          if (ap.stuckCount >= 3) return recover(`haengt bei ${key}`);
        }
      } else if (now - ap.lastChange > 25000 && !ap.nudged) {
        log(`Keine Aenderung seit 25 s (${key}), druecke Bestaetigen`, "warn");
        ap.nudged = true;
        safe(() => press(h, Button.ACTION));
      }
      if (now - ap.lastChange > 75000 || (ap.pageErrorAt > ap.lastChange && now - ap.lastChange > 20000)) {
        return recover(ap.pageErrorAt > ap.lastChange ? "Spielfehler" : `keine Aenderung seit 75 s (${key})`);
      }
    } catch (e) {
      ap.stats.errors++;
      log(`Fehler: ${e.message} bei ${key}`, "error");
      console.error(e);
      wait(1000);
    }
    if (ap.memoryDirty && now - (ap.lastSave ?? 0) > 60000) {
      ap.lastSave = now;
      saveMemory();
    }
    updateOverlay();
  }

  /**
   * Notfall: Das Spiel haengt (z. B. nach einem Fehler im Spiel selbst). PokeRogue speichert zu
   * Beginn jeder Welle, also Seite neu laden und den Run mit "Weiter" fortsetzen.
   */
  function recover(reason) {
    const recent = (ap.recoveries = (ap.recoveries ?? []).filter(t => Date.now() - t < 15 * 60000));
    if (recent.length >= 4) {
      ap.stop(`Spiel haengt wiederholt (${reason}). Bitte neu laden (Strg+R).`);
      return false;
    }
    log(`Spiel haengt (${reason}), lade neu und setze den Run fort`, "warn");
    ap.running = false;
    if (ap.timer) clearInterval(ap.timer);
    try {
      sessionStorage.setItem("pokerogueAutopilotResume", JSON.stringify([...recent, Date.now()]));
    } catch {}
    Promise.allSettled([saveMemory(), saveNet({ withBuffer: true })]).finally(() => location.reload());
    return true;
  }

  function onPageError(ev) {
    const stack = String(ev?.error?.stack ?? ev?.reason?.stack ?? ev?.message ?? "");
    if (stack.includes("autopilot")) return;
    ap.pageErrorAt = Date.now();
    if (ap.running) log(`Fehler im Spiel: ${stack.split("\n")[0].slice(0, 120)}`, "warn");
  }
  window.addEventListener("error", onPageError);
  window.addEventListener("unhandledrejection", onPageError);

  function trackProgress(s, phase) {
    const wave = safe(() => s.currentBattle.waveIndex, 0);
    if (wave && wave !== ap.lastWave) {
      ap.lastWave = wave;
      if (ap.traj && ap.traj.wave !== wave) {
        safe(() => netFinishWave(ap.traj, { cleared: true }));
        ap.traj = null;
      }
      if (wave % 10 === 0) saveNet();
      const run = ensureRun();
      run.wave = wave;
      const biome = safe(() => s.arena.biomeId, null);
      if (biome !== null && String(run.biomes.at(-1)).split("@")[0] !== String(biome)) run.biomes.push(`${biome}@${wave}`);
      safe(() => noteBiomeName(biome));
      safe(() => noteEvilTeam(s, run));
      if (!run.starters.length) run.starters = s.getPlayerParty().map(p => safe(() => p.species.getRootSpeciesId?.() ?? p.species.speciesId, 0));
      safe(() => reviewCarry(s, wave), null);
      ap.memory.currentRun = run;
      ap.memoryDirty = true;
    }
    const st = ap.run?.carryStats;
    if (st && wave && st.lastFaint !== wave) {
      const c = safe(() => carryOf(s), null);
      if (c && c.hp <= 0) {
        st.lastFaint = wave;
        st.faints.push(wave);
      }
    }
    const name = phase?.phaseName;
    if (name === "GameOverPhase" && ap.lastGameOverPhase !== phase) {
      ap.lastGameOverPhase = phase;
      const won = !!phase.isVictory;
      finishRun(won);
      if (won && ap.stopOnWin !== false) {
        setTimeout(() => ap.stop("Welle 200 geschafft!"), 0);
      }
    }
  }

  function act(s, phase, h) {
    const name = phase?.phaseName ?? "";
    const hn = handlerName(h);

    switch (hn) {
      case "TitleUiHandler":
        return handleTitle(s, phase, h);
      case "CommandUiHandler":
      case "FightUiHandler":
        if (name === "CommandPhase") return handleCommand(s, phase, h);
        return false;
      case "TargetSelectUiHandler":
        return handleTarget(s, phase, h);
      case "ModifierSelectUiHandler":
        return name === "SelectModifierPhase" ? handleModifierSelect(s, phase, h) : false;
      case "PartyUiHandler":
        return handleParty(s, phase, h);
      case "SummaryUiHandler":
        return handleSummary(s, phase, h);
      case "ConfirmUiHandler":
        return handleConfirm(s, phase, h);
      case "OptionSelectUiHandler":
        return handleOptionSelect(s, phase, h);
      case "StarterSelectUiHandler":
        return handleStarterSelect(s, phase, h);
      case "SaveSlotSelectUiHandler":
        return handleSaveSlot(s, phase, h);
      case "MysteryEncounterUiHandler":
        return handleMysteryEncounter(s, phase, h);
      case "EggGachaUiHandler":
        return handleEggGacha(s, phase, h);
      case "EggSummaryUiHandler":
      case "RunInfoUiHandler":
      case "GameStatsUiHandler":
      case "AchvsUiHandler":
      case "PokedexPageUiHandler":
      case "PokedexUiHandler":
      case "MenuUiHandler":
        press(h, Button.CANCEL);
        wait(500);
        return true;
      case "BallUiHandler":
        press(h, Button.CANCEL);
        return true;
      default:
        if (h?.awaitingActionInput) {
          press(h, Button.ACTION);
          wait(120);
          return true;
        }
        // Ei-Schluepfen und aehnliche Szenen ohne awaiting-Flag
        if (hn === "EggHatchSceneUiHandler" && Date.now() - ap.lastChange > 1500) {
          press(h, Button.ACTION);
          wait(600);
          return true;
        }
        return false;
    }
  }

  function handleTitle(s, phase, h) {
    if (h.blockInput) return false;
    const opts = h.options ?? [];
    if (!opts.length || Date.now() - ap.lastChange < ms(1200)) return false;
    // Reihenfolge: [Weiter], Neues Spiel, Laden, Run-Verlauf, Menue
    const hasContinue = opts.length >= 5;
    if (hasContinue) {
      log("Setze gespeicherten Run fort");
      ensureRun();
    } else {
      // Vor jedem neuen Run: Gutscheine in der Shiny-Ei-Maschine einloesen
      if (wantEggGacha(s)) {
        ap.gachaOpenedAt = Date.now();
        log(`Ei-Maschine (Shiny): ${voucherSummary(s)}`);
        s.ui.setOverlayMode(UiMode.EGG_GACHA);
        wait(1500);
        return true;
      }
      log("Starte neuen Classic-Run");
      newRun("neu");
    }
    selectOption(h, 0);
    wait(1000);
    return true;
  }

  // ---------------------------------------------------------------------------
  // Eier: Gutscheine in der Shiny-Maschine einloesen (Ziel: alle Shinies sammeln)
  // ---------------------------------------------------------------------------
  // Auswahl in der Maschine (cursor): 0 = 1 Gutschein/1 Ei, 1 = 10 Gutscheine/10 Eier,
  // 2 = Plus/5 Eier, 3 = Premium/10 Eier, 4 = Gold/25 Eier. VoucherType: REGULAR 0, PLUS 1, PREMIUM 2, GOLDEN 3
  const GACHA_CHOICES = [
    { cursor: 4, voucher: 3, need: 1, eggs: 25 },
    { cursor: 3, voucher: 2, need: 1, eggs: 10 },
    { cursor: 2, voucher: 1, need: 1, eggs: 5 },
    { cursor: 1, voucher: 0, need: 10, eggs: 10 },
    { cursor: 0, voucher: 0, need: 1, eggs: 1 },
  ];
  const GACHA_SHINY = 2;
  const MAX_EGGS = 99;

  function gachaChoice(s) {
    const gd = s.gameData;
    const eggs = safe(() => gd.eggs.length, MAX_EGGS);
    return GACHA_CHOICES.find(c => (gd.voucherCounts?.[c.voucher] ?? 0) >= c.need && eggs + c.eggs <= MAX_EGGS) ?? null;
  }

  function voucherSummary(s) {
    const v = s.gameData.voucherCounts ?? [];
    return `Gutscheine ${v[0] ?? 0}/${v[1] ?? 0}/${v[2] ?? 0}/${v[3] ?? 0} (normal/Plus/Premium/Gold), Eier ${safe(() => s.gameData.eggs.length, "?")}`;
  }

  function wantEggGacha(s) {
    if (ap.eggGacha === false) return false;
    if (ap.gachaDoneAt && Date.now() - ap.gachaDoneAt < 60_000) return false; // nicht in einer Schleife oeffnen
    return !!gachaChoice(s);
  }

  function handleEggGacha(s, phase, h) {
    if (Date.now() - ap.lastChange < ms(400)) return false;
    // Animationen und Zusammenfassung ueberspringen
    if (h.transitioning) {
      press(h, Button.ACTION);
      wait(300);
      return true;
    }
    if (safe(() => h.eggGachaSummaryContainer.visible, false)) {
      if (!h.summaryFinished) return false;
      press(h, Button.ACTION);
      wait(500);
      return true;
    }
    const choice = gachaChoice(s);
    // Nur einloesen, wenn die Maschine fuer diesen Titelbildschirm geoeffnet wurde (nicht mitten im Run)
    if (!choice || !ap.gachaOpenedAt || Date.now() - ap.gachaOpenedAt > 10 * 60_000) {
      // Nur einmal schliessen: Ein zweites "Zurueck" waehrend der Ausblendung leert die Menue-Kette
      // und das Spiel bleibt am Titelbildschirm ohne Auswahl haengen.
      if (ap.gachaClosingAt && Date.now() - ap.gachaClosingAt < 6000) return false;
      ap.gachaClosingAt = Date.now();
      ap.gachaDoneAt = Date.now();
      ap.gachaOpenedAt = 0;
      log(`Ei-Maschine fertig: ${voucherSummary(s)}`);
      press(h, Button.CANCEL);
      wait(800);
      return true;
    }
    if (h.gachaCursor !== GACHA_SHINY) {
      safe(() => h.setGachaCursor(GACHA_SHINY));
      wait(500);
      return true;
    }
    if (h.cursor !== choice.cursor) h.setCursor(choice.cursor);
    log(`Ei-Maschine: ${choice.eggs} Ei(er) aus der Shiny-Maschine`);
    const m = ap.memory;
    if (m) {
      m.eggsPulled = (m.eggsPulled ?? 0) + choice.eggs;
      ap.memoryDirty = true;
    }
    press(h, Button.ACTION);
    wait(1500);
    return true;
  }

  /** Erstes Bonbon-Ei: Pokemon-Menue (Schritt 1) und Bonbon-Menue (Schritt 2) der Starterauswahl. */
  function handleCandyMenu(s, h) {
    const flow = ap.candyFlow;
    const opts = h.options ?? [];
    const fail = why => {
      log(`Bonbon-Ei ueber das Menue nicht moeglich (${why})`, "warn");
      ap.candyFlow = null;
      ap.candyFlowFailed = true;
      const cancel = opts.at(-1);
      if (cancel?.handler) cancel.handler();
      else press(h, Button.CANCEL);
      wait(600);
      return true;
    };
    if (Date.now() - flow.at > 20000) return fail("Zeitlimit");
    if (flow.step === 1) {
      // Vorletzte Option im Pokemon-Menue ist "Bonbons verwenden", die letzte "Abbrechen"
      const useCandies = opts.at(-2);
      if (opts.length < 3 || !useCandies?.handler) return fail("Menue unerwartet");
      flow.step = 2;
      useCandies.handler();
      wait(600);
      return true;
    }
    if (flow.step === 2) {
      // Bonbon-Menue: ... "xN Ei kaufen", "Abbrechen". Alle Kaufoptionen beginnen mit "×".
      const egg = opts.at(-2);
      if (!egg?.handler || !String(egg.label ?? "").startsWith("×")) return fail("Bonbon-Menue unerwartet");
      const gd = s.gameData;
      const ok = egg.handler();
      ap.candyFlow = null;
      if (ok && gd.eggs.length > flow.eggsBefore) {
        ap.EggClass = gd.eggs.at(-1).constructor;
        ap.memory.candy.eggs++;
        ap.memoryDirty = true;
        log(`Bonbons: erstes Ei ueber das Menue gekauft (${flow.id}), weitere folgen direkt`);
        ap.candyRetry = true;
      } else {
        ap.candyFlowFailed = true;
        log("Bonbon-Ei: Kauf ueber das Menue hat nicht geklappt", "warn");
      }
      wait(600);
      return true;
    }
    return fail("unbekannter Schritt");
  }

  function handleOptionSelect(s, phase, h) {
    if (h.blockInput || Date.now() - ap.lastChange < ms(500)) return false;
    const opts = h.options ?? [];
    if (!opts.length) return false;
    if (ap.candyFlow && ap.candyFlow.step >= 1) return handleCandyMenu(s, h);
    const name = phase?.phaseName;
    let idx = 0;
    if (name === "TitlePhase") idx = 0; // Classic
    else if (name === "SelectBiomePhase") idx = chooseBiome(s, opts);
    else if (name === "AttemptCapturePhase") idx = captureChoice(s, phase, opts); // Team voll: tauschen, wenn es sich lohnt
    // Team voll nach einem Mystery Encounter (Zusammenfassung / Pokedex / Ja / Nein): nicht behalten.
    // Sonst landet der Bot in einer Schleife aus Zusammenfassung -> Team voll -> Zusammenfassung.
    // Nicht verwechseln mit der Item-Auswahl eines Ereignisses (z. B. GTS "Tausche ein Item": 3 Items + Abbrechen),
    // dort waere die 4. Option "Abbrechen" und der Bot landete in einer Schleife (2.1.0, Welle 22).
    else if (/MysteryEncounter/.test(name ?? "") && opts.length === 4 && s.getPlayerParty().length >= 6 && !isItemChoice(s, opts)) idx = 3;
    else idx = Math.max(0, opts.findIndex(o => o.selectable !== false));
    selectOption(h, idx);
    wait(400);
    return true;
  }

  /** Ereignis-Untermenue mit Items des Teams (Labels = Item-Namen), letzte Option ist "Abbrechen". */
  function isItemChoice(s, opts) {
    const names = new Set();
    for (const p of s.getPlayerParty()) for (const m of safe(() => p.getHeldItems(), [])) names.add(safe(() => m.type.name, ""));
    return opts.slice(0, -1).some(o => names.has(String(o.label ?? "")));
  }

  /** Biom-ID zu einem Menuetext: deutsche Namen stehen in BIOMES, andere Sprachen lernt der Bot nach der Wahl. */
  function biomeIdOf(label) {
    const known = ap.memory?.biomeNames?.[label];
    if (known !== undefined) return known;
    return Number(Object.keys(BIOMES).find(id => BIOMES[id][0] === label) ?? -1);
  }

  function noteBiomeName(biome) {
    if (ap.chosenBiome && biomeIdOf(ap.chosenBiome) < 0) (ap.memory.biomeNames ||= {})[ap.chosenBiome] = biome;
    ap.chosenBiome = null;
  }

  /** Mit Karte: das Biom mit den passendsten Arten gegen offene Bosse, samt Erfahrung und Aussicht auf die Wege danach. */
  function chooseBiome(s, opts) {
    const wave = safe(() => s.currentBattle.waveIndex, 0);
    const rater = biomeRater(s);
    let best = 0;
    let bestV = -Infinity;
    const rated = opts.map((o, i) => {
      const id = biomeIdOf(String(o.label));
      const v = rater.score(id, wave + 1) + 0.75 * rater.ahead(id, wave + 10, true) + rnd();
      if (v > bestV) {
        bestV = v;
        best = i;
      }
      return `${o.label} ${v.toFixed(1)}`;
    });
    ap.chosenBiome = String(opts[best].label);
    log(`Biomwahl: ${ap.chosenBiome} (${rated.join(", ")}), Luecken: ${gapText(rater.gaps.filter(g => g.wave > wave))}`);
    return best;
  }

  /**
   * Ab 2.4: freier Wechsel zu Beginn eines wilden Kampfes (Frage "Moechtest du wechseln?"). Gewechselt wird nur,
   * wenn es zaehlt: gegen Bosse, wenn der Gegner unser Pokemon stark bedroht oder unsere Attacken kaum wirken,
   * und nur zu einem Pokemon, das deutlich besser steht. Sonst bleibt der Hauptträger drin (Erfahrung).
   */
  function decideFreeSwitch(s, phase) {
    ap.freeSwitch = null;
    const battle = s.currentBattle;
    if (battle.double) return false;
    ap.worstCaseThreat = true;
    try {
      return freeSwitchChoice(s, phase, battle);
    } finally {
      ap.worstCaseThreat = false;
    }
  }

  function freeSwitchChoice(s, phase, battle) {
    const fieldIndex = safe(() => phase.fieldIndex, 0);
    const me = s.getPlayerField()[fieldIndex];
    const foes = s.getEnemyField().filter(p => p?.isActive(true));
    if (!me || !foes.length) return false;
    const boss = foes.some(f => safe(() => f.isBoss(), false));
    const danger = threatFromAll(me, foes);
    const myMatch = matchup(me, foes);
    let myBest = 0;
    for (const { move } of usableMoves(me)) for (const f of foes) myBest = Math.max(myBest, moveScore(me, move, f, foes, null).score);
    if (!boss && danger < 0.6 && myBest >= 0.15) return false;
    const cand = benchCandidates(s)
      .filter(c => c.p.level >= me.level - 6 && c.p.getHpRatio() >= 0.5)
      .map(c => ({ ...c, m: matchup(c.p, foes) }))
      .sort((a, b) => b.m - a.m)[0];
    if (!cand || cand.m - myMatch < 0.25) return false;
    ap.freeSwitch = { slot: cand.i, wave: battle.waveIndex };
    log(`Freier Wechsel: ${pname(me)} -> ${pname(cand.p)} (${boss ? "Boss, " : ""}Gefahr ${danger.toFixed(2)}, Vorteil ${(cand.m - myMatch).toFixed(2)})`);
    return true;
  }

  function handleConfirm(s, phase, h) {
    if (h.blockInput || Date.now() - ap.lastChange < ms(400)) return false;
    const name = phase?.phaseName;
    let yes = true;
    if (name === "CheckSwitchPhase") yes = safe(() => decideFreeSwitch(s, phase), false);
    else if (name === "LearnMovePhase") {
      const d = learnDecision(phase);
      yes = d.confirms === 0 ? d.learn : true; // 2. Frage: "Nicht mehr versuchen?" -> Ja
      d.confirms++;
    } else if (name === "SelectModifierPhase") yes = true; // "Belohnung ueberspringen?"
    else if (name === "SelectStarterPhase") yes = true;
    selectOption(h, yes ? 0 : 1);
    wait(400);
    return true;
  }

  function handleSummary(s, phase, h) {
    if (h.summaryUiMode === SummaryUiMode.LEARN_MOVE && phase?.phaseName === "LearnMovePhase" && h.moveSelectFunction) {
      const d = learnDecision(phase);
      const idx = d.learn ? d.replace : 4;
      const fn = h.moveSelectFunction;
      h.moveSelectFunction = null;
      fn(idx);
      wait(600);
      return true;
    }
    press(h, Button.CANCEL);
    wait(500);
    return true;
  }

  function handleCommand(s, phase, h) {
    if (Date.now() - ap.lastChange < ms(250)) return false;
    const cmd = chooseCommand(s, phase);
    const fieldIndex = phase.getFieldIndex();
    if (cmd.target !== undefined) ap.pendingTarget[fieldIndex] = cmd.target;
    if (cmd.why) log(`W${s.currentBattle.waveIndex} T${s.currentBattle.turn} ${pname(phase.getPokemon())}: ${cmd.why}`);
    let ok;
    if (cmd.command === Command.FIGHT) ok = phase.handleCommand(Command.FIGHT, cmd.cursor);
    else if (cmd.command === Command.POKEMON) ok = phase.handleCommand(Command.POKEMON, cmd.cursor, false);
    else if (cmd.command === Command.BALL) {
      s.ui.setMode(s.ui.mode); // nichts
      ok = phase.handleCommand(Command.BALL, cmd.cursor);
    } else ok = phase.handleCommand(cmd.command, cmd.cursor);
    if (!ok && cmd.command === Command.FIGHT) {
      const tkey = `${s.currentBattle.waveIndex}:${s.currentBattle.turn}:${fieldIndex}`;
      ap.turnState.get(tkey)?.failed.add(cmd.cursor);
    }
    wait(300);
    return true;
  }

  function handleTarget(s, phase, h) {
    if (Date.now() - ap.lastChange < ms(250)) return false;
    const fieldIndex = safe(() => phase.fieldIndex, 0);
    let target = ap.pendingTarget[fieldIndex];
    const valid = safe(() => h.targets, []) ?? [];
    if (target === undefined || (valid.length && !valid.includes(target))) target = valid.find(t => t >= BattlerIndex.ENEMY) ?? valid[0];
    if (target !== undefined) h.setCursor(target);
    press(h, Button.ACTION);
    wait(300);
    return true;
  }

  function handleParty(s, phase, h) {
    if (Date.now() - ap.lastChange < ms(400)) return false;
    const mode = h.partyUiMode;
    const party = s.getPlayerParty();
    const cb = h.selectCallback;
    // Ohne Rueckruf ist die Auswahl schon getroffen und das Menue schliesst gerade.
    // Ein "Zurueck" waere hier falsch (das Spiel springt dann ins Kampfmenue).
    if (!cb && mode !== PartyUiMode.CHECK) return false;
    const call = (slot, option) => {
      h.selectCallback = null;
      if (typeof h.clearOptions === "function") safe(() => h.clearOptions());
      cb(slot, option);
      wait(500);
      return true;
    };

    if (mode === PartyUiMode.FAINT_SWITCH || mode === PartyUiMode.POST_BATTLE_SWITCH) {
      if (!cb) return false;
      // Freier Wechsel (ab 2.4): das in decideFreeSwitch gewaehlte Pokemon schicken
      const fs = ap.freeSwitch;
      ap.freeSwitch = null;
      if (mode === PartyUiMode.POST_BATTLE_SWITCH && fs && fs.wave === safe(() => s.currentBattle.waveIndex, -1)) {
        const p = party[fs.slot];
        if (p && !p.isFainted() && !safe(() => p.isOnField(), false)) return call(fs.slot, PartyOption.SEND_OUT);
      }
      const foes = s.getEnemyField().filter(p => p?.isActive(true));
      // Der Gegner waehlt seine Attacke erst gegen den Ersatz: schlimmster Fall rechnen (ab 2.4)
      ap.worstCaseThreat = true;
      // Matchup plus Vorrang fuer den Hauptträger; deutlich unterlevelte Pokemon nur im Notfall
      const top = Math.max(...party.filter(p => !p.isFainted()).map(p => p.level), 1);
      const cr = carryOf(s);
      const rq = foes.length === 1 && safe(() => isRivalRayquaza(s, foes[0]), false);
      // Nach Kehrtwende o. ae. steht das eigene Pokemon schon nicht mehr auf dem Feld, belegt aber noch seinen
      // Platz. Waehlt man es, wechselt das Spiel niemanden ein und der Kampf laeuft endlos ohne eigenes Pokemon.
      const places = safe(() => s.currentBattle.getBattlerCount(), 1);
      const bench = benchCandidates(s)
        .filter(c => c.i >= places)
        .map(c => ({
          ...c,
          // Gegen Rayquaza (ab 2.5): wer am meisten Schaden macht und den ersten Treffer uebersteht
          m: rq
            ? safe(() => counterScore(c.p, foes[0]).v, 0)
            : matchup(c.p, foes) + (c.p === cr ? 0.4 : 0) - Math.max(0, top - c.p.level - 4) * 0.1,
        }))
        .sort((a, b) => b.m - a.m);
      ap.worstCaseThreat = false;
      if (!bench.length) return call(6, PartyOption.CANCEL);
      log(`Schicke ${pname(bench[0].p)} in den Kampf`);
      return call(bench[0].i, PartyOption.SEND_OUT);
    }
    if (mode === PartyUiMode.REVIVAL_BLESSING) {
      const fainted = party.map((p, i) => ({ p, i })).filter(({ p }) => p.isFainted()).sort((a, b) => b.p.level - a.p.level);
      if (fainted.length && cb) return call(fainted[0].i, PartyOption.REVIVE);
    }
    if (
      [PartyUiMode.MODIFIER, PartyUiMode.EVOLUTION_ITEM_MODIFIER, PartyUiMode.FORM_CHANGE_ITEM_MODIFIER, PartyUiMode.TM_MODIFIER, PartyUiMode.MOVE_MODIFIER].includes(mode)
      && cb
    ) {
      const pending = ap.pendingItem;
      ap.pendingItem = null;
      let target = pending?.target;
      if (!target || (h.selectFilter && safe(() => h.selectFilter(target.p) !== null, true))) {
        const fake = { selectFilter: h.selectFilter, id: pending ? typeId(pending.type) : "", moveId: h.tmMoveId };
        target = bestTargetFor(s, fake);
      }
      if (!target) return call(6, PartyOption.CANCEL);
      if (mode === PartyUiMode.TM_MODIFIER) return call(target.i, PartyOption.TEACH);
      if (mode === PartyUiMode.MOVE_MODIFIER) {
        const set = target.p.getMoveset();
        let mi = 0;
        let worst = Infinity;
        set.forEach((m, i) => {
          if (!m) return;
          const ok = !h.moveSelectFilter || safe(() => h.moveSelectFilter(m) === null, true);
          const r = (m.getMovePp() - m.ppUsed) / Math.max(1, m.getMovePp());
          if (ok && r < worst) {
            worst = r;
            mi = i;
          }
        });
        return call(target.i, PartyOption.MOVE_1 + mi);
      }
      return call(target.i, PartyOption.APPLY);
    }
    if (mode === PartyUiMode.SELECT && cb) {
      // Mystery Encounter: Pokemon auswaehlen. Standard: das schwaechste gueltige.
      const valid = party.map((p, i) => ({ p, i })).filter(({ p }) => !h.selectFilter || safe(() => h.selectFilter(p) === null, false));
      if (valid.length) {
        valid.sort((a, b) => a.p.level - b.p.level);
        const pickStrong = ap.meWantsStrong;
        const c = pickStrong ? valid.at(-1) : valid[0];
        return call(c.i, PartyOption.SELECT);
      }
      return call(6, PartyOption.CANCEL);
    }
    if (mode === PartyUiMode.RELEASE && cb) {
      // Geplanter Tausch (ab 2.8): ueber die Freilassen-Funktion des Spiels. Nur sie nimmt das alte Pokemon aus dem
      // Team; der Rueckruf allein wuerde bei vollem Team nichts hinzufuegen.
      if (h.awaitingActionInput) {
        press(h, Button.ACTION);
        wait(200);
        return true;
      }
      if (ap.releasing === cb) return false; // Abschiedstext laeuft noch
      const slot = ap.swap?.wave === safe(() => s.currentBattle.waveIndex, -1) ? party.findIndex(p => p.id === ap.swap.pid) : -1;
      if (slot >= 0) {
        ap.releasing = cb;
        ap.swap = null;
        h.setCursor(slot);
        h.doRelease(slot);
        wait(300);
        return true;
      }
      // Nur wenn das Spiel es verlangt: schwaechstes Teammitglied freilassen
      const c = party.map((p, i) => ({ p, i })).sort((a, b) => a.p.level * 10 + a.p.species.baseTotal / 10 - (b.p.level * 10 + b.p.species.baseTotal / 10))[0];
      return call(c.i, 11 /* RELEASE */);
    }
    // CHECK, MODIFIER_TRANSFER, SPLICE, ...: verlassen
    press(h, Button.CANCEL);
    wait(400);
    return true;
  }

  function handleStarterSelect(s, phase, h) {
    if (Date.now() - ap.lastChange < ms(2000)) return false;
    const cb = h.starterSelectCallback;
    if (!cb) return false;
    if (!ap.candyHandled?.has(h) || ap.candyPhase !== phase || ap.candyRetry) {
      (ap.candyHandled ||= new WeakSet()).add(h);
      ap.candyPhase = phase;
      ap.candyRetry = false;
      safe(() => spendCandies(s, h));
    }
    if (ap.candyFlow?.step === 0) {
      // Erstes Bonbon-Ei ueber das Menue des Spiels (siehe spendCandies)
      ap.candyFlow.step = 1;
      ap.candyFlow.at = Date.now();
      safe(() => h.setStarter(ap.candyFlow.id, false));
      safe(() => h.openPokemonMenu());
      wait(600);
      return true;
    }
    const team = buildStarterTeam(s, h);
    if (!team.length) {
      log("Keine Starter gefunden", "error");
      ap.stop("Keine Starter verfuegbar");
      return false;
    }
    ensureRun().starters = team.map(t => t.speciesId);
    log(`Starter: ${team.map(t => safe(() => s.gameData.dexData[t.speciesId] && t.speciesId, t.speciesId)).join(", ")}`);
    h.starterSelectCallback = null;
    s.money = safe(() => s.gameMode.getStartingMoney(), s.money);
    cb(team);
    wait(1500);
    return true;
  }

  function handleSaveSlot(s, phase, h) {
    if (Date.now() - ap.lastChange < ms(2500)) return false;
    const cb = h.saveSlotSelectCallback;
    if (!cb) return false;
    if (h.uiMode !== SaveSlotUiMode.SAVE) {
      press(h, Button.CANCEL);
      return true;
    }
    const slots = h.sessionSlots ?? [];
    let slot = slots.findIndex(sl => !sl.hasData);
    if (slot < 0) {
      ap.stop("Alle 5 Speicherplaetze sind belegt. Bitte einen Platz freimachen.");
      press(h, Button.CANCEL);
      return true;
    }
    log(`Neuer Run in Speicherplatz ${slot + 1}`);
    h.saveSlotSelectCallback = null;
    s.ui.revertMode();
    s.ui.showText("", { delay: 0 });
    s.ui.setMode(0 /* MESSAGE */);
    cb(slot);
    wait(1500);
    return true;
  }

  function handleMysteryEncounter(s, phase, h) {
    if (h.blockInput || Date.now() - ap.lastChange < ms(1500)) return false;
    const enc = s.currentBattle?.mysteryEncounter;
    const options = h.encounterOptions ?? [];
    const meets = h.optionsMeetsReqs ?? [];
    const type = safe(() => enc.encounterType, "?");
    // Ausgegraut ist eine Option, wenn ihre Bedingung nicht erfuellt ist und ihr Modus DISABLED_OR_DEFAULT (1)
    // oder DISABLED_OR_SPECIAL (3) ist (MysteryEncounterOptionMode: DEFAULT 0, DISABLED_OR_DEFAULT 1,
    // DEFAULT_OR_SPECIAL 2, DISABLED_OR_SPECIAL 3). Bis 2.0.0 stand hier faelschlich 2 statt 1: Optionen wie
    // "Geld geben" ohne genug Geld galten als waehlbar, der Klick tat nichts und das Spiel wurde neu geladen.
    const meKey = `${safe(() => s.currentBattle.waveIndex, 0)}:${type}`;
    if (ap.meRejected?.key !== meKey) ap.meRejected = { key: meKey, set: new Set(), tries: {} };
    // Kommt das Ereignis-Menue mit derselben Option immer wieder (z. B. Untermenue abgebrochen),
    // gilt die Option nach zwei Versuchen als gescheitert und eine andere wird gewaehlt.
    for (const [i, n] of Object.entries(ap.meRejected.tries)) {
      if (n >= 2 && !ap.meRejected.set.has(Number(i))) {
        ap.meRejected.set.add(Number(i));
        log(`Ereignis ${type}: Option ${Number(i) + 1} klappt nicht (${n} Versuche), nehme eine andere`, "warn");
      }
    }
    const cands = options
      .map((o, i) => ({ o, i }))
      .filter(({ o, i }) => !(meets[i] === false && [1, 3].includes(o.optionMode)))
      .filter(({ i }) => !ap.meRejected.set.has(i));
    if (!cands.length) return false;
    let best = cands[cands.length - 1];
    let bestV = -Infinity;
    for (const c of cands) {
      const key = `${type}:${c.i}`;
      const isLast = c.i === options.length - 1;
      const v = learnedBonus("encounters", key) + (isLast ? 1.5 : 0) + rnd() * 2;
      if (v > bestV) {
        bestV = v;
        best = c;
      }
    }
    const tries = (ap.meRejected.tries[best.i] = (ap.meRejected.tries[best.i] ?? 0) + 1);
    if (tries === 1) ensureRun().encounters.push(`${type}:${best.i}@${safe(() => s.currentBattle.waveIndex, 0)}`);
    ap.meWantsStrong = false;
    log(`Mystery Encounter ${type}: Option ${best.i + 1}/${options.length}`);
    h.setCursor(best.i);
    if (!press(h, Button.ACTION)) {
      // Das Spiel hat die Wahl abgelehnt (z. B. doch nicht verfuegbar): diese Option nicht noch einmal versuchen
      ap.meRejected.set.add(best.i);
      ensureRun().encounters.pop();
      log(`Option ${best.i + 1} nicht waehlbar, nehme eine andere`, "warn");
    }
    wait(800);
    return true;
  }

  // ---------------------------------------------------------------------------
  // Anzeige
  // ---------------------------------------------------------------------------
  let overlay = null;
  function ensureOverlay() {
    if (overlay || !document.body) return overlay;
    overlay = document.createElement("div");
    overlay.id = "pokerogue-autopilot-overlay";
    overlay.style.cssText =
      "position:fixed;top:6px;left:6px;z-index:99999;font:12px/1.35 Segoe UI,Arial,sans-serif;color:#fff;" +
      "background:rgba(20,16,36,.78);border:1px solid rgba(255,255,255,.25);border-radius:6px;padding:5px 8px;" +
      "pointer-events:none;max-width:420px;white-space:pre-line";
    document.body.appendChild(overlay);
    return overlay;
  }

  function statusLine() {
    const s = scene();
    const wave = safe(() => s.currentBattle.waveIndex, 0);
    const mem = ap.memory;
    return `Autopilot ${ap.running ? "AN" : "AUS"} (v${VERSION}) | Welle ${wave || "-"} | Runs ${mem?.runs.length ?? 0} | Beste Welle ${mem?.bestWave ?? 0}${mem?.wins ? ` | Siege ${mem.wins}` : ""} | ${netStatus()}${ap.training ? ` | Training ${ap.training.id}` : ""}`;
  }

  let lastOverlay = 0;
  function updateOverlay() {
    const now = Date.now();
    if (now - lastOverlay < 400) return;
    lastOverlay = now;
    const el = ensureOverlay();
    if (!el) return;
    el.style.display = ap.running || ap.stopReason ? "block" : "none";
    const last = ap.log.slice(-3).map(l => l.slice(0, 110)).join("\n");
    el.textContent = `${statusLine()}${ap.stopReason ? `\nGestoppt: ${ap.stopReason}` : ""}\n${last}`;
  }

  function destroyOverlay() {
    overlay?.remove();
    overlay = null;
  }

  // ---------------------------------------------------------------------------
  // Steuerung
  // ---------------------------------------------------------------------------
  // ---------------------------------------------------------------------------
  // Schnelldurchlauf (nur zur Laufzeit, nichts wird dauerhaft gespeichert)
  // ---------------------------------------------------------------------------
  // Spieleinstellungen, die waehrend des Autopiloten gelten. Werte aus src/@types/settings.ts.
  const FAST_SETTINGS = {
    general: {
      gameSpeed: 5, // TURBO
      expGainsSpeed: 3, // SKIP
      hpBarSpeed: 3, // SKIP
      partyExpNotificationMode: 2, // SKIP
      skipSeenDialogues: true,
      enableTutorials: false,
    },
    display: {
      enableMoveAnimations: false,
      showStatsOnLevelUp: false,
      // ab 2.0: weitere Einblendungen und Rechenarbeit abschalten
      damageNumbersMode: 0, // OFF
      enableMoveInfo: false,
      showArenaFlyout: false,
      showMovesetFlyout: false,
      showTimeOfDayWidget: false,
      timeOfDayAnimation: 0, // EaseType.NONE
      showBgmBar: false,
      typeHintsMode: 0, // OFF
      candyUpgradeNotificationMode: 0, // OFF
      enableFusionPaletteSwaps: false,
    },
  };
  // ab 2.0: Ei-Schluepfen ueberspringen, keine Rueckfrage "Attacke nicht lernen?"
  Object.assign(FAST_SETTINGS.general, { eggSkipPreference: 2 /* ALWAYS */, levelMoveConfirmation: false });
  ap.fast = true; // Schnelldurchlauf an/aus
  ap.timeScale = 4; // zusaetzlicher Zeitraffer fuer Animationen, Texte und Wartezeiten

  /**
   * Holt das laufende Einstellungs-Objekt des Spiels. Es ist nicht global erreichbar; beim Speichern
   * meldet das Spiel es aber ueber seinen Event-Bus ("settings/saved"). Dazu wird kurz die
   * Spielgeschwindigkeit-Taste ausgeloest und die Meldung mitgelesen.
   */
  function captureSettings() {
    if (ap.settingsObj) return ap.settingsObj;
    const s = scene();
    const proto = findEmitterProto(s?.events);
    if (!proto || !s.uiInputs) return null;
    const original = proto.emit;
    let captured = null;
    proto.emit = function (event, ...args) {
      if (event === "settings/saved" && args[0]?.general) captured = args[0];
      return original.call(this, event, ...args);
    };
    try {
      s.uiInputs.buttonSpeedChange(true);
      s.uiInputs.buttonSpeedChange(false);
    } catch {}
    proto.emit = original;
    if (captured) ap.settingsObj = captured;
    return captured;
  }

  function findEmitterProto(obj) {
    let p = obj && Object.getPrototypeOf(obj);
    while (p && p !== Object.prototype) {
      if (Object.hasOwn(p, "emit") && Object.hasOwn(p, "on")) return p;
      p = Object.getPrototypeOf(p);
    }
    return null;
  }

  function applyFastMode() {
    const s = scene();
    const g = game();
    if (!s || !g) return;
    const scale = ap.fast ? ap.timeScale : 1;
    if (s.time && s.time.timeScale !== scale) s.time.timeScale = scale;
    if (s.tweens && s.tweens.timeScale !== scale) s.tweens.timeScale = scale;
    if (g.anims && g.anims.globalTimeScale !== scale) g.anims.globalTimeScale = scale;
    const st = captureSettings();
    if (!st) return;
    if (ap.fast) {
      if (!ap.savedSettings) {
        ap.savedSettings = {};
        for (const [cat, vals] of Object.entries(FAST_SETTINGS)) {
          ap.savedSettings[cat] = {};
          for (const k of Object.keys(vals)) ap.savedSettings[cat][k] = st[cat]?.[k];
        }
        if (g.sound) ap.savedMute = g.sound.mute;
      }
      for (const [cat, vals] of Object.entries(FAST_SETTINGS)) Object.assign(st[cat], vals);
      if (g.sound) g.sound.mute = true;
    } else {
      restoreSettings();
    }
    // Ab 2.4 immer Kampfstil "Wechsel": Das Spiel fragt zu Beginn wilder Kaempfe, ob gewechselt werden soll
    // (freier Wechsel, der Gegner trifft dabei nicht). Der Autopilot entscheidet selbst (decideFreeSwitch).
    if (st.general && st.general.battleStyle !== 0) {
      if (ap.savedBattleStyle === undefined) ap.savedBattleStyle = st.general.battleStyle;
      st.general.battleStyle = 0;
    }
  }

  function restoreSettings() {
    const s = scene();
    const g = game();
    if (s?.time) s.time.timeScale = 1;
    if (s?.tweens) s.tweens.timeScale = 1;
    if (g?.anims) g.anims.globalTimeScale = 1;
    if (ap.settingsObj && ap.savedSettings) {
      for (const [cat, vals] of Object.entries(ap.savedSettings)) Object.assign(ap.settingsObj[cat], vals);
    }
    if (g?.sound && ap.savedMute !== undefined) g.sound.mute = ap.savedMute;
    ap.savedSettings = null;
    if (ap.savedBattleStyle !== undefined && ap.settingsObj?.general) ap.settingsObj.general.battleStyle = ap.savedBattleStyle;
    ap.savedBattleStyle = undefined;
  }

  /** Wartezeit des Autopiloten, im Schnelldurchlauf verkuerzt. */
  function ms(x) {
    return ap.fast ? Math.max(ap.training ? 25 : 40, Math.round(x / ap.timeScale)) : x;
  }

  ap.start = async () => {
    if (ap.running) return true;
    if (!scene()) {
      log("Spiel noch nicht bereit", "warn");
      return false;
    }
    if (!ap.memory) await loadMemory();
    ap.running = true;
    ap.stopReason = "";
    ap.lastChange = Date.now();
    applyFastMode();
    ap.timer = setInterval(tick, ap.training ? 40 : 60);
    log(`Autopilot gestartet (Strategie: ${JSON.stringify(roundParams(P()))})`);
    return true;
  };

  ap.stop = (reason = "") => {
    if (reason === undefined) reason = "";
    if (ap.timer) clearInterval(ap.timer);
    ap.timer = null;
    const was = ap.running;
    ap.running = false;
    ap.stopReason = reason;
    restoreSettings();
    if (was) {
      log(`Autopilot gestoppt${reason ? `: ${reason}` : ""}`);
      saveMemory();
      saveNet({ withBuffer: true });
    }
    updateOverlay();
    return true;
  };

  ap.toggle = () => (ap.running ? ap.stop() : ap.start());
  ap.setFast = (on, scale) => {
    ap.fast = !!on;
    if (scale) ap.timeScale = clamp(Number(scale) || 1, 1, 10);
    if (ap.running) applyFastMode();
    log(`Schnelldurchlauf ${ap.fast ? `an (x${ap.timeScale})` : "aus"}`);
  };
  /** Trainingsfenster der App (mehrere Runs gleichzeitig): schneller, ohne Anzeige. */
  ap.setTraining = (id, { timeScale = 10 } = {}) => {
    ap.training = { id };
    ap.fast = true;
    ap.timeScale = clamp(Number(timeScale) || 10, 1, 20);
    if (ap.running) {
      clearInterval(ap.timer);
      ap.timer = setInterval(tick, 40);
      applyFastMode();
    }
    log(`Trainingsfenster ${id}: Zeitraffer x${ap.timeScale}`);
  };
  ap.setNetEnabled = on => {
    ap.netOff = !on;
    log(`Netz ${on ? "an" : "aus (nur Regel-Bot)"}`);
  };
  ap.saveNet = () => saveNet({ withBuffer: true });
  /** Bonbons sofort ausgeben (sonst automatisch vor jeder Starterwahl). */
  ap.spendCandies = () => {
    const s = scene();
    const h = safe(() => s.ui.handlers.find(x => handlerName(x) === "StarterSelectUiHandler"), null) ?? {};
    spendCandies(s, h);
    return ap.memory?.candy ?? null;
  };
  ap.statusLine = statusLine;
  ap.destroyOverlay = destroyOverlay;
  ap.saveMemory = saveMemory;
  ap.reloadMemory = async () => {
    await loadMemory();
    return true;
  };
  ap.status = () => ({
    version: VERSION,
    running: ap.running,
    wave: safe(() => scene().currentBattle.waveIndex, 0),
    runs: ap.memory?.runs.length ?? 0,
    bestWave: ap.memory?.bestWave ?? 0,
    wins: ap.memory?.wins ?? 0,
    params: ap.memory ? roundParams(P()) : null,
    net: ap.net
      ? { mode: ap.net.mode, samples: ap.net.samples, agree: Math.round(ap.net.agree * 100), buffer: ap.buffer?.length ?? 0, loss: ap.net.lastLoss ?? null, ruleWaves: ap.net.ruleWaves.slice(-30), netWaves: ap.net.netWaves.slice(-30) }
      : null,
    training: ap.training?.id ?? null,
    candy: ap.memory?.candy ?? null,
    log: ap.log.slice(-20),
  });

  function roundParams(p) {
    return Object.fromEntries(Object.entries(p).map(([k, v]) => [k, Math.round(v * 100) / 100]));
  }

  log(`Autopilot v${VERSION} geladen`);
  let resume = null;
  try {
    resume = sessionStorage.getItem("pokerogueAutopilotResume");
    sessionStorage.removeItem("pokerogueAutopilotResume");
  } catch {}
  if (resume) {
    try {
      ap.recoveries = JSON.parse(resume);
    } catch {}
    log("Setze nach Neuladen fort");
    ap.start();
  } else {
    loadMemory().then(() => updateOverlay());
  }
})();
