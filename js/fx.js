// 정답·오답 효과 (색종이, 하단 배너, 효과음, 연속 정답, XP)
const FX = (() => {
  const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
  let sound = get("fx-sound") !== "off";
  let streak = 0;
  let best = Number(get("best-streak") || 0);
  let xp = Number(get("xp") || 0);
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const $ = (el) => (typeof el === "string" ? document.querySelector(el) : el);

  // 효과음: Web Audio로 짧은 화음
  let ctx;
  function tone(freqs, { dur = 0.16, type = "sine", gap = 0.08, vol = 0.14 } = {}) {
    if (!sound) return;
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      if (ctx.state === "suspended") ctx.resume();
      const t0 = ctx.currentTime;
      freqs.forEach((f, i) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = type; o.frequency.value = f;
        const s = t0 + i * gap;
        g.gain.setValueAtTime(0.0001, s);
        g.gain.exponentialRampToValueAtTime(vol, s + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, s + dur);
        o.connect(g).connect(ctx.destination);
        o.start(s); o.stop(s + dur + 0.03);
      });
    } catch {}
  }

  // 색종이
  function confetti(n = 80) {
    if (reduce) return;
    const c = document.createElement("canvas");
    c.className = "confetti";
    document.body.appendChild(c);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = innerWidth, H = innerHeight;
    c.width = W * dpr; c.height = H * dpr;
    const x = c.getContext("2d");
    x.scale(dpr, dpr);
    const colors = ["#58cc02", "#1cb0f6", "#ffc800", "#ff4b4b", "#ce82ff", "#ff9600"];
    const ps = Array.from({ length: n }, () => ({
      x: W / 2 + (Math.random() - 0.5) * W * 0.4, y: H * 0.6,
      vx: (Math.random() - 0.5) * 16, vy: -Math.random() * 15 - 8,
      w: Math.random() * 8 + 6, h: Math.random() * 5 + 3,
      c: colors[(Math.random() * colors.length) | 0], a: Math.random() * 6, va: (Math.random() - 0.5) * 0.4,
    }));
    let f = 0;
    (function step() {
      x.clearRect(0, 0, W, H);
      for (const p of ps) {
        p.vy += 0.45; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.a += p.va;
        x.save(); x.translate(p.x, p.y); x.rotate(p.a); x.globalAlpha = Math.max(0, 1 - f / 100);
        x.fillStyle = p.c; x.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); x.restore();
      }
      if (++f < 100) requestAnimationFrame(step); else c.remove();
    })();
  }

  // 하단 배너
  let bannerTimer;
  function banner(kind, title, sub) {
    document.querySelector(".fx-banner")?.remove();
    const b = document.createElement("div");
    b.className = `fx-banner ${kind}`;
    b.setAttribute("role", "status");
    b.innerHTML = `<div class="fx-in"><div class="fx-icon">${kind === "ok" ? "✓" : "✕"}</div><div><b></b><div class="fx-sub"></div></div></div>`;
    b.querySelector("b").textContent = title;
    b.querySelector(".fx-sub").textContent = sub || "";
    document.body.appendChild(b);
    requestAnimationFrame(() => b.classList.add("show"));
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => { b.classList.remove("show"); setTimeout(() => b.remove(), 300); }, kind === "ok" ? 1800 : 2600);
  }

  function anim(el, cls) {
    el = $(el);
    if (!el || reduce) return;
    el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
  }

  const PRAISE = ["훌륭해요!", "정답이에요!", "대단해요!", "잘했어요!", "Отлично! 👏", "Молодець! 💪", "Супер! ✨", "Чудово! 🌟"];

  function success(opt = {}) {
    streak++;
    if (streak > best) { best = streak; set("best-streak", best); }
    const gain = opt.xp ?? 10;
    xp += gain; set("xp", xp);
    const milestone = streak % 5 === 0;
    tone(milestone || opt.big ? [523.25, 659.25, 783.99, 1046.5] : [659.25, 880], { gap: 0.09 });
    confetti(opt.big || milestone ? 150 : opt.small ? 35 : 80);
    const sub = [streak >= 2 ? `🔥 ${streak}연속 정답` : "", `+${gain} XP`].filter(Boolean).join(" · ");
    banner("ok", opt.title || PRAISE[(Math.random() * PRAISE.length) | 0], milestone ? `${sub} · ${streak}연속 달성!` : sub);
    anim(opt.el, "fx-pop");
    updateBadge();
  }

  function fail(answer, opt = {}) {
    if (!opt.keepStreak) streak = 0;
    tone([233, 185], { dur: 0.2, type: "triangle", gap: 0.13, vol: 0.12 });
    banner("bad", opt.title || "아쉬워요!", answer ? `정답: ${answer}` : "다시 한번 해 봐요");
    anim(opt.el, "fx-shake");
    updateBadge();
  }

  // 헤더 배지 (XP · 연속)
  function updateBadge() {
    const b = document.getElementById("xp-badge");
    if (b) b.textContent = `⭐ ${xp} XP${streak >= 2 ? ` · 🔥${streak}` : ""}`;
  }

  return {
    success, fail, updateBadge,
    get xp() { return xp; }, get streak() { return streak; }, get best() { return best; }, get sound() { return sound; },
    toggleSound() { sound = !sound; set("fx-sound", sound ? "on" : "off"); if (sound) tone([880], { dur: 0.1 }); return sound; },
  };
})();
