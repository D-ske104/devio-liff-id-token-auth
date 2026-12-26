import { useEffect, useState } from "react";
import liff from "@line/liff";
import { type ApiResult, callGraphql, callRest } from "./api";
import "./App.css";

function App() {
  const [idToken, setIdToken] = useState<string | null>(null);
  const [result, setResult] = useState<ApiResult | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    liff
      .init({
        liffId: import.meta.env.VITE_LIFF_ID,
        withLoginOnExternalBrowser: true
      })
      .then(() => {
        const token = liff.getIDToken();
        if (!token) {
          throw new Error("IDトークンがありません。LIFFアプリのScopeでopenidを有効にしてください");
        }
        setIdToken(token);
      })
      .catch((e: unknown) => setError(`${e}`));
  }, []);

  const run = async (call: (idToken: string) => Promise<ApiResult>, token: string) => {
    setResult(null);
    setError("");
    try {
      setResult(await call(token));
    } catch (e) {
      setError(`${e}`);
    }
  };

  return (
    <div className="App">
      <h1>LIFF IDトークンの検証</h1>
      {idToken && (
        <>
          <button onClick={() => run(callRest, idToken)}>REST API を呼ぶ</button>
          <button onClick={() => run(callGraphql, idToken)}>AppSync を呼ぶ</button>
          {/* pnpm verify に渡すため。本番のアプリでは IDトークンを画面から取り出せるようにしない */}
          <button onClick={() => navigator.clipboard.writeText(idToken)}>IDトークンをコピー</button>
        </>
      )}
      {result && <pre>{JSON.stringify(result, null, 2)}</pre>}
      {error && (
        <p>
          <code>{error}</code>
        </p>
      )}
    </div>
  );
}

export default App;
