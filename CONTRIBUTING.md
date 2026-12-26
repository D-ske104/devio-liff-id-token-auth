# 開発ガイド

## ローカルの開発サーバーを LINE で開く

`pnpm dev:tunnel` を実行すると、Vite の開発サーバーが cloudflared の [Quick Tunnel](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) で公開されます。公開された URL を LIFF アプリのエンドポイント URL に設定すると、手元のコードを LINE で動かせます。

### 準備

1. cloudflared をインストールします。Cloudflare のアカウントは不要です。

   ```sh
   brew install cloudflared
   ```

2. 依存パッケージをインストールし、`.env` を作ります。

   ```sh
   pnpm install
   cp -n .env.example .env
   ```

3. `.env` の `VITE_LIFF_ID` に、開発用の LIFF ID を設定します。画面から API を呼ぶ場合は、`VITE_REST_URL` と `VITE_GRAPHQL_URL` に、[デプロイ](DEPLOYMENT.md)した API の URL を設定します。

### 手順

1. 開発サーバーとトンネルを起動します。

   ```sh
   pnpm dev:tunnel
   ```

2. 接続が完了すると、次のように URL が表示されます。

   ```text
     エンドポイント URL: https://<ランダムな文字列>.trycloudflare.com
     LIFF URL:           https://miniapp.line.me/<LIFF ID>
   ```

3. [LINE Developers コンソール](https://developers.line.biz/console/)で LINE ミニアプリチャネルの「ウェブアプリ設定」タブを開きます。開発用のエンドポイント URL を控えてから、表示された URL に変更します。
4. 表示された LIFF URL を LINE で開きます。開発用の LINE ミニアプリを開けるのは、チャネルの権限を持つ人だけです。
5. 終わったら Ctrl+C で終了します。デプロイ済みの環境など、別の URL を設定していた場合は、手順 3 で控えた値に戻します。

`src` の変更は、起動したまま画面に反映されます。

### 注意点

エンドポイント URL は、`pnpm dev:tunnel` を起動するたびに変わります。起動し直したら、手順 3 の設定もやり直してください。LINE ミニアプリチャネルでは [LIFF Server API](https://developers.line.biz/ja/reference/liff-server/) を使えないため、この設定は自動化していません。

起動中は、トンネルの URL を知っている人なら誰でも開発サーバーにアクセスできます。使い終わったら終了してください。

配信するファイルは、`index.html`、`src`、`node_modules` に絞っています。それ以外の場所にあるファイルを画面から読み込むと、403 エラーになります。読み込む場所を増やすときは、`tunnel/run.ts` の `fs.allow` に追加してください。追加した場所のファイルも外部から読めるようになるため、秘密情報を含まないことを確認してください。

## IDトークンの検証を確かめる

`pnpm verify` を実行すると、正規のトークンと、偽造や改ざんをしたトークンが両方の API に送られ、期待どおりに許可または拒否されるかが判定されます。[デプロイ](DEPLOYMENT.md)済みの環境と、API の URL を設定した `.env` が必要です。

### 手順

1. [LINE で LIFF アプリを開き](#ローカルの開発サーバーを-line-で開く)、「IDトークンをコピー」を押します。
2. コピーした IDトークンを、リポジトリ直下の `.id-token.local` に保存します。
3. 検証を実行します。

   ```sh
   pnpm verify
   ```

4. 表の `ok` がすべて `true` になっていることを確認します。1 件でも期待と違うと、終了コードが 1 になります。
5. 拒否されたリクエストが Lambda に届いていないことを、ログで確認します。`<ロググループ名>` にはスタックの出力 `RestHandlerLogGroup` と `GraphqlHandlerLogGroup` の値を、`<runId>` には `pnpm verify` の先頭に表示された値を指定します。

   ```sh
   aws logs tail <ロググループ名> --since 10m --filter-pattern '"<runId>"'
   ```

   `caseId` が `<runId>/valid` のログだけが出れば、届いたのは正規のトークンを付けたリクエストだけです。

`.id-token.local` がない場合は、実際の IDトークンが必要なケースを除いて実行されます。

IDトークンの有効期限は、発行から 1 時間です。期限が切れたファイルを残したまま実行すると、`valid` の代わりに `expired` として、期限切れのトークンが拒否されるかが判定されます。

### 注意点

IDトークンには、ユーザー ID や表示名が含まれます。`.id-token.local` は Git の管理対象外ですが、中身をチャットや Issue に貼らないでください。
