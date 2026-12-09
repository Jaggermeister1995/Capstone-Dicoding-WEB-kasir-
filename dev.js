import { spawn } from "node:child_process";

const commands = [
  [process.execPath, ["api-server.js"]],
  [process.execPath, ["node_modules/vite/bin/vite.js", "--host", "0.0.0.0"]],
];
const useHttps = process.argv.includes("--https");
const children = commands.map(([command, args]) => spawn(command, args, {
  stdio: "inherit",
  env: { ...process.env, WEB_KASIR_HTTPS: useHttps ? "1" : "0" },
}));

function stop() {
  for (const child of children) child.kill("SIGTERM");
}

process.on("SIGINT", stop);
process.on("SIGTERM", stop);
for (const child of children) {
  child.on("exit", (code) => {
    if (code && code !== 0) process.exitCode = code;
  });
}
