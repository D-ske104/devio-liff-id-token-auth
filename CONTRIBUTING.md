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

3. `.env` の `VITE_LIFF_ID` に、開発用の LIFF ID を設定します。画面から API を呼ぶ場合は、`VITE_REST_URL` と `VITE_GRAPHQL_URL` も設定します。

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
