# AI pictures and videos, and running on several servers

## 1. Pictures and videos for customers

Customers find it under **Brand & Creative Studio**, in **Make a video** and **Make with AI**. Everything is open source, and every
model below allows business use. What is not connected is off, and the screen says so.

| What customers can do | Made by | Licence | Needs |
| --- | --- | --- | --- |
| Videos from own pictures, with words, movement, brand colors and logo | This app with FFmpeg and sharp | FFmpeg: GPL/LGPL, used as a separate program. sharp: Apache-2.0. Font Outfit: OFL | Nothing. Works at once |
| A spoken voice in these videos, in 5 languages | Kokoro-82M with Kokoro-FastAPI | Apache-2.0 | `TTS_BASE_URL`. No graphics card |
| Remove a background | IS-Net with rembg | Apache-2.0 and MIT | `CUTOUT_BASE_URL`. No graphics card |
| Change a picture with words | FLUX.2 klein 4B | Apache-2.0 | `IMAGE_EDIT_BASE_URL`. About 13 GB graphics memory |
| New pictures from words | Z-Image-Turbo | Apache-2.0 | `IMAGE_GEN_BASE_URL`. About 16 GB |
| Video clips of 3 or 5 seconds, also from a picture | Wan 2.2 TI2V 5B | Apache-2.0 | `VIDEO_GEN_BASE_URL`. About 24 GB |
| The program for the last three | vLLM-Omni | Apache-2.0 | |

`deploy/docker-compose.yml` starts the voice and the background remover together with the app.

**Save money:** FLUX.2 klein makes new pictures too. Start only `changes` and give `IMAGE_GEN_BASE_URL` and `IMAGE_EDIT_BASE_URL` the same address.

**Not free for business, although often called "open":** FLUX.2 klein **9B**, FLUX.1 Kontext dev, BRIA RMBG (the default of rembg; the app
always asks for another one), the models of F5-TTS and MusicGen. Fish Speech, HunyuanVideo and LTX have licences of their own with
conditions. Read the licence before you change a model.

**Connect it**

1. Rent or buy a machine with NVIDIA graphics cards. Install Docker and the NVIDIA container toolkit.
2. Start the models: `MEDIA_KEY=<long random text> docker compose -f deploy/media-server.yml up -d`.
   The first start downloads many gigabytes. Only some of them: add `pictures`, `changes` or `videos` at the end.
3. The ports are open on that machine only. Reach them through a private network (set `MEDIA_BIND` to the private address)
   or through a web server with HTTPS. Do not open them to the internet.
4. On the app, set:
   ```
   IMAGE_GEN_BASE_URL="http://10.0.0.5:8091/v1"
   IMAGE_GEN_API_KEY="<MEDIA_KEY>"
   IMAGE_EDIT_BASE_URL="http://10.0.0.5:8093/v1"
   IMAGE_EDIT_API_KEY="<MEDIA_KEY>"
   VIDEO_GEN_BASE_URL="http://10.0.0.5:8092/v1"
   VIDEO_GEN_API_KEY="<MEDIA_KEY>"
   ```
   `…_MODEL` is needed only when one server offers several models.
5. Restart the app. **Ready to launch? → Test AI and payments now** asks every server which model it runs. Then make one picture and one video
   as a customer and look at them.

Any other server with the same addresses works too: `POST /v1/images/generations` for pictures (also Stable Diffusion
C++, LocalAI, SGLang and most hosted services), and `POST /v1/videos`, `GET /v1/videos/{id}`, `GET /v1/videos/{id}/content`
for videos.

**Own videos (uploads):** MP4, MOV or WebM, up to 2 minutes, 200 MB and 4K. FFmpeg turns each one into an MP4 of at most Full HD,
30 pictures a second and 24 MB (longer videos become 720p). HDR becomes normal colors. Details in the file, such as the place where it
was filmed, are removed. The original is not kept. The server that receives the file does the work, one video at a time; if it stops,
customers are asked to upload again. Each server takes up to 8 uploads at once, so keep about 2 GB free in its temporary folder. If you
put another proxy in front, allow request bodies of 200 MB and 30 minutes (nginx: `client_max_body_size 200m`; some hosted
proxies have a lower fixed limit). The Caddy file in `deploy/` has no limit.

**Videos from own pictures:** Full HD (1080 × 1920, 1080 × 1080 or 1920 × 1080), up to 10 scenes and 90 seconds. A video of 12 seconds took about
20 seconds on 4 processor cores. Each app server makes one at a time, with lower priority than the website. `REEL_THREADS` (default 2)
sets how many cores it may use. Without the Dockerfile, install `ffmpeg` and the `fonts-noto` packages yourself. There is no music: customers add it
in Instagram or TikTok, which also have the rights.

**Rules built in**

- AI credits: a new or changed picture 5, a background 1, an AI clip 40 (`MEDIA_CREDITS` in `src/utils/mediaPrompts.ts`), a video from own
  pictures 3, with a voice 5 (`src/utils/reels.ts`). They are charged once, and only
  when the result is there. What is being made holds its credits back. At most 3 at a time, 20 kept videos, 25 MB each.
- If the model server is busy or restarting, the app tries again by itself (3 times). After that the customer is told.
- Pictures go to the library with the label "AI", and carry the open IPTC mark for AI-made pictures inside the file.
  **Videos do not carry such a mark.** Some countries require viewers to be told.
- Plainly unsuitable English words are refused. This is a simple word list: it does not understand sentences or other
  languages. Each request is in the history of the business, with its text. Write in your terms what is not allowed.
- Your cost per picture depends on your machine. The app does not know it and counts it as "unknown".

`VIDEO_GEN_FPS` (default 24) fits Wan 2.2 5B and LTX. Use 16 for Wan 2.1. `MEDIA_PARALLEL` (default 2) is how many steps
each app server works on at once.

## 2. Several app servers

Start as many copies of the app as you like **with the same settings and the same database**, behind one load balancer.
Nothing else is needed: PostgreSQL connects them.

| What | How |
| --- | --- |
| Signed-in people | Sessions are in the database: every copy knows them. No "sticky sessions" needed |
| Live updates | `LISTEN/NOTIFY`. If that connection breaks, it is made again and open windows load their data again |
| Limits per minute | Counted together in the table `rate_counters`, without addresses. If the database does not answer, each copy counts for itself for 10 seconds |
| Publishing posts, emails, visits to competitors, tests, background jobs, AI pictures and videos | Each piece of work is taken by exactly one copy |
| A copy is stopped | It hands over unfinished pictures. If it crashes, another copy takes them after about 6 minutes, and videos sooner |

**All on one machine, as an example:** `deploy/docker-compose.yml` starts the database, two copies and the web server Caddy.

```
SQL_PASSWORD=<password> SITE_ADDRESS=app.example.com docker compose -f deploy/docker-compose.yml up -d --build
```

Several copies on **one** machine use its processors better and allow updates without a break. Only copies on **different**
machines survive the loss of a machine, and then the database must also stand elsewhere, with its own backup.

**Watch out**

- The app needs a direct connection to PostgreSQL. A pooler in "transaction mode" (PgBouncer, port 6543 at Supabase) does
  not support `LISTEN`. `APP_URL/api/health` shows `"liveUpdates":"this server only"` when it does not work.
- Each copy uses up to 11 database connections. PostgreSQL normally allows 100, so up to 8 copies.
- Run `npm run db:setup` once per new version, before the copies start, not in each copy.
- Set `TRUST_PROXY_HOPS` to the number of proxies in front of the app.
- The load balancer must not hold back `/api/events/stream`.

## What was tested, and what was not

- Tested automatically: two real server processes on one real database. News from one reaches windows at the other; a
  removed member is cut off everywhere; a broken connection recovers; one shared limit; five jobs run once each; one server
  is stopped while both make pictures and all pictures arrive, charged once.
- Tested by hand: two copies behind the web server Caddy; one was killed and no request failed.
- Tested automatically: a finished video is checked with FFmpeg itself (size, length, colors, sound).
- Tested by hand with the **real** models, on a normal processor: new pictures (Stable Diffusion XL), changed pictures (FLUX.2 klein 4B, in a
  compressed version), removed backgrounds (rembg with IS-Net) and the voice (Kokoro-82M). The picture models ran in a small test server
  with the same request format.
- **Not tested:** vLLM-Omni, Z-Image and Wan themselves, because they need a graphics card. AI video clips were tested with a stand-in
  that follows the published interface. The files in `deploy/` were checked for correct form, not started. No test with many users at
  once. Voices in other languages than English were not listened to.
