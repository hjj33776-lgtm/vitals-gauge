/* ════════════════════════════════════════════════════════════
   건강계기판 (VITALS GAUGE) — app.js
   0원 정적 PWA · 모든 기록은 이 브라우저(localStorage)에만 저장
   ════════════════════════════════════════════════════════════ */
(() => {
'use strict';

/* ── 0. 상수 ─────────────────────────────────────────────── */
const LS_KEY = 'gg.vitals.v1';
const DAY = 86400000;
const WEEK_KO = ['일', '월', '화', '수', '목', '금', '토'];
const KIND_LABEL = { bp: '혈압', glucose: '혈당', weight: '체중' };
const SLOTS = ['아침', '낮', '저녁', '자기 전'];

const REF = {
  bpHome: { sys: 135, dia: 85 },
  glu: {
    general: { fasting: [70, 100], post: [70, 140], label: '일반 참고 범위' },
    diabetes: { fasting: [80, 130], post: [70, 180], label: '당뇨 관리 목표' }
  }
};

const DEFAULT_STATE = () => ({
  v: 1,
  settings: { theme: 'auto', big: false, voice: true, glucoseRef: 'general' },
  profile: { name: '', birth: '' },
  logs: [],
  days: {}
});

/* ── 1. 유틸 ─────────────────────────────────────────────── */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const pad = n => String(n).padStart(2, '0');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const dkey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const startOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const hhmm = ts => { const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const dateLabel = d => `${d.getMonth() + 1}/${d.getDate()}(${WEEK_KO[d.getDay()]})`;
const dateLong = d => `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 ${WEEK_KO[d.getDay()]}요일`;
const num1 = v => (Math.round(v * 10) / 10).toFixed(1).replace(/\.0$/, '');
const avg = arr => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function slotForHour(h) {
  if (h >= 4 && h < 11) return '아침';
  if (h >= 11 && h < 17) return '낮';
  if (h >= 17 && h < 22) return '저녁';
  return '자기 전';
}

/* ── 2. 저장 ─────────────────────────────────────────────── */
let state = DEFAULT_STATE();
let storageOK = true;

function load() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return DEFAULT_STATE();
    const p = JSON.parse(raw);
    return sanitize(p);
  } catch (e) {
    storageOK = false;
    return DEFAULT_STATE();
  }
}
function sanitize(p) {
  const s = DEFAULT_STATE();
  if (!p || typeof p !== 'object') return s;
  if (p.settings && typeof p.settings === 'object') {
    const st = p.settings;
    if (['auto', 'light', 'dark'].includes(st.theme)) s.settings.theme = st.theme;
    s.settings.big = !!st.big;
    s.settings.voice = st.voice !== false;
    s.settings.voiceConsent = st.voiceConsent === true;
    if (['general', 'diabetes'].includes(st.glucoseRef)) s.settings.glucoseRef = st.glucoseRef;
  }
  if (p.profile && typeof p.profile === 'object') {
    s.profile.name = String(p.profile.name || '').slice(0, 20);
    s.profile.birth = String(p.profile.birth || '').slice(0, 4);
  }
  if (Array.isArray(p.logs)) {
    s.logs = p.logs.filter(l => l && typeof l === 'object' && l.id && l.ts && KIND_LABEL[l.kind])
      .map(l => {
        const o = { id: /^[A-Za-z0-9_-]{4,40}$/.test(String(l.id)) ? String(l.id) : uid(), ts: Number(l.ts), kind: l.kind };
        if (l.kind === 'bp') {
          o.sys = Number(l.sys); o.dia = Number(l.dia);
          if (l.pulse) o.pulse = Number(l.pulse);
          o.slot = SLOTS.includes(l.slot) ? l.slot : slotForHour(new Date(o.ts).getHours());
        } else {
          o.value = Number(l.value);
          if (l.kind === 'glucose') o.when = l.when === 'post' ? 'post' : 'fasting';
        }
        if (l.note) o.note = String(l.note).slice(0, 200);
        return o;
      })
      .filter(l => Number.isFinite(l.ts) && l.ts > 946684800000 && l.ts < Date.now() + 86400000
        && (l.kind === 'bp'
          ? (l.sys >= 60 && l.sys <= 260 && l.dia >= 30 && l.dia <= 160 && l.sys > l.dia
             && (!l.pulse || (l.pulse >= 30 && l.pulse <= 220)))
          : l.kind === 'glucose'
            ? (l.value >= 20 && l.value <= 700)
            : (l.value >= 20 && l.value <= 300)))
      .sort((a, b) => a.ts - b.ts);
    // 같은 ID가 두 번 들어오면(백업 합치기·중복 내보내기) 한 건만 남긴다
    const seenIds = new Set();
    s.logs = s.logs.filter(l => (seenIds.has(l.id) ? false : (seenIds.add(l.id), true)));
  }
  if (p.days && typeof p.days === 'object') {
    Object.keys(p.days).forEach(k => {
      const d = p.days[k];
      if (!d || typeof d !== 'object' || !/^\d{4}-\d{2}-\d{2}$/.test(k)) return;
      const med = m => (m === true ? true : m === false ? false : null);
      s.days[k] = {
        med: { m: med(d.med && d.med.m), e: med(d.med && d.med.e) },
        mood: ['좋음', '보통', '나쁨'].includes(d.mood) ? d.mood : '',
        note: String(d.note || '').slice(0, 200)
      };
    });
  }
  return s;
}
function persist() {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(state));
    storageOK = true;
    return true;
  } catch (e) {
    storageOK = false;
    return false;
  }
}
const SAVE_FAIL = '저장하지 못했어요. 브라우저 저장 공간이 가득 찼을 수 있어요. 설정에서 JSON 백업 후 오래된 기록을 정리해 주세요.';
const snapState = () => JSON.stringify(state);
/** 저장 실패 시 화면 상태를 되돌리고 실패를 알린다(성공 여부 반환). */
function saveWith(mutate, failMsg = SAVE_FAIL) {
  const snap = snapState();
  mutate();
  if (persist()) return true;
  state = JSON.parse(snap);
  if (typeof renderAll === 'function') renderAll();
  toast(failMsg, null, 6500);
  return false;
}

/* ── 3. 계산 ─────────────────────────────────────────────── */
function bpBand(sys, dia) {
  if (!(sys > 0) || !(dia > 0)) return null;
  if (sys >= REF.bpHome.sys || dia >= REF.bpHome.dia) return 'high';
  if (sys < 90 || dia < 60) return 'low';
  return 'ok';
}
function gluBand(value, when) {
  if (!(value > 0)) return null;
  const refKey = state.settings.glucoseRef;
  const cfg = REF.glu[refKey];
  const [lo, hi] = when === 'post' ? cfg.post : cfg.fasting;
  // 당뇨 관리 공복 목표는 '80~130'이라 130도 목표 안. 나머지는 '미만' 기준.
  const hiInclusive = refKey === 'diabetes' && when !== 'post';
  if (value < lo) return 'low';
  if (hiInclusive ? value > hi : value >= hi) return 'high';
  return 'ok';
}
function bandText(band) {
  return band === 'ok' ? '참고 범위 안'
    : band === 'high' ? '참고 범위보다 높음'
      : band === 'low' ? '참고 범위보다 낮음' : '';
}
/** 너무 높거나 낮은 값에 대한 안전 안내(진단·처방 아님, 응급 대응 안내) */
function safetyNote(kind, v) {
  if (kind === 'bp') {
    const { sys, dia } = v;
    if (sys >= 180 || dia >= 120) {
      return '매우 높게 나왔어요. 두통·가슴 통증·숨참·말이 어눌해지거나 한쪽 힘이 빠지면 다시 재지 말고 바로 119에 연락하세요. 그런 증상이 없으면 5분 쉬었다가 다시 재고, 그래도 180/120 이상이면 의료진에게 연락하세요.';
    }
    if (sys < 90 || dia < 60) {
      return '많이 낮게 나왔어요. 어지럽거나 힘이 빠지면 눕고, 증상이 계속되거나 정신이 흐려지면 의료진이나 119에 연락하세요.';
    }
    if (sys <= 92 || dia <= 62) {
      return '낮은 경계예요(90/60 이 참고선). 어지럽거나 식은땀·힘이 빠지면 눕고, 증상이 있으면 의료진과 상담하세요.';
    }
    return '';
  }
  if (kind === 'glucose') {
    if (v >= 300) {
      return '300 이상으로 매우 높아요. 물을 마시고 다시 재어 보세요. 300 이상이 계속되면 응급실 방문 또는 119에 연락하세요(케톤 검사 필요). 메스꺼움·구토·복통·입에서 과일 냄새·숨이 가쁜 증상이 있으면 바로 119입니다.';
    }
    if (v >= 250) {
      const dm = state.settings.glucoseRef === 'diabetes'
        ? ' 당뇨 관리 중이면 250 이상에서도 케톤 검사가 필요할 수 있어요.' : '';
      return '매우 높게 나왔어요. 물을 마시고 다시 재어 보세요. 250 이상이 계속되면 의료진에게 알리세요.' + dm
        + ' 메스꺼움·구토·복통·입에서 과일 냄새·숨이 가쁜 증상이 있으면 케톤산증일 수 있으니 바로 119에 연락하세요.';
    }
    if (v < 70) {
      return '70 미만이면 저혈당일 수 있어요. 의식이 있고 삼킬 수 있으면 당분 15g(주스 반 컵·사탕 3~4개)을 먹고 15분 뒤 다시 재세요. 15분 뒤에도 70 미만이면 당분 15g을 한 번 더 먹고 의료진에게 연락하세요. 의식이 흐리거나 삼키기 어려우면 아무것도 먹이지 말고 바로 119에 연락하세요.';
    }
    if (v <= 75) {
      return '낮은 편이에요. 떨림·식은땀·어지럼이 있으면 당분 15g을 먹고 15분 뒤 다시 재세요. 의식이 흐리거나 삼키기 어려우면 바로 119에 연락하세요.';
    }
    return '';
  }
  return '';
}
function bandTitle(kind, band) {
  if (kind === 'bp') {
    const r = REF.bpHome;
    return `가정혈압 일반 기준 ${r.sys}/${r.dia} mmHg와 비교한 표시입니다. 판정이 아닙니다.`;
  }
  const r = REF.glu[state.settings.glucoseRef];
  return `${r.label}(${r.fasting[0]}~${r.fasting[1]} · 식후 ${r.post[1]} 미만)와 비교한 표시입니다. 판정이 아닙니다.`;
}

/** 특정 기간 통계 */
function statsBetween(from, to) {
  const logs = state.logs.filter(l => l.ts >= from && l.ts <= to);
  const bp = logs.filter(l => l.kind === 'bp');
  const gl = logs.filter(l => l.kind === 'glucose');
  const wt = logs.filter(l => l.kind === 'weight');
  const pickBp = arr => ({
    n: arr.length,
    sys: avg(arr.map(l => l.sys)),
    dia: avg(arr.map(l => l.dia))
  });
  const morning = bp.filter(l => l.slot === '아침');
  const evening = bp.filter(l => l.slot === '저녁' || l.slot === '자기 전');
  const midday = bp.filter(l => l.slot === '낮');
  const fast = gl.filter(l => l.when === 'fasting');
  const post = gl.filter(l => l.when === 'post');
  const dayKeys = new Set(logs.map(l => dkey(new Date(l.ts))));
  const medDays = new Set();
  Object.keys(state.days).forEach(k => {
    const d = state.days[k];
    const t = parseKey(k).getTime();
    if (t >= from && t <= to && (d.med.m !== null || d.med.e !== null)) medDays.add(k);
  });
  return {
    logs, bp, gl, wt,
    bpN: bp.length, glN: gl.length, wtN: wt.length,
    all: pickBp(bp), morning: pickBp(morning), evening: pickBp(evening), midday: pickBp(midday),
    pulse: avg(bp.filter(l => l.pulse).map(l => l.pulse)),
    fasting: { n: fast.length, v: avg(fast.map(l => l.value)) },
    post: { n: post.length, v: avg(post.map(l => l.value)) },
    weight: {
      n: wt.length,
      last: wt.length ? wt[wt.length - 1].value : null,
      first: wt.length ? wt[0].value : null,
      avg: avg(wt.map(l => l.value))
    },
    days: dayKeys.size,
    medDays: medDays.size
  };
}

/** 하루 단위 묶음 (기록지 표·그래프용) */
function dayMapFrom(from, to) {
  const logs = state.logs.filter(l => l.ts >= from && l.ts <= to);
  const map = new Map();
  const get = k => {
    if (!map.has(k)) map.set(k, { key: k, bp: { 아침: [], 낮: [], 저녁: [], '자기 전': [] }, glu: { fasting: [], post: [] }, wt: [] });
    return map.get(k);
  };
  logs.forEach(l => {
    const k = dkey(new Date(l.ts));
    const d = get(k);
    if (l.kind === 'bp') d.bp[l.slot].push(l);
    else if (l.kind === 'glucose') d.glu[l.when].push(l);
    else d.wt.push(l);
  });
  return map;
}

/* ── 4. 숫자 읽기(음성) ──────────────────────────────────── */
const KO_D = { 일: 1, 이: 2, 삼: 3, 사: 4, 오: 5, 육: 6, 칠: 7, 팔: 8, 구: 9, 공: 0, 영: 0, 빵: 0 };
const KO_U = { 십: 10, 백: 100, 천: 1000 };

function parseKoToken(tok) {
  if (!tok) return null;
  if (/^\d+$/.test(tok)) return Number(tok);
  const chars = Array.from(tok);
  if (!chars.every(c => KO_D[c] !== undefined || KO_U[c] !== undefined)) return null;
  // 자리 단위가 없으면 숫자를 하나씩 읽은 것 (예: 일이공 → 120)
  if (!chars.some(c => KO_U[c] !== undefined)) {
    const digits = chars.map(c => KO_D[c]).join('');
    return digits ? Number(digits) : null;
  }
  let total = 0, cur = 0;
  chars.forEach(c => {
    if (KO_U[c]) { total += (cur || 1) * KO_U[c]; cur = 0; }
    else cur = KO_D[c];
  });
  return total + cur;
}

/** "백이십팔에 팔십이" → [128, 82] / "128 82" → [128, 82] */
function parseSpokenKo(text) {
  const s = String(text || '').replace(/(점|쩜)/g, '.');
  const out = [];
  // 아라비아 숫자 먼저
  const digitParts = s.match(/\d+(?:\.\d+)?/g);
  const hasUnitWord = /[십백천]/.test(s);
  if (digitParts && !hasUnitWord) {
    digitParts.forEach(p => out.push(Number(p)));
    return out;
  }
  // '에/하고/와' 같은 연결어를 끊어 준다 ("백이십팔에 팔십이")
  const cleaned = s.replace(/(에서|에다|하고|이랑|랑|와|과|그리고|콤마|쉼표|에|은|는)\s*/g, ' ');
  const tokens = cleaned.split(/[^가-힣\d.]+/).filter(Boolean);
  tokens.forEach(tok => {
    if (/^\d+(?:\.\d+)?$/.test(tok)) { out.push(Number(tok)); return; }
    // 한 토큰이 "백이십팔" 처럼 통째로 or "백이십" + "팔"
    const v = parseKoToken(tok);
    if (v !== null) out.push(v);
  });
  return out;
}

/* ── 5. 마스코트 ─────────────────────────────────────────── */
function mascot(size = 200, idp = 'mg') {
  return `<svg viewBox="0 0 200 200" role="img" aria-label="건강계기판 안내 캐릭터 계기" focusable="false">
  <defs>
    <linearGradient id="${idp}-page" x1="0" y1="0" x2=".4" y2="1"><stop offset="0" stop-color="#FFFDF6"/><stop offset="1" stop-color="#F1E6D3"/></linearGradient>
    <linearGradient id="${idp}-spine" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FF8B7C"/><stop offset="1" stop-color="#D8432F"/></linearGradient>
    <linearGradient id="${idp}-pulse" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#2BD9AE"/><stop offset="1" stop-color="#0C8F72"/></linearGradient>
    <radialGradient id="${idp}-glow" cx=".5" cy=".3" r=".7"><stop offset="0" stop-color="#4BE6BD" stop-opacity=".32"/><stop offset="1" stop-color="#4BE6BD" stop-opacity="0"/></radialGradient>
  </defs>
  <ellipse cx="100" cy="188" rx="44" ry="7" fill="#04191C" opacity=".26"/>
  <circle cx="100" cy="96" r="78" fill="url(#${idp}-glow)"/>
  <path d="M100 44V31" stroke="#E7D8C1" stroke-width="5" stroke-linecap="round"/>
  <circle cx="100" cy="27" r="6.5" fill="#FF8578"/>
  <circle cx="100" cy="27" r="3" fill="#FFD9D1"/>
  <rect x="46" y="42" width="108" height="122" rx="30" fill="url(#${idp}-page)" stroke="#E3D4BD" stroke-width="1.6"/>
  <path d="M76 42H62a16 16 0 0 0-16 16v90a16 16 0 0 0 16 16h14z" fill="url(#${idp}-spine)" opacity=".95"/>
  <path d="M76 42H62a16 16 0 0 0-16 16v90a16 16 0 0 0 16 16h14z" fill="none" stroke="#C03A28" stroke-opacity=".28" stroke-width="1.2"/>
  <g class="mg-eye">
    <ellipse cx="88" cy="97" rx="5.4" ry="6.9" fill="#123033"/>
    <ellipse cx="116" cy="97" rx="5.4" ry="6.9" fill="#123033"/>
    <circle cx="90" cy="94.6" r="1.8" fill="#fff"/>
    <circle cx="118" cy="94.6" r="1.8" fill="#fff"/>
  </g>
  <ellipse cx="78" cy="110" rx="7.2" ry="4.1" fill="#FFB3A6" opacity=".62"/>
  <ellipse cx="126" cy="110" rx="7.2" ry="4.1" fill="#FFB3A6" opacity=".62"/>
  <path d="M90 111q10 8.5 20 0" stroke="#123033" stroke-width="2.8" stroke-linecap="round" fill="none"/>
  <path d="M66 132h11l4.6-8.6 5.6 15.4 4.6-6.8h11.4l3.8-4.4 3.4 4.4h24"
        fill="none" stroke="url(#${idp}-pulse)" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M62 148h76" stroke="#E3D4BD" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="1 7"/>
  <g class="mg-arm" style="transform-origin:148px 122px">
    <path d="M150 122q14-2 20-14" stroke="#EFE1CB" stroke-width="9" stroke-linecap="round" fill="none"/>
    <path d="M150 122q14-2 20-14" stroke="#DCC9AE" stroke-width="1.2" stroke-linecap="round" fill="none" opacity=".5"/>
    <circle cx="172" cy="104" r="8" fill="#FFFCF4" stroke="#E3D4BD" stroke-width="1.4"/>
  </g>
  <path d="M50 122q-14-1-19 10" stroke="#EFE1CB" stroke-width="9" stroke-linecap="round" fill="none"/>
  <circle cx="28" cy="135" r="7.4" fill="#FFFCF4" stroke="#E3D4BD" stroke-width="1.4"/>
  <rect x="76" y="160" width="19" height="11" rx="5.5" fill="#E6D5BC"/>
  <rect x="105" y="160" width="19" height="11" rx="5.5" fill="#E6D5BC"/>
</svg>`;
}
function mascotHead(idp = 'mh') {
  return `<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
  <defs>
    <linearGradient id="${idp}-p" x1="0" y1="0" x2=".4" y2="1"><stop offset="0" stop-color="#FFFDF6"/><stop offset="1" stop-color="#F0E4D1"/></linearGradient>
    <linearGradient id="${idp}-s" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FF8B7C"/><stop offset="1" stop-color="#D8432F"/></linearGradient>
  </defs>
  <rect x="8" y="12" width="48" height="46" rx="16" fill="url(#${idp}-p)" stroke="#E3D4BD" stroke-width="1.4"/>
  <path d="M24 12h-2a14 14 0 0 0-14 14v18a14 14 0 0 0 14 14h2z" fill="url(#${idp}-s)"/>
  <ellipse cx="31" cy="34" rx="3" ry="3.9" fill="#123033"/>
  <ellipse cx="43" cy="34" rx="3" ry="3.9" fill="#123033"/>
  <circle cx="32.2" cy="32.6" r="1" fill="#fff"/>
  <circle cx="44.2" cy="32.6" r="1" fill="#fff"/>
  <path d="M32 41q5 4.4 10 0" stroke="#123033" stroke-width="2.1" stroke-linecap="round" fill="none"/>
  <path d="M27 49h3l2-3.4 2.4 6 2-2.6h3" fill="none" stroke="#12A383" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M32 12V6" stroke="#E7D8C1" stroke-width="3.4" stroke-linecap="round"/>
  <circle cx="32" cy="4.6" r="3.4" fill="#FF8578"/>
</svg>`;
}

/* ── 6. 차트 ─────────────────────────────────────────────── */
/**
 * @param {object} o
 *  w,h : viewBox 크기
 *  xs  : [{key,label}] 날짜 축
 *  series : [{name,color,vals:[num|null],shape?:'dot'|'line', area?:bool, dotted?:bool}]
 *  refs : [{y, label, color}]
 *  yMin,yMax,yStep
 */
function chart(o) {
  const w = o.w || 700, h = o.h || 210;
  const padL = o.padL || 38, padR = o.padR || 34, padT = 12, padB = 24;
  const iw = w - padL - padR, ih = h - padT - padB;
  const xs = o.xs || [];
  const yMin = o.yMin, yMax = o.yMax;
  const Y = v => padT + ih - ((v - yMin) / (yMax - yMin)) * ih;
  const X = i => xs.length <= 1 ? padL + iw / 2 : padL + (i / (xs.length - 1)) * iw;

  const total = (o.series || []).reduce((a, s) => a + s.vals.filter(v => v != null).length, 0);
  if (!total) {
    return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
      <rect x="0" y="0" width="${w}" height="${h}" fill="none"/>
      <text x="${w / 2}" y="${h / 2}" text-anchor="middle" class="empty-txt">${esc(o.empty || '아직 기록이 없어요')}</text>
    </svg>`;
  }

  let out = `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(o.label || '추이 그래프')}">`;
  // 가로 격자 + y축
  const ticks = o.ticks || 4;
  for (let i = 0; i <= ticks; i++) {
    const v = yMin + (yMax - yMin) * (i / ticks);
    const y = Y(v);
    out += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${w - padR}" y2="${y.toFixed(1)}" class="grid-line"/>`;
    out += `<text x="${padL - 6}" y="${(y + 3.4).toFixed(1)}" text-anchor="end" class="axis-txt">${Math.round(v)}</text>`;
  }
  // 참고선
  (o.refs || []).forEach(r => {
    if (r.y > yMax || r.y < yMin) return;
    const y = Y(r.y).toFixed(1);
    out += `<line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" class="ref-line" stroke="${r.color}"/>`;
    out += `<text x="${w - padR + 5}" y="${(Y(r.y) + 3.2).toFixed(1)}" text-anchor="start" class="ref-txt" fill="${r.color}">${esc(r.label)}</text>`;
  });
  // x축 라벨
  const step = Math.max(1, Math.ceil(xs.length / (o.xTicks || 6)));
  xs.forEach((x, i) => {
    if (i % step && i !== xs.length - 1) return;
    out += `<text x="${X(i).toFixed(1)}" y="${h - 7}" text-anchor="middle" class="axis-txt">${esc(x.label)}</text>`;
  });
  // 계열
  (o.series || []).forEach((s, si) => {
    const pts = s.vals.map((v, i) => v == null ? null : [X(i), Y(clamp(v, yMin, yMax))]);
    // 끊긴 구간별 path (connect:true면 빈 날을 건너 이어 그린다)
    const segs = [];
    if (s.connect) {
      const all = pts.filter(Boolean);
      if (all.length) segs.push(all);
    } else {
      let cur = [], lastIdx = null;
      pts.forEach((p, i) => {
        if (p) {
          if (cur.length && lastIdx != null && i - lastIdx > (s.maxGap == null ? 0 : s.maxGap)) {
            segs.push(cur); cur = [];
          }
          cur.push(p); lastIdx = i;
        }
      });
      if (cur.length) segs.push(cur);
    }

    if (s.area) {
      segs.forEach(seg => {
        if (seg.length < 2) return;
        const d = `M${seg[0][0].toFixed(1)},${(padT + ih).toFixed(1)} `
          + seg.map(p => `L${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')
          + ` L${seg[seg.length - 1][0].toFixed(1)},${(padT + ih).toFixed(1)} Z`;
        out += `<path d="${d}" fill="${s.color}" opacity=".09"/>`;
      });
    }
    segs.forEach(seg => {
      if (seg.length < 2) return;
      const d = 'M' + seg.map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' L');
      out += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.width || 2.4}"
        stroke-linecap="round" stroke-linejoin="round"
        ${s.dotted ? 'stroke-dasharray="4 4"' : `class="draw" data-len="1"`} opacity="${s.opacity || 1}"/>`;
    });
    pts.forEach((p, i) => {
      if (!p) return;
      out += `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${s.r || 3.2}" fill="${s.color}"
        stroke="${s.dotStroke || 'var(--card)'}" stroke-width="${s.dotStroke === 'none' ? 0 : 1}" class="dot"><title>${esc(s.name)} ${esc(xs[i].label)} · ${o.fmt ? o.fmt(s.vals[i]) : s.vals[i]}</title></circle>`;
    });
  });
  out += '</svg>';
  return out;
}

/** 값에 맞춰 축 범위를 잡는다 (참고선은 반드시 포함) */
function autoRange(vals, floorLo, floorHi, step = 20) {
  const nums = vals.filter(v => v != null && Number.isFinite(v));
  const lo = Math.min(floorLo, ...(nums.length ? nums : [floorLo]));
  const hi = Math.max(floorHi, ...(nums.length ? nums : [floorHi]));
  return {
    yMin: Math.max(10, Math.floor((lo - 10) / step) * step),
    yMax: Math.ceil((hi + 10) / step) * step
  };
}

/** 화면 폭에 맞춰 그리는 차트 (축 글자가 작아지지 않게 실제 px 폭 사용) */
function screenChart(el, o) {
  if (!el) return;
  const width = clamp(Math.round(el.clientWidth || 560), 280, 820);
  const h = o.h || (width < 440 ? 178 : 204);
  el.innerHTML = chart(Object.assign({}, o, {
    w: width, h,
    padL: width < 440 ? 30 : 38,
    xTicks: width < 440 ? 4 : 6
  }));
  armChartDraw(el);
}

/** 선이 그려지는 애니메이션 길이 지정 */
function armChartDraw(root) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  $$('path.draw', root).forEach(p => {
    try {
      const len = Math.ceil(p.getTotalLength());
      p.style.setProperty('--len', len);
      p.style.strokeDasharray = len;
      p.style.strokeDashoffset = len;
      p.style.animation = 'drawIn 1.05s cubic-bezier(.22,.61,.36,1) forwards';
    } catch (e) { /* noop */ }
  });
}

/* ── 7. 렌더: 오늘 ───────────────────────────────────────── */
let period = 30;
let repPeriod = 30;
let recKind = 'bp';
let editingId = null;
let slotTouched = false;
let undo = null;
let toastTimer = null;

function renderTodayStrip() {
  const now = new Date();
  const k = dkey(now);
  $('#tsDate').textContent = dateLong(now);
  const logs = state.logs.filter(l => dkey(new Date(l.ts)) === k);
  const bp = logs.filter(l => l.kind === 'bp').pop();
  const gl = logs.filter(l => l.kind === 'glucose').pop();
  countUp($('#tsCount'), logs.length);
  $('#tsBp').textContent = bp ? `${bp.sys}/${bp.dia}` : '—';
  $('#tsBpTime').textContent = bp ? `${hhmm(bp.ts)} · ${bp.slot}` : '아직 없어요';
  $('#tsGlucose').textContent = gl ? String(gl.value) : '—';
  $('#tsGlucoseTime').textContent = gl ? `${hhmm(gl.ts)} · ${gl.when === 'post' ? '식후' : '공복'}` : '아직 없어요';
  const d = state.days[k] || { med: {} };
  const mark = v => (v === true ? '✓' : v === false ? '✕' : '–');
  const el = $('#tsMed');
  el.textContent = `아침 ${mark(d.med && d.med.m)} · 저녁 ${mark(d.med && d.med.e)}`;
  el.className = 'ts-v' + (d.med && d.med.m === true && d.med.e === true ? ' is-ok' : '');
}

function renderTodayList() {
  const k = dkey(new Date());
  const logs = state.logs.filter(l => dkey(new Date(l.ts)) === k).sort((a, b) => b.ts - a.ts);
  const box = $('#todayList');
  if (!logs.length) {
    box.innerHTML = `<div class="tl-empty">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H18a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6.5A2.5 2.5 0 0 1 4 18.5z"/><path d="M8 8h8M8 12h8M8 16h4"/></svg>
      <p>오늘 적은 기록이 아직 없어요.<br>왼쪽(위)에서 첫 숫자를 넣어 보세요.</p></div>`;
    return;
  }
  box.innerHTML = logs.map(l => {
    const t = hhmm(l.ts);
    if (l.kind === 'bp') {
      const b = bpBand(l.sys, l.dia);
      return logItem(l, `<b>${t}</b><i>${esc(l.slot)}</i>`,
        `<div class="log-v">${l.sys} / ${l.dia}<span class="unit">mmHg</span>${l.pulse ? `<span class="unit">· ${l.pulse}회</span>` : ''}</div>
         <div class="log-meta"><span class="log-kind">혈압</span>
         ${b ? `<span class="badge-mini ${b === 'ok' ? '' : b}" title="${esc(bandTitle('bp'))}">${bandText(b)}</span>` : ''}
         ${l.note ? `<span class="log-note">${esc(l.note)}</span>` : ''}</div>`);
    }
    if (l.kind === 'glucose') {
      const b = gluBand(l.value, l.when);
      return logItem(l, `<b>${t}</b><i>${l.when === 'post' ? '식후' : '공복'}</i>`,
        `<div class="log-v">${l.value}<span class="unit">mg/dL</span></div>
         <div class="log-meta"><span class="log-kind glu">혈당</span>
         ${b ? `<span class="badge-mini ${b === 'ok' ? '' : b}" title="${esc(bandTitle('glucose'))}">${bandText(b)}</span>` : ''}
         ${l.note ? `<span class="log-note">${esc(l.note)}</span>` : ''}</div>`);
    }
    return logItem(l, `<b>${t}</b><i>체중</i>`,
      `<div class="log-v">${num1(l.value)}<span class="unit">kg</span></div>
       <div class="log-meta"><span class="log-kind wt">체중</span>${l.note ? `<span class="log-note">${esc(l.note)}</span>` : ''}</div>`);
  }).join('');
}
function renderHistory() {
  const box = $('#historyBox');
  if (!box || box.hidden) return;
  const today = dkey(new Date());
  const from = Date.now() - 90 * DAY;
  const logs = state.logs.filter(l => dkey(new Date(l.ts)) !== today && l.ts >= from)
    .sort((a, b) => b.ts - a.ts);
  if (!logs.length) {
    box.innerHTML = '<div class="tl-empty"><p>최근 90일 안에 지난 기록이 없어요.</p></div>';
    return;
  }
  box.innerHTML = logs.map(l => {
    const d = new Date(l.ts);
    const tag = `<b>${d.getMonth() + 1}/${d.getDate()}</b><i>${hhmm(l.ts)}${l.kind === 'bp' ? ' ' + esc(l.slot) : l.kind === 'glucose' ? (l.when === 'post' ? ' 식후' : ' 공복') : ''}</i>`;
    if (l.kind === 'bp') {
      const b = bpBand(l.sys, l.dia);
      return logItem(l, tag, `<div class="log-v">${l.sys} / ${l.dia}<span class="unit">mmHg</span>${l.pulse ? `<span class="unit">· ${l.pulse}회</span>` : ''}</div>
        <div class="log-meta"><span class="log-kind">혈압</span>${b ? `<span class="badge-mini ${b === 'ok' ? '' : b}">${bandText(b)}</span>` : ''}</div>`);
    }
    if (l.kind === 'glucose') {
      const b = gluBand(l.value, l.when);
      return logItem(l, tag, `<div class="log-v">${l.value}<span class="unit">mg/dL</span></div>
        <div class="log-meta"><span class="log-kind glu">혈당</span>${b ? `<span class="badge-mini ${b === 'ok' ? '' : b}">${bandText(b)}</span>` : ''}</div>`);
    }
    return logItem(l, tag, `<div class="log-v">${num1(l.value)}<span class="unit">kg</span></div>
      <div class="log-meta"><span class="log-kind wt">체중</span></div>`);
  }).join('');
}

function logItem(l, when, body) {
  return `<div class="log-item" data-id="${l.id}">
    <div class="log-when">${when}</div>
    <div class="log-main">${body}</div>
    <div class="log-acts">
      <button class="icon-x" type="button" data-edit="${l.id}" aria-label="${KIND_LABEL[l.kind]} 기록 고치기">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg></button>
      <button class="icon-x del" type="button" data-del="${l.id}" aria-label="${KIND_LABEL[l.kind]} 기록 지우기">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 7l1 13h10l1-13"/></svg></button>
    </div>
  </div>`;
}

const MED_LABEL = { true: '먹었어요', false: '안 먹었어요', none: '기록 안 함' };
function paintMed(btn, val) {
  if (!btn) return;
  const st = val === true ? 'yes' : val === false ? 'no' : 'none';
  btn.dataset.state = st;
  btn.setAttribute('aria-pressed', String(val === true));
  const lab = btn.querySelector('[data-med-label]');
  if (lab) lab.textContent = val === true ? '먹었어요' : val === false ? '안 먹었어요' : '기록 안 함';
}
function renderDayCard() {
  const k = dkey(new Date());
  const d = state.days[k] || {};
  paintMed($('#medMorning'), d.med ? d.med.m : null);
  paintMed($('#medEvening'), d.med ? d.med.e : null);
  $$('.chip.mood').forEach(c => c.classList.toggle('is-on', c.dataset.mood === d.mood));
  if ($('#dayNote').value !== (d.note || '')) $('#dayNote').value = d.note || '';
}

function tip() {
  const k = dkey(new Date());
  const todays = state.logs.filter(l => dkey(new Date(l.ts)) === k);
  const hasMorning = todays.some(l => l.kind === 'bp' && l.slot === '아침');
  const hasEvening = todays.some(l => l.kind === 'bp' && (l.slot === '저녁' || l.slot === '자기 전'));
  let title = '', text = '';
  if (!state.logs.length) {
    title = '어서 오세요';
    text = '아침·저녁 혈압 두 번이면 충분해요. 숫자 세 칸만 넣으면 오늘 기록이 남습니다.';
  } else if (!todays.length) {
    title = '오늘 기록이 비어 있어요';
    text = '지금 잰 혈압부터 적어 볼까요? 5초면 끝나요.';
  } else if (hasMorning && !hasEvening) {
    title = '아침은 적었어요';
    text = '저녁이나 자기 전 혈압도 적으면 하루 두 번 기록이 완성돼요.';
  } else if (!hasMorning && hasEvening) {
    title = '저녁은 적었어요';
    text = '내일 아침에도 한 번 재서 적으면 좋아요.';
  } else {
    title = '오늘 기록 완료';
    text = '잊지 않고 적는 게 제일 어려운 일이에요. 기록지 탭에서 종이로도 뽑아 보세요.';
  }
  $('#tipTitle').textContent = title;
  $('#tipText').textContent = text;
}

/* ── 8. 렌더: 추이 ───────────────────────────────────────── */
function renderTrend() {
  const now = new Date();
  const to = now.getTime();
  const from = startOfDay(new Date(to - (period - 1) * DAY)).getTime();
  const st = statsBetween(from, to);

  // 날짜 축
  const xs = [];
  for (let i = 0; i < period; i++) {
    const d = new Date(from + i * DAY);
    xs.push({ key: dkey(d), label: `${d.getMonth() + 1}/${d.getDate()}` });
  }
  const dayMap = dayMapFrom(from, to);

  // 혈압
  const sysVals = xs.map(x => {
    const d = dayMap.get(x.key);
    if (!d) return null;
    const all = [...d.bp['아침'], ...d.bp['낮'], ...d.bp['저녁'], ...d.bp['자기 전']];
    return all.length ? Math.round(avg(all.map(l => l.sys))) : null;
  });
  const diaVals = xs.map(x => {
    const d = dayMap.get(x.key);
    if (!d) return null;
    const all = [...d.bp['아침'], ...d.bp['낮'], ...d.bp['저녁'], ...d.bp['자기 전']];
    return all.length ? Math.round(avg(all.map(l => l.dia))) : null;
  });
  const bpRange = autoRange([...sysVals, ...diaVals], 72, 168);
  screenChart($('#chartBp'), {
    xs, label: '혈압 추이 그래프',
    series: [
      { name: '수축기', color: 'var(--pulse)', vals: sysVals, width: 2.6, maxGap: 3, r: period > 30 ? 2 : 3.2 },
      { name: '이완기', color: '#2FB79B', vals: diaVals, width: 2.2, maxGap: 3, r: period > 30 ? 2 : 3 }
    ],
    refs: [{ y: REF.bpHome.sys, label: '135', color: 'var(--warn)' }, { y: REF.bpHome.dia, label: '85', color: 'var(--warn)' }],
    yMin: bpRange.yMin, yMax: bpRange.yMax, ticks: 4,
    empty: '혈압을 기록하면 여기에 흐름이 그려져요'
  });

  const bpAvgTxt = st.all.sys ? `${Math.round(st.all.sys)}/${Math.round(st.all.dia)}` : '—';
  $('#trendBpAvg').textContent = bpAvgTxt;
  $('#statBp').innerHTML = [
    stat('아침 평균', st.morning.sys ? `${Math.round(st.morning.sys)}/${Math.round(st.morning.dia)}` : '—', `${st.morning.n}회`),
    stat('저녁·자기 전', st.evening.sys ? `${Math.round(st.evening.sys)}/${Math.round(st.evening.dia)}` : '—', `${st.evening.n}회`),
    stat('맥박 평균', st.pulse ? String(Math.round(st.pulse)) : '—', '회/분')
  ].join('');

  // 혈당
  const fastVals = xs.map(x => {
    const d = dayMap.get(x.key);
    return d && d.glu.fasting.length ? Math.round(avg(d.glu.fasting.map(l => l.value))) : null;
  });
  const postVals = xs.map(x => {
    const d = dayMap.get(x.key);
    return d && d.glu.post.length ? Math.round(avg(d.glu.post.map(l => l.value))) : null;
  });
  const ref = REF.glu[state.settings.glucoseRef];
  const glRange = autoRange([...fastVals, ...postVals], 84, 196);
  screenChart($('#chartGlucose'), {
    xs, label: '혈당 추이 그래프',
    series: [
      { name: '공복', color: 'var(--sugar)', vals: fastVals, width: 2.6, maxGap: 4, r: period > 30 ? 2 : 3.2 },
      { name: '식후 2시간', color: '#E0A03C', vals: postVals, width: 2.2, maxGap: 4, r: period > 30 ? 2 : 3 }
    ],
    refs: [
      { y: ref.fasting[1], label: String(ref.fasting[1]), color: 'var(--warn)' },
      { y: ref.post[1], label: String(ref.post[1]), color: 'var(--warn)' }
    ],
    yMin: glRange.yMin, yMax: glRange.yMax, ticks: 4,
    empty: '혈당을 기록하면 여기에 흐름이 그려져요'
  });
  $('#trendGluAvg').textContent = st.fasting.v ? String(Math.round(st.fasting.v)) : '—';
  $('#statGlucose').innerHTML = [
    stat('공복 평균', st.fasting.v ? String(Math.round(st.fasting.v)) : '—', `${st.fasting.n}회`, 'mg/dL'),
    stat('식후 평균', st.post.v ? String(Math.round(st.post.v)) : '—', `${st.post.n}회`, 'mg/dL'),
    stat('기준', state.settings.glucoseRef === 'diabetes' ? '당뇨 관리' : '일반', state.settings.glucoseRef === 'diabetes' ? '80–130 / 180' : '100 / 140')
  ].join('');

  // 체중
  const wtVals = xs.map(x => {
    const d = dayMap.get(x.key);
    return d && d.wt.length ? Math.round(avg(d.wt.map(l => l.value)) * 10) / 10 : null;
  });
  const nums = wtVals.filter(v => v != null);
  const wMin = nums.length ? Math.floor(Math.min(...nums) - 1) : 50;
  const wMax = nums.length ? Math.ceil(Math.max(...nums) + 1) : 80;
  screenChart($('#chartWeight'), {
    xs, label: '체중 추이 그래프',
    series: [{ name: '체중', color: 'var(--low)', vals: wtVals, width: 2.4, connect: true }],
    yMin: wMin, yMax: wMax, ticks: 4, fmt: v => `${num1(v)}kg`,
    empty: '체중을 기록하면 여기에 흐름이 그려져요'
  });
  const wChange = (st.weight.first != null && st.weight.last != null)
    ? (st.weight.last - st.weight.first) : null;
  $('#trendWtAvg').textContent = st.weight.last != null ? `${num1(st.weight.last)}kg` : '—';
  $('#statWeight').innerHTML = [
    stat('최근', st.weight.last != null ? `${num1(st.weight.last)}` : '—', `${st.weight.n}회`, 'kg'),
    stat('기간 변화', wChange == null ? '—' : `${wChange > 0 ? '+' : ''}${num1(wChange)}`, '첫 기록 대비', 'kg'),
    stat('평균', st.weight.avg != null ? num1(st.weight.avg) : '—', '', 'kg')
  ].join('');

  // 습관 (날짜 기준으로 세어 막대가 과장되지 않게)
  const totalDays = period;
  const pct = v => Math.round(clamp(v / totalDays * 100, 0, 100));
  const dayCount = arr => new Set(arr.map(l => dkey(new Date(l.ts)))).size;
  const bpDays = dayCount(st.bp), gluDays = dayCount(st.gl), wtDays = dayCount(st.wt);
  $('#habitBox').innerHTML = `
    <div><div class="habit-row"><span>기록한 날</span><b>${st.days} / ${totalDays}일</b></div><div class="bar"><span style="width:${pct(st.days)}%"></span></div></div>
    <div><div class="habit-row"><span>혈압 적은 날</span><b>${bpDays}일</b></div><div class="bar"><span style="width:${pct(bpDays)}%"></span></div></div>
    <div><div class="habit-row"><span>혈당 적은 날</span><b>${gluDays}일</b></div><div class="bar"><span style="width:${pct(gluDays)}%"></span></div></div>
    <div><div class="habit-row"><span>약 체크한 날</span><b>${st.medDays}일</b></div><div class="bar"><span style="width:${pct(st.medDays)}%"></span></div></div>
    <p class="tiny">기록이 쌓일수록 평균이 정확해져요. 하루 두 번(아침·저녁)이면 충분해요.</p>`;

  // 비교
  const prevTo = from - 1;
  const prevFrom = startOfDay(new Date(from - period * DAY)).getTime();
  const pv = statsBetween(prevFrom, prevTo);
  const rows = [
    ['혈압 아침 평균', st.morning.sys ? `${Math.round(st.morning.sys)}/${Math.round(st.morning.dia)}` : '—',
      pv.morning.sys ? `${Math.round(pv.morning.sys)}/${Math.round(pv.morning.dia)}` : '—',
      (st.morning.sys && pv.morning.sys)
        ? `${Math.round(st.morning.sys - pv.morning.sys)}/${Math.round(st.morning.dia - pv.morning.dia)}` : null, 'mmHg'],
    ['혈압 저녁 평균', st.evening.sys ? `${Math.round(st.evening.sys)}/${Math.round(st.evening.dia)}` : '—',
      pv.evening.sys ? `${Math.round(pv.evening.sys)}/${Math.round(pv.evening.dia)}` : '—',
      (st.evening.sys && pv.evening.sys)
        ? `${Math.round(st.evening.sys - pv.evening.sys)}/${Math.round(st.evening.dia - pv.evening.dia)}` : null, 'mmHg'],
    ['공복 혈당 평균', st.fasting.v ? String(Math.round(st.fasting.v)) : '—',
      pv.fasting.v ? String(Math.round(pv.fasting.v)) : '—',
      (st.fasting.v && pv.fasting.v) ? Math.round(st.fasting.v - pv.fasting.v) : null, 'mg/dL'],
    ['식후 혈당 평균', st.post.v ? String(Math.round(st.post.v)) : '—',
      pv.post.v ? String(Math.round(pv.post.v)) : '—',
      (st.post.v && pv.post.v) ? Math.round(st.post.v - pv.post.v) : null, 'mg/dL'],
    ['체중', st.weight.last != null ? num1(st.weight.last) : '—',
      pv.weight.last != null ? num1(pv.weight.last) : '—',
      (st.weight.last != null && pv.weight.last != null) ? Math.round((st.weight.last - pv.weight.last) * 10) / 10 : null, 'kg'],
    ['기록한 날', `${st.days}일`, `${pv.days}일`, st.days - pv.days, '일']
  ];
  const hasPrev = pv.logs.length > 0;
  $('#cmpTable').innerHTML = hasPrev ? `<table>
    <thead><tr><th>항목</th><th>이번 ${period}일</th><th>지난 ${period}일</th><th>차이</th></tr></thead>
    <tbody>${rows.map(r => {
      let d = '—';
      if (typeof r[3] === 'string') {
        const [a, b] = r[3].split('/').map(Number);
        const arrow = v => (v > 0 ? '▲' : v < 0 ? '▼' : '');
        d = `${arrow(a)}${Math.abs(a)} / ${arrow(b)}${Math.abs(b)}`;
      } else if (r[3] != null) {
        d = `${r[3] > 0 ? '▲' : r[3] < 0 ? '▼' : ''} ${Math.abs(r[3])}${r[4] === '일' ? '일' : ''}`;
      }
      return `<tr><td>${r[0]}</td><td class="num">${r[1]}</td><td class="num">${r[2]}</td><td class="num">${d}</td></tr>`;
    }).join('')}</tbody></table>`
    : `<div class="cmp-empty">앞선 ${period}일 기록이 아직 없어 비교할 수 없어요. 며칠 더 적으면 지난 기간과 견줘 드려요.</div>`;
}
function stat(k, v, d, unit) {
  return `<div class="stat"><span class="stat-k">${esc(k)}</span>
    <span class="stat-v">${esc(v)}${unit ? `<small>${esc(unit)}</small>` : ''}</span>
    <span class="stat-d">${esc(d || '')}</span></div>`;
}

/* ── 9. 렌더: 기록지 ─────────────────────────────────────── */
function reportMark(idp) {
  return `<svg viewBox="0 0 40 40" width="34" height="34" aria-hidden="true">
    <defs><linearGradient id="${idp}b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0B3F41"/><stop offset="1" stop-color="#04191C"/></linearGradient>
    <linearGradient id="${idp}g" gradientUnits="userSpaceOnUse" x1="6" y1="6" x2="34" y2="34"><stop offset="0" stop-color="#D6FFF3"/><stop offset="1" stop-color="#3FD9B4"/></linearGradient></defs>
    <rect width="40" height="40" rx="11.5" fill="url(#${idp}b)"/>
    <path d="M11.4 24.6a8.6 8.6 0 0 1 17.2 0" fill="none" stroke="url(#${idp}g)" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M20 24.6l4.3-6.4" fill="none" stroke="#FF7A6B" stroke-width="2.4" stroke-linecap="round"/>
    <circle cx="20" cy="24.6" r="1.9" fill="#FFC6BD"/>
    <path d="M10.4 31.4h4.3l1.7-2.9 2.1 5 1.9-2.1h8.8" fill="none" stroke="url(#${idp}g)" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;
}

function reportData() {
  const now = new Date();
  const to = now.getTime();
  const from = startOfDay(new Date(to - (repPeriod - 1) * DAY)).getTime();
  const st = statsBetween(from, to);
  const tableDays = repPeriod;
  const tableFrom = startOfDay(new Date(to - (tableDays - 1) * DAY)).getTime();
  const rows = [];
  for (let i = 0; i < tableDays; i++) {
    const d = new Date(tableFrom + i * DAY);
    const key = dkey(d);
    const day = dayMapFrom(tableFrom, to).get(key);
    const dayInfo = state.days[key] || {};
    const bpCell = arr => {
      if (!arr || !arr.length) return '<span class="muted">—</span>';
      const s = Math.round(avg(arr.map(l => l.sys)));
      const dd = Math.round(avg(arr.map(l => l.dia)));
      const pulses = arr.filter(l => l.pulse).map(l => l.pulse);
      const p = pulses.length ? ` <span style="font-size:6.6px;color:#6C878A">${Math.round(avg(pulses))}</span>` : '';
      return `<span class="bp">${s}/${dd}</span>${p}`;
    };
    const gCell = arr => arr && arr.length ? String(Math.round(avg(arr.map(l => l.value)))) : '<span class="muted">—</span>';
    const wtCell = arr => arr && arr.length ? num1(avg(arr.map(l => l.value))) : '<span class="muted">—</span>';
    const medAny = dayInfo.med && (dayInfo.med.m === true || dayInfo.med.m === false
      || dayInfo.med.e === true || dayInfo.med.e === false);
    const hasAny = !!day || !!dayInfo.note || !!dayInfo.mood || !!medAny;
    if (!hasAny) { rows.push({ key, empty: true, d, dayInfo }); continue; }
    rows.push({
      key, d, dayInfo,
      am: bpCell(day && [...day.bp['아침']]),
      mid: bpCell(day && [...day.bp['낮']]),
      pm: bpCell(day && [...day.bp['저녁'], ...day.bp['자기 전']]),
      fast: gCell(day && day.glu.fasting),
      post: gCell(day && day.glu.post),
      wt: wtCell(day && day.wt)
    });
  }
  const hasMid = [...dayMapFrom(tableFrom, to).values()].some(d => d.bp['낮'].length);
  return { from, to, st, rows, tableDays, hasMid };
}

function kpi(k, v, unit, sub) {
  return `<div class="rp-kpi"><span>${esc(k)}</span><b>${esc(v)}${unit ? `<small> ${esc(unit)}</small>` : ''}</b>${sub ? `<i>${esc(sub)}</i>` : ''}</div>`;
}

function renderReport() {
  const wrap = $('#sheetWrap');
  if (!wrap) return;
  const { from, to, st, rows, tableDays, hasMid } = reportData();
  const name = state.profile.name || '';
  const birth = state.profile.birth || '';
  if ($('#repName') && $('#repName') !== document.activeElement) $('#repName').value = name;
  if ($('#repBirth') && $('#repBirth') !== document.activeElement) $('#repBirth').value = birth;
  const ref = REF.glu[state.settings.glucoseRef];
  const now = new Date();

  const mk = (cont) => {
    const el = document.createElement('div');
    // 90일처럼 긴 기간은 지면을 아껴 쓰는 dense 표(글씨·여백 축소, 메모 2줄까지).
    // 그래도 3장을 넘으면 특이사항 열까지 접는 ultra 표로 다시 그린다(수치·복약은 그대로).
    el.className = 'sheet' + (repPeriod > 30 ? ' dense' : '') + (REPORT_ULTRA ? ' ultra' : '');
    el.innerHTML = `
      <div class="rp-top">
        <div class="rp-brand"><span class="rp-mark">${reportMark('rpt')}</span>
          <span><b>건강계기판</b><i>VITALS GAUGE</i></span></div>
        <div class="rp-doc"><b>혈압·혈당 기록지${cont ? ' (이어서)' : ''}</b>
          <span>${from && !cont ? `${fmtDate(from)} ~ ${fmtDate(to)}` : `출력 ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${hhmm(now)}`}</span></div>
      </div>
      ${cont ? '' : `<div class="rp-meta">
        <span>이름 <b>${esc(name || '(비어 있음)')}</b></span>
        ${birth ? `<span>생년 <b>${esc(birth)}</b></span>` : ''}
        <span>기간 <b>${fmtDate(from)} ~ ${fmtDate(to)}</b> (${repPeriod}일)</span>
        <span>측정 <b>${st.bpN}회</b> 혈압 · <b>${st.glN}회</b> 혈당</span>
      </div>`}`;
    // 푸터를 미리 넣어 두어야 쪽 넘침을 정확히 잴 수 있다
    const f = document.createElement('div');
    f.className = 'rp-foot';
    f.innerHTML = '<span></span><span></span><span></span>';
    el.appendChild(f);
    return el;
  };

  // 푸터 앞(본문 끝)에 붙인다
  const addTo = (sh, el) => {
    const foot = sh.querySelector('.rp-foot');
    if (foot) sh.insertBefore(el, foot); else sh.appendChild(el);
    return el;
  };

  const newTable = () => {
    const t = document.createElement('div');
    t.innerHTML = `<table class="rp-table"><thead><tr>
      <th style="width:52px">날짜</th><th style="width:52px">아침</th>
      ${hasMid ? '<th style="width:46px">낮</th>' : ''}
      <th style="width:52px">저녁</th>
      <th style="width:42px">공복</th><th style="width:42px">식후</th><th style="width:40px">체중</th><th style="width:46px">약</th><th>특이사항</th>
    </tr></thead><tbody></tbody></table>`;
    return t.firstElementChild;
  };

  wrap.innerHTML = '';
  let sheet = mk(false);

  // 1페이지: 요약 + 그래프
  const sum = document.createElement('div');
  sum.innerHTML = `
    <div class="rp-h">기간 요약</div>
    <div class="rp-sum">
      ${kpi('기록한 날', String(st.days), '일', `전체 ${repPeriod}일 중`)}
      ${kpi('혈압 측정', String(st.bpN), '회', `맥박 평균 ${st.pulse ? Math.round(st.pulse) : '—'}회`)}
      ${kpi('아침 평균', st.morning.sys ? `${Math.round(st.morning.sys)}/${Math.round(st.morning.dia)}` : '—', 'mmHg', `${st.morning.n}회 측정`)}
      ${kpi('저녁·자기 전 평균', st.evening.sys ? `${Math.round(st.evening.sys)}/${Math.round(st.evening.dia)}` : '—', 'mmHg', `${st.evening.n}회 측정`)}
      ${kpi('혈압 전체 평균', st.all.sys ? `${Math.round(st.all.sys)}/${Math.round(st.all.dia)}` : '—', 'mmHg', `최고 수축기 ${(() => {
        if (!st.bp.length) return '—';
        const mx = st.bp.reduce((a, b) => (b.sys > a.sys ? b : a));
        return `${mx.sys} (${mx.dia})`;
      })()}`)}
      ${kpi('공복 혈당 평균', st.fasting.v ? String(Math.round(st.fasting.v)) : '—', 'mg/dL', `${st.fasting.n}회 · ${ref.label}`)}
      ${kpi('식후 2시간 평균', st.post.v ? String(Math.round(st.post.v)) : '—', 'mg/dL', `${st.post.n}회 측정`)}
      ${kpi('체중 변화', (st.weight.first != null && st.weight.last != null) ? `${(st.weight.last - st.weight.first) > 0 ? '+' : ''}${num1(st.weight.last - st.weight.first)}` : '—', 'kg', st.weight.last != null ? `최근 ${num1(st.weight.last)}kg` : '기록 없음')}
    </div>`;
  addTo(sheet, sum);

  // 그래프용 데이터
  const span = Math.max(1, Math.ceil((to - from) / DAY));
  const xs = [];
  const dayMap = dayMapFrom(from, to);
  for (let t = from; t <= to; t += DAY) {
    const d = new Date(t);
    xs.push({ key: dkey(d), label: `${d.getMonth() + 1}/${d.getDate()}` });
  }
  if (!xs.length || xs[xs.length - 1].key !== dkey(new Date(to))) {
    xs.push({ key: dkey(new Date(to)), label: `${new Date(to).getMonth() + 1}/${new Date(to).getDate()}` });
  }
  const bpSeries = xs.map(x => {
    const d = dayMap.get(x.key);
    if (!d) return null;
    const all = [...d.bp['아침'], ...d.bp['낮'], ...d.bp['저녁'], ...d.bp['자기 전']];
    return all.length ? Math.round(avg(all.map(l => l.sys))) : null;
  });
  const bpSeries2 = xs.map(x => {
    const d = dayMap.get(x.key);
    if (!d) return null;
    const all = [...d.bp['아침'], ...d.bp['낮'], ...d.bp['저녁'], ...d.bp['자기 전']];
    return all.length ? Math.round(avg(all.map(l => l.dia))) : null;
  });
  const gSeries = xs.map(x => {
    const d = dayMap.get(x.key);
    return d && d.glu.fasting.length ? Math.round(avg(d.glu.fasting.map(l => l.value))) : null;
  });
  const gSeries2 = xs.map(x => {
    const d = dayMap.get(x.key);
    return d && d.glu.post.length ? Math.round(avg(d.glu.post.map(l => l.value))) : null;
  });
  const charts = document.createElement('div');
  charts.innerHTML = `
    <div class="rp-h">추이</div>
    <div class="rp-charts">
      <div class="rp-chart"><h4>혈압 <span>수축기·이완기 (mmHg) · 점선 135/85 가정혈압 참고</span></h4>
        ${chart({ xs, series: [{ name: '수축기', color: '#C9412F', vals: bpSeries, width: 2, r: 2.2, maxGap: 4, dotStroke: 'none' }, { name: '이완기', color: '#0E7E67', vals: bpSeries2, width: 1.7, r: 2, maxGap: 4, dotStroke: 'none' }], refs: [{ y: 135, label: '135', color: '#C08A3E' }, { y: 85, label: '85', color: '#C08A3E' }],
          yMin: autoRange([...bpSeries, ...bpSeries2], 72, 168).yMin, yMax: autoRange([...bpSeries, ...bpSeries2], 72, 168).yMax, ticks: 4, w: 700, h: 140, padL: 36, padB: 15, xTicks: 7, animate: false, label: '혈압 추이', empty: '기간 내 혈압 기록 없음' })}</div>
      <div class="rp-chart"><h4>혈당 <span>mg/dL · 공복 / 식후 2시간 · 점선 ${ref.fasting[1]} / ${ref.post[1]}</span></h4>
        ${chart({ xs, series: [{ name: '공복', color: '#0E7E67', vals: gSeries, width: 2, r: 2.2, maxGap: 5, dotStroke: 'none' }, { name: '식후', color: '#C08A3E', vals: gSeries2, width: 1.7, r: 2, maxGap: 5, dotStroke: 'none' }], refs: [{ y: ref.fasting[1], label: String(ref.fasting[1]), color: '#C08A3E' }, { y: ref.post[1], label: String(ref.post[1]), color: '#C08A3E' }],
          yMin: autoRange([...gSeries, ...gSeries2], 84, 196).yMin, yMax: autoRange([...gSeries, ...gSeries2], 84, 196).yMax, ticks: 4, w: 700, h: 116, padL: 36, padB: 15, xTicks: 7, animate: false, label: '혈당 추이', empty: '기간 내 혈당 기록 없음' })}</div>
    </div>`;
  addTo(sheet, charts);

  const filled = rows.filter(r => !r.empty);
  const tableWrap = document.createElement('div');
  tableWrap.style.marginTop = '4px';
  const tableCap = document.createElement('div');
  tableCap.className = 'rp-h';
  tableCap.textContent = `일별 기록 (측정·복약·메모가 있는 날만 · ${filled.length}일)`;
  addTo(sheet, tableCap);
  const table = newTable();
  tableWrap.appendChild(table);
  addTo(sheet, tableWrap);
  wrap.appendChild(sheet);

  let tbody = table.querySelector('tbody');
  const addRow = (r, idx) => {
    const tr = document.createElement('tr');
    if (idx % 2) tr.className = 'alt';
    const mk = v => (v === true ? '●' : v === false ? '○' : '—');
    const med = r.dayInfo && r.dayInfo.med
      ? `<span class="medmark">${mk(r.dayInfo.med.m)}/${mk(r.dayInfo.med.e)}</span>`
      : '<span class="muted">—/—</span>';
    tr.innerHTML = `<td class="d">${dateLabel(r.d)}</td>
      <td>${r.am || '<span class="muted">—</span>'}</td>
      ${hasMid ? `<td>${r.mid || '<span class="muted">—</span>'}</td>` : ''}
      <td>${r.pm || '<span class="muted">—</span>'}</td>
      <td>${r.fast || '<span class="muted">—</span>'}</td>
      <td>${r.post || '<span class="muted">—</span>'}</td>
      <td>${r.wt || '<span class="muted">—</span>'}</td>
      <td>${med}</td>
      <td class="note">${esc((r.dayInfo && r.dayInfo.note) || (r.dayInfo && r.dayInfo.mood ? `컨디션 ${r.dayInfo.mood}` : ''))}</td>`;
    return tr;
  };

  // 남은 공간(푸터 제외)이 6줄보다 적으면 표를 다음 장에서 시작한다
  const freeSpace = () => {
    const sRect = sheet.getBoundingClientRect();
    const foot = sheet.querySelector('.rp-foot');
    const footH = foot ? foot.getBoundingClientRect().height : 0;
    const used = tableWrap.getBoundingClientRect().bottom - sRect.top;
    const padB = parseFloat(getComputedStyle(sheet).paddingBottom) || 0;
    return sheet.clientHeight - used - footH - padB;
  };
  if (freeSpace() < 96) {
    sheet.removeChild(tableWrap);
    sheet = mk(true);
    addTo(sheet, tableWrap);
    wrap.appendChild(sheet);
  }

  let rowIdx = 0;
  const overflow = (sh = sheet) => {
    const foot = sh.querySelector('.rp-foot');
    if (!foot) return sh.scrollHeight > sh.clientHeight + 1;
    const sr = sh.getBoundingClientRect();
    const fb = foot.getBoundingClientRect().bottom - sr.top;
    const padB = parseFloat(getComputedStyle(sh).paddingBottom) || 0;
    return fb > sh.clientHeight - padB + 1;
  };
  filled.forEach(r => {
    const tr = addRow(r, rowIdx++);
    tbody.appendChild(tr);
    if (overflow()) {
      tbody.removeChild(tr);
      sheet = mk(true);
      const tw = document.createElement('div');
      const t2 = newTable();
      tw.appendChild(t2);
      addTo(sheet, tw);
      wrap.appendChild(sheet);
      tbody = t2.querySelector('tbody');
      tbody.appendChild(tr);
    }
  });

  // 참고 범위 + 면책 (마지막 장)
  const refBlock = document.createElement('div');
  refBlock.innerHTML = `
    <div class="rp-h">참고 범위 (학회 일반 기준 · 판정 아님)</div>
    <div class="rp-ref">
      <div><b>혈압</b>
        <table><tr><th>재는 곳</th><th>높다고 보는 기준</th></tr>
          <tr><td>집(가정)</td><td>135 / 85 이상</td></tr>
          <tr><td>병원(진료실)</td><td>140 / 90 이상</td></tr></table>
      </div>
      <div><b>혈당 (${state.settings.glucoseRef === 'diabetes' ? '당뇨 관리 목표' : '일반 참고 범위'})</b>
        <table><tr><th>구분</th><th>범위</th></tr>
          <tr><td>공복</td><td>${ref.fasting[0]}–${ref.fasting[1]}${state.settings.glucoseRef === 'general' ? ' 미만' : ''}</td></tr>
          <tr><td>식후 2시간</td><td>${ref.post[1]} 미만</td></tr></table>
      </div>
      <div><b>복약 표시</b>
        <table><tr><th>표시</th><th>뜻</th></tr>
          <tr><td>●</td><td>먹음</td></tr>
          <tr><td>○</td><td>안 먹음</td></tr>
          <tr><td>—</td><td>기록 없음</td></tr></table>
      </div>
    </div>
    <div class="rp-disc"><b>이 기록지에 대해</b> — 건강계기판은 병원 진료를 대신하지 않는 <b>자가 기록·관리 보조 도구</b>입니다. 진단·처방·치료를 하지 않으며 어떤 수치도 병명으로 판정하지 않습니다. 참고 범위는 학회가 공개한 일반 기준을 옮긴 것이고, 개인의 목표 수치와 판단은 담당 의료진과 상담하세요. 이 기록은 기록자의 기기에서 직접 출력되었습니다.</div>
    <div class="rp-src">출처 · 대한고혈압학회 2026년 제6판 고혈압 진료지침 · 대한당뇨병학회 2025 당뇨병 진료지침 · 질병관리청 국가건강정보포털 (확인 2026-12-16) · ${tableDays === repPeriod ? `표·평균·그래프 모두 ${repPeriod}일 기준` : `표는 최근 ${tableDays}일, 평균·그래프는 ${repPeriod}일 기준`}${repPeriod > 30 ? ' · 지면을 위해 특이사항은 1줄로 줄였습니다(전체 내용은 CSV로 내려받으세요)' : ''}</div>`;
  addTo(sheet, refBlock);
  if (overflow() && filled.length) {
    sheet.removeChild(refBlock);
    sheet = mk(true);
    addTo(sheet, refBlock);
    wrap.appendChild(sheet);
  }

  // 마지막 안전장치: 넘치는 쪽의 마지막 행을 다음 장 맨 위로 옮긴다
  const shs = $$('.sheet', wrap);
  for (let i = 0; i < shs.length - 1; i++) {
    let guard = 0;
    while (overflow(shs[i]) && guard++ < 60) {
      const tb = shs[i].querySelector('.rp-table tbody');
      if (!tb || !tb.rows.length) break;
      const row = tb.rows[tb.rows.length - 1];
      let nextBody = shs[i + 1].querySelector('.rp-table tbody');
      if (!nextBody) {
        const tw = document.createElement('div');
        const t2 = newTable();
        tw.appendChild(t2);
        addTo(shs[i + 1], tw);
        nextBody = t2.querySelector('tbody');
      }
      nextBody.insertBefore(row, nextBody.rows[0] || null);
    }
  }
  // 빈 표(행 0개)는 지운다
  shs.forEach(sh => {
    const tb = sh.querySelector('.rp-table tbody');
    if (tb && tb.rows.length === 0) {
      const t = sh.querySelector('.rp-table');
      const cap = t && t.previousElementSibling;
      if (cap && cap.classList.contains('rp-h')) cap.remove();
      if (t) t.remove();
    }
  });

  // 각 시트를 박스로 감싼다(축소해도 다음 시트가 겹치지 않게)
  $$('.sheet', wrap).forEach(sh => {
    if (sh.parentElement.classList.contains('sheet-box')) return;
    const box = document.createElement('div');
    box.className = 'sheet-box';
    sh.parentNode.insertBefore(box, sh);
    box.appendChild(sh);
  });

  // 페이지 번호·푸터 내용
  const sheets = $$('.sheet', wrap);
  sheets.forEach((sh, i) => {
    const f = sh.querySelector('.rp-foot');
    if (!f) return;
    f.innerHTML = `<span><b>건강계기판</b> · vitals.pickteller.com · 딸깍공방</span>
      <span>진단·처방·치료를 하지 않는 자가 기록 보조 도구입니다. 개인 판단은 담당 의료진과 상담하세요.</span>
      <span>${i + 1} / ${sheets.length}</span>`;
  });

  // 스케일 맞춤
  fitSheets();
  $('#pageCount').textContent = `A4 ${sheets.length}장`;
  $('#repDays').textContent = String(rows.filter(r => !r.empty).length);
  window.__ggReportSheets = sheets.length;

  // 3장 상한: 넘치면 특이사항 열을 접은 ultra 표로 한 번 다시 그린다(수치는 전부 남는다)
  if (sheets.length > 3 && !REPORT_ULTRA) {
    REPORT_ULTRA = true;
    renderReport();
    return;
  }
  if (REPORT_ULTRA && sheets.length > 3) {
    const last = sheets[sheets.length - 1];
    const note = document.createElement('div');
    note.className = 'rp-h';
    note.style.marginTop = '2px';
    note.textContent = '지면이 3장을 넘어 일부 날짜는 인쇄에서 빠졌습니다. 전체 기록은 CSV로 내려받아 주세요.';
    last.insertBefore(note, last.querySelector('.rp-foot'));
  }
}

/** 기록지 지면 모드 — 90일이 3장을 넘으면 특이사항 열을 접는다 */
let REPORT_ULTRA = false;

function fitSheets() {
  const wrap = $('#sheetWrap');
  if (!wrap) return;
  const avail = wrap.clientWidth - 20;
  if (avail <= 0) return;
  const scale = Math.min(1, avail / 793);
  const boxes = $$('.sheet-box', wrap);
  boxes.forEach(b => {
    const sh = b.querySelector('.sheet');
    if (sh) sh.style.transform = `scale(${scale})`;
    b.style.height = `${Math.round(1122 * scale)}px`;
  });
  if (boxes.length) {
    const last = boxes[boxes.length - 1].getBoundingClientRect();
    const top = wrap.getBoundingClientRect().top + parseFloat(getComputedStyle(wrap).paddingTop);
    wrap.style.height = `${Math.ceil(last.bottom - top + 12)}px`;
  }
  wrap.dataset.scale = String(scale);
}
function fmtDate(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
}

/* ── 10. 렌더: 설정 ──────────────────────────────────────── */
function renderSettings() {
  $('#setName').value = state.profile.name || '';
  $('#setBirth').value = state.profile.birth || '';
  $('#repName').value = state.profile.name || '';
  $('#repBirth').value = state.profile.birth || '';
  $('#setBig').setAttribute('aria-checked', String(!!state.settings.big));
  $('#setVoice').setAttribute('aria-checked', String(!!state.settings.voice));
  $$('[data-theme-set]').forEach(b => b.classList.toggle('is-on', b.dataset.themeSet === state.settings.theme));
  const r = $(`input[name="gluRef"][value="${state.settings.glucoseRef}"]`);
  if (r) r.checked = true;

  const days = new Set(state.logs.map(l => dkey(new Date(l.ts))));
  const first = state.logs.length ? new Date(state.logs[0].ts) : null;
  const last = state.logs.length ? new Date(state.logs[state.logs.length - 1].ts) : null;
  $('#dataStats').innerHTML = `
    ${stat('기록', String(state.logs.length), '총 기록 수', '건')}
    ${stat('기록한 날', String(days.size), '기록이 있는 날', '일')}
    ${stat('마지막 기록', last ? `${last.getMonth() + 1}/${last.getDate()}` : '—', first ? `시작 ${first.getFullYear()}.${first.getMonth() + 1}.${first.getDate()}` : '')}`;
}

/* ── 11. 기록 저장 ───────────────────────────────────────── */
function setErr(id, msg) {
  const el = $(id);
  if (el) el.textContent = msg || '';
}
function bad(id, on) {
  const el = $(id);
  if (el) el.classList.toggle('bad', !!on);
}
function readTime(dateId, timeId) {
  const dv = $(dateId).value, tv = $(timeId).value;
  if (!dv || !tv) return null;
  const t = new Date(`${dv}T${tv}`).getTime();
  return Number.isFinite(t) ? t : null;
}
function checkFuture(ts) {
  if (ts > Date.now() + 60000) return '아직 오지 않은 시각이에요. 날짜와 시각을 확인해 주세요.';
  return '';
}

function saveBp() {
  const sysRaw = $('#inSys').value.trim();
  const diaRaw = $('#inDia').value.trim();
  const pulseRaw = $('#inPulse').value.trim();
  const sys = Number(sysRaw), dia = Number(diaRaw);
  const pulse = pulseRaw ? Number(pulseRaw) : null;
  bad('#inSys', false); bad('#inDia', false);
  if (!sysRaw && !diaRaw) { setErr('#bpErr', '수축기(위)와 이완기(아래) 숫자를 넣어 주세요.'); bad('#inSys', true); bad('#inDia', true); return; }
  if (!/^\d{1,3}$/.test(sysRaw) || !/^\d{1,3}$/.test(diaRaw)) {
    setErr('#bpErr', '숫자만 넣어 주세요. 소수점이나 글자는 넣을 수 없어요. (예: 128)');
    bad('#inSys', true); bad('#inDia', true); return;
  }
  if (pulseRaw && !/^\d{1,3}$/.test(pulseRaw)) { setErr('#bpErr', '맥박은 숫자만 넣어 주세요. 모르면 비워 두셔도 돼요.'); return; }
  if (sys < 60 || sys > 260) { setErr('#bpErr', '수축기는 60~260 사이로 넣어 주세요. 혈압계에 나온 숫자를 그대로 적으면 돼요.'); bad('#inSys', true); return; }
  if (dia < 30 || dia > 160) { setErr('#bpErr', '이완기는 30~160 사이로 넣어 주세요.'); bad('#inDia', true); return; }
  if (sys <= dia) { setErr('#bpErr', '위 숫자(수축기)가 아래 숫자(이완기)보다 커야 해요. 순서를 바꿔 보세요.'); bad('#inSys', true); bad('#inDia', true); return; }
  if (pulse != null && (!Number.isFinite(pulse) || pulse < 30 || pulse > 220)) { setErr('#bpErr', '맥박은 30~220 사이로 넣어 주세요. 모르면 비워 두셔도 돼요.'); return; }
  const ts = readTime('#inBpDate', '#inBpTime');
  if (!ts) { setErr('#bpErr', '날짜와 시각을 넣어 주세요.'); return; }
  const fut = checkFuture(ts); if (fut) { setErr('#bpErr', fut); return; }
  const slot = $('.chip[data-slot].is-on')?.dataset.slot || slotForHour(new Date(ts).getHours());
  const rec = { id: editingId || uid(), ts, kind: 'bp', sys, dia, slot };
  if (pulse != null) rec.pulse = pulse;
  if (!commit(rec, '#bpErr')) return;
  $('#inSys').value = ''; $('#inDia').value = ''; $('#inPulse').value = '';
  resetTime('#inBpDate', '#inBpTime');
  slotTouched = false;
  const nowSlot = slotForHour(new Date().getHours());
  $$('.chip[data-slot]').forEach(c => c.classList.toggle('is-on', c.dataset.slot === nowSlot));
  updateBadges();
  toastSave(rec);
}

function saveGlucose() {
  const raw = $('#inGlucose').value.trim();
  const v = Number(raw);
  bad('#inGlucose', false);
  if (!raw) { setErr('#gluErr', '혈당 숫자를 넣어 주세요. (예: 110)'); bad('#inGlucose', true); return; }
  if (!/^\d{1,3}$/.test(raw)) { setErr('#gluErr', '숫자만 넣어 주세요. 소수점이나 글자는 넣을 수 없어요.'); bad('#inGlucose', true); return; }
  if (v < 20 || v > 700) { setErr('#gluErr', '혈당은 20~700 사이로 넣어 주세요. 혈당계에 나온 숫자를 그대로 적으면 돼요.'); bad('#inGlucose', true); return; }
  const ts = readTime('#inGluDate', '#inGluTime');
  if (!ts) { setErr('#gluErr', '날짜와 시각을 넣어 주세요.'); return; }
  const fut = checkFuture(ts); if (fut) { setErr('#gluErr', fut); return; }
  const when = $('.chip[data-when].is-on')?.dataset.when || 'fasting';
  const rec = { id: editingId || uid(), ts, kind: 'glucose', value: v, when };
  if (!commit(rec, '#gluErr')) return;
  $('#inGlucose').value = '';
  resetTime('#inGluDate', '#inGluTime');
  updateBadges();
  toastSave(rec);
}

function saveWeight() {
  const raw = $('#inWeight').value.trim().replace(',', '.');
  const v = Number(raw);
  bad('#inWeight', false);
  if (!raw) { setErr('#wtErr', '체중 숫자를 넣어 주세요. (예: 62.5)'); bad('#inWeight', true); return; }
  if (!/^\d{1,3}(\.\d)?$/.test(raw)) { setErr('#wtErr', '체중은 숫자와 소수점 한 자리까지만 넣어 주세요. (예: 62.5)'); bad('#inWeight', true); return; }
  if (v < 20 || v > 300) { setErr('#wtErr', '체중은 20~300kg 사이로 넣어 주세요.'); bad('#inWeight', true); return; }
  const ts = readTime('#inWtDate', '#inWtTime');
  if (!ts) { setErr('#wtErr', '날짜와 시각을 넣어 주세요.'); return; }
  const fut = checkFuture(ts); if (fut) { setErr('#wtErr', fut); return; }
  const rec = { id: editingId || uid(), ts, kind: 'weight', value: Math.round(v * 10) / 10 };
  if (!commit(rec, '#wtErr')) return;
  $('#inWeight').value = '';
  resetTime('#inWtDate', '#inWtTime');
  toastSave(rec);
}

function commit(rec, errSel) {
  setErr(errSel, '');
  const before = JSON.parse(JSON.stringify({ logs: state.logs, days: state.days }));
  const wasEditing = editingId;
  if (editingId) {
    const i = state.logs.findIndex(l => l.id === editingId);
    const prev = i >= 0 ? { ...state.logs[i] } : null;
    if (i >= 0) state.logs[i] = rec; else state.logs.push(rec);
    state.logs.sort((a, b) => a.ts - b.ts);
    undo = { type: 'edit', id: rec.id, prev };
    editingId = null;
    exitEditMode();
  } else {
    state.logs.push(rec);
    state.logs.sort((a, b) => a.ts - b.ts);
    undo = { type: 'add', id: rec.id };
  }
  if (!persist()) {
    // 저장 실패 → 화면 상태를 되돌리고 입력값을 남긴다.
    // 수정 중이었다면 editingId를 유지해, 다시 저장할 때 같은 기록을 고치도록 한다(중복 생성 방지).
    state.logs = before.logs;
    state.days = before.days;
    undo = null;
    editingId = wasEditing;   // 수정 중이던 기록을 그대로 다시 고칠 수 있게 유지
    exitEditMode(!!wasEditing);
    renderAll();
    setErr(errSel, '저장하지 못했어요. 브라우저 저장 공간이 가득 찼을 수 있어요. 설정에서 JSON 백업 후 오래된 기록을 정리해 주세요.');
    toast('저장하지 못했어요. 기록은 그대로 남아 있어요.', null, 6000);
    return false;
  }
  renderAll();
  return true;
}

function toastSave(rec) {
  const label = rec.kind === 'bp' ? `혈압 ${rec.sys}/${rec.dia}`
    : rec.kind === 'glucose' ? `혈당 ${rec.value}`
      : `체중 ${num1(rec.value)}kg`;
  toast(`${label} 기록했어요`, () => {
    if (!undo) return;
    const u = undo;
    const okUndo = saveWith(() => {
      if (u.type === 'add') state.logs = state.logs.filter(l => l.id !== u.id);
      else if (u.type === 'edit' && u.prev) {
        const i = state.logs.findIndex(l => l.id === u.id);
        if (i >= 0) state.logs[i] = u.prev;
      }
    });
    undo = null;
    renderAll();
    if (okUndo) toast('되돌렸어요');
  });
}

function editLog(id) {
  const l = state.logs.find(x => x.id === id);
  if (!l) return;
  editingId = id;
  switchKind(l.kind);
  const d = new Date(l.ts);
  const dv = dkey(d), tv = hhmm(l.ts);
  if (l.kind === 'bp') {
    $('#inSys').value = l.sys; $('#inDia').value = l.dia;
    $('#inPulse').value = l.pulse || '';
    $('#inBpDate').value = dv; $('#inBpTime').value = tv;
    $$('.chip[data-slot]').forEach(c => c.classList.toggle('is-on', c.dataset.slot === l.slot));
    slotTouched = true;
  } else if (l.kind === 'glucose') {
    $('#inGlucose').value = l.value;
    $('#inGluDate').value = dv; $('#inGluTime').value = tv;
    $$('.chip[data-when]').forEach(c => c.classList.toggle('is-on', c.dataset.when === l.when));
  } else {
    $('#inWeight').value = l.value;
    $('#inWtDate').value = dv; $('#inWtTime').value = tv;
  }
  refreshTimeKo();
  $('#editHint').hidden = false;
  $$('.save-row .btn.primary').forEach(b => { b.dataset.label = b.dataset.label || b.textContent; b.textContent = '수정 저장'; });
  go('record');
  window.scrollTo({ top: $('.recorder').offsetTop - 80, behavior: 'smooth' });
  updateBadges();
  setTimeout(() => (l.kind === 'bp' ? $('#inSys') : l.kind === 'glucose' ? $('#inGlucose') : $('#inWeight'))?.focus(), 320);
}
function exitEditMode(keepEdit) {
  if (!keepEdit) editingId = null;
  $('#editHint').hidden = !keepEdit;
  if (!keepEdit) $$('.save-row .btn.primary').forEach(b => { if (b.dataset.label) b.textContent = b.dataset.label; });
  setErr('#bpErr', ''); setErr('#gluErr', ''); setErr('#wtErr', '');
  bad('#inSys', false); bad('#inDia', false); bad('#inGlucose', false); bad('#inWeight', false);
}
function delLog(id) {
  const i = state.logs.findIndex(l => l.id === id);
  if (i < 0) return;
  const prev = state.logs[i];
  if (!saveWith(() => { state.logs.splice(i, 1); })) return;
  renderAll();
  toast('기록을 지웠어요', () => {
    const okBack = saveWith(() => {
      state.logs.push(prev);
      state.logs.sort((a, b) => a.ts - b.ts);
    });
    renderAll();
    if (okBack) toast('되살렸어요');
  });
}

function timeKoText(tv) {
  if (!tv || !/^\d{1,2}:\d{2}$/.test(tv)) return '';
  const [h, m] = tv.split(':').map(Number);
  const period = h < 6 ? '새벽' : h < 12 ? '오전' : h < 18 ? '오후' : '저녁';
  const h12 = h % 12 || 12;
  return `${period} ${h12}시${m ? ` ${m}분` : ''}`;
}
function dateKoText(dv) {
  if (!dv) return '';
  const today = dkey(new Date());
  const yest = dkey(new Date(Date.now() - DAY));
  if (dv === today) return '오늘';
  if (dv === yest) return '어제';
  const d = parseKey(dv);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEK_KO[d.getDay()]})`;
}
function refreshTimeKo() {
  const pairs = [['#bpDateKo', '#inBpDate', '#bpTimeKo', '#inBpTime'],
    ['#gluDateKo', '#inGluDate', '#gluTimeKo', '#inGluTime'],
    ['#wtDateKo', '#inWtDate', null, null]];
  pairs.forEach(([dKo, dIn, tKo, tIn]) => {
    const a = $(dKo); if (a) a.textContent = dateKoText($(dIn).value);
    const b = tKo ? $(tKo) : null;
    if (b && tIn) b.textContent = timeKoText($(tIn).value);
  });
}

function resetTime(dateId, timeId) {
  const now = new Date();
  $(dateId).value = dkey(now);
  $(timeId).value = hhmm(now);
  refreshTimeKo();
}
function switchKind(kind) {
  recKind = kind;
  $$('.seg-btn').forEach(b => {
    const on = b.dataset.kind === kind;
    b.classList.toggle('is-on', on);
    b.setAttribute('aria-selected', String(on));
  });
  $$('.pane').forEach(p => { p.hidden = p.dataset.pane !== kind; });
  const sub = { bp: '잰 숫자를 그대로 넣으시면 돼요. 잘못 넣어도 바로 고칠 수 있어요.',
    glucose: '혈당계에 나온 숫자만 넣으면 돼요. 공복인지 식후인지 함께 골라 주세요.',
    weight: '같은 시간에 재면 변화가 잘 보여요.' };
  $('#recSub').textContent = sub[kind];
}

function updateBadges() {
  const sysRaw = $('#inSys').value.trim(), diaRaw = $('#inDia').value.trim();
  const sys = sysRaw ? Number(sysRaw) : NaN, dia = diaRaw ? Number(diaRaw) : NaN;
  const b = bpBand(sys, dia);
  const el = $('#bpBadge');
  el.className = 'livebadge' + (b ? ' ' + b : '');
  el.textContent = b ? `${bandText(b)} (가정혈압 ${REF.bpHome.sys}/${REF.bpHome.dia} 기준)`
    : '값을 넣으면 참고 범위와 비교해 드려요';
  el.title = bandTitle('bp');
  const warn = $('#bpSafety');
  if (warn) {
    const msg = Number.isFinite(sys) && Number.isFinite(dia) && sys > 0 && dia > 0
      ? safetyNote('bp', { sys, dia }) : '';
    warn.textContent = msg;
    warn.hidden = !msg;
  }

  const gvRaw = $('#inGlucose').value.trim();
  const gv = gvRaw ? Number(gvRaw) : NaN;
  const when = $('.chip[data-when].is-on')?.dataset.when || 'fasting';
  const gb = gluBand(gv, when);
  const ge = $('#gluBadge');
  ge.className = 'livebadge' + (gb ? ' ' + gb : '');
  ge.textContent = gb ? `${bandText(gb)} (${REF.glu[state.settings.glucoseRef].label})`
    : '값을 넣으면 참고 범위와 비교해 드려요';
  ge.title = bandTitle('glucose');
  const gw = $('#gluSafety');
  if (gw) {
    const msg = Number.isFinite(gv) && gv > 0 ? safetyNote('glucose', gv) : '';
    gw.textContent = msg;
    gw.hidden = !msg;
  }
}

/* ── 12. 토스트·모달 ─────────────────────────────────────── */
function toast(msg, undoFn, ms = 3600) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(msg)}</span>${undoFn ? '<button type="button" id="toastUndo">되돌리기</button>' : ''}`;
  el.classList.add('on');
  if (undoFn) $('#toastUndo').onclick = () => { el.classList.remove('on'); undoFn(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), ms);
}
function dialog({ title, body, actions }) {
  const dlg = $('#dlg');
  $('#dlgTitle').textContent = title;
  $('#dlgBody').innerHTML = body;
  $('#dlgActions').innerHTML = '';
  (actions || [{ label: '확인', kind: 'primary', value: 'ok' }]).forEach(a => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `btn ${a.kind || 'soft'}`;
    b.textContent = a.label;
    b.onclick = () => { dlg.close(a.value || 'ok'); };
    $('#dlgActions').appendChild(b);
  });
  dlg.showModal();
  return dlg;
}
function confirmDialog(title, body, okLabel = '확인', kind = 'danger') {
  return new Promise(res => {
    const dlg = dialog({ title, body, actions: [{ label: '취소', kind: 'ghost', value: 'no' }, { label: okLabel, kind, value: 'yes' }] });
    dlg.addEventListener('close', () => res(dlg.returnValue === 'yes'), { once: true });
  });
}

/* ── 13. 내보내기/가져오기 ───────────────────────────────── */
function csvString() {
  const head = ['날짜', '시각', '종류', '수축기', '이완기', '맥박', '혈당', '혈당시점', '체중(kg)', '복약(아침)', '복약(저녁)', '컨디션', '특이사항'];
  const q = v => {
    let s = String(v == null ? '' : v);
    // 스프레드시트 수식 삽입(CSV injection) 방어: =,+,-,@,탭,CR으로 시작하면 앞에 ' 붙임
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [head.join(',')];
  const sorted = [...state.logs].sort((a, b) => a.ts - b.ts);
  sorted.forEach(l => {
    const d = new Date(l.ts);
    const k = dkey(d);
    const day = state.days[k] || {};
    lines.push([
      k, hhmm(l.ts), KIND_LABEL[l.kind],
      l.kind === 'bp' ? l.sys : '', l.kind === 'bp' ? l.dia : '', l.kind === 'bp' ? (l.pulse || '') : '',
      l.kind === 'glucose' ? l.value : '', l.kind === 'glucose' ? (l.when === 'post' ? '식후2시간' : '공복') : '',
      l.kind === 'weight' ? num1(l.value) : '',
      day.med && day.med.m === true ? 'O' : day.med && day.med.m === false ? 'X' : '',
      day.med && day.med.e === true ? 'O' : day.med && day.med.e === false ? 'X' : '',
      day.mood || '', day.note || l.note || ''
    ].map(q).join(','));
  });
  // 측정 없이 복약·컨디션·특이사항만 있는 날도 한 줄로 남긴다
  const logDays = new Set(sorted.map(l => dkey(new Date(l.ts))));
  Object.keys(state.days).sort().forEach(k => {
    if (logDays.has(k)) return;
    const d = state.days[k];
    if (!(d.note || d.mood || d.med.m === true || d.med.m === false || d.med.e === true || d.med.e === false)) return;
    lines.push([k, '', '복약·메모', '', '', '', '', '', '',
      d.med.m === true ? 'O' : d.med.m === false ? 'X' : '',
      d.med.e === true ? 'O' : d.med.e === false ? 'X' : '',
      d.mood || '', d.note || ''].map(q).join(','));
  });
  return '\ufeff' + lines.join('\r\n') + '\r\n';
}
function jsonString() {
  return JSON.stringify({
    app: '건강계기판', appEn: 'Vitals Gauge', version: 1,
    exportedAt: new Date().toISOString(),
    note: '이 파일에는 건강 기록이 들어 있습니다. 본인만 보관하세요.',
    data: state
  }, null, 2);
}
function download(name, text, type) {
  const blob = new Blob([text], { type: type || 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
function stamp() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
async function importJSON(text) {
  let obj;
  try { obj = JSON.parse(text); } catch (e) { toast('백업 파일을 읽을 수 없어요. JSON 파일인지 확인해 주세요.'); return; }
  const data = obj && obj.data ? obj.data : obj;
  const inc = sanitize(data);
  // 남의 백업 파일에 담긴 '음성 입력 동의'를 가져오지 않는다 — 이 기기에서 직접 동의해야 한다
  inc.settings.voiceConsent = false;
  if (!inc.logs.length && !Object.keys(inc.days).length) { toast('백업 파일에 기록이 없어요.'); return; }
  // 다른 사람 수첩의 백업을 이 수첩에 섞지 않도록 이름·생년을 대조한다
  const myName = (state.profile.name || '').trim();
  const myBirth = (state.profile.birth || '').trim();
  const inName = (inc.profile.name || '').trim();
  const inBirth = (inc.profile.birth || '').trim();
  // 한쪽이 비어 있어도 다른 쪽에 이름이 있으면 '같은 사람'이라고 볼 수 없다
  const nameDiff = (myName || inName) ? myName !== inName : false;
  const birthDiff = (myBirth || inBirth) ? myBirth !== inBirth : false;
  const mismatch = nameDiff || birthDiff;
  const who = (n, b) => `${esc(n || '이름 없음')}${b ? ' · ' + esc(b) + '년' : ''}`;
  const dlg = dialog({
    title: mismatch ? '다른 사람 기록일 수 있어요' : '백업을 불러올까요?',
    body: `<p>지금 수첩 <b>${who(myName, myBirth)}</b> · 백업 파일 <b>${who(inName, inBirth)}</b></p>
      <p style="margin-top:8px">지금 기록 <b>${state.logs.length}건</b> · 백업 파일 <b>${inc.logs.length}건</b></p>
      ${mismatch ? `<p style="margin-top:10px;color:#B3261E"><b>이름이나 생년이 달라요(한쪽이 비어 있어도 섞지 않습니다).</b> 한 사람의 건강 기록을 병원에 내려면 섞으면 안 됩니다. 다른 사람 기록이면 <b>덮어쓰기</b>만 고르거나, 이 기기에서 따로 쓰세요. (섞기는 막았습니다)</p>`
        : `<p style="margin-top:8px"><b>합치기</b>는 두 기록을 모두 남기고, <b>덮어쓰기</b>는 지금 기록을 지우고 백업으로 바꿉니다.</p>`}`,
    actions: mismatch
      ? [{ label: '취소', kind: 'ghost', value: 'no' }, { label: '덮어쓰기', kind: 'danger', value: 'replace' }]
      : [
        { label: '취소', kind: 'ghost', value: 'no' },
        { label: '덮어쓰기', kind: 'danger', value: 'replace' },
        { label: '합치기', kind: 'primary', value: 'merge' }
      ]
  });
  const choice = await new Promise(res => dlg.addEventListener('close', () => res(dlg.returnValue), { once: true }));
  if (choice === 'no' || !choice) return;
  const snap = snapState();
  if (choice === 'replace') state = inc;
  else {
    const map = new Map(state.logs.map(l => [l.id, l]));
    inc.logs.forEach(l => map.set(l.id, l));
    state.logs = [...map.values()].sort((a, b) => a.ts - b.ts);
    Object.keys(inc.days).forEach(k => { state.days[k] = Object.assign({}, state.days[k], inc.days[k]); });
    if (!state.profile.name && inc.profile.name) state.profile = inc.profile;
  }
  if (!persist()) {
    state = JSON.parse(snap);
    applySettings(); renderAll();
    toast(SAVE_FAIL, null, 6500);
    return;
  }
  applySettings(); renderAll();
  toast(`백업을 불러왔어요 · 기록 ${state.logs.length}건`);
}

/* ── 14. 설정 적용 ───────────────────────────────────────── */
function applySettings() {
  document.documentElement.dataset.theme = state.settings.theme;
  document.documentElement.classList.toggle('big', !!state.settings.big);
  $('#bigToggle').setAttribute('aria-pressed', String(!!state.settings.big));
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const showMic = !!(SR && state.settings.voice);
  $$('.btn.mic').forEach(b => { b.hidden = !showMic; });
  if (!SR) {
    const n = $('#voiceNote');
    if (n) n.textContent = '이 브라우저는 말로 입력을 지원하지 않아요. 숫자를 직접 넣어 주세요. (크롬·엣지에서 사용할 수 있어요)';
  } else if (!state.settings.voice) {
    $('#voiceNote').textContent = '말로 입력을 꺼 두었어요. 설정에서 다시 켤 수 있어요.';
  }
  const meta = document.querySelector('meta[name="theme-color"]:not([media])');
  if (meta) meta.setAttribute('content', state.settings.theme === 'dark' ? '#071518'
    : state.settings.theme === 'light' ? '#EFF5F3' : '#EFF5F3');
}

/* ── 15. 라우터 ──────────────────────────────────────────── */
let currentView = 'record';
function go(view, push = true) {
  currentView = view;
  $$('.view').forEach(v => { v.hidden = v.dataset.view !== view; });
  $$('.tabs .tab, .tabbar .tb').forEach(b => {
    const on = b.dataset.go === view;
    b.classList.toggle('is-on', on);
    if (b.getAttribute('role') === 'tab') b.setAttribute('aria-selected', String(on));
  });
  if (push && location.hash !== `#${view}`) history.replaceState(null, '', `#${view}`);
  if (view === 'trend') { renderTrend(); }
  if (view === 'report') { requestAnimationFrame(() => { renderReport(); }); }
  if (view === 'settings') { renderSettings(); }
  if (view === 'record') { updateBadges(); renderTodayList(); }
  window.scrollTo({ top: 0, behavior: 'auto' });
}

/* ── 16. 음성 입력 ───────────────────────────────────────── */
let recog = null;
async function startVoice(kind) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { toast('이 브라우저는 말로 입력을 지원하지 않아요.'); return; }
  if (state.settings.voiceConsent !== true) {
    const yes = await confirmDialog('말로 입력을 시작할까요?',
      `<p>말로 입력은 브라우저(크롬·엣지 등)의 음성인식 기능을 씁니다. 이때 <b>목소리가 브라우저 회사의 서버로 전송되어 처리될 수 있어요.</b></p>
       <p style="margin-top:8px">건강계기판은 음성을 저장하거나 보내지 않고, 알아들었을 때 숫자만 받아 적습니다.</p>
       <p style="margin-top:8px"><b>이름·병명·약 이름 같은 말은 하지 마세요.</b> 숫자만 말하면 됩니다.</p>`,
      '동의하고 시작', 'primary');
    if (!yes) { toast('말로 입력을 시작하지 않았어요.'); return; }
    if (!saveWith(() => { state.settings.voiceConsent = true; })) return;
  }
  if (recog) { try { recog.abort(); } catch (e) { } recog = null; }
  const r = new SR();
  recog = r;
  r.lang = 'ko-KR';
  r.interimResults = false;
  r.maxAlternatives = 1;
  r.onresult = ev => {
    const text = ev.results[0][0].transcript;
    const nums = parseSpokenKo(text);
    if (kind === 'bp') {
      if (nums.length >= 2) {
        $('#inSys').value = nums[0];
        $('#inDia').value = nums[1];
        if (nums.length >= 3) $('#inPulse').value = nums[2];
        updateBadges();
        toast(`들었어요 · ${nums.slice(0, 3).join(' / ')}`);
        if (!readTime('#inBpDate', '#inBpTime')) resetTime('#inBpDate', '#inBpTime');
      } else {
        toast(`“${text}” — 숫자 두 개를 못 알아들었어요. “백이십팔 팔십이”처럼 말해 보세요.`, null, 5200);
      }
    } else if (kind === 'glucose') {
      if (nums.length >= 1) {
        $('#inGlucose').value = nums[0]; updateBadges();
        toast(`들었어요 · ${nums[0]}`);
      } else toast(`“${text}” — 숫자를 못 알아들었어요. 다시 말해 주세요.`, null, 4600);
    }
  };
  r.onerror = () => toast('음성을 못 들었어요. 조용한 곳에서 다시 해 보세요.', null, 4200);
  r.onend = () => { recog = null; };
  try { r.start(); toast('듣고 있어요 · 숫자를 말해 주세요'); }
  catch (e) { toast('음성 입력을 시작할 수 없어요.'); }
}

/* ── 17. PWA ─────────────────────────────────────────────── */
let installPrompt = null;
function initPWA() {
  const isStandalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (isStandalone) document.body.classList.add('is-standalone');
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    installPrompt = e;
    document.body.classList.add('can-install');
  });
  window.addEventListener('appinstalled', () => {
    document.body.classList.remove('can-install');
    installPrompt = null;
    toast('홈 화면에 추가했어요. 이제 앱처럼 열려요.');
  });
  const swEl = $('#swState');
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js')
      .then(() => navigator.serviceWorker.ready)
      .then(async () => {
        let ready = false;
        try {
          // '몇 개 저장됨'이 아니라 '지금 쓰는 app.js 버전이 캐시에 있는지'로 판단한다
          const want = [document.querySelector('link[href*="assets/app.css"]'),
            document.querySelector('script[src*="assets/app.js"]')]
            .filter(Boolean).map(el => new URL(el.getAttribute('href') || el.getAttribute('src'), location.href).href);
          want.push(new URL('index.html', location.href).href);
          const names = await caches.keys();
          const mine = names.filter(n => n.startsWith('vitals-gauge'));
          for (const n of mine) {
            const c = await caches.open(n);
            const keys = await c.keys();
            if (!keys.length) continue;
            if (!want.length || want.every(w => keys.some(r => r.url === w))) { ready = true; break; }
          }
        } catch (e) { ready = false; }
        if (swEl) {
          swEl.textContent = ready
            ? '오프라인 저장 준비 완료 · 인터넷이 없어도 열립니다.'
            : '오프라인 저장을 준비하는 중이에요. 잠시 뒤 새로고침해 주세요.';
        }
      })
      .catch(() => {
        if (swEl) swEl.textContent = '이 브라우저에서는 오프라인 저장을 쓸 수 없어요.';
      });
  } else if (swEl) {
    swEl.textContent = '오프라인 저장은 웹 주소로 열었을 때 동작해요.';
  }
  const installAction = async () => {
    if (installPrompt) {
      installPrompt.prompt();
      const res = await installPrompt.userChoice;
      if (res && res.outcome === 'accepted') toast('설치를 시작했어요.');
      installPrompt = null;
      document.body.classList.remove('can-install');
      return;
    }
    if (isStandalone) { toast('이미 앱처럼 열려 있어요.'); return; }
    const iOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
    dialog({
      title: '홈 화면에 추가하기',
      body: iOS
        ? `<ol><li>Safari 아래쪽 <b>공유</b> 버튼을 누릅니다.</li><li><b>홈 화면에 추가</b>를 고릅니다.</li><li>오른쪽 위 <b>추가</b>를 누릅니다.</li></ol>
           <p style="margin-top:10px">추가하면 앱처럼 전체 화면으로 열리고, 인터넷이 없어도 기록할 수 있어요.</p>`
        : `<ol><li>브라우저 오른쪽 위 <b>⋮ 메뉴</b>를 엽니다.</li><li><b>앱 설치</b> 또는 <b>홈 화면에 추가</b>를 고릅니다.</li><li><b>설치</b>를 누릅니다.</li></ol>
           <p style="margin-top:10px">이미 설치되어 있다면 이 안내는 필요 없어요. 주소창 없이 열리면 설치된 상태예요.</p>`,
      actions: [{ label: '알겠어요', kind: 'primary', value: 'ok' }]
    });
  };
  $('#installBtn')?.addEventListener('click', installAction);
  $('#installBtn2')?.addEventListener('click', installAction);
}

/* ── 18. 숫자 카운트업 ───────────────────────────────────── */
function countUp(el, to, opts = {}) {
  if (!el) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const from = Number(el.dataset.v || 0);
  el.dataset.v = String(to);
  if (reduced || from === to) { el.textContent = String(to); return; }
  const dur = 520, t0 = performance.now();
  const step = now => {
    const p = clamp((now - t0) / dur, 0, 1);
    const e = 1 - Math.pow(1 - p, 3);
    el.textContent = String(Math.round(from + (to - from) * e));
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* ── 19. 이벤트 ──────────────────────────────────────────── */
function renderAll() {
  renderTodayStrip();
  renderTodayList();
  renderHistory();
  renderDayCard();
  tip();
  if (currentView === 'trend') renderTrend();
  if (currentView === 'report') renderReport();
  if (currentView === 'settings') renderSettings();
}

function bind() {
  // 탭 이동
  $$('[data-go]').forEach(b => b.addEventListener('click', e => {
    e.preventDefault();
    go(b.dataset.go);
  }));
  window.addEventListener('hashchange', () => {
    const v = location.hash.replace('#', '');
    if (['record', 'trend', 'report', 'settings'].includes(v) && v !== currentView) go(v, false);
  });

  // 종류 전환
  $$('.seg-btn').forEach(b => b.addEventListener('click', () => { exitEditMode(); switchKind(b.dataset.kind); }));

  // 슬롯 칩
  $$('.chip[data-slot]').forEach(c => c.addEventListener('click', () => {
    $$('.chip[data-slot]').forEach(x => x.classList.toggle('is-on', x === c));
    slotTouched = true;
  }));
  // 혈당 시점
  $$('.chip[data-when]').forEach(c => c.addEventListener('click', () => {
    $$('.chip[data-when]').forEach(x => x.classList.toggle('is-on', x === c));
    updateBadges();
  }));
  // 기간
  $$('[data-period]').forEach(c => c.addEventListener('click', () => {
    period = Number(c.dataset.period);
    $$('[data-period]').forEach(x => x.classList.toggle('is-on', x === c));
    renderTrend();
  }));
  // 기록지 기간
  $$('[data-rep]').forEach(c => c.addEventListener('click', () => {
    repPeriod = Number(c.dataset.rep);
    $$('[data-rep]').forEach(x => x.classList.toggle('is-on', x === c));
    renderReport();
  }));

  // 입력 실시간 배지
  ['#inSys', '#inDia', '#inGlucose'].forEach(sel => {
    $(sel).addEventListener('input', updateBadges);
  });

  // 시간 바꾸면 슬롯 자동
  ['#inBpTime', '#inGluTime'].forEach(sel => $(sel)?.addEventListener('change', refreshTimeKo));
  ['#inBpTime', '#inBpDate'].forEach(sel => $(sel).addEventListener('change', () => {
    if (slotTouched) return;
    const ts = readTime('#inBpDate', '#inBpTime');
    if (!ts) return;
    const s = slotForHour(new Date(ts).getHours());
    $$('.chip[data-slot]').forEach(c => c.classList.toggle('is-on', c.dataset.slot === s));
  }));

  // 저장
  $('#saveBp').addEventListener('click', saveBp);
  $('#saveGlucose').addEventListener('click', saveGlucose);
  $('#saveWeight').addEventListener('click', saveWeight);
  $('#cancelEdit').addEventListener('click', () => { exitEditMode(); toast('수정을 그만두었어요'); });
  ['#inSys', '#inDia', '#inPulse', '#inGlucose', '#inWeight'].forEach(sel => {
    $(sel).addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      if (recKind === 'bp') saveBp(); else if (recKind === 'glucose') saveGlucose(); else saveWeight();
    });
  });

  // 목록: 수정/삭제 (오늘 + 지난 기록)
  const listClick = e => {
    const ed = e.target.closest('[data-edit]');
    const dl = e.target.closest('[data-del]');
    if (ed) editLog(ed.dataset.edit);
    if (dl) delLog(dl.dataset.del);
  };
  $('#todayList').addEventListener('click', listClick);
  $('#historyBox').addEventListener('click', listClick);
  $('#historyToggle').addEventListener('click', () => {
    const box = $('#historyBox');
    const open = box.hidden;
    box.hidden = !open;
    $('#historyToggle').setAttribute('aria-expanded', String(open));
    $('#historyToggle').textContent = open ? '지난 기록 접기' : '지난 기록 보기 (최근 90일)';
    if (open) renderHistory();
  });

  // 복약·컨디션·메모
  const day = () => {
    const k = dkey(new Date());
    if (!state.days[k]) state.days[k] = { med: { m: null, e: null }, mood: '', note: '' };
    return state.days[k];
  };
  const cycle = v => (v === true ? false : v === false ? null : true);
  const saveDay = mut => {
    const ok = saveWith(() => mut(day()));
    renderTodayStrip(); renderDayCard();
    if (ok) flashSaved();
  };
  $('#medMorning').addEventListener('click', () => saveDay(d => { d.med.m = cycle(d.med.m); }));
  $('#medEvening').addEventListener('click', () => saveDay(d => { d.med.e = cycle(d.med.e); }));
  $$('.chip.mood').forEach(c => c.addEventListener('click', () => {
    saveDay(d => { d.mood = d.mood === c.dataset.mood ? '' : c.dataset.mood; });
  }));
  let noteTimer = null;
  $('#dayNote').addEventListener('input', e => {
    clearTimeout(noteTimer);
    const val = e.target.value.slice(0, 200);
    noteTimer = setTimeout(() => saveDay(d => { d.note = val; }), 400);
  });

  // 보기 설정
  $('#bigToggle').addEventListener('click', () => {
    const ok = saveWith(() => { state.settings.big = !state.settings.big; });
    applySettings();
    toast(ok ? (state.settings.big ? '글씨를 크게 했어요' : '글씨를 기본 크기로 했어요') : SAVE_FAIL, null, ok ? 3600 : 6500);
  });
  $('#themeToggle').addEventListener('click', () => {
    const order = ['auto', 'light', 'dark'];
    const ok = saveWith(() => {
      state.settings.theme = order[(order.indexOf(state.settings.theme) + 1) % 3];
    });
    applySettings(); renderSettings();
    const next = state.settings.theme;
    toast(ok ? (next === 'auto' ? '기기 설정에 맞췄어요' : next === 'light' ? '밝게 보기' : '어둡게 보기') : SAVE_FAIL,
      null, ok ? 3600 : 6500);
  });
  $('#setBig').setAttribute('aria-label', '큰 글씨');
  $('#setVoice').setAttribute('aria-label', '말로 입력');
  $('#setBig').addEventListener('click', () => {
    saveWith(() => { state.settings.big = !state.settings.big; });
    applySettings(); renderSettings();
  });
  $('#setVoice').addEventListener('click', () => {
    saveWith(() => { state.settings.voice = !state.settings.voice; });
    applySettings(); renderSettings();
  });
  $$('[data-theme-set]').forEach(b => b.addEventListener('click', () => {
    saveWith(() => { state.settings.theme = b.dataset.themeSet; });
    applySettings(); renderSettings();
  }));
  $$('input[name="gluRef"]').forEach(r => r.addEventListener('change', () => {
    if (!saveWith(() => { state.settings.glucoseRef = r.value; })) {
      $$('input[name="gluRef"]').forEach(x => { x.checked = x.value === state.settings.glucoseRef; });
      return;
    }
    updateBadges(); renderTodayList();
    if (currentView === 'trend') renderTrend();
    toast('혈당 참고 기준을 바꿨어요');
  }));

  // 이름/생년 — 포커스 시점의 저장값을 기억해 두었다가, 확인 뒤 저장이 실패하면 그 값으로 되돌린다
  let nameGuard = null;
  let birthGuard = null;
  ['#setName', '#repName'].forEach(sel => {
    if ($(sel)) $(sel).addEventListener('focus', () => { nameGuard = state.profile.name || ''; });
  });
  ['#setBirth', '#repBirth'].forEach(sel => {
    if ($(sel)) $(sel).addEventListener('focus', () => { birthGuard = state.profile.birth || ''; });
  });
  const syncProfileInputs = (key, skip) => {
    $$(key === 'name' ? '#setName,#repName' : '#setBirth,#repBirth')
      .forEach(x => { if (x !== skip) x.value = state.profile[key]; });
    if (currentView === 'report') renderReport();
  };
  // 입력 중에는 메모리에만 반영하고, 저장은 확인(change) 뒤에 한다 — 확인 전 저장으로 우회되지 않게
  [['#setName', 'name'], ['#setBirth', 'birth'], ['#repName', 'name'], ['#repBirth', 'birth']].forEach(([sel, key]) => {
    $(sel).addEventListener('input', e => {
      state.profile[key] = e.target.value.slice(0, key === 'birth' ? 4 : 20);
      syncProfileInputs(key, e.target);
    });
    $(sel).addEventListener('change', async () => {
      const after = state.profile[key] || '';
      // 되돌릴 기준값(포커스 시점 저장값). 없으면 지금 값.
      const before = key === 'name'
        ? (nameGuard === null ? after : nameGuard)
        : (birthGuard === null ? after : birthGuard);
      if (key === 'name') nameGuard = null; else birthGuard = null;
      // 메모리 값을 먼저 기준값으로 되돌려 두고, 저장은 saveWith 안에서 새 값으로 — 실패하면 기준값으로 롤백된다
      const commitValue = (want, okMsg) => {
        state.profile[key] = before;
        const okSaved = saveWith(() => { state.profile[key] = want; });
        if (!okSaved || !want) syncProfileInputs(key, null);
        if (okSaved && okMsg) toast(okMsg);
        return okSaved;
      };
      if (key === 'birth' || before === after) { commitValue(after); return; }
      if (!state.logs.length) { commitValue(after); return; }
      const yes = await confirmDialog('이름을 바꿀까요?',
        `<p>지금까지 쌓인 기록 <b>${state.logs.length}건</b>도 새 이름으로 함께 계산돼요.</p>
         <p style="margin-top:8px">다른 사람 기록이라면 이름을 바꾸지 말고, 이 기기나 브라우저를 따로 써 주세요.</p>`,
        '바꾸기', 'primary');
      if (yes) commitValue(after);
      else {
        state.profile.name = before;
        syncProfileInputs('name', null);
        toast('이름을 그대로 두었어요');
      }
    });
  });

  // 내보내기
  $('#printBtn').addEventListener('click', () => {
    const hasDays = Object.keys(state.days).some(k => {
      const d = state.days[k];
      return d.note || d.mood || d.med.m !== null || d.med.e !== null;
    });
    if (!state.logs.length && !hasDays) {
      toast('기록이 없어 기록지를 만들 수 없어요. 먼저 혈압을 기록해 주세요.');
      return;
    }
    renderReport();
    setTimeout(() => window.print(), 120);
  });
  const hasDayData = () => Object.keys(state.days).some(k => {
    const d = state.days[k] || {};
    const m = d.med || {};
    return !!(d.note || d.mood || m.m === true || m.m === false || m.e === true || m.e === false);
  });
  const doCsv = () => {
    if (!state.logs.length && !hasDayData()) return toast('내보낼 기록이 없어요.');
    const text = csvString();
    download(`건강계기판-기록-${stamp()}.csv`, text, 'text/csv;charset=utf-8');
    toast('CSV 파일을 내려받았어요');
  };
  $('#csvBtn').addEventListener('click', doCsv);
  $('#csvBtn2').addEventListener('click', doCsv);
  const doJson = () => {
    if (!state.logs.length && !Object.keys(state.days).length) return toast('백업할 기록이 없어요.');
    download(`건강계기판-백업-${stamp()}.json`, jsonString(), 'application/json');
    toast('백업 파일을 내려받았어요. 본인만 보관하세요.');
  };
  $('#jsonBtn').addEventListener('click', doJson);
  $('#backupBtn').addEventListener('click', doJson);
  $('#restoreBtn').addEventListener('click', () => $('#restoreFile').click());
  $('#restoreFile').addEventListener('change', e => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    const rd = new FileReader();
    rd.onload = () => importJSON(String(rd.result));
    rd.readAsText(f);
    e.target.value = '';
  });
  $('#wipeBtn').addEventListener('click', async () => {
    const yes = await confirmDialog('기록을 모두 지울까요?',
      `<p>이 기기에 저장된 기록 <b>${state.logs.length}건</b>과 복약·메모가 모두 사라집니다. 되돌릴 수 없어요.</p>
       <p style="margin-top:8px">먼저 <b>JSON 백업</b>을 받아 두시길 권해요.</p>`, '모두 지우기');
    if (!yes) return;
    const okWipe = saveWith(() => { state.logs = []; state.days = {}; });
    if (!okWipe) return;
    renderAll(); renderSettings();
    toast('모든 기록을 지웠어요');
  });

  // 말로 입력
  $$('[data-mic]').forEach(b => b.addEventListener('click', () => startVoice(b.dataset.mic)));

  // 창 크기 → 기록지 스케일
  let rz = null;
  window.addEventListener('resize', () => {
    clearTimeout(rz);
    rz = setTimeout(() => {
      if (currentView === 'report') fitSheets();
      if (currentView === 'trend') renderTrend();
    }, 160);
  });
  window.addEventListener('beforeprint', () => { if (currentView === 'report') fitSheets(); });
  setInterval(checkDayChange, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDayChange(); });
  window.addEventListener('storage', e => {
    if (e.key !== LS_KEY) return;
    state = load();
    applySettings();
    renderAll();
    if (currentView === 'settings') renderSettings();
    toast('다른 창에서 기록이 바뀌어 새로 불러왔어요');
  });
}

let lastDayKey = dkey(new Date());
function checkDayChange() {
  const k = dkey(new Date());
  if (k === lastDayKey) return;
  lastDayKey = k;
  ['#inBpDate', '#inGluDate', '#inWtDate'].forEach(x => { const el = $(x); if (el && !el.dataset.touched) el.value = k; });
  ['#inBpTime', '#inGluTime', '#inWtTime'].forEach(x => { const el = $(x); if (el) el.value = hhmm(Date.now()); });
  refreshTimeKo();
  renderAll();
}

function flashSaved() {
  const el = $('#daySaved');
  el.textContent = '저장했어요';
  el.classList.add('on');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('on'), 1600);
}

/* ── 20. 시작 ────────────────────────────────────────────── */
function boot() {
  state = load();
  applySettings();

  // 마스코트 주입
  const hero = $('#heroMascot'); if (hero) hero.innerHTML = mascot(200, 'hero');
  ['#expMascot', '#tipMascot'].forEach((s, i) => { const el = $(s); if (el) el.innerHTML = mascotHead('mh' + i); });
  const rm = $('#reportMascot'); if (rm) rm.innerHTML = mascotHead('mhr');

  // 날짜·시각 기본값
  ['#inBpDate', '#inGluDate', '#inWtDate'].forEach(s => resetTime(s, s.replace('Date', 'Time')));

  bind();
  switchKind('bp');
  renderAll();
  go('record', false);
  initPWA();

  // 테스트·디버그용 (읽기 전용 API)
  window.__gg = {
    get state() { return state; },
    parseSpokenKo,
    csvString, jsonString,
    setState(s) { state = sanitize(s); persist(); applySettings(); renderAll(); },
    add(log) { state.logs.push(log); state.logs.sort((a, b) => a.ts - b.ts); persist(); renderAll(); },
    renderReport, fitSheets, reportData,
    sanitize, importJSON, csvString, editLog, delLog,
    bpDays(n) {
      const to = Date.now();
      const from = startOfDay(new Date(to - (n - 1) * DAY)).getTime();
      const set = new Set(state.logs.filter(l => l.kind === 'bp' && l.ts >= from && l.ts <= to)
        .map(l => dkey(new Date(l.ts))));
      return set.size;
    },
    go
  };
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
})();
