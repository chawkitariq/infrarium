// Where a provider's region is, in words. A name that is not here stays as the provider writes it.
import type { Place } from "./nest";
import { language } from "./text";

/** English, then French when it differs. */
const NAMES: Record<string, string> = {
  // AWS
  "af-south-1": "Cape Town|Le Cap", "ap-east-1": "Hong Kong", "ap-northeast-1": "Tokyo", "ap-northeast-2": "Seoul|Séoul", "ap-northeast-3": "Osaka", "ap-south-1": "Mumbai", "ap-south-2": "Hyderabad", "ap-southeast-1": "Singapore|Singapour", "ap-southeast-2": "Sydney", "ap-southeast-3": "Jakarta", "ap-southeast-4": "Melbourne",
  "ca-central-1": "Canada, central|Canada, centre", "ca-west-1": "Calgary", "eu-central-1": "Frankfurt|Francfort", "eu-central-2": "Zurich", "eu-north-1": "Stockholm", "eu-south-1": "Milan", "eu-south-2": "Spain|Espagne", "eu-west-1": "Ireland|Irlande", "eu-west-2": "London|Londres", "eu-west-3": "Paris",
  "il-central-1": "Tel Aviv", "me-central-1": "United Arab Emirates|Émirats arabes unis", "me-south-1": "Bahrain|Bahreïn", "sa-east-1": "São Paulo", "us-east-1": "Northern Virginia|Virginie du Nord", "us-east-2": "Ohio", "us-west-1": "Northern California|Californie du Nord", "us-west-2": "Oregon",
  // Azure
  australiaeast: "Australia East|Australie Est", brazilsouth: "Brazil South|Brésil Sud", canadacentral: "Canada Central|Canada Centre", centralindia: "Central India|Inde Centre", centralus: "Central US|États-Unis Centre", eastasia: "East Asia|Asie Est", eastus: "East US|États-Unis Est", eastus2: "East US 2|États-Unis Est 2",
  francecentral: "France Central|France Centre", francesouth: "France South|France Sud", germanywestcentral: "Germany West Central|Allemagne Centre-Ouest", italynorth: "Italy North|Italie Nord", japaneast: "Japan East|Japon Est", koreacentral: "Korea Central|Corée Centre", northcentralus: "North Central US|États-Unis Centre-Nord", northeurope: "North Europe|Europe Nord", norwayeast: "Norway East|Norvège Est", polandcentral: "Poland Central|Pologne Centre",
  southafricanorth: "South Africa North|Afrique du Sud Nord", southcentralus: "South Central US|États-Unis Centre-Sud", southeastasia: "Southeast Asia|Asie Sud-Est", spaincentral: "Spain Central|Espagne Centre", swedencentral: "Sweden Central|Suède Centre", switzerlandnorth: "Switzerland North|Suisse Nord", uaenorth: "UAE North|Émirats Nord", uksouth: "UK South|Royaume-Uni Sud", ukwest: "UK West|Royaume-Uni Ouest", westeurope: "West Europe|Europe Ouest", westus: "West US|États-Unis Ouest", westus2: "West US 2|États-Unis Ouest 2", westus3: "West US 3|États-Unis Ouest 3",
  // Google Cloud
  "asia-east1": "Taiwan|Taïwan", "asia-east2": "Hong Kong", "asia-northeast1": "Tokyo", "asia-northeast2": "Osaka", "asia-northeast3": "Seoul|Séoul", "asia-south1": "Mumbai", "asia-south2": "Delhi", "asia-southeast1": "Singapore|Singapour", "asia-southeast2": "Jakarta", "australia-southeast1": "Sydney", "australia-southeast2": "Melbourne",
  "europe-central2": "Warsaw|Varsovie", "europe-north1": "Finland|Finlande", "europe-southwest1": "Madrid", "europe-west1": "Belgium|Belgique", "europe-west2": "London|Londres", "europe-west3": "Frankfurt|Francfort", "europe-west4": "Netherlands|Pays-Bas", "europe-west6": "Zurich", "europe-west8": "Milan", "europe-west9": "Paris", "europe-west10": "Berlin", "europe-west12": "Turin",
  "me-central1": "Doha", "me-west1": "Tel Aviv", "northamerica-northeast1": "Montreal|Montréal", "northamerica-northeast2": "Toronto", "southamerica-east1": "São Paulo", "southamerica-west1": "Santiago", "us-central1": "Iowa", "us-east1": "South Carolina|Caroline du Sud", "us-east4": "Northern Virginia|Virginie du Nord", "us-east5": "Columbus", "us-south1": "Dallas", "us-west1": "Oregon", "us-west2": "Los Angeles", "us-west3": "Salt Lake City", "us-west4": "Las Vegas",
};

/** What to call a place. What a person named keeps its name. */
export function placeName(p: Pick<Place, "name" | "kind" | "origin">): string {
  const [en, fr] = p.kind === "region" && p.origin === "code" ? (NAMES[p.name.toLowerCase()]?.split("|") ?? []) : [];
  return (language() === "fr" ? fr ?? en : en) ?? p.name;
}
