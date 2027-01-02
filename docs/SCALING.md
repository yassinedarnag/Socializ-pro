# AI pictures and videos, and running on several servers

## 1. AI pictures and videos for customers

Customers find it under **Brand & Creative Studio → Make with AI**. It is off, and says so, until you connect a server that
runs the models. Everything below is open source.

| For | Model (default here) | Licence | Graphics memory, roughly |
| --- | --- | --- | --- |
| Pictures | Z-Image-Turbo | Apache-2.0 | 16 GB |
| Videos of 3 or 5 seconds, also from a picture | Wan 2.2 TI2V 5B | Apache-2.0 | 24 GB |
| The program that runs them | vLLM-Omni | Apache-2.0 | |

Check the licence on the model's page before you choose another one: some "open" models do not allow paid use.

**Connect it**

1. Rent or buy a machine with NVIDIA graphics cards. Install Docker and the NVIDIA container toolkit.
2. Start the models: `MEDIA_KEY=<long random text> docker compose -f deploy/media-server.yml up -d`.
   The first start downloads many gigabytes. Only pictures: add the word `pictures` at the end.
3. The ports are open on that machine only. Reach them through a private network (set `MEDIA_BIND` to the private address)
   or through a web server with HTTPS. Do not open them to the internet.
4. On the app, set:
   ```
   IMAGE_GEN_BASE_URL="http://10.0.0.5:8091/v1"
   IMAGE_GEN_API_KEY="<MEDIA_KEY>"
   VIDEO_GEN_BASE_URL="http://10.0.0.5:8092/v1"
   VIDEO_GEN_API_KEY="<MEDIA_KEY>"
   ```
   `…_MODEL` is needed only when one server offers several models.
5. Restart the app. **Ready to launch? → Test AI and payments now** asks both servers which model they run. Then make one picture and one video
   as a customer and look at them.

Any other server with the same addresses works too: `POST /v1/images/generations` for pictures (also Stable Diffusion
C++, LocalAI, SGLang and most hosted services), and `POST /v1/videos`, `GET /v1/videos/{id}`, `GET /v1/videos/{id}/content`
for videos.

**Rules built in**

- A picture costs 5 AI credits, a video 40 (`MEDIA_CREDITS` in `src/utils/mediaPrompts.ts`). They are charged once, and only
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
- Tested by hand: a real open model (Stable Diffusion XL) on a normal processor, through the same kind of request, from the
  customer's screen to the finished picture in the library.
- **Not tested:** vLLM-Omni, Z-Image and Wan themselves, because they need a graphics card. Videos were tested with a stand-in
  that follows the published interface. The two files in `deploy/` were checked for correct form, not started. No test with
  many users at once.
