import { RemovalPolicy } from "aws-cdk-lib";
import {
  type AuthorizationType,
  CfnAuthorizer,
  CfnClientCertificate,
  Cors,
  EndpointAccessMode,
  EndpointType,
  type IResource,
  LambdaIntegration,
  MethodLoggingLevel,
  ResponseType,
  RestApi,
  SecurityPolicy,
} from "aws-cdk-lib/aws-apigateway";
import { Certificate, CertificateValidation } from "aws-cdk-lib/aws-certificatemanager";
import type { IFunction } from "aws-cdk-lib/aws-lambda";
import { LogGroup, RetentionDays } from "aws-cdk-lib/aws-logs";
import { ARecord, type IHostedZone, RecordTarget } from "aws-cdk-lib/aws-route53";
import { ApiGateway } from "aws-cdk-lib/aws-route53-targets";
import { Construct } from "constructs";
import { LINE_ISSUER } from "./line.ts";

const STAGE_NAME = "poc";

interface RestEndpointProps {
  /** /me が受け付ける IDトークンの aud（LINE のチャネル ID） */
  readonly channelId: string;
  /** /other-channel/me が受け付ける IDトークンの aud */
  readonly otherChannelId: string;
  readonly handler: IFunction;
  readonly domainName: string;
  readonly hostedZone: IHostedZone;
}

export class RestEndpoint extends Construct {
  readonly url: string;
  readonly otherChannelUrl: string;
  readonly stageArn: string;

  private readonly api: RestApi;
  private readonly handler: IFunction;

  constructor(scope: Construct, id: string, props: RestEndpointProps) {
    super(scope, id);
    const { channelId, otherChannelId, handler, domainName, hostedZone } = props;
    this.handler = handler;

    this.api = new RestApi(this, "Api", {
      restApiName: "liff-id-token-auth",
      endpointTypes: [EndpointType.REGIONAL],
      // 独自ドメインだけで受け付ける
      disableExecuteApiEndpoint: true,
      domainName: {
        domainName,
        certificate: new Certificate(this, "Certificate", {
          domainName,
          validation: CertificateValidation.fromDns(hostedZone),
        }),
        endpointType: EndpointType.REGIONAL,
        // Security Hub APIGateway.11。TLS_1_2 は推奨ポリシーに含まれない
        securityPolicy: SecurityPolicy.TLS13_1_2_PFS_PQ_2025_09,
        endpointAccessMode: EndpointAccessMode.STRICT,
      },
      // 実行ログの出力に使うロール。リージョン内の全 REST API で共有するアカウント設定なので、
      // スタックを消してもロールは残る（CDK の既定）
      cloudWatchRole: true,
      deployOptions: {
        stageName: STAGE_NAME,
        throttlingRateLimit: 10,
        throttlingBurstLimit: 20,
        // Security Hub APIGateway.1。INFO はクレームも記録するため、ERROR にとどめる
        loggingLevel: MethodLoggingLevel.ERROR,
        // Security Hub APIGateway.2。Lambda 統合では使われず、HTTP のバックエンドで意味を持つ
        clientCertificateId: new CfnClientCertificate(this, "ClientCertificate").ref,
        // Security Hub APIGateway.3
        tracingEnabled: true,
      },
      // 認証は Cookie ではなく Authorization ヘッダーで行うため、オリジンは絞っていない
      defaultCorsPreflightOptions: {
        allowOrigins: Cors.ALL_ORIGINS,
        allowMethods: ["GET"],
        allowHeaders: ["Authorization"],
      },
    });

    // API Gateway に自動で作らせると無期限で残るため、保持期間を決めて先に作る
    const executionLogs = new LogGroup(this, "ExecutionLogs", {
      logGroupName: `API-Gateway-Execution-Logs_${this.api.restApiId}/${STAGE_NAME}`,
      retention: RetentionDays.ONE_WEEK,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    this.api.deploymentStage.node.addDependency(executionLogs);

    // オーソライザーの 401 は Lambda を通らないので、CORS ヘッダーはゲートウェイ側で付ける
    for (const type of [ResponseType.DEFAULT_4XX, ResponseType.DEFAULT_5XX]) {
      this.api.addGatewayResponse(type.responseType, {
        type,
        responseHeaders: { "Access-Control-Allow-Origin": "'*'" },
      });
    }

    this.addMe(this.api.root, "LineIdTokenAuthorizer", channelId);
    this.addMe(this.api.root.addResource("other-channel"), "OtherChannelAuthorizer", otherChannelId);

    new ARecord(this, "AliasRecord", {
      zone: hostedZone,
      recordName: `${domainName}.`,
      target: RecordTarget.fromAlias(new ApiGateway(this.api)),
    });

    this.url = `https://${domainName}/me`;
    this.otherChannelUrl = `https://${domainName}/other-channel/me`;
    this.stageArn = this.api.deploymentStage.stageArn;
  }

  /** channelId に向けて発行された IDトークンだけを通す GET me を追加する */
  private addMe(parent: IResource, authorizerId: string, channelId: string): void {
    // aws-cdk-lib 2.279.0 には REST API の JWT オーソライザーの L2 がないため、L1 で作る
    const jwtConfiguration: CfnAuthorizer.JwtConfigurationProperty = {
      // LIFF の IDトークンは ES256 で署名される
      defaultAlgorithms: ["ES256"],
      issuers: [{ issuer: LINE_ISSUER, audiences: [channelId] }],
    };
    const authorizer = new CfnAuthorizer(this, authorizerId, {
      restApiId: this.api.restApiId,
      name: authorizerId,
      type: "JWT",
      identitySource: "method.request.header.Authorization",
      jwtConfiguration,
    });
    // オーソライザーの変更は再デプロイするまで反映されないため、設定をデプロイのハッシュに含める
    this.api.latestDeployment?.addToLogicalId({ [authorizerId]: jwtConfiguration });

    parent.addResource("me").addMethod("GET", new LambdaIntegration(this.handler, { allowTestInvoke: false }), {
      authorizer: {
        authorizerId: authorizer.attrAuthorizerId,
        // L2 の enum に JWT がまだない
        authorizationType: "JWT" as AuthorizationType,
      },
    });
  }
}
