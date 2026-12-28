package opentofu

import (
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/chawkitariq/infrarium/engine/internal/model"
)

const office = "../../../fixtures/back-office"

func at(x model.Thing) string {
	var names []string
	for _, s := range x.Location {
		names = append(names, s.Name)
	}
	return strings.Join(names, " > ")
}

// One question, asked in the same way in both clouds.
func TestSameQuestionInTwoClouds(t *testing.T) {
	_, a := read(t, shop, shop, "env/production.tfvars")
	_, b := read(t, office, office, "")
	for _, c := range []struct {
		g                       model.Graph
		server, subnet, network string
		database, open, where   string
	}{
		{a, "aws_lb.main", "", "module.network.aws_vpc.main", "aws_db_instance.main", "80", "AWS > eu-west-3"},
		{b, "azurerm_linux_virtual_machine.app", "azurerm_subnet.app", "azurerm_virtual_network.main", "azurerm_postgresql_flexible_server.main", "443", "Azure > francecentral"},
	} {
		if !has(c.g, InternetID, c.server, "allows", c.open) {
			t.Errorf("%s is open on %s, but that is not shown", c.server, c.open)
		}
		for _, l := range c.g.Links {
			if l.Kind == "allows" && l.From == InternetID && l.To == c.database {
				t.Errorf("%s is not open to the internet", c.database)
			}
		}
		parent := thing(t, c.g, c.server).Parent
		if c.subnet != "" {
			if parent != c.subnet {
				t.Errorf("%s is in %q", c.server, parent)
			}
			parent = thing(t, c.g, c.subnet).Parent
		}
		if parent != c.network {
			t.Errorf("%s is in %q, want %q", c.server, parent, c.network)
		}
		if got := at(thing(t, c.g, c.server)); got != c.where {
			t.Errorf("%s is at %q, want %q", c.server, got, c.where)
		}
		if d := thing(t, c.g, c.database); d.Kind != "database" || d.DataClass != "stateful" {
			t.Errorf("%s read as %s, %s", d.ID, d.Kind, d.DataClass)
		}
	}
	if len(b.Notes) != 0 {
		t.Errorf("unexpected notes: %v", b.Notes)
	}
	app := thing(t, b, "azurerm_linux_virtual_machine.app")
	if !slices.ContainsFunc(app.Facts, func(f model.Fact) bool { return f.Value == "203.0.113.10/32 on port 22" }) {
		t.Errorf("the office address is missing: %+v", app.Facts)
	}
	if got := at(thing(t, b, "azurerm_private_dns_zone.db")); got != "Azure" {
		t.Errorf("a name belongs to no region, got %q", got)
	}
}

func TestAzureRulesFollowPriorities(t *testing.T) {
	rule := func(name, access, source, port string, priority int) string {
		return fmt.Sprintf(`security_rule {
			name = %q
			priority = %d
			direction = "Inbound"
			access = %q
			protocol = "*"
			source_port_range = "*"
			destination_port_range = %q
			source_address_prefix = %q
			destination_address_prefix = "*"
		}
		`, name, priority, access, port, source)
	}
	code := func(card, subnet string) string {
		out := `resource "azurerm_subnet" "s" { virtual_network_name = azurerm_virtual_network.n.name }
			resource "azurerm_virtual_network" "n" {}
			resource "azurerm_network_interface" "c" {
				ip_configuration {
					subnet_id = azurerm_subnet.s.id
				}
			}
			resource "azurerm_linux_virtual_machine" "m" { network_interface_ids = [azurerm_network_interface.c.id] }
			resource "azurerm_network_security_group" "g" {
			` + card + ` }
			resource "azurerm_network_interface_security_group_association" "g" {
				network_interface_id = azurerm_network_interface.c.id
				network_security_group_id = azurerm_network_security_group.g.id
			}
		`
		if subnet != "" {
			out += `resource "azurerm_network_security_group" "h" {
			` + subnet + ` }
			resource "azurerm_subnet_network_security_group_association" "h" {
				subnet_id = azurerm_subnet.s.id
				network_security_group_id = azurerm_network_security_group.h.id
			}`
		}
		return out
	}
	const server = "azurerm_linux_virtual_machine.m"
	for name, c := range map[string]struct {
		card, subnet string
		open         bool
		note         string
	}{
		"open":                       {rule("a", "Allow", "Internet", "22", 200), "", true, ""},
		"closed before":              {rule("a", "Allow", "*", "22", 200) + rule("b", "Deny", "*", "*", 100), "", false, ""},
		"closed after":               {rule("a", "Allow", "*", "22", 200) + rule("b", "Deny", "*", "*", 300), "", true, ""},
		"closed to one address only": {rule("a", "Allow", "*", "22", 200) + rule("b", "Deny", "198.51.100.7", "*", 100), "", true, ""},
		"partly closed":              {rule("a", "Allow", "*", "1-100", 200) + rule("b", "Deny", "*", "50", 100), "", false, "another rule may close it"},
		"another protocol is closed": {rule("a", "Allow", "*", "22", 200) + strings.Replace(rule("b", "Deny", "*", "*", 100), `protocol = "*"`, `protocol = "Udp"`, 1), "", false, "another rule may close it"},
		"only another protocol":      {strings.Replace(rule("a", "Allow", "*", "22", 200), `protocol = "*"`, `protocol = "Tcp"`, 1) + strings.Replace(rule("b", "Deny", "*", "*", 100), `protocol = "*"`, `protocol = "Udp"`, 1), "", true, ""},
		"both agree":                 {rule("a", "Allow", "*", "22", 200), rule("a", "Allow", "*", "22", 200), true, ""},
		"the subnet disagrees":       {rule("a", "Allow", "*", "22", 200), rule("a", "Allow", "*", "443", 200), false, "they differ"},
		"unknown source": {`security_rule {
			priority = 100
			direction = "Inbound"
			access = "Allow"
			destination_port_range = "22"
			source_address_prefix = var.somewhere
		}
		`, "", false, "not fully known"},
	} {
		_, g := one(t, code(c.card, c.subnet))
		open := slices.ContainsFunc(g.Links, func(l model.Link) bool {
			return l.From == InternetID && l.To == server && l.Kind == "allows"
		})
		if open != c.open || (c.note != "" && !noted(g, c.note)) {
			t.Errorf("%s: open %v, notes %v", name, open, g.Notes)
		}
	}
}

func TestARuleNamesItsGroupAsText(t *testing.T) {
	const code = `resource "azurerm_network_security_group" "g" { name = "front" }
		resource "azurerm_network_interface" "c" {}
		resource "azurerm_linux_virtual_machine" "m" { network_interface_ids = [azurerm_network_interface.c.id] }
		resource "azurerm_network_interface_security_group_association" "g" {
			network_interface_id = azurerm_network_interface.c.id
			network_security_group_id = azurerm_network_security_group.g.id
		}
		resource "azurerm_network_security_rule" "r" {
			network_security_group_name = "NAME"
			priority = 100
			direction = "Inbound"
			access = "Allow"
			protocol = "Tcp"
			source_port_range = "*"
			destination_port_range = "22"
			source_address_prefix = "*"
			destination_address_prefix = "*"
		}`
	if _, g := one(t, strings.Replace(code, "NAME", "front", 1)); !has(g, InternetID, "azurerm_linux_virtual_machine.m", "allows", "22") {
		t.Error(g.Links, g.Notes)
	}
	if _, g := one(t, strings.Replace(code, "NAME", "elsewhere", 1)); !slices.ContainsFunc(g.Notes, Uncertain) {
		t.Error(g.Notes)
	}
}

func TestDatabaseOpenToEveryone(t *testing.T) {
	_, g := one(t, `
		resource "azurerm_postgresql_flexible_server" "d" {}
		resource "azurerm_postgresql_flexible_server_firewall_rule" "all" {
			server_id        = azurerm_postgresql_flexible_server.d.id
			start_ip_address = "0.0.0.0"
			end_ip_address   = "255.255.255.255"
		}`)
	if !has(g, InternetID, "azurerm_postgresql_flexible_server.d", "allows", "5432") {
		t.Errorf("not shown: %+v", g.Links)
	}
}

func TestBalancerInTheSecondCloud(t *testing.T) {
	_, g := one(t, `
		resource "azurerm_public_ip" "p" {}
		resource "azurerm_lb" "l" {
			frontend_ip_configuration {
				public_ip_address_id = azurerm_public_ip.p.id
			}
		}
		resource "azurerm_lb_backend_address_pool" "b" { loadbalancer_id = azurerm_lb.l.id }
		resource "azurerm_lb_rule" "r" {
			loadbalancer_id          = azurerm_lb.l.id
			backend_address_pool_ids = [azurerm_lb_backend_address_pool.b.id]
			backend_port             = 8080
		}
		resource "azurerm_network_interface" "c" {}
		resource "azurerm_linux_virtual_machine" "m" { network_interface_ids = [azurerm_network_interface.c.id] }
		resource "azurerm_network_interface_backend_address_pool_association" "a" {
			network_interface_id    = azurerm_network_interface.c.id
			backend_address_pool_id = azurerm_lb_backend_address_pool.b.id
		}`)
	if !has(g, InternetID, "azurerm_lb.l", "routes_to", "") || !has(g, "azurerm_lb.l", "azurerm_linux_virtual_machine.m", "routes_to", "8080") {
		t.Errorf("links: %+v", g.Links)
	}
}

func TestLocations(t *testing.T) {
	dir := write(t, map[string]string{"m/main.tf": `resource "aws_instance" "x" {}`, "main.tf": `
		variable "somewhere" {}
		locals { home = "eu-west-3" }
		provider "aws" { region = local.home }
		provider "aws" {
			alias  = "far"
			region = "us-east-1"
		}
		provider "google" { region = var.somewhere }
		resource "aws_instance" "home" {}
		resource "aws_instance" "far" { provider = aws.far }
		resource "aws_instance" "own" { region = "eu-north-1" }
		resource "aws_iam_role" "r" {}
		resource "aws_dx_connection" "d" { location = "EqDC2" }
		resource "google_compute_instance" "g" {}
		resource "google_storage_bucket" "b" { location = "EU" }
		resource "proxmox_virtual_environment_vm" "v" {}
		resource "acme_thing" "t" {}
		resource "random_id" "x" {}
		module "plain" { source = "./m" }
		module "given" {
			source    = "./m"
			providers = { aws = aws.far }
		}`})
	_, g := read(t, dir, dir, "")
	for id, want := range map[string]string{
		"aws_instance.home": "AWS > eu-west-3", "aws_instance.far": "AWS > us-east-1", "aws_instance.own": "AWS > eu-north-1",
		"aws_iam_role.r": "AWS", "aws_dx_connection.d": "AWS > eu-west-3", "google_compute_instance.g": "Google Cloud", "google_storage_bucket.b": "Google Cloud > eu",
		"proxmox_virtual_environment_vm.v": "Proxmox", "acme_thing.t": "Acme", "random_id.x": "Only in the code",
		"module.plain.aws_instance.x": "AWS > eu-west-3", "module.given.aws_instance.x": "AWS > us-east-1",
	} {
		if got := at(thing(t, g, id)); got != want {
			t.Errorf("%s is at %q, want %q", id, got, want)
		}
	}
}

// Cloudflare stands in front of what another cloud runs.
func TestCloudflareInFrontOfAnotherCloud(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "main.tf"), []byte(`
resource "aws_lb" "web" { name = "web" }
resource "cloudflare_zone" "shop" { name = "shop.example" }
resource "cloudflare_dns_record" "www" {
  zone_id = cloudflare_zone.shop.id
  name    = "www.shop.example"
  type    = "CNAME"
  content = aws_lb.web.dns_name
  proxied = true
}
resource "cloudflare_dns_record" "direct" {
  zone_id = cloudflare_zone.shop.id
  name    = "direct.shop.example"
  type    = "CNAME"
  content = aws_lb.web.dns_name
}
resource "cloudflare_workers_script" "api" { script_name = "api" }
resource "cloudflare_workers_route" "api" {
  zone_id = cloudflare_zone.shop.id
  pattern = "shop.example/api/*"
  script  = cloudflare_workers_script.api.script_name
}
resource "cloudflare_r2_bucket" "images" {
  name     = "images"
  location = "weur"
}
`), 0o600); err != nil {
		t.Fatal(err)
	}
	_, g := read(t, dir, dir, "")
	zone := "cloudflare_zone.shop"
	for _, l := range [][4]string{{InternetID, zone, "routes_to", ""}, {zone, "aws_lb.web", "routes_to", "www.shop.example"}, {zone, "cloudflare_workers_script.api", "routes_to", "shop.example/api/*"}} {
		if !has(g, l[0], l[1], l[2], l[3]) {
			t.Errorf("missing link: %v", l)
		}
	}
	if has(g, zone, "aws_lb.web", "routes_to", "direct.shop.example") {
		t.Error("a name that is not proxied carries no traffic")
	}
	if x := thing(t, g, "cloudflare_dns_record.www"); x.Owner != zone {
		t.Errorf("the name belongs to %q", x.Owner)
	}
	if x := thing(t, g, "cloudflare_r2_bucket.images"); at(x) != "Cloudflare" || x.Kind != "storage" || x.DataClass != "stateful" || x.Name != "images" {
		t.Errorf("%+v", x)
	}
	if x := thing(t, g, "cloudflare_workers_script.api"); x.Name != "api" || x.Kind != "compute" {
		t.Errorf("%+v", x)
	}
}
