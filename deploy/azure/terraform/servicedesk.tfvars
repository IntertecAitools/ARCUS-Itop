# Intertec Servicedesk production on Azure: the same files as IRAOPS, with
# its own state (servicedesk.backend.hcl), names and network. Always pass BOTH:
#   terraform init  -backend-config=servicedesk.backend.hcl   (own .terraform folder)
#   terraform plan  -var-file=servicedesk.tfvars
project               = "servicedesk"
admin_username        = "servicedesk"
display_name          = "Intertec Servicedesk"
alert_short_name      = "servicedesk"
address_space         = "10.41.0.0/16"
release_agent_enabled = false
registry_enabled      = true
licence_key_enabled   = true
github_repository     = "IntertecAitools@318928703/ARCUS-Itop@1405536440"
