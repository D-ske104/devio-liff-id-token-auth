/**
 * REST API と AppSync に正規のトークンと不正なトークンを送り、期待どおりに許可・拒否されるかを確かめる。
 *
 * .id-token.local に LIFF アプリで取得した IDトークンを置くと、実トークンが必要なケースも実行する。
 * ない場合は、偽造トークンのケースだけを実行する。
 */
import {
  createHmac,
  createPublicKey,
  generateKeyPairSync,
  randomUUID,
  sign,
  type webcrypto,
} from "node:crypto";
import { existsSync, readFileSync } from "node:fs";

const TOKEN_FILE = ".id-token.local";
const LINE_ISSUER = "https://access.line.me";
const LINE_JWKS_URL = "https://api.line.me/oauth2/v2.1/certs";

type Json = Record<string, unknown>;

interface Case {
  readonly id: string;
  readonly description: string;
  readonly token?: string;
  readonly expected: "allow" | "deny";
  /** 別のチャネル ID だけを許可した API に送る */
  readonly toOtherChannel?: boolean;
}

interface Result {
  readonly status: number;
  readonly detail: string;
}

const env = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} を .env に設定してください`);
  return value;
};

const encode = (value: Json): string => Buffer.from(JSON.stringify(value)).toString("base64url");
const decode = (part: string): Json => JSON.parse(Buffer.from(part, "base64url").toString("utf8"));

/** 攻撃者が自分で用意した鍵。LINE の JWKS には載っていない */
const attackerKey = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;

const signWithAttackerKey = (header: Json, payload: Json): string => {
  const input = `${encode(header)}.${encode(payload)}`;
  const signature = sign("sha256", Buffer.from(input), { key: attackerKey, dsaEncoding: "ieee-p1363" });
  return `${input}.${signature.toString("base64url")}`;
};

async function buildCases(realToken: string | undefined): Promise<Case[]> {
  const { keys } = (await (await fetch(LINE_JWKS_URL)).json()) as {
    keys: (webcrypto.JsonWebKey & { kid: string })[];
  };

  const now = Math.floor(Date.now() / 1000);
  const [headerPart, payloadPart, signaturePart] = realToken?.split(".") ?? [];
  const header: Json = headerPart ? decode(headerPart) : { typ: "JWT", alg: "ES256", kid: keys[0]?.kid };
  const realPayload = payloadPart ? decode(payloadPart) : undefined;
  // 偽造トークンは署名以外の理由で拒否されないように、期限内にそろえる
  const payload: Json = {
    iss: LINE_ISSUER,
    sub: "U00000000000000000000000000000000",
    aud: env("LINE_CHANNEL_ID"),
    ...realPayload,
    iat: now,
    exp: now + 3600,
  };

  const lineKey = keys.find(({ kid }) => kid === header.kid);
  if (!lineKey) throw new Error("トークンの kid が LINE の JWKS にありません");
  const linePublicKeyPem = createPublicKey({ key: lineKey, format: "jwk" }).export({ type: "spki", format: "pem" });

  const hs256Input = `${encode({ ...header, alg: "HS256" })}.${encode(payload)}`;

  const cases: Case[] = [
    { id: "no-token", description: "トークンなし", expected: "deny" },
    { id: "malformed", description: "JWT ではない文字列", token: "not-a-jwt", expected: "deny" },
    {
      id: "forged-signature",
      description: "LINE の kid を名乗り、別の鍵で署名",
      token: signWithAttackerKey(header, payload),
      expected: "deny",
    },
    {
      id: "alg-none",
      description: "alg を none にして署名を外す",
      token: `${encode({ ...header, alg: "none" })}.${encode(payload)}.`,
      expected: "deny",
    },
    {
      id: "alg-hs256",
      description: "LINE の公開鍵を共通鍵とみなして HS256 で署名",
      token: `${hs256Input}.${createHmac("sha256", linePublicKeyPem).update(hs256Input).digest("base64url")}`,
      expected: "deny",
    },
    {
      id: "unknown-issuer",
      description: "iss が LINE 以外",
      token: signWithAttackerKey(header, { ...payload, iss: "https://issuer.example.com" }),
      expected: "deny",
    },
  ];
  if (!realToken || !realPayload) return cases;

  const expired = Number(realPayload.exp) < now;
  return [
    {
      id: expired ? "expired" : "valid",
      description: expired ? "期限切れの正規トークン" : "正規トークン",
      token: realToken,
      expected: expired ? "deny" : "allow",
    },
    ...cases,
    {
      id: "tampered-payload",
      description: "正規トークンの sub だけを書き換え",
      token: `${headerPart}.${encode({ ...realPayload, sub: "U00000000000000000000000000000000" })}.${signaturePart}`,
      expected: "deny",
    },
    {
      id: "other-channel",
      description: "正規トークンを、別チャネル用の API に送信",
      token: realToken,
      expected: "deny",
      toOtherChannel: true,
    },
  ];
}

const requestHeaders = (caseId: string, token: string | undefined): Record<string, string> => ({
  // Lambda のログに出し、拒否したリクエストが届いていないことを確かめるために使う
  "x-case-id": caseId,
  ...(token && { Authorization: `Bearer ${token}` }),
});

async function callRest(url: string, caseId: string, token?: string): Promise<Result> {
  const response = await fetch(url, { headers: requestHeaders(caseId, token) });
  const reason =
    response.headers.get("www-authenticate") ?? response.headers.get("x-amzn-remapped-www-authenticate");
  const { message } = (await response.json()) as { message?: string };
  return { status: response.status, detail: [message, reason].filter(Boolean).join(" / ") };
}

async function callGraphql(url: string, caseId: string, token?: string): Promise<Result> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...requestHeaders(caseId, token) },
    body: JSON.stringify({ query: "query { me { sub name } }" }),
  });
  const { errors } = (await response.json()) as { errors?: { errorType?: string; message: string }[] };
  return {
    status: response.status,
    detail: errors?.map(({ errorType, message }) => `${errorType}: ${message}`).join(", ") ?? "",
  };
}

const isExpected = (expected: Case["expected"], { status, detail }: Result): boolean =>
  // GraphQL は 200 でもエラーを返すことがあるため、許可の判定ではエラーがないことも見る
  expected === "allow" ? status === 200 && detail === "" : status === 401;

const realToken = existsSync(TOKEN_FILE) ? readFileSync(TOKEN_FILE, "utf8").trim() : undefined;
if (!realToken) console.warn(`${TOKEN_FILE} がないため、実トークンが必要なケースは実行しません\n`);

const targets = [
  { name: "REST", call: callRest, url: env("VITE_REST_URL"), otherUrl: env("OTHER_CHANNEL_REST_URL") },
  { name: "AppSync", call: callGraphql, url: env("VITE_GRAPHQL_URL"), otherUrl: env("OTHER_CHANNEL_GRAPHQL_URL") },
];

const runId = randomUUID().slice(0, 8);
const rows = [];
for (const { id, description, token, expected, toOtherChannel } of await buildCases(realToken)) {
  for (const { name, call, url, otherUrl } of targets) {
    const result = await call(toOtherChannel ? otherUrl : url, `${runId}/${id}`, token);
    rows.push({ id, description, api: name, expected, ...result, ok: isExpected(expected, result) });
  }
}

console.log(`runId: ${runId}`);
console.table(rows);
if (rows.some(({ ok }) => !ok)) process.exitCode = 1;
