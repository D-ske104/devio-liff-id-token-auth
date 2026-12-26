import { join } from "node:path";
import { RemovalPolicy } from "aws-cdk-lib";
import {
  AuthorizationType,
  type CfnGraphQLApi,
  Definition,
  type DomainOptions,
  FieldLogLevel,
  GraphqlApi,
} from "aws-cdk-lib/aws-appsync";
import { ManagedPolicy, Role, ServicePrincipal } from "aws-cdk-lib/aws-iam";
import type { IFunction } from "aws-cdk-lib/aws-lambda";
import { LogGroup, RetentionDays } from "aws-cdk-lib/aws-logs";
import { Construct } from "constructs";
import { LINE_ISSUER } from "./line.ts";

interface GraphqlEndpointProps {
  readonly name: string;
  /** この API が受け付ける IDトークンの aud（LINE のチャネル ID） */
  readonly channelId: string;
  readonly handler: IFunction;
  readonly domain?: DomainOptions;
}

export class GraphqlEndpoint extends Construct {
  readonly api: GraphqlApi;
  readonly url: string;

  constructor(scope: Construct, id: string, { name, channelId, handler, domain }: GraphqlEndpointProps) {
    super(scope, id);

    this.api = new GraphqlApi(this, "Api", {
      name,
      definition: Definition.fromFile(join(import.meta.dirname, "schema.graphql")),
      authorizationConfig: {
        defaultAuthorization: {
          authorizationType: AuthorizationType.OIDC,
          openIdConnectConfig: {
            oidcProvider: LINE_ISSUER,
            // 省略すると aud が検証されず、他人のチャネルで発行された IDトークンも通る。
            // 正規表現として扱われるため、部分一致を避けて前後を固定する
            clientId: `^${channelId}$`,
          },
        },
      },
      ...(domain && { domainName: domain }),
    });

    this.enableLogging();

    this.api.addLambdaDataSource("MeDataSource", handler).createResolver("MeResolver", {
      typeName: "Query",
      fieldName: "me",
    });

    this.url = domain ? `https://${domain.domainName}/graphql` : this.api.graphqlUrl;
  }

  /**
   * Security Hub AppSync.2。
   * GraphqlApi の logConfig は保持期間を設定する Lambda も作るため、使わずに L1 で設定する
   */
  private enableLogging(): void {
    const role = new Role(this, "LogsRole", {
      assumedBy: new ServicePrincipal("appsync.amazonaws.com"),
      managedPolicies: [ManagedPolicy.fromAwsManagedPolicyName("service-role/AWSAppSyncPushToCloudWatchLogs")],
    });
    (this.api.node.defaultChild as CfnGraphQLApi).logConfig = {
      cloudWatchLogsRoleArn: role.roleArn,
      fieldLogLevel: FieldLogLevel.ERROR,
      // ヘッダーやレスポンスの中身は記録しない
      excludeVerboseContent: true,
    };
    new LogGroup(this, "Logs", {
      logGroupName: `/aws/appsync/apis/${this.api.apiId}`,
      retention: RetentionDays.ONE_WEEK,
      removalPolicy: RemovalPolicy.DESTROY,
    });
  }
}
