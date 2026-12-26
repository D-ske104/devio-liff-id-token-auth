import { CfnWebACL, CfnWebACLAssociation } from "aws-cdk-lib/aws-wafv2";
import { Construct } from "constructs";

/** Security Hub APIGateway.4（WAF の関連付け）と WAF.10（ルールが 1 つ以上）を満たす Web ACL */
export class WebAcl extends Construct {
  private readonly webAcl: CfnWebACL;

  constructor(scope: Construct, id: string) {
    super(scope, id);

    const visibility = (metricName: string): CfnWebACL.VisibilityConfigProperty => ({
      cloudWatchMetricsEnabled: true,
      metricName,
      sampledRequestsEnabled: true,
    });

    this.webAcl = new CfnWebACL(this, "Resource", {
      scope: "REGIONAL",
      defaultAction: { allow: {} },
      visibilityConfig: visibility("LiffIdTokenAuth"),
      // WAF はオーソライザーより先に動く。不正なトークンを拒否したのがオーソライザーだと
      // 示せるように、リクエストの中身を見るルールは入れず、流量だけを制限する
      rules: [
        {
          name: "RateLimitPerIp",
          priority: 0,
          action: { block: {} },
          statement: { rateBasedStatement: { aggregateKeyType: "IP", limit: 500 } },
          visibilityConfig: visibility("RateLimitPerIp"),
        },
      ],
    });
  }

  associate(id: string, resourceArn: string): void {
    new CfnWebACLAssociation(this, id, { webAclArn: this.webAcl.attrArn, resourceArn });
  }
}
