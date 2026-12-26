# デプロイ手順

## AWS にデプロイする

IDトークンを検証する REST API と AppSync を、CDK のスタック `LiffIdTokenAuth` として東京リージョンに作ります。

### 準備

1. 次の 3 つを用意します。

   - `openid` スコープを有効にした LIFF アプリ（LINE ミニアプリを含む）
   - Route 53 のパブリックホストゾーン
   - `liff-id-token-graphql.<ホストゾーン名>` を対象に含む、us-east-1 の ACM 証明書（ワイルドカード証明書でも可）

   AppSync の独自ドメインには、us-east-1 の証明書しか使えません。REST API 用の証明書は、デプロイ時に作られます。

2. 依存パッケージをインストールし、`.env` を作ります。

   ```sh
   pnpm install
   cp -n .env.example .env
   ```

3. `.env` に次の値を設定します。

   | 変数 | 値 |
   | --- | --- |
   | `VITE_LIFF_ID` | LIFF アプリの ID |
   | `LINE_CHANNEL_ID` | LIFF アプリを追加したチャネルの ID |
   | `HOSTED_ZONE_ID` | ホストゾーンの ID |
   | `HOSTED_ZONE_NAME` | ホストゾーンの名前（末尾のドットは不要） |
   | `GRAPHQL_CERTIFICATE_ARN` | us-east-1 の証明書の ARN |

4. デプロイ先のアカウントの認証情報を設定し、リージョンを `ap-northeast-1` にします。
5. CDK を初めて使うアカウントでは、ブートストラップを実行します。

   ```sh
   pnpm cdk bootstrap
   ```

### 手順

1. デプロイ済みの環境との差分を確認します。

   ```sh
   pnpm cdk diff
   ```

   `JwtConfiguration` について `Additional properties are not allowed` という警告が出ますが、デプロイには影響しません。CDK 2.279.0 に同梱されている検証用のスキーマが、このプロパティに対応していないためです。

2. デプロイします。独自ドメインの設定に時間がかかるため、初回は 15 分ほどかかります。

   ```sh
   pnpm cdk deploy
   ```

3. 出力された URL を `.env` に転記します。

   | スタックの出力 | 変数 |
   | --- | --- |
   | `RestUrl` | `VITE_REST_URL` |
   | `GraphqlUrl` | `VITE_GRAPHQL_URL` |
   | `OtherChannelRestUrl` | `OTHER_CHANNEL_REST_URL` |
   | `OtherChannelGraphqlUrl` | `OTHER_CHANNEL_GRAPHQL_URL` |

4. 不正なトークンが拒否されることを、[IDトークンの検証を確かめる](CONTRIBUTING.md#idトークンの検証を確かめる)の手順で確認します。

### 注意点

デプロイすると、API Gateway が CloudWatch Logs への出力に使うロールが、新しいロールに置き換わります。これはリージョン内のすべての REST API で共有される設定です。ほかの REST API があるアカウントでは、API Gateway コンソールの「設定」で現在のロールを確認してからデプロイしてください。

AWS WAF は、リクエストがなくても課金されます。2027 年 1 月 31 日までは月 6 USD ほどです。2 月 1 日からは[料金体系が変わり](https://aws.amazon.com/waf/pricing/)、WAF を関連付けた 3 つのリソースに対して月 22 USD ほどになります。使い終わったら、[スタックを削除](#aws-のリソースを削除する)してください。

デプロイが終わるまで、独自ドメインの URL にはアクセスしないでください。DNS レコードができる前にアクセスすると、「存在しない」という結果が手元にキャッシュされ、デプロイが終わっても最大 15 分ほど接続できません。

## AWS のリソースを削除する

1. スタックの削除保護を解除します。

   ```sh
   aws cloudformation update-termination-protection --stack-name LiffIdTokenAuth --no-enable-termination-protection
   ```

2. スタックを削除します。

   ```sh
   pnpm cdk destroy
   ```

API Gateway のログ出力に使うロールは、ほかの REST API が使っている可能性があるため、スタックを削除しても残ります。このロールを消す場合は、先に API Gateway コンソールの「設定」で別のロールに変更するか、指定を外してください。ロールだけを消すと、設定が存在しないロールを指したままになり、実行ログが出力されなくなります。

証明書の検証に使った CNAME レコード（名前が `_` で始まるもの）がホストゾーンに残っている場合は、手動で削除します。
