/**
 * Vite の開発サーバーを cloudflared の Quick Tunnel で公開し、LIFF URL から開けるようにする。
 *
 * Quick Tunnel のホスト名は起動のたびに変わる。LINE ミニアプリチャネルではエンドポイント URL を API から
 * 変更できない（LIFF Server API が 403 を返す）ため、表示した URL を LINE Developers コンソールで設定する。
 */
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { createServer } from "vite";

const liffId = process.env.VITE_LIFF_ID;
if (!liffId) throw new Error("VITE_LIFF_ID を .env に設定してください");

const server = await createServer({
  server: {
    allowedHosts: [".trycloudflare.com"],
    // URL を知っていれば誰でも読めるため、アプリが使うファイルに絞る。
    // 既定ではリポジトリ全体が対象になり、.id-token.local や cdk.out も配信される
    fs: { allow: ["index.html", "src", "node_modules"] },
  },
});
await server.listen();

const cloudflared = spawn(
  "cloudflared",
  ["tunnel", "--no-autoupdate", "--url", new URL(server.resolvedUrls!.local[0]!).origin],
  { stdio: ["ignore", "ignore", "pipe"] },
);
// シグナルによる既定の終了では exit イベントが起きず、cloudflared が残るため、明示的に終了する
for (const signal of ["SIGINT", "SIGHUP"]) process.once(signal, () => process.exit());
process.once("exit", () => cloudflared.kill());

const recentLogs: string[] = [];
let tunnelUrl: string | undefined;
let connected = false;

createInterface({ input: cloudflared.stderr }).on("line", (line) => {
  recentLogs.push(line);
  recentLogs.splice(0, recentLogs.length - 20);
  // 発行に失敗したときのログには、発行元の api.trycloudflare.com が出る
  tunnelUrl ??= line.match(/https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/)?.[0];

  if (!connected && tunnelUrl && line.includes("Registered tunnel connection")) {
    connected = true;
    console.log(`
  エンドポイント URL: ${tunnelUrl}
  LIFF URL:           https://miniapp.line.me/${liffId}

LINE Developers コンソールの「ウェブアプリ設定」で、この LIFF ID のエンドポイント URL を上の URL に変更してください。
Ctrl+C で終了します`);
  }
});

cloudflared.once("error", (cause) => {
  throw new Error("cloudflared を起動できません", { cause });
});
cloudflared.once("close", () => {
  console.error(`cloudflared が終了しました\n${recentLogs.join("\n")}`);
  process.exit(1);
});
