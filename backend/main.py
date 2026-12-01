import html
import json
import os
from datetime import datetime
from typing import Literal

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, Response
from gridfs import GridFSBucket
from bson import ObjectId
from pymongo import MongoClient
from pydantic import BaseModel, Field

load_dotenv()

MONGODB_URI = os.getenv("MONGODB_URI")
if not MONGODB_URI:
    raise RuntimeError("請在 .env 設定 MONGODB_URI")

client = MongoClient(MONGODB_URI, serverSelectionTimeoutMS=10000)
db = client["emogo"]
bucket = GridFSBucket(db)

app = FastAPI(title="EmoGo API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class SentimentInput(BaseModel):
    sentiment: str = Field(min_length=1, max_length=40)
    created_at: datetime


class LocationInput(BaseModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    created_at: datetime


@app.get("/")
def home():
    return {"app": "EmoGo", "export_page": "/export", "api_docs": "/docs"}


@app.get("/health")
def health():
    client.admin.command("ping")
    return {"status": "ok", "database": "connected"}


@app.post("/api/sentiments")
def create_sentiment(item: SentimentInput):
    result = db.sentiments.insert_one(item.model_dump())
    return {"ok": True, "id": str(result.inserted_id)}


@app.post("/api/locations")
def create_location(item: LocationInput):
    result = db.locations.insert_one(item.model_dump())
    return {"ok": True, "id": str(result.inserted_id)}


@app.post("/api/vlogs")
def create_vlog(
    file: UploadFile = File(...),
    created_at: str = Form(...),
):
    try:
        timestamp = datetime.fromisoformat(created_at.replace("Z", "+00:00"))
    except ValueError:
        raise HTTPException(status_code=400, detail="created_at 格式錯誤")

    if not file.filename:
        raise HTTPException(status_code=400, detail="缺少影片檔名")

    video_id = bucket.upload_from_stream(
        file.filename,
        file.file,
        metadata={
            "content_type": file.content_type or "video/mp4",
            "created_at": timestamp.isoformat(),
        },
    )

    db.vlogs.insert_one({
        "file_id": video_id,
        "filename": file.filename,
        "content_type": file.content_type or "video/mp4",
        "created_at": timestamp,
    })

    return {"ok": True, "id": str(video_id)}


@app.get("/api/vlogs/{video_id}/video", name="get_vlog_video")
def get_vlog_video(video_id: str):
    try:
        stream = bucket.open_download_stream(ObjectId(video_id))
        content = stream.read()
        content_type = (stream.metadata or {}).get("content_type", "video/mp4")
        return Response(content=content, media_type=content_type)
    except Exception:
        raise HTTPException(status_code=404, detail="找不到影片")


@app.get("/api/export/{kind}.json")
def download_json(kind: Literal["vlogs", "sentiments", "locations"]):
    documents = list(db[kind].find().sort("created_at", 1))

    rows = []
    for doc in documents:
        if kind == "vlogs":
            rows.append({
                "id": str(doc["_id"]),
                "created_at": doc["created_at"],
                "filename": doc["filename"],
                "video_url": f"/api/vlogs/{doc['file_id']}/video",
            })
        else:
            rows.append({**doc, "id": str(doc.pop("_id"))})

    content = json.dumps(rows, ensure_ascii=False, default=str, indent=2)
    return Response(
        content=content,
        media_type="application/json",
        headers={"Content-Disposition": f"attachment; filename=emogo_{kind}.json"},
    )


@app.get("/export", response_class=HTMLResponse)
def export_page():
    sentiments = list(db.sentiments.find().sort("created_at", 1))
    locations = list(db.locations.find().sort("created_at", 1))
    vlogs = list(db.vlogs.find().sort("created_at", 1))

    def safe(value):
        return html.escape(str(value))

    vlog_rows = "".join(
        "<tr>"
        f"<td>{safe(doc['created_at'])}</td>"
        f"<td>{safe(doc['filename'])}</td>"
        f"<td><a href='/api/vlogs/{doc['file_id']}/video'>播放／下載</a></td>"
        "</tr>"
        for doc in vlogs
    ) or "<tr><td colspan='3'>目前沒有資料</td></tr>"

    sentiment_rows = "".join(
        f"<tr><td>{safe(doc['created_at'])}</td><td>{safe(doc['sentiment'])}</td></tr>"
        for doc in sentiments
    ) or "<tr><td colspan='2'>目前沒有資料</td></tr>"

    location_rows = "".join(
        "<tr>"
        f"<td>{safe(doc['created_at'])}</td>"
        f"<td>{safe(doc['latitude'])}</td>"
        f"<td>{safe(doc['longitude'])}</td>"
        "</tr>"
        for doc in locations
    ) or "<tr><td colspan='3'>目前沒有資料</td></tr>"

    return f"""
    <!doctype html>
    <html lang="zh-Hant">
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <title>EmoGo 資料匯出</title>
      <style>
        body {{ font-family: sans-serif; max-width: 900px; margin: 32px auto; padding: 0 16px; color: #24352e; }}
        table {{ border-collapse: collapse; width: 100%; margin: 12px 0 24px; }}
        th, td {{ border: 1px solid #ddd; padding: 9px; text-align: left; }}
        th {{ background: #edf3ee; }}
        a {{ color: #35694d; }}
      </style>
    </head>
    <body>
      <h1>EmoGo 資料匯出</h1>
      <p>情緒：{len(sentiments)} 筆　
         GPS：{len(locations)} 筆　
         Vlog：{len(vlogs)} 筆</p>

      <h2>Vlogs</h2>
      <p><a href="/api/export/vlogs.json">下載 Vlog 資料 JSON</a></p>
      <table><tr><th>時間</th><th>檔名</th><th>影片</th></tr>{vlog_rows}</table>

      <h2>Sentiments</h2>
      <p><a href="/api/export/sentiments.json">下載情緒資料 JSON</a></p>
      <table><tr><th>時間</th><th>情緒</th></tr>{sentiment_rows}</table>

      <h2>GPS coordinates</h2>
      <p><a href="/api/export/locations.json">下載 GPS 資料 JSON</a></p>
      <table><tr><th>時間</th><th>緯度</th><th>經度</th></tr>{location_rows}</table>
    </body>
    </html>
    """
