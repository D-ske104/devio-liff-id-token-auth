import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CfnOutput, RemovalPolicy, Stack, type StackProps } from "aws-cdk-lib";
import { Certificate } from "aws-cdk-lib/aws-certificatemanager";
import { Code, Function, Runtime } from "aws-cdk-lib/aws-lambda";
import { LogGroup, RetentionDays } from "aws-cdk-lib/aws-logs";
import { ARecord, HostedZone, RecordTarget } from "aws-cdk-lib/aws-route53";
import { AppSyncTarget } from "aws-cdk-lib/aws-route53-targets";
import type { Construct } from "constructs";
import { GraphqlEndpoint } from "./graphql-endpoint.ts";
import { RestEndpoint } from "./rest-endpoint.ts";
import { WebAcl } from "./web-acl.ts";

/** 実在しないチャネル ID。aud が一致しないトークンの拒否を確かめるために使う */
const OTHER_CHANNEL_ID = "0000000000";

interface LiffIdTokenAuthStackProps extends StackProps {
  readonly channelId: string;
  readonly hostedZoneId: string;
  readonly hostedZoneName: string;
  /** AppSync の独自ドメインに使う証明書。us-east-1 のものに限られる */
  readonly graphqlCertificateArn: string;
}

export class LiffIdTokenAuthStack extends Stack {
  constructor(scope: Construct, id: string, props: LiffIdTokenAuthStackProps) {
    // Security Hub CloudFormation.3
    super(scope, id, { ...props, terminationProtection: true });
    const { channelId, hostedZoneId, hostedZoneName, graphqlCertificateArn } = props;

    const hostedZone = HostedZone.fromHostedZoneAttributes(this, "HostedZone", {
      hostedZoneId,
      zoneName: hostedZoneName,
    });
    const restHandler = this.createHandler("RestHandler", "rest-handler.cjs");
    const graphqlHandler = this.createHandler("GraphqlHandler", "graphql-handler.cjs");

    const rest = new RestEndpoint(this, "Rest", {
      channelId,
      otherChannelId: OTHER_CHANNEL_ID,
      handler: restHandler,
      domainName: `liff-id-token-rest.${hostedZoneName}`,
      hostedZone,
    });

    const graphqlDomainName = `liff-id-token-graphql.${hostedZoneName}`;
    const graphql = new GraphqlEndpoint(this, "Graphql", {
      name: "liff-id-token-auth",
      channelId,
      handler: graphqlHandler,
      domain: {
        domainName: graphqlDomainName,
        certificate: Certificate.fromCertificateArn(this, "GraphqlCertificate", graphqlCertificateArn),
      },
    });
    new ARecord(this, "GraphqlAliasRecord", {
      zone: hostedZone,
      recordName: `${graphqlDomainName}.`,
      target: RecordTarget.fromAlias(new AppSyncTarget(graphql.api)),
    });

    // AppSync は 1 つの API に同じ OIDC プロバイダーを 2 つ設定できないため、API を分ける
    const otherGraphql = new GraphqlEndpoint(this, "OtherChannelGraphql", {
      name: "liff-id-token-auth-other-channel",
      channelId: OTHER_CHANNEL_ID,
      handler: graphqlHandler,
    });

    const webAcl = new WebAcl(this, "WebAcl");
    webAcl.associate("RestAssociation", rest.stageArn);
    webAcl.associate("GraphqlAssociation", graphql.api.arn);
    webAcl.associate("OtherChannelGraphqlAssociation", otherGraphql.api.arn);

    new CfnOutput(this, "RestUrl", { value: rest.url });
    new CfnOutput(this, "GraphqlUrl", { value: graphql.url });
    new CfnOutput(this, "OtherChannelRestUrl", { value: rest.otherChannelUrl });
    new CfnOutput(this, "OtherChannelGraphqlUrl", { value: otherGraphql.url });
  }

  private createHandler(id: string, fileName: string): Function {
    const logGroup = new LogGroup(this, `${id}Logs`, {
      retention: RetentionDays.ONE_WEEK,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    new CfnOutput(this, `${id}LogGroup`, { value: logGroup.logGroupName });

    return new Function(this, id, {
      runtime: Runtime.NODEJS_24_X,
      handler: "index.handler",
      code: Code.fromInline(readFileSync(join(import.meta.dirname, fileName), "utf8")),
      logGroup,
    });
  }
}
