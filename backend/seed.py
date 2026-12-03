import json
import numpy as np
import librosa, torch
from transformers import AutoModel, Wav2Vec2FeatureExtractor

model = AutoModel.from_pretrained("m-a-p/MERT-v1-95M", trust_remote_code=True)
processor = Wav2Vec2FeatureExtractor.from_pretrained("m-a-p/MERT-v1-95M", trust_remote_code=True)


def mert_embed(path):
    """Whole-track MERT embedding: chunk into 10s windows, embed each, average."""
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
    return torch.cat(vecs, dim=0).mean(dim=0).numpy()  # (768,)


def librosa_features(path):
    """Extract rhythm/harmonic features: tempo, chroma, onset density."""
    audio, sr = librosa.load(path, sr=22050, mono=True)

    # Tempo (1 number)
    tempo, _ = librosa.beat.beat_track(y=audio, sr=sr)
    tempo_val = float(np.atleast_1d(tempo)[0])
    tempo = np.array([tempo_val / 200.0])

    # Chroma — average pitch-class content (12 numbers)
    chroma = librosa.feature.chroma_cqt(y=audio, sr=sr)
    chroma_mean = chroma.mean(axis=1)  # (12,)

    # Onset density (1 number) — how "busy" the rhythm is
    onset_env = librosa.onset.onset_strength(y=audio, sr=sr)
    onset_density = np.array([float(onset_env.mean())])

    return np.concatenate([tempo, chroma_mean, onset_density])  # (14,)


def full_embed(path):
    """Combine MERT + librosa features into one vector."""
    mert = mert_embed(path)
    extras = librosa_features(path)
    return np.concatenate([mert, extras])  # (782,)


producers = {
    "Drake": ["Drake 1.mp3", "Drake 2.mp3", "Drake 3.mp3", "Drake Commercial Instrumental.mp3"],
    "SZA": ["SZA 1.mp3", "SZA 2.mp3", "SZA 3.mp3", "SZA Commercial Instrumental.mp3"],
    "Ian Dior": ["Ian dior 1.mp3", "Ian dior 2.mp3", "Ian dior 3.mp3", "Ian Dior Commercial Instrumental.mp3"],
    "Chris Brown": ["Chris Brown 1.mp3", "Chris Brown 2.mp3", "Chris Brown Commercial Instrumental.mp3"],
}

fingerprints = {}
for name, paths in producers.items():
    for i, p in enumerate(paths):
        print(f"Embedding {p}...")
        vec = full_embed(p)
        fingerprints[f"{name} (beat {i+1})"] = vec.tolist()

# Reference mean for centering
all_vecs = np.array([v for v in fingerprints.values()])
mean_vec = all_vecs.mean(axis=0).tolist()

output = {
    "fingerprints": fingerprints,
    "mean_vec": mean_vec,
}

with open("producers.json", "w") as f:
    json.dump(output, f)

print(f"Saved {len(fingerprints)} fingerprints + mean vector")