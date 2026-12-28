// Command prices writes the table of AWS prices that the engine carries. It
// reads the public price files of AWS, which need no account, and is run by a
// developer before a release: go run ./cmd/prices
//
// The files are described at
// https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/using-the-aws-price-list-bulk-api.html
package main

import (
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"os"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	site = "https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/"
	file = "adapters/aws/prices.csv"
)

var (
	region  = regexp.MustCompile(`^[a-z]{2}-[a-z]+-\d$`) // not the small zones inside cities
	engines = map[string]string{"PostgreSQL": "postgres", "MySQL": "mysql", "MariaDB": "mariadb", "Aurora PostgreSQL": "aurora-postgresql", "Aurora MySQL": "aurora-mysql"}
	disks   = map[string]string{"VolumeUsage.gp3": "gp3", "VolumeUsage.gp2": "gp2", "VolumeUsage.piops": "io1", "VolumeUsage.io2": "io2", "VolumeUsage.st1": "st1", "VolumeUsage.sc1": "sc1", "VolumeUsage": "standard"}
	// What has one price, by the end of its usage type.
	plain = map[string]map[string]string{
		"AmazonEC2":         {"NatGateway-Hours": "nat hour", "NatGateway-Bytes": "nat gb"},
		"AmazonRDS":         {"RDS:GP3-Storage": "rds disk", "RDS:Multi-AZ-GP3-Storage": "rds disk twice"},
		"AmazonS3":          {"TimedStorage-ByteHrs": "s3 gb"},
		"AmazonEFS":         {"TimedStorage-ByteHrs": "efs gb"},
		"AmazonECS":         {"Fargate-vCPU-Hours:perCPU": "fargate cpu", "Fargate-GB-Hours": "fargate gb"},
		"AmazonEKS":         {"AmazonEKS-Hours:perCluster": "eks hour"},
		"AmazonVPC":         {"PublicIPv4:InUseAddress": "address hour"},
		"AWSDataTransfer":   {"DataTransfer-Out-Bytes": "out gb"},
		"awskms":            {"KMS-Keys": "key month"},
		"AWSSecretsManager": {"AWSSecretsManager-Secrets": "secret month"},
		"AmazonRoute53":     {"HostedZone": "domain month"},
	}
	services = []string{"AmazonEC2", "AmazonRDS", "AWSELB", "AmazonS3", "AmazonElastiCache", "AmazonECS", "AmazonEKS", "AWSDataTransfer", "AmazonVPC", "AmazonEFS", "awskms", "AWSSecretsManager"}
)

// key names what a line of a price file is about, or "" when it is not kept.
func key(service, region string, get func(string) string) string {
	usage, done := strings.CutPrefix(get("usageType"), region+"-")
	if i := strings.Index(usage, "-"); !done && i > 0 && (region != "us-east-1" || usage[:i] == "USE1") {
		usage = usage[i+1:]
	}
	if start := get("StartingRange"); start != "" && start != "0" {
		return "" // the price of the first amount only
	}
	if k := plain[service][usage]; k != "" {
		if service == "AmazonS3" && get("Volume Type") != "Standard" || service == "AmazonEC2" && get("operation") != "NatGateway" || service == "AmazonRDS" && get("Database Engine") != "PostgreSQL" && get("Database Engine") != "Any" {
			return ""
		}
		return k
	}
	kind, what, _ := strings.Cut(usage, ":")
	switch service {
	case "AmazonEC2":
		if kind == "BoxUsage" && get("operation") == "RunInstances" && get("CapacityStatus") == "Used" && get("Tenancy") == "Shared" {
			return "ec2 " + what
		}
		if kind == "EBS" && disks[what] != "" {
			return "ebs " + disks[what]
		}
	case "AmazonRDS":
		if e := engines[get("Database Engine")]; e != "" && get("License Model") == "No license required" {
			if kind == "InstanceUsage" {
				return "rds " + e + " " + what
			}
			if kind == "Multi-AZUsage" {
				return "rds " + e + " " + what + " twice"
			}
		}
	case "AmazonElastiCache":
		if e := strings.ToLower(get("Cache Engine")); kind == "NodeUsage" && e != "" {
			return "cache " + e + " " + what
		}
	case "AWSELB":
		types := map[string]string{"LoadBalancing:Application": "application", "LoadBalancing:Network": "network", "LoadBalancing:Gateway": "gateway", "LoadBalancing": "classic"}
		units := map[string]string{"LoadBalancerUsage": "hour", "LCUUsage": "unit", "DataProcessing-Bytes": "gb"}
		if t, u := types[get("operation")], units[usage]; t != "" && u != "" {
			return "elb " + t + " " + u
		}
	}
	return ""
}

func open(path string) (io.ReadCloser, error) {
	var last error
	for try := range 4 {
		r, err := http.Get(site + path)
		if err == nil && r.StatusCode == http.StatusOK {
			return r.Body, nil
		}
		if err == nil {
			r.Body.Close()
			if err = fmt.Errorf("%s: %s", path, r.Status); r.StatusCode == http.StatusNotFound || r.StatusCode == http.StatusForbidden {
				return nil, errMissing
			}
		}
		last = err
		time.Sleep(time.Second << try)
	}
	return nil, last
}

// errMissing: a service that is not in a region has no file there.
var errMissing = errors.New("no such file")

func read(service, region string) (map[string]string, string, error) {
	body, err := open(strings.ReplaceAll(service+"/current/"+region+"/index.csv", "//", "/"))
	if errors.Is(err, errMissing) {
		return nil, "", nil
	}
	if err != nil {
		return nil, "", err
	}
	defer body.Close()
	r := csv.NewReader(body)
	r.FieldsPerRecord, r.ReuseRecord = -1, true
	var failed error
	at, published, out := map[string]int{}, "", map[string]string{}
	var row []string
	get := func(name string) string {
		if i, ok := at[name]; ok && i < len(row) {
			return row[i]
		}
		return ""
	}
	for {
		row, err = r.Read()
		if err == io.EOF {
			return out, published, failed
		}
		if err != nil {
			return nil, "", fmt.Errorf("%s in %s: %w", service, region, err)
		}
		switch {
		case row[0] == "Publication Date":
			published = row[1]
		case row[0] == "SKU":
			for i, n := range row {
				at[strings.Clone(n)] = i
			}
		case len(at) == 0 || get("TermType") != "OnDemand" || get("Currency") != "USD":
		default:
			k := key(service, region, get)
			if k == "" {
				continue
			}
			v, err := strconv.ParseFloat(get("PricePerUnit"), 64)
			if err != nil {
				return nil, "", fmt.Errorf("%s in %s: %w", service, region, err)
			}
			if v == 0 {
				continue // the free part, or a reservation
			}
			price := strconv.FormatFloat(v, 'f', -1, 64)
			if old, twice := out[k]; twice && old != price {
				failed = errors.Join(failed, fmt.Errorf("%s in %s has two prices: %s and %s", k, region, old, price))
			}
			out[k] = price
		}
	}
}

func run() error {
	body, err := open("AmazonEC2/current/region_index.json")
	if err != nil {
		return err
	}
	var index struct{ Regions map[string]any }
	err = json.NewDecoder(body).Decode(&index)
	body.Close()
	if err != nil {
		return err
	}
	regions := slices.DeleteFunc(slices.Sorted(maps.Keys(index.Regions)), func(r string) bool { return !region.MatchString(r) })

	table, newest := map[string]map[string]string{}, ""
	var mu sync.Mutex
	var wait sync.WaitGroup
	var failed error
	slots := make(chan struct{}, 6)
	for _, reg := range regions {
		for _, s := range services {
			wait.Go(func() {
				slots <- struct{}{}
				defer func() { <-slots }()
				prices, published, err := read(s, reg)
				mu.Lock()
				defer mu.Unlock()
				failed, newest = errors.Join(failed, err), max(newest, published)
				for k, v := range prices {
					if table[k] == nil {
						table[k] = map[string]string{}
					}
					table[k][reg] = v
				}
			})
		}
	}
	wait.Wait()
	// What belongs to no region has one price, kept with the first region of AWS.
	everywhere, _, err := read("AmazonRoute53", "")
	failed = errors.Join(failed, err)
	for k, v := range everywhere {
		table[k] = map[string]string{"us-east-1": v}
	}
	if failed != nil {
		return failed
	}
	f, err := os.Create(file)
	if err != nil {
		return err
	}
	defer f.Close()
	w := csv.NewWriter(f)
	_ = w.Write(append([]string{newest[:10]}, regions...))
	for _, k := range slices.Sorted(maps.Keys(table)) {
		line := []string{k}
		for _, r := range regions {
			line = append(line, table[k][r])
		}
		_ = w.Write(line)
	}
	w.Flush()
	fmt.Printf("%d prices in %d regions, published %s\n", len(table), len(regions), newest)
	return w.Error()
}

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
