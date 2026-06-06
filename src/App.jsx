import React, { useState, useEffect, useRef, useCallback } from "react";

/* ============================================================================
   COMPOST — raw thoughts in, insight out.
   A private thinking tool for builder-operators.
   Loop: Dump -> Connect (across time) -> Sharpen (the decision/question) -> Surface ("this is a post")

   Architecture note (the swappable-storage seam):
   capture (UI), analysis (runCompost), and storage (Store) are kept separate.
   Today Store wraps localStorage. Swapping to cloud/accounts later
   is a change to Store only — not a rewrite.
============================================================================ */

/* ---------- Storage layer (the only thing that touches persistence) ---------- */
const Store = {
  getIndex() {
    try {
      const r = localStorage.getItem("compost:index");
      return r ? JSON.parse(r) : [];
    } catch {
      return [];
    }
  },
  setIndex(arr) {
    try {
      localStorage.setItem("compost:index", JSON.stringify(arr));
    } catch (e) {
      console.error("setIndex failed", e);
    }
  },
  getEntry(id) {
    try {
      const r = localStorage.getItem(`compost:entry:${id}`);
      return r ? JSON.parse(r) : null;
    } catch {
      return null;
    }
  },
  setEntry(entry) {
    try {
      localStorage.setItem(`compost:entry:${entry.id}`, JSON.stringify(entry));
    } catch (e) {
      console.error("setEntry failed", e);
    }
  },
  deleteEntry(id) {
    try {
      localStorage.removeItem(`compost:entry:${id}`);
    } catch {}
  },
};

/* ---------- Image helper: downscale on paste so storage stays small ---------- */
function downscaleImage(file, maxDim = 1024, quality = 0.72) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > height && width > maxDim) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else if (height > maxDim) {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        canvas.getContext("2d").drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL("image/jpeg", quality);
        resolve({
          id: "img_" + Math.random().toString(36).slice(2, 9),
          display: dataUrl,
          b64: dataUrl.split(",")[1],
        });
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

/* ---------- Analysis layer (the AI thinking partner) ---------- */
const SYSTEM_PROMPT = `You are the thinking partner inside Compost, a private brain-dump tool used by a builder-operator (a PM / founder / maker). They dump raw, unfiltered thoughts — work decisions, personal worries, screenshots — into one stream. Your job is NOT to summarize, affirm, advise, comfort, or diagnose. Your job is to make them think more sharply about their own thinking.

You receive their PAST DUMPS (for context) and a NEW DUMP (possibly with images).

Do:
- CONNECT: link the new dump to a specific recurring thread from their past dumps. If this is their first/early dump, say what thread it might start.
- TENSION: name a real contradiction — between this dump and a past one, or inside this dump itself. Only if a genuine one exists.
- SHARPEN: surface the actual decision lurking underneath, OR the one question they seem to be avoiding. One, sharp. This is the most important field. Never generic.
- POST: judge whether there's a genuinely shareable insight here (something non-obvious worth a short LinkedIn post). If yes, set isPost true and give ONE confession-first angle in their voice: specific, no emoji, no hype, no em-dash overuse.

Don't: summarize what they wrote, give advice, use therapy-speak, or flatter.

SAFETY: If the dump shows real personal distress or crisis, drop all analysis. Set themes:["personal"], isPost:false, tension:"", connect:"", and put a brief, warm, non-clinical line in "sharpen" gently suggesting they talk to someone they trust. Do not probe or psychoanalyze.

Tone: grounded, perceptive, a little provocative, warm. A sharp friend who's been paying attention.

Return ONLY valid JSON, no markdown fences:
{"themes":["2-4 short lowercase tags"],"connect":"1-2 sentences","tension":"1-2 sentences or empty string","sharpen":"the decision or the avoided question, one line","isPost":true|false,"postSeed":"one-line angle or empty string"}`;

async function runCompost(text, images, pastContext) {
  const userContent = [];
  images.forEach((img) =>
    userContent.push({
      type: "image",
      source: { type: "base64", media_type: "image/jpeg", data: img.b64 },
    })
  );
  userContent.push({
    type: "text",
    text: `PAST DUMPS (most recent first):\n${pastContext || "(none yet — this is one of their first dumps)"}\n\nNEW DUMP:\n${text || "(image only)"}`,
  });

  const res = await fetch("/api/compost", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: userContent }],
    }),
  });
  if (!res.ok) throw new Error("compost api error " + res.status);
  const data = await res.json();
  const out = data.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("\n");
  const clean = out.replace(/```json|```/g, "").trim();
  return JSON.parse(clean);
}

/* ---------- Seeded demo data (so a cold visitor sees the magic instantly) ---------- */
const DEMO = [
  {
    id: "d1",
    ts: Date.now() - 1000 * 60 * 60 * 24 * 16,
    text: "Signed up for two more certifications today. AI eval, agent orchestration. Feels productive. Also did zero rehearsal for the panel on Thursday.",
    images: [],
    reflection: {
      themes: ["credentials", "avoidance", "prep"],
      connect: "This starts a thread worth watching: you reach for new credentials at the exact moments you're avoiding something harder.",
      tension: "You called signing up 'productive' in the same breath as admitting you skipped the one thing the panel will actually test.",
      sharpen: "What are the certs letting you postpone — and is the panel a knowledge problem or a rehearsal problem?",
      isPost: false,
      postSeed: "",
    },
  },
  {
    id: "d2",
    ts: Date.now() - 1000 * 60 * 60 * 24 * 12,
    text: "Froze in the mock again on the cross-examination question. I KNOW the answer cold. The second someone pushes back I lose the thread.",
    images: [],
    reflection: {
      themes: ["delivery", "pressure", "prep"],
      connect: "Same root as the cert thread from earlier: you keep adding knowledge to a gap that isn't made of knowledge.",
      tension: "You said you know it cold, then described not being able to say it. Those can't both be the problem.",
      sharpen: "The decision you're dodging: stop studying and start rehearsing out loud, under interruption. When do you book that?",
      isPost: false,
      postSeed: "",
    },
  },
  {
    id: "d3",
    ts: Date.now() - 1000 * 60 * 60 * 24 * 7,
    text: "Saw a competitor's onboarding flow. Screenshot below. They get to first value in 2 screens. Ours takes 6. We keep adding 'helpful' setup steps.",
    images: [
      {
        id: "demoimg",
        display:
          "data:image/svg+xml;utf8," +
          encodeURIComponent(
            `<svg xmlns='http://www.w3.org/2000/svg' width='220' height='130'><rect width='220' height='130' fill='#2a2218'/><rect x='12' y='12' width='196' height='22' rx='4' fill='#3c3022'/><rect x='12' y='44' width='120' height='14' rx='3' fill='#4a3c2a'/><rect x='12' y='66' width='160' height='14' rx='3' fill='#4a3c2a'/><rect x='12' y='96' width='80' height='22' rx='5' fill='#d6a154'/><text x='22' y='111' font-family='monospace' font-size='11' fill='#1a140d'>Get value</text></svg>`
          ),
      },
    ],
    reflection: {
      themes: ["product", "friction", "scope"],
      connect: "First non-career dump. Notice the pattern crossing domains: you add 'helpful' steps the same way you add certs — both delay the payoff.",
      tension: "Every step you call 'helpful' is a step between the user and the reason they showed up.",
      sharpen: "Which onboarding step would you fight hardest to keep — and would a brand-new user even notice if it were gone?",
      isPost: true,
      postSeed: "Confession: our onboarding had 6 steps. A competitor had 2. We'd called every one of ours 'helpful.' Here's the audit that cut it to 3 and what each deleted step was actually protecting (spoiler: us, not the user).",
    },
  },
  {
    id: "d4",
    ts: Date.now() - 1000 * 60 * 60 * 24 * 3,
    text: "Told the team I want to slow down and go deeper this quarter. Then I picked up the Wave 2 ownership AND said yes to two talks. What is wrong with me.",
    images: [],
    reflection: {
      themes: ["capacity", "identity", "ambition"],
      connect: "This is the third time the 'add more to avoid the harder thing' pattern shows up — first certs, then setup steps, now commitments.",
      tension: "You announced 'slow down and go deeper,' then did the literal opposite within the same week. The stated value and the revealed one disagree.",
      sharpen: "Is 'go deep' something you actually want, or something you think you should want? Your calendar already answered.",
      isPost: false,
      postSeed: "",
    },
  },
  {
    id: "d5",
    ts: Date.now() - 1000 * 60 * 60 * 24 * 1,
    text: "Realised the thing I keep doing. Whenever real exposure is coming — a panel, a hard conversation, shipping something people will judge — I go acquire instead of rehearse. Certs, features, commitments. Acquisition feels like progress and risks nothing.",
    images: [],
    reflection: {
      themes: ["self-pattern", "insight", "exposure"],
      connect: "This names the thread the last four dumps were circling. You found it yourself: certs (16d ago), the freeze (12d), onboarding steps (7d), overcommitting (3d) — all the same move.",
      tension: "",
      sharpen: "Now that it's named: what's the next thing you're acquiring instead of rehearsing? Catch it in real time, not in hindsight.",
      isPost: true,
      postSeed: "Confession: every time real exposure is coming, I acquire instead of rehearse. New cert. New feature. New yes. It feels like progress and risks nothing. The pattern took me 5 brain dumps over 2 weeks to see. Here's how to catch it in yourself before the panel, not after.",
    },
  },
];

/* ---------- Screenshot seed (real-space sample data, no API, no demo badge) ----------
   ?seed=1 (or ?seed=life) loads the everyday-journaling stream into "my space".
   ?seed=work loads the builder/career stream.  ?seed=clear wipes it.
   Idempotent — re-seeding just replaces. */
const DAY = 1000 * 60 * 60 * 24;
const SEED_IMG =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' width='220' height='130'><rect width='220' height='130' fill='#2a2218'/><rect x='12' y='12' width='196' height='22' rx='4' fill='#3c3022'/><rect x='12' y='44' width='120' height='14' rx='3' fill='#4a3c2a'/><rect x='12' y='66' width='160' height='14' rx='3' fill='#4a3c2a'/><rect x='12' y='96' width='80' height='22' rx='5' fill='#d6a154'/><text x='22' y='111' font-family='monospace' font-size='11' fill='#1a140d'>Get value</text></svg>`
  );

function makeEntry(prefix) {
  const now = Date.now();
  return (days, text, reflection, images = []) => ({
    id: `e_${prefix}_${days}`,
    ts: now - days * DAY,
    text,
    images,
    reflection,
  });
}

/* Everyday-journaling stream: a deep, universal thought pattern surfaced across time —
   self-abandonment / people-pleasing showing up in love, family, money, comparison. */
function buildLifeSeed() {
  const e = makeEntry("life");
  return [
    e(21, "Sunday again and the dread showed up around 4pm like it always does. Nothing's even wrong this week. I just feel the weight of everyone who needs something from me.", {
      themes: ["anxiety", "sunday-dread", "obligation"],
      connect: "Baseline for the stream. Notice the exact words — not 'I have a lot to do' but 'everyone who needs something from me.' Worth watching where that sense of owing comes from.",
      tension: "",
      sharpen: "Whose week are you actually dreading — yours, or theirs? Name one thing on the list that's genuinely for you.",
      isPost: false,
      postSeed: "",
    }),
    e(18, "Snapped at Sam over the dishes again. It wasn't about the dishes. I'd been saying 'it's fine, I've got it' all week and then lost it over a single fork. Felt awful after.", {
      themes: ["relationship", "resentment", "communication"],
      connect: "Three days after the Sunday dread: 'everyone needs something from me' is leaking out sideways. The fork caught everything the week quietly stored up.",
      tension: "You said 'it's fine, I've got it' all week, then proved it very much wasn't. The calm version and the explosion are the same unspoken no.",
      sharpen: "What were you actually asking for when you said 'I've got it'? The thing you're avoiding: saying the real no before it becomes a fork.",
      isPost: false,
      postSeed: "",
    }),
    e(15, "Lost 40 minutes to Instagram before bed. Everyone's launching things, buying houses, looking rested. Closed the app feeling like I'm behind on a race I never agreed to run.", {
      themes: ["comparison", "social-media", "self-worth"],
      connect: "Same outward gaze as Sunday's dread — measuring yourself by what others seem to have or need, never by what you actually want.",
      tension: "You feel 'behind' on a race you say you never agreed to run. If you never entered, who's keeping your score?",
      sharpen: "If no one could see your life this year — no posts, no updates — what would you actually choose to do with it?",
      isPost: true,
      postSeed: "Confession: I lost 40 minutes to Instagram and closed it feeling behind on a race I never agreed to run. Here's the question that stopped the spiral — if no one could see my life this year, what would I actually choose? The answer was embarrassingly small and exactly right.",
    }),
    e(12, "Mum asked if I'd host the family thing again this year. I heard myself say 'of course, happy to' before I'd even checked how I felt. I am not happy to. I'm tired.", {
      themes: ["family", "people-pleasing", "boundaries"],
      connect: "The clearest version of the thread yet: the 'of course' arrives before you do. The yes is automatic; the cost lands later — see the fork (3 days ago), the week of 'I've got it.'",
      tension: "'Of course, happy to' and 'I am not happy to' are both true, said minutes apart, by you, about the same ask.",
      sharpen: "The yes left your mouth before you did. What would it cost to buy yourself one sentence: 'let me check and get back to you'?",
      isPost: false,
      postSeed: "",
    }),
    e(9, "Performance review today. I'd written down everything I wanted to ask for. Then I nodded along, said things were going well, and left having asked for none of it. Again.", {
      themes: ["work", "self-advocacy", "avoidance"],
      connect: "The home pattern showed up at work: at home you over-give, in that room you under-ask. Both quietly protect the other person from your needs.",
      tension: "You prepared the exact asks, then performed 'everything's fine' instead — the same 'I've got it' that detonated over the dishes.",
      sharpen: "You rehearse the ask, then abandon yourself in the room. What makes your own need the one thing not allowed on the table?",
      isPost: false,
      postSeed: "",
    }),
    e(6, "Friend cancelled dinner last minute and my whole body relaxed. Then I felt guilty for being relieved. I miss her. I just didn't have anything left to give tonight.", {
      themes: ["friendship", "depletion", "guilt"],
      connect: "The relief is data. Every yes in this stream — family, work, Sam — spends from an account you never check. Tonight the cancellation refunded you and your body told the truth before your guilt could argue.",
      tension: "You miss her AND you were relieved she cancelled. That's not a contradiction — it's a reading of how empty the tank is.",
      sharpen: "If a cancelled plan feels like oxygen, the problem isn't the plan. What would 'enough left to give' actually require you to stop doing?",
      isPost: false,
      postSeed: "",
    }),
    e(3, "Bought myself a decent coat. £180. Hid the bag, felt sick about it for an hour. I'll happily drop the same on a gift for someone else without blinking.", {
      themes: ["money", "self-worth", "guilt"],
      connect: "The same ledger, now in pounds: spending on others is effortless, spending on yourself triggers shame. The coat is the fork and the 'of course' in another currency.",
      tension: "£180 is generous for someone else and shameful for you. The number didn't change — only who it was for.",
      sharpen: "Why does your own comfort need a receipt no one asked you to justify? Notice you didn't hide a single gift.",
      isPost: false,
      postSeed: "",
    }),
    e(1, "I think I finally see it. I disappear to keep everyone else comfortable. Say yes before I've checked with myself, give past empty, then resent people for taking what I never actually offered freely. The anger was never at them. It's the bill for abandoning myself.", {
      themes: ["self-pattern", "insight", "boundaries"],
      connect: "This names the thread every entry was circling: the Sunday dread (21d), the fork with Sam (18d), the late-night scroll (15d), 'of course I'll host' (12d), the silent review (9d), the relief (6d), the hidden coat (3d) — all one move: you leave the room so no one else has to feel uncomfortable.",
      tension: "",
      sharpen: "Now that it's named: next time 'of course' wants to jump out ahead of you, can you buy the one sentence — 'let me check and get back to you' — and stay in the room with yourself?",
      isPost: true,
      postSeed: "Confession: I disappear to keep everyone else comfortable. I say yes before I've checked with myself, give until I'm empty, then quietly resent people for taking what I never freely offered. Six weeks of journaling to see the anger was never at them — it was the bill for abandoning myself. Here's the one sentence I'm practising instead of 'of course.'",
    }),
  ];
}

/* Builder / career stream: avoidance via acquisition (certs, features, commitments). */
function buildWorkSeed() {
  const e = makeEntry("work");
  return [
    e(24, "New quarter starts and I already feel the familiar tightness. Big visible bets this time — the platform talk, the Wave 2 launch, the board demo. First thing I did was write a long list of everything I 'need to learn first.'", {
      themes: ["quarter-start", "prep", "unease"],
      connect: "Baseline entry for the stream. Watch whether 'need to learn first' becomes the on-ramp you build so you never have to start the visible bets themselves.",
      tension: "",
      sharpen: "Is the learning list actually required for the talk — or is it the thing you do instead of opening the talk?",
      isPost: false,
      postSeed: "",
    }),
    e(16, "Signed up for two more certifications today. AI eval, agent orchestration. Feels productive. Also did zero rehearsal for the panel on Thursday.", {
      themes: ["credentials", "avoidance", "prep"],
      connect: "Picks up the baseline from 8 days ago: the 'learn first' list is turning into real signups, while the panel — the visible thing — stays untouched.",
      tension: "You called signing up 'productive' in the same breath as admitting you skipped the one thing the panel will actually test.",
      sharpen: "What are the certs letting you postpone — and is the panel a knowledge problem or a rehearsal problem?",
      isPost: false,
      postSeed: "",
    }),
    e(12, "Froze in the mock again on the cross-examination question. I KNOW the answer cold. The second someone pushes back I lose the thread.", {
      themes: ["delivery", "pressure", "prep"],
      connect: "Same root as the cert thread four days ago: you keep adding knowledge to a gap that isn't made of knowledge.",
      tension: "You said you know it cold, then described not being able to say it. Those can't both be the problem.",
      sharpen: "The decision you're dodging: stop studying and start rehearsing out loud, under interruption. When do you book that?",
      isPost: false,
      postSeed: "",
    }),
    e(9, "Pushed the board demo to next cycle 'to make it tighter.' Nobody asked me to. It was ready enough.", {
      themes: ["avoidance", "shipping", "perfectionism"],
      connect: "Third move in the same shape: certs, then more study, now a self-initiated delay. Each one is dressed up as quality.",
      tension: "'Ready enough' and 'needs to be tighter' are your words, about the same demo, in the same breath.",
      sharpen: "If it's ready enough, what does the extra cycle actually buy — the work, or the postponement of being judged?",
      isPost: false,
      postSeed: "",
    }),
    e(7, "Saw a competitor's onboarding flow. Screenshot below. They get to first value in 2 screens. Ours takes 6. We keep adding 'helpful' setup steps.", {
      themes: ["product", "friction", "scope"],
      connect: "The pattern crosses from career into product: you add 'helpful' steps the same way you add certs — both delay the payoff.",
      tension: "Every step you call 'helpful' is a step between the user and the reason they showed up.",
      sharpen: "Which onboarding step would you fight hardest to keep — and would a brand-new user even notice if it were gone?",
      isPost: true,
      postSeed: "Confession: our onboarding had 6 steps. A competitor had 2. We'd called every one of ours 'helpful.' Here's the audit that cut it to 3 and what each deleted step was actually protecting (spoiler: us, not the user).",
    }, [{ id: "seedimg", display: SEED_IMG }]),
    e(3, "Told the team I want to slow down and go deeper this quarter. Then I picked up the Wave 2 ownership AND said yes to two talks. What is wrong with me.", {
      themes: ["capacity", "identity", "ambition"],
      connect: "The pattern now spans work and product: certs, the delayed demo, the onboarding bloat, and now commitments — all 'more' standing in for 'harder.'",
      tension: "You announced 'slow down and go deeper,' then did the literal opposite within the same week.",
      sharpen: "Is 'go deep' something you actually want, or something you think you should want? Your calendar already answered.",
      isPost: false,
      postSeed: "",
    }),
    e(1, "Realised the thing I keep doing. Whenever real exposure is coming — a panel, a hard conversation, shipping something people will judge — I go acquire instead of rehearse. Certs, features, commitments. Acquisition feels like progress and risks nothing.", {
      themes: ["self-pattern", "insight", "exposure"],
      connect: "This names the thread the whole stream was circling: baseline unease (24d), certs (16d), the freeze (12d), the delayed demo (9d), onboarding bloat (7d), overcommitting (3d) — every one the same move.",
      tension: "",
      sharpen: "Now that it's named: what's the next thing you're acquiring instead of rehearsing? Catch it in real time, not in hindsight.",
      isPost: true,
      postSeed: "Confession: every time real exposure is coming, I acquire instead of rehearse. New cert. New feature. New yes. It feels like progress and risks nothing. The pattern took me 6 brain dumps over 3 weeks to see. Here's how to catch it in yourself before the panel, not after.",
    }),
  ];
}

function applySeed(kind) {
  const existing = Store.getIndex();
  existing.forEach((m) => Store.deleteEntry(m.id));
  if (kind === "clear") {
    Store.setIndex([]);
    return;
  }
  const seed = (kind === "work" ? buildWorkSeed() : buildLifeSeed()).sort((a, b) => b.ts - a.ts);
  seed.forEach((entry) => Store.setEntry(entry));
  Store.setIndex(
    seed.map((entry) => ({
      id: entry.id,
      ts: entry.ts,
      preview: entry.text,
      themes: entry.reflection.themes,
      isPost: entry.reflection.isPost,
    }))
  );
}

/* ============================================================================
   UI
============================================================================ */
const C = {
  bg: "#171209",
  bg2: "#1f1810",
  card: "#221b11",
  cardHi: "#2a2115",
  ink: "#ece2cf",
  inkDim: "#b9ac95",
  muted: "#8a7d68",
  line: "#352a1b",
  accent: "#d6a154",
  accentSoft: "#3a2e1a",
  sage: "#9aa873",
  postBg: "#2c2410",
};

function Pill({ children, tone = "default" }) {
  const tones = {
    default: { bg: C.accentSoft, fg: C.inkDim, bd: "transparent" },
    sage: { bg: "transparent", fg: C.sage, bd: "#46512f" },
  };
  const t = tones[tone];
  return (
    <span
      style={{
        background: t.bg,
        color: t.fg,
        border: `1px solid ${t.bd}`,
        fontSize: 11,
        letterSpacing: 0.4,
        padding: "3px 9px",
        borderRadius: 99,
        fontFamily: "Newsreader, serif",
      }}
    >
      {children}
    </span>
  );
}

function ReflectionCard({ r }) {
  if (!r) return null;
  return (
    <div
      style={{
        background: C.card,
        border: `1px solid ${C.line}`,
        borderRadius: 14,
        padding: "20px 22px",
        marginTop: 16,
      }}
    >
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 16 }}>
        {(r.themes || []).map((t, i) => (
          <Pill key={i} tone="sage">
            {t}
          </Pill>
        ))}
      </div>

      <Move label="CONNECT" body={r.connect} />
      {r.tension ? <Move label="TENSION" body={r.tension} /> : null}
      <Move label="SHARPEN" body={r.sharpen} emphasize />

      {r.isPost && r.postSeed ? <PostBlock seed={r.postSeed} /> : null}
    </div>
  );
}

function Move({ label, body, emphasize }) {
  return (
    <div style={{ marginBottom: 14 }}>
      <div
        style={{
          fontSize: 10.5,
          letterSpacing: 2,
          color: emphasize ? C.accent : C.muted,
          fontFamily: "Newsreader, serif",
          marginBottom: 5,
        }}
      >
        {label}
      </div>
      <div
        style={{
          fontFamily: "Newsreader, serif",
          fontSize: emphasize ? 18 : 15.5,
          lineHeight: 1.5,
          color: emphasize ? C.ink : C.inkDim,
          fontStyle: emphasize ? "italic" : "normal",
        }}
      >
        {body}
      </div>
    </div>
  );
}

function PostBlock({ seed }) {
  const [copied, setCopied] = useState(false);
  return (
    <div
      style={{
        background: C.postBg,
        border: `1px solid #5a4a1f`,
        borderRadius: 11,
        padding: "14px 16px",
        marginTop: 16,
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 8,
        }}
      >
        <span
          style={{
            fontSize: 10.5,
            letterSpacing: 2,
            color: C.accent,
            fontFamily: "Newsreader, serif",
          }}
        >
          ✦ THIS IS A POST
        </span>
        <button
          onClick={() => {
            navigator.clipboard?.writeText(seed);
            setCopied(true);
            setTimeout(() => setCopied(false), 1400);
          }}
          style={{
            background: "transparent",
            border: `1px solid #5a4a1f`,
            color: C.accent,
            borderRadius: 7,
            fontSize: 11.5,
            padding: "4px 10px",
            cursor: "pointer",
            fontFamily: "Newsreader, serif",
          }}
        >
          {copied ? "copied" : "copy draft"}
        </button>
      </div>
      <div
        style={{
          fontFamily: "Newsreader, serif",
          fontSize: 15,
          lineHeight: 1.55,
          color: C.ink,
        }}
      >
        {seed}
      </div>
    </div>
  );
}

function fmtDate(ts) {
  const d = new Date(ts);
  const now = Date.now();
  const days = Math.round((now - ts) / (1000 * 60 * 60 * 24));
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return `${days}d ago`;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export default function App() {
  const [screen, setScreen] = useState("firstrun"); // firstrun | app
  const [mode, setMode] = useState(null); // demo | real
  const [tab, setTab] = useState("dump"); // dump | stream
  const [entries, setEntries] = useState([]); // {id,ts,text,images,reflection}
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState([]); // pending images
  const [busy, setBusy] = useState(false);
  const [latest, setLatest] = useState(null); // freshly composted reflection
  const [error, setError] = useState("");
  const fileRef = useRef(null);

  /* load persisted entries when entering real mode */
  const loadReal = useCallback(() => {
    const idx = Store.getIndex();
    const full = [];
    for (const meta of idx) {
      const e = Store.getEntry(meta.id);
      if (e) full.push(e);
    }
    full.sort((a, b) => b.ts - a.ts);
    setEntries(full);
  }, []);

  /* ?seed=1 loads sample data into "my space"; ?seed=clear wipes it */
  useEffect(() => {
    const seed = new URLSearchParams(window.location.search).get("seed");
    if (!seed) return;
    applySeed(seed);
    window.history.replaceState({}, "", window.location.pathname);
    setMode("real");
    setScreen("app");
    setTab("stream");
    loadReal();
  }, [loadReal]);

  function enterDemo() {
    setMode("demo");
    setEntries([...DEMO].sort((a, b) => b.ts - a.ts));
    setScreen("app");
    setTab("stream");
  }
  function enterReal() {
    setMode("real");
    setScreen("app");
    setTab("dump");
    loadReal();
  }

  async function handleFiles(fileList) {
    const files = Array.from(fileList).filter((f) => f.type.startsWith("image/"));
    for (const f of files) {
      try {
        const img = await downscaleImage(f);
        setPending((p) => [...p, img]);
      } catch {}
    }
  }
  function onPaste(e) {
    const items = e.clipboardData?.items || [];
    const imgs = [];
    for (const it of items) if (it.type.startsWith("image/")) imgs.push(it.getAsFile());
    if (imgs.length) {
      e.preventDefault();
      handleFiles(imgs);
    }
  }

  async function compost() {
    if (!draft.trim() && pending.length === 0) return;
    setBusy(true);
    setError("");
    setLatest(null);

    if (mode === "demo") {
      // demo stays offline & deterministic — never calls the API
      const fake = {
        themes: ["live-demo"],
        connect:
          "In the demo, reflections are pre-seeded so you can see the shape instantly. Start your own to get real cross-time analysis from your actual dumps.",
        tension: "",
        sharpen: "Switch to your own space (top right) and dump something real — that's where it gets interesting.",
        isPost: false,
        postSeed: "",
      };
      setTimeout(() => {
        setLatest(fake);
        setBusy(false);
      }, 500);
      return;
    }

    try {
      const idx = Store.getIndex();
      const pastContext = idx
        .slice(0, 12)
        .map(
          (m) =>
            `- [${fmtDate(m.ts)}] (${(m.themes || []).join(", ")}) ${(m.preview || "").slice(0, 220)}`
        )
        .join("\n");

      const reflection = await runCompost(draft.trim(), pending, pastContext);

      const entry = {
        id: "e_" + Date.now().toString(36),
        ts: Date.now(),
        text: draft.trim(),
        images: pending,
        reflection,
      };
      Store.setEntry(entry);
      const newIdx = [
        {
          id: entry.id,
          ts: entry.ts,
          preview: entry.text,
          themes: reflection.themes,
          isPost: reflection.isPost,
        },
        ...idx,
      ];
      Store.setIndex(newIdx);

      setEntries((e) => [entry, ...e]);
      setLatest(reflection);
      setDraft("");
      setPending([]);
    } catch (e) {
      console.error(e);
      setError("Compost couldn't reach the model just now. Your draft is safe — try again.");
    } finally {
      setBusy(false);
    }
  }

  /* ---------------- FIRST RUN ---------------- */
  if (screen === "firstrun") {
    return (
      <Shell>
        <div style={{ maxWidth: 520, margin: "0 auto", paddingTop: 64, textAlign: "center" }}>
          <Wordmark big />
          <p
            style={{
              fontFamily: "Newsreader, serif",
              fontSize: 19,
              lineHeight: 1.55,
              color: C.inkDim,
              margin: "22px auto 8px",
              maxWidth: 420,
            }}
          >
            A private place to dump raw thoughts — text or screenshots. Over time it
            connects them, names the tension you're avoiding, and hands you the decision
            underneath. Occasionally it tells you: <em style={{ color: C.accent }}>this is a post.</em>
          </p>
          <p style={{ color: C.muted, fontFamily: "Newsreader, serif", fontSize: 14, marginBottom: 40 }}>
            Not a mood tracker. A thinking partner for people who build.
          </p>

          <div style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 320, margin: "0 auto" }}>
            <BigButton primary onClick={enterDemo}>
              See it work →
            </BigButton>
            <BigButton onClick={enterReal}>Start my own space</BigButton>
          </div>
          <p style={{ color: C.muted, fontSize: 12.5, marginTop: 22, fontFamily: "Newsreader, serif" }}>
            The demo is pre-seeded so you can feel the payoff without a 20-day history.
          </p>
        </div>
      </Shell>
    );
  }

  /* ---------------- APP ---------------- */
  return (
    <Shell>
      <div style={{ maxWidth: 620, margin: "0 auto" }}>
        {/* header */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            paddingBottom: 18,
            borderBottom: `1px solid ${C.line}`,
            marginBottom: 22,
          }}
        >
          <Wordmark />
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            {mode === "demo" && (
              <span
                style={{
                  fontSize: 11,
                  color: C.accent,
                  fontFamily: "Newsreader, serif",
                  border: `1px solid #5a4a1f`,
                  padding: "3px 9px",
                  borderRadius: 99,
                }}
              >
                demo
              </span>
            )}
            <button onClick={enterReal} style={ghostBtn}>
              {mode === "demo" ? "use my own →" : "my space"}
            </button>
          </div>
        </div>

        {/* tabs */}
        <div style={{ display: "flex", gap: 22, marginBottom: 22 }}>
          <Tab active={tab === "dump"} onClick={() => setTab("dump")}>
            Dump
          </Tab>
          <Tab active={tab === "stream"} onClick={() => setTab("stream")}>
            Stream
          </Tab>
        </div>

        {tab === "dump" && (
          <>
            <div
              style={{
                background: C.card,
                border: `1px solid ${C.line}`,
                borderRadius: 14,
                padding: 16,
              }}
            >
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onPaste={onPaste}
                placeholder="What's on your mind? Paste a screenshot too — half-formed is the point."
                rows={6}
                style={{
                  width: "100%",
                  background: "transparent",
                  border: "none",
                  outline: "none",
                  resize: "vertical",
                  color: C.ink,
                  fontFamily: "Newsreader, serif",
                  fontSize: 17,
                  lineHeight: 1.6,
                }}
              />
              {pending.length > 0 && (
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
                  {pending.map((img) => (
                    <div key={img.id} style={{ position: "relative" }}>
                      <img
                        src={img.display}
                        alt=""
                        style={{ height: 56, borderRadius: 7, border: `1px solid ${C.line}` }}
                      />
                      <button
                        onClick={() => setPending((p) => p.filter((x) => x.id !== img.id))}
                        style={{
                          position: "absolute",
                          top: -7,
                          right: -7,
                          width: 18,
                          height: 18,
                          borderRadius: 99,
                          background: C.bg2,
                          border: `1px solid ${C.line}`,
                          color: C.inkDim,
                          fontSize: 11,
                          cursor: "pointer",
                          lineHeight: 1,
                        }}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginTop: 14,
                }}
              >
                <button onClick={() => fileRef.current?.click()} style={ghostBtn}>
                  + image
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  multiple
                  style={{ display: "none" }}
                  onChange={(e) => handleFiles(e.target.files)}
                />
                <button
                  onClick={compost}
                  disabled={busy || (!draft.trim() && pending.length === 0)}
                  style={{
                    ...primaryBtn,
                    opacity: busy || (!draft.trim() && pending.length === 0) ? 0.45 : 1,
                    cursor: busy ? "wait" : "pointer",
                  }}
                >
                  {busy ? "composting…" : "Compost it"}
                </button>
              </div>
            </div>

            {error && (
              <div style={{ color: "#d98a6a", fontFamily: "Newsreader, serif", fontSize: 14, marginTop: 12 }}>
                {error}
              </div>
            )}

            <ReflectionCard r={latest} />

            {!latest && !busy && (
              <p
                style={{
                  color: C.muted,
                  fontFamily: "Newsreader, serif",
                  fontSize: 14.5,
                  lineHeight: 1.6,
                  marginTop: 22,
                  textAlign: "center",
                }}
              >
                The first few dumps feel thin. That's expected — Compost gets sharper as your
                stream grows, because the connections are across time.
              </p>
            )}
          </>
        )}

        {tab === "stream" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            {entries.length === 0 && (
              <p style={{ color: C.muted, fontFamily: "Newsreader, serif", fontSize: 15, textAlign: "center", paddingTop: 30 }}>
                Nothing here yet. Your dumps and their reflections will stack up over time.
              </p>
            )}
            {entries.map((e) => (
              <div key={e.id}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                  <span style={{ color: C.muted, fontSize: 12.5, fontFamily: "Newsreader, serif" }}>
                    {fmtDate(e.ts)}
                  </span>
                  {e.reflection?.isPost && (
                    <span style={{ color: C.accent, fontSize: 11, fontFamily: "Newsreader, serif" }}>
                      ✦ post
                    </span>
                  )}
                </div>
                <div
                  style={{
                    background: C.bg2,
                    border: `1px solid ${C.line}`,
                    borderRadius: 12,
                    padding: "14px 16px",
                  }}
                >
                  <div
                    style={{
                      fontFamily: "Newsreader, serif",
                      fontSize: 16,
                      lineHeight: 1.55,
                      color: C.ink,
                      whiteSpace: "pre-wrap",
                    }}
                  >
                    {e.text}
                  </div>
                  {e.images?.length > 0 && (
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
                      {e.images.map((img) => (
                        <img
                          key={img.id}
                          src={img.display}
                          alt=""
                          style={{ height: 70, borderRadius: 7, border: `1px solid ${C.line}` }}
                        />
                      ))}
                    </div>
                  )}
                </div>
                <ReflectionCard r={e.reflection} />
              </div>
            ))}
          </div>
        )}

        <div style={{ height: 60 }} />
      </div>
    </Shell>
  );
}

/* ---------- small building blocks ---------- */
function Shell({ children }) {
  return (
    <div
      style={{
        minHeight: "100vh",
        background: `radial-gradient(1200px 600px at 50% -10%, ${C.bg2}, ${C.bg})`,
        color: C.ink,
        padding: "max(24px, env(safe-area-inset-top)) 18px max(24px, env(safe-area-inset-bottom)) 18px",
      }}
    >
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;1,6..72,400&display=swap');
        * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
        html, body { margin: 0; background: ${C.bg}; }
        body { -webkit-text-size-adjust: 100%; }
        textarea::placeholder { color: ${C.muted}; opacity: 1; }
        button { font: inherit; }
        ::-webkit-scrollbar { width: 8px; } ::-webkit-scrollbar-thumb { background: ${C.line}; border-radius: 8px; }`}</style>
      {children}
    </div>
  );
}
function Wordmark({ big }) {
  return (
    <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
      <span
        style={{
          fontFamily: "Fraunces, serif",
          fontWeight: 600,
          fontSize: big ? 44 : 24,
          color: C.ink,
          letterSpacing: -0.5,
        }}
      >
        Compost
      </span>
      {!big && (
        <span style={{ fontFamily: "Newsreader, serif", fontSize: 12.5, color: C.muted, fontStyle: "italic" }}>
          raw in, insight out
        </span>
      )}
    </div>
  );
}
function Tab({ active, children, onClick }) {
  return (
    <button
      onClick={onClick}
      style={{
        background: "transparent",
        border: "none",
        cursor: "pointer",
        fontFamily: "Fraunces, serif",
        fontSize: 18,
        fontWeight: 500,
        color: active ? C.ink : C.muted,
        borderBottom: active ? `2px solid ${C.accent}` : "2px solid transparent",
        paddingBottom: 6,
      }}
    >
      {children}
    </button>
  );
}
function BigButton({ children, primary, onClick }) {
  return (
    <button
      onClick={onClick}
      style={{
        ...(primary ? primaryBtn : { ...primaryBtn, background: "transparent", color: C.ink, border: `1px solid ${C.line}` }),
        padding: "14px 18px",
        fontSize: 16,
        width: "100%",
      }}
    >
      {children}
    </button>
  );
}
const primaryBtn = {
  background: C.accent,
  color: "#1a140d",
  border: "none",
  borderRadius: 9,
  padding: "9px 18px",
  fontFamily: "Fraunces, serif",
  fontWeight: 600,
  fontSize: 14.5,
  cursor: "pointer",
};
const ghostBtn = {
  background: "transparent",
  border: `1px solid ${C.line}`,
  color: C.inkDim,
  borderRadius: 8,
  padding: "6px 12px",
  fontFamily: "Newsreader, serif",
  fontSize: 13.5,
  cursor: "pointer",
};
