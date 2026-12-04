import express from "express";
import { Effect } from "effect";
import { resolve } from "node:path";

const app = express();
const health = Effect.succeed({ status: "ok" });

app.get("/api/health", (_req, res) => {
  res.json(Effect.runSync(health));
});
app.use(express.static(resolve("apps/frontend/dist")));

const port = Number(process.env.PORT ?? 3000);
app.listen(port, () => console.log(`Listening on port ${port}`));
