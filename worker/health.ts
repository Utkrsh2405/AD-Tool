import http from "node:http";
import { getQueue, QUEUE_NAMES } from "@/server/queues";

export function startHealthServer(): http.Server {
  const port = Number(process.env.WORKER_HEALTH_PORT ?? 4001);
  const server = http.createServer(async (_req, res) => {
    try {
      const out: Record<string, unknown> = {};
      for (const name of Object.values(QUEUE_NAMES)) {
        out[name] = await getQueue(name).getJobCounts("waiting", "active", "delayed", "failed", "completed");
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, queues: out }));
    } catch (e) {
      res.writeHead(503, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: (e as Error).message }));
    }
  });
  server.listen(port, () => console.log(`[worker] health on :${port}`));
  return server;
}
