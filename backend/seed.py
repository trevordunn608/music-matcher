import json
import librosa, torch
from transformers import ClapModel, ClapProcessor

model = ClapModel.from_pretrained("laion/clap-htsat-unfused")
processor = ClapProcessor.from_pretrained("laion/clap-htsat-unfused")

def embed(path):
    audio, sr = librosa.load(path, sr=48000, duration=20)
    inputs = processor(audio=audio, sampling_rate=48000, return_tensors="pt")
    with torch.no_grad():
        embedding = model.get_audio_features(**inputs)
    return embedding.pooler_output

producers = {
    "Drake": ["Drake 1.mp3", "Drake 2.mp3", "Drake 3.mp3"],
    "SZA": ["SZA 1.mp3", "SZA 2.mp3", "SZA 3.mp3"],
    "Ian Dior": ["Ian dior 1.mp3", "Ian dior 2.mp3", "Ian dior 3.mp3",],
    "Chris Brown": ["Chris Brown 1.mp3", "Chris Brown 2.mp3",],
    "John Summit": ["John summit 1.mp3", "John summit 2.mp3", "John summit 3.mp3"],

}

fingerprints = {}
for name, paths in producers.items():
    for i, p in enumerate(paths):
        vec = embed(p)
        fingerprints[f"{name} (beat {i+1})"] = vec.flatten().tolist()

with open("producers.json", "w") as f:
    json.dump(fingerprints, f)

print(f"Saved {len(fingerprints)} fingerprints")