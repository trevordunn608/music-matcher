import os, shutil, json
import librosa, torch
from fastapi import FastAPI, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from transformers import ClapModel, ClapProcessor


app = FastAPI()
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_methods=["*"],
    allow_headers=["*"],
)

model = ClapModel.from_pretrained("laion/clap-htsat-unfused")
processor = ClapProcessor.from_pretrained("laion/clap-htsat-unfused")

with open("producers.json") as f:
    producer_fingerprints = json.load(f)

producer_vectors = {
    name: torch.tensor(vec) for name, vec in producer_fingerprints.items()
}

def embed(path):
    audio, sr = librosa.load(path, sr=48000, duration=20)
    inputs = processor(audio=audio, sampling_rate=48000, return_tensors="pt")
    with torch.no_grad():
        embedding = model.get_audio_features(**inputs)
    return embedding.pooler_output

@app.get("/health")
def health():
    return {"status": "ok"}

@app.post("/match")
async def match(file: UploadFile):
    os.makedirs("uploads", exist_ok=True)
    path = os.path.join("uploads", file.filename)
    with open(path, "wb") as f:
        shutil.copyfileobj(file.file, f)

    artist = embed(path)
    print("artist shape:", artist.shape)

    results = {}
    for name, producer_vec in producer_vectors.items():
        score = torch.nn.functional.cosine_similarity(
            artist.flatten(), producer_vec.flatten(), dim=0)
        producer = name.split(" (beat")[0]
        score_value = round(score.item(), 3)
        if producer not in results or score_value > results[producer]:
            results[producer] = score_value

    ranked = sorted(results.items(), key=lambda x: x[1], reverse=True)
    return {"matches": [{"producer": n, "score": s} for n, s in ranked]}