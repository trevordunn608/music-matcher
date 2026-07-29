"use client";

import { useState } from "react";

export default function Home() {
  const [matches, setMatches] = useState<{ producer: string; score: number }[]>([]);
  const [loading, setLoading] = useState(false);
  const [fileName, setFileName] = useState("");

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setFileName(file.name);
    setLoading(true);
    setMatches([]);

    const formData = new FormData();
    formData.append("file", file);

    const res = await fetch("http://localhost:8000/match", {
      method: "POST",
      body: formData,
    });
    const data = await res.json();

    setMatches(data.matches);
    setLoading(false);
  }

  return (
    <main
      style={{
        minHeight: "100vh",
        background: "#0e0e10",
        color: "#f5f5f7",
        fontFamily: "system-ui, sans-serif",
        display: "flex",
        justifyContent: "center",
        padding: "60px 20px",
      }}
    >
      <div style={{ width: "100%", maxWidth: 520 }}>
        <h1 style={{ fontSize: 34, fontWeight: 700, marginBottom: 8 }}>
          Music Matcher
        </h1>
        <p style={{ color: "#a1a1aa", marginBottom: 32 }}>
          Upload a track to find the producers whose sound fits it best.
        </p>

        <label
          style={{
            display: "inline-block",
            padding: "12px 20px",
            background: "#6d28d9",
            borderRadius: 10,
            cursor: "pointer",
            fontWeight: 600,
          }}
        >
          Choose a track
          <input
            type="file"
            accept="audio/*"
            onChange={handleFile}
            style={{ display: "none" }}
          />
        </label>

        {fileName && (
          <p style={{ color: "#a1a1aa", marginTop: 12, fontSize: 14 }}>
            {fileName}
          </p>
        )}

        {loading && <p style={{ marginTop: 28, color: "#a1a1aa" }}>Analyzing…</p>}

        {matches.length > 0 && (
          <div style={{ marginTop: 36 }}>
            {matches.map((m, i) => (
              <div
                key={m.producer}
                style={{
                  marginBottom: 12,
                  padding: "14px 16px",
                  borderRadius: 12,
                  background: i === 0 ? "#3e3767" : "#161618",
                  border: i === 0 ? "1px solid #6d28d9" : "1px solid #26262a",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    marginBottom: 8,
                  }}
                >
                  <span style={{ fontWeight: 600 }}>
                    {i === 0 ? "★ " : ""}
                    {m.producer}
                  </span>
                  <span style={{ color: "#a1a1aa" }}>
                    {Math.round(m.score * 100)}%
                  </span>
                </div>
                <div
                  style={{
                    height: 6,
                    borderRadius: 4,
                    background: "#26262a",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      width: `${m.score * 100}%`,
                      height: "100%",
                      background: "#6d28d9",
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}