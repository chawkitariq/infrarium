# Uses only what is built into OpenTofu, so tests need no provider and no account.
resource "terraform_data" "database" {
  input = "small"
}

resource "terraform_data" "application" {
  input = "one server"
}
