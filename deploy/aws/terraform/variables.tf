variable "region" {
  type    = string
  default = "us-east-1"
}

# Prefix of every resource name, and the Project tag.
variable "project" {
  type    = string
  default = "arcus-servicedesk"
}

# The company VPC (Intertec-vpc) and its public subnet in us-east-1a. The
# private subnets have no route out, which the server needs (ECR, SSM,
# Bedrock, Microsoft 365); the security group admits only CloudFront.
variable "vpc_id" {
  type    = string
  default = "vpc-09beea2bd3d58fef5"
}

variable "subnet_id" {
  type    = string
  default = "subnet-0ed709d84a72f66c2"
}

variable "instance_type" {
  type    = string
  default = "t3.large"
}

variable "disk_gb" {
  type    = number
  default = 100
}

# GitHub repository and branch the pipeline deploys.
variable "github_repository" {
  type    = string
  default = "IntertecAitools/ARCUS-Itop"
}

variable "github_branch" {
  type    = string
  default = "main"
}

# Who gets the "approve this deploy" email and the failure alerts. Each
# address must confirm the subscription email AWS sends.
variable "notify_emails" {
  type    = list(string)
  default = []
}

# Names shown in the app, compiled into the frontend at build time.
variable "app_name" {
  type    = string
  default = "Intertec"
}

variable "platform_name" {
  type    = string
  default = "Servicedesk"
}

variable "backup_retention_days" {
  type    = number
  default = 90
}

# Monitoring and alerts (monitoring.tf). Off until set to true.
variable "monitoring_enabled" {
  type    = bool
  default = false
}

# The capacity alarm levels, in percent.
variable "capacity_alert_percents" {
  type    = list(number)
  default = [70, 85]
}

# Sign in every 5 minutes as a monitoring portal account. Its login and
# password go in the SSM SecureString /<project>/monitor/synthetic-login
# first (deploy/aws/README.md, "Monitoring and alerts").
variable "synthetic_signin_enabled" {
  type    = bool
  default = false
}

# Also create (and withdraw) a ticket as that account once an hour.
variable "synthetic_create_ticket" {
  type    = bool
  default = false
}

# The custom domain's ACM certificate (us-east-1), once there is one: alarms
# at 30 and 7 days before expiry. Empty: the CloudFront default certificate.
variable "certificate_arn" {
  type    = string
  default = ""
}

# Non-production server: staging and demo (nonprod.tf). Off until true.
variable "nonprod_enabled" {
  type    = bool
  default = false
}

variable "nonprod_instance_type" {
  type    = string
  default = "t3.large"
}

variable "nonprod_disk_gb" {
  type    = number
  default = 80
}

# Stopped every evening at this time (UAE, HH:MM), whatever started it.
variable "nonprod_stop_time" {
  type    = string
  default = "20:00"
}

# Also started 07:00 UAE Monday to Friday (option B). False: started by hand
# only (option A, the cheapest).
variable "nonprod_weekday_hours" {
  type    = bool
  default = false
}
