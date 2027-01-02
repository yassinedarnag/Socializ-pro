# MULTIVERSE ADVANCE

A marketing workspace for small businesses (leads, posts, landing pages, email, reviews, results), with an owner console
to run it: customers, plans, messages and company tools.

React 19 and Vite in the browser, Express and Drizzle on the server, PostgreSQL with pgvector for the data.

## Start it

You need Node 22, [Bun](https://bun.sh) for the packages, and an empty PostgreSQL database with the `vector` extension.

```sh
bun install
cp .env.example .env     # fill in the SQL_ lines and OWNER_SETUP_TOKEN
npm run db:setup         # creates the tables
npm run dev              # http://localhost:3000
```

Open `http://localhost:3000/?setup=owner` once to create the owner account with your setup token.

## Check it

```sh
npm run lint && npm test
SQL_DB_NAME=app_test npm run test:integration   # an extra, empty database with "test" in its name
```

## Read more

- [What works and what does not](docs/FEATURE_STATUS.md)
- [Go live, step by step](docs/GO_LIVE.md) and the [launch checklist](docs/LAUNCH_CHECKLIST.md)
- [Architecture](docs/ARCHITECTURE_AND_SELF_HOSTING.md) and the [plan of the customer platform](docs/GROWTH_PLATFORM_PLAN.md)
- [AI pictures and videos, and running on several servers](docs/SCALING.md)
- [Facts for your lawyer](docs/LEGAL_FACTS.md)
