import { createServer } from "node:http";
import { readFile, rename, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const port = Number(process.env.API_PORT || 3001);
const storePath = resolve("data/shared-store.json");
let state = { productsInitialized: false, transactionsInitialized: false, sharedInitialized: false, products: [], transactions: [], shared: {} };
let writeQueue = Promise.resolve();

try {
  state = { ...state, ...JSON.parse(await readFile(storePath, "utf8")) };
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
state.shared ||= {};

function canShareKey(key) {
  return typeof key === "string" && key.startsWith("webkasir_") && !["webkasir_session", "webkasir_email"].includes(key);
}

function updateSharedValue(key, value) {
  state.shared[key] = value;
  if (key === "webkasir_products") {
    try {
      const products = JSON.parse(value);
      if (Array.isArray(products)) {
        state.products = products;
        state.productsInitialized = true;
      }
    } catch (error) {}
  }
  if (key === "webkasir_transactions") {
    try {
      const transactions = JSON.parse(value);
      if (Array.isArray(transactions)) {
        state.transactions = transactions;
        state.transactionsInitialized = true;
      }
    } catch (error) {}
  }
}

function send(response, status, body) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(body));
}

async function readBody(request) {
  let raw = "";
  for await (const chunk of request) {
    raw += chunk;
    if (raw.length > 8_000_000) throw new Error("Ukuran data terlalu besar.");
  }
  return JSON.parse(raw || "{}");
}

function persist() {
  writeQueue = writeQueue.then(async () => {
    const temporaryPath = `${storePath}.tmp`;
    const { mkdir } = await import("node:fs/promises");
    await mkdir(resolve("data"), { recursive: true });
    await writeFile(temporaryPath, JSON.stringify(state, null, 2), "utf8");
    await rename(temporaryPath, storePath);
  });
  return writeQueue;
}

const server = createServer(async (request, response) => {
  if (request.method === "OPTIONS") {
    response.writeHead(204, { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, PUT, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type" });
    return response.end();
  }
  response.setHeader("Access-Control-Allow-Origin", "*");
  const path = new URL(request.url, `http://${request.headers.host}`).pathname;

  try {
    if (request.method === "GET" && path === "/api/state") {
      return send(response, 200, state);
    }
    if (request.method === "PUT" && path === "/api/shared/bootstrap") {
      const body = await readBody(request);
      if (state.sharedInitialized) return send(response, 409, { error: "Data bersama sudah diinisialisasi." });
      if (!body.shared || typeof body.shared !== "object" || Array.isArray(body.shared)) return send(response, 400, { error: "Data bersama tidak valid." });
      for (const [key, value] of Object.entries(body.shared)) {
        if (canShareKey(key) && typeof value === "string") updateSharedValue(key, value);
      }
      if (state.productsInitialized) state.shared.webkasir_products = JSON.stringify(state.products);
      state.shared.webkasir_transactions = JSON.stringify(state.transactions || []);
      state.transactionsInitialized = true;
      state.sharedInitialized = true;
      await persist();
      return send(response, 200, state);
    }
    if (request.method === "PUT" && path === "/api/shared") {
      const body = await readBody(request);
      if (!canShareKey(body.key) || typeof body.value !== "string") return send(response, 400, { error: "Kunci data tidak valid." });
      updateSharedValue(body.key, body.value);
      state.sharedInitialized = true;
      await persist();
      return send(response, 200, { ok: true });
    }
    if (request.method === "DELETE" && path === "/api/shared") {
      const body = await readBody(request);
      if (!canShareKey(body.key)) return send(response, 400, { error: "Kunci data tidak valid." });
      delete state.shared[body.key];
      if (body.key === "webkasir_products") { state.products = []; state.productsInitialized = true; }
      if (body.key === "webkasir_transactions") { state.transactions = []; state.transactionsInitialized = true; }
      state.sharedInitialized = true;
      await persist();
      return send(response, 200, { ok: true });
    }
    if (request.method === "DELETE" && path === "/api/transactions") {
      state.transactions = [];
      state.transactionsInitialized = true;
      state.shared.webkasir_transactions = "[]";
      state.sharedInitialized = true;
      await persist();
      return send(response, 200, { transactions: [] });
    }
    if (request.method === "PUT" && path === "/api/products") {
      const body = await readBody(request);
      if (!Array.isArray(body.products)) return send(response, 400, { error: "Daftar produk tidak valid." });
      state.products = body.products;
      state.productsInitialized = true;
      state.shared.webkasir_products = JSON.stringify(state.products);
      state.sharedInitialized = true;
      await persist();
      return send(response, 200, { products: state.products });
    }
    if (request.method === "PUT" && path === "/api/transactions/bootstrap") {
      const body = await readBody(request);
      if (state.transactionsInitialized) return send(response, 409, { error: "Riwayat transaksi sudah tersimpan di server." });
      if (!Array.isArray(body.transactions)) return send(response, 400, { error: "Riwayat transaksi tidak valid." });
      state.transactions = body.transactions;
      state.transactionsInitialized = true;
      state.shared.webkasir_transactions = JSON.stringify(state.transactions);
      state.sharedInitialized = true;
      await persist();
      return send(response, 200, { transactions: state.transactions });
    }
    if (request.method === "POST" && path === "/api/transactions") {
      const transaction = await readBody(request);
      if (!Array.isArray(transaction.items) || !Number.isFinite(Number(transaction.total))) {
        return send(response, 400, { error: "Data pesanan tidak valid." });
      }
      const existing = transaction.clientRequestId && state.transactions.find((item) => item.clientRequestId === transaction.clientRequestId);
      if (existing) return send(response, 200, { ok: true });
      const latest = state.transactions.reduce((max, item) => Math.max(max, Number(String(item.id).replace("TRX-", "")) || 0), 0);
      transaction.id = `TRX-${String(latest + 1).padStart(4, "0")}`;
      state.transactions.push(transaction);
      state.transactionsInitialized = true;
      state.shared.webkasir_transactions = JSON.stringify(state.transactions);
      state.sharedInitialized = true;
      await persist();
      return send(response, 201, { transaction });
    }
    return send(response, 404, { error: "Endpoint tidak ditemukan." });
  } catch (error) {
    console.error("API error:", error);
    return send(response, 500, { error: error.message || "Terjadi kesalahan server." });
  }
});

server.listen(port, "0.0.0.0", () => {
  console.log(`API Web Kasir berjalan di http://0.0.0.0:${port}`);
});
