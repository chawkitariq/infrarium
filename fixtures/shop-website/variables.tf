variable "region" { default = "eu-west-3" }
variable "environment" { type = string }
variable "zones" { default = ["eu-west-3a", "eu-west-3b"] }
variable "web_servers" { default = 2 }
variable "standby" { default = true }
variable "ami" { default = "ami-00000000000000000" }

variable "db_password" {
  type      = string
  sensitive = true
}

locals {
  name = "shop-${var.environment}"
}
