import express from "express";
import cors from "cors";
import http from "node:http";

const app = express();

const PORT = Number(process.env.GATEWAY_PORT || 8080);

const allowedPorts = new Set([
  "3001",
  "3002",
  "3003",
  "3004",
  "3005",
  "3006",
]);

app.use(cors());

app.get("/health", (_req, res) => {
  res.json({
    status: "UP",
    service: "ParikshaHub API Gateway",
  });
});

app.use("/api/:port", (req, res) => {
  const port = req.params.port;

  if (!allowedPorts.has(port)) {
    return res.status(404).json({
      message: "Service not found",
    });
  }

  const headers = { ...req.headers };

  delete headers.connection;

  headers.host = `127.0.0.1:${port}`;

  const proxyRequest = http.request(
    {
      hostname: "127.0.0.1",
      port: Number(port),
      path: req.url,
      method: req.method,
      headers,
      timeout: 30000,
    },
    (proxyResponse) => {
      res.writeHead(
        proxyResponse.statusCode || 502,
        proxyResponse.headers
      );

      proxyResponse.pipe(res);
    }
  );

  proxyRequest.on("timeout", () => {
    proxyRequest.destroy(
      new Error("Backend request timed out")
    );
  });

  proxyRequest.on("error", (error) => {
    console.error(
      `Gateway error for service ${port}:`,
      error.message
    );

    if (!res.headersSent) {
      res.status(502).json({
        message: "Backend service unavailable",
        servicePort: port,
      });
    } else {
      res.end();
    }
  });

  req.pipe(proxyRequest);
});

app.listen(PORT, "127.0.0.1", () => {
  console.log(
    `ParikshaHub API Gateway running on http://127.0.0.1:${PORT}`
  );
});