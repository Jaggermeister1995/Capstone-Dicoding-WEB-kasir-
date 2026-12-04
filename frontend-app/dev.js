import { spawn } from "node:child_process";

const commands = [
  [process.execPath, ["api-server.js"]],
  [process.execPath, ["node_modules/vite/bin/vite.js", "--host", "0.0.0.0"]],
];
const children = commands.map(([command, args]) => spawn(command, args, { stdio: "inherit" }));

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
