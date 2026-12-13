// 자막 자동 생성: 이 탭에서 재생되는 영상 소리를 받아(화면 공유의 '탭 오디오'),
// 브라우저 안에서 Whisper 음성 인식으로 받아쓴다. 소리는 이 컴퓨터 밖으로 나가지 않는다.
// 처음 한 번 음성 인식 모델(약 80MB, '정확하게'는 약 250MB)을 내려받고, 이후에는 브라우저에 저장된 것을 쓴다.
window.AutoCaption = (() => {
  const LIB = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/+esm";
  const MODELS = { fast: "onnx-community/whisper-base", good: "onnx-community/whisper-small" };
  const LANGS = { ru: "russian", uk: "ukrainian" };
  const RATE = 16000;
  // Whisper가 소리가 없거나 음악일 때 지어내는 흔한 문장 (자막 제작자 표시 등)
  const JUNK = /субтитр|dimatorzok|корректор|редактор субтитров|продолжение следует|amara\.org|дякую за перегляд!?$|thanks for watching/i;

  const supported = () => !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia && window.AudioWorkletNode && window.WebAssembly)
    && !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

  // ---------- 모델 ----------
  let asrP = null, asrModel = null;
  function loadAsr(model, onStatus) {
    if (asrP && asrModel === model) return asrP;
    asrModel = model;
    asrP = (async () => {
      onStatus("음성 인식 프로그램 불러오는 중…");
      const T = await import(LIB);
      let webgpu = false;
      try { webgpu = !!(navigator.gpu && (await navigator.gpu.requestAdapter())); } catch {}
      const files = {};
      const asr = await T.pipeline("automatic-speech-recognition", MODELS[model], {
        device: webgpu ? "webgpu" : "wasm",
        dtype: webgpu ? { encoder_model: "fp32", decoder_model_merged: "q4" } : "q8",
        progress_callback: (p) => {
          if (p.status !== "progress" || !p.total) return;
          files[p.file] = [p.loaded, p.total];
          const v = Object.values(files), got = v.reduce((a, x) => a + x[0], 0), all = v.reduce((a, x) => a + x[1], 0);
          onStatus(`음성 인식 모델 내려받는 중 ${Math.round((got / all) * 100)}% (${Math.round(all / 1e6)}MB, 처음 한 번만)`);
        },
      });
      onStatus("음성 인식 준비 완료");
      return asr;
    })();
    asrP.catch(() => { asrP = null; });
    return asrP;
  }

  // ---------- 소리 받기 ----------
  const WORKLET = `class Cap extends AudioWorkletProcessor { process(i) { const c = i[0] && i[0][0]; if (c) this.port.postMessage(c.slice(0)); return true; } } registerProcessor("cap", Cap);`;
  let cap = null;

  const rms = (a, s, e) => { let x = 0; for (let i = s; i < e; i++) x += a[i] * a[i]; return Math.sqrt(x / Math.max(1, e - s)); };
  const concat = (blocks, n) => { const out = new Float32Array(n); let o = 0; for (const b of blocks) { out.set(b, o); o += b.length; } return out; };

  // opts: { lang, model, getTime(), onStatus(msg), onLines([{t, text}]), onEnd(reason) }
  async function start(opts) {
    if (cap) throw new Error("이미 받아쓰는 중입니다.");
    // 사용자가 누른 직후에 불러야 브라우저가 공유 창을 띄워 준다
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: false },
      preferCurrentTab: true, selfBrowserSurface: "include", surfaceSwitching: "exclude", systemAudio: "exclude",
    });
    const track = stream.getAudioTracks()[0];
    if (!track) { stream.getTracks().forEach((t) => t.stop()); throw new Error("NOAUDIO"); }
    const ctx = new AudioContext({ sampleRate: RATE });
    await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" })));
    const src = ctx.createMediaStreamSource(new MediaStream([track]));
    const node = new AudioWorkletNode(ctx, "cap");
    const mute = ctx.createGain(); mute.gain.value = 0;
    src.connect(node); node.connect(mute); mute.connect(ctx.destination);

    const c = cap = { stream, ctx, blocks: [], n: 0, t0: null, queue: [], working: false, stopped: false, last: "", opts };
    node.port.onmessage = (e) => {
      if (c.stopped) return;
      if (c.t0 == null) c.t0 = opts.getTime();
      c.blocks.push(e.data); c.n += e.data.length;
      if (c.n >= RATE * 20) cut(c, false);
    };
    track.addEventListener("ended", () => stop("공유가 끝났습니다"));
    // 화면(영상 트랙)은 필요 없으므로 끈다 — 소리 트랙은 계속 받는다
    stream.getVideoTracks().forEach((t) => t.stop());

    opts.onStatus("영상을 재생하세요. 들리는 대로 받아씁니다… (모델 준비 중)");
    loadAsr(opts.model, opts.onStatus).then(() => { if (!c.stopped || c.queue.length) opts.onStatus("받아쓰는 중… 영상을 계속 재생하세요"); work(c); })
      .catch((e) => { opts.onStatus("음성 인식 모델을 불러오지 못했습니다: " + (e && e.message ? e.message : e)); stop("오류"); });
  }

  // 모아 둔 소리를 조용한 곳에서 잘라 받아쓰기 대기열에 넣는다
  function cut(c, all) {
    if (!c.n) return;
    const audio = concat(c.blocks, c.n);
    let at = audio.length;
    if (!all) {
      // 12초~20초 사이에서 가장 조용한 0.3초 지점에서 자른다 (말 중간에서 끊기지 않게)
      const w = RATE * 0.3;
      let best = Infinity;
      for (let s = RATE * 12; s + w <= audio.length; s += RATE * 0.1) {
        const v = rms(audio, s, s + w);
        if (v < best) { best = v; at = s + w / 2; }
      }
    }
    const piece = audio.subarray(0, at), rest = audio.slice(at);
    const t0 = c.t0;
    c.blocks = rest.length ? [rest] : []; c.n = rest.length;
    c.t0 = rest.length && t0 != null ? t0 + at / RATE : null;
    if (rms(piece, 0, piece.length) > 0.004) c.queue.push({ audio: piece, t0 }); // 조용하면(멈춤 등) 건너뜀
    work(c);
  }

  async function work(c) {
    if (c.working || !asrP) return;
    c.working = true;
    try {
      const asr = await asrP;
      while (c.queue.length) {
        const { audio, t0 } = c.queue.shift();
        const r = await asr(audio, { language: LANGS[c.opts.lang], task: "transcribe", return_timestamps: true });
        const lines = [];
        for (const ch of r.chunks || [{ timestamp: [0], text: r.text }]) {
          const text = String(ch.text || "").trim();
          if (!text || JUNK.test(text) || text === c.last) continue;
          c.last = text;
          lines.push({ t: t0 != null ? Math.max(0, Math.round((t0 + (ch.timestamp?.[0] || 0)) * 10) / 10) : null, text });
        }
        if (lines.length) c.opts.onLines(lines);
      }
    } catch (e) {
      c.opts.onStatus("받아쓰기 오류: " + (e && e.message ? e.message : e));
    } finally {
      c.working = false;
    }
    if (c.stopped && !c.queue.length) finish(c);
  }

  function finish(c) {
    if (c.done) return;
    c.done = true;
    try { c.ctx.close(); } catch {}
    if (cap === c) cap = null;
    c.opts.onEnd(c.reason || "끝");
  }

  function stop(reason) {
    const c = cap;
    if (!c || c.stopped) return;
    c.stopped = true; c.reason = reason;
    c.stream.getTracks().forEach((t) => t.stop());
    cut(c, true); // 남은 소리도 받아쓴다
    if (!asrP) return finish(c);
    if (!c.working && !c.queue.length) finish(c);
    else c.opts.onStatus("남은 부분 받아쓰는 중…");
  }

  return { supported, start, stop, active: () => !!cap, MODELS };
})();
