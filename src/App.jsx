import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Flame, Calendar, TrendingUp, CheckCircle2, Circle, Trophy, Target, BarChart3, ChevronLeft, ChevronRight, Sun, Moon, Coffee, BookOpen, Info, Hash, Ruler } from 'lucide-react';

const STORAGE_KEY = 'cat2026-tracker-v2';
const EXAM_DATE = '2026-11-29';
const HARD_FLOOR = '2026-07-04'; // App starts from July 4 — Koushik's actual first day

// Storage abstraction: works in both Claude artifacts (window.storage) and standalone web (localStorage).
// Same async interface either way, so the rest of the code doesn't need to know which environment it's in.
const storage = {
  async get(key) {
    if (typeof window !== 'undefined' && window.storage && typeof window.storage.get === 'function') {
      return await window.storage.get(key);
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      const value = window.localStorage.getItem(key);
      return value !== null ? { key, value } : null;
    }
    return null;
  },
  async set(key, value) {
    if (typeof window !== 'undefined' && window.storage && typeof window.storage.set === 'function') {
      return await window.storage.set(key, value);
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value);
      return { key, value };
    }
    return null;
  },
};

// Workout routines per day of week. Saturday is abs-only; Wednesday is rest (no gym at all).
// dow: 0=Sun, 1=Mon, 2=Tue, 3=Wed, 4=Thu, 5=Fri, 6=Sat
const WORKOUT_ROUTINES = {
  1: {
    name: '🟥 Push 1 — Chest Focused',
    exercises: [
      'Flat Bench Press — 4 × 6–8',
      'Incline Dumbbell Press — 3 × 8–10',
      'Pec Fly Machine — 3 × 10–12',
      'High-to-Low Cable Fly — 3 × 12–15',
      'Rope Pushdown — 3 × 10–12',
      'Overhead Rope Extension — 3 × 10–12',
      'Cable Lateral Raise — 3 × 12–15',
    ],
  },
  2: {
    name: '🔵 Pull 1 — Back Focused',
    exercises: [
      'Wide-Grip Lat Pulldown — 4 × 8–12',
      'Barbell Row — 4 × 8–10',
      'One-Arm Dumbbell Row — 3 × 10–12',
      'Rear Delt Machine — 3 × 12–15',
      'Preacher Curl — 3 × 10–12',
      'Hammer Curl — 3 × 10–12',
      'Back Extensions — 3 × 15',
    ],
  },
  4: {
    name: '🟩 Legs — Quads + Hamstrings',
    exercises: [
      'Barbell Squat — 4 × 6–8',
      'Romanian Deadlift (RDL) — 4 × 8–10',
      'Leg Press — 3 × 10–12',
      'Leg Extension — 3 × 12–15',
      'Leg Curl — 3 × 12–15',
      'Standing Calf Raises — 4 × 15–20',
      'Hip Abductor Machine — 3 × 15–20',
    ],
  },
  5: {
    name: '🟨 Push 2 — Shoulder Focused',
    exercises: [
      'Shoulder Press Machine — 4 × 8–10',
      'Cable Lateral Raise — 4 × 12–15',
      'Rear Delt Machine — 3 × 12–15',
      'Flat Bench Press — 3 × 8–10',
      'Incline Dumbbell Press — 3 × 10–12',
      'Assisted Dips — 3 × 8–12',
      'Rope Pushdown — 3 × 10–12',
    ],
  },
  6: {
    name: '🔥 Abs (Saturday only)',
    exercises: [
      'Hanging Leg Raises — 3 × 12–15',
      'Cable Crunches — 3 × 15–20',
      'Plank — 3 × 60 sec',
    ],
  },
  0: {
    name: '🟣 Pull 2 — Bicep Focused',
    exercises: [
      'Close-Grip Lat Pulldown — 4 × 8–12',
      'Smith Machine Row — 3 × 8–10',
      'Rear Delt Machine — 3 × 12–15',
      'Preacher Hammer Curl — 3 × 10–12',
      'Incline Dumbbell Curl — 3 × 10–12',
      'Hammer Curl — 3 × 10–12',
      'Back Extensions — 3 × 15',
    ],
  },
};

const PROGRESSION_RULE = 'When you hit the top of the rep range on ALL sets: add 2.5 kg (upper body) or 5 kg (lower body) next week.';

// ═══════════════════════════════════════════════════════
// TIMETABLE LOGIC — derives "what should today look like"
// from your actual CAT 2026 plan (phases, mocks, rest days)
// ═══════════════════════════════════════════════════════

function toDate(s) { return new Date(s + 'T00:00:00'); }
function toStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
function dayOfWeek(dateStr) { return toDate(dateStr).getDay(); } // 0=Sun, 6=Sat
function daysBetween(a, b) { return Math.round((toDate(b) - toDate(a)) / 86400000); }

const PLAN_START = '2026-07-04'; // Koushik's actual start date

// ─── Sambhav Pro Phase Boundaries ───
// Aligned to the actual Aarambh course structure:
// Neev → Theory → Practice Vault + Topic Tests → Full Mock Intensive → Final Taper
const PHASE_BOUNDS = {
  1: { end: '2026-08-02', name: 'Neev Stage', label: 'Foundation + Catch-Up (Jul 4 – Aug 2)' },
  2: { end: '2026-08-30', name: 'Theory + DPPs', label: 'Complete Theory + Mini Mocks (Aug 3 – Aug 30)' },
  3: { end: '2026-09-27', name: 'Practice Vault', label: 'Topic Tests + Head Start Mocks (Aug 31 – Sep 27)' },
  4: { end: '2026-11-14', name: 'Full Mock Intensive', label: 'Aarambh + CL Full Mocks (Sep 28 – Nov 14)' },
  5: { end: '2026-11-29', name: 'Final Taper', label: 'Strategy Lock + CAT (Nov 15 – Nov 29)' },
};

function getPhase(dateStr) {
  for (const p of [1, 2, 3, 4, 5]) {
    if (dateStr <= PHASE_BOUNDS[p].end) return p;
  }
  return 5;
}

// ─── Sambhav Pro Weekly Content Plan ───
// Indexed per phase: SAMBHAV_PLAN[phase][weekIndex] = { qa, lrdi, varc, catchup? }
// The catchup key only appears in weeks 1-2 of Phase 1 (the Neev backlog catch-up weeks)
const SAMBHAV_PLAN = {
  1: [
    { qa: 'Number System + % + P&L', lrdi: 'Linear Seating Arrangements (PYQ)', varc: 'RC: Main Idea + Tone + Structure', catchup: 'Neev Week 1 (Jun 21–27) at 2× speed. Priority Sunday: watch all 3 subjects QA+LRDI+VARC backlog in one go.' },
    { qa: 'Ratio + Averages + Mixtures', lrdi: 'Circular Seating + Scheduling (PYQ)', varc: 'Para Jumbles + Para Summary (all 4 VA types)', catchup: 'Neev Week 2 (Jun 28–Jul 3) at 2× speed. Aim to finish all catch-up by Sunday Jul 12 so you are fully on track.' },
    { qa: 'TSD: Trains/Boats/Relative Speed', lrdi: 'Grid Puzzles + DI Tables (PYQ)', varc: 'Odd One Out + Para Completion' },
    { qa: 'T&W + Pipes + SI/CI', lrdi: 'Games/Tournaments + Venn Diagrams (PYQ)', varc: 'RC Speed: hard passages + VA accuracy' },
  ],
  2: [
    { qa: 'Quadratics + Linear Equations', lrdi: 'Caselets — paragraph-based DI', varc: 'RC Inference + Critical Reasoning' },
    { qa: 'Inequalities + Logarithms', lrdi: 'Binary Logic + Truth/Lie puzzles', varc: 'RC Tone + Purpose questions' },
    { qa: 'Geometry: Triangles + Circles', lrdi: 'Quant-based LR — hard sets', varc: 'Full timed VARC sections' },
    { qa: 'Mensuration + Coordinate Geometry', lrdi: 'Data Arrangement + Spider Charts', varc: 'Speed drills + hard RC passages' },
  ],
  3: [
    { qa: 'Practice Vault — Arithmetic (error-log targeted)', lrdi: 'Topic Tests: Seating + Scheduling', varc: 'RC: 3 passages/day + all 4 VA types' },
    { qa: 'Practice Vault — Algebra + Geometry', lrdi: 'Topic Tests: Caselets + Binary Logic', varc: 'Full VARC sections: accuracy focus' },
    { qa: 'Practice Vault — Modern Maths + Mixed', lrdi: 'Topic Tests: all LR + DI types', varc: 'VARC speed + accuracy (Head Start prep)' },
    { qa: 'Weak chapter deep-dive: top 3 exposed by mocks', lrdi: 'Weakest set type — intensive drill', varc: 'RC + VA mixed revision' },
  ],
  4: [
    { qa: 'Error-log driven: weakest Quant chapters', lrdi: 'Weakest DILR type — timed 20 min/set', varc: 'Hard RCs + targeted VA weak type' },
    { qa: 'Arithmetic revision sprint', lrdi: 'Set selection drill: 6 sets → pick 3 best', varc: 'RC inference + main idea focus' },
    { qa: 'Algebra + Geometry revision sprint', lrdi: 'Quant-LR + Caselet intensive', varc: 'Full VARC sections — exam conditions' },
    { qa: 'Modern Maths targeted revision', lrdi: 'Mixed timed sets — exam conditions', varc: 'Speed + accuracy drills' },
    { qa: 'Personal formula sheet — key formulas only', lrdi: 'Familiar set types — confidence building', varc: '2 hard RCs + VA accuracy check' },
    { qa: 'Full mixed practice — all chapters', lrdi: 'Full timed DILR section', varc: 'Full timed VARC section' },
    { qa: 'Error-log pattern review + final formula check', lrdi: 'Approach notes revision', varc: 'RC techniques + strategy lock' },
  ],
  5: [
    { qa: 'Personal formula sheet review only — no new material', lrdi: 'Light PYQ sets — confidence only', varc: '1–2 comfortable RCs daily' },
    { qa: 'Trust your prep — light personal notes only', lrdi: 'Easy familiar sets + approach notes', varc: 'Light VARC — maintain rhythm, stop stressing' },
  ],
};

const PHASE_START_MAP = { 1: PLAN_START, 2: '2026-08-03', 3: '2026-08-31', 4: '2026-09-28', 5: '2026-11-15' };

function weekIndexInPhase(dateStr, phase) {
  const start = PHASE_START_MAP[phase] || PLAN_START;
  return Math.max(0, Math.floor(daysBetween(start, dateStr) / 7));
}

function getSambhavWeekContent(dateStr, phase) {
  const plan = SAMBHAV_PLAN[phase];
  if (!plan) return { qa: 'Error-log driven revision', lrdi: 'Mixed practice sets', varc: 'VARC sections' };
  const idx = Math.min(weekIndexInPhase(dateStr, phase), plan.length - 1);
  return plan[idx];
}

function getSambhavBlockInfo(dateStr, phase) {
  const plan = SAMBHAV_PLAN[phase];
  if (!plan) return null;
  const blockStart = PHASE_START_MAP[phase];
  if (!blockStart) return null;
  const totalWeeks = plan.length;
  const weekInBlock = Math.min(weekIndexInPhase(dateStr, phase), totalWeeks - 1) + 1;
  const wkStart = new Date(toDate(blockStart).getTime() + (weekInBlock - 1) * 7 * 86400000);
  const wkEnd = new Date(wkStart.getTime() + 6 * 86400000);
  return {
    phaseName: PHASE_BOUNDS[phase].name,
    weekInBlock,
    totalWeeks,
    thisWeekStart: formatDateShort(toStr(wkStart)),
    thisWeekEnd: formatDateShort(toStr(wkEnd)),
    blockStart: formatDateShort(blockStart),
    blockEnd: formatDateShort(PHASE_BOUNDS[phase].end),
  };
}

// ─── Mock Type Detection ───
// Phase 2 (Aug): Mini Mocks — Sun + Wed (15 available in Sambhav Pro)
// Phase 3 (Sep): Head Start Mocks — Sun + Wed (10 available)
// Phase 4-5 (Oct-Nov): Full Mocks — Sun + Wed (20 Aarambh + CL mocks)
function getMockType(dateStr) {
  const phase = getPhase(dateStr);
  const dow = dayOfWeek(dateStr);
  const isSunOrWed = dow === 0 || dow === 3;
  if (phase === 2 && isSunOrWed) return 'mini';
  if (phase === 3 && isSunOrWed) return 'headstart';
  if (phase >= 4 && isSunOrWed) return 'full';
  return null;
}

function isMockDay(dateStr) { return getMockType(dateStr) !== null; }

function isSaturdayOff(dateStr) {
  return dayOfWeek(dateStr) === 6;
}

function isGymDay(dateStr) {
  const dow = dayOfWeek(dateStr);
  return [0, 1, 2, 4, 5].includes(dow) === false ? false : [1, 2, 4, 5, 0].includes(dow);
  // Mon=1,Tue=2,Thu=4,Fri=5,Sun=0 -> gym. Wed=3,Sat=6 -> no gym
}

function getDayType(dateStr) {
  const dow = dayOfWeek(dateStr);
  if (dow === 6) return 'saturday-light'; // gym-only (abs), no studying
  if (dow === 0) return 'sunday';
  if (dow === 3) return 'wednesday';
  return 'weekday'; // Mon Tue Thu Fri
}

// Build the actual task list for a given date based on the Sambhav Pro timetable
function getTasksForDate(dateStr) {
  if (dateStr > EXAM_DATE) return [];
  const phase = getPhase(dateStr);
  const dayType = getDayType(dateStr);
  const mockType = getMockType(dateStr);
  const content = getSambhavWeekContent(dateStr, phase);
  const blockInfo = getSambhavBlockInfo(dateStr, phase);

  const blockLine = blockInfo
    ? `${blockInfo.phaseName}: Week ${blockInfo.weekInBlock} of ${blockInfo.totalWeeks} (${blockInfo.thisWeekStart} – ${blockInfo.thisWeekEnd}). Full phase: ${blockInfo.blockStart} – ${blockInfo.blockEnd}.`
    : '';

  // ─── Saturday: Abs only, zero studying ───
  if (dayType === 'saturday-light') {
    const routine = WORKOUT_ROUTINES[6];
    const routineLines = routine.exercises.map((e, i) => `${i + 1}. ${e}`).join('\n');
    return [
      { id: 'gym', label: routine.name, icon: '🏋️', color: '#2dd4bf', detail: 'Quick abs session — no other studying today.', hours: 0.5, info: `Saturday is a gym-only day. Just the abs routine — no QA/LRDI/VARC, no error log, nothing CAT-related. This rest day is what makes the other 6 days sustainable.\n\nToday's routine:\n${routineLines}\n\n${PROGRESSION_RULE}` },
    ];
  }

  const tasks = [];

  // ─── Gym task (Mon/Tue/Thu/Fri/Sun — not Wednesday) ───
  if (dayType !== 'wednesday') {
    const dow = dayOfWeek(dateStr);
    const routine = WORKOUT_ROUTINES[dow];
    const routineLines = routine ? routine.exercises.map((e, i) => `${i + 1}. ${e}`).join('\n') : '';
    const gymInfo = routine ? `Today's split: ${routine.name}\n\n${routineLines}\n\n${PROGRESSION_RULE}` : 'Standard session.';
    tasks.push({ id: 'gym', label: `Gym — ${routine ? routine.name.replace(/^[^A-Za-z]+/, '') : 'Workout'}`, icon: '🏋️', color: '#2dd4bf', detail: dayType === 'sunday' ? '6:00–8:00 AM' : '6:00–7:30 AM', hours: dayType === 'sunday' ? 2 : 1.5, info: gymInfo });
  }

  // ─── WEEKDAY (Mon/Tue/Thu/Fri) — Sambhav Pro cycle, 6:30–9:30 PM ───
  if (dayType === 'weekday') {
    tasks.push({ id: 'qa_class', label: `🎬 QA Recorded Class — ${content.qa}`, icon: '🔢', color: '#fb923c', detail: '6:30–7:15 PM. Watch at 1.5–2× speed.', hours: 0.75, info: `${blockLine}\n\nToday's QA topic: ${content.qa}\n\nWatch the Sambhav Pro recorded class at 1.5–2× speed. Pause when you see a new formula or approach — copy it into your notebook immediately. Don't watch passively; actively solve along.` });
    tasks.push({ id: 'qa_dpp', label: 'QA Notes + DPP', icon: '📝', color: '#f97316', detail: '7:15–7:45 PM. Revise notes, then attempt DPP.', hours: 0.5, info: `Quick note consolidation (5 min) then attempt today's DPP. For every wrong answer write: what went wrong + correct approach. Add any new formula to your formula sheet.` });
    tasks.push({ id: 'lrdi_class', label: `🎬 LRDI Recorded Class — ${content.lrdi}`, icon: '🧩', color: '#a78bfa', detail: '7:45–8:15 PM. Watch at speed.', hours: 0.5, info: `${blockLine}\n\nToday's LRDI focus: ${content.lrdi}\n\nWatch recorded class at speed. For arrangement-type sets: read the opening constraint rule from the class, then see how it unlocks the full set. Build the habit before worrying about speed.` });
    tasks.push({ id: 'lrdi_dpp', label: 'LRDI DPP', icon: '🧩', color: '#8b5cf6', detail: '8:15–8:40 PM. Attempt 1 full set.', hours: 0.42, info: `Attempt 1 complete set from today's LRDI class DPP. Don't time yourself yet in Phase 1 — focus on getting the opening constraint right and building full solutions. Speed comes automatically once the method is solid.` });
    tasks.push({ id: 'varc', label: `📖 VARC — ${content.varc}`, icon: '📖', color: '#60a5fa', detail: '8:40–9:15 PM. RC + reading.', hours: 0.58, info: `${blockLine}\n\nToday's VARC: ${content.varc}\n\n1 RC passage + 4–6 VA questions. For every wrong answer: write WHY the correct option is right and WHY yours was wrong — not just the answer. This habit is the whole game in VARC.` });
    tasks.push({ id: 'errorlog', label: '📓 Error Notebook', icon: '📓', color: '#f87171', detail: '9:15–9:30 PM. 15 min, non-negotiable.', hours: 0.25, info: 'Classify each mistake today into one of 4 types:\n1. Concept gap (didn\'t know the approach)\n2. Application error (knew it, applied it wrong)\n3. Calculation mistake (silly error)\n4. Time/selection error (ran out of time or chose wrong set)\n\nThis 15 minutes compounds into your most valuable data over 5 months.' });

    // Neev catch-up tasks — weeks 1 and 2 only
    if (content.catchup) {
      tasks.push({ id: 'catchup', label: `🔄 Catch-Up: ${content.catchup.split('.')[0]}`, icon: '🔄', color: '#34d399', detail: 'Watch missed Neev sessions at 1.5–2× speed alongside today\'s content.', hours: 0.5, info: `You joined July 4 but the Sambhav Pro Neev batch started June 21. You have 2 weeks of backlog to cover in parallel.\n\n${content.catchup}\n\nYou don't need to redo every DPP from the backlog — just watch the theory recordings at 2× speed and do the key questions. Sunday is your biggest catch-up window.` });
    }
  }

  // ─── WEDNESDAY (no gym) — 6:30–10:00 PM ───
  else if (dayType === 'wednesday') {
    if (mockType === 'full') {
      // Phase 4-5 Wednesdays: Full Mock evening
      tasks.push({ id: 'mock', label: '🔴 Full CAT Mock — Aarambh/CL (3 hrs)', icon: '🎯', color: '#ff5050', detail: '6:30–9:30 PM. Exact CAT conditions.', hours: 3, info: `${blockLine}\n\nFull 3-hour CAT-format mock. No breaks, no phone, no interruptions. Execute your locked exam strategy — don't improvise on mock day. The score is data for tomorrow's analysis, not a verdict on you.` });
      tasks.push({ id: 'analysis', label: 'Mock Analysis — Part 1', icon: '🔍', color: '#f4a261', detail: '9:30–10:00 PM. DILR set-selection review.', hours: 0.5, info: 'Start with DILR tonight: which sets did you attempt vs which you should have? Note set-selection efficiency and any patterns. Continue full analysis (VARC + Quant) before office tomorrow morning.' });
    } else if (mockType === 'mini' || mockType === 'headstart') {
      // Phase 2 Wed: Mini Mock | Phase 3 Wed: Head Start Mock
      const isHs = mockType === 'headstart';
      tasks.push({ id: 'mock', label: isHs ? '🔴 Head Start Mock (2–3 hrs)' : '🔴 Sambhav Mini Mock (1.5 hrs)', icon: '🎯', color: '#ff5050', detail: `6:30–${isHs ? '9:30' : '8:00'} PM. Sambhav Pro ${isHs ? 'Head Start' : 'Mini'} Mock.`, hours: isHs ? 3 : 1.5, info: isHs ? `Head Start Mock (10 available in Sambhav Pro). Full-length format — use this to lock your exam-day strategy before the Aarambh Full Mocks start. Spend 2× the mock time on analysis.` : `Mini Mock (15 available in Sambhav Pro). Shorter format, builds exam temperament and confidence. Focus on accuracy and set-selection discipline, not just speed.` });
      tasks.push({ id: 'analysis', label: 'Mock Analysis', icon: '🔍', color: '#f4a261', detail: isHs ? '9:30–10:00 PM. Continue tomorrow.' : '8:00–9:15 PM.', hours: isHs ? 0.5 : 1.25, info: 'For every wrong answer: concept gap, application error, calculation mistake, or time/selection error? Log in error notebook. Patterns across mocks matter more than individual mistakes.' });
      if (!isHs) {
        tasks.push({ id: 'errorlog', label: '📓 Error Notebook', icon: '📓', color: '#f87171', detail: '9:15–9:30 PM', hours: 0.25, info: 'Log today\'s mock mistakes by type. Update your mock performance tracker.' });
      }
    } else {
      // Phase 1 Wednesday: extended class + DPP block (no sectional yet — too early in syllabus)
      // Phase 2-3 Wednesday without mock: Sectional Test day
      const doSectional = phase >= 2;
      if (doSectional) {
        tasks.push({ id: 'sectional', label: '⏱️ Sectional Test (Sambhav Pro — 40 min)', icon: '⏱️', color: '#70d070', detail: '6:30–7:10 PM. Rotate VARC/LRDI/QA weekly.', hours: 0.67, info: `Sambhav Pro has 105 sectional tests — use one per Wednesday. Rotate which section you test each week (VARC this week → LRDI next → QA after). Focus on accuracy and selection efficiency, not just raw score.` });
        tasks.push({ id: 'analysis', label: 'Sectional Analysis', icon: '🔍', color: '#f4a261', detail: '7:10–7:50 PM.', hours: 0.67, info: 'Every wrong answer: which question type? Why wrong? Log it. This sectional analysis is more valuable than the mock itself — it tells you exactly what to fix before the next attempt.' });
      }
      tasks.push({ id: 'qa_class', label: `🎬 QA Recorded Class — ${content.qa}`, icon: '🔢', color: '#fb923c', detail: doSectional ? '7:50–8:35 PM. Watch at speed.' : '6:30–7:15 PM.', hours: 0.75, info: `Today's QA topic: ${content.qa}\n\n${blockLine}\n\nWatch at 1.5–2× speed. No gym tonight means you have more dedicated study time — use the extra 30 min for a deeper DPP session.` });
      tasks.push({ id: 'qa_dpp', label: 'QA DPP', icon: '📝', color: '#f97316', detail: doSectional ? '8:35–9:05 PM.' : '7:15–7:50 PM.', hours: 0.5, info: `Complete today's QA DPP from Sambhav Pro. For every mistake, log the approach in your error notebook.` });
      tasks.push({ id: 'lrdi_dpp', label: `LRDI Practice — ${content.lrdi}`, icon: '🧩', color: '#a78bfa', detail: doSectional ? '9:05–9:45 PM.' : '7:50–8:30 PM.', hours: 0.67, info: `LRDI focus: ${content.lrdi}. Attempt 1–2 sets from the DPP. Wednesday's extra time (no gym) means you can actually finish sets properly instead of rushing.` });
      tasks.push({ id: 'errorlog', label: '📓 Error Notebook', icon: '📓', color: '#f87171', detail: doSectional ? '9:45–10:00 PM.' : '8:30–8:45 PM.', hours: 0.25, info: 'Classify and log all mistakes from today\'s DPPs' + (doSectional ? ' and sectional' : '') + '.' });
      if (content.catchup) {
        tasks.push({ id: 'catchup', label: `🔄 Catch-Up: ${content.catchup.split('.')[0]}`, icon: '🔄', color: '#34d399', detail: 'Watch backlog sessions at 2× speed.', hours: 0.5, info: content.catchup });
      }
    }
  }

  // ─── SUNDAY (Gym + Mega Study Day) ───
  else if (dayType === 'sunday') {
    if (mockType === 'full') {
      tasks.push({ id: 'mock', label: '🔴 Full CAT Mock (9 AM–12 PM)', icon: '🎯', color: '#ff5050', detail: 'Exact CAT conditions, 3 hrs.', hours: 3, info: `${blockLine}\n\nFull 3-hour mock right after gym — this is your most realistic rehearsal since you have the whole day after for analysis. Execute your strategy. Don't improvise.` });
      tasks.push({ id: 'analysis', label: 'Deep Mock Analysis (2× mock time)', icon: '🔍', color: '#f4a261', detail: '1:00–4:30 PM. Every wrong answer.', hours: 3.5, info: 'Core rule: spend 2× the mock time on analysis. For every wrong answer: (1) concept, calculation, or time/selection error? (2) DILR: was set selection itself the problem? (3) What did you correctly skip vs what should you have skipped? The score improvement lives in this step.' });
      tasks.push({ id: 'targeted', label: 'Weak-Area Sprint', icon: '🎯', color: '#fb923c', detail: '4:30–6:30 PM.', hours: 2, info: 'Pick the single biggest leak exposed by today\'s mock analysis and drill it hard for 2 hours — not spread thin, one focus. Fix the biggest leak first.' });
      tasks.push({ id: 'errorlog', label: '📓 Error Log + Strategy Update', icon: '📓', color: '#f87171', detail: '6:30–7:30 PM.', hours: 1, info: 'Log mock findings. If a pattern is emerging across mocks (same mistake type, same section over-running), update your exam-day strategy notes now while it\'s fresh.' });
    } else if (mockType === 'mini') {
      tasks.push({ id: 'mock', label: '🔴 Sambhav Mini Mock (9:00–10:30 AM)', icon: '🎯', color: '#ff5050', detail: '~1.5 hrs. Builds mock temperament.', hours: 1.5, info: `${blockLine}\n\nMini Mock (15 available in Sambhav Pro). Treat it with the same discipline as a full 3-hr mock — no shortcuts, no looking things up. Focus on selection and accuracy, not raw speed.` });
      tasks.push({ id: 'analysis', label: 'Mini Mock Analysis', icon: '🔍', color: '#f4a261', detail: '10:30 AM–1:00 PM.', hours: 2.5, info: 'Spend 2× the mock time on analysis even for mini mocks. This habit compounds across all 15 mini + 10 head start + 20 full mocks. Every mistake classified by type.' });
      tasks.push({ id: 'qa_class', label: `🎬 QA + LRDI Classes (at speed)`, icon: '🔢', color: '#fb923c', detail: '2:00–4:00 PM.', hours: 2, info: `QA topic: ${content.qa}. LRDI: ${content.lrdi}. Watch both at 1.5–2× speed and do quick DPPs. Today's mock takes priority — classes are secondary on mock Sundays.` });
      tasks.push({ id: 'varc', label: `📖 VARC Practice`, icon: '📖', color: '#60a5fa', detail: '4:00–5:30 PM.', hours: 1.5, info: `VARC: ${content.varc}. 1–2 RC passages + VA questions. Keep it lighter today since mock analysis was the main event.` });
      tasks.push({ id: 'errorlog', label: '📓 Error Notebook + Week Review', icon: '📓', color: '#f87171', detail: '5:30–6:00 PM.', hours: 0.5, info: 'Log mock mistakes + the week\'s error patterns together. Look for repeating mistakes across multiple days.' });
      if (content.catchup) {
        tasks.push({ id: 'catchup', label: `🔄 CATCH-UP PRIORITY — ${content.catchup.split('.')[0]}`, icon: '🔄', color: '#34d399', detail: 'Sunday is your biggest catch-up window — morning slot before mock.', hours: 1, info: `Sunday catch-up block (8:30–9:00 AM before mock):\n\n${content.catchup}` });
      }
    } else if (mockType === 'headstart') {
      tasks.push({ id: 'mock', label: '🔴 Head Start Mock (9 AM–12 PM)', icon: '🎯', color: '#ff5050', detail: 'Full-length Sambhav Head Start Mock, 3 hrs.', hours: 3, info: `${blockLine}\n\nHead Start Mock (10 available). Full-length format — closest thing to the real CAT before the Aarambh Full Mocks start. Use this to lock your final exam-day strategy.` });
      tasks.push({ id: 'analysis', label: 'Head Start Mock Analysis', icon: '🔍', color: '#f4a261', detail: '1:00–4:00 PM.', hours: 3, info: 'Spend 3 hours on analysis. By this stage you should be deep into mock patterns — look at which question TYPES keep coming up in your error log, not just individual mistakes.' });
      tasks.push({ id: 'targeted', label: 'Targeted Fix Session', icon: '🎯', color: '#fb923c', detail: '4:00–5:30 PM.', hours: 1.5, info: 'One focused drill on today\'s single biggest weakness exposed by the Head Start Mock analysis.' });
      tasks.push({ id: 'errorlog', label: '📓 Error Log + Strategy Notes', icon: '📓', color: '#f87171', detail: '5:30–6:30 PM.', hours: 1, info: 'Log mistakes, update your exam-day strategy. You have roughly 2 weeks before Full Mocks — this is when to finalize your approach to each section.' });
    } else {
      // Regular Sunday (no mock) — deep content day
      tasks.push({ id: 'qa_class', label: `🎬 QA — 2 Recorded Classes: ${content.qa}`, icon: '🔢', color: '#fb923c', detail: '8:30–11:00 AM. Watch at speed + DPP.', hours: 2.5, info: `Today's QA: ${content.qa}\n\n${blockLine}\n\nSunday = your deepest QA session. Watch 2 recorded classes at 1.5–2× speed, then spend 45+ min on the combined DPP. Build concepts first; speed follows automatically.${content.catchup ? '\n\n🔄 CATCH-UP NOTE: ' + content.catchup : ''}` });
      tasks.push({ id: 'lrdi_class', label: `🎬 LRDI — 2 Recorded Classes: ${content.lrdi}`, icon: '🧩', color: '#a78bfa', detail: '11:30 AM–2:00 PM. Watch + attempt 2 full sets.', hours: 2.5, info: `LRDI focus: ${content.lrdi}\n\n${blockLine}\n\nWatch 2 classes at speed. Then attempt 2 complete LRDI sets from the DPP — opening constraint first, every time. This 2.5-hour block is where DILR mastery is actually built.` });
      tasks.push({ id: 'varc', label: `📖 VARC Deep Block — ${content.varc}`, icon: '📖', color: '#60a5fa', detail: '2:30–5:00 PM. RC + VA + Reading.', hours: 2.5, info: `VARC: ${content.varc}\n\n2 RC passages + 8–10 VA questions + 30 min of long-form reading (Aeon / Smithsonian / The Economist). This weekly reading block is what builds raw passage speed over 5 months — the payoff shows up in mocks much later, not immediately.` });
      tasks.push({ id: 'errorlog', label: '📓 Full Week Error Log Review', icon: '📓', color: '#f87171', detail: '5:00–6:00 PM.', hours: 1, info: 'Review all 5 weekdays\' error log entries together. Look for PATTERNS across QA, LRDI, VARC: which topic/question type keeps appearing? That\'s next week\'s priority, not isolated one-off mistakes. Update your formula sheet with this week\'s new entries.' });
    }
  }

  return tasks;
}

function formatDateLabel(dateStr) {
  return toDate(dateStr).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
}
function formatDateShort(dateStr) {
  return toDate(dateStr).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}
function todayStr() { return toStr(new Date()); }
function getLastNDays(n) {
  const days = [];
  const today = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    days.push(toStr(d));
  }
  return days;
}

const WEEKLY_TEMPLATE = [
  { day: 'Sunday', type: 'Gym + Mega Study Day', color: '#60a5fa', items: ['Gym 6–8 AM', 'QA: 2 Recorded Classes + DPP 8:30–11 AM', 'LRDI: 2 Recorded Classes + 2 Sets 11:30 AM–2 PM', 'Lunch break', 'VARC Deep Block: 2 RC + VA + Reading 2:30–5 PM', 'Full Week Error Log Review 5–6 PM', 'Aug–Sep Sundays: Mini/Head Start Mock replaces morning study'] },
  { day: 'Monday', type: 'Gym + Study', color: '#fb923c', items: ['Gym 6–7:30 AM (Push 1 — Chest)', 'Office 9 AM–6 PM', '🎬 QA Recorded Class at speed 6:30–7:15 PM', 'QA Notes + DPP 7:15–7:45 PM', '🎬 LRDI Recorded Class 7:45–8:15 PM', 'LRDI DPP 8:15–8:40 PM', 'VARC RC + Reading 8:40–9:15 PM', '📓 Error Notebook 9:15–9:30 PM'] },
  { day: 'Tuesday', type: 'Gym + Study', color: '#fb923c', items: ['Gym 6–7:30 AM (Pull 1 — Back)', 'Office 9 AM–6 PM', '🎬 QA Recorded Class at speed 6:30–7:15 PM', 'QA Notes + DPP 7:15–7:45 PM', '🎬 LRDI Recorded Class 7:45–8:15 PM', 'LRDI DPP 8:15–8:40 PM', 'VARC RC + Reading 8:40–9:15 PM', '📓 Error Notebook 9:15–9:30 PM'] },
  { day: 'Wednesday', type: 'No Gym — Sectional/Mock', color: '#70d070', items: ['Office 9 AM–6 PM', 'Phase 1 (Jul): QA + LRDI Classes + DPPs 6:30–10 PM', 'Phase 2–3 (Aug–Sep): Sectional Test 40min + Analysis + Classes + DPPs', 'Phase 4–5 (Oct–Nov): Full/Head Start Mock 6:30–9:30 PM + Analysis'] },
  { day: 'Thursday', type: 'Gym + Study', color: '#fb923c', items: ['Gym 6–7:30 AM (Legs)', 'Office 9 AM–6 PM', '🎬 QA Recorded Class at speed 6:30–7:15 PM', 'QA Notes + DPP 7:15–7:45 PM', '🎬 LRDI Recorded Class 7:45–8:15 PM', 'LRDI DPP 8:15–8:40 PM', 'VARC RC + Reading 8:40–9:15 PM', '📓 Error Notebook 9:15–9:30 PM'] },
  { day: 'Friday', type: 'Gym + Study', color: '#fb923c', items: ['Gym 6–7:30 AM (Push 2 — Shoulders)', 'Office 9 AM–6 PM', '🎬 QA Recorded Class at speed 6:30–7:15 PM', 'QA Notes + DPP 7:15–7:45 PM', '🎬 LRDI Recorded Class 7:45–8:15 PM', 'LRDI DPP 8:15–8:40 PM', 'VARC RC + Reading 8:40–9:15 PM', '📓 Error Notebook 9:15–9:30 PM'] },
  { day: 'Saturday', type: '🔥 Abs Only — Rest Day', color: '#f4a261', items: ['Gym (abs only): Hanging Leg Raises + Cable Crunches + Plank', 'Zero studying — deliberate rest day', 'Casual reading allowed if you want, nothing CAT-specific required'] },
];

// ═══════════════════════════════════════════════════════
// QA REFERENCE DATA — squares, cubes, powers + mensuration
// ═══════════════════════════════════════════════════════

const SUP_DIGITS = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
function sup(n) { return String(n).split('').map(d => SUP_DIGITS[d] || d).join(''); }

function rangeVals(start, end, fn) {
  const out = [];
  for (let n = start; n <= end; n++) out.push({ label: `${n}${fn === 'sq' ? '²' : '³'}`, value: fn === 'sq' ? n * n : n * n * n });
  return out;
}
function powersOf(base, maxExp) {
  const out = [];
  for (let e = 1; e <= maxExp; e++) out.push({ label: `${base}${sup(e)}`, value: Math.pow(base, e) });
  return out;
}

const SQUARES_1_50 = rangeVals(1, 50, 'sq');
const CUBES_1_20 = rangeVals(1, 20, 'cube');
const POWERS_2 = powersOf(2, 12);
const POWERS_3 = powersOf(3, 8);
const POWERS_5 = powersOf(5, 6);
const POWERS_6 = powersOf(6, 5);
const POWERS_7 = powersOf(7, 4);
const POWERS_11 = powersOf(11, 4);

// ─── Mensuration: solids + plane figures, formulas + tiny inline SVG diagrams ───
const D_STROKE = '#7070a0';
const D_DASH = '#5858a0';

const MENSURATION_SOLIDS = [
  {
    name: 'Cylinder', color: '#fb923c',
    formulas: ['Volume = π r² h', 'Curved Surface Area = 2 π r h', 'Total Surface Area = 2 π r (r + h)'],
    diagram: (
      <svg viewBox="0 0 140 110" width="100%" height="100">
        <ellipse cx="70" cy="22" rx="38" ry="13" stroke={D_STROKE} strokeWidth="1.5" fill="none" />
        <path d="M 32 22 L 32 88 A 38 13 0 0 0 108 88 L 108 22" stroke={D_STROKE} strokeWidth="1.5" fill="none" />
        <line x1="70" y1="22" x2="108" y2="22" stroke="#fb923c" strokeWidth="1.5" strokeDasharray="3,2" />
        <text x="84" y="18" fontSize="11" fill="#fb923c" fontWeight="700">r</text>
        <line x1="118" y1="22" x2="118" y2="88" stroke="#60a5fa" strokeWidth="1.5" />
        <text x="122" y="58" fontSize="11" fill="#60a5fa" fontWeight="700">h</text>
      </svg>
    ),
  },
  {
    name: 'Cone', color: '#a78bfa',
    formulas: ['l = √(r² + h²)', 'Volume = (1/3) π r² h', 'Curved Surface Area = π r l', 'Total Surface Area = π r l + π r²'],
    diagram: (
      <svg viewBox="0 0 140 110" width="100%" height="100">
        <ellipse cx="70" cy="88" rx="38" ry="13" stroke={D_STROKE} strokeWidth="1.5" fill="none" />
        <line x1="70" y1="10" x2="32" y2="88" stroke={D_STROKE} strokeWidth="1.5" />
        <line x1="70" y1="10" x2="108" y2="88" stroke="#a78bfa" strokeWidth="1.5" />
        <text x="92" y="52" fontSize="11" fill="#a78bfa" fontWeight="700">l</text>
        <line x1="70" y1="10" x2="70" y2="88" stroke="#60a5fa" strokeWidth="1.5" strokeDasharray="3,2" />
        <text x="74" y="52" fontSize="11" fill="#60a5fa" fontWeight="700">h</text>
        <line x1="70" y1="88" x2="108" y2="88" stroke="#fb923c" strokeWidth="1.5" strokeDasharray="3,2" />
        <text x="86" y="102" fontSize="11" fill="#fb923c" fontWeight="700">r</text>
      </svg>
    ),
  },
  {
    name: 'Cube', color: '#34d399',
    formulas: ['Volume = a³', 'Lateral Surface Area = 4 a²', 'Total Surface Area = 6 a²'],
    diagram: (
      <svg viewBox="0 0 140 110" width="100%" height="100">
        <polygon points="30,80 30,30 75,20 75,70" stroke={D_STROKE} strokeWidth="1.5" fill="none" />
        <polygon points="75,20 110,32 110,82 75,70" stroke={D_STROKE} strokeWidth="1.5" fill="none" />
        <polygon points="30,80 75,70 110,82 65,92" stroke={D_STROKE} strokeWidth="1.5" fill="none" />
        <text x="10" y="58" fontSize="11" fill="#34d399" fontWeight="700">a</text>
        <line x1="20" y1="30" x2="20" y2="80" stroke="#34d399" strokeWidth="1.5" />
      </svg>
    ),
  },
  {
    name: 'Cuboid', color: '#60a5fa',
    formulas: ['Volume = l × b × h', 'Lateral Surface Area = 2 h (l + b)', 'Total Surface Area = 2 (l·b + b·h + h·l)'],
    diagram: (
      <svg viewBox="0 0 140 110" width="100%" height="100">
        <polygon points="26,82 26,26 68,16 68,72" stroke={D_STROKE} strokeWidth="1.5" fill="none" />
        <polygon points="68,16 116,28 116,84 68,72" stroke={D_STROKE} strokeWidth="1.5" fill="none" />
        <polygon points="26,82 68,72 116,84 74,94" stroke={D_STROKE} strokeWidth="1.5" fill="none" />
        <text x="4" y="56" fontSize="10.5" fill="#60a5fa" fontWeight="700">h</text>
        <text x="88" y="18" fontSize="10.5" fill="#fb923c" fontWeight="700">l</text>
        <text x="98" y="60" fontSize="10.5" fill="#f87171" fontWeight="700">b</text>
      </svg>
    ),
  },
  {
    name: 'Sphere', color: '#f87171',
    formulas: ['Volume = (4/3) π r³', 'Surface Area = 4 π r²'],
    diagram: (
      <svg viewBox="0 0 140 110" width="100%" height="100">
        <circle cx="70" cy="55" r="42" stroke={D_STROKE} strokeWidth="1.5" fill="none" />
        <ellipse cx="70" cy="55" rx="42" ry="13" stroke={D_DASH} strokeWidth="1" strokeDasharray="3,2" fill="none" />
        <line x1="70" y1="55" x2="112" y2="55" stroke="#f87171" strokeWidth="1.5" />
        <text x="86" y="50" fontSize="11" fill="#f87171" fontWeight="700">r</text>
      </svg>
    ),
  },
  {
    name: 'Hemisphere', color: '#2dd4bf',
    formulas: ['Volume = (2/3) π r³', 'Curved Surface Area = 2 π r²', 'Total Surface Area = 3 π r²'],
    diagram: (
      <svg viewBox="0 0 140 110" width="100%" height="100">
        <path d="M 28 65 A 42 42 0 0 1 112 65" stroke={D_STROKE} strokeWidth="1.5" fill="none" />
        <ellipse cx="70" cy="65" rx="42" ry="13" stroke={D_STROKE} strokeWidth="1.5" fill="none" />
        <line x1="70" y1="65" x2="112" y2="65" stroke="#2dd4bf" strokeWidth="1.5" />
        <text x="86" y="62" fontSize="11" fill="#2dd4bf" fontWeight="700">r</text>
      </svg>
    ),
  },
  {
    name: 'Frustum of a Cone', color: '#c084fc',
    formulas: ['l = √(h² + (R − r)²)', 'Volume = (1/3) π h (R² + r² + R r)', 'Curved Surface Area = π (R + r) l', 'Total Surface Area = π (R + r) l + π R² + π r²'],
    diagram: (
      <svg viewBox="0 0 140 110" width="100%" height="100">
        <ellipse cx="70" cy="18" rx="22" ry="9" stroke={D_STROKE} strokeWidth="1.5" fill="none" />
        <ellipse cx="70" cy="88" rx="42" ry="13" stroke={D_STROKE} strokeWidth="1.5" fill="none" />
        <line x1="48" y1="18" x2="28" y2="88" stroke={D_STROKE} strokeWidth="1.5" />
        <line x1="92" y1="18" x2="112" y2="88" stroke="#c084fc" strokeWidth="1.5" />
        <text x="104" y="55" fontSize="10.5" fill="#c084fc" fontWeight="700">l</text>
        <text x="76" y="14" fontSize="10" fill="#fb923c" fontWeight="700">r</text>
        <text x="94" y="84" fontSize="10" fill="#60a5fa" fontWeight="700">R</text>
        <line x1="70" y1="18" x2="70" y2="88" stroke={D_DASH} strokeWidth="1" strokeDasharray="3,2" />
        <text x="52" y="55" fontSize="10.5" fill="#f87171" fontWeight="700">h</text>
      </svg>
    ),
  },
];

const MENSURATION_PLANE = [
  {
    name: 'Rectangle', color: '#fb923c',
    formulas: ['Area = l × b', 'Perimeter = 2 × (l + b)'],
    diagram: (
      <svg viewBox="0 0 140 90" width="100%" height="80">
        <rect x="20" y="20" width="100" height="50" stroke={D_STROKE} strokeWidth="1.5" fill="none" />
        <text x="65" y="16" fontSize="11" fill="#fb923c" fontWeight="700">l</text>
        <text x="8" y="49" fontSize="11" fill="#60a5fa" fontWeight="700">b</text>
      </svg>
    ),
  },
  {
    name: 'Square', color: '#34d399',
    formulas: ['Area = a²', 'Perimeter = 4 × a'],
    diagram: (
      <svg viewBox="0 0 140 90" width="100%" height="80">
        <rect x="35" y="15" width="60" height="60" stroke={D_STROKE} strokeWidth="1.5" fill="none" />
        <text x="60" y="11" fontSize="11" fill="#34d399" fontWeight="700">a</text>
      </svg>
    ),
  },
  {
    name: 'Trapezium (Trapezoid)', color: '#60a5fa',
    formulas: ['Area = ((a + b) / 2) × h', 'Perimeter = a + b + c + d'],
    diagram: (
      <svg viewBox="0 0 140 90" width="100%" height="80">
        <polygon points="45,15 95,15 120,72 20,72" stroke={D_STROKE} strokeWidth="1.5" fill="none" />
        <text x="65" y="11" fontSize="11" fill="#60a5fa" fontWeight="700">a</text>
        <text x="65" y="86" fontSize="11" fill="#fb923c" fontWeight="700">b</text>
        <line x1="45" y1="15" x2="45" y2="72" stroke={D_DASH} strokeWidth="1" strokeDasharray="3,2" />
        <text x="30" y="47" fontSize="10.5" fill="#f87171" fontWeight="700">h</text>
      </svg>
    ),
  },
  {
    name: 'Rhombus', color: '#f87171',
    formulas: ['Area = a × h = (d₁ × d₂) / 2', 'Perimeter = 4 × a'],
    diagram: (
      <svg viewBox="0 0 140 90" width="100%" height="80">
        <polygon points="70,10 115,45 70,80 25,45" stroke={D_STROKE} strokeWidth="1.5" fill="none" />
        <line x1="25" y1="45" x2="115" y2="45" stroke="#fb923c" strokeWidth="1" strokeDasharray="3,2" />
        <text x="88" y="42" fontSize="10" fill="#fb923c" fontWeight="700">d₁</text>
        <line x1="70" y1="10" x2="70" y2="80" stroke="#60a5fa" strokeWidth="1" strokeDasharray="3,2" />
        <text x="74" y="28" fontSize="10" fill="#60a5fa" fontWeight="700">d₂</text>
        <text x="40" y="24" fontSize="11" fill="#f87171" fontWeight="700">a</text>
      </svg>
    ),
  },
  {
    name: 'Parallelogram', color: '#a78bfa',
    formulas: ['Area = base × height = b × h', 'Perimeter = 2 × (a + b)'],
    diagram: (
      <svg viewBox="0 0 140 90" width="100%" height="80">
        <polygon points="40,15 120,15 100,72 20,72" stroke={D_STROKE} strokeWidth="1.5" fill="none" />
        <text x="76" y="11" fontSize="11" fill="#a78bfa" fontWeight="700">b</text>
        <text x="24" y="46" fontSize="11" fill="#fb923c" fontWeight="700">a</text>
        <line x1="40" y1="15" x2="40" y2="72" stroke={D_DASH} strokeWidth="1" strokeDasharray="3,2" />
        <text x="44" y="46" fontSize="10.5" fill="#f87171" fontWeight="700">h</text>
      </svg>
    ),
  },
  {
    name: 'Kite', color: '#2dd4bf',
    formulas: ['Area = (d₁ × d₂) / 2', 'Perimeter = 2 × (a + b)'],
    diagram: (
      <svg viewBox="0 0 140 90" width="100%" height="80">
        <polygon points="70,6 105,35 70,84 35,35" stroke={D_STROKE} strokeWidth="1.5" fill="none" />
        <line x1="70" y1="6" x2="70" y2="84" stroke="#fb923c" strokeWidth="1" strokeDasharray="3,2" />
        <text x="74" y="22" fontSize="10" fill="#fb923c" fontWeight="700">d₁</text>
        <line x1="35" y1="35" x2="105" y2="35" stroke="#60a5fa" strokeWidth="1" strokeDasharray="3,2" />
        <text x="88" y="32" fontSize="10" fill="#60a5fa" fontWeight="700">d₂</text>
        <text x="46" y="18" fontSize="10.5" fill="#2dd4bf" fontWeight="700">a</text>
        <text x="46" y="66" fontSize="10.5" fill="#f87171" fontWeight="700">b</text>
      </svg>
    ),
  },
  {
    name: 'Circle', color: '#f4a261',
    formulas: ['Area = π × r²', 'Circumference (perimeter) = 2 × π × r = π × d'],
    diagram: (
      <svg viewBox="0 0 140 90" width="100%" height="80">
        <circle cx="70" cy="45" r="35" stroke={D_STROKE} strokeWidth="1.5" fill="none" />
        <line x1="70" y1="45" x2="105" y2="45" stroke="#f4a261" strokeWidth="1.5" />
        <text x="82" y="41" fontSize="11" fill="#f4a261" fontWeight="700">r</text>
        <line x1="35" y1="45" x2="105" y2="45" stroke={D_DASH} strokeWidth="1" strokeDasharray="3,2" />
      </svg>
    ),
  },
  {
    name: 'Equilateral Triangle', color: '#c084fc',
    formulas: ['h = (√3 / 2) × a', 'Area = (√3 / 4) × a²', 'Perimeter = 3 × a'],
    diagram: (
      <svg viewBox="0 0 140 90" width="100%" height="80">
        <polygon points="70,10 115,78 25,78" stroke={D_STROKE} strokeWidth="1.5" fill="none" />
        <line x1="70" y1="10" x2="70" y2="78" stroke="#60a5fa" strokeWidth="1" strokeDasharray="3,2" />
        <text x="74" y="48" fontSize="10.5" fill="#60a5fa" fontWeight="700">h</text>
        <text x="46" y="40" fontSize="11" fill="#c084fc" fontWeight="700">a</text>
      </svg>
    ),
  },
];

// ─── Percentages ↔ Fractions: quick-reference conversion tables ───
const PCT_BASIC = [
  { label: '1', value: '100%' },
  { label: '1/2', value: '50%' },
  { label: '1/3', value: '33⅓%' },
  { label: '2/3', value: '66⅔%' },
  { label: '1/4', value: '25%' },
  { label: '1/5', value: '20%' },
  { label: '1/6', value: '16⅔%' },
  { label: '5/6', value: '83⅓%' },
  { label: '1/7', value: '14 2/7%' },
  { label: '1/8', value: '12½%' },
  { label: '1/9', value: '11 1/9%' },
  { label: '1/10', value: '10%' },
  { label: '1/11', value: '9 1/11%' },
  { label: '1/12', value: '8⅓%' },
  { label: '1/13', value: '7 9/13%' },
  { label: '1/14', value: '7 1/7%' },
  { label: '1/15', value: '6⅔%' },
  { label: '1/16', value: '6¼%' },
];

const PCT_SEVENTHS = [
  { label: '1/7', value: '14 2/7% ≈ 14.28%' },
  { label: '2/7', value: '28 4/7% ≈ 28.56%' },
  { label: '3/7', value: '42 6/7% ≈ 42.84%' },
  { label: '4/7', value: '57 1/7% ≈ 57.12%' },
  { label: '5/7', value: '71 3/7% ≈ 71.40%' },
  { label: '6/7', value: '85 5/7% ≈ 85.68%' },
];

const PCT_EIGHTHS = [
  { label: '1/8', value: '12.5%' },
  { label: '1/4', value: '25%' },
  { label: '3/8', value: '37.5%' },
  { label: '1/2', value: '50%' },
  { label: '5/8', value: '62.5%' },
  { label: '3/4', value: '75%' },
  { label: '7/8', value: '87.5%' },
];

const PCT_NINTHS_ELEVENTHS = [
  { label: '1/9', value: '11.11%' },
  { label: '2/9', value: '22.22%' },
  { label: '4/9', value: '44.44%' },
  { label: '1/11', value: '9.09%' },
  { label: '2/11', value: '18.18%' },
  { label: '3/11', value: '27.27%' },
  { label: '4/11', value: '36.36%' },
];

export default function App() {
  const [data, setData] = useState({});
  const [selectedDate, setSelectedDate] = useState(todayStr());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [view, setView] = useState('today');
  const [toast, setToast] = useState('');
  const [expandedTask, setExpandedTask] = useState(null);

  useEffect(() => {
    let mounted = true;
    async function load() {
      try {
        const result = await storage.get(STORAGE_KEY);
        if (mounted && result && result.value) {
          const parsed = JSON.parse(result.value);
          // Cleanup: strip any entries before HARD_FLOOR (July 4).
          // Nothing existed before that date in this plan.
          const cleaned = {};
          let hadStaleData = false;
          for (const [dateKey, dayData] of Object.entries(parsed)) {
            if (dateKey >= HARD_FLOOR) {
              cleaned[dateKey] = dayData;
            } else {
              hadStaleData = true;
            }
          }
          setData(cleaned);
          if (hadStaleData) {
            // persist the cleaned version back so it doesn't reappear next load
            storage.set(STORAGE_KEY, JSON.stringify(cleaned)).catch(() => {});
          }
        }
      } catch (e) { /* no data yet */ }
      finally { if (mounted) setLoading(false); }
    }
    load();
    return () => { mounted = false; };
  }, []);

  // Belt-and-suspenders: explicitly force today's date on mount, independent of
  // the useState lazy initializer, in case of any stale-render edge cases.
  useEffect(() => {
    setSelectedDate(todayStr());
  }, []);

  const persist = useCallback(async (newData) => {
    setSaving(true);
    try { await storage.set(STORAGE_KEY, JSON.stringify(newData)); }
    catch (e) { console.error(e); }
    finally { setSaving(false); }
  }, []);

  const toggleTask = (dateStr, taskId) => {
    setData(prev => {
      const dayData = { ...(prev[dateStr] || {}) };
      dayData[taskId] = !dayData[taskId];
      const newData = { ...prev, [dateStr]: dayData };
      persist(newData);
      return newData;
    });
  };

  const tasksForSelected = useMemo(() => getTasksForDate(selectedDate), [selectedDate]);

  // Generate full timetable: one summary row per week from PLAN_START to EXAM_DATE
  const allWeeks = useMemo(() => {
    const weeks = [];
    let cursor = toDate(PLAN_START);
    // Align to the Sunday of the start week
    while (cursor.getDay() !== 0) cursor.setDate(cursor.getDate() - 1);
    let weekNum = 1;
    while (toStr(cursor) <= EXAM_DATE) {
      const sunDate = toStr(cursor);
      const satDate = toStr(new Date(cursor.getTime() + 6 * 86400000));
      const midWeekDate = toStr(new Date(cursor.getTime() + 3 * 86400000)); // Wednesday, for topic lookup
      const phase = getPhase(sunDate > PLAN_START ? sunDate : PLAN_START);
      const weekContent = getSambhavWeekContent(midWeekDate, phase);
      const hasMockSun = isMockDay(sunDate);
      const hasMockWed = isMockDay(midWeekDate);
      weeks.push({
        weekNum, sunDate, satDate, phase,
        qaContent: weekContent.qa,
        lrdiContent: weekContent.lrdi,
        varcContent: weekContent.varc,
        hasCatchup: !!weekContent.catchup,
        hasMockSun, hasMockWed,
        isPastWeek: satDate < todayStr(),
        isCurrentWeek: sunDate <= todayStr() && satDate >= todayStr(),
      });
      cursor.setDate(cursor.getDate() + 7);
      weekNum++;
    }
    return weeks;
  }, []);

  const dayCompletion = (dateStr) => {
    const tasks = getTasksForDate(dateStr);
    const required = tasks.filter(t => !t.optional);
    if (required.length === 0) {
      // Saturday off day — completion is N/A, treat as neutral (not counted against streak)
      return { done: 0, total: 0, pct: -1 };
    }
    const dayData = data[dateStr] || {};
    const done = required.filter(t => dayData[t.id]).length;
    return { done, total: required.length, pct: Math.round((done / required.length) * 100) };
  };

  const dayHours = (dateStr) => {
    const tasks = getTasksForDate(dateStr).filter(t => !t.optional);
    const planned = tasks.reduce((sum, t) => sum + (t.hours || 0), 0);
    const dayData = data[dateStr] || {};
    const completed = tasks.filter(t => dayData[t.id]).reduce((sum, t) => sum + (t.hours || 0), 0);
    return { planned: Math.round(planned * 10) / 10, completed: Math.round(completed * 10) / 10 };
  };

  // Total planned + completed hours for every phase, computed once across the whole plan
  const phaseHoursTotal = useMemo(() => {
    const totals = { 1: { planned: 0, completed: 0 }, 2: { planned: 0, completed: 0 }, 3: { planned: 0, completed: 0 }, 4: { planned: 0, completed: 0 }, 5: { planned: 0, completed: 0 } };
    let cursor = toDate(PLAN_START);
    const end = toDate(EXAM_DATE);
    while (cursor <= end) {
      const ds = toStr(cursor);
      const p = getPhase(ds);
      const h = dayHours(ds);
      totals[p].planned += h.planned;
      totals[p].completed += h.completed;
      cursor.setDate(cursor.getDate() + 1);
    }
    for (const p of [1, 2, 3, 4, 5]) {
      totals[p].planned = Math.round(totals[p].planned * 10) / 10;
      totals[p].completed = Math.round(totals[p].completed * 10) / 10;
    }
    return totals;
  }, [data]);

  const isFullDay = (dateStr) => {
    const { pct } = dayCompletion(dateStr);
    return pct === 100 || pct === -1; // Saturday off counts as "not breaking streak"
  };

  const calcStreak = () => {
    let streak = 0;
    let d = new Date();
    while (true) {
      const ds = toStr(d);
      if (ds < HARD_FLOOR) break;
      if (isFullDay(ds)) {
        const { pct } = dayCompletion(ds);
        if (pct !== -1) streak++; // don't increment on off-days, but don't break either
        d.setDate(d.getDate() - 1);
      } else break;
    }
    return streak;
  };

  const calcLongestStreak = () => {
    const allDates = Object.keys(data).sort();
    if (allDates.length === 0) return 0;
    let longest = 0, current = 0, prevDate = null;
    for (const ds of allDates) {
      const { pct } = dayCompletion(ds);
      if (pct === -1) continue; // skip off days in counting but don't reset
      if (pct !== 100) { current = 0; prevDate = null; continue; }
      if (prevDate) {
        const diff = daysBetween(prevDate, ds);
        current = diff <= 2 ? current + 1 : 1; // allow 1 off-day gap
      } else current = 1;
      longest = Math.max(longest, current);
      prevDate = ds;
    }
    return longest;
  };

  const last30 = getLastNDays(30).filter(d => d >= HARD_FLOOR);
  const last7 = getLastNDays(7).filter(d => d >= HARD_FLOOR);
  const weekCompletionAvg = () => {
    const vals = last7.map(d => dayCompletion(d).pct).filter(p => p !== -1);
    if (vals.length === 0) return 0;
    return Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
  };

  const totalDaysTracked = Object.keys(data).filter(d => Object.values(data[d]).some(v => v)).length;
  const currentStreak = calcStreak();
  const longestStreak = calcLongestStreak();
  const phase = getPhase(selectedDate);
  const dayType = getDayType(selectedDate);

  const showToast = (msg) => { setToast(msg); setTimeout(() => setToast(''), 2200); };

  const handleToggle = (dateStr, taskId) => {
    const wasOn = !!(data[dateStr]?.[taskId]);
    toggleTask(dateStr, taskId);
    if (!wasOn) {
      const tasks = getTasksForDate(dateStr).filter(t => !t.optional);
      const dayData = data[dateStr] || {};
      const doneAfter = tasks.filter(t => t.id === taskId ? true : dayData[t.id]).length;
      if (doneAfter === tasks.length && tasks.length > 0) showToast('🔥 Full day complete!');
    }
  };

  const navigateDate = (delta) => {
    const d = toDate(selectedDate);
    d.setDate(d.getDate() + delta);
    const ds = toStr(d);
    if (ds >= HARD_FLOOR && ds <= EXAM_DATE) {
      setSelectedDate(ds);
      setExpandedTask(null);
    }
  };

  if (loading) {
    return <div style={{ padding: 40, textAlign: 'center', color: '#888', fontFamily: 'system-ui' }}>Loading your tracker...</div>;
  }

  const selectedCompletion = dayCompletion(selectedDate);
  const selectedHours = dayHours(selectedDate);
  const selectedDayData = data[selectedDate] || {};
  const isOffDay = selectedCompletion.pct === -1;
  const isMock = isMockDay(selectedDate);

  return (
    <div style={{
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      background: '#0a0a12', color: '#e0e0f0', minHeight: '100%',
      maxWidth: 480, margin: '0 auto', borderRadius: 16, overflow: 'hidden',
      border: '1px solid #1e1e32',
    }}>
      {/* Header */}
      <div style={{ background: 'linear-gradient(135deg, #12122a, #1a1a35)', padding: '18px 20px', borderBottom: '2px solid #8b1a1a' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h1 style={{ fontSize: 16, fontWeight: 800, color: '#fff', margin: 0 }}>CAT 2026 Tracker</h1>
            <p style={{ fontSize: 11, color: '#7070a0', margin: '2px 0 0' }}>
              {saving ? 'Saving...' : `Phase ${phase}: ${PHASE_BOUNDS[phase].name} · Today: ${formatDateShort(todayStr())}`}
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#1a0808', padding: '6px 12px', borderRadius: 20, border: '1px solid #5a1010' }}>
            <Flame size={16} color="#ff7070" fill={currentStreak > 0 ? '#ff7070' : 'none'} />
            <span style={{ fontSize: 14, fontWeight: 800, color: '#ff9090' }}>{currentStreak}</span>
          </div>
        </div>

        {/* Daily nutrition targets — Fight Club physique plan */}
        <div style={{
          marginTop: 14, padding: '10px 12px', borderRadius: 9,
          background: '#0c1820', border: '1px solid #1a3a4a',
        }}>
          <div style={{ fontSize: 9, fontWeight: 800, color: '#60a5fa', textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 6 }}>
            🎯 Daily Body Targets · 74 kg → Fight Club Aesthetic
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
            <div style={nutCellStyle}>
              <div style={nutValueStyle('#fb923c')}>1,900–2,300</div>
              <div style={nutLabelStyle}>kcal/day</div>
            </div>
            <div style={nutCellStyle}>
              <div style={nutValueStyle('#f87171')}>120–150g</div>
              <div style={nutLabelStyle}>protein</div>
            </div>
            <div style={nutCellStyle}>
              <div style={nutValueStyle('#2dd4bf')}>300–500</div>
              <div style={nutLabelStyle}>cal deficit</div>
            </div>
            <div style={nutCellStyle}>
              <div style={nutValueStyle('#a78bfa')}>8k–12k</div>
              <div style={nutLabelStyle}>steps/day</div>
            </div>
          </div>
          <div style={{ fontSize: 9.5, color: '#5878a0', marginTop: 7, lineHeight: 1.45 }}>
            Timeline at this rate: ~15% BF by Sep · ~12% BF by Oct · 10–11% (Fight Club) by Nov
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', borderBottom: '1px solid #1e1e30', background: '#0c0c1c' }}>
        {[
          { id: 'today', label: 'Checklist', icon: <CheckCircle2 size={13} /> },
          { id: 'week', label: 'Weekly Plan', icon: <Calendar size={13} /> },
          { id: 'progress', label: 'Progress', icon: <BarChart3 size={13} /> },
          { id: 'numbers', label: 'Squares/Cubes', icon: <Hash size={13} /> },
          { id: 'mensuration', label: 'Mensuration', icon: <Ruler size={13} /> },
          { id: 'full', label: 'Full Timetable', icon: <BookOpen size={13} /> },
        ].map(tab => (
          <button key={tab.id} onClick={() => setView(tab.id)} style={{
            flex: 1, padding: '10px 0', fontSize: 9.5, fontWeight: 700, border: 'none',
            background: view === tab.id ? '#14142a' : 'transparent',
            color: view === tab.id ? '#fff' : '#505070',
            borderBottom: view === tab.id ? '2px solid #8b1a1a' : '2px solid transparent',
            cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 3,
          }}>
            {tab.icon} <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* ─────────── CHECKLIST VIEW ─────────── */}
      {view === 'today' && (
        <div style={{ padding: 18 }}>
          {(() => {
            const isToday = selectedDate === todayStr();
            const isFutureDate = selectedDate > todayStr();
            return (
              <div style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14,
                padding: isToday ? '0' : '8px 10px',
                borderRadius: 12,
                background: isToday ? 'transparent' : (isFutureDate ? '#1a140820' : '#1a080820'),
                border: isToday ? 'none' : `1px solid ${isFutureDate ? '#5a3a0850' : '#5a101050'}`,
              }}>
                <button onClick={() => navigateDate(-1)} disabled={selectedDate <= HARD_FLOOR}
                  style={{ ...navBtnStyle, opacity: selectedDate <= HARD_FLOOR ? 0.3 : 1 }}>
                  <ChevronLeft size={16} />
                </button>
                <div style={{ textAlign: 'center', flex: 1 }}>
                  <div style={{
                    display: 'inline-flex', alignItems: 'center', gap: 6,
                    fontSize: 14, fontWeight: 800, color: isToday ? '#fff' : (isFutureDate ? '#f4a261' : '#ff8080'),
                  }}>
                    {!isToday && <span style={{ fontSize: 10 }}>{isFutureDate ? '⏭️' : '⏮️'}</span>}
                    {isToday ? 'Today' : formatDateShort(selectedDate)}
                  </div>
                  <div style={{ fontSize: 10, color: isToday ? '#6060a0' : (isFutureDate ? '#c89060' : '#c06060'), marginTop: 1 }}>
                    {isToday ? formatDateLabel(selectedDate) : (isFutureDate ? 'Upcoming — preview only' : 'Viewing a past day')}
                  </div>
                  {!isToday && (
                    <button
                      onClick={() => { setSelectedDate(todayStr()); setExpandedTask(null); }}
                      style={{
                        marginTop: 6, fontSize: 10, fontWeight: 700, padding: '4px 12px', borderRadius: 20,
                        background: isFutureDate ? '#f4a26122' : '#ff707022',
                        border: `1px solid ${isFutureDate ? '#f4a26160' : '#ff707060'}`,
                        color: isFutureDate ? '#f4a261' : '#ff8080', cursor: 'pointer',
                      }}
                    >
                      ↩ Jump to Today
                    </button>
                  )}
                </div>
                <button onClick={() => navigateDate(1)} disabled={selectedDate >= EXAM_DATE}
                  style={{ ...navBtnStyle, opacity: selectedDate >= EXAM_DATE ? 0.3 : 1 }}>
                  <ChevronRight size={16} />
                </button>
              </div>
            );
          })()}

          {/* Day-type badge */}
          <div style={{ display: 'flex', gap: 6, marginBottom: 14, flexWrap: 'wrap' }}>
            <span style={badgeStyle(dayType === 'saturday-light' ? '#f4a261' : '#60a5fa')}>
              {dayType === 'saturday-light' ? '🔥 Abs Day' : dayType === 'sunday' ? '☀️ Mega Day' : dayType === 'wednesday' ? '🌙 No-Gym Day' : '💪 Gym Day'}
            </span>
            {isMock && <span style={badgeStyle('#ff5050')}>🎯 MOCK DAY</span>}
            <span style={badgeStyle('#7b5ea7')}>Phase {phase}</span>
          </div>

          {!isOffDay && (
            <div style={{ background: '#13131e', borderRadius: 12, padding: 14, marginBottom: 16, border: '1px solid #222238' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: '#9090c0' }}>Today's Progress</span>
                <span style={{ fontSize: 13, fontWeight: 800, color: selectedCompletion.pct === 100 ? '#60d060' : '#f4a261' }}>
                  {selectedCompletion.done}/{selectedCompletion.total}
                </span>
              </div>
              <div style={{ height: 8, background: '#0a0a14', borderRadius: 4, overflow: 'hidden', marginBottom: 10 }}>
                <div style={{
                  height: '100%', width: `${Math.max(0, selectedCompletion.pct)}%`,
                  background: selectedCompletion.pct === 100 ? 'linear-gradient(90deg, #2dd4bf, #60d060)' : 'linear-gradient(90deg, #8b1a1a, #f4a261)',
                  transition: 'width 0.3s ease',
                }} />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, paddingTop: 8, borderTop: '1px solid #1e1e30' }}>
                <span style={{ fontSize: 14 }}>⏱️</span>
                <span style={{ fontSize: 12, color: '#9090c0' }}>
                  {selectedDate <= todayStr() ? 'Studied: ' : 'Planned: '}
                  <strong style={{ color: selectedHours.completed >= selectedHours.planned ? '#60d060' : '#f4a261' }}>
                    {selectedDate <= todayStr() ? selectedHours.completed : selectedHours.planned} hrs
                  </strong>
                  {selectedDate <= todayStr() && <span style={{ color: '#5858a0' }}> / {selectedHours.planned} hrs planned</span>}
                </span>
              </div>
            </div>
          )}

          <div style={{ fontSize: 10, color: '#5050a0', marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.5, fontWeight: 700 }}>
            {isOffDay ? "Saturday — your rule, your rest" : selectedDate > todayStr() ? "Preview only — can't check off future days" : 'Tap whichever you completed — any order, any time of day'}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {tasksForSelected.map(task => {
              const done = !!selectedDayData[task.id];
              const isFuture = selectedDate > todayStr();
              const isExpanded = expandedTask === task.id;
              return (
                <div key={task.id} style={{
                  borderRadius: 10, overflow: 'hidden',
                  background: done ? `${task.color}18` : '#13131e',
                  border: `1px solid ${done ? task.color + '60' : '#222238'}`,
                }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: '13px 14px' }}>
                    {/* Main clickable zone — toggles done */}
                    <div
                      onClick={() => !task.optional && !isFuture && handleToggle(selectedDate, task.id)}
                      style={{ display: 'flex', alignItems: 'flex-start', gap: 12, flex: 1, cursor: task.optional || isFuture ? 'default' : 'pointer', opacity: isFuture ? 0.6 : 1 }}
                    >
                      <span style={{ fontSize: 18, marginTop: 1 }}>{task.icon}</span>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: 13, fontWeight: 600, color: done ? '#fff' : '#a0a0c0' }}>{task.label}</div>
                        {task.detail && <div style={{ fontSize: 10, color: '#5858a0', marginTop: 2 }}>{task.detail}</div>}
                      </div>
                    </div>

                    {/* Info button — independent click zone, doesn't toggle done */}
                    {task.info && (
                      <button
                        onClick={(e) => { e.stopPropagation(); setExpandedTask(isExpanded ? null : task.id); }}
                        style={{
                          width: 26, height: 26, borderRadius: 7, flexShrink: 0, marginTop: 1,
                          border: `1px solid ${isExpanded ? task.color + '80' : '#2a2a45'}`,
                          background: isExpanded ? `${task.color}25` : '#0e0e1a',
                          color: isExpanded ? task.color : '#6868a0',
                          cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                        }}
                        aria-label="What am I doing here?"
                      >
                        <Info size={14} />
                      </button>
                    )}

                    {!task.optional && !isFuture && (
                      <div onClick={() => handleToggle(selectedDate, task.id)} style={{ cursor: 'pointer', marginTop: 1 }}>
                        {done
                          ? <CheckCircle2 size={20} color={task.color} fill={task.color} fillOpacity={0.2} />
                          : <Circle size={20} color="#3a3a55" />}
                      </div>
                    )}
                  </div>

                  {/* Expandable info panel */}
                  {isExpanded && task.info && (
                    <div style={{
                      padding: '0 14px 13px 44px', fontSize: 11.5, color: '#b0b0d0', lineHeight: 1.6,
                      borderTop: `1px solid ${task.color}25`, marginTop: -2, paddingTop: 10,
                    }}>
                      {task.info}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {selectedCompletion.pct === 100 && (
            <div style={{ marginTop: 14, padding: '10px 14px', borderRadius: 10, background: 'linear-gradient(90deg, #0a2a1a, #0a2a25)', border: '1px solid #1a5a40', textAlign: 'center' }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: '#60e0a0' }}>🔥 Full day complete — streak alive</span>
            </div>
          )}
        </div>
      )}

      {/* ─────────── WEEKLY PLAN VIEW ─────────── */}
      {view === 'week' && (
        <div style={{ padding: 18 }}>
          <div style={{ fontSize: 11, color: '#7070a0', marginBottom: 14, lineHeight: 1.5 }}>
            Your reusable weekly shape. Topics rotate by phase (see Checklist for today's exact content) — but this daily time structure stays constant from Jun 21 to Nov 29.
          </div>
          {WEEKLY_TEMPLATE.map(d => (
            <div key={d.day} style={{ background: '#13131e', borderRadius: 10, marginBottom: 10, border: '1px solid #222238', overflow: 'hidden' }}>
              <div style={{ padding: '9px 14px', background: `${d.color}15`, borderBottom: `1px solid ${d.color}30`, display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ fontSize: 12, fontWeight: 800, color: '#fff' }}>{d.day}</span>
                <span style={{ fontSize: 10, fontWeight: 700, color: d.color }}>{d.type}</span>
              </div>
              <div style={{ padding: '10px 14px' }}>
                {d.items.map((item, i) => (
                  <div key={i} style={{ fontSize: 11, color: '#9090b8', padding: '3px 0', display: 'flex', gap: 6 }}>
                    <span style={{ color: d.color }}>›</span> {item}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ─────────── PROGRESS VIEW ─────────── */}
      {view === 'progress' && (
        <div style={{ padding: 18 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 18 }}>
            <StatCard icon={<Flame size={16} color="#ff7070" />} value={currentStreak} label="Current Streak" color="#ff7070" />
            <StatCard icon={<Trophy size={16} color="#f4a261" />} value={longestStreak} label="Longest Streak" color="#f4a261" />
            <StatCard icon={<Target size={16} color="#60a5fa" />} value={`${weekCompletionAvg()}%`} label="This Week Avg" color="#60a5fa" />
            <StatCard icon={<Calendar size={16} color="#a78bfa" />} value={totalDaysTracked} label="Days Active" color="#a78bfa" />
          </div>

          <div style={{ marginBottom: 8, fontSize: 11, fontWeight: 700, color: '#9090c0', textTransform: 'uppercase', letterSpacing: 0.5 }}>Last 30 Days</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(10, 1fr)', gap: 5, marginBottom: 8, background: '#13131e', padding: 12, borderRadius: 10, border: '1px solid #222238' }}>
            {last30.map(ds => {
              const { pct } = dayCompletion(ds);
              const intensity = pct === -1 ? '#1a1428' : pct === 0 ? '#1a1a28' : pct < 40 ? '#3a1a1a' : pct < 80 ? '#5a3a1a' : pct < 100 ? '#3a5a2a' : '#1a6040';
              const isToday = ds === todayStr();
              return (
                <div key={ds} onClick={() => { setSelectedDate(ds); setExpandedTask(null); setView('today'); }}
                  title={`${formatDateShort(ds)}: ${pct === -1 ? 'Rest day' : pct + '%'}`}
                  style={{ aspectRatio: '1', borderRadius: 4, background: intensity, border: isToday ? '1.5px solid #fff' : '1px solid transparent', cursor: 'pointer' }} />
              );
            })}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 18, fontSize: 9, color: '#6060a0' }}>
            <span>Less</span>
            <div style={{ width: 10, height: 10, borderRadius: 2, background: '#1a1a28' }} />
            <div style={{ width: 10, height: 10, borderRadius: 2, background: '#3a1a1a' }} />
            <div style={{ width: 10, height: 10, borderRadius: 2, background: '#5a3a1a' }} />
            <div style={{ width: 10, height: 10, borderRadius: 2, background: '#3a5a2a' }} />
            <div style={{ width: 10, height: 10, borderRadius: 2, background: '#1a6040' }} />
            <span>Full</span>
            <div style={{ width: 10, height: 10, borderRadius: 2, background: '#1a1428', marginLeft: 6 }} />
            <span>Rest day</span>
          </div>

          <div style={{ marginBottom: 8, fontSize: 11, fontWeight: 700, color: '#9090c0', textTransform: 'uppercase', letterSpacing: 0.5 }}>This Week — By Category</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {['gym', 'qa_class', 'qa_dpp', 'lrdi_class', 'lrdi_dpp', 'varc', 'errorlog', 'mock'].map(cat => {
              const doneCount = last7.filter(d => data[d]?.[cat]).length;
              const possibleCount = last7.filter(d => getTasksForDate(d).some(t => t.id === cat)).length;
              if (possibleCount === 0) return null;
              const pct = Math.round((doneCount / possibleCount) * 100);
              const meta = { gym: ['🏋️ Gym', '#2dd4bf'], varc: ['📖 VARC', '#60a5fa'], qa_class: ['🔢 QA Class', '#fb923c'], qa_dpp: ['📝 QA DPP', '#f97316'], lrdi_class: ['🧩 LRDI Class', '#a78bfa'], lrdi_dpp: ['🧩 LRDI DPP', '#8b5cf6'], errorlog: ['📝 Error Log', '#f87171'], mock: ['🎯 Mocks', '#ff5050'] }[cat];
              return (
                <div key={cat} style={{ background: '#13131e', borderRadius: 8, padding: '9px 12px', border: '1px solid #222238' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 5 }}>
                    <span style={{ fontSize: 11, fontWeight: 600, color: '#c0c0e0' }}>{meta[0]}</span>
                    <span style={{ fontSize: 11, fontWeight: 700, color: meta[1] }}>{doneCount}/{possibleCount}</span>
                  </div>
                  <div style={{ height: 5, background: '#0a0a14', borderRadius: 3, overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${pct}%`, background: meta[1] }} />
                  </div>
                </div>
              );
            })}
          </div>

          {currentStreak === 0 && totalDaysTracked > 0 && (
            <div style={{ marginTop: 16, padding: '12px 14px', borderRadius: 10, background: '#1a1408', border: '1px solid #5a3a08', textAlign: 'center' }}>
              <span style={{ fontSize: 12, color: '#f4a261', fontWeight: 600 }}>Streak reset — that's fine. Today's a fresh start.</span>
            </div>
          )}
        </div>
      )}

      {/* ─────────── SQUARES / CUBES / POWERS VIEW ─────────── */}
      {view === 'numbers' && (
        <div style={{ padding: 18 }}>
          <div style={{ fontSize: 11, color: '#7070a0', marginBottom: 16, lineHeight: 1.5 }}>
            Quick-reference squares, cubes and powers — memorize for QA speed.
          </div>
          <NumberSection title="Squares (1–50)" color="#fb923c" pairs={SQUARES_1_50} columns={5} />
          <NumberSection title="Cubes (1–20)" color="#60a5fa" pairs={CUBES_1_20} columns={5} />
          <NumberSection title="Powers of 2 (2¹–2¹²)" color="#a78bfa" pairs={POWERS_2} columns={4} />
          <NumberSection title="Powers of 3 (3¹–3⁸)" color="#2dd4bf" pairs={POWERS_3} columns={4} />
          <NumberSection title="Powers of 5 (5¹–5⁶)" color="#f87171" pairs={POWERS_5} columns={3} />
          <NumberSection title="Powers of 6 (6¹–6⁵)" color="#f4a261" pairs={POWERS_6} columns={5} />
          <NumberSection title="Powers of 7 (7¹–7⁴)" color="#34d399" pairs={POWERS_7} columns={4} />
          <NumberSection title="Powers of 11 (11¹–11⁴)" color="#c084fc" pairs={POWERS_11} columns={4} />
        </div>
      )}

      {/* ─────────── MENSURATION FORMULAS VIEW ─────────── */}
      {view === 'mensuration' && (
        <div style={{ padding: 18 }}>
          <div style={{ fontSize: 11, color: '#7070a0', marginBottom: 16, lineHeight: 1.5 }}>
            Volume / surface area / area / perimeter formulas with quick diagrams.
          </div>
          <div style={{ marginBottom: 8, fontSize: 11, fontWeight: 700, color: '#9090c0', textTransform: 'uppercase', letterSpacing: 0.5 }}>Solids</div>
          {MENSURATION_SOLIDS.map(shape => <MensurationCard key={shape.name} shape={shape} />)}
          <div style={{ margin: '14px 0 8px', fontSize: 11, fontWeight: 700, color: '#9090c0', textTransform: 'uppercase', letterSpacing: 0.5 }}>Plane Figures</div>
          {MENSURATION_PLANE.map(shape => <MensurationCard key={shape.name} shape={shape} />)}

          <div style={{ margin: '14px 0 8px', fontSize: 11, fontWeight: 700, color: '#9090c0', textTransform: 'uppercase', letterSpacing: 0.5 }}>Percentages ↔ Fractions</div>
          <NumberSection title="Basic Conversions" color="#2dd4bf" pairs={PCT_BASIC} columns={3} />
          <NumberSection title="Multiples of 1/7" color="#34d399" pairs={PCT_SEVENTHS} columns={2} />
          <NumberSection title="Eighths" color="#f4a261" pairs={PCT_EIGHTHS} columns={3} />
          <NumberSection title="Ninths & Elevenths" color="#c084fc" pairs={PCT_NINTHS_ELEVENTHS} columns={3} />
        </div>
      )}

      {/* ─────────── FULL TIMETABLE VIEW ─────────── */}
      {view === 'full' && (
        <div style={{ padding: 18 }}>
          <div style={{ fontSize: 11, color: '#7070a0', marginBottom: 16, lineHeight: 1.5 }}>
            Every week from Jun 21 to Nov 29, grouped by phase. Tap any week to jump to its Sunday in the Checklist tab.
          </div>

          {[1, 2, 3, 4, 5].map(phaseNum => {
            const weeksInPhase = allWeeks.filter(w => w.phase === phaseNum);
            if (weeksInPhase.length === 0) return null;
            const ph = PHASE_BOUNDS[phaseNum];
            const phaseColors = { 1: '#2dd4bf', 2: '#60a5fa', 3: '#f4a261', 4: '#ff5050', 5: '#c084fc' };
            const color = phaseColors[phaseNum];
            return (
              <div key={phaseNum} style={{ marginBottom: 20 }}>
                <div style={{
                  display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8,
                  borderLeft: `4px solid ${color}`, paddingLeft: 10,
                }}>
                  <span style={{ fontSize: 10, fontWeight: 800, color, background: `${color}20`, padding: '2px 8px', borderRadius: 8 }}>
                    PHASE {phaseNum}
                  </span>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 12, fontWeight: 800, color: '#fff' }}>{ph.name}</div>
                    <div style={{ fontSize: 9.5, color: '#6060a0' }}>{ph.label}</div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: 11, fontWeight: 800, color }}>
                      {phaseHoursTotal[phaseNum].completed} / {phaseHoursTotal[phaseNum].planned}
                    </div>
                    <div style={{ fontSize: 8.5, color: '#5858a0' }}>hrs studied</div>
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {weeksInPhase.map(w => (
                    <div
                      key={w.weekNum}
                      onClick={() => { setSelectedDate(w.sunDate > todayStr() ? w.sunDate : (w.satDate >= todayStr() && w.sunDate <= todayStr() ? todayStr() : w.sunDate)); setExpandedTask(null); setView('today'); }}
                      style={{
                        background: w.isCurrentWeek ? `${color}12` : '#13131e',
                        border: `1px solid ${w.isCurrentWeek ? color + '50' : '#222238'}`,
                        borderRadius: 9, padding: '10px 12px', cursor: 'pointer',
                        opacity: w.isPastWeek ? 0.55 : 1,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 5 }}>
                        <span style={{ fontSize: 11, fontWeight: 700, color: w.isCurrentWeek ? '#fff' : '#a0a0c0' }}>
                          Wk {w.weekNum} · {formatDateShort(w.sunDate)} – {formatDateShort(w.satDate).split(',')[0]}
                        </span>
                        <div style={{ display: 'flex', gap: 4 }}>
                          {w.isCurrentWeek && <span style={{ fontSize: 8, fontWeight: 800, color: '#60d060', background: '#0a2a1a', padding: '2px 6px', borderRadius: 6 }}>NOW</span>}
                          {(w.hasMockSun || w.hasMockWed) && <span style={{ fontSize: 8, fontWeight: 800, color: '#ff8080', background: '#2a0a0a', padding: '2px 6px', borderRadius: 6 }}>🎯 MOCK</span>}
                        </div>
                      </div>
                      <div style={{ fontSize: 10, color: '#7070a0', lineHeight: 1.5 }}>
                        <span style={{ color: '#fb923c' }}>QA:</span> {w.qaContent}<br />
                        <span style={{ color: '#a78bfa' }}>LRDI:</span> {w.lrdiContent}<br />
                        <span style={{ color: '#60a5fa' }}>VARC:</span> {w.varcContent}
                        {w.hasCatchup && <><br /><span style={{ color: '#34d399' }}>🔄 Catch-up week</span></>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}

          <div style={{ marginTop: 8, padding: '12px 14px', borderRadius: 10, background: '#1a0808', border: '1px solid #5a1010', textAlign: 'center' }}>
            <span style={{ fontSize: 11, color: '#ff9090', fontWeight: 700 }}>🎯 CAT 2026 — Sunday, Nov 29</span>
          </div>
        </div>
      )}

      {toast && (
        <div style={{ position: 'fixed', bottom: 20, left: '50%', transform: 'translateX(-50%)', background: '#1a6040', color: '#fff', padding: '10px 20px', borderRadius: 20, fontSize: 13, fontWeight: 700, boxShadow: '0 4px 20px rgba(0,0,0,0.4)', zIndex: 1000 }}>
          {toast}
        </div>
      )}
    </div>
  );
}

const navBtnStyle = { width: 32, height: 32, borderRadius: 8, border: '1px solid #222238', background: '#13131e', color: '#9090c0', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' };
const badgeStyle = (color) => ({ fontSize: 10, fontWeight: 700, padding: '3px 9px', borderRadius: 12, background: `${color}20`, color, border: `1px solid ${color}40` });
const nutCellStyle = { background: '#0a1218', border: '1px solid #1a2a35', borderRadius: 7, padding: '6px 4px', textAlign: 'center' };
const nutValueStyle = (color) => ({ fontSize: 11, fontWeight: 800, color, lineHeight: 1.2 });
const nutLabelStyle = { fontSize: 9, color: '#5060a0', marginTop: 2 };

function NumberSection({ title, color, pairs, columns = 4 }) {
  return (
    <div style={{ marginBottom: 18 }}>
      <div style={{ fontSize: 11, fontWeight: 700, color: '#9090c0', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 }}>{title}</div>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${columns}, 1fr)`, gap: 6 }}>
        {pairs.map((p, i) => (
          <div key={i} style={{ background: '#13131e', border: '1px solid #222238', borderRadius: 7, padding: '6px 4px', textAlign: 'center' }}>
            <div style={{ fontSize: 10.5, color, fontWeight: 700 }}>{p.label}</div>
            <div style={{ fontSize: 11.5, color: '#e0e0f0', fontWeight: 800 }}>{p.value.toLocaleString()}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function MensurationCard({ shape }) {
  return (
    <div style={{ background: '#13131e', borderRadius: 10, marginBottom: 10, border: '1px solid #222238', overflow: 'hidden' }}>
      <div style={{ padding: '9px 14px', background: `${shape.color}15`, borderBottom: `1px solid ${shape.color}30` }}>
        <span style={{ fontSize: 12, fontWeight: 800, color: '#fff' }}>{shape.name}</span>
      </div>
      <div style={{ padding: '10px 14px', display: 'flex', gap: 12, alignItems: 'center' }}>
        <div style={{ flexShrink: 0, width: 100 }}>{shape.diagram}</div>
        <div style={{ flex: 1 }}>
          {shape.formulas.map((f, i) => (
            <div key={i} style={{ fontSize: 11, color: '#9090b8', padding: '3px 0', display: 'flex', gap: 6 }}>
              <span style={{ color: shape.color }}>›</span> {f}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function StatCard({ icon, value, label, color }) {
  return (
    <div style={{ background: '#13131e', borderRadius: 10, padding: 12, border: '1px solid #222238', textAlign: 'center' }}>
      <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 6 }}>{icon}</div>
      <div style={{ fontSize: 20, fontWeight: 800, color }}>{value}</div>
      <div style={{ fontSize: 9.5, color: '#6060a0', marginTop: 2 }}>{label}</div>
    </div>
  );
}
