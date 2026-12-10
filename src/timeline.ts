export interface TimelineController {
  element: HTMLElement;
  setPlaying: (playing: boolean) => void;
  isPlaying: () => boolean;
  getTime: () => number;
  setTime: (timeMs: number) => void;
  update: (deltaSec: number) => void;
  onChange: (cb: (timeMs: number) => void) => void;
  setCountLabel: (text: string) => void;
}

function formatYear(timeMs: number): string {
  return String(new Date(timeMs).getUTCFullYear());
}

function formatDate(timeMs: number): string {
  return new Date(timeMs).toLocaleDateString("cs-CZ", {
    year: "numeric",
    month: "long",
    timeZone: "UTC",
  });
}

export function createTimeline(options: {
  minTime: number;
  maxTime: number;
  initialTime?: number;
  /** Full history duration in seconds of playback */
  playthroughSeconds?: number;
  startPlaying?: boolean;
}): TimelineController {
  const {
    minTime,
    maxTime,
    initialTime = minTime,
    playthroughSeconds = 240,
    startPlaying = false,
  } = options;

  const span = Math.max(maxTime - minTime, 1);
  let time = initialTime;
  let playing = startPlaying;
  let scrubbing = false;
  let changeCb: ((timeMs: number) => void) | null = null;

  const root = document.createElement("div");
  root.className = "timeline";
  root.innerHTML = `
    <button class="timeline__play" type="button" aria-label="Play / Pause">▶</button>
    <div class="timeline__body">
      <div class="timeline__meta">
        <span class="timeline__date"></span>
        <span class="timeline__count"></span>
      </div>
      <input class="timeline__range" type="range" min="0" max="1000" value="0" step="1" />
      <div class="timeline__years">
        <span>${formatYear(minTime)}</span>
        <span>${formatYear(maxTime)}</span>
      </div>
    </div>
  `;

  // Keep OrbitControls from stealing drag on the scrubber
  const stop = (e: Event) => e.stopPropagation();
  root.addEventListener("pointerdown", stop);
  root.addEventListener("pointermove", stop);
  root.addEventListener("wheel", stop, { passive: true });

  const playBtn = root.querySelector<HTMLButtonElement>(".timeline__play")!;
  const range = root.querySelector<HTMLInputElement>(".timeline__range")!;
  const dateEl = root.querySelector<HTMLSpanElement>(".timeline__date")!;
  const countEl = root.querySelector<HTMLSpanElement>(".timeline__count")!;

  const emit = () => changeCb?.(time);

  const syncUi = () => {
    if (!scrubbing) {
      const t = (time - minTime) / span;
      range.value = String(Math.round(t * 1000));
    }
    dateEl.textContent = formatDate(time);
    playBtn.textContent = playing ? "❚❚" : "▶";
  };

  const setTime = (timeMs: number, fromScrub = false) => {
    time = Math.min(maxTime, Math.max(minTime, timeMs));
    if (!fromScrub) syncUi();
    else {
      dateEl.textContent = formatDate(time);
      playBtn.textContent = playing ? "❚❚" : "▶";
    }
    emit();
  };

  const setPlaying = (next: boolean) => {
    playing = next;
    syncUi();
  };

  playBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!playing && time >= maxTime - 1) {
      setTime(minTime);
    }
    setPlaying(!playing);
  });

  // Scrub moves the cursor but does NOT pause playback if it was running.
  range.addEventListener("pointerdown", () => {
    scrubbing = true;
  });

  range.addEventListener("pointerup", () => {
    scrubbing = false;
    syncUi();
  });

  range.addEventListener("pointercancel", () => {
    scrubbing = false;
    syncUi();
  });

  range.addEventListener("input", () => {
    const t = Number(range.value) / 1000;
    scrubbing = true;
    setTime(minTime + t * span, true);
  });

  range.addEventListener("change", () => {
    scrubbing = false;
    syncUi();
  });

  syncUi();

  return {
    element: root,
    setPlaying,
    isPlaying: () => playing,
    getTime: () => time,
    setTime: (timeMs: number) => setTime(timeMs),
    update(deltaSec: number) {
      if (!playing || scrubbing) return;
      const next = time + (span / playthroughSeconds) * deltaSec;
      if (next >= maxTime) {
        setTime(maxTime);
        setPlaying(false);
      } else {
        setTime(next);
      }
    },
    onChange(cb) {
      changeCb = cb;
    },
    setCountLabel(text: string) {
      countEl.textContent = text;
    },
  };
}
