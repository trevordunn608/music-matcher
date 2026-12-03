"use client";

import { useEffect, useRef, useState } from "react";
import WaveSurfer from "wavesurfer.js";
import styles from "./page.module.css";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
const MAX_MB = 25;
const NOTE_NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const AUDIO_EXT = /\.(mp3|wav|m4a|flac|ogg|aac)$/i;

type Beat = { beat: string; score: number };
type Match = { producer: string; score: number; beats: Beat[] };
type Features = {
  bpm: number;
  chroma: number[];
  dominant_note: string;
  onset_density: number;
};
type Status = "idle" | "uploading" | "analyzing" | "done" | "error";

/** Cosine similarity is -1..1; map it to 0..100 so we never show a negative %. */
function toPercent(score: number) {
  return Math.round(Math.min(1, Math.max(0, (score + 1) / 2)) * 100);
}

function formatTime(sec: number) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

/** Upload with real progress events (fetch can't report upload progress). */
function uploadTrack(
  file: File,
  onProgress: (pct: number) => void,
  onUploaded: () => void
): Promise<{ matches: Match[]; features: Features }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const form = new FormData();
    form.append("file", file);

    xhr.open("POST", `${API_URL}/match`);
    xhr.timeout = 5 * 60 * 1000;
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.upload.onload = onUploaded;
    xhr.onload = () => {
      let body: { detail?: string } & Partial<{ matches: Match[]; features: Features }> = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        /* non-JSON response */
      }
      if (xhr.status >= 200 && xhr.status < 300 && body.matches && body.features) {
        resolve({ matches: body.matches, features: body.features });
      } else {
        reject(new Error(body.detail ?? `The server returned an error (${xhr.status}).`));
      }
    };
    xhr.onerror = () =>
      reject(new Error("Couldn't reach the analysis server. It may be starting up. Try again in a minute."));
    xhr.ontimeout = () => reject(new Error("Analysis took too long. Try a shorter track."));
    xhr.send(form);
  });
}

export default function Home() {
  const [file, setFile] = useState<File | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [matches, setMatches] = useState<Match[]>([]);
  const [features, setFeatures] = useState<Features | null>(null);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const busy = status === "uploading" || status === "analyzing";

  function validate(f: File) {
    if (!f.type.startsWith("audio/") && !AUDIO_EXT.test(f.name)) {
      return "That doesn't look like an audio file. Try an MP3, WAV, M4A or FLAC.";
    }
    if (f.size > MAX_MB * 1024 * 1024) {
      return `That file is ${(f.size / 1024 / 1024).toFixed(1)} MB. The limit is ${MAX_MB} MB.`;
    }
    return "";
  }

  async function analyze(f: File) {
    const problem = validate(f);
    if (problem) {
      setError(problem);
      setStatus("error");
      return;
    }
    setFile(f);
    setError("");
    setMatches([]);
    setFeatures(null);
    setProgress(0);
    setStatus("uploading");

    try {
      const data = await uploadTrack(f, setProgress, () => setStatus("analyzing"));
      setMatches(data.matches);
      setFeatures(data.features);
      setStatus("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setStatus("error");
    }
  }

  function reset() {
    setFile(null);
    setStatus("idle");
    setMatches([]);
    setFeatures(null);
    setError("");
    if (inputRef.current) inputRef.current.value = "";
  }

  return (
    <main className={styles.main}>
      <div className={styles.container}>
        <header className={styles.header}>
          <h1 className={styles.title}>Music Matcher</h1>
          <p className={styles.subtitle}>
            Upload a track to find which artist&apos;s sound it&apos;s closest to.
          </p>
        </header>

        {/* Drop zone */}
        <div
          role="button"
          tabIndex={busy ? -1 : 0}
          aria-disabled={busy}
          aria-label="Upload an audio file: click, or drag and drop"
          className={[
            styles.dropzone,
            dragging ? styles.dropzoneActive : "",
            busy ? styles.dropzoneBusy : "",
            file ? styles.dropzoneCompact : "",
          ].join(" ")}
          onClick={() => !busy && inputRef.current?.click()}
          onKeyDown={(e) => {
            if (!busy && (e.key === "Enter" || e.key === " ")) {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            if (!busy) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const f = e.dataTransfer.files?.[0];
            if (f && !busy) analyze(f);
          }}
        >
          <div className={styles.dropIcon} aria-hidden>
            ♪
          </div>
          <div>
            <p className={styles.dropTitle}>
              {dragging ? "Drop it!" : file ? "Analyze a different track" : "Drag & drop a track here"}
            </p>
            <p className={styles.dropHint}>
              or click to browse · MP3, WAV, M4A, FLAC · up to {MAX_MB} MB
            </p>
          </div>
          <input
            ref={inputRef}
            type="file"
            accept="audio/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) analyze(f);
            }}
          />
        </div>

        {/* Progress steps */}
        {status !== "idle" && status !== "error" && (
          <Steps status={status} progress={progress} />
        )}

        {/* Error */}
        {status === "error" && (
          <div className={styles.error} role="alert">
            <strong>Couldn&apos;t analyze that track.</strong>
            <span>{error}</span>
            <div className={styles.errorActions}>
              {file && (
                <button className={styles.primaryBtn} onClick={() => analyze(file)}>
                  Try again
                </button>
              )}
              <button className={styles.ghostBtn} onClick={reset}>
                Start over
              </button>
            </div>
          </div>
        )}

        {/* Player */}
        {file && status !== "error" && <Waveform file={file} />}

        {/* Results */}
        {status === "done" && features && (
          <>
            <TrackPanel features={features} />
            <section className={styles.section}>
              <h2 className={styles.sectionTitle}>Closest matches</h2>
              <p className={styles.sectionHint}>Click a match to see how each reference beat scored.</p>
              <ul className={styles.matchList}>
                {matches.map((m, i) => (
                  <MatchCard key={m.producer} match={m} rank={i} />
                ))}
              </ul>
            </section>
            <button className={styles.ghostBtn} onClick={reset}>
              ← Analyze another track
            </button>
          </>
        )}

        <HowItWorks />
      </div>
    </main>
  );
}

function Steps({ status, progress }: { status: Status; progress: number }) {
  const steps = [
    { key: "uploading", label: status === "uploading" ? `Uploading ${progress}%` : "Uploaded" },
    { key: "analyzing", label: "Analyzing sound" },
    { key: "done", label: "Results" },
  ];
  const order = ["uploading", "analyzing", "done"];
  const current = order.indexOf(status);

  return (
    <ol className={styles.steps} aria-live="polite">
      {steps.map((s, i) => {
        const state = i < current || status === "done" ? "complete" : i === current ? "active" : "pending";
        return (
          <li key={s.key} className={`${styles.step} ${styles[state] ?? ""}`}>
            <span className={styles.stepDot}>{state === "complete" ? "✓" : i + 1}</span>
            <span>{s.label}</span>
          </li>
        );
      })}
      {status === "analyzing" && (
        <li className={styles.stepNote}>This usually takes 10–30 seconds.</li>
      )}
    </ol>
  );
}

function Waveform({ file }: { file: File }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WaveSurfer | null>(null);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    if (!containerRef.current) return;
    setReady(false);
    setPlaying(false);
    setCurrent(0);

    const ws = WaveSurfer.create({
      container: containerRef.current,
      height: 72,
      waveColor: "#3f3f46",
      progressColor: "#8b5cf6",
      cursorColor: "#c4b5fd",
      barWidth: 2,
      barGap: 2,
      barRadius: 2,
    });
    wsRef.current = ws;

    ws.on("ready", (d) => {
      setDuration(d);
      setReady(true);
    });
    ws.on("timeupdate", (t) => setCurrent(t));
    ws.on("play", () => setPlaying(true));
    ws.on("pause", () => setPlaying(false));
    ws.on("finish", () => setPlaying(false));
    ws.loadBlob(file).catch(() => {
      /* load was cancelled (e.g. new file picked) */
    });

    return () => ws.destroy();
  }, [file]);

  return (
    <section className={styles.player}>
      <button
        className={styles.playBtn}
        onClick={() => wsRef.current?.playPause()}
        disabled={!ready}
        aria-label={playing ? "Pause" : "Play"}
      >
        {playing ? "❚❚" : "▶"}
      </button>
      <div className={styles.playerBody}>
        <div className={styles.playerMeta}>
          <span className={styles.fileName} title={file.name}>
            {file.name}
          </span>
          <span className={styles.time}>
            {formatTime(current)} / {formatTime(duration)}
          </span>
        </div>
        <div ref={containerRef} className={styles.wave} />
      </div>
    </section>
  );
}

function TrackPanel({ features }: { features: Features }) {
  const max = Math.max(...features.chroma, 0.0001);
  const top = features.chroma.indexOf(Math.max(...features.chroma));

  return (
    <section className={styles.section}>
      <h2 className={styles.sectionTitle}>Your track</h2>
      <div className={styles.stats}>
        <div className={styles.stat}>
          <span className={styles.statValue}>{Math.round(features.bpm)}</span>
          <span className={styles.statLabel}>BPM</span>
        </div>
        <div className={styles.stat}>
          <span className={styles.statValue}>{NOTE_NAMES[top]}</span>
          <span className={styles.statLabel}>Dominant note</span>
        </div>
      </div>

      <h3 className={styles.chartTitle}>Pitch profile</h3>
      <div className={styles.chroma} role="img" aria-label={`Pitch profile, strongest note ${NOTE_NAMES[top]}`}>
        {features.chroma.map((v, i) => {
          const pct = Math.round((v / max) * 100);
          return (
            <div key={i} className={styles.chromaCol}>
              <div className={styles.chromaTrack}>
                <div
                  className={`${styles.chromaBar} ${i === top ? styles.chromaTop : ""}`}
                  style={{ height: `${pct}%`, animationDelay: `${i * 30}ms` }}
                />
                <span className={styles.tooltip}>
                  {NOTE_NAMES[i]} · {pct}%
                </span>
              </div>
              <span className={styles.chromaLabel}>{NOTE_NAMES[i]}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function MatchCard({ match, rank }: { match: Match; rank: number }) {
  const [open, setOpen] = useState(rank === 0);
  const pct = toPercent(match.score);
  const isTop = rank === 0;

  return (
    <li className={`${styles.card} ${isTop ? styles.cardTop : ""}`} style={{ animationDelay: `${rank * 70}ms` }}>
      <button className={styles.cardHeader} onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className={styles.rank}>{isTop ? "★" : `#${rank + 1}`}</span>
        <span className={styles.cardName}>{match.producer}</span>
        <span className={styles.cardPct}>{pct}%</span>
        <span className={`${styles.chevron} ${open ? styles.chevronOpen : ""}`} aria-hidden>
          ▾
        </span>
      </button>
      <div className={styles.barTrack}>
        <div className={styles.barFill} style={{ width: `${pct}%` }} />
      </div>

      {open && (
        <ul className={styles.beats}>
          {match.beats.map((b) => {
            const bp = toPercent(b.score);
            return (
              <li key={b.beat} className={styles.beatRow}>
                <span className={styles.beatName}>{b.beat.replace(/^beat/, "Reference")}</span>
                <div className={styles.beatTrack}>
                  <div className={styles.beatFill} style={{ width: `${bp}%` }} />
                </div>
                <span className={styles.beatPct}>{bp}%</span>
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}

function HowItWorks() {
  return (
    <details className={styles.how}>
      <summary>How does this work?</summary>
      <ol>
        <li>
          <strong>Listen.</strong> Your track is split into 10-second chunks and run through MERT, an AI model
          trained to understand music.
        </li>
        <li>
          <strong>Measure.</strong> We also measure tempo, which notes show up most, and how busy the rhythm is.
        </li>
        <li>
          <strong>Compare.</strong> That combined fingerprint is compared against reference beats for each
          artist. The closer the fingerprints, the higher the match.
        </li>
      </ol>
      <p className={styles.howNote}>Your upload is deleted right after it&apos;s analyzed.</p>
    </details>
  );
}