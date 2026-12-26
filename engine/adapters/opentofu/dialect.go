package opentofu

import (
	"strings"

	"github.com/chawkitariq/infrarium/engine/internal/model"
)

// A dialect translates the resources of one provider into the words that all
// providers share: networks, subnets, rules, load balancers and what they
// serve. Everything outside the dialects treats providers alike.
type dialect struct {
	id, name, kind string
	prefix         string // of its resource types
	regionAttr     string // where a resource names its own region
	catalog        map[string]entry
	families       map[string]entry // by prefix, for types the catalog does not name
	global         []string         // prefixes of what belongs to no region

	// zones nests subnets in networks, before anything is placed in them.
	zones func(*builder)
	// networkOf names the subnets a resource is in, or else its network.
	// expected is true when it must be in one, even if the files do not say.
	networkOf func(*builder, *Resource) (subnets []string, network string, expected bool)
	traffic   func(*builder)
	access    func(*builder)
}

// The order has no meaning.
var dialects []*dialect

func init() {
	aws.regionAttr, azure.regionAttr = "region", "location"
	aws.zones, aws.networkOf, aws.traffic, aws.access = awsZones, awsNetworkOf, awsTraffic, awsAccess
	azure.zones, azure.networkOf, azure.traffic, azure.access = azureZones, azureNetworkOf, azureTraffic, azureAccess
	dialects = []*dialect{aws, azure}
}

func dialectOf(typ string) *dialect {
	for _, d := range dialects {
		if strings.HasPrefix(typ, d.prefix) {
			return d
		}
	}
	return nil
}

// known gives a name and a kind of place to providers without a dialect yet.
// Their resources are read and shown, without their place in a network.
var known = map[string]model.Step{
	"google": {Kind: "cloud", Name: "Google Cloud"}, "oci": {Kind: "cloud", Name: "Oracle Cloud"},
	"digitalocean": {Kind: "cloud", Name: "DigitalOcean"}, "hcloud": {Kind: "cloud", Name: "Hetzner Cloud"},
	"ovh": {Kind: "cloud", Name: "OVHcloud"}, "scaleway": {Kind: "cloud", Name: "Scaleway"},
	"openstack": {Kind: "cloud", Name: "OpenStack"}, "linode": {Kind: "cloud", Name: "Linode"}, "vultr": {Kind: "cloud", Name: "Vultr"},
	"proxmox": {Kind: "site", Name: "Proxmox"}, "vsphere": {Kind: "site", Name: "vSphere"}, "libvirt": {Kind: "site", Name: "libvirt"},
	"cloudflare": {Kind: "service", Name: "Cloudflare"}, "github": {Kind: "service", Name: "GitHub"},
	"kubernetes": {Kind: "service", Name: "Kubernetes"}, "helm": {Kind: "service", Name: "Helm"},
}

// These only help the code. They exist nowhere.
var helpers = map[string]bool{"random": true, "tls": true, "null": true, "local": true, "time": true, "terraform": true, "archive": true,
	"external": true, "http": true, "template": true, "cloudinit": true}

// Place fills in where things are, for a graph that was read before places
// existed and whose files are gone.
func Place(g *model.Graph) {
	for i, t := range g.Things {
		if len(t.Location) == 0 && t.Type != "" {
			_, g.Things[i].Location = locate(&Resource{Type: t.Type})
		}
	}
}

// locate says where a resource is, from the widest place to the narrowest. It
// stops where the files stop.
func locate(r *Resource) (provider string, steps []model.Step) {
	provider, _, _ = strings.Cut(r.Type, "_")
	d := dialectOf(r.Type)
	top := model.Step{Kind: "service", Name: human(provider, "")}
	if d != nil {
		provider, top = d.id, model.Step{Kind: d.kind, Name: d.name}
	} else if k, ok := known[provider]; ok {
		top = k
	} else if helpers[provider] {
		return provider, []model.Step{{Kind: "code", Name: "Only in the code"}}
	}
	top.Provider = provider
	steps = []model.Step{top}
	if d != nil {
		for _, p := range d.global {
			if strings.HasPrefix(r.Type, p) {
				return provider, steps
			}
		}
	}
	region := r.Region
	names := []string{"region", "location"}
	if d != nil { // elsewhere the same word can mean something else, such as a data center
		names = []string{d.regionAttr}
	}
	for _, k := range names {
		if v, ok := r.Attrs[k]; ok && v != nil {
			region, _ = bare(v).(string) // written here, it wins, known or not
		}
	}
	// "France Central" and "francecentral" are one region.
	if region = strings.ToLower(strings.ReplaceAll(region, " ", "")); region != "" {
		steps = append(steps, model.Step{Kind: "region", Name: region, Provider: provider})
	}
	return provider, steps
}
