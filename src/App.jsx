import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  User, TrendingUp, Target, Sword, Skull, Timer, Activity,
  Search, RotateCcw, Download, Plus, X, Check, Trash2, Play, Pause,
  Bell, Loader2, ScrollText, Award, Flame,
} from 'lucide-react';

/* ============================================================
   Duckie's OSRS Tracker
   Data sourced live from the Wise Old Man API (wiseoldman.net).
   ============================================================ */

const WOM_BASE = 'https://api.wiseoldman.net/v2';

// ---- skills ----
const SKILLS = [
  'Attack', 'Defence', 'Strength', 'Hitpoints', 'Ranged', 'Prayer', 'Magic',
  'Cooking', 'Woodcutting', 'Fletching', 'Fishing', 'Firemaking', 'Crafting',
  'Smithing', 'Mining', 'Herblore', 'Agility', 'Thieving', 'Slayer', 'Farming',
  'Runecraft', 'Hunter', 'Construction',
];
const SKILL_KEY = (name) => (name === 'Runecraft' ? 'runecrafting' : name.toLowerCase());

const CLUE_KEYS = [
  ['clue_scrolls_all', 'All'],
  ['clue_scrolls_beginner', 'Beginner'],
  ['clue_scrolls_easy', 'Easy'],
  ['clue_scrolls_medium', 'Medium'],
  ['clue_scrolls_hard', 'Hard'],
  ['clue_scrolls_elite', 'Elite'],
  ['clue_scrolls_master', 'Master'],
];

const SPECIAL_NAMES = {
  chambers_of_xeric_challenge_mode: 'CoX: Challenge Mode',
  chambers_of_xeric: 'Chambers of Xeric',
  theatre_of_blood_hard_mode: 'ToB: Hard Mode',
  theatre_of_blood: 'Theatre of Blood',
  tombs_of_amascut_expert: 'ToA: Expert Mode',
  tombs_of_amascut: 'Tombs of Amascut',
  the_corrupted_gauntlet: 'Corrupted Gauntlet',
  the_gauntlet: 'The Gauntlet',
  tztok_jad: 'TzTok-Jad',
  tzkal_zuk: 'TzKal-Zuk',
  kreearra: "Kree'Arra",
  kril_tsutsaroth: "K'ril Tsutsaroth",
  calvarion: "Cal'varion",
  vetion: "Vet'ion",
  phosanis_nightmare: "Phosani's Nightmare",
  grotesque_guardians: 'Grotesque Guardians',
  thermonuclear_smoke_devil: 'Thermo. Smoke Devil',
  the_hueycoatl: 'The Hueycoatl',
  the_leviathan: 'The Leviathan',
  the_whisperer: 'The Whisperer',
  duke_sucellus: 'Duke Sucellus',
  doom_of_mokhaiotl: 'Doom of Mokhaiotl',
  barrows_chests: 'Barrows Chests',
  king_black_dragon: 'King Black Dragon',
};
const pretty = (key) =>
  SPECIAL_NAMES[key] ||
  key.split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

// ---- XP table ----
const XP_TABLE = (() => {
  const t = [0];
  let points = 0;
  for (let lvl = 1; lvl < 99; lvl++) {
    points += Math.floor(lvl + 300 * Math.pow(2, lvl / 7));
    t[lvl] = Math.floor(points / 4);
  }
  return t;
})();
const xpForLevel = (lvl) => (lvl <= 1 ? 0 : XP_TABLE[lvl - 1] || 0);
const levelForXp = (xp) => {
  let lvl = 1;
  for (let i = 1; i <= 99; i++) {
    if (xp >= xpForLevel(i)) lvl = i;
    else break;
  }
  return lvl;
};
const fmt = (n) => (n == null || n < 0 ? '—' : n.toLocaleString());
const compact = (n) => {
  if (n == null || n < 0) return '—';
  if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
  return String(n);
};

// ---- storage (localStorage — works anywhere outside the Claude sandbox) ----
const load = (key, fb) => {
  try {
    const v = localStorage.getItem(key);
    return v ? JSON.parse(v) : fb;
  } catch {
    return fb;
  }
};
const save = (key, v) => {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch (e) {
    console.error(e);
  }
};

// ---- WOM API ----
// No custom headers on GET → stays a "simple" CORS request, no preflight.
async function womFetch(path, { method = 'GET', timeout = 15000 } = {}) {
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(`${WOM_BASE}${path}`, { method, signal: ctrl.signal });
    clearTimeout(to);
    if (res.status === 404) throw new Error('notfound');
    if (res.status === 429) throw new Error('ratelimited');
    if (res.status === 400 && method === 'POST') throw new Error('badupdate');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (e) {
    clearTimeout(to);
    if (e.name === 'AbortError') throw new Error('timeout');
    if (['notfound', 'ratelimited', 'badupdate', 'timeout'].includes(e.message)) throw e;
    if (e.message && e.message.startsWith('HTTP')) throw e;
    throw new Error('network');
  }
}

async function fetchPlayer(name, { forceUpdate = false } = {}) {
  const user = encodeURIComponent(name.trim());
  try {
    return await womFetch(`/players/${user}`, { method: forceUpdate ? 'POST' : 'GET' });
  } catch (e) {
    if (e.message === 'badupdate') return womFetch(`/players/${user}`, { method: 'GET' });
    throw e;
  }
}

async function searchPlayers(query) {
  try {
    const arr = await womFetch(`/players/search?username=${encodeURIComponent(query.trim())}&limit=5`, { timeout: 10000 });
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

async function fetchGains(name, period) {
  const user = encodeURIComponent(name.trim());
  return womFetch(`/players/${user}/gained?period=${period}`, { timeout: 15000 });
}

function parsePlayer(p) {
  const snap = p.latestSnapshot && p.latestSnapshot.data;
  if (!snap) throw new Error('nosnapshot');
  const sk = snap.skills || {};
  const bo = snap.bosses || {};
  const ac = snap.activities || {};

  const skills = {};
  SKILLS.forEach((name) => {
    const d = sk[SKILL_KEY(name)];
    if (d) skills[name] = { level: d.level, xp: d.experience < 0 ? 0 : d.experience, rank: d.rank };
  });

  const bosses = Object.values(bo)
    .filter((b) => b && b.kills >= 0)
    .map((b) => ({ name: pretty(b.metric), kills: b.kills, rank: b.rank, ehb: b.ehb }))
    .sort((a, b) => b.kills - a.kills);

  const overall = sk.overall || { level: 0, experience: 0, rank: -1 };

  return {
    name: p.displayName || p.username,
    type: p.type,
    build: p.build,
    combatLevel: p.combatLevel,
    ehp: p.ehp,
    ehb: p.ehb,
    ttm: p.ttm,
    overall: { level: overall.level, xp: overall.experience, rank: overall.rank },
    skills,
    bosses,
    activities: ac,
    updatedAt: p.updatedAt,
  };
}

/* ============================================================
   Theme
   ============================================================ */
const T = {
  bg: '#0e1014',
  panel: '#13161c',
  panel2: '#191d25',
  line: '#262b35',
  ink: '#e7e2d4',
  inkDim: '#9a958a',
  inkFaint: '#6b665c',
  gold: '#d4a84a',
  goldBright: '#f0c850',
  duck: '#f0c850',
  bill: '#e07a3c',
  green: '#5fa85f',
  red: '#c25450',
  blue: '#5b8fb0',
};

const mono = "'JetBrains Mono', ui-monospace, monospace";
const display = "'Cinzel', Georgia, serif";

/* ============================================================
   App shell
   ============================================================ */
export default function App() {
  const [tab, setTab] = useState('player');
  const [stats, setStats] = useState(() => load('osrs:stats', {}));
  const [goals, setGoals] = useState(() => load('osrs:goals', []));
  const [loadouts, setLoadouts] = useState(() => load('osrs:loadouts', []));
  const [timers, setTimers] = useState(() => load('osrs:timers', []));
  const [profile, setProfile] = useState(() => load('osrs:profile', null));

  useEffect(() => save('osrs:stats', stats), [stats]);
  useEffect(() => save('osrs:goals', goals), [goals]);
  useEffect(() => save('osrs:loadouts', loadouts), [loadouts]);
  useEffect(() => save('osrs:timers', timers), [timers]);
  useEffect(() => save('osrs:profile', profile), [profile]);

  const computedTotal = SKILLS.reduce((s, sk) => {
    if (sk === 'Hitpoints') return s + Math.max(10, levelForXp(stats[sk] || 1154));
    return s + levelForXp(stats[sk] || 0);
  }, 0);
  const totalXp = SKILLS.reduce((s, sk) => s + (stats[sk] || 0), 0);

  const TABS = [
    { id: 'player', label: 'Player', icon: User },
    { id: 'stats', label: 'Stats', icon: TrendingUp },
    { id: 'goals', label: 'Goals', icon: Target },
    { id: 'gains', label: 'Gains', icon: Activity },
    { id: 'gear', label: 'Gear', icon: Sword },
    { id: 'logs', label: 'Logs', icon: Skull },
    { id: 'timers', label: 'Timers', icon: Timer },
  ];

  return (
    <div style={S.app}>
      <style>{cssText}</style>

      {/* Header */}
      <header style={S.header}>
        <div style={S.brand}>
          <DuckMark />
          <div>
            <div style={S.brandName}>Duckie's</div>
            <div style={S.brandSub}>OSRS Tracker</div>
          </div>
        </div>
        <div style={S.headerStat}>
          <span style={S.headerStatLabel}>Total level</span>
          <span style={S.headerStatValue}>{computedTotal}</span>
          <span style={S.headerStatXp}>{compact(totalXp)} xp</span>
        </div>
      </header>

      {/* Tabs */}
      <nav style={S.tabBar} aria-label="Sections">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              className="tab"
              onClick={() => setTab(t.id)}
              style={{ ...S.tab, ...(active ? S.tabActive : {}) }}
              aria-current={active ? 'page' : undefined}
            >
              <Icon size={17} strokeWidth={active ? 2.4 : 1.8} />
              <span>{t.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Body */}
      <main style={S.body}>
        {tab === 'player' && <PlayerPanel profile={profile} setProfile={setProfile} setStats={setStats} />}
        {tab === 'stats' && <StatsPanel stats={stats} setStats={setStats} />}
        {tab === 'goals' && <GoalsPanel goals={goals} setGoals={setGoals} stats={stats} />}
        {tab === 'gains' && <GainsPanel profile={profile} />}
        {tab === 'gear' && <GearPanel loadouts={loadouts} setLoadouts={setLoadouts} />}
        {tab === 'logs' && <LogsPanel profile={profile} />}
        {tab === 'timers' && <TimersPanel timers={timers} setTimers={setTimers} />}
      </main>

      <footer style={S.footer}>
        Live data from the <a href="https://wiseoldman.net" target="_blank" rel="noreferrer" style={S.footerLink}>Wise Old Man</a> API · Your data is saved on this device
      </footer>
    </div>
  );
}

function DuckMark() {
  return (
    <svg width="34" height="34" viewBox="0 0 100 100" aria-hidden="true" style={{ flexShrink: 0 }}>
      <ellipse cx="46" cy="60" rx="30" ry="22" fill={T.duck} />
      <circle cx="66" cy="42" r="18" fill={T.duck} />
      <path d="M80 41 q16 3 16 8 q0 6 -16 7 q-6 -1 -6 -7.5 q0 -6.5 6 -7.5 z" fill={T.bill} />
      <circle cx="70" cy="38" r="3" fill={T.bg} />
      <path d="M36 55 q17 -7 29 3 q-12 11 -29 4 z" fill={T.gold} opacity="0.85" />
    </svg>
  );
}

/* ============================================================
   Player — live WOM lookup
   ============================================================ */
function PlayerPanel({ profile, setProfile, setStats }) {
  const [name, setName] = useState(profile?.name || '');
  const [loading, setLoading] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [imported, setImported] = useState(false);

  const errMsg = (e) => {
    switch (e.message) {
      case 'notfound': return `"${name.trim()}" isn't tracked under that exact spelling. Pick a match below, or hit "Update from hiscores" to register the account.`;
      case 'ratelimited': return 'Wise Old Man is rate-limiting right now (20 lookups per minute). Give it a minute.';
      case 'timeout': return 'That took too long. Wise Old Man may be busy — try again.';
      case 'nosnapshot': return 'This player is known but has no stat snapshot yet. Hit "Update from hiscores".';
      case 'network': return 'Could not reach Wise Old Man. Check your connection and try again.';
      default: return e.message?.startsWith('HTTP')
        ? `Wise Old Man returned ${e.message}. Try again shortly.`
        : 'Something went wrong reaching Wise Old Man. Try again.';
    }
  };

  const apply = (parsed) => {
    setProfile({ ...parsed, fetchedAt: Date.now() });
    setSuggestions([]);
  };

  const run = async (forceUpdate) => {
    const q = name.trim();
    if (!q) return;
    forceUpdate ? setUpdating(true) : setLoading(true);
    setError(''); setImported(false); setSuggestions([]);
    try {
      const parsed = parsePlayer(await fetchPlayer(q, { forceUpdate }));
      if (!Object.keys(parsed.skills).length) throw new Error('nosnapshot');
      apply(parsed);
    } catch (e) {
      setError(errMsg(e));
      if (e.message === 'notfound') setSuggestions((await searchPlayers(q)).slice(0, 5));
    } finally {
      setLoading(false); setUpdating(false);
    }
  };

  const pick = async (sugName) => {
    setName(sugName); setError(''); setSuggestions([]); setLoading(true);
    try {
      const parsed = parsePlayer(await fetchPlayer(sugName));
      if (!Object.keys(parsed.skills).length) throw new Error('nosnapshot');
      apply(parsed);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setLoading(false);
    }
  };

  const importStats = () => {
    if (!profile) return;
    const next = {};
    SKILLS.forEach((sk) => { if (profile.skills[sk]) next[sk] = profile.skills[sk].xp; });
    setStats(next);
    setImported(true);
    setTimeout(() => setImported(false), 2400);
  };

  const busy = loading || updating;

  return (
    <div>
      <Intro
        title="Look up any adventurer"
        text="Pull live levels, boss kills, clues and collection-log progress from the Wise Old Man hiscores network."
      />

      <div style={S.searchRow}>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && run(false)}
          placeholder="Player name"
          style={S.searchInput}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck="false"
        />
        <button className="btn-primary" onClick={() => run(false)} disabled={busy} style={S.btnPrimary}>
          {loading ? <Loader2 size={16} className="spin" /> : <Search size={16} />}
          {loading ? 'Searching' : 'Look up'}
        </button>
      </div>
      <button className="btn-ghost" onClick={() => run(true)} disabled={busy} style={S.btnGhost}
        title="Forces a fresh pull from the official hiscores and registers new players. Use sparingly.">
        {updating ? <Loader2 size={14} className="spin" /> : <RotateCcw size={14} />}
        {updating ? 'Updating from hiscores…' : 'Update from hiscores'}
      </button>

      {error && <div style={S.error}>{error}</div>}

      {suggestions.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <div style={S.suggestLabel}>Did you mean</div>
          <div style={S.chipRow}>
            {suggestions.map((s) => (
              <button key={s.id || s.username} className="chip" onClick={() => pick(s.displayName || s.username)} style={S.chip}>
                {s.displayName || s.username}
              </button>
            ))}
          </div>
        </div>
      )}

      {profile && (
        <div style={{ marginTop: 20 }}>
          <div style={S.profileHead}>
            <div>
              <div style={S.profileName}>{profile.name}</div>
              <div style={S.profileMeta}>
                {profile.type && profile.type !== 'regular' ? `${cap(profile.type)} · ` : ''}
                {profile.build && profile.build !== 'main' ? `${cap(profile.build)} · ` : ''}
                Synced {profile.updatedAt ? timeAgo(profile.updatedAt) : '—'}
              </div>
            </div>
            <button className="btn-ghost" onClick={importStats} style={S.btnGhostSmall}>
              {imported ? <Check size={14} /> : <Download size={14} />}
              {imported ? 'Imported' : 'Use in tracker'}
            </button>
          </div>

          <div style={S.statGrid}>
            <Stat label="Total level" value={fmt(profile.overall.level)} />
            <Stat label="Total XP" value={compact(profile.overall.xp)} />
            <Stat label="Combat" value={profile.combatLevel ? fmt(profile.combatLevel) : '—'} />
            <Stat label="EHP" value={profile.ehp != null ? Math.round(profile.ehp).toLocaleString() : '—'} hint="Efficient hours played" />
            <Stat label="EHB" value={profile.ehb != null ? Math.round(profile.ehb).toLocaleString() : '—'} hint="Efficient hours bossed" />
            <Stat label="Time to max" value={profile.ttm ? `${Math.round(profile.ttm)}h` : '—'} />
          </div>

          <SectionTitle>Skills</SectionTitle>
          <div style={S.skillGrid}>
            {SKILLS.map((sk) => {
              const d = profile.skills[sk];
              const lvl = d ? d.level : 1;
              return (
                <div key={sk} style={S.skillCell}>
                  <span style={S.skillName}>{sk}</span>
                  <span style={{ ...S.skillLvl, color: lvl >= 99 ? T.goldBright : T.ink }}>{lvl}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {!profile && !busy && <Empty text="Search a name to begin. Try Zezima or Lynx Titan." />}
    </div>
  );
}

const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
function timeAgo(iso) {
  const d = (Date.now() - new Date(iso).getTime()) / 1000;
  if (d < 60) return 'just now';
  if (d < 3600) return `${Math.floor(d / 60)}m ago`;
  if (d < 86400) return `${Math.floor(d / 3600)}h ago`;
  return `${Math.floor(d / 86400)}d ago`;
}

function Stat({ label, value, hint }) {
  return (
    <div style={S.stat} title={hint || undefined}>
      <div style={S.statLabel}>{label}</div>
      <div style={S.statValue}>{value}</div>
    </div>
  );
}
function SectionTitle({ children }) {
  return <div style={S.sectionTitle}>{children}</div>;
}
function Intro({ title, text }) {
  return (
    <div style={{ marginBottom: 18 }}>
      <h2 style={S.introTitle}>{title}</h2>
      <p style={S.introText}>{text}</p>
    </div>
  );
}
function Empty({ text }) {
  return <div style={S.empty}>{text}</div>;
}

/* ============================================================
   Gains — WOM deltas over a period
   ============================================================ */
function GainsPanel({ profile }) {
  const [period, setPeriod] = useState('week');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const fetchFor = useCallback(async (p) => {
    if (!profile) return;
    setLoading(true); setError(''); setData(null);
    try {
      const res = await fetchGains(profile.name, p);
      setData(res);
    } catch (e) {
      setError(e.message === 'notfound'
        ? 'No gains recorded for this player yet — they need at least two snapshots over this period.'
        : 'Could not load gains. Try again in a moment.');
    } finally {
      setLoading(false);
    }
  }, [profile]);

  useEffect(() => { if (profile) fetchFor(period); }, [profile, period, fetchFor]);

  if (!profile) return <Empty text="Look up a player first — gains are tracked per account by Wise Old Man." />;

  const PERIODS = [['day', 'Day'], ['week', 'Week'], ['month', 'Month'], ['year', 'Year']];

  const skillGains = [];
  const bossGains = [];
  if (data?.data) {
    const sk = data.data.skills || {};
    SKILLS.forEach((name) => {
      const d = sk[SKILL_KEY(name)];
      const g = d?.experience?.gained || 0;
      if (g > 0) skillGains.push({ name, xp: g, levels: d.level?.gained || 0 });
    });
    skillGains.sort((a, b) => b.xp - a.xp);

    const bo = data.data.bosses || {};
    Object.values(bo).forEach((b) => {
      const g = b?.kills?.gained || 0;
      if (g > 0) bossGains.push({ name: pretty(b.metric), kills: g });
    });
    bossGains.sort((a, b) => b.kills - a.kills);
  }
  const totalXpGained = skillGains.reduce((s, g) => s + g.xp, 0);
  const maxXp = skillGains[0]?.xp || 1;

  return (
    <div>
      <Intro title={`${profile.name}'s progress`} text="Experience and kills gained over time, straight from Wise Old Man's snapshot history." />

      <div style={S.segmented}>
        {PERIODS.map(([id, label]) => (
          <button key={id} className="seg" onClick={() => setPeriod(id)}
            style={{ ...S.seg, ...(period === id ? S.segActive : {}) }}>
            {label}
          </button>
        ))}
      </div>

      {loading && <div style={S.loadingRow}><Loader2 size={18} className="spin" /> Loading {period} gains…</div>}
      {error && <div style={S.error}>{error}</div>}

      {!loading && !error && data && (
        <>
          <div style={S.gainsHeadline}>
            <Flame size={18} color={T.bill} />
            <span style={S.gainsHeadlineNum}>{compact(totalXpGained)}</span>
            <span style={S.gainsHeadlineLabel}>XP this {period}</span>
          </div>

          {skillGains.length === 0 && bossGains.length === 0 && (
            <Empty text={`No tracked gains this ${period}. Train a little, then update from the hiscores.`} />
          )}

          {skillGains.length > 0 && (
            <>
              <SectionTitle>Experience</SectionTitle>
              <div style={{ display: 'grid', gap: 6 }}>
                {skillGains.map((g) => (
                  <div key={g.name} style={S.gainBar}>
                    <span style={S.gainBarName}>{g.name}</span>
                    <div style={S.gainBarTrack}>
                      <div style={{ ...S.gainBarFill, width: `${Math.max(4, (g.xp / maxXp) * 100)}%` }} />
                    </div>
                    <span style={S.gainBarVal}>
                      +{compact(g.xp)}
                      {g.levels > 0 && <span style={S.gainBarLvl}> +{g.levels}lv</span>}
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}

          {bossGains.length > 0 && (
            <>
              <SectionTitle>Boss kills</SectionTitle>
              <div style={S.kcGrid}>
                {bossGains.map((b) => (
                  <div key={b.name} style={S.kcCell}>
                    <span style={S.kcName}>{b.name}</span>
                    <span style={S.kcVal}>+{fmt(b.kills)}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

/* ============================================================
   Stats — manual entry / XP math
   ============================================================ */
function StatsPanel({ stats, setStats }) {
  const [editing, setEditing] = useState(null);
  const [val, setVal] = useState('');

  const open = (s) => { setEditing(s); setVal(String(stats[s] || 0)); };
  const commit = () => {
    const n = Math.max(0, Math.min(200000000, parseInt(val.replace(/\D/g, ''), 10) || 0));
    setStats((s) => ({ ...s, [editing]: n }));
    setEditing(null);
  };

  return (
    <div>
      <Intro title="Your stats" text="Type your XP, or import it from the Player tab. Levels and progress update automatically." />
      <div style={S.skillCardGrid}>
        {SKILLS.map((skill) => {
          const xp = stats[skill] || (skill === 'Hitpoints' ? 1154 : 0);
          const lvl = levelForXp(xp);
          const next = lvl < 99 ? xpForLevel(lvl + 1) : xpForLevel(99);
          const cur = xpForLevel(lvl);
          const pct = lvl >= 99 ? 100 : Math.round(((xp - cur) / (next - cur)) * 100);
          const maxed = lvl >= 99;
          return (
            <button key={skill} className="card-btn" onClick={() => open(skill)} style={S.skillCard}>
              <div style={S.skillCardTop}>
                <span style={S.skillCardName}>{skill}</span>
                <span style={{ ...S.skillCardLvl, color: maxed ? T.goldBright : T.ink }}>{lvl}</span>
              </div>
              <div style={S.skillCardXp}>{compact(xp)} xp</div>
              <div style={S.track}>
                <div style={{ ...S.fill, width: `${pct}%`, background: maxed ? T.goldBright : T.green }} />
              </div>
            </button>
          );
        })}
      </div>

      {editing && (
        <Modal title={`${editing} · set XP`} onClose={() => setEditing(null)}>
          <input autoFocus value={val} onChange={(e) => setVal(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && commit()} inputMode="numeric"
            style={S.modalInput} placeholder="Total experience" />
          <div style={S.modalHint}>Level {levelForXp(parseInt(val.replace(/\D/g, ''), 10) || 0)}</div>
          <button className="btn-primary" onClick={commit} style={S.btnPrimary}><Check size={16} /> Save</button>
        </Modal>
      )}
    </div>
  );
}

/* ============================================================
   Goals
   ============================================================ */
function GoalsPanel({ goals, setGoals, stats }) {
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ skill: 'Attack', target: '', note: '' });

  const add = () => {
    const tl = Math.max(1, Math.min(99, parseInt(form.target, 10) || 0));
    if (!tl) return;
    setGoals((g) => [...g, { id: Date.now(), skill: form.skill, target: tl, note: form.note, done: false }]);
    setForm({ skill: 'Attack', target: '', note: '' });
    setAdding(false);
  };
  const toggle = (id) => setGoals((g) => g.map((x) => (x.id === id ? { ...x, done: !x.done } : x)));
  const del = (id) => setGoals((g) => g.filter((x) => x.id !== id));

  const active = goals.filter((g) => !g.done);
  const done = goals.filter((g) => g.done);

  return (
    <div>
      <div style={S.rowBetween}>
        <Intro title="Goals" text="Set a target level and watch progress fill from your current stats." />
        <button className="btn-primary" onClick={() => setAdding(true)} style={S.btnPrimary}><Plus size={16} /> New</button>
      </div>

      {goals.length === 0 && <Empty text="No goals yet. Set a target and start the grind." />}

      {active.map((g) => {
        const xp = stats[g.skill] || (g.skill === 'Hitpoints' ? 1154 : 0);
        const lvl = levelForXp(xp);
        const targetXp = xpForLevel(g.target);
        const pct = Math.min(100, Math.round((xp / targetXp) * 100));
        const reached = lvl >= g.target;
        const remaining = Math.max(0, targetXp - xp);
        return (
          <div key={g.id} style={S.goalCard}>
            <div style={S.rowBetween}>
              <div style={S.goalTitle}>
                {g.skill} <span style={S.goalArrow}>→ Lv {g.target}</span>
                {reached && <span style={S.goalReady}>Ready</span>}
              </div>
              <div style={S.iconRow}>
                <button className="icon-btn" onClick={() => toggle(g.id)} style={S.iconBtn} aria-label="Complete"><Check size={15} /></button>
                <button className="icon-btn" onClick={() => del(g.id)} style={{ ...S.iconBtn, color: T.red }} aria-label="Delete"><Trash2 size={15} /></button>
              </div>
            </div>
            {g.note && <div style={S.goalNote}>{g.note}</div>}
            <div style={S.track}><div style={{ ...S.fill, width: `${pct}%`, background: reached ? T.goldBright : T.green }} /></div>
            <div style={S.goalFoot}>
              <span>Lv {lvl} · {compact(xp)} xp</span>
              <span>{remaining > 0 ? `${compact(remaining)} to go` : 'Achieved'}</span>
            </div>
          </div>
        );
      })}

      {done.length > 0 && (
        <>
          <SectionTitle>Completed</SectionTitle>
          {done.map((g) => (
            <div key={g.id} style={{ ...S.goalCard, opacity: 0.55 }}>
              <div style={S.rowBetween}>
                <span style={{ ...S.goalTitle, textDecoration: 'line-through' }}>{g.skill} → Lv {g.target}</span>
                <div style={S.iconRow}>
                  <button className="icon-btn" onClick={() => toggle(g.id)} style={S.iconBtn} aria-label="Reopen"><RotateCcw size={15} /></button>
                  <button className="icon-btn" onClick={() => del(g.id)} style={{ ...S.iconBtn, color: T.red }} aria-label="Delete"><Trash2 size={15} /></button>
                </div>
              </div>
            </div>
          ))}
        </>
      )}

      {adding && (
        <Modal title="New goal" onClose={() => setAdding(false)}>
          <label style={S.modalLabel}>Skill</label>
          <select value={form.skill} onChange={(e) => setForm({ ...form, skill: e.target.value })} style={S.modalInput}>
            {SKILLS.map((s) => <option key={s}>{s}</option>)}
          </select>
          <label style={S.modalLabel}>Target level</label>
          <input value={form.target} onChange={(e) => setForm({ ...form, target: e.target.value })} inputMode="numeric" style={S.modalInput} placeholder="1–99" />
          <label style={S.modalLabel}>Note</label>
          <input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} style={S.modalInput} placeholder="e.g. for Dragon Slayer II" />
          <button className="btn-primary" onClick={add} style={{ ...S.btnPrimary, marginTop: 12 }}><Plus size={16} /> Add goal</button>
        </Modal>
      )}
    </div>
  );
}

/* ============================================================
   Gear loadouts
   ============================================================ */
const SLOTS = ['Head', 'Cape', 'Neck', 'Ammo', 'Weapon', 'Body', 'Shield', 'Legs', 'Hands', 'Feet', 'Ring'];
function GearPanel({ loadouts, setLoadouts }) {
  const [active, setActive] = useState(loadouts[0]?.id ?? null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const cur = loadouts.find((l) => l.id === active);

  const create = () => {
    if (!name.trim()) return;
    const id = Date.now();
    setLoadouts((l) => [...l, { id, name: name.trim(), gear: {} }]);
    setActive(id); setName(''); setAdding(false);
  };
  const setSlot = (slot, v) => setLoadouts((l) => l.map((x) => (x.id === active ? { ...x, gear: { ...x.gear, [slot]: v } } : x)));
  const del = (id) => { setLoadouts((l) => l.filter((x) => x.id !== id)); if (active === id) setActive(null); };

  return (
    <div>
      <Intro title="Gear loadouts" text="Save setups for slayer, raids, bossing or PvP — one tap to recall what to bring." />
      <div style={S.chipRow}>
        {loadouts.map((l) => (
          <button key={l.id} className="chip" onClick={() => setActive(l.id)}
            style={{ ...S.chip, ...(active === l.id ? S.chipActive : {}) }}>{l.name}</button>
        ))}
        <button className="chip" onClick={() => setAdding(true)} style={{ ...S.chip, borderStyle: 'dashed' }}>
          <Plus size={14} /> Loadout
        </button>
      </div>

      {loadouts.length === 0 && <Empty text="No loadouts yet. Create one for your next trip." />}

      {cur && (
        <div style={S.gearBox}>
          <div style={S.rowBetween}>
            <span style={S.gearTitle}>{cur.name}</span>
            <button className="icon-btn" onClick={() => del(cur.id)} style={{ ...S.iconBtn, color: T.red }} aria-label="Delete loadout"><Trash2 size={15} /></button>
          </div>
          <div style={S.gearGrid}>
            {SLOTS.map((slot) => (
              <div key={slot} style={S.gearSlot}>
                <div style={S.gearSlotLabel}>{slot}</div>
                <input value={cur.gear[slot] || ''} onChange={(e) => setSlot(slot, e.target.value)} placeholder="—" style={S.gearInput} />
              </div>
            ))}
          </div>
        </div>
      )}

      {adding && (
        <Modal title="New loadout" onClose={() => setAdding(false)}>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && create()} style={S.modalInput} placeholder="e.g. Vorkath, Bandos, Tribrid" />
          <button className="btn-primary" onClick={create} style={{ ...S.btnPrimary, marginTop: 10 }}><Plus size={16} /> Create</button>
        </Modal>
      )}
    </div>
  );
}

/* ============================================================
   Logs — bosses / clues / collection
   ============================================================ */
function LogsPanel({ profile }) {
  const [view, setView] = useState('bosses');
  if (!profile) return <Empty text="Look up a player first — kill counts and logs come from Wise Old Man." />;

  const acts = profile.activities || {};
  const score = (k) => (acts[k] && acts[k].score >= 0 ? acts[k].score : -1);
  const rank = (k) => (acts[k] ? acts[k].rank : -1);

  const bosses = profile.bosses || [];
  const totalKc = bosses.reduce((s, b) => s + b.kills, 0);
  const clues = CLUE_KEYS.filter(([k]) => score(k) >= 0).map(([k, label]) => ({ name: label, score: score(k) }));
  const coll = score('collections_logged');
  const collRank = rank('collections_logged');

  const VIEWS = [['bosses', 'Bosses', Skull], ['clues', 'Clues', ScrollText], ['coll', 'Collection', Award]];

  return (
    <div>
      <div style={S.segmented}>
        {VIEWS.map(([id, label, Icon]) => (
          <button key={id} className="seg" onClick={() => setView(id)} style={{ ...S.seg, ...(view === id ? S.segActive : {}) }}>
            <Icon size={14} /> {label}
          </button>
        ))}
      </div>

      {view === 'bosses' && (
        <>
          <div style={S.logHeadRow}>
            <span>{bosses.length} bosses ranked</span>
            <span style={{ color: T.gold }}>{fmt(totalKc)} total KC</span>
          </div>
          {bosses.length === 0 ? <Empty text="No ranked boss kills yet." /> : (
            <div style={S.kcGrid}>
              {bosses.map((b) => (
                <div key={b.name} style={S.kcCell}>
                  <span style={S.kcName}>{b.name}</span>
                  <div style={{ textAlign: 'right' }}>
                    <div style={S.kcVal}>{fmt(b.kills)}</div>
                    <div style={S.kcRank}>rank {compact(b.rank)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {view === 'clues' && (
        clues.length === 0 ? <Empty text="No ranked clue scrolls yet." /> : (
          <div style={S.kcGrid}>
            {clues.map((c) => (
              <div key={c.name} style={S.kcCell}>
                <span style={S.kcName}>{c.name}</span>
                <span style={S.kcVal}>{fmt(c.score)}</span>
              </div>
            ))}
          </div>
        )
      )}

      {view === 'coll' && (
        <>
          {coll >= 0 ? (
            <div style={S.collBox}>
              <Award size={30} color={T.gold} />
              <div style={S.collNum}>{fmt(coll)}</div>
              <div style={S.collLabel}>unique log slots filled</div>
              <div style={S.collRank}>Rank {compact(collRank)} · of ~1,625</div>
              <div style={{ ...S.track, marginTop: 14, maxWidth: 300 }}>
                <div style={{ ...S.fill, width: `${Math.min(100, (coll / 1625) * 100)}%`, background: T.goldBright }} />
              </div>
            </div>
          ) : <Empty text="Collection log isn't ranked for this player. It appears once opted in and ranked in-game." />}
          <p style={S.fineprint}>The hiscores expose the total slot count, not the per-item breakdown — that lives in-game only.</p>
        </>
      )}

      <p style={S.fineprint}>
        Combat Achievements aren't exposed by the hiscores or Wise Old Man, but most CA tasks track boss KC — use the Bosses view to gauge progress.
      </p>
    </div>
  );
}

/* ============================================================
   Timers
   ============================================================ */
function TimersPanel({ timers, setTimers }) {
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: '', min: '', sec: '' });
  const [now, setNow] = useState(Date.now());
  const fired = useRef({});

  useEffect(() => {
    const i = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(i);
  }, []);

  useEffect(() => {
    timers.forEach((t) => {
      if (t.running && t.endAt && now >= t.endAt && !fired.current[t.id]) {
        fired.current[t.id] = true;
        try {
          const ctx = new (window.AudioContext || window.webkitAudioContext)();
          const o = ctx.createOscillator(); const g = ctx.createGain();
          o.connect(g); g.connect(ctx.destination);
          o.frequency.value = 880; o.type = 'sine';
          g.gain.setValueAtTime(0.25, ctx.currentTime);
          g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5);
          o.start(); o.stop(ctx.currentTime + 0.5);
        } catch { /* ignore */ }
        setTimers((ts) => ts.map((x) => (x.id === t.id ? { ...x, running: false, remaining: 0 } : x)));
      }
    });
  }, [now, timers, setTimers]);

  const add = () => {
    const total = (parseInt(form.min, 10) || 0) * 60 + (parseInt(form.sec, 10) || 0);
    if (!form.name.trim() || total <= 0) return;
    setTimers((ts) => [...ts, { id: Date.now(), name: form.name.trim(), duration: total, remaining: total, running: false, endAt: null }]);
    setForm({ name: '', min: '', sec: '' });
    setAdding(false);
  };
  const start = (id) => { fired.current[id] = false; setTimers((ts) => ts.map((t) => (t.id === id ? { ...t, running: true, endAt: Date.now() + t.remaining * 1000 } : t))); };
  const pause = (id) => setTimers((ts) => ts.map((t) => (t.id === id ? { ...t, running: false, remaining: Math.max(0, Math.ceil((t.endAt - now) / 1000)), endAt: null } : t)));
  const reset = (id) => { fired.current[id] = false; setTimers((ts) => ts.map((t) => (t.id === id ? { ...t, running: false, remaining: t.duration, endAt: null } : t))); };
  const del = (id) => setTimers((ts) => ts.filter((t) => t.id !== id));
  const show = (t) => {
    const r = t.running && t.endAt ? Math.max(0, Math.ceil((t.endAt - now) / 1000)) : t.remaining;
    return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, '0')}`;
  };

  return (
    <div>
      <div style={S.rowBetween}>
        <Intro title="Timers" text="Farm runs, bird houses, Wintertodt, cooldowns — anything on a clock." />
        <button className="btn-primary" onClick={() => setAdding(true)} style={S.btnPrimary}><Plus size={16} /> New</button>
      </div>

      {timers.length === 0 && <Empty text="No timers yet. Add one for your next farm run." />}

      <div style={S.timerGrid}>
        {timers.map((t) => {
          const r = t.running && t.endAt ? Math.max(0, Math.ceil((t.endAt - now) / 1000)) : t.remaining;
          const pct = t.duration ? (r / t.duration) * 100 : 0;
          const done = r <= 0;
          return (
            <div key={t.id} style={{ ...S.timerCard, borderColor: done ? T.gold : T.line }}>
              <div style={S.rowBetween}>
                <span style={S.timerName}>{t.name}</span>
                <button className="icon-btn" onClick={() => del(t.id)} style={{ ...S.iconBtn, color: T.red, padding: 4 }} aria-label="Delete"><X size={14} /></button>
              </div>
              <div style={{ ...S.timerClock, color: done ? T.goldBright : T.ink, animation: done ? 'pulse 1s infinite' : 'none' }}>{show(t)}</div>
              <div style={S.track}><div style={{ ...S.fill, width: `${pct}%`, background: done ? T.goldBright : T.green }} /></div>
              <div style={S.timerBtns}>
                {!t.running
                  ? <button className="btn-sm" onClick={() => start(t.id)} style={S.btnSm}><Play size={13} /> {done ? 'Restart' : 'Start'}</button>
                  : <button className="btn-sm" onClick={() => pause(t.id)} style={S.btnSm}><Pause size={13} /> Pause</button>}
                <button className="btn-sm" onClick={() => reset(t.id)} style={{ ...S.btnSm, background: T.panel }}><RotateCcw size={13} /></button>
              </div>
              {done && <div style={S.timerDone}><Bell size={11} /> Time's up</div>}
            </div>
          );
        })}
      </div>

      {adding && (
        <Modal title="New timer" onClose={() => setAdding(false)}>
          <label style={S.modalLabel}>Name</label>
          <input autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} style={S.modalInput} placeholder="e.g. Herb run" />
          <div style={{ display: 'flex', gap: 10 }}>
            <div style={{ flex: 1 }}>
              <label style={S.modalLabel}>Minutes</label>
              <input value={form.min} onChange={(e) => setForm({ ...form, min: e.target.value })} inputMode="numeric" style={S.modalInput} placeholder="0" />
            </div>
            <div style={{ flex: 1 }}>
              <label style={S.modalLabel}>Seconds</label>
              <input value={form.sec} onChange={(e) => setForm({ ...form, sec: e.target.value })} inputMode="numeric" style={S.modalInput} placeholder="0" />
            </div>
          </div>
          <button className="btn-primary" onClick={add} style={{ ...S.btnPrimary, marginTop: 12 }}><Plus size={16} /> Add timer</button>
        </Modal>
      )}
    </div>
  );
}

/* ============================================================
   Modal
   ============================================================ */
function Modal({ title, children, onClose }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div style={S.overlay} onClick={onClose}>
      <div style={S.modal} onClick={(e) => e.stopPropagation()}>
        <div style={S.modalHead}>
          <span style={S.modalTitle}>{title}</span>
          <button className="icon-btn" onClick={onClose} style={S.iconBtn} aria-label="Close"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

/* ============================================================
   Styles
   ============================================================ */
const S = {
  app: { maxWidth: 820, margin: '0 auto', minHeight: '100vh', background: T.bg, display: 'flex', flexDirection: 'column' },

  header: {
    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
    padding: '18px 20px calc(16px)', paddingTop: 'max(18px, env(safe-area-inset-top))',
    borderBottom: `1px solid ${T.line}`, background: `linear-gradient(180deg, ${T.panel}, ${T.bg})`,
  },
  brand: { display: 'flex', alignItems: 'center', gap: 12 },
  brandName: { fontFamily: display, fontSize: 22, fontWeight: 700, color: T.goldBright, lineHeight: 1, letterSpacing: 0.5 },
  brandSub: { fontSize: 11, letterSpacing: 3, textTransform: 'uppercase', color: T.inkDim, marginTop: 3 },
  headerStat: { textAlign: 'right' },
  headerStatLabel: { display: 'block', fontSize: 10, textTransform: 'uppercase', letterSpacing: 1.5, color: T.inkFaint },
  headerStatValue: { display: 'block', fontFamily: display, fontSize: 26, fontWeight: 700, color: T.goldBright, lineHeight: 1.1 },
  headerStatXp: { display: 'block', fontFamily: mono, fontSize: 10, color: T.inkDim },

  tabBar: { display: 'flex', overflowX: 'auto', borderBottom: `1px solid ${T.line}`, background: T.panel, scrollbarWidth: 'none' },
  tab: {
    flex: '1 0 auto', minWidth: 72, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4,
    padding: '11px 10px', background: 'transparent', border: 'none', borderBottom: '2px solid transparent',
    color: T.inkDim, fontSize: 11, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
    transition: 'color .15s, border-color .15s',
  },
  tabActive: { color: T.goldBright, borderBottomColor: T.gold },

  body: { padding: 20, flex: 1 },
  footer: {
    padding: '14px 20px calc(14px + env(safe-area-inset-bottom))', borderTop: `1px solid ${T.line}`,
    fontSize: 11, color: T.inkFaint, textAlign: 'center',
  },
  footerLink: { color: T.gold, textDecoration: 'none' },

  introTitle: { fontFamily: display, fontSize: 19, fontWeight: 600, color: T.ink, marginBottom: 4 },
  introText: { fontSize: 13, color: T.inkDim, lineHeight: 1.5, maxWidth: 520 },

  searchRow: { display: 'flex', gap: 10, marginBottom: 10 },
  searchInput: {
    flex: 1, background: T.panel2, border: `1px solid ${T.line}`, borderRadius: 8, color: T.ink,
    padding: '11px 14px', fontSize: 15, fontFamily: 'inherit', outline: 'none',
  },
  btnPrimary: {
    display: 'inline-flex', alignItems: 'center', gap: 7, background: `linear-gradient(180deg, ${T.goldBright}, ${T.gold})`,
    color: '#1a1206', border: 'none', borderRadius: 8, padding: '11px 16px', fontSize: 14, fontWeight: 700,
    cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap',
  },
  btnGhost: {
    display: 'inline-flex', alignItems: 'center', gap: 6, background: 'transparent', color: T.inkDim,
    border: `1px solid ${T.line}`, borderRadius: 8, padding: '8px 12px', fontSize: 12, fontWeight: 600,
    cursor: 'pointer', fontFamily: 'inherit',
  },
  btnGhostSmall: {
    display: 'inline-flex', alignItems: 'center', gap: 6, background: T.panel2, color: T.ink,
    border: `1px solid ${T.line}`, borderRadius: 8, padding: '8px 12px', fontSize: 12, fontWeight: 600,
    cursor: 'pointer', fontFamily: 'inherit',
  },

  error: { marginTop: 14, background: 'rgba(194,84,80,0.12)', border: `1px solid ${T.red}`, color: '#e6a9a6', borderRadius: 8, padding: '11px 13px', fontSize: 13, lineHeight: 1.5 },
  suggestLabel: { fontSize: 11, textTransform: 'uppercase', letterSpacing: 1.5, color: T.inkFaint, marginBottom: 8 },

  chipRow: { display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 },
  chip: {
    display: 'inline-flex', alignItems: 'center', gap: 5, background: T.panel2, color: T.ink,
    border: `1px solid ${T.line}`, borderRadius: 20, padding: '7px 14px', fontSize: 13, fontWeight: 600,
    cursor: 'pointer', fontFamily: 'inherit',
  },
  chipActive: { background: T.gold, color: '#1a1206', borderColor: T.gold },

  profileHead: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap', marginBottom: 16 },
  profileName: { fontFamily: display, fontSize: 24, fontWeight: 700, color: T.goldBright, lineHeight: 1.1 },
  profileMeta: { fontSize: 11, color: T.inkDim, marginTop: 4 },

  statGrid: { display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, marginBottom: 8 },
  stat: { background: T.panel, border: `1px solid ${T.line}`, borderRadius: 10, padding: '12px 10px', textAlign: 'center' },
  statLabel: { fontSize: 10, textTransform: 'uppercase', letterSpacing: 1, color: T.inkFaint, marginBottom: 4 },
  statValue: { fontFamily: mono, fontSize: 18, fontWeight: 700, color: T.ink },

  sectionTitle: { fontSize: 11, textTransform: 'uppercase', letterSpacing: 2, color: T.inkDim, margin: '22px 0 10px', paddingBottom: 6, borderBottom: `1px solid ${T.line}` },

  skillGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(108px, 1fr))', gap: 7 },
  skillCell: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: T.panel, border: `1px solid ${T.line}`, borderRadius: 8, padding: '8px 11px' },
  skillName: { fontSize: 12, color: T.inkDim },
  skillLvl: { fontFamily: mono, fontSize: 16, fontWeight: 700 },

  skillCardGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 9 },
  skillCard: { textAlign: 'left', background: T.panel, border: `1px solid ${T.line}`, borderRadius: 10, padding: '10px 12px', cursor: 'pointer', fontFamily: 'inherit' },
  skillCardTop: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' },
  skillCardName: { fontSize: 13, fontWeight: 600, color: T.ink },
  skillCardLvl: { fontFamily: mono, fontSize: 19, fontWeight: 700 },
  skillCardXp: { fontFamily: mono, fontSize: 11, color: T.inkFaint, marginTop: 2 },

  track: { height: 6, background: T.bg, borderRadius: 3, overflow: 'hidden', marginTop: 8, border: `1px solid ${T.line}` },
  fill: { height: '100%', borderRadius: 3, transition: 'width .35s ease' },

  rowBetween: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  iconRow: { display: 'flex', gap: 4 },
  iconBtn: { background: 'transparent', border: 'none', color: T.inkDim, cursor: 'pointer', padding: 6, display: 'inline-flex', borderRadius: 6 },

  goalCard: { background: T.panel, border: `1px solid ${T.line}`, borderRadius: 10, padding: 13, marginBottom: 9 },
  goalTitle: { fontSize: 14, fontWeight: 700, color: T.ink },
  goalArrow: { color: T.inkDim, fontWeight: 400 },
  goalReady: { marginLeft: 8, fontSize: 11, fontWeight: 700, color: T.goldBright },
  goalNote: { fontSize: 12, color: T.inkDim, fontStyle: 'italic', marginTop: 3 },
  goalFoot: { display: 'flex', justifyContent: 'space-between', fontFamily: mono, fontSize: 10, color: T.inkFaint, marginTop: 4 },

  segmented: { display: 'flex', gap: 6, marginBottom: 16, background: T.panel, padding: 4, borderRadius: 10, border: `1px solid ${T.line}` },
  seg: { flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5, padding: '8px 6px', background: 'transparent', border: 'none', borderRadius: 7, color: T.inkDim, fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' },
  segActive: { background: T.panel2, color: T.goldBright, boxShadow: 'inset 0 0 0 1px ' + T.line },

  loadingRow: { display: 'flex', alignItems: 'center', gap: 10, color: T.inkDim, fontSize: 13, padding: '20px 0' },

  gainsHeadline: { display: 'flex', alignItems: 'center', gap: 10, background: T.panel, border: `1px solid ${T.line}`, borderRadius: 10, padding: '14px 16px', marginBottom: 4 },
  gainsHeadlineNum: { fontFamily: mono, fontSize: 26, fontWeight: 700, color: T.goldBright },
  gainsHeadlineLabel: { fontSize: 13, color: T.inkDim },

  gainBar: { display: 'flex', alignItems: 'center', gap: 10 },
  gainBarName: { fontSize: 12, color: T.ink, width: 92, flexShrink: 0 },
  gainBarTrack: { flex: 1, height: 18, background: T.bg, borderRadius: 4, overflow: 'hidden', border: `1px solid ${T.line}` },
  gainBarFill: { height: '100%', background: `linear-gradient(90deg, ${T.gold}, ${T.goldBright})`, borderRadius: 4, transition: 'width .4s ease' },
  gainBarVal: { fontFamily: mono, fontSize: 12, fontWeight: 700, color: T.ink, width: 92, textAlign: 'right', flexShrink: 0 },
  gainBarLvl: { color: T.green, fontWeight: 700 },

  kcGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 7 },
  kcCell: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: T.panel, border: `1px solid ${T.line}`, borderRadius: 8, padding: '9px 12px' },
  kcName: { fontSize: 12, color: T.inkDim },
  kcVal: { fontFamily: mono, fontSize: 16, fontWeight: 700, color: T.goldBright },
  kcRank: { fontFamily: mono, fontSize: 9, color: T.inkFaint },

  logHeadRow: { display: 'flex', justifyContent: 'space-between', fontSize: 12, color: T.inkDim, marginBottom: 10 },
  collBox: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, background: T.panel, border: `1px solid ${T.line}`, borderRadius: 12, padding: '30px 18px' },
  collNum: { fontFamily: display, fontSize: 42, fontWeight: 700, color: T.goldBright, lineHeight: 1 },
  collLabel: { fontSize: 13, color: T.inkDim },
  collRank: { fontFamily: mono, fontSize: 11, color: T.inkFaint, marginTop: 4 },
  fineprint: { fontSize: 11, color: T.inkFaint, fontStyle: 'italic', marginTop: 14, lineHeight: 1.5 },

  gearBox: { background: T.panel, border: `1px solid ${T.line}`, borderRadius: 12, padding: 16 },
  gearTitle: { fontFamily: display, fontSize: 19, fontWeight: 700, color: T.goldBright },
  gearGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 9, marginTop: 12 },
  gearSlot: { background: T.panel2, border: `1px solid ${T.line}`, borderRadius: 8, padding: 9 },
  gearSlotLabel: { fontSize: 10, textTransform: 'uppercase', letterSpacing: 1, color: T.inkFaint, marginBottom: 4 },
  gearInput: { width: '100%', boxSizing: 'border-box', background: T.bg, border: `1px solid ${T.line}`, borderRadius: 6, color: T.ink, padding: '7px 9px', fontSize: 13, fontFamily: 'inherit', outline: 'none' },

  timerGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 11 },
  timerCard: { background: T.panel, border: `2px solid ${T.line}`, borderRadius: 12, padding: 13 },
  timerName: { fontSize: 13, fontWeight: 600, color: T.ink },
  timerClock: { fontFamily: mono, fontSize: 38, fontWeight: 700, textAlign: 'center', margin: '8px 0' },
  timerBtns: { display: 'flex', gap: 7, marginTop: 10, justifyContent: 'center' },
  btnSm: { display: 'inline-flex', alignItems: 'center', gap: 5, background: T.gold, color: '#1a1206', border: 'none', borderRadius: 7, padding: '7px 12px', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' },
  timerDone: { textAlign: 'center', fontSize: 11, color: T.goldBright, marginTop: 6, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 },

  empty: { textAlign: 'center', padding: '44px 20px', color: T.inkFaint, fontSize: 14, fontStyle: 'italic' },

  overlay: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: 18, backdropFilter: 'blur(2px)' },
  modal: { background: T.panel, border: `1px solid ${T.gold}`, borderRadius: 14, padding: 20, maxWidth: 400, width: '100%', boxShadow: '0 20px 60px rgba(0,0,0,0.5)' },
  modalHead: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  modalTitle: { fontFamily: display, fontSize: 18, fontWeight: 700, color: T.goldBright },
  modalLabel: { display: 'block', fontSize: 11, textTransform: 'uppercase', letterSpacing: 1, color: T.inkFaint, marginTop: 10, marginBottom: 5 },
  modalInput: { width: '100%', boxSizing: 'border-box', background: T.panel2, border: `1px solid ${T.line}`, borderRadius: 8, color: T.ink, padding: '11px 13px', fontSize: 15, fontFamily: 'inherit', outline: 'none' },
  modalHint: { fontFamily: mono, fontSize: 12, color: T.gold, margin: '10px 0' },
};

const cssText = `
  .spin { animation: spin 1s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.45; } }
  .tab:hover { color: ${T.ink}; }
  .btn-primary:hover { filter: brightness(1.08); }
  .btn-primary:active { transform: translateY(1px); }
  .btn-ghost:hover, .btn-sm:hover, .chip:hover, .icon-btn:hover { filter: brightness(1.15); }
  .card-btn:hover { border-color: ${T.gold}; }
  .seg:hover { color: ${T.ink}; }
  .tabBar::-webkit-scrollbar { display: none; }
  input:focus, select:focus { border-color: ${T.gold} !important; }
  button:focus-visible, input:focus-visible, select:focus-visible, a:focus-visible {
    outline: 2px solid ${T.goldBright}; outline-offset: 2px;
  }
  select option { background: ${T.panel}; color: ${T.ink}; }
`;
