import os, shutil, json, uuid
import numpy as np
import librosa, torch
from fastapi import FastAPI, UploadFile, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from transformers import AutoModel, Wav2Vec2FeatureExtractor

NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
MAX_UPLOAD_BYTES = 25 * 1024 * 1024  # 25 MB

app = FastAPI()
app.add_middleware(
    CORSMiddleware,
    # Comma-separated list, e.g. "http://localhost:3000,https://your-site.vercel.app"
    allow_origins=os.environ.get("ALLOWED_ORIGINS", "http://localhost:3000").split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)

model = AutoModel.from_pretrained("m-a-p/MERT-v1-95M", trust_remote_code=True)
processor = Wav2Vec2FeatureExtractor.from_pretrained("m-a-p/MERT-v1-95M", trust_remote_code=True)

with open("producers.json") as f:
    data = json.load(f)

producer_fingerprints = data["fingerprints"]
mean_vec = torch.tensor(data["mean_vec"], dtype=torch.float32)

# Center every reference vector once at load time
producer_vectors = {
    name: (torch.tensor(vec, dtype=torch.float32) - mean_vec)
    for name, vec in producer_fingerprints.items()
}


def mert_embed(path):
    audio, sr = librosa.load(path, sr=24000, mono=True)
    win = 24000 * 10
    chunks = [audio[i:i+win] for i in range(0, len(audio), win)]
    chunks = [c for c in chunks if len(c) > 24000]

    vecs = []
    for c in chunks:
        inputs = processor(c, sampling_rate=24000, return_tensors="pt")
        with torch.no_grad():
            outputs = model(**inputs, output_hidden_states=True)
        vecs.append(outputs.hidden_states[7].mean(dim=1))
    return torch.cat(vecs, dim=0).mean(dim=0).numpy()


def librosa_features(path):
    audio, sr = librosa.load(path, sr=22050, mono=True)

    tempo, _ = librosa.beat.beat_track(y=audio, sr=sr)
    tempo_val = float(np.atleast_1d(tempo)[0])
    tempo = np.array([tempo_val / 200.0])

    chroma = librosa.feature.chroma_cqt(y=audio, sr=sr)
    chroma_mean = chroma.mean(axis=1)

    onset_env = librosa.onset.onset_strength(y=audio, sr=sr)
    onset_density = np.array([float(onset_env.mean())])

    return np.concatenate([tempo, chroma_mean, onset_density])


def full_embed(path):
    mert = mert_embed(path)
    extras = librosa_features(path)
    return np.concatenate([mert, extras])


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/match")
async def match(file: UploadFile):
    os.makedirs("uploads", exist_ok=True)
    # Never trust the client's filename: save under a random name, keep only the extension
    ext = os.path.splitext(os.path.basename(file.filename or ""))[1][:10]
    path = os.path.join("uploads", f"{uuid.uuid4().hex}{ext}")
    with open(path, "wb") as f:
        shutil.copyfileobj(file.file, f)

    try:
        if os.path.getsize(path) > MAX_UPLOAD_BYTES:
            raise HTTPException(413, "That file is too large (max 25 MB).")
        try:
            query_np = full_embed(path)
        except Exception:
            raise HTTPException(
                400, "Couldn't read that audio. Try an MP3 or WAV that's at least a few seconds long.")
    finally:
        os.remove(path)

    # Embed query and center it
    artist = torch.tensor(query_np, dtype=torch.float32) - mean_vec

    results = {}
    all_scores = []
    for name, producer_vec in producer_vectors.items():
        score = torch.nn.functional.cosine_similarity(
            artist, producer_vec, dim=0)
        score_value = round(score.item(), 4)
        all_scores.append((name, score_value))

        producer = name.split(" (beat")[0]
        beat_label = name[len(producer):].strip(" ()")  # e.g. "beat 4"
        results.setdefault(producer, []).append({"beat": beat_label, "score": score_value})

    print(f"\n=== Query: {file.filename} ===")
    all_scores.sort(key=lambda x: x[1], reverse=True)
    for name, s in all_scores:
        print(f"  {s:.4f}  {name}")
    print()

    ranked = sorted(
        (
            {
                "producer": n,
                "score": round(sum(b["score"] for b in beats) / len(beats), 4),
                "beats": sorted(beats, key=lambda b: b["score"], reverse=True),
            }
            for n, beats in results.items()
        ),
        key=lambda m: m["score"], reverse=True,
    )

    # The last 14 numbers of the embedding are the librosa features:
    # [tempo / 200, 12 chroma values, onset density]
    extras = query_np[-14:]
    chroma = extras[1:13]
    features = {
        "bpm": round(float(extras[0]) * 200.0, 1),
        "chroma": [round(float(c), 4) for c in chroma],
        "dominant_note": NOTE_NAMES[int(np.argmax(chroma))],
        "onset_density": round(float(extras[13]), 4),
    }

    return {"matches": ranked, "features": features}
