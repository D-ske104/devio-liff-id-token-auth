import { App } from "aws-cdk-lib";
import { LiffIdTokenAuthStack } from "./stack.ts";

const env = (name: string, pattern: RegExp): string => {
  const value = process.env[name];
  if (!value || !pattern.test(value)) {
    throw new Error(`${name} を .env に設定してください（形式: ${pattern}）`);
  }
  return value;
};

new LiffIdTokenAuthStack(new App(), "LiffIdTokenAuth", {
  channelId: env("LINE_CHANNEL_ID", /^\d+$/),
  hostedZoneId: env("HOSTED_ZONE_ID", /^Z[A-Z0-9]+$/),
  hostedZoneName: env("HOSTED_ZONE_NAME", /^[a-z0-9.-]+[a-z0-9]$/),
  graphqlCertificateArn: env("GRAPHQL_CERTIFICATE_ARN", /^arn:aws:acm:us-east-1:\d{12}:certificate\/.+$/),
});
