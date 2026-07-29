import librosa
import torch
from transformers import ClapModel, ClapProcessor

model = ClapModel.from_pretrained("laion/clap-htsat-unfused")
processor = ClapProcessor.from_pretrained("laion/clap-htsat-unfused")

def embed(path):
    audio, sr = librosa.load(path, sr=48000, duration=10)
    inputs = processor(audio=audio, sampling_rate=48000, return_tensors="pt")
    with torch.no_grad():
        embedding = model.get_audio_features(**inputs)
    return embedding.pooler_output

artist = embed("test.mp3")

producers = {
    "Producer A": ["test2.mp3", "test.mp3"],
    "Producer B": ["test.mp3"],
}

results = {}
for name, paths in producers.items():
    vecs = [embed(p) for p in paths]
    producer_vec = torch.mean(torch.stack(vecs), dim=0)
    score = torch.nn.functional.cosine_similarity(artist, producer_vec)
    results[name] = score.item()
ranked = sorted(results.items(), key=lambda x: x[1], reverse=True)

print("Matches for the artist, best first:")
for name, score in ranked:
    print(f"{name}: {score:.3f}")