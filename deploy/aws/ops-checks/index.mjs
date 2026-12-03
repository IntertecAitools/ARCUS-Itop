// Lambda entry point (deploy/aws/terraform/monitoring.tf). EventBridge calls
// it with { check: "synthetic" } every 5 minutes, { check: "synthetic",
// createTicket: true } hourly when that check is on, and
// { check: "backup-report" } once a day.
//
// Environment: PROJECT, APP_URL, CREDENTIALS_PARAM (SSM SecureString holding
// {"login": "...", "password": "..."}; empty = no sign-in check),
// BACKUP_BUCKET, TOPIC_ARN. The AWS SDK v3 comes with the Lambda runtime.

import { checkCreateTicket, checkPage, checkSignIn, metricData } from "./checks.mjs";
import { buildReport } from "./report.mjs";

const env = process.env;

async function credentials() {
  if (!env.CREDENTIALS_PARAM) return null;
  const { SSMClient, GetParameterCommand } = await import("@aws-sdk/client-ssm");
  const out = await new SSMClient({}).send(new GetParameterCommand({ Name: env.CREDENTIALS_PARAM, WithDecryption: true }));
  const value = JSON.parse(out.Parameter.Value);
  if (!value.login || !value.password) throw new Error(`${env.CREDENTIALS_PARAM} needs login and password`);
  return value;
}

async function synthetic(event) {
  const base = env.APP_URL.replace(/\/+$/, "");
  const results = [];
  if (event.createTicket) {
    results.push(await checkCreateTicket(fetch, base, await credentials()));
  } else {
    results.push(await checkPage(fetch, base));
    const creds = await credentials();
    if (creds) results.push(await checkSignIn(fetch, base, creds));
  }
  for (const r of results) console.log(JSON.stringify(r));
  const { CloudWatchClient, PutMetricDataCommand } = await import("@aws-sdk/client-cloudwatch");
  await new CloudWatchClient({}).send(
    new PutMetricDataCommand({ Namespace: "Arcus/Synthetic", MetricData: metricData(results, env.PROJECT) }),
  );
  return results;
}

async function backupReport() {
  const { S3Client, ListObjectsV2Command } = await import("@aws-sdk/client-s3");
  const { EC2Client, DescribeSnapshotsCommand } = await import("@aws-sdk/client-ec2");
  const { CloudWatchClient, DescribeAlarmsCommand } = await import("@aws-sdk/client-cloudwatch");
  const { SNSClient, PublishCommand } = await import("@aws-sdk/client-sns");
  const s3 = new S3Client({});

  const folders = [];
  let token;
  do {
    const page = await s3.send(new ListObjectsV2Command({
      Bucket: env.BACKUP_BUCKET, Prefix: "daily/", Delimiter: "/", ContinuationToken: token,
    }));
    for (const p of page.CommonPrefixes ?? []) folders.push(p.Prefix.slice("daily/".length).replace(/\/$/, ""));
    token = page.NextContinuationToken;
  } while (token);

  const newest = folders.filter((f) => /^20\d{6}T\d{6}Z$/.test(f)).sort().at(-1);
  let newestFiles = [];
  if (newest) {
    const files = await s3.send(new ListObjectsV2Command({ Bucket: env.BACKUP_BUCKET, Prefix: `daily/${newest}/` }));
    newestFiles = (files.Contents ?? []).map((o) => ({ name: o.Key.split("/").pop(), bytes: o.Size ?? 0 }));
  }

  const snaps = await new EC2Client({}).send(new DescribeSnapshotsCommand({
    OwnerIds: ["self"], Filters: [{ Name: "tag:Snapshot", Values: [env.PROJECT] }],
  }));
  const snapshots = (snaps.Snapshots ?? []).map((s) => ({ id: s.SnapshotId, startTime: new Date(s.StartTime), state: s.State }));

  const alarms = await new CloudWatchClient({}).send(new DescribeAlarmsCommand({
    AlarmNamePrefix: env.PROJECT, StateValue: "ALARM",
  }));
  const alarmsFiring = (alarms.MetricAlarms ?? []).map((a) => a.AlarmName);

  const report = buildReport({ project: env.PROJECT, bucket: env.BACKUP_BUCKET, folders, newestFiles, snapshots, alarmsFiring });
  await new SNSClient({}).send(new PublishCommand({ TopicArn: env.TOPIC_ARN, Subject: report.subject, Message: report.body }));
  console.log(report.subject);
  return { ok: report.ok, problems: report.problems };
}

export async function handler(event = {}) {
  if (event.check === "backup-report") return backupReport();
  if (event.check === "synthetic") return synthetic(event);
  throw new Error(`unknown check ${JSON.stringify(event.check)}`);
}
